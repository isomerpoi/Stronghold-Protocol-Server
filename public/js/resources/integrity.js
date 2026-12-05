// public/js/resources/integrity.js — 设置 →「检查游戏完整性」: compare the resource pack this browser keeps (Cache Storage
// `CACHE_NAME`, filled by a local pack import — bundle.js — or the general packs / online prefetch — guichengMaps.js,
// onlineCache.js) with the resource manifest, and repair what is missing or damaged.
//
// A manifest entry `{ url, size, hash }` is stored under `absoluteUrl(url)` (the canonical path: no `~<16 hex>/` prefix
// — common.js plainResourcePath — and no query; `/media/…` requests are answered from these `/assets/audio/…` entries,
// resource-sw.js mediaCandidates), with the headers `X-SP-Resource: 1` (the worker serves nothing without it),
// `X-SP-Resource-Hash` = the manifest hash and `Content-Length` = the size. `hash` is the first 12 hex digits of the
// SHA-1 of the file's bytes (store.js digestOf, bundle.js). The quick check reads those headers only; the full check
// also reads every body and hashes it (one or two files at a time: at most ~48 MiB in memory).
//
// A repair deletes the bad entries and fetches only those again through the verified CDN path the game itself uses
// (cdn.js cdnResource: size + SHA-256 against the signed catalogue), under the same Web Lock as an import or a
// prefetch (index.js DOWNLOAD_LOCK), so two tabs never write the cache at once. No DOM, no Preact.

import { CACHE_NAME, absoluteUrl, indexUrl, checkAbort, isQuotaError } from '/js/resources/common.js';
import { resourceStep } from '/js/resources/async.js';
import { resourceContext, DOWNLOAD_LOCK } from '/js/resources/index.js';
import { RECEIPT_PATH } from '/js/resources/bundle.js';
import { cdnResource } from '/js/resources/cdn.js';

/** Files probed per batch; the main thread is yielded between two batches. */
const BATCH = 96;
/** Bad files listed by name in the result (the counts are always exact). */
const MAX_LISTED = 200;

const sha1Prefix = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))]
  .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
const yieldMain = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The receipt a complete pack leaves in the cache (bundle.js importResourcePack / guichengMaps.js preloadGeneralPacks). */
async function readReceipt(cache, origin) {
  try {
    const res = await cache.match(absoluteUrl(RECEIPT_PATH, origin));
    const doc = res ? await res.json() : null;
    return doc && typeof doc === 'object' ? doc : null;
  } catch { return null; }
}

/**
 * Where this browser stands before any file is compared.
 * @returns {Promise<{ state: 'ready'|'none'|'old'|'unsupported'|'error', message?: string, manifest?: any, receipt?: any }>}
 *   `none`: no complete pack was ever saved (online mode: files load on demand, nothing to check);
 *   `old`: a pack of an earlier manifest (the game fills the newer files online).
 */
export async function integrityPrecheck({ caches = globalThis.caches, origin = globalThis.location?.origin } = {}) {
  const ctx = await resourceContext();
  if (ctx.unsupported) return { state: 'unsupported', message: ctx.unsupported };
  if (ctx.error || !ctx.manifest) return { state: 'error', message: ctx.error || '资源清单不可用' };
  // never create the cache just to look into it
  if (typeof caches?.has === 'function' && !(await caches.has(CACHE_NAME))) return { state: 'none', manifest: ctx.manifest };
  const cache = await caches.open(CACHE_NAME);
  const receipt = await readReceipt(cache, origin);
  if (!receipt || receipt.source !== 'local-file') return { state: 'none', manifest: ctx.manifest };
  if (receipt.manifest !== ctx.manifest.version) return { state: 'old', manifest: ctx.manifest, receipt };
  return { state: 'ready', manifest: ctx.manifest, receipt };
}

/**
 * Compare every manifest file with its cache entry.
 * @param {any} manifest the validated resource manifest (integrityPrecheck)
 * @param {{ deep?: boolean, signal?: AbortSignal, onProgress?: (p: { checked: number, total: number, ok: number,
 *   missing: number, damaged: number }) => void, caches?: any, origin?: string }} [opts]
 * @returns {Promise<{ total: number, checked: number, ok: number, missing: number, damaged: number, bad: any[],
 *   reasons: Record<string, number>, deep: boolean, ms: number }>} `bad`: the files to repair ({ url, reason })
 */
