import {plainResourcePath} from "/js/resources/common.js";
// Verified resource catalog: existing offline packs plus the 0.3.3 supplemental assets.
export const CDN_CONFIG_URL = '/data/cdn-resource-config-033-a17b07c6520d.json';
export const CDN_CONFIG_SHA256 = 'a17b07c6520d6de533e696772d1e356ddb5671002cd0b93a60763865a2fdf8e2';
export const CDN_VERSION = 'f24bdbe996fd';
export const CDN_CACHE = 'stronghold-resources-v1-all';
let configPromise;
const HEX_LUT = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
export async function digest(bytes, algorithm = 'SHA-256') {
  const u8 = new Uint8Array(await crypto.subtle.digest(algorithm, bytes));
  let out = '';
  for (let i = 0; i < u8.length; i++) out += HEX_LUT[u8[i]];
  return out;
}
async function fetchVerifiedConfigBytes() {
  const CACHE = 'stronghold-cdn-config-v1';
  const key = new URL('/__sp-cdn-config__/' + CDN_CONFIG_SHA256, globalThis.location.origin).href;
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (error) { cache = null; }
  try {
    if (cache) {
      const hit = await cache.match(key);
      if (hit) {
        if (hit.headers.get('X-SP-SHA256') === CDN_CONFIG_SHA256) return await hit.arrayBuffer();
        const stored = await hit.arrayBuffer();
        if (await digest(stored) === CDN_CONFIG_SHA256) {
          try { await cache.put(key, new Response(stored, { headers: { 'Content-Type': 'application/json', 'X-SP-SHA256': CDN_CONFIG_SHA256 } })); } catch {}
          return stored;
        }
        await cache.delete(key).catch(() => {});
      }
    }
  } catch (error) { /* an unusable cache must never block play */ }
  const response = await fetch(CDN_CONFIG_URL);
  if (!response.ok || response.type === 'opaque') throw new Error('资源 CDN 暂不可用，可导入 QQ 群资源包备用');
  const fresh = await response.arrayBuffer();
  if (await digest(fresh) !== CDN_CONFIG_SHA256) throw new Error('资源 CDN 配置校验失败');
  if (cache) {
    try {
      await cache.put(key, new Response(fresh, { headers: { 'Content-Type': 'application/json', 'X-SP-SHA256': CDN_CONFIG_SHA256 } }));
    } catch (error) { /* a full quota must never block play */ }
  }
  return fresh;
}
export function loadCdnConfig() {
  if (!configPromise) configPromise = (async () => {
    const bytes = await fetchVerifiedConfigBytes();
    const config = JSON.parse(new TextDecoder().decode(bytes));
    if (config.version !== CDN_VERSION || config.base !== 'https://disabled.invalid' || Object.keys(config.files || {}).length !== 46347)
      throw new Error('资源 CDN 版本不匹配');
    if (Array.isArray(config.localFiles)) config._localSet = new Set(config.localFiles);
    return config;
  })().catch(error => { configPromise = null; throw error; });
  return configPromise;
}
// CDN_HEALTH_BEGIN: shared verbatim by the resource module and classic service worker.
function createCdnHealth(now = Date.now) {
  const sources = new Map(), files = new Map();
  const fileId = (origin, key) => origin + '\n' + key;
  return {
    acquire(origin, key) {
      const time = now(), id = fileId(origin, key), blocked = files.get(id);
      if (blocked > time) return null;
      if (blocked !== undefined) files.delete(id);
      let source = sources.get(origin);
      if (!source) sources.set(origin, source = { failures: 0, until: 0, probing: false });
      if (source.until > time || source.probing) return null;
      const probe = source.until > 0;
      if (probe) source.probing = true;
      return { origin, key, source, probe };
    },
    release(ticket) { if (ticket.probe) ticket.source.probing = false; },
    success(ticket) {
      ticket.source.failures = 0;
      ticket.source.until = 0;
      ticket.source.probing = false;
      files.delete(fileId(ticket.origin, ticket.key));
    },
    failure(ticket, kind) {
      const time = now(), source = ticket.source;
      if (kind === 'missing' || kind === 'integrity' || kind === 'permission') {
        const id = fileId(ticket.origin, ticket.key);
        files.delete(id);
        files.set(id, time + (kind === 'missing' ? 120000 : 30000));
        while (files.size > 512) files.delete(files.keys().next().value);
      }
      // A missing or mismatched file says nothing about unrelated files on this source.
      if (kind !== 'missing' && kind !== 'integrity') {
        source.failures = Math.min(4, source.failures + 1);
        if (source.failures >= 2) source.until = time + Math.min(120000, 30000 * 2 ** (source.failures - 2));
      } else if (ticket.probe) {
        // The source answered: release its origin-wide network cooldown; keep this file blocked.
        source.failures = 0;
        source.until = 0;
      }
      source.probing = false;
    },
  };
}
const cdnHealth = createCdnHealth();
// CDN_HEALTH_END

