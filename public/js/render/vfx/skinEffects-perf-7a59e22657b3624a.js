// Appearance data is shared by the two Guicheng rulesets. Core catalogue + lazy per-operator shards.
export const catalogUrl = '/data/skin-fx-core-ce0ac2b073ab.json';
export const fallbackCatalogUrl = '/data/skin-fx-core-ce0ac2b073ab.json';
export const shardBaseUrl = '/data/';
export const fallbackShardBaseUrl = '/data/';

let pending;
const shardLoads = new Map();

async function fetchJsonWithFallback(primary, fallback, fetcher) {
  try {
    const r = await fetcher(primary);
    if (r && r.ok) return await r.json();
  } catch { /* try fallback */ }
  const r2 = await fetcher(fallback);
  if (!r2 || !r2.ok) throw new Error('skin fx fetch failed: ' + primary);
  return r2.json();
}

export function loadSkinCatalog(fetcher = globalThis.fetch) {
  if (!pending) {
    pending = fetchJsonWithFallback(catalogUrl, fallbackCatalogUrl, fetcher)
      .catch(() => { pending = null; return null; });
  }
  return pending;
}

export function installSkinCatalog(index, library, catalog) {
  if (!index || !catalog) return index;
  const result = { ...index, appearances: catalog.appearances };
  for (const [table, extra] of Object.entries(catalog.index || {})) {
    result[table] = { ...extra, ...index[table] };
  }
  const groups = { ...library.groups };
  for (const [name, extra] of Object.entries(catalog.groups || {})) {
    groups[name] = { ...extra, ...groups[name] };
  }
  library.groups = groups;
  library.skinTextures = { ...(catalog.textures || {}) };
  library.skinHalfPaths = { ...(catalog.halfPaths || {}) };
  library.skinCatalog = catalog;
  library.skinMergedIndex = result;
  return result;
}

export function loadSkinShard(charId, library, fetcher = globalThis.fetch) {
  if (!charId || !library?.skinCatalog?.shards) return Promise.resolve(null);
  const shardFile = library.skinCatalog.shards[charId];
  if (!shardFile) return Promise.resolve(null);
  let p = shardLoads.get(charId);
  if (!p) {
    p = fetchJsonWithFallback(shardBaseUrl + shardFile, fallbackShardBaseUrl + shardFile, fetcher)
      .catch(() => { shardLoads.delete(charId); return null; });
    shardLoads.set(charId, p);
  }
  return p.then((shard) => {
    if (!shard || !library) return null;
    library._installedSkinShards ||= new Set();
    if (library._installedSkinShards.has(charId)) return shard;
    library._installedSkinShards.add(charId);
    if (shard.index?.projectiles && library.skinMergedIndex) {
      library.skinMergedIndex.projectiles = { ...shard.index.projectiles, ...(library.skinMergedIndex.projectiles || {}) };
    }
    if (shard.groups && library.groups) {
      const nextGroups = { ...library.groups };
      for (const [gName, extra] of Object.entries(shard.groups)) {
        if (extra && typeof extra === 'object') nextGroups[gName] = { ...extra, ...(nextGroups[gName] || {}) };
      }
      library.groups = nextGroups;
    }
    if (shard.textures) {
      library.skinTextures = Object.assign(library.skinTextures || {}, shard.textures);
    }
    if (shard.halfPaths) {
      library.skinHalfPaths = Object.assign(library.skinHalfPaths || {}, shard.halfPaths);
    }
    return shard;
  });
}

export async function ensureSkinForPrefab(library, prefabKey, fetcher = globalThis.fetch) {
  const k = typeof prefabKey === 'string' ? prefabKey.toLowerCase() : '';
  if (!k || !library) return null;
  if (!library.skinCatalog) await library.index?.();
  const owner = library.skinCatalog?.prefabOwner?.[k];
  if (!owner) return null;
  return loadSkinShard(owner, library, fetcher);
}

export async function ensureSkinsForViews(index, library, views, unitKeyFn, fetcher = globalThis.fetch) {
  if (!library?.skinCatalog?.shards || !views) return;
  const chars = new Set();
  for (const v of views) {
    const skin = v?.info?.skin;
    if (typeof skin === 'string' && skin) {
      const ch = skin.toLowerCase().split('@', 1)[0];
      if (ch) chars.add(ch);
    }
    const uk = typeof unitKeyFn === 'function' ? unitKeyFn(v) : null;
    if (typeof uk === 'string' && uk.startsWith('char_')) {
      chars.add(uk.split('@', 1)[0]);
    }
  }
  if (chars.size) {
    await Promise.all([...chars].map((c) => loadSkinShard(c, library, fetcher)));
  }
}

export function appearanceFor(index, info, unitKey) {
  if (typeof info?.skin !== 'string' || !unitKey || unitKey.startsWith('plugin:')) return null;
  const p = index?.appearances?.[info.skin.toLowerCase()];
  return p && (p.owner === unitKey || p.unit === unitKey || index.units[unitKey]?.skin === p.owner) ? p : null;
}

export function costumeUnitKey(index, info, charId) {
  if (typeof info?.skin !== 'string' || !charId) return null;
  const id = info.skin.toLowerCase();
  if (id.split('@', 1)[0] !== charId) return null;
  if (index?.units?.[id]) return id;
  return null;
}

const mountedUnits = new WeakMap();
export function unitWithMounts(unit, profile) {
  if (!unit || !profile?.mount || profile.mount === unit.skin) return unit;
  let mounted = mountedUnits.get(profile);
  if (mounted?.base !== unit) {
    mounted = { base: unit, view: { ...unit, skin: profile.mount } };
    mountedUnits.set(profile, mounted);
  }
  return mounted.view;
}

export function effectKey(profile, key) {
  return typeof key === 'string' ? profile?.effects?.[key.toLowerCase()] || key : key;
}
