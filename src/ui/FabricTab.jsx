import { Plus, X } from 'lucide-react';
import { useStore } from '../state/store.js';
import { engine } from '../engine.js';
import { MATERIALS } from '../texture/fabrics.js';
import { Section, Slider, Select, ColorField, Segmented, IconButton, Button } from './controls.jsx';

const S = () => useStore.getState();
const setFabric = (recipe, coalesce) => S().update((d) => recipe(d.fabric), coalesce ? { coalesce } : {});

function GradientEditor({ gr }) {
  const css = `linear-gradient(90deg, ${[...gr.stops].sort((a, b) => a.p - b.p).map((s) => `${s.c} ${Math.round(s.p * 100)}%`).join(', ')})`;
  return (
    <div className="gradient-editor">
      <div className="gradient-preview" style={{ background: css }} aria-hidden="true" />
      <Segmented label="Gradient type" size="sm" value={gr.type} onChange={(v) => setFabric((f) => { f.gradient.type = v; })} options={[{ value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }]} />
      {gr.type === 'linear' && <Slider label="Angle" value={gr.angle ?? 90} min={0} max={360} step={1} unit="°" onChange={(v) => setFabric((f) => { f.gradient.angle = v; }, 'grad-angle')} />}
      {gr.stops.map((st, i) => (
        <div key={i} className="stop-row">
          <label className="swatch swatch-custom" style={{ '--sw': st.c }} title="Stop colour">
            <input type="color" value={st.c} aria-label={`Stop ${i + 1} colour`} onChange={(e) => setFabric((f) => { f.gradient.stops[i].c = e.target.value; }, `stop-c-${i}`)} />
          </label>
          <input type="range" min={0} max={1} step={0.01} value={st.p} aria-label={`Stop ${i + 1} position`} style={{ '--pct': `${st.p * 100}%` }} onChange={(e) => setFabric((f) => { f.gradient.stops[i].p = parseFloat(e.target.value); }, `stop-p-${i}`)} />
          <span className="stop-val">{Math.round(st.p * 100)}%</span>
          <IconButton icon={X} size={13} label="Remove stop" disabled={gr.stops.length <= 2} onClick={() => setFabric((f) => { f.gradient.stops.splice(i, 1); })} />
        </div>
      ))}
      {gr.stops.length < 5 && (
        <Button icon={Plus} size="sm" onClick={() => setFabric((f) => { f.gradient.stops.push({ c: '#f2c14e', p: 0.5 }); })}>Add colour (max 5)</Button>
      )}
    </div>
  );
}

export default function FabricTab() {
  const fabric = useStore((s) => s.doc.fabric);
  useStore((s) => s.doc.garment);
  const g = engine.garment;
  const M = MATERIALS[fabric.material] || MATERIALS.cotton;
  return (
    <>
      <Section title="Colour" id="fabcolor">
        <Segmented label="Colour mode" size="sm" value={fabric.mode} onChange={(v) => setFabric((f) => { f.mode = v; })} options={[{ value: 'solid', label: 'Solid' }, { value: 'gradient', label: 'Gradient' }]} />
        {fabric.mode === 'solid' ? (
          <ColorField value={fabric.color} onChange={(c) => setFabric((f) => { f.color = c; }, 'fabric-color')} />
        ) : (
          <GradientEditor gr={fabric.gradient} />
        )}
      </Section>
      <Section title="Colour blocking" id="blocking" defaultOpen={false}>
        <p className="muted small">Give individual pieces their own colour — e.g. contrast sleeves.</p>
        {g && [...g.pieces, ...g.trims].map((p) => (
          <div key={p.id} className="block-row">
            <span>{p.name}</span>
            <div className="swatches compact">
              <button type="button" className={`swatch swatch-none ${!fabric.pieceColors[p.id] ? 'is-on' : ''}`} title="Same as body" aria-label={`${p.name}: same as body`} onClick={() => setFabric((f) => { delete f.pieceColors[p.id]; })} />
              {['#1a1b1f', '#f4f2ec', '#8e1f24', '#ff5b3a', '#2b3140', '#d2b48c'].map((c) => (
                <button key={c} type="button" className={`swatch ${fabric.pieceColors[p.id] === c ? 'is-on' : ''}`} style={{ '--sw': c }} aria-label={`${p.name}: ${c}`} onClick={() => setFabric((f) => { f.pieceColors[p.id] = c; })} />
              ))}
              <label className="swatch swatch-custom" style={{ '--sw': fabric.pieceColors[p.id] || '#888888' }} title="Custom">
                <input type="color" value={fabric.pieceColors[p.id] || '#888888'} aria-label={`${p.name} custom colour`} onChange={(e) => setFabric((f) => { f.pieceColors[p.id] = e.target.value; }, `pc-${p.id}`)} />
              </label>
            </div>
          </div>
        ))}
      </Section>
      <Section title="Material" id="material">
        <Select label="Fabric" value={fabric.material} onChange={(v) => setFabric((f) => { f.material = v; })} options={Object.entries(MATERIALS).map(([k, m]) => ({ value: k, label: `${m.name} · ${m.gsm} gsm` }))} />
        <Slider label="Wrinkles" value={fabric.wrinkles ?? 0.5} min={0} max={1.5} step={0.01} onChange={(v) => setFabric((f) => { f.wrinkles = v; }, 'fab-wrinkles')} hint="Fold detail on the draped garment" />
        <Slider label="Texture" value={fabric.texture ?? 0.5} min={0} max={1} step={0.01} onChange={(v) => setFabric((f) => { f.texture = v; }, 'fab-tex')} hint="How strongly the knit shows" />
        <Slider label="Knit size" value={fabric.knit ?? 1} min={0.5} max={4} step={0.05} format={(v) => `×${v.toFixed(2)}`} onChange={(v) => setFabric((f) => { f.knit = v; }, 'fab-knit')} hint={`Stitch ≈ ${(M.tileMM * (fabric.knit ?? 1) / 4).toFixed(2)} mm`} />
        <Slider label="Brightness" value={fabric.brightness ?? 1} min={0.6} max={1.4} step={0.01} onChange={(v) => setFabric((f) => { f.brightness = v; }, 'fab-bright')} />
      </Section>
    </>
  );
}
