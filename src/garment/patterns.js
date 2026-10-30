// Parametric sewing patterns, graded by size. Everything is in millimetres; each piece is
// drawn as seen from the OUTSIDE (face side) with its own origin, x → right, y → down.
//
// A garment = { pieces, seams, trims, rig } where
//   pieces[i].edges is an ordered closed loop of named polylines,
//   seams pair two edges that get sewn together,
//   trims are parts generated after draping (neck rib, binding),
//   rig tells the drape solver how to place each piece around the body.

import { cubic, line, chain, mirrorX, polylineLength, bounds } from './geom2d.js';

export const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];

// Men's regular-fit tee grading (finished garment measurements, mm).
const TEE_GRADE = {
  //          XS    S     M     L     XL   2XL   3XL
  halfChest: [470, 500, 530, 560, 590, 620, 650], // pit to pit, flat
  length: [680, 705, 730, 750, 770, 790, 810], // HPS → hem
  shoulder: [420, 440, 460, 480, 500, 520, 540], // across shoulders
  neck: [168, 174, 180, 186, 192, 198, 204], // HPS → HPS
  frontDrop: [84, 87, 90, 92, 94, 96, 98],
  armDepth: [205, 215, 225, 235, 245, 255, 265], // HPS → underarm (vertical)
  sleeve: [190, 200, 210, 220, 228, 236, 244], // cap top → hem
  sleeveOpen: [150, 158, 166, 174, 182, 190, 198], // half opening
  longSleeve: [600, 615, 630, 645, 655, 665, 675],
};

const gradeOf = (table, size) => {
  const i = Math.max(0, SIZES.indexOf(size));
  const out = {};
  for (const k in table) out[k] = table[k][i];
  return out;
};

const K = 0.5523; // quarter-ellipse bezier constant

/** Front/back neck curve for the RIGHT half, from centre (0, drop) to HPS (nh, 0). */
function neckHalf(nh, drop, scoop = 1) {
  return cubic({ x: 0, y: drop }, { x: K * nh * scoop, y: drop }, { x: nh, y: K * drop }, { x: nh, y: 0 }, 24);
}

/** Armhole for the RIGHT half, shoulder point → underarm. `scoop` > 0 bows it inward. */
function armholeHalf(sp, ua, scoop) {
  const h = ua.y - sp.y;
  return cubic(
    sp,
    { x: sp.x - scoop, y: sp.y + h * 0.42 },
    { x: sp.x - scoop * 0.55 + (ua.x - sp.x) * 0.08, y: ua.y },
    ua,
    28,
  );
}

/** Build a symmetric body panel (front or back) from its RIGHT-half description. */
function bodyPanel({ nh, drop, sp, ua, hem, scoop, hemCurve = 0, splitNeck = false }) {
  const neckR = neckHalf(nh, drop);
  const neckL = mirrorX(neckR);
  const neck = chain(neckL, neckR); // left HPS → centre → right HPS
  // a hood attaches to each half of the neckline separately
  const neckEdges = splitNeck
    ? [{ id: 'neckL', pts: neckL }, { id: 'neckR', pts: neckR.map((q) => ({ ...q })) }]
    : [{ id: 'neck', pts: neck }];
  const shoulderR = line({ x: nh, y: 0 }, sp);
  const armR = armholeHalf(sp, ua, scoop);
  const sideR = line(ua, hem);
  const hemPts = hemCurve
    ? cubic(hem, { x: hem.x * 0.5, y: hem.y + hemCurve }, { x: -hem.x * 0.5, y: hem.y + hemCurve }, { x: -hem.x, y: hem.y }, 24)
    : line(hem, { x: -hem.x, y: hem.y });
  const sideL = mirrorX(sideR);
  const armL = mirrorX(armR);
  const shoulderL = mirrorX(shoulderR);
  return [
    ...neckEdges,
    { id: 'shoulderR', pts: shoulderR },
    { id: 'armholeR', pts: armR },
    { id: 'sideR', pts: sideR },
    { id: 'hem', pts: hemPts },
    { id: 'sideL', pts: sideL },
    { id: 'armholeL', pts: armL },
    { id: 'shoulderL', pts: shoulderL },
  ];
}

