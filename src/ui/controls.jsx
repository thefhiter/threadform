import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Pipette } from 'lucide-react';
import { useStore } from '../state/store.js';

export function Button({ children, variant = 'ghost', size = 'md', icon: Icon, className = '', ...rest }) {
  return (
    <button type="button" className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>
      {Icon && <Icon size={size === 'sm' ? 14 : 16} strokeWidth={1.8} aria-hidden="true" />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function IconButton({ icon: Icon, label, active, className = '', size = 18, ...rest }) {
  return (
    <button type="button" className={`icon-btn ${active ? 'is-active' : ''} ${className}`} aria-label={label} title={label} aria-pressed={active === undefined ? undefined : !!active} {...rest}>
      <Icon size={size} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}

export function Segmented({ value, onChange, options, label, size = 'md', className = '' }) {
  return (
    <div className={`segmented seg-${size} ${className}`} role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value;
        const t = typeof o === 'string' ? o : o.label;
        const Icon = o.icon;
        return (
          <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'is-on' : ''} onClick={() => onChange(v)} title={o.title || (typeof t === 'string' ? t : undefined)}>
            {Icon && <Icon size={14} strokeWidth={1.9} aria-hidden="true" />}
            {t && <span>{t}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Slider with an editable numeric readout. Live changes don't spam the undo stack: the
 * first change of a drag records a checkpoint, the rest update in place.
 */
export function Slider({ label, value, min = 0, max = 1, step = 0.01, onChange, format, unit = '', hint }) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const dragging = useRef(false);
  const pct = ((value - min) / (max - min)) * 100;
  const shown = format ? format(value) : `${+value.toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}${unit}`;
  const commitText = () => {
    setEditing(false);
    const v = parseFloat(text);
    if (!Number.isNaN(v)) onChange(Math.min(max, Math.max(min, v)), { final: true });
  };
  return (
    <div className="slider-row">
      <label htmlFor={id} title={hint}>{label}</label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': `${pct}%` }}
        onPointerDown={() => { dragging.current = true; useStore.getState().checkpoint(); }}
        onPointerUp={() => { dragging.current = false; }}
        onChange={(e) => onChange(parseFloat(e.target.value), { live: dragging.current })}
      />
      {editing ? (
        <input className="slider-num" autoFocus value={text} onChange={(e) => setText(e.target.value)} onBlur={commitText} onKeyDown={(e) => { if (e.key === 'Enter') commitText(); if (e.key === 'Escape') setEditing(false); }} aria-label={`${label} value`} />
      ) : (
        <button type="button" className="slider-val" onClick={() => { setText(String(+value.toFixed(3))); setEditing(true); }} title="Click to type a value">{shown}</button>
      )}
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }) {
  const id = useId();
  return (
    <div className="toggle-row" title={hint}>
      <label htmlFor={id}>{label}</label>
      <button id={id} type="button" role="switch" aria-checked={!!checked} className={`switch ${checked ? 'is-on' : ''}`} onClick={() => onChange(!checked)}>
        <span />
      </button>
    </div>
  );
}

export function Select({ label, value, onChange, options, className = '' }) {
  const id = useId();
  return (
    <div className={`select-row ${className}`}>
      {label && <label htmlFor={id}>{label}</label>}
      <div className="select-wrap">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
        </select>
        <ChevronDown size={14} aria-hidden="true" />
      </div>
    </div>
  );
}

// brand colours (BANKAI kit) first, then a general palette
export const SWATCHES = ['#0d0d0f', '#f2efe8', '#e3262d', '#8e1f24', '#ffffff', '#2b3140', '#3d4a35', '#d2b48c', '#9db4cc', '#e8a5b4', '#6d7078', '#f2c14e', '#2f6f5e', '#4b3a8c'];

export function ColorField({ label, value, onChange, swatches = SWATCHES, allowNone = false }) {
  const id = useId();
  const ref = useRef(null);
  const pick = async () => {
    if ('EyeDropper' in window) {
      try { const r = await new window.EyeDropper().open(); onChange(r.sRGBHex); } catch { /* cancelled */ }
    } else ref.current?.click();
  };
  return (
    <div className="color-field">
      {label && <div className="field-label" id={id}>{label}</div>}
      <div className="swatches" role="group" aria-labelledby={label ? id : undefined}>
        {allowNone && (
          <button type="button" className={`swatch swatch-none ${!value ? 'is-on' : ''}`} onClick={() => onChange(null)} aria-label="Same as body" title="Same as body" />
        )}
        {swatches.map((c) => (
          <button key={c} type="button" className={`swatch ${value?.toLowerCase() === c ? 'is-on' : ''}`} style={{ '--sw': c }} onClick={() => onChange(c)} aria-label={`Colour ${c}`} title={c} />
        ))}
        <label className="swatch swatch-custom" title="Custom colour" style={{ '--sw': value || '#888888' }}>
          <input ref={ref} type="color" value={value || '#888888'} onChange={(e) => onChange(e.target.value)} aria-label={`${label || 'Colour'} picker`} />
        </label>
        <button type="button" className="swatch swatch-eye" onClick={pick} aria-label="Pick a colour from the screen" title="Eyedropper">
          <Pipette size={13} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function Section({ title, children, right, defaultOpen = true, id }) {
  const [open, setOpen] = useState(() => {
    try { const v = localStorage.getItem(`tf.sec.${id || title}`); return v === null ? defaultOpen : v === '1'; } catch { return defaultOpen; }
  });
  useEffect(() => { try { localStorage.setItem(`tf.sec.${id || title}`, open ? '1' : '0'); } catch { /* ignore */ } }, [open, id, title]);
  return (
    <section className={`section ${open ? 'is-open' : ''}`}>
      <div className="section-head">
        <button type="button" className="section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronDown size={14} aria-hidden="true" />
          <h3>{title}</h3>
        </button>
        {right}
      </div>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
}

export function NumberField({ label, value, onChange, step = 1, unit, min, max }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const v = parseFloat(text);
    if (!Number.isNaN(v)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
    else setText(String(value));
  };
  return (
    <div className="num-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const k = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            onChange(+(value + k).toFixed(3));
          }
        }}
      />
      {unit && <span className="unit">{unit}</span>}
    </div>
  );
}
