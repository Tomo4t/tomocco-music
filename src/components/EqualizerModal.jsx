// Equalizer: 10 bands with a live curve, presets, preamp. Changes glide in the player (no clicks).
import { useEffect, useRef, useState } from 'react';
import * as Icon from './Icons.jsx';
import { useStore } from '../lib/store.js';
import { ui, closeModal } from '../lib/ui.js';
import { EQ_LABELS, PRESETS, getEq, setEq } from '../lib/eq.js';
import { useSlidePill } from '../lib/slide.js';

const MAX = 12;

/** Smooth curve through the band points (Catmull-Rom -> Bézier). */
function curvePath(gains, w, h) {
  const pts = gains.map((g, i) => [((i + 0.5) / gains.length) * w, h / 2 - (g / MAX) * (h / 2 - 10)]);
  const all = [[0, pts[0][1]], ...pts, [w, pts[pts.length - 1][1]]];
  let d = `M ${all[0][0]} ${all[0][1]}`;
  for (let i = 0; i < all.length - 1; i++) {
    const p0 = all[i - 1] || all[i];
    const p1 = all[i];
    const p2 = all[i + 1];
    const p3 = all[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C ${c1[0]} ${c1[1]}, ${c2[0]} ${c2[1]}, ${p2[0]} ${p2[1]}`;
  }
  return d;
}

function Band({ value, label, onChange, onReset }) {
  const ref = useRef(null);
  const drag = (e) => {
    const el = ref.current;
    el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    const go = (ev) => {
      const y = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
      onChange(Math.round((MAX - y * 2 * MAX) * 2) / 2);
    };
    go(e);
    const up = () => (el.removeEventListener('pointermove', go), el.removeEventListener('pointerup', up), el.removeEventListener('pointercancel', up));
    el.addEventListener('pointermove', go);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const key = (e) => {
    if (e.key === 'ArrowUp') (e.preventDefault(), onChange(Math.min(MAX, value + 0.5)));
    if (e.key === 'ArrowDown') (e.preventDefault(), onChange(Math.max(-MAX, value - 0.5)));
  };
  const pos = (1 - (value + MAX) / (2 * MAX)) * 100;
  return (
    <div className="eq-band">
      <span className={'eq-db' + (value ? ' set' : '')}>{value > 0 ? '+' + value : value}</span>
      <div className="eq-track" ref={ref} onPointerDown={drag} onDoubleClick={onReset} tabIndex={0} onKeyDown={key} role="slider" aria-valuemin={-MAX} aria-valuemax={MAX} aria-valuenow={value} aria-label={label + ' Hz'} title="Drag · double-click to reset">
        <i className="eq-mid" />
        <i className="eq-fill" style={{ top: Math.min(pos, 50) + '%', height: Math.abs(50 - pos) + '%' }} />
        <i className="eq-knob" style={{ top: pos + '%' }} />
      </div>
      <span className="eq-hz">{label}</span>
    </div>
  );
}

export function EqualizerModal() {
  useStore(ui, (s) => s.settings.eq);
  const e = getEq();
  const segRef = useRef(null);
  useSlidePill(segRef, e.preset);
  const [w, setW] = useState(560);
  const boxRef = useRef(null);
  useEffect(() => {
    const ro = new ResizeObserver(([en]) => setW(en.contentRect.width));
    boxRef.current && ro.observe(boxRef.current);
    return () => ro.disconnect();
  }, []);
  const setBand = (i, v) => {
    const gains = e.gains.slice();
    gains[i] = v;
    setEq({ gains, on: true });
  };
  const H = 180;
  return (
    <div className={'eqm' + (e.on ? '' : ' off')}>
      <div className="eq-head">
        <div>
          <h2>Equalizer</h2>
          <div className="muted small">Shapes the sound of everything you play. Changes glide in, no clicks.</div>
        </div>
        <label className="autoplay-toggle inline" title={e.on ? 'Turn off' : 'Turn on'}>
          <input type="checkbox" checked={e.on} onChange={(ev) => setEq({ on: ev.target.checked })} />
          <i className="switch" />
        </label>
      </div>
      <div className="eq-presets slide" ref={segRef}>
        {PRESETS.map(([k, l, g]) => (
          <button key={k} className={e.preset === k ? 'on' : ''} onClick={() => setEq({ gains: g.slice(), preset: k, on: true })}>
            {l}
          </button>
        ))}
        {e.preset === 'custom' && <button className="on">Custom</button>}
      </div>
      <div className="eq-stage" ref={boxRef} style={{ height: H }}>
        <svg className="eq-curve" width={w} height={H} viewBox={`0 0 ${w} ${H}`} aria-hidden>
          <defs>
            <linearGradient id="eqfill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--accent)" stopOpacity="0.45" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1="0" x2={w} y1={H / 2} y2={H / 2} className="eq-zero" />
          <path d={curvePath(e.gains, w, H) + ` L ${w} ${H} L 0 ${H} Z`} fill="url(#eqfill)" className="eq-area" />
          <path d={curvePath(e.gains, w, H)} className="eq-line" />
        </svg>
        <div className="eq-bands">
          {e.gains.map((g, i) => (
            <Band key={i} value={g} label={EQ_LABELS[i]} onChange={(v) => setBand(i, v)} onReset={() => setBand(i, 0)} />
          ))}
        </div>
      </div>
      <div className="eq-foot">
        <label className="eq-pre">
          <span>Preamp</span>
          <input type="range" min={-12} max={6} step={0.5} value={e.pre} onChange={(ev) => setEq({ pre: Number(ev.target.value), on: true })} />
          <em>{e.pre > 0 ? '+' : ''}{e.pre} dB</em>
        </label>
        <span className="grow" />
        <button className="pill-btn ghost small" onClick={() => setEq({ gains: PRESETS[0][2].slice(), preset: 'flat', pre: 0 })}>
          Reset
        </button>
        <button className="pill-btn primary small" onClick={closeModal}>
          Done
        </button>
      </div>
    </div>
  );
}
