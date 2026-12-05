import {join} from 'node:path';
import {readStorageFile} from './home-storage.mjs';
import {ownerDirectory} from './owner-storage-sync.mjs';

const positive = n => Number.isSafeInteger(n) && n > 0;
const within = (n,total) => positive(total) && Number.isSafeInteger(n) && n >= 0 && n <= total;
const idPattern = /^[0-9a-f]{64}$/;

export function hostResourceIndex(feed,now) {
  const index = new Map();
  if (feed?.schema !== 1 || !Array.isArray(feed.hosts)) return index;
  for (const host of feed.hosts.slice(0,32)) {
    if (!Array.isArray(host?.nodeIds) || typeof host.name !== 'string' || host.name.length > 64) continue;
    const ids = new Set(host.nodeIds.filter(id => typeof id === 'string' && idPattern.test(id)));
    const at = positive(host.at) && host.at <= now + 60_000 ? host.at : null;
    const stale = !at || host.unavailable === true || now-at > 45*60_000;
    const row = {name:host.name, shared:ids.size, at, stale};
    if (!stale) {
      if (within(host.ramAvailable,host.ramTotal)) {
        row.ramUsed = host.ramTotal-host.ramAvailable;
        row.ramTotal = host.ramTotal;
      }
      if (within(host.free,host.total)) {
        row.free = host.free; row.total = host.total;
        if (Number.isSafeInteger(host.rate)) row.rate = host.rate;
      }
      if (['ok','stale','deferred','unknown'].includes(host.cleanup)) row.cleanup = host.cleanup;
    }
    for (const id of ids) index.set(id,index.has(id) ? null : row);
  }
  return index;
}

export function createWalletResourceView(directory) {
  let nextRead = 0, index = new Map();
  return function withResources(snapshot,now=Date.now()) {
    if (!snapshot?.nodes?.length) return snapshot;
    if (now >= nextRead || now < nextRead-30_000) {
      index = hostResourceIndex(readStorageFile(join(directory ?? ownerDirectory(),'owner-server-storage.json'),{}),now);
      nextRead = now+30_000;
    }
    return {...snapshot,nodes:snapshot.nodes.map(node => node.kind === 'server'
      ? {...node,hostResources:index.get(node.id) ?? null} : node)};
  };
}
