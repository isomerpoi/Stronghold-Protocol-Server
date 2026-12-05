// Standalone classic worker for mobile browser compatibility.
(function () {
/** Keep CDN/local-pack cache keys stable when upstream supplies a content-hashed URL. */
function plainResourcePath(value){return String(value||'').replace(/^(\/(?:assets|fonts|media)\/)~[0-9a-f]{16}\//,'$1');}

// public/js/resources/common.js — shared pieces of the optional asset preload (docs/ASSETS.md「Preload」).
const CACHE_PREFIX = 'stronghold-resources-v1-';
const CACHE_NAME = CACHE_PREFIX + 'all';
const LEGACY_CACHE = 'stronghold-assets-v0.2.1';
const INDEX_PATH = '/__sp-resource-index__';
const HASH_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const CONTENT_HASH_RE = /^[0-9a-f]{12}$/;
const RESOURCES_FORMAT = 1;
const MAX_FILE_BYTES = 24 * 1024 * 1024;
const TIER_ESSENTIAL = 1;
const TIER_REST = 2;
const MANIFEST_URL = '/data/resource-manifest.json';
const SW_URL = '/resource-sw.js';

const MEDIA_PREFIX = '/media/';
const AUDIO_EXTS = Object.freeze(['.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav']);

const RESOURCE_MIME = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  atlas: 'text/plain; charset=utf-8',
  obj: 'text/plain; charset=utf-8',
  skel: 'application/octet-stream',
  bin: 'application/octet-stream',
});

function resourceType(url) {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(url || ''));
  return m ? RESOURCE_MIME[m[1].toLowerCase()] || null : null;
}

function isResourcePath(pathname) {
  const p = plainResourcePath(pathname);
  if (p.startsWith('/build/')) return false;
  return /\/(?:assets|fonts)\//.test(p) || p.startsWith(MEDIA_PREFIX);
}

function mediaCandidates(pathname) {
  const p = plainResourcePath(pathname);
  if (!p.startsWith(MEDIA_PREFIX)) return [];
  const rest = p.slice(MEDIA_PREFIX.length);
  if (!rest || rest.endsWith('/')) return [];
  const segments = rest.split('/').filter((s) => s.length > 0);
  if (!segments.length || segments.some((s) => s === '.' || s === '..' || s.startsWith('.') || s.endsWith('.'))) return [];
  const last = segments[segments.length - 1];
  const given = AUDIO_EXTS.find((e) => last.toLowerCase().endsWith(e)) || '';
  const stem = given ? last.slice(0, -given.length) : last;
  if (!stem) return [];
  const name = [...segments.slice(0, -1), stem].join('/');
  const order = given ? [given, ...AUDIO_EXTS.filter((e) => e !== given)] : AUDIO_EXTS;
  return order.map((ext) => `/assets/audio/${name}${ext}`);
}

function isResourceUrl(url) {
  if (typeof url !== 'string' || url.length === 0 || url.length > 512) return false;
  if (/[\s?#\\"'<>\u0000-\u001f]/.test(url)) return false;
  let pathname = url;
  if (!url.startsWith('/') || url.startsWith('//')) {
    if (!/^https?:\/\//i.test(url)) return false;
    try { pathname = new URL(url).pathname; } catch { return false; }
  }
  if (pathname.startsWith(MEDIA_PREFIX)) return false;
  return isResourcePath(pathname) && !!resourceType(pathname);
}

function cacheName(version) {
  return CACHE_PREFIX + String(version || 'none');
}

function absoluteUrl(url, origin = globalThis.location?.origin || 'http://localhost') {
  try { return new URL(String(url), origin).href; } catch { return null; }
}

function indexUrl(origin = globalThis.location?.origin || 'http://localhost') {
  return absoluteUrl(INDEX_PATH, origin) || INDEX_PATH;
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ['KiB', 'MiB', 'GiB', 'TiB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function validateManifest(m) {
  if (!m || typeof m !== 'object' || m.format !== RESOURCES_FORMAT) throw new Error('资源清单格式不受支持');
  if (typeof m.version !== 'string' || !m.version) throw new Error('资源清单缺少版本号');
  if (!Array.isArray(m.files)) throw new Error('资源清单缺少文件列表');
  if (m.files.length > 50000) throw new Error('资源清单过大');
  for (const f of m.files) {
    if (!f || typeof f !== 'object' || !isResourceUrl(f.url)) throw new Error(`资源清单条目无效：${String(f && f.url).slice(0, 80)}`);
    if (f.tier !== TIER_ESSENTIAL && f.tier !== TIER_REST) throw new Error(`资源清单条目缺少分层：${f.url.slice(0, 80)}`);
    if (f.size != null && (!Number.isSafeInteger(f.size) || f.size < 0)) throw new Error(`资源大小无效：${f.url.slice(0, 80)}`);
    if (f.hash != null && (typeof f.hash !== 'string' || !HASH_RE.test(f.hash))) throw new Error(`资源指纹无效：${f.url.slice(0, 80)}`);
  }
  return m;
}

function isQuotaError(err) {
  if (!err) return false;
  if (err.name === 'QuotaExceededError') return true;
  return /quota|disk|storage.*(?:full|exceed)/i.test(String(err.message || ''));
}

function abortError(reason = 'aborted') {
  const err = new Error(reason);
  err.name = 'AbortError';
  return err;
}

function checkAbort(signal) {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : abortError(String(signal.reason ?? 'aborted'));
}

async function rangeResponse(response, range) {
  const data = await response.arrayBuffer();
  const length = data.byteLength;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(range || '').trim());
  let start;
  let end;
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(0, length - Number(m[2]));
    end = m[1] && m[2] ? Math.min(length - 1, Number(m[2])) : length - 1;
  }
  const headers = new Headers(response.headers);
  headers.set('Accept-Ranges', 'bytes');
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= length) {
    headers.set('Content-Range', `bytes */${length}`);
    return new Response(null, { status: 416, statusText: 'Range Not Satisfiable', headers });
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${length}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(data.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers });
}

const RECEIPT_PATH = '/__sp-imported-resource-pack__';
const VALID_PACK_COUNTS = Object.freeze({
  "02a466edd43d": 13079, "223156dea277": 13886, "f3216bd82a48": 13889, "5a13d96f84e4": 13889,
  "db5e64212ecb": 13877, "62e9f2c0bd45": 14012, "5da239c7bc05": 14012, "d3c900386eba": 14012,
});

const HEX_LUT = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
async function digest(bytes, algorithm = 'SHA-256') {
  const u8 = new Uint8Array(await crypto.subtle.digest(algorithm, bytes));
  let out = '';
  for (let i = 0; i < u8.length; i++) out += HEX_LUT[u8[i]];
  return out;
}

const openCaches = new Map();
function getCache(name, cachesObj = globalThis.caches) {
  if (cachesObj !== globalThis.caches) return cachesObj.open(name);
  let p = openCaches.get(name);
  if (!p) {
    p = cachesObj.open(name).catch((err) => { openCaches.delete(name); throw err; });
    openCaches.set(name, p);
  }
  return p;
}

let cachedReceiptState = { until: 0, origin: '', valid: false };
async function hasValidLocalReceipt(cache, origin) {
  const now = Date.now();
  if (cachedReceiptState.origin === origin && cachedReceiptState.until > now) {
    return cachedReceiptState.valid;
  }
  let valid = false;
  try {
    const receipt = await cache.match(absoluteUrl(RECEIPT_PATH, origin));
    const doc = await receipt?.json();
    valid = !!(doc?.source === 'local-file' && Object.prototype.hasOwnProperty.call(VALID_PACK_COUNTS, doc.manifest) && VALID_PACK_COUNTS[doc.manifest] === doc.count);
  } catch {
    valid = false;
  }
  cachedReceiptState = { until: now + (valid ? 60000 : 15000), origin, valid };
  return valid;
}

async function handleResourceRequest(request, { caches = globalThis.caches, sharedCache = null } = {}) {
  if (!request || request.method !== 'GET') return null;
  let url; try { url = new URL(request.url); } catch { return null; }
  url.pathname = plainResourcePath(url.pathname);
  if (!isResourcePath(url.pathname)) return null;
  const missing = () => new Response('必须导入完整资源包；QQ 群 （本地版不提供）', { status: 412,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (!caches) return missing();
  try {
    const cache = sharedCache || await getCache(CACHE_NAME, caches);
    const receiptOk = caches === globalThis.caches
      ? await hasValidLocalReceipt(cache, url.origin)
      : await (async () => {
          const receipt = await cache.match(absoluteUrl(RECEIPT_PATH, url.origin));
          const doc = await receipt?.json();
          return !!(doc?.source === 'local-file' && Object.prototype.hasOwnProperty.call(VALID_PACK_COUNTS, doc.manifest) && VALID_PACK_COUNTS[doc.manifest] === doc.count);
        })();
    if (!receiptOk) return missing();
    const candidates = mediaCandidates(url.pathname);
    url.search = ''; const directKeys = candidates.length ? candidates.map(p => new URL(p, url).href) : [url.href];
    const keys = [...new Set(directKeys.flatMap(key => [key, key.replace(/%5B/gi, '[').replace(/%5D/gi, ']')]))];
    for (const key of keys) {
      const hit = await cache.match(key);
      if (!hit || hit.headers.get('X-SP-Resource') !== '1') continue;
      const range = request.headers.get('Range'); return range ? await rangeResponse(hit, range) : hit;
    }
    return missing();
  } catch { return missing(); }
}

// Verified resource catalog: existing offline packs plus the 0.3.3 supplemental assets.
const CDN_CONFIG_URL = '/data/cdn-resource-config-033-a17b07c6520d.json';
const CDN_CONFIG_SHA256 = 'a17b07c6520d6de533e696772d1e356ddb5671002cd0b93a60763865a2fdf8e2';
const CDN_VERSION = 'f24bdbe996fd';
const CDN_CACHE = 'stronghold-resources-v1-all';
let configPromise;
let resolvedConfig = null;
const COLD_LOCAL_SET = new Set(["/assets/audio/sfx/player/p_atk/p_atk_archet_s_cast.mp3","/assets/audio/sfx/player/p_atk/p_atk_asndgr_n.mp3","/assets/audio/sfx/player/p_atk/p_atk_carbine_n.mp3","/assets/audio/sfx/player/p_atk/p_atk_frbytrtn_p.mp3","/assets/audio/sfx/player/p_atk/p_atk_insasn_h_2.mp3","/assets/audio/sfx/player/p_atk/p_atk_insasn_s_2.mp3","/assets/audio/sfx/player/p_atk/p_atk_javelinthrow_s.mp3","/assets/audio/sfx/player/p_atk/p_atk_katanawave_n.mp3","/assets/audio/sfx/player/p_atk/p_atk_krossbow_n.mp3","/assets/audio/sfx/player/p_atk/p_atk_lightning_n.mp3","/assets/audio/sfx/player/p_atk/p_atk_machete_fire.mp3","/assets/audio/sfx/player/p_atk/p_atk_prlfrhlrdrls.mp3","/assets/audio/sfx/player/p_atk/p_atk_richfan_s.mp3","/assets/audio/sfx/player/p_atk/p_atk_robotsaw_n.mp3","/assets/audio/sfx/player/p_atk/p_atk_shotgun_double.mp3","/assets/audio/sfx/player/p_atk/p_atk_shphrt_s_1.mp3","/assets/audio/sfx/player/p_atk/p_atk_sndshotgun_nreload.mp3","/assets/audio/sfx/player/p_atk/p_atk_staplegun_s.mp3","/assets/audio/sfx/player/p_atk/p_atk_vwgun_h_1.mp3","/assets/audio/sfx/player/p_imp/p_imp_asndgr_n.mp3","/assets/audio/sfx/player/p_imp/p_imp_brightensword_s.mp3","/assets/audio/sfx/player/p_imp/p_imp_darksword_n.mp3","/assets/audio/sfx/player/p_imp/p_imp_frbytrtn_p.mp3","/assets/audio/sfx/player/p_imp/p_imp_insasn_h_1.mp3","/assets/audio/sfx/player/p_imp/p_imp_insasn_s_1.mp3","/assets/audio/sfx/player/p_imp/p_imp_katanawave_n.mp3","/assets/audio/sfx/player/p_imp/p_imp_machete_fire.mp3","/assets/audio/sfx/player/p_imp/p_imp_ninjasword_h_1.mp3","/assets/audio/sfx/player/p_imp/p_imp_prfsvlr_n.mp3","/assets/audio/sfx/player/p_skill/p_skill_huirenzhan.mp3","/assets/band/band_zumama.png","/assets/char/avatar/char_109_fmout.png","/assets/char/avatar/char_109_fmout_2.png","/assets/char/avatar/char_133_mm.png","/assets/char/avatar/char_133_mm_2.png","/assets/char/avatar/char_135_halo.png","/assets/char/avatar/char_135_halo_2.png","/assets/char/avatar/char_198_blackd.png","/assets/char/avatar/char_198_blackd_2.png","/assets/char/avatar/char_215_mantic.png","/assets/char/avatar/char_215_mantic_2.png","/assets/char/avatar/char_218_cuttle.png","/assets/char/avatar/char_218_cuttle_2.png","/assets/char/avatar/char_230_savage.png","/assets/char/avatar/char_230_savage_2.png","/assets/char/avatar/char_243_waaifu.png","/assets/char/avatar/char_243_waaifu_2.png","/assets/char/avatar/char_271_spikes.png","/assets/char/avatar/char_271_spikes_2.png","/assets/char/avatar/char_304_zebra.png","/assets/char/avatar/char_304_zebra_2.png","/assets/char/avatar/char_345_folnic.png","/assets/char/avatar/char_345_folnic_2.png","/assets/char/avatar/char_348_ceylon.png","/assets/char/avatar/char_348_ceylon_2.png","/assets/char/avatar/char_355_ethan.png","/assets/char/avatar/char_355_ethan_2.png","/assets/char/avatar/char_4004_pudd.png","/assets/char/avatar/char_4004_pudd_2.png","/assets/char/avatar/char_4045_heidi.png","/assets/char/avatar/char_4045_heidi_2.png","/assets/char/avatar/char_4119_wanqin.png","/assets/char/avatar/char_4119_wanqin_2.png","/assets/char/avatar/char_422_aurora.png","/assets/char/avatar/char_422_aurora_2.png","/assets/char/avatar/char_449_glider.png","/assets/char/avatar/char_449_glider_2.png","/assets/char/avatar/char_473_mberry.png","/assets/char/avatar/char_473_mberry_2.png","/assets/char/portrait/char_109_fmout_1.png","/assets/char/portrait/char_109_fmout_2.png","/assets/char/portrait/char_133_mm_1.png","/assets/char/portrait/char_133_mm_2.png","/assets/char/portrait/char_135_halo_1.png","/assets/char/portrait/char_135_halo_2.png","/assets/char/portrait/char_198_blackd_1.png","/assets/char/portrait/char_198_blackd_2.png","/assets/char/portrait/char_215_mantic_1.png","/assets/char/portrait/char_215_mantic_2.png","/assets/char/portrait/char_218_cuttle_1.png","/assets/char/portrait/char_218_cuttle_2.png","/assets/char/portrait/char_230_savage_1.png","/assets/char/portrait/char_230_savage_2.png","/assets/char/portrait/char_243_waaifu_1.png","/assets/char/portrait/char_243_waaifu_2.png","/assets/char/portrait/char_271_spikes_1.png","/assets/char/portrait/char_271_spikes_2.png","/assets/char/portrait/char_304_zebra_1.png","/assets/char/portrait/char_304_zebra_2.png","/assets/char/portrait/char_345_folnic_1.png","/assets/char/portrait/char_345_folnic_2.png","/assets/char/portrait/char_348_ceylon_1.png","/assets/char/portrait/char_348_ceylon_2.png","/assets/char/portrait/char_355_ethan_1.png","/assets/char/portrait/char_355_ethan_2.png","/assets/char/portrait/char_4004_pudd_1.png","/assets/char/portrait/char_4004_pudd_2.png","/assets/char/portrait/char_4045_heidi_1.png","/assets/char/portrait/char_4045_heidi_2.png","/assets/char/portrait/char_4119_wanqin_1.png","/assets/char/portrait/char_4119_wanqin_2.png","/assets/char/portrait/char_422_aurora_1.png","/assets/char/portrait/char_422_aurora_2.png","/assets/char/portrait/char_449_glider_1.png","/assets/char/portrait/char_449_glider_2.png","/assets/char/portrait/char_473_mberry_1.png","/assets/char/portrait/char_473_mberry_2.png","/assets/enemy/icon/enemy_1201_sfzhi.png","/assets/enemy/icon/enemy_1249_lysdb.png","/assets/enemy/icon/enemy_1254_lypa.png","/assets/enemy/icon/enemy_1275_dwlock.png","/assets/enemy/icon/enemy_1373_ltnhor_2.png","/assets/enemy/icon/enemy_1376_ltndru.png","/assets/skill/skchr_aurora_1.png","/assets/skill/skchr_aurora_2.png","/assets/skill/skchr_blackd_2.png","/assets/skill/skchr_ceylon_1.png","/assets/skill/skchr_ceylon_2.png","/assets/skill/skchr_cuttle_2.png","/assets/skill/skchr_ethan_1.png","/assets/skill/skchr_ethan_2.png","/assets/skill/skchr_fmout_2.png","/assets/skill/skchr_folnic_1.png","/assets/skill/skchr_folnic_2.png","/assets/skill/skchr_glider_1.png","/assets/skill/skchr_glider_2.png","/assets/skill/skchr_halo_1.png","/assets/skill/skchr_halo_2.png","/assets/skill/skchr_heidi_1.png","/assets/skill/skchr_heidi_2.png","/assets/skill/skchr_mantic_1.png","/assets/skill/skchr_mantic_2.png","/assets/skill/skchr_mberry_1.png","/assets/skill/skchr_mberry_2.png","/assets/skill/skchr_mm_1.png","/assets/skill/skchr_mm_2.png","/assets/skill/skchr_pudd_2.png","/assets/skill/skchr_savage_2.png","/assets/skill/skchr_spikes_1.png","/assets/skill/skchr_spikes_2.png","/assets/skill/skchr_waaifu_1.png","/assets/skill/skchr_waaifu_2.png","/assets/skill/skchr_wanqin_2.png","/assets/skill/skchr_zebra_1.png","/assets/skill/skchr_zebra_2.png","/assets/spine/op/char_109_fmout/back/char_109_fmout.atlas","/assets/spine/op/char_109_fmout/back/char_109_fmout.png","/assets/spine/op/char_109_fmout/back/char_109_fmout.skel","/assets/spine/op/char_109_fmout/front/char_109_fmout.atlas","/assets/spine/op/char_109_fmout/front/char_109_fmout.png","/assets/spine/op/char_109_fmout/front/char_109_fmout.skel","/assets/spine/op/char_133_mm/back/char_133_mm.atlas","/assets/spine/op/char_133_mm/back/char_133_mm.png","/assets/spine/op/char_133_mm/back/char_133_mm.skel","/assets/spine/op/char_133_mm/front/char_133_mm.atlas","/assets/spine/op/char_133_mm/front/char_133_mm.png","/assets/spine/op/char_133_mm/front/char_133_mm.skel","/assets/spine/op/char_135_halo/back/char_135_halo.atlas","/assets/spine/op/char_135_halo/back/char_135_halo.png","/assets/spine/op/char_135_halo/back/char_135_halo.skel","/assets/spine/op/char_135_halo/front/char_135_halo.atlas","/assets/spine/op/char_135_halo/front/char_135_halo.png","/assets/spine/op/char_135_halo/front/char_135_halo.skel","/assets/spine/op/char_198_blackd/back/char_198_blackd.atlas","/assets/spine/op/char_198_blackd/back/char_198_blackd.png","/assets/spine/op/char_198_blackd/back/char_198_blackd.skel","/assets/spine/op/char_198_blackd/front/char_198_blackd.atlas","/assets/spine/op/char_198_blackd/front/char_198_blackd.png","/assets/spine/op/char_198_blackd/front/char_198_blackd.skel","/assets/spine/op/char_215_mantic/back/char_215_mantic.atlas","/assets/spine/op/char_215_mantic/back/char_215_mantic.png","/assets/spine/op/char_215_mantic/back/char_215_mantic.skel","/assets/spine/op/char_215_mantic/front/char_215_mantic.atlas","/assets/spine/op/char_215_mantic/front/char_215_mantic.png","/assets/spine/op/char_215_mantic/front/char_215_mantic.skel","/assets/spine/op/char_218_cuttle/back/char_218_cuttle.atlas","/assets/spine/op/char_218_cuttle/back/char_218_cuttle.png","/assets/spine/op/char_218_cuttle/back/char_218_cuttle.skel","/assets/spine/op/char_218_cuttle/front/char_218_cuttle.atlas","/assets/spine/op/char_218_cuttle/front/char_218_cuttle.png","/assets/spine/op/char_218_cuttle/front/char_218_cuttle.skel","/assets/spine/op/char_230_savage/back/char_230_savage.atlas","/assets/spine/op/char_230_savage/back/char_230_savage.png","/assets/spine/op/char_230_savage/back/char_230_savage.skel","/assets/spine/op/char_230_savage/front/char_230_savage.atlas","/assets/spine/op/char_230_savage/front/char_230_savage.png","/assets/spine/op/char_230_savage/front/char_230_savage.skel","/assets/spine/op/char_243_waaifu/back/char_243_waaifu.atlas","/assets/spine/op/char_243_waaifu/back/char_243_waaifu.png","/assets/spine/op/char_243_waaifu/back/char_243_waaifu.skel","/assets/spine/op/char_243_waaifu/front/char_243_waaifu.atlas","/assets/spine/op/char_243_waaifu/front/char_243_waaifu.png","/assets/spine/op/char_243_waaifu/front/char_243_waaifu.skel","/assets/spine/op/char_271_spikes/back/char_271_spikes.atlas","/assets/spine/op/char_271_spikes/back/char_271_spikes.png","/assets/spine/op/char_271_spikes/back/char_271_spikes.skel","/assets/spine/op/char_271_spikes/front/char_271_spikes.atlas","/assets/spine/op/char_271_spikes/front/char_271_spikes.png","/assets/spine/op/char_271_spikes/front/char_271_spikes.skel","/assets/spine/op/char_304_zebra/back/char_304_zebra.atlas","/assets/spine/op/char_304_zebra/back/char_304_zebra.png","/assets/spine/op/char_304_zebra/back/char_304_zebra.skel","/assets/spine/op/char_304_zebra/front/char_304_zebra.atlas","/assets/spine/op/char_304_zebra/front/char_304_zebra.png","/assets/spine/op/char_304_zebra/front/char_304_zebra.skel","/assets/spine/op/char_345_folnic/back/char_345_folnic.atlas","/assets/spine/op/char_345_folnic/back/char_345_folnic.png","/assets/spine/op/char_345_folnic/back/char_345_folnic.skel","/assets/spine/op/char_345_folnic/front/char_345_folnic.atlas","/assets/spine/op/char_345_folnic/front/char_345_folnic.png","/assets/spine/op/char_345_folnic/front/char_345_folnic.skel","/assets/spine/op/char_348_ceylon/back/char_348_ceylon.atlas","/assets/spine/op/char_348_ceylon/back/char_348_ceylon.png","/assets/spine/op/char_348_ceylon/back/char_348_ceylon.skel","/assets/spine/op/char_348_ceylon/front/char_348_ceylon.atlas","/assets/spine/op/char_348_ceylon/front/char_348_ceylon.png","/assets/spine/op/char_348_ceylon/front/char_348_ceylon.skel","/assets/spine/op/char_355_ethan/back/char_355_ethan.atlas","/assets/spine/op/char_355_ethan/back/char_355_ethan.png","/assets/spine/op/char_355_ethan/back/char_355_ethan.skel","/assets/spine/op/char_355_ethan/front/char_355_ethan.atlas","/assets/spine/op/char_355_ethan/front/char_355_ethan.png","/assets/spine/op/char_355_ethan/front/char_355_ethan.skel","/assets/spine/op/char_4004_pudd/back/char_4004_pudd.atlas","/assets/spine/op/char_4004_pudd/back/char_4004_pudd.png","/assets/spine/op/char_4004_pudd/back/char_4004_pudd.skel","/assets/spine/op/char_4004_pudd/front/char_4004_pudd.atlas","/assets/spine/op/char_4004_pudd/front/char_4004_pudd.png","/assets/spine/op/char_4004_pudd/front/char_4004_pudd.skel","/assets/spine/op/char_4045_heidi/front/char_4045_heidi.atlas","/assets/spine/op/char_4045_heidi/front/char_4045_heidi.png","/assets/spine/op/char_4045_heidi/front/char_4045_heidi.skel","/assets/spine/op/char_4119_wanqin/back/char_4119_wanqin.atlas","/assets/spine/op/char_4119_wanqin/back/char_4119_wanqin.png","/assets/spine/op/char_4119_wanqin/back/char_4119_wanqin.skel","/assets/spine/op/char_4119_wanqin/front/char_4119_wanqin.atlas","/assets/spine/op/char_4119_wanqin/front/char_4119_wanqin.png","/assets/spine/op/char_4119_wanqin/front/char_4119_wanqin.skel","/assets/spine/op/char_422_aurora/back/char_422_aurora.atlas","/assets/spine/op/char_422_aurora/back/char_422_aurora.png","/assets/spine/op/char_422_aurora/back/char_422_aurora.skel","/assets/spine/op/char_422_aurora/front/char_422_aurora.atlas","/assets/spine/op/char_422_aurora/front/char_422_aurora.png","/assets/spine/op/char_422_aurora/front/char_422_aurora.skel","/assets/spine/op/char_449_glider/back/char_449_glider.atlas","/assets/spine/op/char_449_glider/back/char_449_glider.png","/assets/spine/op/char_449_glider/back/char_449_glider.skel","/assets/spine/op/char_449_glider/front/char_449_glider.atlas","/assets/spine/op/char_449_glider/front/char_449_glider.png","/assets/spine/op/char_449_glider/front/char_449_glider.skel","/assets/spine/op/char_473_mberry/back/char_473_mberry.atlas","/assets/spine/op/char_473_mberry/back/char_473_mberry.png","/assets/spine/op/char_473_mberry/back/char_473_mberry.skel","/assets/spine/op/char_473_mberry/front/char_473_mberry.atlas","/assets/spine/op/char_473_mberry/front/char_473_mberry.png","/assets/spine/op/char_473_mberry/front/char_473_mberry.skel"]);

async function directCdnFetch(pathname, request) {
  const clean = plainResourcePath(pathname);
  if (!clean.startsWith('/assets/') && !clean.startsWith('/fonts/')) return fetch(request);
  const cdnPath = (COLD_LOCAL_SET.has(clean) ? '/primary-cdn-local-256-a17b07c6520d' : '') + clean;
  try {
    const headers = {};
    const range = request.headers.get('Range');
    if (range) headers.Range = range;
    const res = await fetch('https://disabled.invalid' + cdnPath, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'origin',
      headers,
    });
    if (res.ok || res.status === 206) return res;
  } catch {}
  return fetch(request);
}

async function fetchVerifiedConfigBytes() {
  const CACHE = 'stronghold-cdn-config-v1';
  const key = new URL('/__sp-cdn-config__/' + CDN_CONFIG_SHA256, self.location.origin).href;
  let cache = null;
  try { cache = await getCache(CACHE); } catch { cache = null; }
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        if (hit.headers.get('X-SP-SHA256') === CDN_CONFIG_SHA256) {
          return await hit.arrayBuffer();
        }
        const stored = await hit.arrayBuffer();
        if (await digest(stored) === CDN_CONFIG_SHA256) {
          try {
            await cache.put(key, new Response(stored, { headers: { 'Content-Type': 'application/json', 'X-SP-SHA256': CDN_CONFIG_SHA256 } }));
          } catch {}
          return stored;
        }
        await cache.delete(key).catch(() => {});
      }
    } catch { /* an unusable cache must never block play */ }
  }
  const response = await fetch(CDN_CONFIG_URL);
  if (!response.ok || response.type === 'opaque') {
    throw new Error('资源 CDN 暂不可用，可导入 QQ 群资源包备用');
  }
  const fresh = await response.arrayBuffer();
  if (await digest(fresh) !== CDN_CONFIG_SHA256) {
    throw new Error('资源 CDN 配置校验失败');
  }
  if (cache) {
    try {
      await cache.put(key, new Response(fresh, { headers: { 'Content-Type': 'application/json', 'X-SP-SHA256': CDN_CONFIG_SHA256 } }));
    } catch { /* a full quota must never block play */ }
  }
  return fresh;
}

