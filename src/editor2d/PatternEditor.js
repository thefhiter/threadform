// Canvas-based sewing-pattern editor. Shows every piece at true scale with rulers, draws the
// composited atlas (exactly what will print), and lets you place / scale / rotate artwork.
// Layer coordinates are piece-local millimetres; on the INSIDE view pieces are mirrored.

import { useStore, findLayer, sideKey } from '../state/store.js';
import { pointInPolygon } from '../garment/geom2d.js';
import { fmt, UNITS } from './units.js';

const RULER = 22;
const HANDLE = 8;
const ROT_OFFSET = 26;

export class PatternEditor {
  constructor(canvas, engine) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = engine;
    this.zoom = 0.5; // px per mm
    this.panX = 40;
    this.panY = 40;
    this.hover = null;
    this.drag = null;
    this.guides = [];
    this.spaceDown = false;
    this.dpr = 1;
    this.needsFit = true;
    this.colors = {};
    this._raf = 0;

    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onKey = this.onKey.bind(this);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', () => { this.hover = null; this.request(); });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
    this.offEngine = engine.on((what) => { if (what === 'garment') this.needsFit = true; this.request(); });
    this.unsub = useStore.subscribe(() => this.request());
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement);
    this.readTheme();
    this.mo = new MutationObserver(() => { this.readTheme(); this.request(); });
    this.mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.resize();
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    this.ro.disconnect();
    this.mo.disconnect();
    this.offEngine();
    this.unsub();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
  }

  readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim();
    this.colors = {
      canvas: v('--canvas'), ruler: v('--ruler'), line: v('--line-strong'), text: v('--text-2'), text3: v('--text-3'),
      select: v('--select'), accent: v('--accent'), pieceLine: v('--piece-line'), surface: v('--surface'),
    };
  }

  resize() {
    const el = this.canvas.parentElement;
    const w = el.clientWidth, h = el.clientHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(w * this.dpr));
    this.canvas.height = Math.max(1, Math.round(h * this.dpr));
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.w = w; this.h = h;
    if (this.needsFit) this.fit();
    this.request();
  }

  request() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); });
  }

  get garment() { return this.engine.garment; }
  get state() { return useStore.getState(); }
  get side() { return this.state.ui.side; }

  fit() {
    const g = this.garment;
    if (!g || this.w < 10) return;
    const L = g.layout;
    const pad = 46;
    const z = Math.min((this.w - RULER - pad * 2) / L.w, (this.h - RULER - pad * 2 - 30) / L.h);
    this.zoom = Math.max(0.05, z);
    this.panX = RULER + (this.w - RULER - L.w * this.zoom) / 2;
    this.panY = RULER + (this.h - RULER - L.h * this.zoom) / 2 - 8;
    this.needsFit = false;
    this.onZoom?.(this.zoom);
    this.request();
  }

  setZoom(z, cx = this.w / 2, cy = this.h / 2) {
    z = Math.min(12, Math.max(0.05, z));
    const X = (cx - this.panX) / this.zoom, Y = (cy - this.panY) / this.zoom;
    this.zoom = z;
    this.panX = cx - X * z;
    this.panY = cy - Y * z;
    this.onZoom?.(z);
    this.request();
  }

  // --- coordinate helpers ---------------------------------------------------------------
  toLayout(sx, sy) { return { x: (sx - this.panX) / this.zoom, y: (sy - this.panY) / this.zoom }; }
  /**
   * layout mm → piece-local mm. Coordinates are always "as displayed": on the inside view the
   * compositor mirrors the print onto the inner surface, the editor shows it un-mirrored.
   */
  toLocal(pid, X, Y) {
    const o = this.garment.layout.pos[pid];
    return { x: X - o.x, y: Y - o.y };
  }
  fromLocal(pid, x, y) {
    const o = this.garment.layout.pos[pid];
    return { x: o.x + x, y: o.y + y };
  }
  isTrim(pid) { return !!this.garment.trims.find((t) => t.id === pid); }
  /** Layers can sit on pieces the current garment doesn't have (e.g. sleeves on a tank top). */
  hasPiece(pid) { return !!(pid && this.garment?.layout.pos[pid]); }

  pieceAt(X, Y) {
    const g = this.garment;
    for (const p of g.pieces) {
      const o = g.layout.pos[p.id];
      if (pointInPolygon({ x: X - o.x, y: Y - o.y }, p.outline)) return p.id;
    }
    for (const t of g.trims) {
      const o = g.layout.pos[t.id];
      if (X >= o.x && X <= o.x + t.w && Y >= o.y && Y <= o.y + t.h) return t.id;
    }
    return null;
  }

  /** Corners of a layer box in screen space (with rotation). */
  layerQuad(l) {
    const c = this.fromLocal(l.piece, l.x, l.y);
    const ra = ((l.rot || 0) * Math.PI) / 180;
    const cos = Math.cos(ra), sin = Math.sin(ra);
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
      const lx = (sx * l.w) / 2, ly = (sy * l.h) / 2;
      return { x: this.panX + (c.x + lx * cos - ly * sin) * this.zoom, y: this.panY + (c.y + lx * sin + ly * cos) * this.zoom };
    });
    return { pts, cx: this.panX + c.x * this.zoom, cy: this.panY + c.y * this.zoom, a: ra };
  }

  layers() {
    const s = this.state;
    return s.doc[sideKey(s.ui.side)];
  }

  hitLayer(sx, sy) {
    const ls = this.layers();
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i];
      if (!l.visible || l.type === 'repeat' || !this.hasPiece(l.piece)) continue;
      const q = this.layerQuad(l);
      if (pointInPolygon({ x: sx, y: sy }, q.pts)) return l;
    }
    return null;
  }

  hitHandle(sx, sy) {
    const sel = this.selected();
    if (!sel || sel.locked) return null;
    const q = this.layerQuad(sel);
    const names = ['nw', 'ne', 'se', 'sw'];
    for (let i = 0; i < 4; i++) if (Math.hypot(sx - q.pts[i].x, sy - q.pts[i].y) <= HANDLE + 2) return names[i];
    const mids = { n: [0, 1], e: [1, 2], s: [2, 3], w: [3, 0] };
    for (const k in mids) {
      const [a, b] = mids[k];
      const mx = (q.pts[a].x + q.pts[b].x) / 2, my = (q.pts[a].y + q.pts[b].y) / 2;
      if (Math.hypot(sx - mx, sy - my) <= HANDLE) return k;
    }
    const r = this.rotHandle(q);
    if (Math.hypot(sx - r.x, sy - r.y) <= HANDLE + 3) return 'rot';
    return null;
  }

  rotHandle(q) {
    const mx = (q.pts[0].x + q.pts[1].x) / 2, my = (q.pts[0].y + q.pts[1].y) / 2;
    const dx = mx - q.cx, dy = my - q.cy;
    const l = Math.hypot(dx, dy) || 1;
    return { x: mx + (dx / l) * ROT_OFFSET, y: my + (dy / l) * ROT_OFFSET, mx, my };
  }

  selected() {
    const s = this.state;
    const id = s.ui.selection;
    if (!id) return null;
    const l = findLayer(s.doc, id);
    if (!l) return null;
    const onSide = s.doc[sideKey(s.ui.side)].includes(l);
    return onSide && this.hasPiece(l.piece) ? l : null;
  }

  // --- events ---------------------------------------------------------------------------
  localPoint(e) {
    const r = this.canvas.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  }

  onKey(e) {
    if (e.code === 'Space' && !/input|textarea|select/i.test(e.target.tagName)) {
      this.spaceDown = e.type === 'keydown';
      this.canvas.style.cursor = this.spaceDown ? 'grab' : '';
      if (e.type === 'keydown' && e.target === document.body) e.preventDefault();
    }
  }

  onWheel(e) {
    e.preventDefault();
    const { sx, sy } = this.localPoint(e);
    if (e.ctrlKey || e.metaKey || !e.shiftKey) {
      const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      this.setZoom(this.zoom * k, sx, sy);
    } else {
      this.panX -= e.deltaY;
      this.request();
    }
  }

  onPointerDown(e) {
    const { sx, sy } = this.localPoint(e);
    const st = this.state;
    this.canvas.setPointerCapture(e.pointerId);
    const panMode = e.button === 1 || this.spaceDown || st.ui.tool === 'hand';
    if (panMode) {
      this.drag = { kind: 'pan', sx, sy, px: this.panX, py: this.panY };
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    // creation tools: click on a piece to drop text / shape
    if (st.ui.tool === 'text' || st.ui.tool === 'shape') {
      const P = this.toLayout(sx, sy);
      const pid = this.pieceAt(P.x, P.y);
      if (pid) this.onCreate?.(st.ui.tool, pid, this.toLocal(pid, P.x, P.y));
      return;
    }
    const handle = this.hitHandle(sx, sy);
    const sel = this.selected();
    if (handle && sel) {
      st.checkpoint();
      this.drag = { kind: handle === 'rot' ? 'rot' : 'scale', handle, id: sel.id, start: { ...sel }, sx, sy };
      return;
    }
    const hit = this.hitLayer(sx, sy);
    if (hit) {
      st.setUI({ selection: hit.id });
      if (hit.locked) return;
      st.checkpoint();
      const P = this.toLayout(sx, sy);
      this.drag = { kind: 'move', id: hit.id, start: { ...hit }, P0: P, moved: false };
      this.canvas.style.cursor = 'move';
      return;
    }
    st.setUI({ selection: null });
    this.drag = { kind: 'pan', sx, sy, px: this.panX, py: this.panY, soft: true };
  }

  onPointerMove(e) {
    const { sx, sy } = this.localPoint(e);
    const d = this.drag;
    if (!d) {
      const h = this.hitHandle(sx, sy);
      const l = h ? null : this.hitLayer(sx, sy);
      const cur = h ? (h === 'rot' ? 'grab' : this.cursorFor(h)) : l ? (l.locked ? 'not-allowed' : 'move') : (this.state.ui.tool === 'hand' || this.spaceDown ? 'grab' : this.state.ui.tool === 'text' || this.state.ui.tool === 'shape' ? 'crosshair' : 'default');
      this.canvas.style.cursor = cur;
      const hv = l ? l.id : null;
      if (hv !== this.hover) { this.hover = hv; this.request(); }
      this.cursor = this.toLayout(sx, sy);
      this.onCursor?.(this.cursor, this.pieceAt(this.cursor.x, this.cursor.y));
      return;
    }
    if (d.kind === 'pan') {
      this.panX = d.px + (sx - d.sx);
      this.panY = d.py + (sy - d.sy);
      this.request();
      return;
    }
    const st = this.state;
    const l = findLayer(st.doc, d.id);
    if (!l) return;
    if (d.kind === 'move') {
      const P = this.toLayout(sx, sy);
      let X = this.fromLocal(d.start.piece, d.start.x, d.start.y).x + (P.x - d.P0.x);
      let Y = this.fromLocal(d.start.piece, d.start.x, d.start.y).y + (P.y - d.P0.y);
      // which piece is under the layer centre now?
      const pid = this.pieceAt(X, Y) || d.start.piece;
      let loc = this.toLocal(pid, X, Y);
      // snapping (centre line, classic print positions)
      this.guides = [];
      if (!e.altKey) {
        const tol = 6 / this.zoom;
        if (Math.abs(loc.x) < tol && !this.isTrim(pid)) { loc.x = 0; this.guides.push({ pid, kind: 'v', x: 0, label: 'Centred' }); }
        const top = loc.y - l.h / 2;
        const g = this.garment;
        const piece = g.pieces.find((p) => p.id === pid);
        if (piece && (pid === 'front' || pid === 'back')) {
          // collar reference: centre-front / centre-back neck point
          const neckY = pid === 'front' ? g.pieces[0].edges[0].pts.reduce((m, p) => Math.max(m, p.y), 0) : g.pieces[1].edges[0].pts.reduce((m, p) => Math.max(m, p.y), 0);
          for (const off of [50, 75, 100]) {
            const target = neckY + off;
            if (Math.abs(top - target) < tol) { loc.y = target + l.h / 2; this.guides.push({ pid, kind: 'h', y: target, label: `${fmt(off, st.ui.unit)} below collar` }); break; }
          }
        }
      }
      st.update((doc) => {
        const t = findLayer(doc, d.id);
        t.piece = pid; t.x = +loc.x.toFixed(2); t.y = +loc.y.toFixed(2);
      }, { history: false });
      d.moved = true;
      return;
    }
    if (d.kind === 'rot') {
      const q = this.layerQuad(l);
      let a = (Math.atan2(sy - q.cy, sx - q.cx) * 180) / Math.PI + 90;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      else if (Math.abs(((a % 90) + 90) % 90) < 3 || Math.abs(((a % 90) + 90) % 90) > 87) a = Math.round(a / 90) * 90;
      a = ((a + 540) % 360) - 180;
      st.update((doc) => { findLayer(doc, d.id).rot = +a.toFixed(1); }, { history: false });
      return;
    }
    if (d.kind === 'scale') {
      // work in the layer's local frame
      const s0 = d.start;
      const c = this.fromLocal(s0.piece, s0.x, s0.y);
      const P = this.toLayout(sx, sy);
      const ra = ((s0.rot || 0) * Math.PI) / 180;
      const dx = P.x - c.x, dy = P.y - c.y;
      const lx = dx * Math.cos(ra) + dy * Math.sin(ra), ly = -dx * Math.sin(ra) + dy * Math.cos(ra);
      const h = d.handle;
      const sxn = h.includes('e') ? 1 : h.includes('w') ? -1 : 0;
      const syn = h.includes('s') ? 1 : h.includes('n') ? -1 : 0;
      // the opposite edge stays put
      const ax = (-sxn * s0.w) / 2, ay = (-syn * s0.h) / 2;
      let w = sxn ? Math.max(2, sxn * (lx - ax)) : s0.w;
      let hh = syn ? Math.max(2, syn * (ly - ay)) : s0.h;
      const lockAspect = (sxn && syn) ? !e.shiftKey && s0.type !== 'shape' || (s0.type === 'shape' && e.shiftKey) : false;
      if (lockAspect) {
        const k = Math.max(w / s0.w, hh / s0.h);
        w = s0.w * k; hh = s0.h * k;
      }
      if (e.altKey) {
        // scale from centre
        w = sxn ? Math.max(2, Math.abs(lx) * 2) : s0.w;
        hh = syn ? Math.max(2, Math.abs(ly) * 2) : s0.h;
        if (lockAspect) { const k = Math.max(w / s0.w, hh / s0.h); w = s0.w * k; hh = s0.h * k; }
        st.update((doc) => { const t = findLayer(doc, d.id); t.w = +w.toFixed(2); t.h = +hh.toFixed(2); if (t.type === 'text') t.fontSize = +(s0.fontSize * (hh / s0.h)).toFixed(2); }, { history: false });
        return;
      }
      // new centre: anchor + half size along the dragged axes (local), back to piece space
      const ncx = ax + (sxn * w) / 2, ncy = ay + (syn * hh) / 2;
      const ox = ncx * Math.cos(ra) - ncy * Math.sin(ra), oy = ncx * Math.sin(ra) + ncy * Math.cos(ra);
      const cl = this.toLocal(s0.piece, c.x + ox, c.y + oy);
      st.update((doc) => {
        const t = findLayer(doc, d.id);
        t.w = +w.toFixed(2); t.h = +hh.toFixed(2); t.x = +cl.x.toFixed(2); t.y = +cl.y.toFixed(2);
        if (t.type === 'text' && s0.fontSize) t.fontSize = +(s0.fontSize * (hh / s0.h)).toFixed(2);
      }, { history: false });
    }
  }

  onPointerUp(e) {
    const d = this.drag;
    this.drag = null;
    this.guides = [];
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    this.canvas.style.cursor = '';
    if (d && d.kind === 'move' && !d.moved) {
      // a click without movement shouldn't leave an empty undo step
      const st = this.state;
      useStore.setState({ past: st.past.slice(0, -1) });
    }
    this.request();
  }

  cursorFor(h) {
    return { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' }[h] || 'default';
  }

  // --- drawing --------------------------------------------------------------------------
  draw() {
    const ctx = this.ctx;
    const g = this.garment;
    const C = this.colors;
    const st = this.state;
    const unit = st.ui.unit;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.canvas;
    ctx.fillRect(0, 0, this.w, this.h);
    if (!g) return;
    if (this.needsFit) this.fit();
    const z = this.zoom;
    const inside = st.ui.side === 'inside';
    const atlas = inside ? this.engine.inside : this.engine.outside;

    // dotted grid every 5 cm
    const step = 50 * z;
    if (step > 14) {
      ctx.fillStyle = C.line;
      const x0 = ((this.panX % step) + step) % step, y0 = ((this.panY % step) + step) % step;
      for (let x = x0; x < this.w; x += step) for (let y = y0; y < this.h; y += step) ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
    }

    const L = g.layout;
    const s = atlas.scale;
    // pieces: atlas pixels clipped to the outline
    for (const p of g.pieces) {
      const o = L.pos[p.id];
      ctx.save();
      ctx.translate(this.panX + o.x * z, this.panY + o.y * z);
      ctx.scale(z, z);
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 3;
      ctx.beginPath();
      p.outline.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.fillStyle = st.doc.fabric.color;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.save();
      ctx.clip();
      if (inside) ctx.scale(-1, 1);
      // atlas region of this piece (the inside atlas is already mirrored per piece)
      const b = p.bounds;
      const pad = 2;
      ctx.drawImage(atlas.canvas, (o.x + b.minX - pad) * s, (o.y + b.minY - pad) * s, (b.w + pad * 2) * s, (b.h + pad * 2) * s, b.minX - pad, b.minY - pad, b.w + pad * 2, b.h + pad * 2);
      ctx.restore();
      // outline
      ctx.lineWidth = 1.2 / z;
      ctx.strokeStyle = C.pieceLine;
      ctx.stroke();
      // fold / centre line + grain arrow
      if (p.fold) {
        ctx.setLineDash([6 / z, 5 / z]);
        ctx.strokeStyle = 'rgba(128,128,128,0.55)';
        ctx.beginPath();
        ctx.moveTo(0, b.minY + 8);
        ctx.lineTo(0, b.maxY - 8);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      this.pieceLabel(p.name, `${fmt(b.w, unit)} × ${fmt(b.h, unit)}`, this.panX + (o.x + (b.minX + b.maxX) / 2) * z, this.panY + (o.y + b.maxY) * z + 16);
    }
    for (const t of g.trims) {
      const o = L.pos[t.id];
      ctx.save();
      ctx.translate(this.panX + o.x * z, this.panY + o.y * z);
      ctx.scale(z, z);
      ctx.beginPath();
      ctx.rect(0, 0, t.w, t.h);
      ctx.save();
      ctx.clip();
      ctx.drawImage(atlas.canvas, o.x * s, o.y * s, t.w * s, t.h * s, 0, 0, t.w, t.h);
      // rib texture hint
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1;
      for (let x = 2; x < t.w; x += 4) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, t.h); ctx.stroke(); }
      ctx.restore();
      ctx.lineWidth = 1.2 / z;
      ctx.strokeStyle = C.pieceLine;
      ctx.stroke();
      ctx.restore();
      this.pieceLabel(t.name, `${fmt(t.w, unit)} × ${fmt(t.h, unit)}`, this.panX + (o.x + t.w / 2) * z, this.panY + (o.y + t.h) * z + 16);
    }

    // hover + selection
    const ls = this.layers();
    if (this.hover && this.hover !== st.ui.selection) {
      const l = ls.find((x) => x.id === this.hover);
      if (l && this.hasPiece(l.piece)) this.strokeQuad(this.layerQuad(l).pts, C.select, 1, [4, 3]);
    }
    const sel = this.selected();
    if (sel && sel.piece) this.drawSelection(sel, unit);

    // snapping guides
    for (const gd of this.guides) {
      const o = L.pos[gd.pid];
      ctx.save();
      ctx.strokeStyle = C.accent;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (gd.kind === 'v') {
        const x = this.panX + (o.x + gd.x) * z;
        ctx.moveTo(x, this.panY + o.y * z + 0);
        ctx.lineTo(x, this.panY + (o.y + 900) * z);
      } else {
        const y = this.panY + (o.y + gd.y) * z;
        ctx.moveTo(this.panX + (o.x - 300) * z, y);
        ctx.lineTo(this.panX + (o.x + 300) * z, y);
      }
      ctx.stroke();
      ctx.restore();
      this.tag(gd.label, gd.kind === 'v' ? this.panX + (o.x + gd.x) * z + 6 : this.panX + (o.x + 300) * z - 4, gd.kind === 'v' ? this.panY + (o.y + 40) * z : this.panY + (o.y + gd.y) * z - 12, C.accent, gd.kind === 'v' ? 'left' : 'right');
    }

    this.drawRulers(unit);
  }

  pieceLabel(name, dims, x, y) {
    const ctx = this.ctx;
    const C = this.colors;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '600 12px Inter Variable, Inter, system-ui, sans-serif';
    ctx.fillStyle = C.text;
    ctx.fillText(name, x, y);
    ctx.font = '400 11px Inter Variable, Inter, system-ui, sans-serif';
    ctx.fillStyle = C.text3;
    ctx.fillText(dims, x, y + 14);
    ctx.restore();
  }

  strokeQuad(pts, color, width = 1, dash = []) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  drawSelection(l, unit) {
    const ctx = this.ctx;
    const C = this.colors;
    const q = this.layerQuad(l);
    this.strokeQuad(q.pts, C.select, 1.5);
    if (!l.locked) {
      const r = this.rotHandle(q);
      ctx.save();
      ctx.strokeStyle = C.select;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(r.mx, r.my);
      ctx.lineTo(r.x, r.y);
      ctx.stroke();
      ctx.fillStyle = C.surface;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const hs = [...q.pts];
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) hs.push({ x: (q.pts[a].x + q.pts[b].x) / 2, y: (q.pts[a].y + q.pts[b].y) / 2, mid: true });
      for (const p of hs) {
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = C.select;
        ctx.lineWidth = 1.5;
        const sz = p.mid ? 6 : 8;
        ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
        ctx.strokeRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
      ctx.restore();
    }
    // live measurements
    const bottom = q.pts.reduce((m, p) => (p.y > m.y ? p : m), q.pts[0]);
    const right = q.pts.reduce((m, p) => (p.x > m.x ? p : m), q.pts[0]);
    this.tag(`${fmt(l.w, unit)} × ${fmt(l.h, unit)}`, q.cx, bottom.y + 18, C.select, 'center');
    if (l.rot) this.tag(`${l.rot.toFixed(0)}°`, right.x + 10, q.cy, C.select, 'left');
    // distance from collar on body panels
    if ((l.piece === 'front' || l.piece === 'back') && !this.drag) {
      const g = this.garment;
      const p = g.pieces.find((x) => x.id === l.piece);
      const neckY = p.edges[0].pts.reduce((m, pt) => Math.max(m, pt.y), 0);
      const topY = l.y - l.h / 2;
      if (topY > neckY) {
        const o = g.layout.pos[l.piece];
        const z = this.zoom;
        const x = this.panX + (o.x + l.x) * z;
        ctx.save();
        ctx.strokeStyle = C.text3;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, this.panY + (o.y + neckY) * z);
        ctx.lineTo(x, this.panY + (o.y + topY) * z);
        ctx.stroke();
        ctx.restore();
        this.tag(`${fmt(topY - neckY, unit)} below collar`, x + 8, this.panY + (o.y + (neckY + topY) / 2) * z, C.text3, 'left', true);
      }
    }
  }

  tag(text, x, y, color, align = 'center', subtle = false) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = '600 11px Inter Variable, Inter, system-ui, sans-serif';
    const w = ctx.measureText(text).width + 12;
    const h = 19;
    let x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    ctx.fillStyle = subtle ? this.colors.surface : color;
    ctx.globalAlpha = subtle ? 0.92 : 1;
    ctx.beginPath();
    ctx.roundRect(x0, y - h / 2, w, h, 5);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = subtle ? color : '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x0 + 6, y + 0.5);
    ctx.restore();
  }

  drawRulers(unit) {
    const ctx = this.ctx;
    const C = this.colors;
    const z = this.zoom;
    const u = UNITS[unit] || UNITS.cm;
    ctx.save();
    ctx.fillStyle = C.ruler;
    ctx.fillRect(0, 0, this.w, RULER);
    ctx.fillRect(0, 0, RULER, this.h);
    ctx.strokeStyle = C.line;
    ctx.beginPath();
    ctx.moveTo(0, RULER + 0.5); ctx.lineTo(this.w, RULER + 0.5);
    ctx.moveTo(RULER + 0.5, 0); ctx.lineTo(RULER + 0.5, this.h);
    ctx.stroke();
    // choose a tick spacing (in mm) that's at least ~7px apart
    const steps = unit === 'in' ? [25.4 / 8, 25.4 / 4, 25.4 / 2, 25.4, 25.4 * 2, 25.4 * 6, 25.4 * 12] : [1, 2, 5, 10, 20, 50, 100, 200, 500];
    let minor = steps.find((sv) => sv * z >= 7) || steps[steps.length - 1];
    const major = unit === 'in' ? (minor < 25.4 ? 25.4 : minor * 4) : minor * (String(minor).startsWith('2') ? 5 : 10) / (minor === 5 ? 1 : 1);
    const labelEvery = Math.max(major, steps.find((sv) => sv * z >= 60) || major);
    ctx.fillStyle = C.text3;
    ctx.strokeStyle = C.text3;
    ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
    ctx.lineWidth = 1;
    const X0 = Math.floor((RULER - this.panX) / z / minor) * minor, X1 = (this.w - this.panX) / z;
    ctx.beginPath();
    for (let X = X0; X <= X1; X += minor) {
      const x = Math.round(this.panX + X * z) + 0.5;
      if (x < RULER) continue;
      const isMajor = Math.abs(X / major - Math.round(X / major)) < 1e-6;
      ctx.moveTo(x, RULER);
      ctx.lineTo(x, RULER - (isMajor ? 9 : 4));
      if (Math.abs(X / labelEvery - Math.round(X / labelEvery)) < 1e-6) ctx.fillText((X / u.k).toFixed(unit === 'in' ? 0 : 0), x + 3, 10);
    }
    const Y0 = Math.floor((RULER - this.panY) / z / minor) * minor, Y1 = (this.h - this.panY) / z;
    for (let Y = Y0; Y <= Y1; Y += minor) {
      const y = Math.round(this.panY + Y * z) + 0.5;
      if (y < RULER) continue;
      const isMajor = Math.abs(Y / major - Math.round(Y / major)) < 1e-6;
      ctx.moveTo(RULER, y);
      ctx.lineTo(RULER - (isMajor ? 9 : 4), y);
      if (Math.abs(Y / labelEvery - Math.round(Y / labelEvery)) < 1e-6) {
        ctx.save();
        ctx.translate(10, y + 3);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText((Y / u.k).toFixed(0), 0, 0);
        ctx.restore();
      }
    }
    ctx.stroke();
    // cursor marker
    if (this.cursor) {
      ctx.fillStyle = C.accent;
      ctx.fillRect(this.panX + this.cursor.x * z - 0.5, 0, 1, RULER);
      ctx.fillRect(0, this.panY + this.cursor.y * z - 0.5, RULER, 1);
    }
    ctx.fillStyle = C.ruler;
    ctx.fillRect(0, 0, RULER, RULER);
    ctx.fillStyle = C.text3;
    ctx.font = '600 9px Inter Variable, Inter, sans-serif';
    ctx.fillText(u.label, 4, 14);
    ctx.restore();
  }
}