export async function cdnResource(path, { signal, fetcher = fetch } = {}) {
  const config = await loadCdnConfig();
  path=plainResourcePath(path);
  const row = config.files[path];
  if (!row) throw new Error('资源不在当前版本清单中');
  const [hash, size, key, sha256] = row;
  if (!key.startsWith('assets/') && !key.startsWith('fonts/')) throw new Error('资源路径无效');
  const origin = 'https://disabled.invalid';
  let keys = [key];
  if (config._localSet ? config._localSet.has(path) : config.localFiles?.includes(path)) {
    keys = ['_v024/primary-cdn-local-256-a17b07c6520d/' + key];
  } else if (key === 'assets/local/sp-crisis-20261021-a94f75cbeb5d/crisis-intro.mp4') {
    keys.push('assets/videos/crisis-intro.mp4');
  }
  let lastError;
  for (const cdnKey of keys) {
    const ticket=cdnHealth.acquire(origin,cdnKey);
    if(!ticket){lastError ||= Error('资源源站正在冷却，将自动恢复探测');continue;}
    let failureKind='network';
    if(signal?.aborted){cdnHealth.release(ticket);throw signal.reason||new DOMException('已暂停','AbortError');}
    const controller=new AbortController(),abort=()=>controller.abort(signal.reason);
    signal?.addEventListener('abort',abort,{once:true});
    let timer=setTimeout(()=>controller.abort(new DOMException('CDN连接超时','TimeoutError')),12000);
    try{
      const url=origin+'/'+cdnKey.split('/').map(encodeURIComponent).join('/')+'?v='+sha256.slice(0,16);
      const response=await fetcher(url,{signal:controller.signal,mode:'cors',credentials:origin===globalThis.location.origin?'same-origin':'omit',referrerPolicy:'origin'});
      clearTimeout(timer);
      timer=setTimeout(()=>controller.abort(new DOMException('CDN下载超时','TimeoutError')),60000);
      if(!response.ok||response.type==='opaque'){
        failureKind=response.status===404||response.status===410?'missing':response.status===403?'permission':'network';
        try{await response.body?.cancel();}catch{}
        throw Error('CDN返回 '+response.status);
      }
      const bytes=await response.arrayBuffer();
      if(bytes.byteLength!==size||await digest(bytes)!==sha256){failureKind='integrity';throw Error('素材大小或SHA256校验失败');}
      cdnHealth.success(ticket);
      const headers=new Headers(response.headers);headers.delete('Content-Encoding');headers.delete('Content-Range');
      headers.set('Content-Length',String(size));headers.set('X-SP-Resource','1');headers.set('X-SP-Resource-Hash',hash);headers.set('Cache-Control','public, max-age=31536000, immutable');
      return new Response(bytes,{status:200,headers});
    }catch(error){if(signal?.aborted){cdnHealth.release(ticket);throw signal.reason||error;}cdnHealth.failure(ticket,failureKind);lastError=error;}
    finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  throw new Error('资源下载失败：'+path+'（'+(lastError?.message||'网络异常')+'）');
}
export function waitCdnWorker(signal, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const workers = navigator.serviceWorker;
    let interval, timer;
    const ports = new Set();
    const clean = () => { clearInterval(interval);clearTimeout(timer);signal?.removeEventListener('abort', abort);for (const port of ports) port.close(); };
    const abort = () => { clean();reject(signal.reason || new DOMException('已暂停', 'AbortError')); };
    const ping = () => {
      if (!workers?.controller) return;
      const channel = new MessageChannel();ports.add(channel.port1);
      channel.port1.onmessage = event => {
        channel.port1.close();ports.delete(channel.port1);
        if (event.data?.version === CDN_VERSION && event.data?.ready) { clean();resolve(); }
      };
      workers.controller.postMessage({ t: 'sp.cdn.ready' }, [channel.port2]);
    };
    signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => { clean();reject(new Error('资源加载服务未就绪，请手动刷新后重试')); }, timeoutMs);
    interval = setInterval(ping, 1000);ping();if (signal?.aborted) abort();
  });
}
