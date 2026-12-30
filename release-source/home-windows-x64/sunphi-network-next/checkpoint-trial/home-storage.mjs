import {statfsSync, readFileSync, writeFileSync, renameSync, statSync} from 'node:fs';
import {join} from 'node:path';

export const GiB = 1024 ** 3;
const hour = 3600_000, day = 24 * hour;

export function sampleHistory(points, at, free, total) {
  const valid = Array.isArray(points) ? points.filter(p => Array.isArray(p) && p.length === 3 &&
    p.every(Number.isSafeInteger) && p[0] > at - 8 * day && p[0] <= at &&
    p[1] >= 0 && p[1] <= total && p[2] === total).slice(-195) : [];
  const last = valid.at(-1);
  // Capacity changes, long observation gaps and large cleanups start a new baseline.
  if (!last || at - last[0] > 6 * hour || free - last[1] > Math.max(GiB / 2, total * .005)) return [[at, free, total]];
  if (at - last[0] >= hour) valid.push([at, free, total]);
  return valid;
}

export function diskForecast(points) {
  if (points.length < 3 || points.at(-1)[0] - points[0][0] < 2 * day) return null;
  const rates = [];
  for (let i = 0; i < points.length; i++) {
    const previous = points.slice(0, i).findLast(p => points[i][0] - p[0] >= day);
    if (previous) rates.push((previous[1] - points[i][1]) * day / (points[i][0] - previous[0]));
  }
  rates.sort((a,b) => a-b);
  return rates.length ? Math.round(rates[Math.floor(rates.length / 2)]) : null;
}

export function readStorageFile(path, fallback) {
  try {
    if (statSync(path).size <= 256 * 1024) return JSON.parse(readFileSync(path, 'utf8'));
  } catch {}
  return fallback;
}

export function writeStorageFile(path, data) {
  const tmp = path + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(data), {mode: 0o600});
  renameSync(tmp, path);
}

export function homeStorage(state, ownerDir, readOnly=false) {
  const historyPath = join(state, 'home-disk-history.json');
  let points = readStorageFile(historyPath, []), cached, sampled = 0;
  return () => {
    const at = Date.now();
    if (cached && at >= sampled && at - sampled < 60000) return cached;
    sampled = at;
    let local = null;
    try {
      const fs = statfsSync(state), free = fs.bavail * fs.bsize, total = fs.blocks * fs.bsize;
      if (total > 0 && free >= 0 && free <= total) {
        const next = sampleHistory(points, at, free, total);
        local = {at, free, total, rate: diskForecast(next)};
        if (!readOnly && JSON.stringify(next) !== JSON.stringify(points)) {
          points = next;
          try { writeStorageFile(historyPath, next); } catch {}
        }
      }
    } catch {}
    if (!ownerDir) return cached = {local};
    const feed = readStorageFile(join(ownerDir, 'owner-server-storage.json'), {});
    const servers = feed?.schema === 1 && Array.isArray(feed.hosts) ? feed.hosts.slice(0,32)
      .filter(r=>r && typeof r.name==='string' && r.name.length<=64)
      .map(({name,free,total,at,rate,historyRate,cleanup,unavailable})=>({name,free,total,at,rate,historyRate,cleanup,unavailable})) : [];
    return cached = {local, servers};
  };
}
