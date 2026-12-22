/**
 * Dragging along a bar, for as long as the button is down (also outside the window).
 * move(v) for every step, end(v) once: at letting go, or when the drag is taken away.
 */
export function dragBar(e, max, move, end) {
  if (e.button || !(max > 0)) return;
  const el = e.currentTarget;
  const at = (ev) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width))) * max;
  };
  let v = at(e);
  const id = e.pointerId;
  const step = (ev) => ev.pointerId === id && move((v = at(ev)));
  const noDrag = (ev) => ev.preventDefault(); // (selected text nearby: the browser would drag that instead and take the pointer away)
  const stop = (ev) => {
    if (ev.pointerId !== undefined && ev.pointerId !== id) return;
    if (ev.type === 'pointerup') v = at(ev);
    window.removeEventListener('pointermove', step);
    window.removeEventListener('dragstart', noDrag, true);
    for (const t of ['pointerup', 'pointercancel', 'blur']) window.removeEventListener(t, stop);
    end(v);
  };
  try {
    el.setPointerCapture(id);
  } catch {}
  window.addEventListener('pointermove', step);
  window.addEventListener('dragstart', noDrag, true);
  for (const t of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(t, stop);
  move(v);
}