/** Half sleeve cap (left half, underarm → top) for half-bicep `wb` and cap height `hc`. */
function capHalfLeft(wb, hc) {
  const mid = { x: -wb * 0.5, y: hc * 0.45 };
  return chain(
    cubic({ x: -wb, y: hc }, { x: -wb * 0.8, y: hc }, { x: -wb * 0.62, y: hc * 0.62 }, mid, 16),
    cubic(mid, { x: -wb * 0.36, y: hc * 0.24 }, { x: -wb * 0.2, y: 0 }, { x: 0, y: 0 }, 16),
  );
}

/** Solve the half-bicep so the sleeve cap length matches the armhole (plus ease). */
function solveBicep(halfCapLen, hc) {
  let lo = 40, hi = 600;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (polylineLength(capHalfLeft(mid, hc)) < halfCapLen) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

function sleevePiece({ wb, hc, length, hw }) {
  const capA = capHalfLeft(wb, hc); // underarm (left) → top
  const capB = mirrorX(capA); // top → underarm (right)
  return [
    { id: 'capA', pts: capA },
    { id: 'capB', pts: capB },
    { id: 'underB', pts: line({ x: wb, y: hc }, { x: hw, y: length }) },
    { id: 'hem', pts: line({ x: hw, y: length }, { x: -hw, y: length }) },
    { id: 'underA', pts: line({ x: -hw, y: length }, { x: -wb, y: hc }) },
  ];
}

const edgeLen = (edges, id) => polylineLength(edges.find((e) => e.id === id).pts);

/** Depth of a piece's neckline (centre neck point), whatever its neck edges are called. */
export function neckDepth(piece) {
  let d = -Infinity;
  for (const e of piece.edges) if (e.id.startsWith('neck')) for (const q of e.pts) d = Math.max(d, q.y);
  return d === -Infinity ? (piece.bounds ? piece.bounds.minY : 0) : d;
}

/** Split a polyline at an arc length. */
function splitAt(pts, len) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (acc + l >= len) {
      const t = (len - acc) / l;
      const m = { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
      return [[...pts.slice(0, i), m], [m, ...pts.slice(i)]];
    }
    acc += l;
  }
  return [pts, [pts[pts.length - 1], pts[pts.length - 1]]];
}

/**
 * Hood side panel for the wearer's LEFT side, seen from outside (x → back of the head).
 * Its neck edge is split where it meets the shoulder seam so it sews 1:1 onto the front and
 * back halves of the neckline.
 */
function hoodPanel(frontHalf, backHalf, height = 365) {
  const total = frontHalf + backHalf;
  const A = { x: 0, y: height }; // centre-front neck point
  const curve = (nb) => cubic(A, { x: nb * 0.35, y: height + 6 }, { x: nb * 0.7, y: height - 4 }, { x: nb, y: height - 24 }, 40);
  let nb = total * 0.97;
  let neck = curve(nb);
  for (let k = 0; k < 6; k++) { nb *= total / polylineLength(neck); neck = curve(nb); }
  const [toH, toB] = splitAt(neck, frontHalf); // A → H → B
  const B = neck[neck.length - 1];
  const T = { x: 10, y: 22 };
  return [
    { id: 'face', pts: line(A, T) },
    { id: 'crown', pts: cubic(T, { x: 130, y: -28 }, { x: nb + 85, y: height * 0.32 }, B, 40) },
    { id: 'neckBack', pts: toB.slice().reverse() },
    { id: 'neckFront', pts: toH.slice().reverse() },
  ];
}

/** Mirror a whole edge loop (left ↔ right piece), keeping a consistent loop direction. */
const mirrorLoop = (edges) => edges.slice().reverse().map((e) => ({ id: e.id, pts: mirrorX(e.pts) }));

// ---------------------------------------------------------------------------------------
// Garment catalogue
// ---------------------------------------------------------------------------------------

