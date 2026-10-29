import { useEffect, useRef, useState } from 'react';
import { MousePointer2, Hand, ImagePlus, Type, Shapes, Minus, Plus, Maximize } from 'lucide-react';
import { useStore } from '../state/store.js';
import { engine } from '../engine.js';
import { PatternEditor } from '../editor2d/PatternEditor.js';
import { Segmented, IconButton } from './controls.jsx';
import { addImageFromFile, addText, addShape } from '../actions.js';
import { fmt } from '../editor2d/units.js';

export default function PatternPanel() {
  const canvasRef = useRef(null);
  const edRef = useRef(null);
  const fileRef = useRef(null);
  const [zoom, setZoom] = useState(0.5);
  const [cursor, setCursor] = useState(null);
  const [dropping, setDropping] = useState(false);
  const ui = useStore((s) => s.ui);
  const setUI = useStore((s) => s.setUI);
  const nPieces = useStore(() => (engine.garment ? engine.garment.pieces.length + engine.garment.trims.length : 0));
  useStore((s) => s.doc.garment);

  useEffect(() => {
    const ed = new PatternEditor(canvasRef.current, engine);
    ed.onZoom = setZoom;
    ed.onCursor = (p, piece) => setCursor(piece ? { ...p, piece } : null);
    ed.onCreate = (tool, piece, at) => {
      if (tool === 'text') addText({ piece, ...at });
      else addShape('rect', { piece, ...at });
    };
    edRef.current = ed;
    window.__editor = ed;
    return () => ed.dispose();
  }, []);

  const onDrop = async (e) => {
    e.preventDefault();
    setDropping(false);
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const ed = edRef.current;
    const r = canvasRef.current.getBoundingClientRect();
    const P = ed.toLayout(e.clientX - r.left, e.clientY - r.top);
    const piece = ed.pieceAt(P.x, P.y);
    for (const f of files) await addImageFromFile(f, piece ? { piece, ...ed.toLocal(piece, P.x, P.y) } : undefined);
  };

  const pieceName = cursor && (engine.garment?.pieces.find((p) => p.id === cursor.piece)?.name || engine.garment?.trims.find((t) => t.id === cursor.piece)?.name);

  return (
    <section className="panel panel-pattern" aria-label="Sewing pattern editor">
      <div className="panel-head">
        <h2>Sewing pattern</h2>
        <span className="muted">{nPieces} pieces</span>
        <div className="grow" />
        <Segmented
          label="Print side"
          size="sm"
          value={ui.side}
          onChange={(v) => setUI({ side: v, selection: null })}
          options={[{ value: 'outside', label: 'Outside' }, { value: 'inside', label: 'Inside' }]}
        />
      </div>
      <div
        className={`pattern-body ${dropping ? 'is-dropping' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDropping(true); }}
        onDragLeave={() => setDropping(false)}
        onDrop={onDrop}
      >
        <canvas ref={canvasRef} className="pattern-canvas" aria-label="Pattern pieces. Drop images here." tabIndex={0} />
        <div className="tool-rail" role="toolbar" aria-label="Tools">
          <IconButton icon={MousePointer2} label="Select (V)" active={ui.tool === 'select'} onClick={() => setUI({ tool: 'select' })} />
          <IconButton icon={Hand} label="Pan (H, or hold Space)" active={ui.tool === 'hand'} onClick={() => setUI({ tool: 'hand' })} />
          <div className="rail-sep" />
          <IconButton icon={ImagePlus} label="Add image" onClick={() => fileRef.current?.click()} />
          <IconButton icon={Type} label="Add text (T) — click a piece" active={ui.tool === 'text'} onClick={() => setUI({ tool: ui.tool === 'text' ? 'select' : 'text' })} />
          <IconButton icon={Shapes} label="Add shape — click a piece" active={ui.tool === 'shape'} onClick={() => setUI({ tool: ui.tool === 'shape' ? 'select' : 'shape' })} />
          <div className="rail-sep" />
          <div className="unit-switch" role="radiogroup" aria-label="Units">
            {['mm', 'cm', 'in'].map((u) => (
              <button key={u} type="button" role="radio" aria-checked={ui.unit === u} className={ui.unit === u ? 'is-on' : ''} onClick={() => setUI({ unit: u })}>{u}</button>
            ))}
          </div>
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={async (e) => { for (const f of e.target.files) await addImageFromFile(f); e.target.value = ''; }} />
        {dropping && <div className="drop-hint">Drop to place on the piece under the cursor</div>}
        <div className="zoom-bar">
          <IconButton icon={Minus} label="Zoom out" size={15} onClick={() => edRef.current?.setZoom(zoom / 1.25)} />
          <span className="zoom-val">{Math.round(zoom * 100 / 0.5)}%</span>
          <IconButton icon={Plus} label="Zoom in" size={15} onClick={() => edRef.current?.setZoom(zoom * 1.25)} />
          <IconButton icon={Maximize} label="Fit pieces" size={15} onClick={() => edRef.current?.fit()} />
        </div>
        <div className="cursor-readout" aria-hidden="true">
          {cursor ? `${pieceName} · x ${fmt(cursor.x - engine.garment.layout.pos[cursor.piece].x, ui.unit)} · y ${fmt(cursor.y - engine.garment.layout.pos[cursor.piece].y, ui.unit)}` : ui.side === 'inside' ? 'Inside view — prints here face the wearer (neck labels, inside prints)' : 'Drop or paste artwork · scroll to zoom · Space+drag to pan'}
        </div>
      </div>
    </section>
  );
}
