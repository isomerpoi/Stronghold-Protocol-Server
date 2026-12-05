// Owner styling is bound to ONE account, not to a nickname.
// Account identity is name + #tag; the nickname alone is not unique.
const OWNER_NAME = '香鹈鹕';
const OWNER_TAG = '5952';
const norm = s => String(s == null ? '' : s).trim().toLowerCase();
export const isOwnerName = (name, tag) => {
  const raw = String(name == null ? '' : name).trim();
  const m = raw.match(/^(.*?)#(\d+)$/);
  const plain = norm(m ? m[1] : raw);
  const t = tag != null ? String(tag).trim() : (m ? m[2] : null);
  return plain === norm(OWNER_NAME) && t === OWNER_TAG;
};
export function decorateOwnerName(element, name, suffix = '', tag = null) {
  const nickname = document.createElement('span');
  nickname.textContent = name;
  if (isOwnerName(name, tag)) nickname.className = 'sp-owner-name';
  element.replaceChildren(nickname);
  if (isOwnerName(name, tag)) {
    const badge = document.createElement('span');badge.className = 'sp-owner-badge';badge.textContent = '服主';
    element.append(badge);
  }
  if (suffix) element.append(document.createTextNode(suffix));
  return element;
}

// Hand-signed names (css .sp-sig-*): the nickname is drawn from the player's own handwriting, in the 赤棱尾迹 red with
// its trail, whatever name effect the account wears. Bound to the account (name + #tag) like the owner styling, and only
// where the shown text is that name, so a different in-game nickname is never covered by the signature.
const SIGNED = { 'ndencimi#4654': 'sp-sig-ndencimi' };
export const signatureClass = (profile, shown) => {
  if (!profile || profile.tag == null || norm(shown) !== norm(profile.name)) return '';
  return SIGNED[norm(profile.name) + '#' + String(profile.tag).trim()] || '';
};

export function visibleAccountName(name, profile) {
  for (const value of [name, profile?.name]) {
    if (typeof value === 'string' && /[\p{L}\p{N}\p{P}\p{S}]/u.test(value)) return value.trim();
  }
  return '博士';
}

// Small battle labels need a readable solid colour on their dark backing.
export function battleNameColor(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  const rgb = [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16));
  const light = rgb.map(channel => {
    const value = channel / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return light[0] * .2126 + light[1] * .7152 + light[2] * .0722 < .2 ? '#dce5e1' : color;
}

// Only call this with profiles received from authenticated accounts/me or accounts/lookup.
export function accountPresentation(profile) {
  const d=profile?.decoration;
  if(!d||typeof d!=='object')return {color:'default',title:''};
  const color=typeof d.color==='string'&&/^(default|rainbow|crisis-shine|crimson-lightning|crimson-shard|nasa-punk|rhine-loop|star-lines|#[0-9a-fA-F]{6})$/.test(d.color)?d.color:'default';
  const title=typeof d.title==='string'?[...d.title].slice(0,16).join(''):'';
  return {color,title};
}
export function applyAccountDecoration(nickname,profile) {
  if(!nickname)return;
  const d=accountPresentation(profile),sig=signatureClass(profile,nickname.textContent);
  nickname.classList.toggle('sp-owner-name',!sig&&d.color==='rainbow');
  nickname.classList.toggle('sp-crisis-shine',!sig&&d.color==='crisis-shine');
  nickname.classList.toggle('sp-crimson-lightning',!sig&&d.color==='crimson-lightning');
  nickname.classList.toggle('sp-crimson-shard',!!sig||d.color==='crimson-shard');
  nickname.classList.toggle('sp-nasa-punk',!sig&&d.color==='nasa-punk');
  nickname.classList.toggle('sp-rhine-loop',!sig&&d.color==='rhine-loop');
  nickname.classList.toggle('sp-star-lines',!sig&&d.color==='star-lines');
  for(const c of Object.values(SIGNED))nickname.classList.toggle(c,c===sig);
  nickname.style.color=sig?'':d.color==='crisis-shine'?'#ef4141':d.color.startsWith('#')?d.color:'';
}