/** Shirt family: classic, oversized, crop, long sleeve. */
function draftTee(size, variant) {
  const g = gradeOf(TEE_GRADE, size);
  const v = {
    classic: { widen: 0, drop: 0, len: 0, sleeve: g.sleeve, open: g.sleeveOpen, depth: 0, cap: 0.42, hemCurve: 0 },
    oversized: { widen: 55, drop: 95, len: -15, sleeve: g.sleeve + 25, open: g.sleeveOpen + 28, depth: 45, cap: 0.24, hemCurve: 0 },
    crop: { widen: 20, drop: 30, len: -250, sleeve: g.sleeve - 10, open: g.sleeveOpen + 10, depth: 10, cap: 0.36, hemCurve: 0 },
    long: { widen: 0, drop: 0, len: 10, sleeve: g.longSleeve, open: g.sleeveOpen * 0.62, depth: 0, cap: 0.42, hemCurve: 0 },
  }[variant];

  const W = g.halfChest / 2 + v.widen / 2; // half of the front panel width
  const nh = g.neck / 2;
  const sd = 42 - v.drop * 0.18; // shoulder drop (a dropped shoulder is flatter)
  const sx = g.shoulder / 2 + v.drop; // shoulder point x
  const armDepth = g.armDepth + v.depth;
  const L = g.length + v.len;
  const sp = { x: sx, y: sd };
  const ua = { x: Math.max(W, sx + 18), y: armDepth };

  const front = bodyPanel({ nh, drop: g.frontDrop, sp, ua, hem: { x: ua.x, y: L }, scoop: 14 - v.drop * 0.08, hemCurve: v.hemCurve });
  const back = bodyPanel({ nh, drop: 22, sp, ua, hem: { x: ua.x, y: L + 10 }, scoop: 7 - v.drop * 0.05, hemCurve: v.hemCurve });

  const halfCap = (edgeLen(front, 'armholeR') + edgeLen(back, 'armholeL')) / 2 + 3;
  const hc = Math.max(40, (armDepth - sd) * v.cap);
  const wb = solveBicep(halfCap, hc);
  const sleeve = sleevePiece({ wb, hc, length: v.sleeve, hw: Math.min(wb - 8, v.open) });

  const neckLen = edgeLen(front, 'neck') + edgeLen(back, 'neck');
  const ribH = variant === 'oversized' ? 24 : 19;

  const names = { classic: 'Classic Tee', oversized: 'Oversized Tee', crop: 'Crop Tee', long: 'Long Sleeve Tee' };
  return {
    id: variant === 'classic' ? 'tee' : `tee-${variant}`,
    name: names[variant],
    size,
    pieces: [
      { id: 'front', name: 'Front', edges: front, cut: 1, fold: true },
      { id: 'back', name: 'Back', edges: back, cut: 1, fold: true },
      { id: 'sleeveR', name: 'Right sleeve', edges: sleeve, cut: 1 },
      { id: 'sleeveL', name: 'Left sleeve', edges: sleeve.map((e) => ({ id: e.id, pts: e.pts.map((p) => ({ ...p })) })), cut: 1 },
    ],
    trims: [{ id: 'neckRib', name: 'Neck rib', kind: 'rib', w: Math.round(neckLen * 0.86), h: ribH, along: [['front', 'neck'], ['back', 'neck']] }],
    // Pattern x>0 on the FRONT is the wearer's left (+X). Seen from outside, the BACK is mirrored.
    seams: [
      ['front', 'shoulderR', 'back', 'shoulderL'],
      ['front', 'shoulderL', 'back', 'shoulderR'],
      ['front', 'sideR', 'back', 'sideL'],
      ['front', 'sideL', 'back', 'sideR'],
      ['front', 'armholeR', 'sleeveL', 'capA'],
      ['back', 'armholeL', 'sleeveL', 'capB'],
      ['front', 'armholeL', 'sleeveR', 'capB'],
      ['back', 'armholeR', 'sleeveR', 'capA'],
      ['sleeveL', 'underA', 'sleeveL', 'underB'],
      ['sleeveR', 'underA', 'sleeveR', 'underB'],
    ],
    rig: {
      front: { wrap: 'front' },
      back: { wrap: 'back' },
      sleeveL: { wrap: 'sleeve', side: 1 },
      sleeveR: { wrap: 'sleeve', side: -1 },
    },
    stitch: [
      // topstitch lines drawn on the face (piece, edge, offset mm)
      ['front', 'hem', 20], ['back', 'hem', 20], ['sleeveL', 'hem', 18], ['sleeveR', 'hem', 18],
    ],
    measures: { halfChest: Math.round(ua.x * 2), length: Math.round(L), sleeve: Math.round(v.sleeve), shoulder: Math.round(sx * 2) },
    dims: { sx, sd, armDepth, W: ua.x, L, nh, wb, hc },
  };
}

