// v1.199: 部品の形(建築台・地形・本棚で共用)。階段と斜めは、横から見た形を押し出して作る。
import * as THREE from 'three';
import { PARTS } from '../builds.js';
const cache = new Map();
function profile(kind, dir) {
  const s = new THREE.Shape(), pts = kind === 'stair' ? [[0, 0], [1, 0], [1, 1], [0.75, 1], [0.75, 0.75], [0.5, 0.75], [0.5, 0.5], [0.25, 0.5], [0.25, 0.25], [0, 0.25]] : [[0, 0], [1, 0], [1, 1]];
  pts.forEach(([a, b], i) => (i ? s.lineTo(a - 0.5, b - 0.5) : s.moveTo(a - 0.5, b - 0.5)));
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5);
  g.rotateY([-Math.PI / 2, Math.PI, Math.PI / 2, 0][dir]); // 0:+z へ上る 1:-x 2:-z 3:+x
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + 0.5, uv.getY(i) + 0.5);
  return g;
}
const unit = new THREE.BoxGeometry(1, 1, 1);
const tiles = [new THREE.MeshToonMaterial({ color: 0x8e3f2f }), new THREE.MeshToonMaterial({ color: 0xa04a35 })];
const iron = new THREE.MeshToonMaterial({ color: 0x3f4350 }), glow = new THREE.MeshBasicMaterial({ color: 0xffd98a });
/** 原点が中心の、部品1つ。U=1目の長さ。 */
export function partMesh(t, U, wood, glass) {
  const d = PARTS[t], [w, h, dp] = d.size.map((v) => v * U);
  const make = (geo, mat, sx, sy, sz, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m; };
  const g = new THREE.Group();
  if (d.shape === 'stair' || d.shape === 'slope') { const k = d.shape + d.dir; if (!cache.has(k)) cache.set(k, profile(d.shape, d.dir)); g.add(make(cache.get(k), wood, w, h, dp)); }
  else if (d.shape === 'window') {
    const side = w < dp, len = side ? dp : w, th = side ? w : dp;
    const bar = (a, b, along, up) => g.add(make(unit, wood, side ? th : a, b, side ? a : th, side ? 0 : along, up, side ? along : 0));
    for (const e of [-1, 1]) { bar(len * 0.14, h, e * len * 0.43, 0); bar(len, h * 0.14, 0, e * h * 0.43); }
    bar(len * 0.05, h, 0, 0); bar(len, h * 0.05, 0, 0);
    g.add(make(unit, glass, side ? th * 0.3 : w * 0.8, h * 0.8, side ? dp * 0.8 : th * 0.3));
  } else if (d.shape === 'tile') { // 赤茶の瓦を、斜面に段々に重ねる
    const k = 'slope' + d.dir; if (!cache.has(k)) cache.set(k, profile('slope', d.dir)); g.add(make(cache.get(k), wood, w, h * 0.94, dp, 0, -h * 0.03));
    const rows = new THREE.Group(); rows.scale.set(w, h, dp); rows.rotation.y = [0, -Math.PI / 2, Math.PI, Math.PI / 2][d.dir]; g.add(rows);
    for (let i = 0; i < 5; i++) for (let c = 0; c < 4; c++) { const a = (i + 0.5) / 5 - 0.5, m = make(unit, tiles[(i + c) % 2], 0.225, 0.05, 0.31, (c + 0.5) / 4 - 0.5, a + 0.02, a); m.rotation.x = -Math.PI / 4 + 0.09; rows.add(m); }
  } else if (d.shape === 'door') {
    const leaf = new THREE.Group(); leaf.position.x = -w / 2; g.add(leaf); g.userData.leaf = leaf;
    leaf.add(make(unit, wood, w * 0.96, h, dp * 0.5, w / 2), make(unit, iron, w * 0.08, w * 0.08, dp * 1.1, w * 0.82), make(unit, iron, w * 0.9, h * 0.04, dp * 0.6, w / 2, h * 0.3), make(unit, iron, w * 0.9, h * 0.04, dp * 0.6, w / 2, -h * 0.3));
  } else if (d.shape === 'arch') { const k = U / 0.5, m = archMesh(w / k, dp / k, wood); m.scale.setScalar(k); m.position.y = -h / 2; g.add(m); } // v1.205: 実寸で作って縮める(建築台と地形で同じ形)
  else if (d.shape === 'base') g.add(make(unit, iron, w * 0.96, h * 0.3, dp * 0.96, 0, -h * 0.5));
  else if (d.shape === 'floor') g.add(make(unit, wood, w * 0.99, h * 0.25, dp * 0.99, 0, -h * 0.375));
  else if (d.shape === 'lamp') g.add(make(unit, glow, w * 0.6, h * 0.6, dp * 0.6), make(unit, iron, w * 0.8, h * 0.12, dp * 0.8, 0, h * 0.36), make(unit, iron, w * 0.7, h * 0.1, dp * 0.7, 0, -h * 0.34));
  else g.add(make(unit, wood, w, h, dp));
  return g;
}
export const glassMaterial = () => new THREE.MeshToonMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.45, depthWrite: false });
/** v1.204: アーチ橋(原点は中心)。弓なりの床、下で支える2本のアーチと束、手すり、灯り。len=長さ(m)。 */
export const archRise = (len) => Math.min(2.2, len * 0.11);
export function archMesh(w, len, wood) {
  const g = new THREE.Group(), R = archRise(len), deck = (u) => R * Math.sin(Math.PI * u), rib = (u) => -1.4 + (R + 1.1) * Math.sin(Math.PI * u), z = (u) => (u - 0.5) * len;
  const add = (sx, sy, sz, mat, x, y, at, rx = 0) => { const m = new THREE.Mesh(unit, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, at); m.rotation.x = rx; m.castShadow = m.receiveShadow = true; g.add(m); };
  const beam = (x, f, u0, u1, th, mat = wood) => { const dz = z(u1) - z(u0), dy = f(u1) - f(u0); add(th, th, Math.hypot(dz, dy) + 0.03, mat, x, (f(u0) + f(u1)) / 2, (z(u0) + z(u1)) / 2, -Math.atan2(dy, dz)); };
  const planks = Math.round(len / 0.4);
  for (let i = 0; i < planks; i++) { const a = i / planks, b = (i + 1) / planks; add(w, 0.1, Math.hypot(len / planks, deck(b) - deck(a)) - 0.03, wood, 0, (deck(a) + deck(b)) / 2 - 0.02, z((a + b) / 2), -Math.atan2(deck(b) - deck(a), len / planks)); }
  const n = 16, posts = Math.max(4, Math.round(len / 2));
  for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) {
    for (let i = 0; i < n; i++) { beam(x, rib, i / n, (i + 1) / n, 0.24); beam(x, (u) => deck(u) - 0.16, i / n, (i + 1) / n, 0.16); beam(x, (u) => deck(u) + 0.95, i / n, (i + 1) / n, 0.12); }
    for (let i = 0; i <= posts; i++) { const u = i / posts, low = rib(u), top = deck(u); add(0.14, 1, 0.14, wood, x, top + 0.48, z(u)); if (top - low > 0.25) add(0.14, top - low, 0.14, wood, x, (top + low) / 2, z(u)); }
    for (const u of [0, 0.5, 1]) { add(0.2, 0.24, 0.2, glow, x, deck(u) + 1.14, z(u)); add(0.28, 0.05, 0.28, iron, x, deck(u) + 1.29, z(u)); }
  }
  return g;
}