export async function checkIntegrity(manifest, { deep = false, signal, onProgress, caches = globalThis.caches, origin = globalThis.location?.origin } = {}) {
  const started = Date.now();
  const files = manifest.files;
  const io = (task, label) => resourceStep(task, { signal, timeoutMs: deep ? 60000 : 15000, label });
  const cache = await io(() => caches.open(CACHE_NAME), '打开本机缓存');
  const reasons = { missing: 0, size: 0, hash: 0, header: 0, unreadable: 0 };
  const bad = [];
  let checked = 0, ok = 0, lastReport = 0;
  const counts = () => ({ checked, total: files.length, ok, missing: reasons.missing, damaged: checked - ok - reasons.missing });
  const report = (force) => {
    const now = Date.now();
    if (!force && now - lastReport < 100) return;
    lastReport = now;
    onProgress?.(counts());
  };
  const verdict = async (file) => {
    const hit = await io(() => cache.match(absoluteUrl(file.url, origin)), '检查单个缓存文件');
    if (!hit) return 'missing';
    const headersOk = hit.headers.get('X-SP-Resource') === '1' && hit.headers.get('X-SP-Resource-Hash') === file.hash;
    const sizeOk = hit.headers.get('Content-Length') === String(file.size);
    if (!deep) {
      hit.body?.cancel().catch(() => {}); // headers only: release the body stream at once
      return !headersOk ? 'header' : !sizeOk ? 'size' : null;
    }
    let bytes;
    try { bytes = await io(() => hit.arrayBuffer(), '读取缓存文件'); } catch (err) {
      if (err?.name === 'AbortError') throw err;
      return 'unreadable';
    }
    if (bytes.byteLength !== file.size) return 'size';
    if ((await sha1Prefix(bytes)) !== file.hash) return 'hash';
    return headersOk && sizeOk ? null : 'header';
  };
  report(true);
  const lanes = deep ? 2 : 8;
  for (let start = 0; start < files.length; start += BATCH) {
    checkAbort(signal);
    const batch = files.slice(start, start + BATCH);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(lanes, batch.length) }, async () => {
      for (let i = next++; i < batch.length; i = next++) {
        checkAbort(signal);
        const file = batch[i];
        let reason;
        try { reason = await verdict(file); } catch (err) {
          if (err?.name === 'AbortError' || signal?.aborted) throw err;
          reason = 'unreadable'; // a timed-out / failing Cache API read: the entry cannot be served either
        }
        checked++;
        if (!reason) ok++;
        else {
          reasons[reason]++;
          bad.push({ url: file.url, size: file.size, hash: file.hash, reason });
        }
        report(false);
      }
    }));
    report(true);
    // Yield the main thread so the progress bar and 取消 stay responsive (an iPad scans ~14 000 entries).
    await yieldMain();
  }
  checkAbort(signal);
  const c = counts();
  return { ...c, bad, listed: bad.slice(0, MAX_LISTED), reasons, deep, ms: Date.now() - started };
}

/** Run `job` under the download lock; `{ busy: true }` while another tab (or an import of this one) holds it. */
async function withDownloadLock(job, signal) {
  const locks = globalThis.navigator?.locks;
  if (!locks || typeof locks.request !== 'function') return job();
  return locks.request(DOWNLOAD_LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return { busy: true };
    checkAbort(signal);
    return job();
  });
}

/**
 * Delete the bad entries and download exactly those files again (CDN, verified), then — once every file of the
 * manifest is present — rewrite the index the entry check reuses (preload.js checkEntry) when it no longer matches.
 * @param {any} manifest
 * @param {{ url: string, size: number, hash: string }[]} bad from checkIntegrity
 * @param {{ signal?: AbortSignal, onProgress?: (p: { done: number, total: number, failed: number }) => void,
 *   fetcher?: (url: string, o: { signal: AbortSignal }) => Promise<Response>, caches?: any, origin?: string }} [opts]
 * @returns {Promise<{ busy?: boolean, repaired: number, failed: number, failures: { url: string, message: string }[] }>} every failed file
 */
export function repairIntegrity(manifest, bad, { signal, onProgress, fetcher = cdnResource, caches = globalThis.caches, origin = globalThis.location?.origin } = {}) {
  return withDownloadLock(async () => {
    const cache = await caches.open(CACHE_NAME);
    let done = 0, repaired = 0, lastReport = 0;
    const failures = [];
    const report = (force) => {
      const now = Date.now();
      if (!force && now - lastReport < 120) return;
      lastReport = now;
      onProgress?.({ done, total: bad.length, failed: failures.length });
    };
    const one = async (file) => {
      checkAbort(signal);
      const key = absoluteUrl(file.url, origin);
      try {
        // A damaged entry must not keep answering while the new copy downloads (the worker serves any X-SP-Resource).
        await resourceStep(() => cache.delete(key), { signal, timeoutMs: 15000, label: '删除损坏文件' });
        const response = await resourceStep((s) => fetcher(file.url, { signal: s }), { signal, timeoutMs: 150000, label: '下载资源' });
        checkAbort(signal);
        if (response.headers.get('X-SP-Resource-Hash') !== file.hash || Number(response.headers.get('Content-Length')) !== file.size) {
          throw new Error('资源清单不匹配');
        }
        await resourceStep(() => cache.put(key, response), { signal, timeoutMs: 15000, label: '保存资源' });
        repaired++;
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) throw err;
        if (isQuotaError(err)) throw err;
        failures.push({ url: file.url, message: String(err?.message || err) });
      }
      done++;
      report(false);
    };
    report(true);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, bad.length) }, async () => {
      for (let i = next++; i < bad.length; i = next++) await one(bad[i]);
    }));
    report(true);
    if (!failures.length) await refreshIndex(cache, manifest, origin, signal);
    return { repaired, failed: failures.length, failures };
  }, signal);
}

/** Rewrite the stored index (url → hash) when it no longer describes this manifest — what checkEntry trusts. */
async function refreshIndex(cache, manifest, origin, signal) {
  let doc = null;
  try { doc = await (await cache.match(indexUrl(origin)))?.json(); } catch { doc = null; }
  const files = Object.fromEntries(manifest.files.map((f) => [absoluteUrl(f.url, origin), f.hash]));
  const current = doc?.version === 1 && doc.manifest === manifest.version &&
    manifest.files.every((f) => doc.files?.[absoluteUrl(f.url, origin)] === f.hash);
  checkAbort(signal);
  if (current) return;
  await cache.put(indexUrl(origin), new Response(JSON.stringify({ version: 1, manifest: manifest.version, files }),
    { headers: { 'Content-Type': 'application/json' } }));
}