function draftHoodie(size) {
  const g = gradeOf(TEE_GRADE, size);
  const W = g.halfChest / 2 + 22;
  const nh = g.neck / 2 + 10;
  const sx = g.shoulder / 2 + 18;
  const sd = 40;
  const armDepth = g.armDepth + 25;
  const L = g.length - 40; // body above the waistband rib
  const sp = { x: sx, y: sd };
  const ua = { x: Math.max(W, sx + 18), y: armDepth };
  const front = bodyPanel({ nh, drop: g.frontDrop + 8, sp, ua, hem: { x: ua.x, y: L }, scoop: 14, splitNeck: true });
  const back = bodyPanel({ nh, drop: 26, sp, ua, hem: { x: ua.x, y: L + 8 }, scoop: 7, splitNeck: true });
  const halfCap = (edgeLen(front, 'armholeR') + edgeLen(back, 'armholeL')) / 2 + 3;
  const hc = Math.max(40, (armDepth - sd) * 0.36);
  const wb = solveBicep(halfCap, hc);
  const sleeveLen = g.longSleeve - 70; // the rib cuff adds the rest
  const sleeve = sleevePiece({ wb, hc, length: sleeveLen, hw: Math.min(wb - 8, g.sleeveOpen * 0.68) });
  const hoodL = hoodPanel(edgeLen(front, 'neckR'), edgeLen(back, 'neckL'));
  const hoodR = mirrorLoop(hoodL);
  // kangaroo pocket: a patch on the front panel, in front-panel coordinates
  const pb = L - 22, pt = L - 255, wBot = 165, wTop = 118;
  const open = cubic({ x: wTop, y: pt }, { x: wTop + 8, y: pt + 70 }, { x: wBot - 28, y: pb - 95 }, { x: wBot, y: pb - 40 }, 20);
  const pocket = [
    { id: 'top', pts: line({ x: -wTop, y: pt }, { x: wTop, y: pt }) },
    { id: 'openR', pts: open },
    { id: 'sideR', pts: line({ x: wBot, y: pb - 40 }, { x: wBot, y: pb }) },
    { id: 'bottom', pts: line({ x: wBot, y: pb }, { x: -wBot, y: pb }) },
    { id: 'sideL', pts: line({ x: -wBot, y: pb }, { x: -wBot, y: pb - 40 }) },
    { id: 'openL', pts: mirrorX(open) },
  ];
  const hemLen = edgeLen(front, 'hem') + edgeLen(back, 'hem');
  const cuffLen = edgeLen(sleeve, 'hem');
  const faceLen = edgeLen(hoodL, 'face') * 2;
  return {
    id: 'hoodie',
    name: 'Hoodie',
    size,
    pieces: [
      { id: 'front', name: 'Front', edges: front, cut: 1, fold: true },
      { id: 'back', name: 'Back', edges: back, cut: 1, fold: true },
      { id: 'sleeveR', name: 'Right sleeve', edges: sleeve, cut: 1 },
      { id: 'sleeveL', name: 'Left sleeve', edges: sleeve.map((e) => ({ id: e.id, pts: e.pts.map((q) => ({ ...q })) })), cut: 1 },
      { id: 'hoodL', name: 'Hood left', edges: hoodL, cut: 1 },
      { id: 'hoodR', name: 'Hood right', edges: hoodR, cut: 1 },
      { id: 'pocket', name: 'Kangaroo pocket', edges: pocket, cut: 1, patch: { on: 'front', lift: 2.6 } },
    ],
    trims: [
      { id: 'waistband', name: 'Waistband rib', kind: 'rib', w: Math.round(hemLen * 0.86), h: 68, along: [['front', 'hem'], ['back', 'hem']] },
      { id: 'cuffL', name: 'Cuff L', kind: 'rib', w: Math.round(cuffLen * 0.8), h: 68, along: [['sleeveL', 'hem']] },
      { id: 'cuffR', name: 'Cuff R', kind: 'rib', w: Math.round(cuffLen * 0.8), h: 68, along: [['sleeveR', 'hem']] },
      { id: 'hoodFacing', name: 'Hood facing', kind: 'rib', w: Math.round(faceLen), h: 22, along: [['hoodL', 'face'], ['hoodR', 'face']] },
    ],
    seams: [
      ['front', 'shoulderR', 'back', 'shoulderL'],
      ['front', 'shoulderL', 'back', 'shoulderR'],
      ['front', 'sideR', 'back', 'sideL'],
      ['front', 'sideL', 'back', 'sideR'],
      ['front', 'armholeR', 'sleeveL', 'capA'],
      ['back', 'armholeL', 'sleeveL', 'capB'],
      ['front', 'armholeL', 'sleeveR', 'capB'],
      ['back', 'armholeR', 'sleeveR', 'capA'],
      ['sleeveL', 'underA', 'sleeveL', 'underB'],
      ['sleeveR', 'underA', 'sleeveR', 'underB'],
      ['hoodL', 'crown', 'hoodR', 'crown'],
      ['hoodL', 'neckFront', 'front', 'neckR'],
      ['hoodL', 'neckBack', 'back', 'neckL'],
      ['hoodR', 'neckFront', 'front', 'neckL'],
      ['hoodR', 'neckBack', 'back', 'neckR'],
    ],
    rig: {
      front: { wrap: 'front' },
      back: { wrap: 'back' },
      sleeveL: { wrap: 'sleeve', side: 1 },
      sleeveR: { wrap: 'sleeve', side: -1 },
      hoodL: { wrap: 'hood', side: 1 },
      hoodR: { wrap: 'hood', side: -1 },
    },
    head: true, // a temporary head holds the hood up while it is sewn
    stitch: [['pocket', 'top', 8]],
    measures: { halfChest: Math.round(ua.x * 2), length: Math.round(L + 68), sleeve: Math.round(sleeveLen + 68), shoulder: Math.round(sx * 2) },
    dims: { sx, sd, armDepth, W: ua.x, L, nh, wb, hc },
  };
}

