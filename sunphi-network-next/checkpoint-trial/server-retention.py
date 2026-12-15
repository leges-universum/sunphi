#!/usr/bin/env python3
"""Root-owned operational housekeeping; never opens a live DB for writing.

Known package bytes only. Current, two predecessors, configured/running paths,
unknown/modified content and unfinished updates are always retained. This is
independent of consensus and needs no node restart.
"""
import argparse
import contextlib
import fcntl
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tarfile
import time

VERSION = re.compile(r'^\d+\.\d+\.\d+$')
SHA = re.compile(r'^[a-f0-9]{64}$')
PREFIX = Path('/opt/duebyte-server')
STATE = Path('/var/lib/duebyte-server-updates')
REGISTRY = Path('/etc/duebyte-server/instances.json')
POLICY = Path('/etc/duebyte-server/retention.json')
REPORT = STATE / 'retention/latest.json'
UPLOADS = Path('/tmp')


def regular(p):
    p = Path(p)
    s = p.lstat()
    assert stat.S_ISREG(s.st_mode) and s.st_nlink == 1, 'not a private regular file'
    assert p.resolve() == p.absolute(), 'linked path'
    return s


def digest(p, opener=open):
    h = hashlib.sha256()
    size = 0
    with opener(p, 'rb') as f:
        for b in iter(lambda: f.read(1024 * 1024), b''):
            h.update(b)
            size += len(b)
    return h.hexdigest(), size


def read(p):
    regular(p)
    return json.loads(Path(p).read_text())


