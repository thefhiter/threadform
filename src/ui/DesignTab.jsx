import { useRef, useState } from 'react';
import {
  ImagePlus, Type, Square, Circle, Triangle, Star, Minus, Grid3x3, Eye, EyeOff, Lock, LockOpen, Trash2, Copy, ChevronUp, ChevronDown,
  FlipHorizontal2, FlipVertical2, AlignCenterHorizontal, ArrowUpToLine, Maximize2, Wand2, GripVertical, Image as ImageIcon, Shapes, Repeat,
} from 'lucide-react';
import { useStore, findLayer, sideKey } from '../state/store.js';
import { engine } from '../engine.js';
import { Section, Slider, Toggle, Select, ColorField, NumberField, IconButton, Button, Segmented } from './controls.jsx';
import {
  addImageFromFile, addImageLayer, addText, addShape, addRepeat, deleteLayer, duplicateLayer, patchLayer, moveLayer, reorderLayer, alignLayer, knockoutWhite, updateText, loadAsset, fileToDataURL,
} from '../actions.js';
import { FONT_STACKS } from '../texture/compositor.js';
import { BRAND_KITS } from '../templates.js';
import { FONT_WEIGHTS } from '../styles/fonts.js';
import { fmt, toUnit, fromUnit } from '../editor2d/units.js';

const BLENDS = [
  ['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'],
  ['hard-light', 'Hard light'], ['color-burn', 'Colour burn'], ['difference', 'Difference'], ['luminosity', 'Luminosity'],
];

function pieceName(id) {
  const g = engine.garment;
  return g?.pieces.find((p) => p.id === id)?.name || g?.trims.find((t) => t.id === id)?.name || id;
}

function LayerIcon({ l }) {
  const assets = useStore((s) => s.assets);
  if ((l.type === 'image' || l.type === 'repeat') && assets[l.asset]) {
    return <img className="layer-thumb" src={assets[l.asset].src} alt="" />;
  }
  const I = l.type === 'text' ? Type : l.type === 'repeat' ? Repeat : Shapes;
  return <span className="layer-thumb is-icon"><I size={14} aria-hidden="true" /></span>;
}

