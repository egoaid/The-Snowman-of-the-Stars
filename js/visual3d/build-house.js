// v1.194: 建築を、地形に住める大きさで建てる。1目=0.5m(立方体=2m)。原点は土台の上面の中央、入口の階段は+z側。
import * as THREE from 'three';
import { partMesh, glassMaterial, archRise } from './part-mesh.js';
import { PARTS, BASE, decodeBuild } from '../builds.js';
export const U = 0.5, RAMP = 1.5;
/** v1.203: 土台のマスの中心(世界の座標)。 */
export function baseSpots(parts, x, z, yaw) {
  const { cx, cz } = plan(parts), c = Math.cos(yaw), s = Math.sin(yaw);
  return parts.filter((p) => p.t === BASE).map((p) => { const lx = (p.x + 2 - cx) * U, lz = (p.z + 2 - cz) * U; return { x: x + lx * c + lz * s, z: z - lx * s + lz * c }; });
}
const span = (parts, a, k) => [Math.min(...parts.map((p) => p[a])), Math.max(...parts.map((p) => p[a] + PARTS[p.t].size[k]))];
function plan(parts) { const [x0, x1] = span(parts, 'x', 0), [z0, z1] = span(parts, 'z', 2); return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hw: (x1 - x0) * U / 2 + 0.25, hd: (z1 - z0) * U / 2 + 0.25 }; }
// v1.197: 木目(線と板の継ぎ目)。three の DataTexture なので、画面の無い検証でも作れる
function grain(base) {
  const W = 32, H = 64, d = new Uint8Array(W * H * 4), r = seeded(base & 0xffff);
  const col = [(base >> 16) & 255, (base >> 8) & 255, base & 255], lines = Array.from({ length: W }, () => 0.86 + r() * 0.2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = (x % 16 === 0 || (y === (x < 16 ? 20 : 48))) ? 0.62 : lines[(x + Math.round(Math.sin(y / 9 + x) * 1.2) + W) % W] * (0.97 + r() * 0.06), i = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, col[c] * k);
    d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, W, H); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
