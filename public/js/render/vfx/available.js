// render/vfx/available.js — S2+S3 merged official battle effects list (CDN primary + same-origin fallback).
export const FX_LIST_URL = '/data/local-fx-s2s3-20261205.json';
const FX_LIST_FALLBACK_URL = '/js/render14-r3/vfx/local-fx-s2s3-20261205.json';

let listPromise = null;

export function loadFxList(fetchFn = globalThis.fetch) {
  if (!listPromise) {
    listPromise = (async () => {
      if (typeof fetchFn !== 'function') return null;
      for (const u of [FX_LIST_URL, FX_LIST_FALLBACK_URL]) {
        try {
          const res = await fetchFn(u);
          if (!res || !res.ok) continue;
          const j = await res.json();
          if (j && typeof j === 'object') return j;
        } catch { /* try fallback */ }
      }
      return null;
    })();
  }
  return listPromise;
}

export function listHasEffects(list) {
  const g = list && list.groups && list.groups['fx/prefabs'];
  return !!(g && typeof g === 'object' && Object.keys(g).length);
}

export async function fxAvailable(assets) {
  if (listHasEffects(await loadFxList())) return true;
  try {
    const local = assets?.local ? await assets.local() : null;
    return listHasEffects(local);
  } catch { return false; }
}

export function resetFxList() { listPromise = null; }