function LayersList() {
  const side = useStore((s) => s.ui.side);
  const layers = useStore((s) => s.doc[sideKey(s.ui.side)]);
  const selection = useStore((s) => s.ui.selection);
  const setUI = useStore((s) => s.setUI);
  const [dragId, setDragId] = useState(null);
  const [overIdx, setOverIdx] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const shown = [...layers].reverse(); // top of the stack first
  if (!layers.length) {
    return (
      <div className="empty-state">
        <p>{side === 'inside' ? 'Nothing printed inside yet. Add a neck label or an inside print.' : 'No artwork yet — add an image or text.'}</p>
        <p className="muted small">Tip: paste a picture with Ctrl+V, or drop files on the pattern.</p>
      </div>
    );
  }
  return (
    <ul className="layers" role="listbox" aria-label="Layers">
      {shown.map((l, i) => (
        <li
          key={l.id}
          role="option"
          aria-selected={selection === l.id}
          className={`layer ${selection === l.id ? 'is-on' : ''} ${!l.visible ? 'is-hidden' : ''} ${overIdx === i && dragId ? 'is-over' : ''}`}
          draggable
          onDragStart={(e) => { setDragId(l.id); e.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={(e) => { e.preventDefault(); setOverIdx(i); }}
          onDragEnd={() => { setDragId(null); setOverIdx(null); }}
          onDrop={(e) => { e.preventDefault(); if (dragId && dragId !== l.id) reorderLayer(dragId, layers.length - 1 - i); setDragId(null); setOverIdx(null); }}
          onClick={() => setUI({ selection: l.id })}
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter') setUI({ selection: l.id }); }}
        >
          <GripVertical className="grip" size={13} aria-hidden="true" />
          <LayerIcon l={l} />
          <div className="layer-text">
            {renaming === l.id ? (
              <input
                autoFocus
                defaultValue={l.name}
                aria-label="Layer name"
                onBlur={(e) => { patchLayer(l.id, { name: e.target.value || l.name }); setRenaming(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null); }}
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <span className="layer-name" onDoubleClick={() => setRenaming(l.id)} title="Double-click to rename">{l.type === 'text' ? l.text.split('\n')[0] || 'Text' : l.name}</span>
            )}
            <span className="layer-meta">{l.type === 'repeat' ? 'All-over print' : engine.garment && !engine.garment.layout.pos[l.piece] ? `not on this garment (${l.piece})` : `${pieceName(l.piece)}${l.wrap ? ' · wraps seams' : ''}`}</span>
          </div>
          <IconButton icon={l.visible ? Eye : EyeOff} size={14} label={l.visible ? 'Hide' : 'Show'} onClick={(e) => { e.stopPropagation(); patchLayer(l.id, { visible: !l.visible }); }} />
          <IconButton icon={l.locked ? Lock : LockOpen} size={14} label={l.locked ? 'Unlock' : 'Lock'} className={l.locked ? '' : 'dim'} onClick={(e) => { e.stopPropagation(); patchLayer(l.id, { locked: !l.locked }); }} />
        </li>
      ))}
    </ul>
  );
}

function TransformFields({ l, unit }) {
  const g = engine.garment;
  const pieces = g ? [...g.pieces.map((p) => ({ value: p.id, label: p.name })), ...g.trims.map((t) => ({ value: t.id, label: t.name }))] : [];
  const set = (patch, key) => patchLayer(l.id, patch, key);
  const aspect = l.w / l.h;
  return (
    <>
      <Select label="Piece" value={l.piece} onChange={(v) => set({ piece: v })} options={pieces} />
      <div className="grid2">
        <NumberField label="X" unit={unit} step={unit === 'mm' ? 1 : 0.1} value={toUnit(l.x, unit)} onChange={(v) => set({ x: fromUnit(v, unit) }, `x-${l.id}`)} />
        <NumberField label="Y" unit={unit} step={unit === 'mm' ? 1 : 0.1} value={toUnit(l.y, unit)} onChange={(v) => set({ y: fromUnit(v, unit) }, `y-${l.id}`)} />
        <NumberField label="W" unit={unit} step={unit === 'mm' ? 1 : 0.1} min={0.1} value={toUnit(l.w, unit)} onChange={(v) => { const w = fromUnit(v, unit); set({ w, h: w / aspect, ...(l.fontSize ? { fontSize: l.fontSize * (w / l.w) } : {}) }, `w-${l.id}`); }} />
        <NumberField label="H" unit={unit} step={unit === 'mm' ? 1 : 0.1} min={0.1} value={toUnit(l.h, unit)} onChange={(v) => { const h = fromUnit(v, unit); set({ h, w: h * aspect, ...(l.fontSize ? { fontSize: l.fontSize * (h / l.h) } : {}) }, `h-${l.id}`); }} />
      </div>
      <Slider label="Rotate" value={l.rot || 0} min={-180} max={180} step={1} unit="°" onChange={(v, o) => patchLayer(l.id, { rot: v }, o?.live ? undefined : `rot-${l.id}`)} />
      <div className="btn-row">
        <IconButton icon={AlignCenterHorizontal} label="Centre on piece" onClick={() => alignLayer('hcenter')} />
        <IconButton icon={ArrowUpToLine} label="Classic chest position (7.5 cm below collar)" onClick={() => alignLayer('chest')} />
        <IconButton icon={Maximize2} label="Fill the piece" onClick={() => alignLayer('fill')} />
        <IconButton icon={FlipHorizontal2} label="Flip horizontally" active={!!l.flipX} onClick={() => set({ flipX: !l.flipX })} />
        <IconButton icon={FlipVertical2} label="Flip vertically" active={!!l.flipY} onClick={() => set({ flipY: !l.flipY })} />
      </div>
      <p className="readout">Print size <strong>{fmt(l.w, unit)} × {fmt(l.h, unit)}</strong></p>
    </>
  );
}

function TextFields({ l }) {
  const weights = FONT_WEIGHTS[l.font] || [400, 700];
  return (
    <>
      <label className="field-label" htmlFor={`txt-${l.id}`}>Text</label>
      <textarea id={`txt-${l.id}`} className="text-input" rows={2} value={l.text} onChange={(e) => updateText(l.id, { text: e.target.value })} />
      <div className="font-grid" role="radiogroup" aria-label="Font">
        {Object.keys(FONT_STACKS).map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={l.font === f}
            className={`font-chip ${l.font === f ? 'is-on' : ''}`}
            style={{ fontFamily: FONT_STACKS[f], fontWeight: (FONT_WEIGHTS[f] || [700]).includes(700) ? 700 : (FONT_WEIGHTS[f] || [400])[0] }}
            onClick={() => updateText(l.id, { font: f, weight: (FONT_WEIGHTS[f] || [700]).includes(l.weight) ? l.weight : (FONT_WEIGHTS[f] || [700]).slice(-1)[0] })}
            title={f}
          >
            {f === 'Noto Sans JP' ? '卍解 Aa' : f === 'Cairo' ? 'عربي Aa' : 'Aa'}
            <small>{f}</small>
          </button>
        ))}
      </div>
      {weights.length > 1 && (
        <Segmented label="Weight" size="sm" value={l.weight} onChange={(v) => updateText(l.id, { weight: v })} options={weights.map((w) => ({ value: w, label: String(w) }))} />
      )}
      <ColorField label="Ink" value={l.color} onChange={(c) => patchLayer(l.id, { color: c }, `color-${l.id}`)} />
      <Slider label="Outline" value={l.strokeWidth || 0} min={0} max={8} step={0.1} unit=" mm" onChange={(v) => updateText(l.id, { strokeWidth: v })} />
      {l.strokeWidth > 0 && <ColorField label="Outline colour" value={l.strokeColor} onChange={(c) => patchLayer(l.id, { strokeColor: c }, `sc-${l.id}`)} />}
      <Slider label="Spacing" value={l.letterSpacing || 0} min={-0.1} max={0.6} step={0.01} onChange={(v) => updateText(l.id, { letterSpacing: v })} />
      <Slider label="Arc" value={l.arc || 0} min={-180} max={180} step={1} unit="°" hint="Curve the text (college arch)" onChange={(v) => updateText(l.id, { arc: v })} />
      {String(l.text).includes('\n') && <Slider label="Line height" value={l.lineHeight || 1.05} min={0.7} max={2} step={0.01} onChange={(v) => updateText(l.id, { lineHeight: v })} />}
      {String(l.text).includes('\n') && (
        <Segmented label="Align" size="sm" value={l.align || 'center'} onChange={(v) => updateText(l.id, { align: v })} options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} />
      )}
    </>
  );
}

