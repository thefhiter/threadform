// Studio props: cyclorama backdrop, flat-lay table and a clothes hanger.
import * as THREE from 'three';

/** Infinite-cove backdrop: floor sweeping up into a wall (one seamless surface). */
export function makeCyclorama(width = 9, depth = 5, height = 5, radius = 1.4) {
  const prof = [];
  // from front edge of the floor, back to the curve, up the wall
  prof.push([depth, 0]);
  const segs = 24;
  for (let i = 0; i <= segs; i++) {
    // concave cove: quarter circle centred at (z = 0, y = radius)
    const a = (i / segs) * (Math.PI / 2);
    prof.push([-radius * Math.sin(a), radius - radius * Math.cos(a)]);
  }
  prof.push([-radius, height]);
  // build a ribbon along X
  const cols = 2, rows = prof.length;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = (i / (cols - 1) - 0.5) * width;
      pos.push(x, prof[j][1], prof[j][0] - 0);
      uv.push(i / (cols - 1), j / (rows - 1));
    }
  }
  for (let j = 0; j < rows - 1; j++) {
    const a = j * cols, b = a + 1, c = a + cols, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Hanger: hook + neck stem + two arms that sit inside the shoulders.
 * shoulderHalf / dropMM describe the garment shoulder line (mm).
 */
export function makeHanger(style = 'wood', shoulderHalf = 200) {
  const g = new THREE.Group();
  g.name = 'hanger';
  const mats = {
    wood: new THREE.MeshPhysicalMaterial({ color: '#b07a4a', roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.35 }),
    black: new THREE.MeshPhysicalMaterial({ color: '#16171a', roughness: 0.4, clearcoat: 0.4 }),
    white: new THREE.MeshPhysicalMaterial({ color: '#f1f0ec', roughness: 0.35, clearcoat: 0.5 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#d9dde3', roughness: 0.18, metalness: 1 }),
  };
  const body = mats[style] || mats.wood;
  const metal = mats.chrome;
  const m = 0.001;
  // arms: a gentle curve following the shoulder slope, inside the garment
  const sh = shoulderHalf * 0.94;
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-sh * m, -58 * m, -6 * m),
    new THREE.Vector3(-sh * 0.55 * m, -34 * m, -8 * m),
    new THREE.Vector3(0, -16 * m, -10 * m),
    new THREE.Vector3(sh * 0.55 * m, -34 * m, -8 * m),
    new THREE.Vector3(sh * m, -58 * m, -6 * m),
  ]);
  const armGeo = new THREE.TubeGeometry(armCurve, 64, 9 * m, 14, false);
  const arms = new THREE.Mesh(armGeo, body);
  arms.castShadow = true;
  g.add(arms);
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(9 * m, 16, 12), body);
    cap.position.set(sx * sh * m, -58 * m, -6 * m);
    g.add(cap);
  }
  // hook: stem rising through the neck, then a curl
  const hookPts = [new THREE.Vector3(0, -16 * m, -10 * m), new THREE.Vector3(0, 40 * m, -10 * m), new THREE.Vector3(0, 70 * m, -10 * m)];
  const R = 26 * m;
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI - (i / 16) * Math.PI * 1.35;
    hookPts.push(new THREE.Vector3(R + R * Math.cos(a), 70 * m + R * Math.sin(a), -10 * m));
  }
  const hook = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hookPts), 64, 2.6 * m, 10, false), metal);
  hook.castShadow = true;
  g.add(hook);
  return g;
}