/** Crewneck sweatshirt: fleece body, long sleeves, rib neck, cuffs and waistband. */
function draftSweatshirt(size) {
  const g = gradeOf(TEE_GRADE, size);
  const W = g.halfChest / 2 + 22;
  const nh = g.neck / 2 + 4;
  const sx = g.shoulder / 2 + 18;
  const sd = 40;
  const armDepth = g.armDepth + 25;
  const L = g.length - 45; // body above the waistband rib
  const sp = { x: sx, y: sd };
  const ua = { x: Math.max(W, sx + 18), y: armDepth };
  const front = bodyPanel({ nh, drop: g.frontDrop, sp, ua, hem: { x: ua.x, y: L }, scoop: 14 });
  const back = bodyPanel({ nh, drop: 24, sp, ua, hem: { x: ua.x, y: L + 8 }, scoop: 7 });
  const halfCap = (edgeLen(front, 'armholeR') + edgeLen(back, 'armholeL')) / 2 + 3;
  const hc = Math.max(40, (armDepth - sd) * 0.36);
  const wb = solveBicep(halfCap, hc);
  const sleeveLen = g.longSleeve - 65; // the rib cuff adds the rest
  const sleeve = sleevePiece({ wb, hc, length: sleeveLen, hw: Math.min(wb - 8, g.sleeveOpen * 0.7) });
  const neckLen = edgeLen(front, 'neck') + edgeLen(back, 'neck');
  const hemLen = edgeLen(front, 'hem') + edgeLen(back, 'hem');
  const cuffLen = edgeLen(sleeve, 'hem');
  return {
    id: 'sweatshirt',
    name: 'Crewneck Sweatshirt',
    size,
    pieces: [
      { id: 'front', name: 'Front', edges: front, cut: 1, fold: true },
      { id: 'back', name: 'Back', edges: back, cut: 1, fold: true },
      { id: 'sleeveR', name: 'Right sleeve', edges: sleeve, cut: 1 },
      { id: 'sleeveL', name: 'Left sleeve', edges: sleeve.map((e) => ({ id: e.id, pts: e.pts.map((q) => ({ ...q })) })), cut: 1 },
    ],
    trims: [
      { id: 'neckRib', name: 'Neck rib', kind: 'rib', w: Math.round(neckLen * 0.86), h: 24, along: [['front', 'neck'], ['back', 'neck']] },
      { id: 'waistband', name: 'Waistband rib', kind: 'rib', w: Math.round(hemLen * 0.86), h: 62, along: [['front', 'hem'], ['back', 'hem']] },
      { id: 'cuffL', name: 'Cuff L', kind: 'rib', w: Math.round(cuffLen * 0.8), h: 62, along: [['sleeveL', 'hem']] },
      { id: 'cuffR', name: 'Cuff R', kind: 'rib', w: Math.round(cuffLen * 0.8), h: 62, along: [['sleeveR', 'hem']] },
    ],
    seams: [
      ['front', 'shoulderR', 'back', 'shoulderL'],
      ['front', 'shoulderL', 'back', 'shoulderR'],
      ['front', 'sideR', 'back', 'sideL'],
      ['front', 'sideL', 'back', 'sideR'],
      ['front', 'armholeR', 'sleeveL', 'capA'],
      ['back', 'armholeL', 'sleeveL', 'capB'],
      ['front', 'armholeL', 'sleeveR', 'capB'],
      ['back', 'armholeR', 'sleeveR', 'capA'],
      ['sleeveL', 'underA', 'sleeveL', 'underB'],
      ['sleeveR', 'underA', 'sleeveR', 'underB'],
    ],
    rig: {
      front: { wrap: 'front' },
      back: { wrap: 'back' },
      sleeveL: { wrap: 'sleeve', side: 1 },
      sleeveR: { wrap: 'sleeve', side: -1 },
    },
    stitch: [],
    defaultMaterial: 'fleece',
    drape: { bend: 0.2 }, // fleece: stiffer than jersey, folds in bigger, softer rolls
    measures: { halfChest: Math.round(ua.x * 2), length: Math.round(L + 62), sleeve: Math.round(sleeveLen + 62), shoulder: Math.round(sx * 2) },
    dims: { sx, sd, armDepth, W: ua.x, L, nh, wb, hc },
  };
}