def syncdir(p):
    fd = os.open(p, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def atomic_write(p, data):
    p.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temp = p.with_name(p.name + '.next')
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as f:
        json.dump(data, f, sort_keys=True)
        f.flush()
        os.fsync(f.fileno())
    os.replace(temp, p)
    syncdir(p.parent)


def history_add(history, report):
    """Bounded accounting of confirmed completed passes, independent of disk usage."""
    at = report['at']
    assert type(at) in (int, float) and math.isfinite(at) and at > 0
    if history is None:
        history = {'schema': 1, 'since': at, 'totalFreedBytes': 0,
                   'lastPositiveAt': None, 'lastPositiveBytes': 0, 'lastDigest': None}
    else:
        history = dict(history)
    assert set(history) == {'schema', 'since', 'totalFreedBytes', 'lastPositiveAt', 'lastPositiveBytes', 'lastDigest'}
    assert history['schema'] == 1 and type(history['since']) in (int, float) and math.isfinite(history['since']) and history['since'] > 0
    for key in ['totalFreedBytes', 'lastPositiveBytes']:
        assert type(history[key]) is int and 0 <= history[key] < 2**53
    last = history['lastPositiveAt']
    assert (last is None and history['lastDigest'] is None and history['totalFreedBytes'] == history['lastPositiveBytes'] == 0) or (
        type(last) in (int, float) and math.isfinite(last) and last >= history['since'] and
        isinstance(history['lastDigest'], str) and SHA.fullmatch(history['lastDigest']) and
        0 < history['lastPositiveBytes'] <= history['totalFreedBytes'])
    if report.get('apply') is True and not report.get('deferred'):
        freed = report.get('freedBytes')
        assert type(freed) is int and 0 <= freed < 2**53
        if freed:
            fingerprint = hashlib.sha256(json.dumps({k: v for k, v in report.items() if k != 'history'}, sort_keys=True).encode()).hexdigest()
            if last is not None and at == last and fingerprint == history['lastDigest']:
                return history  # retry after a committed atomic write
            assert last is None or at > last, 'cleanup history order requires review'
            assert at >= history['since'] and history['totalFreedBytes'] + freed < 2**53
            history.update(totalFreedBytes=history['totalFreedBytes'] + freed,
                           lastPositiveAt=at, lastPositiveBytes=freed, lastDigest=fingerprint)
    return history


def write(p, data):
    if p != REPORT:
        return atomic_write(p, data)
    p.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    # The latest pass and all-time confirmed counters commit as ONE atomic file.
    # Exception reports also take this short lock and cannot overwrite a new total.
    with open(p.parent / 'report.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        previous = read(p) if p.exists() else None
        history = history_add(previous.get('history'), previous) if previous else None
        combined = {**data, 'history': history_add(history, data)}
        atomic_write(p, combined)


def tree(p, expected, partial=False, *, recovery=False):
    assert p.is_dir() and p.resolve() == p.absolute(), 'linked package'
    assert p.stat().st_uid == 0 and not (p.stat().st_mode & 0o022), 'package is not administrator-owned'
    actual = {}
    for root, dirs, files in os.walk(p):
        for n in dirs:
            q = Path(root) / n
            assert not q.is_symlink(), 'linked directory'
            assert q.stat().st_uid == 0 and not (q.stat().st_mode & 0o022), 'writable package directory'
        for n in files:
            q = Path(root) / n
            if recovery:
                # Managed updates share immutable files. Only non-destructive
                # verification may accept them. Retirement still requires nlink=1.
                s = q.lstat()
                assert stat.S_ISREG(s.st_mode) and q.resolve() == q.absolute()
            else:
                s = regular(q)
            assert s.st_uid == 0 and not (s.st_mode & 0o022), 'writable/unowned package file'
            name = str(q.relative_to(p))
            assert name in expected, 'unknown package content'
            actual[name] = digest(q)[0]
            assert len(actual) <= 20000
    assert (all(expected[n] == h for n, h in actual.items()) if partial else actual == expected), 'modified/incomplete package'
    return sum((p / n).stat().st_size for n in actual)


def package_files(p, record):
    assert SHA.fullmatch(record['manifestSha256'])
    assert digest(p / 'manifest.json')[0] == record['manifestSha256'], 'manifest changed'
    m = read(p / 'manifest.json')
    assert m['version'] == record['version'] and m['edition'] == 'server'
    assert m['platform'] == 'linux-x64'
    files = dict(m['files'])
    for n, h in files.items():
        assert not Path(n).is_absolute() and '..' not in Path(n).parts and SHA.fullmatch(h)
    files['manifest.json'] = record['manifestSha256']
    files['START-HERE.txt'] = record['startHereSha256']
    return files


def verified_archive(archive, folder, expected):
    before = regular(archive)
    actual = {}
    total = 0
    with tarfile.open(archive, 'r|gz') as stream:
        for entry in stream:
            name = entry.name.rstrip('/')
            assert name == folder or name.startswith(folder + '/')
            relative = name[len(folder) + 1:]
            assert '..' not in Path(relative).parts
            if entry.isdir():
                continue
            assert entry.isfile() and relative in expected and relative not in actual
            total += entry.size
            assert total <= 2 * 1024**3 and len(actual) < 20000
            h = hashlib.sha256()
            with stream.extractfile(entry) as f:
                for b in iter(lambda: f.read(1024 * 1024), b''):
                    h.update(b)
            actual[relative] = h.hexdigest()
    assert actual == expected, 'transport archive differs from installed package'
    after = regular(archive)
    assert (before.st_ino, before.st_size, before.st_mtime_ns) == (after.st_ino, after.st_size, after.st_mtime_ns)
    return digest(archive)


def keep_versions(versions, current, count=2):
    key = lambda v: tuple(map(int, v.split('.')))
    older = sorted((v for v in versions if key(v) < key(current)), key=key, reverse=True)
    return {current, *older[:count]}


def retire_package(p, expected, baseline, recover=False):
    """Durable deletion intent and same-filesystem rename allow crash resumption."""
    intent = STATE / 'retention/deleting.json'
    tomb = p.with_name('.retired-' + p.name)
    allowed = [PREFIX / 'releases', STATE / 'manual/updates/releases']
    assert p.parent in allowed and p.resolve() == p.absolute()
    assert tomb.parent == p.parent
    if not recover:
        assert not intent.exists() and not tomb.exists(), 'unfinished retirement'
        write(intent, {'source': str(p), 'tomb': str(tomb), 'files': expected})
    with update_guard(baseline):
        assert not referenced(p, process_refs() + configured_refs()), 'new package reference'
        if not tomb.exists():
            assert p.exists()
            os.rename(p, tomb)
            syncdir(p.parent)
        assert not p.exists(), 'source recreated during retirement'
        tree(tomb, expected, partial=recover)
        shutil.rmtree(tomb)
        syncdir(p.parent)
        intent.unlink()
        syncdir(intent.parent)


def process_refs():
    refs = []
    for p in Path('/proc').glob('[0-9]*'):
        try:
            refs.append((p / 'cmdline').read_bytes().replace(b'\0', b' ').decode(errors='replace'))
            refs.append((p / 'maps').read_text(errors='replace'))
            for q in (p / 'fd').iterdir():
                try:
                    refs.append(os.readlink(q))
                except FileNotFoundError:
                    pass
            for n in ['exe', 'cwd', 'root']:
                try:
                    refs.append(os.readlink(p / n))
                except FileNotFoundError:
                    pass
        except (FileNotFoundError, ProcessLookupError):
            pass
        # Permission failures intentionally abort, rather than claiming no users.
    return refs


def command(args):
    return subprocess.check_output(args, text=True, timeout=30)


def configured_refs():
    names = set()
    for line in command(['systemctl', 'list-unit-files', '--type=service', '--no-legend', '--no-pager']).splitlines():
        name = line.split()[0]
        if not name.endswith('@.service'):
            names.add(name)
    for line in command(['systemctl', 'list-units', '--all', '--type=service', '--plain', '--no-legend', '--no-pager']).splitlines():
        names.update(x for x in line.split() if x.endswith('.service'))
    refs = []
    # Uninstantiated templates have no effective systemctl show properties.
    # Preserve their explicit package references without trying to instantiate.
    for parent in ['/etc/systemd/system', '/usr/lib/systemd/system', '/lib/systemd/system']:
        for p in Path(parent).glob('*@.service'):
            refs.append(p.read_text(errors='replace'))
    names = sorted(names)
    for i in range(0, len(names), 50):
        refs.append(command(['systemctl', 'show', *names[i:i+50], '-p',
            'ExecStart,ExecStartPre,ExecStartPost,ExecStop,ExecReload,WorkingDirectory,Environment,EnvironmentFiles,RootDirectory']))
    return refs


def referenced(p, refs):
    s = str(p)
    return any(s in x for x in refs)


def managed_profile(rows, anchor):
    source = REGISTRY.parent / 'retention-managed.json'
    if not source.exists():
        return None
    s = regular(source)
    assert s.st_uid == 0 and not s.st_mode & 0o022
    profile = read(source)
    assert profile['schema'] == 1 and profile['anchor'] == anchor
    assert set(profile['units']) == {r['unit'] for r in rows}
    assert len(rows) == len(profile['units'])
    assert set(profile['relocated']) <= set(profile['units'])
    assert len(profile['relocated']) <= 1
    assert all(VERSION.fullmatch(v) for v in profile['units'].values())
    assert profile['primary'] in profile['units'].values()
    assert all(v == profile['primary'] for unit, v in profile['units'].items()
               if unit.startswith('duebyte-fresh-v45-node') and unit not in profile['relocated'])
    assert set(profile['units'].values()) <= set(profile['packages'])
    assert len(keep_versions(profile['packages'], profile['primary'])) == 3
    return profile


def monitored_since(profile, services, now):
    # An existing deployment can predate the first retention observation.
    # Use the latest real service start or primary package change, whichever
    # happened later. A missing or implausible timestamp keeps the full delay.
    if not profile:
        return now
    uptime = time.clock_gettime(time.CLOCK_MONOTONIC)
    since = (PREFIX / 'releases' / profile['primary'] / 'manifest.json').stat().st_ctime
    for unit in services:
        if unit in profile['relocated']:
            continue
        start = int(command(['systemctl', 'show', unit, '--value', '-p', 'ActiveEnterTimestampMonotonic'])) / 1e6
        if not 0 < start <= uptime:
            return now
        since = max(since, now - (uptime - start))
    return since


def verify_service(unit, s, profile, current):
    if profile and unit in profile['relocated']:
        m = re.fullmatch(r'duebyte-fresh-v45-node(2|9)\.service', unit)
        assert m and s['ActiveState'] == 'inactive' and int(s['MainPID']) == 0
        assert command(['systemctl', 'show', unit, '-p', 'UnitFileState', '--value']).strip() == 'disabled'
        condition = 'ConditionPathExists=!/root/duebyte-move-' + m[1] + '/relocated'
        assert condition in command(['systemctl', 'cat', unit]).splitlines()
        return
    assert s['ActiveState'] == 'active' and int(s['MainPID']) > 0, 'unhealthy service'
    if profile:
        current = PREFIX / 'releases' / profile['units'][unit]
        assert os.readlink('/proc/' + s['MainPID'] + '/exe') == str(current / 'runtime/node'), 'unexpected running executable'
    assert str(current) + '/' in s['ExecStart'], 'service version mismatch'


def snapshot():
    current = (PREFIX / 'current').resolve(strict=True)
    assert current.parent == PREFIX / 'releases' and VERSION.fullmatch(current.name)
    rows = read(REGISTRY)['instances']
    assert rows and all(r['version'] == current.name for r in rows), 'mixed update'
    activation = read(STATE / 'last-activation.json')
    assert activation.get('complete') is True, 'incomplete update'
    assert activation['receipts'] and all(r['version'] == current.name for r in activation['receipts'])
    profile = managed_profile(rows, current.name)
    services = {}
    for row in rows:
        assert re.fullmatch(r'duebyte-[a-z0-9-]+\.service', row['unit'])
        s = dict(x.split('=', 1) for x in command(['systemctl', 'show', row['unit'], '-p', 'MainPID,NRestarts,ActiveState,ExecStart']).splitlines())
        verify_service(row['unit'], s, profile, current)
        services[row['unit']] = s
    if profile:
        current = PREFIX / 'releases' / profile['primary']
    return {'current': str(current), 'registryHash': digest(REGISTRY)[0],
            'profile': profile,
            'activationHash': digest(STATE / 'last-activation.json')[0], 'services': services}


def process_start(pid):
    return (Path('/proc') / str(pid) / 'stat').read_text().rsplit(')', 1)[1].split()[19]


def recover_collector_lock():
    """Only our own crash lease, never an updater's stale lock."""
    p = REGISTRY.parent / 'update.lock'
    if not p.exists():
        return
    before = regular(p)
    try:
        record = read(p)
    except (ValueError, TypeError):
        return
    if not isinstance(record, dict) or record.get('owner') != 'DUEBYTE_RETENTION_V1':
        return
    try:
        if process_start(int(record['pid'])) == record['processStart']:
            return
    except FileNotFoundError:
        pass
    after = regular(p)
    assert (before.st_ino, before.st_mtime_ns) == (after.st_ino, after.st_mtime_ns)
    p.unlink()
    syncdir(p.parent)


@contextlib.contextmanager
def update_guard(baseline):
    """Use the existing updater's exclusive lock; never reclaim a stale lock."""
    lock = REGISTRY.parent / 'update.lock'
    lease = json.dumps({'owner': 'DUEBYTE_RETENTION_V1', 'pid': os.getpid(), 'processStart': process_start(os.getpid())}).encode()
    fd = os.open(lock, os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    written = 0
    def check_lease():
        if (os.pread(fd, len(lease) + 1, 0) != lease[:written]
                or not os.path.samestat(os.fstat(fd), lock.lstat())):
            raise RuntimeError('update lock changed during cleanup')
    try:
        written = os.write(fd, lease)
        if written != len(lease):
            raise OSError('incomplete retention lease')
        os.fsync(fd)
        assert snapshot() == baseline, 'installation changed during cleanup'
        yield check_lease
    finally:
        try:
            # Keep the inode pinned through release. A different file at this
            # path or a rewritten lease belongs to another maintenance action.
            check_lease()
            lock.unlink()
            syncdir(lock.parent)
        finally:
            os.close(fd)


def compact_backup(p, expected_hash, guard=lambda: None, failpoint=lambda phase: None, *, baseline=None):
    """Crash-safe byte-preserving compression, with idempotent restart.

    A .partial never permits source removal. Receipt is durable first. Never
    delete a prior recovery archive, even if a later schema is introduced.
    """
    def identity(path):
        s = regular(path)
        return s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns
    before = identity(p)
    assert SHA.fullmatch(expected_hash)
    guard()
    for suffix in ['-wal', '-shm', '-journal']:
        assert not Path(str(p) + suffix).exists(), 'backup SQLite sidecar'
    h, size = digest(p)
    assert h == expected_hash, 'backup differs from completed migration'
    archive = Path(str(p) + '.gz')
    part = Path(str(archive) + '.partial')
    receipt = Path(str(archive) + '.receipt.json')
    if not archive.exists():
        assert shutil.disk_usage(p.parent).free > size + 500_000_000, 'compression headroom'
        if part.exists():
            regular(part)
            part.unlink()  # deterministic scratch owned by this compressor; source is verified
        with open(p, 'rb') as source, open(part, 'xb') as raw:
            with gzip.GzipFile(fileobj=raw, mode='wb', compresslevel=1, mtime=0) as target:
                shutil.copyfileobj(source, target, 1024 * 1024)
            raw.flush()
            os.fsync(raw.fileno())
        failpoint('compressed')
        assert digest(part, gzip.open) == (h, size), 'backup decompression mismatch'
        os.rename(part, archive)
        syncdir(p.parent)
    archived = identity(archive)
    assert digest(archive, gzip.open) == (h, size), 'existing archive corrupt'
    value = {'schema': 1, 'source': str(p), 'sha256': h, 'bytes': size,
             'archiveSha256': digest(archive)[0], 'sourceRemoved': False}
    assert identity(archive) == archived, 'archive changed during verification'
    write(receipt, value)
    recorded = identity(receipt)
    failpoint('receipt')
    # Finish long reads before excluding the updater. Recheck the exact
    # recovery pair and all live-use indicators immediately before removal.
    assert digest(p) == (h, size)
    with (update_guard(baseline) if baseline is not None else contextlib.nullcontext()) as check_lease:
        guard()
        assert read(receipt) == value and identity(receipt) == recorded, 'backup receipt changed'
        assert identity(archive) == archived, 'recovery archive changed'
        assert identity(p) == before, 'backup source changed'
        for suffix in ['-wal', '-shm', '-journal']:
            assert not os.path.lexists(str(p) + suffix), 'backup became active'
        if check_lease is not None:
            check_lease()
        p.unlink()
        syncdir(p.parent)
        failpoint('removed')
        write(receipt, {**value, 'sourceRemoved': True})
    return size - archived[2]


def run(apply=False):
    assert os.geteuid() == 0
    policy = read(POLICY)
    assert policy['schema'] == 1
    output = {'at': time.time(), 'apply': apply, 'removed': [], 'retained': [], 'compacted': [], 'freedBytes': 0}
    (STATE / 'retention').mkdir(mode=0o700, exist_ok=True)
    with open(STATE / 'retention/collector.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if REPORT.exists():
            previous = read(REPORT)
            history_add(previous.get('history'), previous)  # fail closed before deleting if damaged
        recover_collector_lock()
        assert not (REGISTRY.parent / 'update.lock').exists(), 'update lock present'
        baseline = snapshot()
        current = Path(baseline['current']).name
        if policy.get('storageFormat'):
            config = read(PREFIX / 'releases' / current / 'release-config.json')
            assert config.get('storageFormat') == policy['storageFormat'] and config.get('historyStorageFormats') == policy['historyStorageFormats'], 'storage compatibility changed; qualify recovery before cleanup'
        catalog = dict(policy['packages'])
        accepted_file = STATE / 'retention/accepted.json'
        accepted = read(accepted_file) if accepted_file.exists() else {'current': None, 'since': time.time(), 'packages': {}}
        catalog.update(accepted['packages'])
        profile = baseline.get('profile')
        if profile:
            for version, record in profile['packages'].items():
                assert VERSION.fullmatch(version) and version == record['version']
                assert SHA.fullmatch(record['manifestSha256']) and SHA.fullmatch(record['startHereSha256'])
                if version in catalog:
                    assert catalog[version]['manifestSha256'] == record['manifestSha256']
                catalog[version] = record
            assert not (STATE / 'manual/updates/staged.json').exists(), 'review staged managed update'
        # A future signed updater leaves this root-owned descriptor only after
        # authenticated extraction. No network fetch or bypass of TUF trust.
        staged_file = STATE / 'manual/updates/staged.json'
        staged = read(staged_file) if staged_file.exists() else None
        if staged and staged['descriptor']['version'] == current and current not in catalog:
            d = staged['descriptor']
            assert d['edition'] == 'server' and d['platform'] == 'linux-x64'
            assert not d.get('dataMigration') and not d.get('protocolChange'), 'coordinated upgrade requires recovery review'
            p = PREFIX / 'releases' / current
            record = {**d, 'startHereSha256': digest(p / 'START-HERE.txt')[0]}
            tree(p, package_files(p, record))
            archive = STATE / 'manual/updates' / d['artifact']
            assert archive.parent == STATE / 'manual/updates'
            if archive.exists():
                try:
                    record['archiveSha256'], record['archiveBytes'] = verified_archive(archive, 'DueByte-Server-' + current + '-Linux-x64', package_files(p, record))
                except (AssertionError, OSError, tarfile.TarError):
                    output['retained'].append({'path': str(archive), 'reason': 'transport archive not verified'})
            catalog[current] = record
            accepted['packages'][current] = record
        # Explicit administrative rollouts use the same registry but may not
        # leave a UI staging record. Learn only the already-running, complete,
        # root-owned package with the original pinned network and update root.
        # This does not authenticate or install an update; the installer owns
        # that decision. It only records bytes for their later safe retirement.
        if current not in catalog and policy.get('networkPin') and policy.get('rootSha256'):
            p = PREFIX / 'releases' / current
            config = read(p / 'release-config.json')
            assert config['networkPin'] == policy['networkPin'] and config['rootSha256'] == policy['rootSha256'], 'trust profile changed'
            assert config['version'] == current and config['edition'] == 'server' and config['platform'] == 'linux-x64'
            record = {'version': current, 'manifestSha256': digest(p / 'manifest.json')[0], 'startHereSha256': digest(p / 'START-HERE.txt')[0]}
            tree(p, package_files(p, record))
            archive = UPLOADS / ('DueByte-Server-' + current + '-Linux-x64.tar.gz')
            if archive.exists():
                try:
                    record['archiveSha256'], record['archiveBytes'] = verified_archive(archive, 'DueByte-Server-' + current + '-Linux-x64', package_files(p, record))
                except (AssertionError, OSError, tarfile.TarError):
                    output['retained'].append({'path': str(archive), 'reason': 'transport archive not verified'})
            catalog[current] = record
            accepted['packages'][current] = record
        assert current in catalog, 'unrecognised current package; review deployment evidence'
        if accepted['current'] != current:
            accepted.update(current=current, since=monitored_since(profile, baseline.get('services', {}), time.time()))
            if apply and not profile:
                write(accepted_file, accepted)
        keep = keep_versions(catalog, current, 2)
        if profile:
            keep.update(profile['units'].values())
            keep.add(profile['anchor'])
            # Recheck shared bytes each cycle, including both rollback releases.
            for v in keep:
                p = PREFIX / 'releases' / v
                tree(p, package_files(p, catalog[v]), recovery=True)
                cfg = read(p / 'release-config.json')
                assert cfg['version'] == v and cfg['edition'] == 'server'
                assert all(cfg[k] == policy[k] for k in ('networkPin', 'rootSha256', 'storageFormat', 'historyStorageFormats'))
            accepted['verifiedCurrent'] = current
            if apply and (not accepted_file.exists() or read(accepted_file) != accepted):
                assert snapshot() == baseline
                write(accepted_file, accepted)
            output['managed'] = current
            output['relocated'] = profile['relocated']
        output['protectedVersions'] = sorted(keep)
        assert all((PREFIX / 'releases' / v).is_dir() for v in keep), 'recovery release missing'
        # Verify recovery sets once per install; always hash deletion candidates.
        if accepted.get('verifiedCurrent') != current:
            for v in keep:
                tree(PREFIX / 'releases' / v, package_files(PREFIX / 'releases' / v, catalog[v]))
            accepted['verifiedCurrent'] = current
            if apply:
                write(accepted_file, accepted)
        if time.time() - accepted['since'] < policy.get('settleSeconds', 3600):
            output['deferred'] = 'new installation settling'
            if apply:
                write(REPORT, output)
            return output
        intent_file = STATE / 'retention/deleting.json'
        if intent_file.exists():
            intent = read(intent_file)
            p = Path(intent['source'])
            version = p.name.removeprefix('DueByte-Server-').removesuffix('-Linux-x64')
            assert version not in keep and version in catalog, 'retirement became protected'
            assert intent['tomb'] == str(p.with_name('.retired-' + p.name))
            if apply:
                if not p.exists() and not Path(intent['tomb']).exists():
                    # Deletion completed before the final intent unlink.
                    intent_file.unlink()
                    syncdir(intent_file.parent)
                else:
                    retire_package(p, intent['files'], baseline, recover=True)
            output['resumedRetirement'] = str(p)
        refs = configured_refs() + process_refs() + [REGISTRY.read_text()]
        if staged:
            refs.append(str(staged['top']))
        candidates = []
        for p in sorted((PREFIX / 'releases').iterdir()):
            if not VERSION.fullmatch(p.name) or p.name in keep or p.name not in catalog or tuple(map(int, p.name.split('.'))) > tuple(map(int, current.split('.'))):
                continue
            if profile and p.name not in profile['packages']:
                # Do not retire the legacy installer's recovery chain.
                continue
            candidates.append((p, 'package', catalog[p.name]))
        # Exact transport copies only, never public downloads or arbitrary /tmp.
        for v, record in catalog.items():
            if tuple(map(int, v.split('.'))) > tuple(map(int, current.split('.'))):
                continue
            for parent in [UPLOADS, STATE / 'manual/updates']:
                p = parent / ('DueByte-Server-' + v + '-Linux-x64.tar.gz')
                if p.exists() and record.get('archiveSha256'):
                    candidates.append((p, 'upload', record))
            p = STATE / 'manual/updates/releases' / ('DueByte-Server-' + v + '-Linux-x64')
            if p.exists():
                candidates.append((p, 'package', record))
        for p, kind, record in candidates:
            try:
                assert not referenced(p, refs), 'configured/running/staged reference'
                minimum_age = policy.get('uploadMinimumAgeSeconds', 3600) if kind == 'upload' else policy.get('minimumAgeSeconds', 86400)
                assert time.time() - p.stat().st_mtime >= minimum_age, 'recent file'
                if kind == 'package':
                    size = tree(p, package_files(p, record))
                else:
                    regular(p)
                    h, size = digest(p)
                    assert h == record['archiveSha256'] and size == record['archiveBytes'], 'upload differs'
                if apply:
                    if kind == 'package':
                        retire_package(p, package_files(p, record), baseline)
                    else:
                        with update_guard(baseline):
                            assert not referenced(p, process_refs() + configured_refs()), 'new reference'
                            regular(p)
                            assert digest(p) == (record['archiveSha256'], record['archiveBytes'])
                            p.unlink()
                    output['freedBytes'] += size
                output['removed'].append({'path': str(p), 'bytes': size, 'applied': apply})
                if len(output['removed']) >= policy.get('maxArtifacts', 4):
                    break
            except (AssertionError, OSError) as e:
                output['retained'].append({'path': str(p), 'reason': str(e)[:160]})
        # Only the known, completed schema baseline; never generic *.sqlite.
        for row in read(REGISTRY)['instances']:
            if profile and row['unit'] in profile['relocated']:
                continue
            if row['role'] != 'validator':
                continue
            home = Path(row['argv'][3])
            assert home.is_absolute() and home.resolve() == home and str(home).startswith('/var/lib/duebyte-')
            p = home / 'application-indexed.pre-schema.sqlite'
            if not p.exists():
                continue
            try:
                def guard():
                    assert snapshot() == baseline
                    for n in ['indexed-schema-install.pending.json', 'application-indexed.schema-stage.sqlite', 'fresh-activation.json']:
                        assert not (home / n).exists(), 'unfinished migration'
                    assert not referenced(p, process_refs() + configured_refs() + [REGISTRY.read_text()])
                    assert time.time() - p.stat().st_mtime >= 86400, 'recent backup'
                assert not (REGISTRY.parent / 'update.lock').exists(), 'update lock present'
                guard()
                expected = read(home / 'indexed-schema-install.completed.json')['sourceHash']
                if apply:
                    saved = compact_backup(p, expected, guard, baseline=baseline)
                    output['freedBytes'] += saved
                else:
                    assert digest(p)[0] == expected
                output['compacted'].append(str(p))
                break  # one large backup per pass, low priority, bounded memory
            except (AssertionError, OSError) as e:
                output['retained'].append({'path': str(p), 'reason': str(e)[:160]})
        assert snapshot() == baseline, 'services changed during housekeeping'
        if apply:
            write(REPORT, output)
        return output


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Retention requires Python runtime checks')
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.apply)))
    except Exception as e:
        # No retry storms. The hourly timer retries; no stale lock reclamation.
        result = {'at': time.time(), 'deferred': type(e).__name__ + ': ' + str(e)[:200]}
        if args.apply:
            write(REPORT, result)
        print(json.dumps(result))
