import { useState } from 'react';

// ---- our own colour picker (the system one doesn't work in a floating toolbar) ----
const hexToHsv = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return { h: 0, s: 0, v: 1 };
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
};
const hsvToHex = ({ h, s, v }) => {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return '#' + [f(5), f(3), f(1)].map((x) => x.toString(16).padStart(2, '0')).join('');
};
function useDrag(onMove) {
  return (e) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    const go = (ev) => onMove(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
    go(e);
    const up = () => (el.removeEventListener('pointermove', go), el.removeEventListener('pointerup', up), el.removeEventListener('pointercancel', up));
    el.addEventListener('pointermove', go);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
}
export function ColorPicker({ value, onChange, onClose, title, backLabel = 'Done' }) {
  const start = /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#ffffff';
  const [hsv, setHsv] = useState(() => hexToHsv(start));
  const [hex, setHex] = useState(start);
  const apply = (n) => {
    setHsv(n);
    const x = hsvToHex(n);
    setHex(x);
    onChange(x);
  };
  const sv = useDrag((x, y) => apply({ ...hsv, s: x, v: 1 - y }));
  const hue = useDrag((x) => apply({ ...hsv, h: x * 359.9 }));
  return (
    <div className="lyo-picker">
      <div className="pk-sv" style={{ '--hue': `hsl(${hsv.h}, 100%, 50%)` }} onPointerDown={sv}>
        <i style={{ left: hsv.s * 100 + '%', top: (1 - hsv.v) * 100 + '%', background: hex }} />
      </div>
      <div className="pk-side">
        <div className="pk-hue" onPointerDown={hue}>
          <i style={{ left: (hsv.h / 360) * 100 + '%' }} />
        </div>
        <div className="pk-row">
          <span className="pk-prev" style={{ background: hex }} />
          <input
            className="pk-hex"
            value={hex}
            spellCheck={false}
            maxLength={7}
            onFocus={(e) => e.target.select()}
            onMouseUp={(e) => e.preventDefault()}
            onChange={(e) => {
              const t = e.target.value.trim();
              setHex(t);
              const v = t.startsWith('#') ? t : '#' + t;
              if (/^#[0-9a-f]{6}$/i.test(v)) {
                setHsv(hexToHsv(v));
                onChange(v.toLowerCase());
              }
            }}
          />
          <span className="lyo-flabel">{title}</span>
          <span className="grow" />
          <button className="pk-back" onClick={onClose}>
            {backLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