function draftTank(size) {
  const g = gradeOf(TEE_GRADE, size);
  const W = g.halfChest / 2 - 5;
  const nh = g.neck / 2 + 28;
  const sp = { x: nh + 42, y: 18 };
  const ua = { x: W, y: g.armDepth + 55 };
  const L = g.length + 5;
  const mk = (drop, scoop) => bodyPanel({ nh, drop, sp, ua, hem: { x: W, y: L }, scoop });
  const front = mk(g.frontDrop + 70, 46);
  const back = mk(60, 40);
  const neckLen = edgeLen(front, 'neck') + edgeLen(back, 'neck');
  const armLen = edgeLen(front, 'armholeR') + edgeLen(back, 'armholeL');
  return {
    id: 'tank',
    name: 'Tank Top',
    size,
    pieces: [
      { id: 'front', name: 'Front', edges: front, cut: 1, fold: true },
      { id: 'back', name: 'Back', edges: back, cut: 1, fold: true },
    ],
    trims: [
      { id: 'neckRib', name: 'Neck binding', kind: 'rib', w: Math.round(neckLen * 0.9), h: 13, along: [['front', 'neck'], ['back', 'neck']] },
      { id: 'armRibL', name: 'Armhole binding L', kind: 'rib', w: Math.round(armLen * 0.92), h: 12, along: [['front', 'armholeR'], ['back', 'armholeL']] },
      { id: 'armRibR', name: 'Armhole binding R', kind: 'rib', w: Math.round(armLen * 0.92), h: 12, along: [['front', 'armholeL'], ['back', 'armholeR']] },
    ],
    seams: [
      ['front', 'shoulderR', 'back', 'shoulderL'],
      ['front', 'shoulderL', 'back', 'shoulderR'],
      ['front', 'sideR', 'back', 'sideL'],
      ['front', 'sideL', 'back', 'sideR'],
    ],
    rig: { front: { wrap: 'front' }, back: { wrap: 'back' } },
    stitch: [['front', 'hem', 20], ['back', 'hem', 20]],
    measures: { halfChest: Math.round(W * 2), length: Math.round(L), sleeve: 0, shoulder: Math.round(sp.x * 2) },
    dims: { sx: sp.x, sd: sp.y, armDepth: ua.y, W, L, nh, wb: 0, hc: 0 },
  };
}

