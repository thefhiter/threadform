import { useStore } from '../state/store.js';
import { LIGHTS } from '../viewer3d/Viewer.js';
import { GOBOS, goboCanvas } from '../texture/gobos.js';
import { Section, Slider, Toggle, ColorField, Select } from './controls.jsx';
import { useEffect, useRef } from 'react';

const setScene = (recipe, coalesce) => useStore.getState().update((d) => recipe(d.scene), coalesce ? { coalesce } : {});

const BACKDROPS = ['#d8d4cc', '#f4f2ec', '#ffffff', '#e7dccd', '#c9d3cf', '#b9c4d6', '#2b2d33', '#121316', '#8e1f24', '#d9b38c', '#a7b59b', '#f2c14e'];

function GoboThumb({ id }) {
  const ref = useRef(null);
  useEffect(() => {
    if (id === 'none' || !ref.current) return;
    const c = ref.current.getContext('2d');
    c.drawImage(goboCanvas(id), 0, 0, 56, 40);
  }, [id]);
  return id === 'none' ? <span className="gobo-none" /> : <canvas ref={ref} width={56} height={40} aria-hidden="true" />;
}

export default function SceneTab() {
  const sc = useStore((s) => s.doc.scene);
  const pose = useStore((s) => s.doc.pose);
  return (
    <>
      <Section title="Backdrop" id="backdrop">
        <ColorField value={sc.backdrop} swatches={BACKDROPS} onChange={(c) => setScene((s) => { s.backdrop = c; }, 'backdrop')} />
      </Section>
      <Section title="Lighting" id="lighting">
        <div className="light-grid" role="radiogroup" aria-label="Lighting preset">
          {Object.entries(LIGHTS).map(([k, L]) => (
            <button key={k} type="button" role="radio" aria-checked={sc.light === k} className={`light-card ${sc.light === k ? 'is-on' : ''}`} onClick={() => setScene((s) => { s.light = k; s.keyAngle = L.key[1]; })}>
              <span className={`light-dot l-${k}`} aria-hidden="true" />
              {L.name}
            </button>
          ))}
        </div>
        <Slider label="Key angle" value={sc.keyAngle ?? 35} min={-90} max={90} step={1} unit="°" onChange={(v) => setScene((s) => { s.keyAngle = v; }, 'key-angle')} />
        <Slider label="Key light" value={sc.keyIntensity ?? 1} min={0.2} max={2.5} step={0.01} onChange={(v) => setScene((s) => { s.keyIntensity = v; }, 'key-int')} />
        <Slider label="Exposure" value={sc.exposure ?? 1} min={0.4} max={2} step={0.01} onChange={(v) => setScene((s) => { s.exposure = v; }, 'exposure')} />
        <Toggle label="Shadows" checked={sc.shadow !== false} onChange={(v) => setScene((s) => { s.shadow = v; })} />
      </Section>
      <Section title="Shadow pattern (gobo)" id="gobo">
        <div className="gobo-grid" role="radiogroup" aria-label="Gobo">
          {GOBOS.map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={sc.gobo === g.id} className={`gobo-card ${sc.gobo === g.id ? 'is-on' : ''}`} onClick={() => setScene((s) => { s.gobo = g.id; })}>
              <GoboThumb id={g.id} />
              <span>{g.name}</span>
            </button>
          ))}
        </div>
      </Section>
      {pose === 'hanger' && (
        <Section title="Hanger" id="hanger">
          <Toggle label="Show hanger" checked={!!sc.hanger} onChange={(v) => setScene((s) => { s.hanger = v; })} />
          {sc.hanger && (
            <Select label="Style" value={sc.hangerStyle || 'wood'} onChange={(v) => setScene((s) => { s.hangerStyle = v; })} options={[{ value: 'wood', label: 'Natural wood' }, { value: 'black', label: 'Matte black' }, { value: 'white', label: 'White' }, { value: 'chrome', label: 'Chrome' }]} />
          )}
        </Section>
      )}
    </>
  );
}