function loadCdnConfig() {
  if (!configPromise) configPromise = (async () => {
    const bytes = await fetchVerifiedConfigBytes();
    const config = JSON.parse(new TextDecoder().decode(bytes));
    if (config.version !== CDN_VERSION || config.base !== 'https://disabled.invalid' || Object.keys(config.files || {}).length !== 46347)
      throw new Error('资源 CDN 版本不匹配');
    if (Array.isArray(config.localFiles)) {
      config._localSet = new Set(config.localFiles);
    }
    resolvedConfig = config;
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
      if (kind !== 'missing' && kind !== 'integrity') {
        source.failures = Math.min(4, source.failures + 1);
        if (source.failures >= 2) source.until = time + Math.min(120000, 30000 * 2 ** (source.failures - 2));
      } else if (ticket.probe) {
        source.failures = 0;
        source.until = 0;
      }
      source.probing = false;
    },
  };
}
const cdnHealth = createCdnHealth();
// CDN_HEALTH_END

async function cdnResource(path, { signal, fetcher = fetch } = {}) {
  const config = await loadCdnConfig();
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

const cdnInflight = new Map();
async function handleCdnRequest(request, event) {
  try {
    const url = new URL(request.url);
    url.pathname = plainResourcePath(url.pathname);
    let config = resolvedConfig;
    if (!config) {
      const cfgP = loadCdnConfig();
      cfgP.catch(() => {});
      config = await Promise.race([
        cfgP.catch(() => null),
        new Promise(resolve => setTimeout(() => resolve(null), 120)),
      ]);
      if (!config) {
        try { return await directCdnFetch(url.pathname, request); } catch {}
      }
    }
    if (!config) config = await loadCdnConfig();
    let paths = mediaCandidates(url.pathname);
    if (!paths.length) paths = [url.pathname, decodeURI(url.pathname)];
    const path = paths.find(p => Object.prototype.hasOwnProperty.call(config.files, p));
    if (!path) {
      try { return await directCdnFetch(url.pathname, request); } catch {}
      return new Response('当前版本不存在此资源', { status: 404 });
    }
    const cache = await getCache(CDN_CACHE);
    if (await hasValidLocalReceipt(cache, globalThis.location.origin)) {
      const canonical=new URL(request.url);canonical.protocol=globalThis.location.protocol;canonical.host=globalThis.location.host;
      const local = await handleResourceRequest(new Request(canonical.href,{headers:request.headers}), { sharedCache: cache });
      if (local && local.status !== 412 && local.headers.get('X-SP-Resource-Hash') === config.files[path][0]) return local;
    }
    const key = new URL(path, globalThis.location.origin).href, row = config.files[path];
    let hit = await cache.match(key);
    if (!hit || hit.headers.get('X-SP-Resource-Hash') !== row[0]) {
      let pending = cdnInflight.get(key);
      if (!pending) {
        pending = cdnResource(path).then(response => {
          const writeP = cache.put(key, response.clone()).catch(() => {});
          if (event && typeof event.waitUntil === 'function') event.waitUntil(writeP);
          return response;
        }).finally(() => cdnInflight.delete(key));
        cdnInflight.set(key, pending);
      }
      hit = (await pending).clone();
    }
    const range = request.headers.get('Range');
    return range ? await rangeResponse(hit, range) : hit;
  } catch {
    try { return await directCdnFetch(new URL(request.url).pathname, request); } catch {}
    try { return await fetch(request); } catch {}
    return new Response('在线素材暂不可用，请稍后重试或导入 QQ 群资源包', {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
}
self.addEventListener('message', event => {
  if (event.data?.t === 'sp.pack.imported') { cachedReceiptState.until = 0; return; }
  if (event.data?.t !== 'sp.cdn.ready' || !event.ports?.[0]) return;
  event.waitUntil(loadCdnConfig().then(() => event.ports[0].postMessage({ ready: true, version: CDN_VERSION }),
    () => event.ports[0].postMessage({ ready: false, version: CDN_VERSION })));
});

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
const guichengAsset = /^https:\/\/cdn\.invalid\.invalid\/_v024\/(?:act3autochess-v3_1|talulah-oxi13|guicheng-(?:operators|enemies|portraits|cannon|native-fx|strategy-fx|numeric))-[a-f0-9]{12}\//;
async function handleGuichengAsset(request) {
  if (request.cache !== 'reload' && request.cache !== 'no-store') {
    try {
      const hit = await (await getCache('stronghold-guicheng-maps-v1')).match(request.url);
      if (hit) {
        const range = request.headers.get('Range');
        return range ? await rangeResponse(hit, range) : hit;
      }
    } catch {
      // Keep on-demand CDN loads working if storage is unavailable.
    }
  }
  return fetch(request);
}

self.addEventListener('fetch', event => {
  if (event.request.method === 'GET' && event.request.url.startsWith('/ui-art-')) {
    event.respondWith((async () => {
      const hit = await (await getCache('stronghold-ui-themes-v1')).match(event.request.url);
      if (hit?.headers.get('X-SP-UI-SHA256')) {
        const range = event.request.headers.get('Range');
        return range ? rangeResponse(hit, range) : hit;
      }
      return fetch(event.request);
    })()); return;
  }

  if (event.request.method !== 'GET') return;
  let url; try { url = new URL(event.request.url); } catch { return; }
  if (guichengAsset.test(url.href)) {
    event.respondWith(handleGuichengAsset(event.request));
    return;
  }
  if (url.pathname.startsWith('/')) return;
  if ((url.origin === globalThis.location.origin || url.origin === 'https://disabled.invalid') && isResourcePath(url.pathname)) event.respondWith(handleCdnRequest(event.request, event));
});

})();