function ImageFields({ l }) {
  const a = l.adjust || {};
  const set = (k, v, live) => patchLayer(l.id, { adjust: { ...a, [k]: v } }, live ? undefined : `adj-${k}-${l.id}`);
  return (
    <>
      <Slider label="Hue" value={a.hue || 0} min={-180} max={180} step={1} unit="°" onChange={(v, o) => set('hue', v, o?.live)} />
      <Slider label="Saturation" value={a.sat ?? 1} min={0} max={2} step={0.01} onChange={(v, o) => set('sat', v, o?.live)} />
      <Slider label="Brightness" value={a.bright ?? 1} min={0} max={2} step={0.01} onChange={(v, o) => set('bright', v, o?.live)} />
      <Slider label="Contrast" value={a.contrast ?? 1} min={0} max={2} step={0.01} onChange={(v, o) => set('contrast', v, o?.live)} />
      <Toggle label="Greyscale" checked={!!a.gray} onChange={(v) => set('gray', v)} />
      <Toggle label="Invert" checked={!!a.invert} onChange={(v) => set('invert', v)} />
      <Button icon={Wand2} size="sm" onClick={() => knockoutWhite(l.id)}>Remove white background</Button>
    </>
  );
}

function ShapeFields({ l }) {
  const set = (patch, key) => patchLayer(l.id, patch, key);
  return (
    <>
      <Select label="Shape" value={l.shape} onChange={(v) => set({ shape: v })} options={[
        { value: 'rect', label: 'Rectangle' }, { value: 'ellipse', label: 'Ellipse' }, { value: 'triangle', label: 'Triangle' },
        { value: 'star', label: 'Star' }, { value: 'line', label: 'Line' }, { value: 'stripes', label: 'Stripes' },
      ]} />
      {l.shape !== 'line' && <ColorField label="Fill" value={l.fill === 'none' ? null : l.fill} allowNone onChange={(c) => set({ fill: c || 'none' }, `fill-${l.id}`)} />}
      <Slider label="Stroke" value={l.strokeWidth || 0} min={0} max={30} step={0.5} unit=" mm" onChange={(v, o) => set({ strokeWidth: v }, o?.live ? undefined : `sw-${l.id}`)} />
      {(l.strokeWidth > 0 || l.shape === 'line') && <ColorField label="Stroke colour" value={l.strokeColor} onChange={(c) => set({ strokeColor: c }, `stc-${l.id}`)} />}
      {l.shape === 'rect' && <Slider label="Corner radius" value={l.radius || 0} min={0} max={Math.min(l.w, l.h) / 2} step={0.5} unit=" mm" onChange={(v) => set({ radius: v }, `rad-${l.id}`)} />}
      {l.shape === 'star' && <Slider label="Points" value={l.points || 5} min={3} max={12} step={1} onChange={(v) => set({ points: v }, `pts-${l.id}`)} />}
      {l.shape === 'stripes' && <Slider label="Stripes" value={l.count || 3} min={1} max={12} step={1} onChange={(v) => set({ count: v }, `cnt-${l.id}`)} />}
    </>
  );
}

