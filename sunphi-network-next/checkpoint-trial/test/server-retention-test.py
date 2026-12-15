import gzip
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import tarfile
import time
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('retention', Path(__file__).parents[1] / 'server-retention.py')
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)


class RetentionTests(unittest.TestCase):
    def test_recovery_links_are_read_only(self):
        d = self.root / 'linked'
        d.mkdir()
        (d / 'content').write_bytes(b'ok')
        os.link(d / 'content', self.root / 'second')
        expected = {'content': r.digest(d / 'content')[0]}
        self.assertEqual(r.tree(d, expected, recovery=True), 2)
        with self.assertRaises(AssertionError):
            r.tree(d, expected)
        (d / 'content').write_bytes(b'changed')
        with self.assertRaises(AssertionError):
            r.tree(d, expected, recovery=True)

    def test_mixed_units_must_match_running_binary(self):
        unit = 'duebyte-fresh-v45-node1.service'
        profile = {'units': {unit: '0.3.194'}, 'relocated': []}
        path = str(r.PREFIX / 'releases/0.3.194/runtime/node')
        service = dict(MainPID='8', ActiveState='active', ExecStart=path)
        with patch.object(r.os, 'readlink', return_value=path):
            r.verify_service(unit, service, profile, self.root)
            with self.assertRaises(AssertionError):
                r.verify_service(unit, dict(service, ActiveState='inactive'), profile, self.root)
        with patch.object(r.os, 'readlink', return_value=path + ' (deleted)'):
            with self.assertRaises(AssertionError):
                r.verify_service(unit, service, profile, self.root)

    def test_relocated_requires_disabled_guarded_service(self):
        unit = 'duebyte-fresh-v45-node2.service'
        profile = {'relocated': [unit]}
        service = dict(MainPID='0', ActiveState='inactive')
        guard = 'ConditionPathExists=!/root/duebyte-move-2/relocated'
        with patch.object(r, 'command', side_effect=['disabled', guard]):
            r.verify_service(unit, service, profile, self.root)
        for values in [['enabled'], ['disabled', '']]:
            with patch.object(r, 'command', side_effect=values), self.assertRaises(AssertionError):
                r.verify_service(unit, service, profile, self.root)

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def backup(self):
        p = self.root / 'application-indexed.pre-schema.sqlite'
        p.write_bytes(b'original history' * 10000)
        return p, r.digest(p)

    def test_numeric_predecessors_keep_two(self):
        self.assertEqual(r.keep_versions(['0.3.9', '0.3.10', '0.3.77', '0.3.79', '0.3.80'], '0.3.79'),
                         {'0.3.10', '0.3.77', '0.3.79'})

    def test_compact_and_restore_exact(self):
        p, original = self.backup()
        saved = r.compact_backup(p, original[0])
        self.assertGreater(saved, 0)
        self.assertFalse(p.exists())
        self.assertEqual(r.digest(Path(str(p) + '.gz'), gzip.open), original)
        self.assertTrue(r.read(Path(str(p) + '.gz.receipt.json'))['sourceRemoved'])

    def test_crash_then_resume_before_archive_commit(self):
        p, original = self.backup()
        def crash(phase):
            if phase == 'compressed':
                raise RuntimeError('power loss')
        with self.assertRaises(RuntimeError):
            r.compact_backup(p, original[0], failpoint=crash)
        self.assertEqual(r.digest(p), original)
        r.compact_backup(p, original[0])
        self.assertEqual(r.digest(Path(str(p) + '.gz'), gzip.open), original)

    def test_crash_after_receipt_resumes(self):
        p, original = self.backup()
        def crash(phase):
            if phase == 'receipt':
                raise RuntimeError('power loss')
        with self.assertRaises(RuntimeError):
            r.compact_backup(p, original[0], failpoint=crash)
        self.assertTrue(p.exists())
        r.compact_backup(p, original[0])
        self.assertEqual(r.digest(Path(str(p) + '.gz'), gzip.open), original)

    def test_crash_after_unlink_still_has_durable_recovery(self):
        p, original = self.backup()
        def crash(phase):
            if phase == 'removed':
                raise RuntimeError('power loss')
        with self.assertRaises(RuntimeError):
            r.compact_backup(p, original[0], failpoint=crash)
        self.assertEqual(r.digest(Path(str(p) + '.gz'), gzip.open), original)
        self.assertEqual(r.read(Path(str(p) + '.gz.receipt.json'))['sha256'], original[0])

    def test_corrupt_archive_keeps_source(self):
        p, original = self.backup()
        Path(str(p) + '.gz').write_bytes(b'bad')
        with self.assertRaises(Exception):
            r.compact_backup(p, original[0])
        self.assertEqual(r.digest(p), original)

    def test_wrong_hash_keeps_source(self):
        p, original = self.backup()
        with self.assertRaises(AssertionError):
            r.compact_backup(p, '0' * 64)
        self.assertEqual(r.digest(p), original)

    def test_wal_and_live_reference_keep_source(self):
        p, original = self.backup()
        wal = Path(str(p) + '-wal')
        wal.write_bytes(b'')
        with self.assertRaises(AssertionError):
            r.compact_backup(p, original[0])
        wal.unlink()
        def active():
            raise AssertionError('process owns backup')
        with self.assertRaises(AssertionError):
            r.compact_backup(p, original[0], active)
        self.assertEqual(r.digest(p), original)

    def test_change_after_compression_keeps_source(self):
        p, original = self.backup()
        def change(phase):
            if phase == 'receipt':
                p.write_bytes(b'new contents')
        with self.assertRaises(AssertionError):
            r.compact_backup(p, original[0], failpoint=change)
        self.assertEqual(p.read_bytes(), b'new contents')

    def test_low_space_keeps_source(self):
        p, original = self.backup()
        with patch.object(r.shutil, 'disk_usage') as usage:
            usage.return_value.free = 1
            with self.assertRaises(AssertionError):
                r.compact_backup(p, original[0])
        self.assertEqual(r.digest(p), original)

    def test_changed_archive_after_receipt_keeps_source(self):
        p, original = self.backup()
        archive = Path(str(p) + '.gz')
        def change(phase):
            if phase == 'receipt':
                archive.write_bytes(b'incomplete copy')
        with self.assertRaises((OSError, AssertionError)):
            r.compact_backup(p, original[0], failpoint=change)
        self.assertEqual(r.digest(p), original)

    def test_missing_receipt_keeps_source(self):
        p, original = self.backup()
        def change(phase):
            if phase == 'receipt':
                Path(str(p) + '.gz.receipt.json').unlink()
        with self.assertRaises((OSError, AssertionError)):
            r.compact_backup(p, original[0], failpoint=change)
        self.assertEqual(r.digest(p), original)

    def test_wal_during_final_hash_keeps_source(self):
        p, original = self.backup()
        real_digest = r.digest
        def observe(path, *args):
            value = real_digest(path, *args)
            if path == p and Path(str(p) + '.gz.receipt.json').exists():
                Path(str(p) + '-wal').touch()
            return value
        with patch.object(r, 'digest', side_effect=observe), self.assertRaises(AssertionError):
            r.compact_backup(p, original[0])
        self.assertEqual(r.digest(p), original)

    def test_updater_during_compression_defers_and_retries(self):
        p, original = self.backup()
        lock = self.root / 'update.lock'
        def update(phase):
            if phase == 'receipt':
                lock.write_text('updater')
        with patch.object(r, 'REGISTRY', self.root / 'instances.json'), patch.object(r, 'snapshot', return_value={}):
            with self.assertRaises(FileExistsError):
                r.compact_backup(p, original[0], failpoint=update, baseline={})
            self.assertEqual(lock.read_text(), 'updater')
            self.assertEqual(r.digest(p), original)
            self.assertFalse(r.read(Path(str(p) + '.gz.receipt.json'))['sourceRemoved'])
            lock.unlink()
            def contender():
                if not Path(str(p) + '.gz.receipt.json').exists() or not lock.exists():
                    return
                self.assertEqual(r.read(lock)['pid'], os.getpid())
                with self.assertRaises(FileExistsError):
                    with r.update_guard({}):
                        self.fail('Concurrent activation')
            with patch.object(r, 'update_guard', wraps=r.update_guard) as guards:
                r.compact_backup(p, original[0], guard=contender, baseline={})
                self.assertEqual(guards.call_count, 2)
            self.assertFalse(lock.exists())
            self.assertFalse(p.exists())
            self.assertEqual(r.digest(Path(str(p) + '.gz'), gzip.open), original)

    def test_replaced_lease_before_unlink_keeps_source(self):
        p, original = self.backup()
        lock = self.root / 'update.lock'
        def change():
            if lock.exists():
                lock.unlink()
                lock.write_text('updater')
        with patch.object(r, 'REGISTRY', self.root / 'instances.json'), patch.object(r, 'snapshot', return_value={}):
            with self.assertRaisesRegex(RuntimeError, 'update lock changed'):
                r.compact_backup(p, original[0], guard=change, baseline={})
        self.assertEqual(lock.read_text(), 'updater')
        self.assertEqual(r.digest(p), original)

    def test_activation_change_before_commit_keeps_source(self):
        p, original = self.backup()
        with patch.object(r, 'REGISTRY', self.root / 'instances.json'), patch.object(r, 'snapshot', return_value={'moved': True}):
            with self.assertRaisesRegex(AssertionError, 'installation changed'):
                r.compact_backup(p, original[0], baseline={})
        self.assertFalse((self.root / 'update.lock').exists())
        self.assertEqual(r.digest(p), original)

    def test_tree_unknown_modified_and_linked_are_retained(self):
        p = self.root / 'package'
        p.mkdir()
        (p / 'code').write_bytes(b'code')
        expected = {'code': r.digest(p / 'code')[0]}
        self.assertEqual(r.tree(p, expected), 4)
        (p / 'wallet.key').write_bytes(b'unknown')
        with self.assertRaises(AssertionError):
            r.tree(p, expected)
        (p / 'wallet.key').unlink()
        (p / 'code').write_bytes(b'changed')
        with self.assertRaises(AssertionError):
            r.tree(p, expected)
        (p / 'code').unlink()
        (p / 'code').symlink_to('/etc/hostname')
        with self.assertRaises(AssertionError):
            r.tree(p, expected)

    def test_update_guard_never_removes_existing_lock(self):
        reg = self.root / 'instances.json'
        lock = self.root / 'update.lock'
        lock.write_text('updater')
        with patch.object(r, 'REGISTRY', reg):
            with self.assertRaises(FileExistsError):
                with r.update_guard({}):
                    pass
        self.assertEqual(lock.read_text(), 'updater')

    def test_update_race_defers_and_releases_only_owned_lock(self):
        reg = self.root / 'instances.json'
        with patch.object(r, 'REGISTRY', reg), patch.object(r, 'snapshot', return_value={'current': 'new'}):
            with self.assertRaises(AssertionError):
                with r.update_guard({'current': 'old'}):
                    pass
        self.assertFalse((self.root / 'update.lock').exists())

    def test_collector_exit_preserves_replacement_update_lock(self):
        lock = self.root / 'update.lock'
        with patch.object(r, 'REGISTRY', self.root / 'instances.json'), patch.object(r, 'snapshot', return_value={}):
            with self.assertRaisesRegex(RuntimeError, 'update lock changed'):
                with r.update_guard({}):
                    successor = self.root / 'new.lock'
                    successor.write_text('updater')
                    successor.replace(lock)
        self.assertEqual(lock.read_text(), 'updater')

    def test_collector_exit_preserves_reassigned_update_lock(self):
        lock = self.root / 'update.lock'
        with patch.object(r, 'REGISTRY', self.root / 'instances.json'), patch.object(r, 'snapshot', return_value={}):
            with self.assertRaisesRegex(RuntimeError, 'update lock changed'):
                with r.update_guard({}):
                    lock.write_text('updater')
        self.assertEqual(lock.read_text(), 'updater')

    def test_guard_recovers_after_process_exit_and_rejects_live_contender(self):
        lock = self.root / 'update.lock'
        with patch.object(r, 'REGISTRY', self.root / 'instances.json'), patch.object(r, 'snapshot', return_value={}):
            with r.update_guard({}):
                original = lock.read_bytes()
                pid = os.fork()
                if pid == 0:
                    try:
                        r.recover_collector_lock()
                        with r.update_guard({}):
                            os._exit(2)
                    except FileExistsError:
                        os._exit(0)
                    except BaseException:
                        os._exit(3)
                self.assertEqual(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]), 0)
                self.assertEqual(lock.read_bytes(), original)
            pid = os.fork()
            if pid == 0:
                try:
                    with r.update_guard({}):
                        os._exit(17)  # Abrupt loss before context manager cleanup.
                except BaseException:
                    os._exit(3)
            self.assertEqual(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]), 17)
            self.assertEqual(r.read(lock)['pid'], pid)
            r.recover_collector_lock()
            with r.update_guard({}):
                self.assertEqual(r.read(lock)['pid'], os.getpid())
            self.assertFalse(lock.exists())

    def test_partial_lease_write_releases_only_collector_file(self):
        original = os.write
        lock = self.root / 'update.lock'
        with patch.object(r, 'REGISTRY', self.root / 'instances.json'), patch.object(r, 'snapshot', return_value={}):
            with patch.object(r.os, 'write', side_effect=lambda fd, data: original(fd, data[:4])):
                with self.assertRaisesRegex(OSError, 'incomplete retention lease'):
                    with r.update_guard({}):
                        self.fail('A partial lock must not authorize cleanup')
        self.assertFalse(lock.exists())

    def operational_fixture(self):
        prefix = self.root / 'opt'
        state = self.root / 'state'
        config = self.root / 'etc'
        for p in [prefix / 'releases', state / 'retention', config]:
            p.mkdir(parents=True)
        records = {}
        for v in ['0.3.3', '0.3.4', '0.3.5', '0.3.6']:
            p = prefix / 'releases' / v
            p.mkdir()
            (p / 'code').write_bytes(b'code' + v.encode())
            (p / 'START-HERE.txt').write_text('restore instructions')
            (p / 'manifest.json').write_text(json.dumps({'version': v, 'edition': 'server', 'platform': 'linux-x64', 'files': {'code': r.digest(p / 'code')[0]}}))
            records[v] = {'version': v, 'manifestSha256': r.digest(p / 'manifest.json')[0], 'startHereSha256': r.digest(p / 'START-HERE.txt')[0]}
            os.utime(p, (0, 0))
        r.write(config / 'retention.json', {'schema': 1, 'packages': records})
        r.write(config / 'instances.json', {'instances': []})
        r.write(state / 'retention/accepted.json', {'current': '0.3.6', 'since': 0, 'packages': {}})
        for name, value in [('PREFIX', prefix), ('STATE', state), ('REGISTRY', config / 'instances.json'), ('POLICY', config / 'retention.json'), ('REPORT', state / 'retention/latest.json')]:
            patcher = patch.object(r, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        for name, value in [('snapshot', {'current': str(prefix / 'releases/0.3.6')}), ('process_refs', []), ('configured_refs', [])]:
            patcher = patch.object(r, name, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)
        return prefix, state, config

    def test_full_transport_cleanup_keeps_modified_recent_and_referenced(self):
        prefix, state, config = self.operational_fixture()
        uploads = self.root / 'uploads'
        uploads.mkdir()
        archive = uploads / 'DueByte-Server-0.3.6-Linux-x64.tar.gz'
        archive.write_bytes(b'verified archive bytes')
        policy = r.read(config / 'retention.json')
        policy['packages']['0.3.6'].update(archiveSha256=r.digest(archive)[0], archiveBytes=archive.stat().st_size)
        r.write(config / 'retention.json', policy)
        with patch.object(r, 'UPLOADS', uploads):
            r.run(True)
            self.assertTrue(archive.exists())
            os.utime(archive, (time.time()-7200, time.time()-7200))
            with patch.object(r, 'process_refs', return_value=[str(archive)]):
                r.run(True)
                self.assertTrue(archive.exists())
            saved = archive.read_bytes()
            archive.write_bytes(b'altered')
            os.utime(archive, (0, 0))
            r.run(True)
            self.assertTrue(archive.exists())
            archive.write_bytes(saved)
            os.utime(archive, (time.time()-7200, time.time()-7200))
            result = r.run(True)
            self.assertFalse(archive.exists())
            self.assertEqual(result['freedBytes'], len(saved))

    def test_full_run_preserves_current_two_recovery_versions_and_repeats(self):
        prefix, state, config = self.operational_fixture()
        result = r.run(True)
        self.assertEqual(len(result['removed']), 1)
        self.assertEqual(sorted(p.name for p in (prefix / 'releases').iterdir()), ['0.3.4', '0.3.5', '0.3.6'])
        self.assertEqual(r.run(True)['removed'], [])

    def test_full_dry_run_has_no_deletions(self):
        prefix, state, config = self.operational_fixture()
        self.assertEqual(len(r.run(False)['removed']), 1)
        self.assertTrue((prefix / 'releases/0.3.3/code').is_file())

    def test_two_real_fixture_cleanups_accumulate_once_across_zero_and_replay(self):
        prefix, state, config = self.operational_fixture()
        uploads = self.root / 'isolated-uploads'
        uploads.mkdir()
        old = prefix / 'releases/0.3.3'
        first_bytes = sum(p.stat().st_size for p in old.rglob('*') if p.is_file())
        with patch.object(r, 'UPLOADS', uploads):
            first = r.run(True)
            self.assertEqual(first['freedBytes'], first_bytes)
            initial = r.read(r.REPORT)['history']
            self.assertEqual(initial['totalFreedBytes'], first_bytes)
            self.assertEqual(r.run(True)['freedBytes'], 0)
            self.assertEqual(r.read(r.REPORT)['history'], initial)
            archive = uploads / 'DueByte-Server-0.3.6-Linux-x64.tar.gz'
            payload = b'isolated known installation bytes' * 127
            archive.write_bytes(payload)
            os.utime(archive, (0, 0))
            policy = r.read(config / 'retention.json')
            policy['packages']['0.3.6'].update(archiveSha256=r.digest(archive)[0], archiveBytes=len(payload))
            r.write(config / 'retention.json', policy)
            second = r.run(True)
            self.assertFalse(archive.exists())
            self.assertEqual(second['freedBytes'], len(payload))
            expected = r.read(r.REPORT)['history']
            self.assertEqual(expected['totalFreedBytes'], first_bytes + len(payload))
            self.assertEqual(expected['lastPositiveAt'], second['at'])
            self.assertEqual(expected['lastPositiveBytes'], len(payload))
            r.write(r.REPORT, second)
            self.assertEqual(r.run(True)['freedBytes'], 0)
            r.write(r.REPORT, second)
            self.assertEqual(r.read(r.REPORT)['history'], expected)
            self.assertEqual(sorted(p.name for p in (prefix / 'releases').iterdir()), ['0.3.4', '0.3.5', '0.3.6'])

    def test_full_run_preserves_referenced_modified_staged_and_recent(self):
        prefix, state, config = self.operational_fixture()
        p = prefix / 'releases/0.3.3'
        with patch.object(r, 'process_refs', return_value=[str(p) + '/code']):
            self.assertEqual(r.run(True)['removed'], [])
        with patch.object(r, 'configured_refs', return_value=[str(p) + '/code']):
            self.assertEqual(r.run(True)['removed'], [])
        r.write(state / 'manual/updates/staged.json', {'descriptor': {'version': '0.3.3'}, 'top': str(p)})
        self.assertEqual(r.run(True)['removed'], [])
        (state / 'manual/updates/staged.json').unlink()
        (p / 'code').write_bytes(b'changed')
        self.assertEqual(r.run(True)['removed'], [])
        self.assertTrue((p / 'code').exists())

    def test_full_run_settles_and_unknown_current_defers(self):
        prefix, state, config = self.operational_fixture()
        r.write(state / 'retention/accepted.json', {'current': '0.3.6', 'since': time.time(), 'packages': {}})
        self.assertIn('deferred', r.run(True))
        policy = r.read(config / 'retention.json')
        del policy['packages']['0.3.6']
        r.write(config / 'retention.json', policy)
        with self.assertRaisesRegex(AssertionError, 'unrecognised'):
            r.run(True)
        self.assertTrue((prefix / 'releases/0.3.3/code').is_file())

    def test_partial_package_deletion_resumes_without_touching_recovery(self):
        prefix, state, config = self.operational_fixture()
        real_delete = r.shutil.rmtree
        def interrupted(p):
            (p / 'code').unlink()
            raise OSError('interrupted removal')
        with patch.object(r.shutil, 'rmtree', side_effect=interrupted):
            result = r.run(True)
        self.assertTrue((state / 'retention/deleting.json').exists())
        self.assertTrue((prefix / 'releases/.retired-0.3.3').exists())
        r.run(True)
        self.assertFalse((state / 'retention/deleting.json').exists())
        self.assertEqual(sorted(p.name for p in (prefix / 'releases').iterdir()), ['0.3.4', '0.3.5', '0.3.6'])

    def test_only_dead_collector_lease_is_recovered(self):
        prefix, state, config = self.operational_fixture()
        lock = config / 'update.lock'
        lock.write_text('123456')
        r.recover_collector_lock()
        self.assertTrue(lock.exists())
        r.write(lock, {'owner': 'DUEBYTE_RETENTION_V1', 'pid': os.getpid(), 'processStart': r.process_start(os.getpid())})
        r.recover_collector_lock()
        self.assertTrue(lock.exists())
        r.write(lock, {'owner': 'DUEBYTE_RETENTION_V1', 'pid': os.getpid(), 'processStart': 'prior process with reused PID'})
        r.recover_collector_lock()
        self.assertFalse(lock.exists())

    def test_future_administrative_update_is_learned_then_keeps_new_predecessors(self):
        prefix, state, config = self.operational_fixture()
        p = prefix / 'releases/0.3.7'
        p.mkdir()
        (p / 'START-HERE.txt').write_text('recovery')
        (p / 'release-config.json').write_text(json.dumps({'version': '0.3.7', 'edition': 'server', 'platform': 'linux-x64', 'networkPin': 'network', 'rootSha256': 'root'}))
        manifest = {'version': '0.3.7', 'edition': 'server', 'platform': 'linux-x64', 'files': {'release-config.json': r.digest(p / 'release-config.json')[0]}}
        (p / 'manifest.json').write_text(json.dumps(manifest))
        policy = r.read(config / 'retention.json')
        policy.update(networkPin='network', rootSha256='root')
        r.write(config / 'retention.json', policy)
        with patch.object(r, 'snapshot', return_value={'current': str(p)}):
            self.assertIn('deferred', r.run(True))
            accepted = r.read(state / 'retention/accepted.json')
            self.assertIn('0.3.7', accepted['packages'])
            accepted['since'] = 0
            r.write(state / 'retention/accepted.json', accepted)
            result = r.run(True)
        self.assertEqual(result['protectedVersions'], ['0.3.5', '0.3.6', '0.3.7'])
        self.assertEqual(sorted(x.name for x in (prefix / 'releases').iterdir()), ['0.3.5', '0.3.6', '0.3.7'])

    def test_transport_archive_exact_bytes_and_unknown_member_rejected(self):
        p = self.root / 'file'
        p.write_bytes(b'checked runtime')
        archive = self.root / 'package.tar.gz'
        with tarfile.open(archive, 'w:gz') as tar:
            tar.add(p, arcname='Package/file')
        self.assertEqual(r.verified_archive(archive, 'Package', {'file': r.digest(p)[0]}), r.digest(archive))
        with self.assertRaises(AssertionError):
            r.verified_archive(archive, 'Package', {'file': '0' * 64})
        with self.assertRaises(AssertionError):
            r.verified_archive(archive, 'Package', {'other': r.digest(p)[0]})

    def test_changed_storage_format_defers_all_removal(self):
        prefix, state, config = self.operational_fixture()
        policy = r.read(config / 'retention.json')
        policy.update(storageFormat='old', historyStorageFormats=[0, 1])
        r.write(config / 'retention.json', policy)
        r.write(prefix / 'releases/0.3.6/release-config.json', {'storageFormat': 'new', 'historyStorageFormats': [0, 1, 2]})
        with self.assertRaisesRegex(AssertionError, 'storage compatibility'):
            r.run(True)
        self.assertTrue((prefix / 'releases/0.3.3/code').is_file())


if __name__ == '__main__':
    unittest.main(verbosity=2)