function seeded(n) { let s = (n >>> 0) || 1; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const MOSS = { spring: 0x6f9a4a, summer: 0x4f8038, autumn: 0x8a7f3c, winter: 0x5d6a48 };
const GRASS = { spring: 0x8fbe5c, summer: 0x5f9a42, autumn: 0xb59a4e, winter: 0x8d8660 };
/** children の先頭は、建築の部品(手持ちの小さな模型で使う)。userData.update(雪の深さ, 季節) で、雪と草の色が変わる。 */
export function createHouseMesh(parts) {
  const g = new THREE.Group(), { cx, cz, hw, hd } = plan(parts), r = seeded(parts.length * 977 + Math.round(hw * 31 + hd * 57));
  const toon = (o) => new THREE.MeshToonMaterial(o); // 地形と同じ仕組み(自分では光らない)
  const wood = [toon({ map: grain(0xb9854f) }), toon({ map: grain(0xa4723f) })], geo = new THREE.BoxGeometry(1, 1, 1);
  const box = (w, h, d, m, x, y, z, to = g) => { const o = new THREE.Mesh(geo, m); o.scale.set(w, h, d); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; to.add(o); return o; };
  const snowMat = toon({ color: 0xf2f6ff });
  const glass = glassMaterial();
  for (const p of parts) {
    const [w, h, d] = PARTS[p.t].size, x = (p.x + w / 2 - cx) * U, z = (p.z + d / 2 - cz) * U;
    const m = p.t === BASE ? new THREE.Group() : partMesh(p.t, U, wood[(p.x + p.y + p.z) % 2], glass); m.position.set(x, (p.y + h / 2) * U + (PARTS[p.t].shape === 'floor' ? (p.z % 4) * 0.004 : 0), z); g.add(m);
  }
  // 石垣: 暗い芯(目地)の外に、大きさの違う石を段ごとに積む
  const tileSpots = parts.filter((p) => p.t === BASE).map((p) => ({ ox: (p.x + 2 - cx) * U, oz: (p.z + 2 - cz) * U, hw: 0.95, hd: 0.95 }));
  const footings = tileSpots.length ? tileSpots : [{ ox: 0, oz: 0, hw, hd }], core = toon({ color: 0x3d3a37 });
  for (const f of footings) box(f.hw * 2 - 0.2, 4, f.hd * 2 - 0.2, core, f.ox, -2.02, f.oz);
  let ox = 0, oz = 0;
  const lists = new Map(), dummy = new THREE.Object3D();
  const put = (color, gm, x, y, z, sx, sy, sz, ry = 0, rz = 0) => { const key = `${color}:${gm}`; if (!lists.has(key)) lists.set(key, []); dummy.position.set(x + ox, y, z + oz); dummy.rotation.set(0, ry, rz); dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); lists.get(key).push(dummy.matrix.clone()); };
  const STONE = [0x8d8a83, 0x7b7873, 0x9a958a, 0x6f6c69];
  for (const f of footings) { ox = f.ox; oz = f.oz;
  const sides = [[f.hw, 0, 1, f.hd - 0.06], [f.hw, 0, -1, f.hd - 0.06], [f.hd, 1, 1, f.hw - 0.06], [f.hd, 1, -1, f.hw - 0.06]];
  for (const [half, turn, out, off] of sides) for (let row = 0; row < 9; row++) {
    const y = -0.19 - row * 0.34; let at = -half - (row % 2) * 0.2;
    while (at < half - 0.05) {
      const len = 0.35 + r() * 0.45, end = Math.min(half, at + len), a = Math.max(-half, at), mid = (a + end) / 2, w = end - a - 0.04; at += len;
      if (w < 0.08) continue;
      const push = off + (r() - 0.5) * 0.07, x = turn ? out * push : mid, z = turn ? mid : out * push, chip = r() < 0.1 ? 0.6 : 1;
      put(STONE[Math.floor(r() * 4)], 'stone', x, y - (1 - chip) * 0.1, z, turn ? 0.22 : w, (0.28 + r() * 0.04) * chip, turn ? w : 0.22, (r() - 0.5) * 0.08, (r() - 0.5) * 0.05);
      const face = push + 0.115, fx = turn ? out * face : mid, fz = turn ? mid : out * face;
      if (r() < 0.09) put(0x45423f, 'box', fx, y, fz, 0.018, 0.2, 0.018, 0, (r() - 0.5) * 1.4); // ひび
      if (row < 2 && r() < 0.22) put(0, 'moss', fx, y + 0.11, fz, turn ? 0.07 : w * 0.7, 0.07, turn ? w * 0.7 : 0.07);
      if (r() < 0.12) for (let k = 0; k < 3; k++) put(0, 'grass', fx + (r() - 0.5) * 0.08, y - 0.1, fz + (r() - 0.5) * 0.08, 0.025, 0.1 + r() * 0.12, 0.025, 0, (r() - 0.5) * 0.9);
    }
  }
  const nx = Math.max(1, Math.round(f.hw * 2 / 0.7)), nz = Math.max(1, Math.round(f.hd * 2 / 0.7)), tw = f.hw * 2 / nx, td = f.hd * 2 / nz; // 土台の上の石畳
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) put(STONE[Math.floor(r() * 4)], 'box', -f.hw + (i + 0.5) * tw, -0.062 - r() * 0.006, -f.hd + (k + 0.5) * td, tw - 0.035, 0.12, td - 0.035);
  }
  ox = oz = 0;
  for (let i = 1; i <= 6 && !tileSpots.length; i++) { // 石の階段
    const y = -0.01 - i * 0.22, z = hd + (i - 0.5) * RAMP / 6;
    for (let k = 0; k < 3; k++) put(STONE[(i + k) % 4], 'box', (k - 1) * 0.54, y - 0.6, z, 0.52, 1.2, RAMP / 6 + 0.04, (r() - 0.5) * 0.06);
  }
  const shapes = { stone: null, box: geo, moss: new THREE.DodecahedronGeometry(0.6, 0), grass: new THREE.ConeGeometry(0.6, 1, 4) };
  shapes.stone = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2); // 角を少し崩した石
  const pos = shapes.stone.attributes.position;
  for (let i = 0; i < pos.count; i++) { const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], n = v.filter((c) => Math.abs(c) > 0.4).length, k = n === 3 ? 0.84 : n === 2 ? 0.93 : 1.04; pos.setXYZ(i, v[0] * k, v[1] * k, v[2] * k); }
  shapes.stone.computeVertexNormals();
  const mossMat = toon({ color: MOSS.summer }), grassMat = toon({ color: GRASS.summer });
  for (const [key, list] of lists) {
    const [color, gm] = key.split(':'), m = new THREE.InstancedMesh(shapes[gm], gm === 'moss' ? mossMat : gm === 'grass' ? grassMat : toon({ color: Number(color) }), list.length);
    list.forEach((mx, i) => m.setMatrixAt(i, mx)); m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); g.add(m);
  }
  // v1.199: 雪は、面ごとになめらかにつながる1枚。縁は面にぴったり付き、高さは不規則に起伏する
  const spots = snowSpots(parts), vmap = new Map(), verts = [], index = [];
  const has = new Set(spots.map((p) => `${p.y}:${p.gx}:${p.gz}`));
  const noise = (x, z) => 0.75 + 0.3 * Math.sin(x * 1.7 + Math.sin(z * 1.1) * 2) * Math.cos(z * 1.3 + x * 0.4) + 0.12 * Math.sin(x * 4.3 + z * 3.1);
  const vert = (p, i, j) => { // 半目ごとの頂点
    const key = `${p.y}:${i}:${j}`; if (vmap.has(key)) return vmap.get(key);
    const around = [[-1, -1], [0, -1], [-1, 0], [0, 0]].filter(([a, b]) => has.has(`${p.y}:${Math.floor((i + a) / 2)}:${Math.floor((j + b) / 2)}`)).length;
    const x = (i / 2 - cx) * U, z = (j / 2 - cz) * U;
    vmap.set(key, verts.length); verts.push({ x, y: p.y, z, h: around === 4 ? noise(x, z) * p.k : 0 }); return verts.length - 1;
  };
  for (const p of spots) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
    const i = p.gx * 2 + a, j = p.gz * 2 + b, v00 = vert(p, i, j), v10 = vert(p, i + 1, j), v01 = vert(p, i, j + 1), v11 = vert(p, i + 1, j + 1);
    index.push(v00, v01, v11, v00, v11, v10);
  }
  const geom = new THREE.BufferGeometry(); geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts.length * 3), 3)); geom.setIndex(index);
  snowMat.transparent = true;
  const caps = new THREE.Mesh(geom, snowMat); caps.receiveShadow = true; caps.frustumCulled = false; caps.visible = false; g.add(caps);
  const roof = parts.map((p, i) => ({ p, m: g.children[i] })).filter(({ p }) => ['slope', 'tile'].includes(PARTS[p.t].shape)).map(({ m }) => { const c = m.clone(true); c.traverse((o) => { if (o.isMesh) o.material = snowMat; }); c.visible = false; g.add(c); return { c, y: m.position.y }; });
  const lamps = parts.some((p) => PARTS[p.t].shape === 'lamp'), light = lamps ? new THREE.PointLight(0xffc478, 0, 14, 1.4) : null;
  if (light) { light.position.set(0, 1.8, 0); g.add(light); }
  const porch = parts.filter((p) => PARTS[p.t].shape === 'lamp' && p.z >= cz + 4).sort((a, b) => b.z - a.z)[0]; // v1.202: いちばん手前のランプは、玄関を照らす
  const porchLight = porch ? new THREE.PointLight(0xffc478, 0, 7, 1.4) : null;
  if (porchLight) { porchLight.position.set((porch.x + 0.5 - cx) * U, (porch.y + 0.5) * U, (porch.z + 1.2 - cz) * U); g.add(porchLight); }
  const archLights = [];
  for (const p of parts) if (PARTS[p.t].shape === 'arch') for (const u of [0.22, 0.78]) { const l = new THREE.PointLight(0xffc478, 0, 12, 1.3); l.position.set((p.x + 3 - cx) * U, p.y * U + archRise(PARTS[p.t].size[2] * U) + 1.2, (p.z + PARTS[p.t].size[2] * u - cz) * U); g.add(l); archLights.push(l); }
  g.userData.setDoors = (open) => g.traverse((o) => { if (o.userData.leaf) o.userData.leaf.rotation.y = open ? 1.7 : 0; });
  let last = '';
  g.userData.update = (snow, season, night) => {
    for (const l of archLights) l.intensity = night ? 6 : 0;
    if (light) { light.intensity = night ? 7 : 0; if (porchLight) porchLight.intensity = night ? 4 : 0; glass.emissive.setHex(night ? 0xd98c2b : 0); }
    const deep = Math.round(Math.min(0.14, snow * 0.5) * 100) / 100, sig = `${deep}:${season}`; if (sig === last) return; last = sig;
    caps.visible = deep > 0.01;
    for (const { c, y } of roof) { c.visible = deep > 0.01; c.position.y = y + deep * 0.8; }
    const at = geom.attributes.position; verts.forEach((v, i) => at.setXYZ(i, v.x, v.y + 0.006 + v.h * deep, v.z));
    at.needsUpdate = true; geom.computeVertexNormals(); snowMat.opacity = Math.min(1, deep / 0.08); // 降り始めは、うっすらと
    mossMat.color.setHex(deep > 0.03 ? 0xdfe6ee : MOSS[season] || MOSS.summer); grassMat.color.setHex(deep > 0.03 ? 0xb9bcae : GRASS[season] || GRASS.summer);
  };
  return g;
}
/** 雪が乗る所(1目ごと)。k=積もる割合(屋根の下は少し)。 */
export function snowSpots(parts) {
  const { cx, cz, hw, hd } = plan(parts), out = [], r = seeded(parts.length + 11);
  const x0 = Math.ceil(cx - hw / U), x1 = Math.floor(cx + hw / U), z0 = Math.ceil(cz - hd / U), z1 = Math.floor(cz + hd / U);
  for (let gx = x0; gx < x1; gx++) for (let gz = z0; gz < z1; gz++) {
    const col = parts.filter((p) => PARTS[p.t].shape !== 'arch' && gx >= p.x && gx < p.x + PARTS[p.t].size[0] && gz >= p.z && gz < p.z + PARTS[p.t].size[2]).sort((a, b) => a.y - b.y);
    const add = (y, k) => out.push({ gx, gz, x: (gx + 0.5 - cx) * U, y: y * U, z: (gz + 0.5 - cz) * U, k: k * (0.8 + r() * 0.35), w: 0.9 + r() * 0.3, covered: k < 0.5, floor: y === 0 });
    if (!col.length) add(0, 0.6); else if (col[0].y > 0) add(0, 0.12);
    col.forEach((p, i) => { if (['stair', 'slope', 'tile', 'lamp'].includes(PARTS[p.t].shape)) return; const top = p.y + PARTS[p.t].size[1], next = col[i + 1]; if (!next) add(top, 1); else if (next.y > top) add(top, 0.12); });
  }
  return out;
}
/** v1.202: ドアの世界での位置。 */
export function doorsOf(parts, x, z, yaw) {
  const { cx, cz } = plan(parts), c = Math.cos(yaw), s = Math.sin(yaw);
  return parts.filter((p) => PARTS[p.t].shape === 'door').map((p) => { const lx = (p.x + 2 - cx) * U, lz = (p.z + 0.5 - cz) * U; return { x: x + lx * c + lz * s, z: z - lx * s + lz * c, y: (p.y + 2) * U }; });
}
/** 壁や柱は通れない(丸い障害物の並び)。足首より低い物(床板・地面の梁)は、またげる。 */
export function houseColliders(parts, x, z, yaw) {
  const { cx, cz } = plan(parts), seen = new Map(), c = Math.cos(yaw), s = Math.sin(yaw);
  for (const p of parts) {
    const d = PARTS[p.t], [w, h, dp] = d.size;
    if (d.shape === 'arch') { // v1.204: 両脇は切れ目なくふさぐ
      for (let k = 0; k < dp * 2; k++) for (const e of [0.25, w - 0.25]) { const lx = (p.x + e - cx) * U, lz = (p.z + (k + 0.5) / 2 - cz) * U, top = p.y * U + archRise(dp * U) * Math.sin(Math.PI * (k + 0.5) / (dp * 2)); seen.set(`a${e},${p.z},${k}`, { x: x + lx * c + lz * s, z: z - lx * s + lz * c, radius: 0.27, y0: top - 0.6, y1: top + 1.3 }); }
      continue;
    }
    if (h <= 1 || d.shape === 'stair') continue; // 床板・梁はまたげる。階段は上る
    for (let i = 0; i < w; i++) for (let k = 0; k < dp; k++) {
      let y0 = p.y, y1 = p.y + h;
      if (d.shape === 'slope' || d.shape === 'tile') { const u = (i + 0.5) / w, v = (k + 0.5) / dp; y1 = p.y + h * [v, 1 - u, 1 - v, u][d.dir]; y0 = y1 - 1; } // 屋根は、斜めの面の厚みだけ
      const lx = (p.x + i + 0.5 - cx) * U, lz = (p.z + k + 0.5 - cz) * U;
      seen.set(`${p.x + i},${p.z + k},${p.y}`, { x: x + lx * c + lz * s, z: z - lx * s + lz * c, radius: 0.27, y0: y0 * U, y1: y1 * U, door: d.shape === 'door' });
    }
  }
  return [...seen.values()];
}
/** v1.200: 足元の高さ py の雪だるま(背丈1.2m)に当たるか。y0,y1 は世界の高さ。 */
export const blocksAt = (o, py) => o.y1 > py + 0.6 && o.y0 < py + 1.2;
/** (px,pz)で、足元を土台の高さへ近づける割合(1=土台の上、0=外)。 */
export function houseLift(parts, x, z, yaw, px, pz) {
  const { hw, hd } = plan(parts), c = Math.cos(yaw), s = Math.sin(yaw), dx = px - x, dz = pz - z;
  const d = Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - hw), Math.max(0, Math.abs(dx * s + dz * c) - hd));
  return d >= RAMP ? 0 : 1 - d / RAMP;
}
const defs = new Map();
/** 建築アイテムの設置の定義。建築でない ID なら undefined。 */
export function houseDef(id) {
  if (defs.has(id)) return defs.get(id);
  const parts = decodeBuild(id); if (!parts) return undefined;
  const { hw, hd } = plan(parts), r = Math.hypot(hw, hd);
  const def = { footprint: r, press: r, noCircle: true, house: parts, build: () => createHouseMesh(parts), width: hw * 2, depth: hd * 2 + RAMP, slope: 'max', maxRise: 3, lookY: 1, grab: r + 1 };
  defs.set(id, def); return def;
}
export function miniHouse(id) { const parts = decodeBuild(id); if (!parts) return null; const g = createHouseMesh(parts); g.remove(...g.children.slice(parts.length)); const b = new THREE.Box3().setFromObject(g), k = 0.22 / Math.max(...b.getSize(new THREE.Vector3()).toArray(), 0.1); g.scale.setScalar(k); const h = new THREE.Group(); h.add(g); return h; }
/** v1.195: (px,pz)の足場の高さ。土台・階段まわりの坂と、地面の高さの床板を含む。 */
export function houseSurface(parts, x, z, yaw, floorY, ground, px, pz, refY = floorY) {
  const custom = parts.some((p) => p.t === BASE);
  const k = custom ? 0 : houseLift(parts, x, z, yaw, px, pz); if (!custom && k <= 0) return ground;
  let y = ground + Math.max(0, floorY - ground) * k;
  if (custom) for (const b of baseSpots(parts, x, z, yaw)) { const d = Math.hypot(Math.max(0, Math.abs(px - b.x) - 1), Math.max(0, Math.abs(pz - b.z) - 1)); if (d < RAMP && floorY <= refY + 1) y = Math.max(y, ground + Math.max(0, floorY - ground) * (1 - d / RAMP)); }
  if (custom || k === 1) {
    const { cx, cz } = plan(parts), c = Math.cos(yaw), s = Math.sin(yaw), dx = px - x, dz = pz - z;
    const gx = (dx * c - dz * s) / U + cx, gz = (dx * s + dz * c) / U + cz;
    for (const p of parts) { // 今の足元から少し上まで(0.6m)の面に乗れる。階段を上れば2階へ
      const d = PARTS[p.t], [w, h, dp] = d.size; if (p.t === BASE || gx < p.x || gx > p.x + w || gz < p.z || gz > p.z + dp) continue;
      let top;
      if (d.shape === 'arch') { top = floorY + p.y * U + archRise(dp * U) * Math.sin(Math.PI * (gz - p.z) / dp) + 0.04; if (top <= refY + 0.6) y = Math.max(y, top); continue; }
      if (d.shape === 'stair') { const u = (gx - p.x) / w, v = (gz - p.z) / dp; top = floorY + (p.y + h * [v, 1 - u, 1 - v, u][d.dir]) * U; }
      else if (d.shape === 'floor') top = floorY + (p.y + 0.25) * U; else if ((h === 1 && d.shape !== 'lamp') || d.key === 'cube') top = floorY + (p.y + h) * U; else continue;
      if (top <= refY + 0.6) y = Math.max(y, top);
    }
  }
  return y;
}
/** v1.205: 橋の上(またはその上の空中)にいる間は、脇へ出さない。ジャンプの高さや川の判定に頼らない最後の守り。 */
export function keepOnDeck(parts, x, z, yaw, baseY, prevX, prevZ, nx, nz, feetY) {
  const { cx, cz } = plan(parts), c = Math.cos(yaw), s = Math.sin(yaw);
  const local = (px, pz) => ({ gx: ((px - x) * c - (pz - z) * s) / U + cx, gz: ((px - x) * s + (pz - z) * c) / U + cz });
  for (const p of parts) {
    const d = PARTS[p.t]; if (d.shape !== 'arch') continue;
    const [w, , len] = d.size, a = local(prevX, prevZ);
    if (a.gx < p.x || a.gx > p.x + w || a.gz < p.z || a.gz > p.z + len) continue;
    if (feetY < baseY + p.y * U + archRise(len * U) * Math.sin(Math.PI * (a.gz - p.z) / len) - 0.45) continue; // 橋の下
    const b = local(nx, nz), gx = Math.max(p.x + 1, Math.min(p.x + w - 1, b.gx));
    if (gx === b.gx) return { x: nx, z: nz };
    const lx = (gx - cx) * U, lz = (b.gz - cz) * U;
    return { x: x + lx * c + lz * s, z: z - lx * s + lz * c };
  }
  return { x: nx, z: nz };
}