function RepeatFields({ l }) {
  const set = (patch, key) => patchLayer(l.id, patch, key);
  return (
    <>
      <Slider label="Tile size" value={l.tile || 90} min={15} max={400} step={1} unit=" mm" onChange={(v, o) => set({ tile: v }, o?.live ? undefined : `tile-${l.id}`)} />
      <Slider label="Motif scale" value={l.scaleArt ?? 0.8} min={0.2} max={1} step={0.01} onChange={(v, o) => set({ scaleArt: v }, o?.live ? undefined : `sa-${l.id}`)} />
      <Slider label="Rotate" value={l.rot || 0} min={-180} max={180} step={1} unit="°" onChange={(v, o) => set({ rot: v }, o?.live ? undefined : `rr-${l.id}`)} />
      <Slider label="Offset X" value={l.offX || 0} min={0} max={l.tile || 90} step={1} unit=" mm" onChange={(v) => set({ offX: v }, `ox-${l.id}`)} />
      <Slider label="Offset Y" value={l.offY || 0} min={0} max={l.tile || 90} step={1} unit=" mm" onChange={(v) => set({ offY: v }, `oy-${l.id}`)} />
      <Toggle label="Half-drop (brick)" checked={!!l.stagger} onChange={(v) => set({ stagger: v })} />
    </>
  );
}

function LayerProps() {
  const id = useStore((s) => s.ui.selection);
  const l = useStore((s) => (s.ui.selection ? findLayer(s.doc, s.ui.selection) : null));
  const unit = useStore((s) => s.ui.unit);
  if (!id || !l) return null;
  const kind = l.type === 'text' ? 'Text' : l.type === 'image' ? 'Image' : l.type === 'repeat' ? 'All-over print' : 'Shape';
  return (
    <>
      <Section title={`${kind} properties`} id="layerprops" right={
        <div className="sec-actions">
          <IconButton icon={ChevronUp} size={14} label="Bring forward" onClick={() => moveLayer(l.id, 1)} />
          <IconButton icon={ChevronDown} size={14} label="Send backward" onClick={() => moveLayer(l.id, -1)} />
          <IconButton icon={Copy} size={14} label="Duplicate (Ctrl+D)" onClick={() => duplicateLayer(l.id)} />
          <IconButton icon={Trash2} size={14} label="Delete (Del)" className="danger" onClick={() => deleteLayer(l.id)} />
        </div>
      }>
        {l.type === 'text' && <TextFields l={l} />}
        {l.type === 'image' && <ImageFields l={l} />}
        {l.type === 'shape' && <ShapeFields l={l} />}
        {l.type === 'repeat' && <RepeatFields l={l} />}
      </Section>
      {l.type !== 'repeat' && (
        <Section title="Placement" id="placement">
          <TransformFields l={l} unit={unit} />
          <Toggle label="Continue across seams" hint="Artwork that runs over a seam carries on onto the neighbouring piece, like a real all-over print." checked={!!l.wrap} onChange={(v) => patchLayer(l.id, { wrap: v })} />
        </Section>
      )}
      <Section title="Blending" id="blending" defaultOpen={false}>
        <Slider label="Opacity" value={l.opacity ?? 1} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v, o) => patchLayer(l.id, { opacity: v }, o?.live ? undefined : `op-${l.id}`)} />
        <Select label="Blend" value={l.blend || 'source-over'} onChange={(v) => patchLayer(l.id, { blend: v })} options={BLENDS.map(([value, label]) => ({ value, label }))} />
      </Section>
    </>
  );
}

