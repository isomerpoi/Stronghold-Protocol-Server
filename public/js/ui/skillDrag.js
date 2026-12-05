import { useEffect, useRef } from '/vendor/hooks.module.js';
import { tileScreen } from '/js/ui/facingWheel.js';

function insideTile(poly, x, y) {
  if (!poly || poly.length < 3) return false;
  let left = false, right = false;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const side = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    left ||= side < -0.001;
    right ||= side > 0.001;
  }
  return left !== right;
}

// All coordinates here are client pixels, including the field view's projected polygons.
// Returning null cancels a drop. An empty object is a valid untargeted cast on the field.
export function skillDropTarget(skill, live, x, y, hit) {
  if (!skill || !live?.editable || live.watchingOther || !hit) return null;
  if (skill.targetType === 'SHOP_SLOT') {
    const card = hit.closest('[data-shop-slot]');
    if (!card?.closest('.gm')) return null;
    const slot = Number(card.dataset.shopSlot);
    return skill.targets.slots.includes(slot) ? { slot } : null;
  }
  if (!hit.closest('.gm__field')) return null;
  if (skill.targetType === 'NO_TARGET') return {};
  const uid = live.view?.pieceAtClientPoint?.(x, y);
  if (skill.targetType === 'COMMON_CHESS') {
    return Number.isInteger(uid) && skill.targets.uids.includes(uid) ? { uid } : null;
  }
  if (skill.targetType !== 'MAP_TILE') return null;
  const piece = live.placeCtx?.pieces.get(uid);
  if (piece?.area === 'board') {
    return skill.targets.tiles.some(([r,c]) => r === piece.row && c === piece.col)
      ? { row: piece.row, col: piece.col } : null;
  }
  for (const [row,col] of skill.targets.tiles) {
    if (insideTile(tileScreen(live.view, row, col)?.poly, x, y)) return { row, col };
  }
  return null;
}

/** One primary pointer owns the gesture. Plain clicks (including keyboard clicks) still open details. */
export function useSkillDrag({ enabled, onAim, targetAt, targetRect, onCast, onOpen }) {
  const latest = useRef(null), session = useRef(null), swallowClick = useRef(false);
  latest.current = { enabled, onAim, targetAt, targetRect, onCast, onOpen };
  useEffect(() => () => session.current?.cancel(), []);
  useEffect(() => { if (!enabled) session.current?.cancel(); }, [enabled]);

  function down(event) {
    if (event.isPrimary === false || event.button !== 0 || session.current) return;
    swallowClick.current = false;
    if (!latest.current.enabled) return;
    const button = event.currentTarget, id = event.pointerId, x0 = event.clientX, y0 = event.clientY;
    let x = x0, y = y0, overlay = null, arrow, marker;
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    function draw() {
      const bounds = button.getBoundingClientRect();
      const startX = bounds.left + bounds.width / 2, startY = bounds.top + bounds.height / 2;
      const overButton = x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
      const target = overButton ? null : latest.current.targetAt(x, y);
      const rect = target?.uid != null ? latest.current.targetRect?.(target.uid) : null;
      // Give a stationary hold a visible lead pointing into the field.
      const endX = overButton ? bounds.left - 10 : rect ? rect.left + rect.width / 2 : x;
      const endY = overButton ? startY : rect ? rect.top + rect.height / 2 : y;
      const dx = endX - startX, dy = endY - startY;
      const origin = overlay.getBoundingClientRect();
      arrow.style.width = Math.hypot(dx, dy) + 'px';
      arrow.style.transform = 'translate(' + (startX-origin.left) + 'px,' + (startY-origin.top) + 'px) rotate(' + Math.atan2(dy, dx) + 'rad)';
      overlay.classList.toggle('is-valid', !!target);
      marker.hidden = overButton;
      marker.classList.toggle('is-unit', !!rect);
      marker.style.width = rect ? Math.max(26, rect.width) + 'px' : '';
      marker.style.height = rect ? Math.max(26, rect.height) + 'px' : '';
      marker.style.transform = 'translate(' + (endX-origin.left) + 'px,' + (endY-origin.top) + 'px) translate(-50%,-50%)';
      return target;
    }
    function begin() {
      if (!latest.current.enabled) { cancel(); return; }
      if (overlay) return;
      overlay = document.createElement('div');
      overlay.className = 'bskill-aim';
      overlay.setAttribute('aria-hidden', 'true');
      arrow = document.createElement('i');
      arrow.className = 'bskill-aim__arrow';
      marker = document.createElement('i');
      marker.className = 'bskill-reticle';
      overlay.append(arrow, marker);
      (document.fullscreenElement || document.body).append(overlay);
      latest.current.onAim(true);
      draw();
    }
    const holdTimer = setTimeout(begin, 250);
    function finish() {
      clearTimeout(holdTimer);
      controller.abort();
      session.current = null;
      if (button.hasPointerCapture?.(id)) button.releasePointerCapture(id);
      if (overlay) {
        overlay.remove();
        latest.current.onAim(false);
        swallowClick.current = true;
      }
    }
    function cancel() { swallowClick.current = true; finish(); }
    function move(e) {
      if (e.pointerId !== id) return;
      x = e.clientX; y = e.clientY;
      if (!overlay && Math.hypot(x-x0, y-y0) < 6) return;
      if (!latest.current.enabled) { cancel(); return; }
      if (overlay) draw(); else begin();
      e.preventDefault();
    }
    function up(e) {
      if (e.pointerId !== id) return;
      x = e.clientX; y = e.clientY;
      if (!overlay && Math.hypot(x-x0,y-y0) >= 6) begin();
      if (!session.current) return;
      const target = overlay && latest.current.enabled ? draw() : null;
      if (overlay) { e.preventDefault(); e.stopPropagation(); }
      finish();
      if (target) latest.current.onCast(target);
    }
    session.current = {cancel};
    window.addEventListener('pointermove',move,{...options,passive:false});
    window.addEventListener('pointerup',up,options);
    window.addEventListener('pointercancel', e => { if (e.pointerId === id) cancel(); }, options);
    button.addEventListener('lostpointercapture',e => { if (e.pointerId === id) cancel(); },options);
    window.addEventListener('blur',cancel,options);
    window.addEventListener('keydown',e => { if (e.key === 'Escape') cancel(); },options);
    try { button.setPointerCapture(id); } catch { /* window listeners still own the gesture */ }
  }
  function click(event) {
    if (swallowClick.current && event.detail !== 0) {
      swallowClick.current = false;
      event.preventDefault(); event.stopPropagation(); return;
    }
    latest.current.onOpen?.();
  }
  return { down, click };
}
