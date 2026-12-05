// Browser-local favorites; changing order never sends a network request.
const KEY = 'sp.pref.sticker-favorites';
let memory = new Set();
let storageBlocked = false;
export function readStickerFavorites() {
  if (storageBlocked) return new Set(memory);
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (Array.isArray(value)) memory = new Set(value.filter(id => typeof id === 'string' && /^s\d{2,4}$/.test(id)));
  } catch { /* Storage may be disabled: retain this tab's choices. */ }
  return new Set(memory);
}
export function toggleStickerFavorite(id) {
  const favorites = readStickerFavorites();
  if (favorites.has(id)) favorites.delete(id); else favorites.add(id);
  memory = favorites;
  try { localStorage.setItem(KEY, JSON.stringify([...favorites])); } catch { storageBlocked = true; }
  return favorites.has(id);
}
export function sortStickerFavorites(items, favorites, idOf = item => item.id) {
  return [...items.filter(item => favorites.has(idOf(item))), ...items.filter(item => !favorites.has(idOf(item)))];
}