function BrandKit() {
  const kit = BRAND_KITS[0];
  const [busy, setBusy] = useState(false);
  const add = async (a) => {
    setBusy(true);
    try {
      const st = useStore.getState();
      const existing = Object.values(st.assets).find((x) => x.src === a.src);
      addImageLayer(existing || (await loadAsset(a.src, a.name)));
    } finally { setBusy(false); }
  };
  return (
    <Section title={`Brand kit · ${kit.name}`} id="brandkit">
      <p className="muted small">{kit.tagline} — click to place on the garment.</p>
      <div className="kit-assets">
        {kit.assets.map((a) => (
          <button key={a.src} type="button" className="kit-asset" disabled={busy} onClick={() => add(a)} title={`Add ${a.name}`}>
            <img src={a.src} alt="" />
            <span>{a.name}</span>
          </button>
        ))}
      </div>
      <div className="kit-colors" aria-label="Brand colours">
        {kit.colors.map((c) => <span key={c} className="kit-color" style={{ background: c }} title={c} />)}
        <small className="muted">brand colours appear first in every colour picker</small>
      </div>
    </Section>
  );
}

export default function DesignTab() {
  const fileRef = useRef(null);
  const repRef = useRef(null);
  const side = useStore((s) => s.ui.side);
  const [shapeOpen, setShapeOpen] = useState(false);
  return (
    <>
      <Section title="Artwork" id="artwork">
        <div className="art-buttons">
          <Button icon={ImagePlus} variant="tile" onClick={() => fileRef.current?.click()}>Image</Button>
          <Button icon={Type} variant="tile" onClick={() => addText(undefined, side === 'inside' ? { text: 'SIZE M\n100% COTTON', fontSize: 9, font: 'Inter', weight: 700, letterSpacing: 0.08 } : {})}>{side === 'inside' ? 'Label' : 'Text'}</Button>
          <Button icon={Shapes} variant="tile" aria-expanded={shapeOpen} onClick={() => setShapeOpen(!shapeOpen)}>Shape</Button>
          <Button icon={Grid3x3} variant="tile" onClick={() => repRef.current?.click()} title="Tile an image over the whole garment">All-over</Button>
        </div>
        {shapeOpen && (
          <div className="shape-row">
            {[['rect', Square], ['ellipse', Circle], ['triangle', Triangle], ['star', Star], ['line', Minus], ['stripes', ImageIcon]].map(([k, I]) => (
              <IconButton key={k} icon={k === 'stripes' ? Grid3x3 : I} label={k} onClick={() => { addShape(k); setShapeOpen(false); }} />
            ))}
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={async (e) => { for (const f of e.target.files) await addImageFromFile(f); e.target.value = ''; }} />
        <input ref={repRef} type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files[0];
          if (f) { const a = await loadAsset(await fileToDataURL(f), f.name.replace(/\.[^.]+$/, '')); addRepeat(a); }
          e.target.value = '';
        }} />
      </Section>
      <BrandKit />
      <Section title={side === 'inside' ? 'Inside layers' : 'Layers'} id="layers">
        <LayersList />
      </Section>
      <LayerProps />
    </>
  );
}