export const GARMENTS = [
  { id: 'tee', name: 'Classic Tee', cut: 'Unisex · crew neck', draft: (s) => draftTee(s, 'classic') },
  { id: 'tee-oversized', name: 'Oversized Tee', cut: 'Boxy · dropped shoulder', draft: (s) => draftTee(s, 'oversized') },
  { id: 'tee-long', name: 'Long Sleeve Tee', cut: 'Unisex · crew neck', draft: (s) => draftTee(s, 'long') },
  { id: 'tee-crop', name: 'Crop Tee', cut: 'Cropped · relaxed', draft: (s) => draftTee(s, 'crop') },
  { id: 'tank', name: 'Tank Top', cut: 'Scoop neck · bound', draft: (s) => draftTank(s) },
  { id: 'sweatshirt', name: 'Sweatshirt', cut: 'Crewneck · rib trims', material: 'fleece', draft: (s) => draftSweatshirt(s) },
];

/** Experimental garments (not offered in the UI yet): the hood needs cloth-to-cloth collision
 *  to rest convincingly, which the solver doesn't do yet. */
export const EXPERIMENTAL = [
  { id: 'hoodie', name: 'Hoodie', cut: 'Pullover · kangaroo pocket', draft: (s) => draftHoodie(s) },
];

export function draftGarment(id, size = 'M') {
  const g = GARMENTS.find((x) => x.id === id) || EXPERIMENTAL.find((x) => x.id === id) || GARMENTS[0];
  const d = g.draft(size);
  d.id = g.id;
  d.cutLabel = g.cut;
  for (const p of d.pieces) {
    p.outline = chain(...p.edges.map((e) => e.pts));
    // drop the closing duplicate
    const a = p.outline[0], b = p.outline[p.outline.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) p.outline.pop();
    p.bounds = bounds(p.outline);
  }
  d.layout = layoutPieces(d);
  return d;
}

/**
 * Arrange pieces for the pattern editor and the texture atlas: body panels on top,
 * sleeves underneath, trims at the bottom. Returns per-piece offsets (piece → layout mm)
 * and the overall layout rectangle.
 */
export function layoutPieces(d, gap = 60, rowGap = 95) {
  const pos = {};
  const main = d.pieces.filter((p) => p.id === 'front' || p.id === 'back');
  const rows = [main];
  // other pieces wrap into rows no wider than the body row
  const maxRow = Math.max(900, main.reduce((s, p) => s + p.bounds.w, 0) + gap * (main.length - 1));
  let cur = [], curW = 0;
  for (const p of d.pieces.filter((q) => q.id !== 'front' && q.id !== 'back')) {
    if (cur.length && curW + gap + p.bounds.w > maxRow) { rows.push(cur); cur = []; curW = 0; }
    curW += (cur.length ? gap : 0) + p.bounds.w;
    cur.push(p);
  }
  if (cur.length) rows.push(cur);
  let y = 0, maxW = 0;
  for (const row of rows) {
    if (!row.length) continue;
    let x = 0, rowH = 0;
    for (const p of row) {
      pos[p.id] = { x: x - p.bounds.minX, y: y - p.bounds.minY };
      x += p.bounds.w + gap;
      rowH = Math.max(rowH, p.bounds.h);
    }
    maxW = Math.max(maxW, x - gap);
    y += rowH + rowGap;
  }
  // trims: laid out as rectangles (length × height) on the last rows
  let x = 0;
  for (const t of d.trims) {
    if (x + t.w > Math.max(maxW, 600) && x > 0) { x = 0; y += 75; }
    pos[t.id] = { x, y };
    x += t.w + gap;
  }
  y += Math.max(...d.trims.map((t) => t.h), 0);
  // centre rows horizontally
  const W = Math.max(maxW, x - gap);
  for (const row of rows) {
    if (!row.length) continue;
    const last = row[row.length - 1];
    const rowW = pos[last.id].x + last.bounds.maxX - (pos[row[0].id].x + row[0].bounds.minX);
    const shift = (W - rowW) / 2;
    for (const p of row) pos[p.id].x += shift;
  }
  return { pos, w: W, h: y };
}
