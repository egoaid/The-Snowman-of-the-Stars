import { ITEM_SHAPES } from './stone-items.js'; // v1.196
// item-icon-models.js (v1.163) — 手持ちの3Dモデルが無いアイテムの、絵(ホットバー・インベントリ)専用の、立体モデル。
//   絵文字は使わない(全部、独自の絵にそろえる)。ゲームの世界には置かず、小さな画像に描くためだけに使う。
import * as THREE from 'three';
import { createCrescentGeometry } from './moon-stone.js';

const mats = new Map();
const M = (c, o = {}) => { const k = c + JSON.stringify(o); if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({ color: c, ...o })); return mats.get(k); };
function mesh(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, o) { const m = new THREE.Mesh(geo, M(color, o)); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); return m; }
const box = (w, h, d, c, x, y, z, rx, ry, rz) => mesh(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz);
const cyl = (r1, r2, h, c, x, y, z, rx, ry, rz, n = 12) => mesh(new THREE.CylinderGeometry(r1, r2, h, n), c, x, y, z, rx, ry, rz);
const ball = (r, c, x, y, z, o) => mesh(new THREE.SphereGeometry(r, 10, 8), c, x, y, z, 0, 0, 0, o);
const group = (...a) => { const g = new THREE.Group(); g.add(...a.flat()); return g; };
// 絵に描く時の向き(上下 pitch・左右 yaw)。物ごとに、形がいちばん分かる向きにする
const viewed = (g, pitch, yaw) => { g.userData.thumb = { pitch, yaw }; return g; };
const viewedFlat = (...a) => viewed(group(...a), 1.0, -0.35);
const WOOD = 0xa8743f, WOOD_D = 0x6f4524, CREAM = 0xf0e2c4, RED = 0xc0483c, GREEN = 0x5f9a5a, BLUE = 0x4a72b0, METAL = 0x9aa0a8, DARK = 0x33303a, GOLD = 0xf2c14e;
const glowing = (c) => ({ emissive: c, emissiveIntensity: 0.45 });
// 正面を向いた三日月(元の形は、向きが分からないので、面を手前に向ける)
function crescent(r, color) { const g = createCrescentGeometry(r); g.computeBoundingBox(); const s = g.boundingBox.getSize(new THREE.Vector3()); const m = new THREE.Mesh(g, M(color, { side: THREE.DoubleSide, ...glowing(0x44608a) })); if (s.y < s.x * 0.3 && s.y < s.z * 0.3) m.rotation.x = Math.PI / 2; else if (s.x < s.y * 0.3 && s.x < s.z * 0.3) m.rotation.y = Math.PI / 2; return m; }
function flameTorch(stage) { // stage 1(長い) 〜 4(短い)
  const len = 1.15 - (stage - 1) * 0.22;
  const frame = box(0.01, 1.75, 0.01, WOOD, 0, 0.875, 0); frame.visible = false; // 大きさ合わせ用(見えない)。これで、短くなった松明は、短く見える
  return group(frame, cyl(0.09, 0.07, len, WOOD, 0, len / 2, 0), cyl(0.13, 0.11, 0.18, DARK, 0, len + 0.05, 0),
    mesh(new THREE.ConeGeometry(0.19, 0.46, 9), 0xff8a2a, 0, len + 0.36, 0, 0, 0, 0, glowing(0xff6a10)),
    mesh(new THREE.ConeGeometry(0.1, 0.28, 8), 0xffe27a, 0, len + 0.29, 0.1, 0, 0, 0, glowing(0xffc830)));
}
const legs = (w, d, h, c) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => box(0.09, h, 0.09, c, sx * w / 2, h / 2, sz * d / 2));
const books = (x, y, z, n = 5) => Array.from({ length: n }, (_, i) => box(0.09, 0.3 + (i % 3) * 0.04, 0.22, [RED, BLUE, GREEN, GOLD, 0x8a5aa0][i % 5], x + i * 0.11, y + 0.15 + (i % 3) * 0.02, z));
const shelf = (w, h) => [box(0.08, h, 0.4, WOOD_D, -w / 2, h / 2, 0), box(0.08, h, 0.4, WOOD_D, w / 2, h / 2, 0), box(w, h, 0.04, 0x8a5c30, 0, h / 2, -0.2), box(w, 0.07, 0.4, WOOD, 0, 0.04, 0), box(w, 0.07, 0.4, WOOD, 0, h / 2, 0), box(w, 0.07, 0.42, WOOD, 0, h, 0)];
const lamp = (h, shade, base) => [cyl(0.22, 0.26, 0.08, base, 0, 0.04, 0), cyl(0.035, 0.035, h, base, 0, h / 2, 0), mesh(new THREE.CylinderGeometry(0.2, 0.34, 0.34, 14), shade, 0, h + 0.12, 0, 0, 0, 0, glowing(0x7a5a20))];
const BUILDERS = {
  moon_stone: () => group(crescent(0.5, 0xdcecff)),
  moon_shard: () => group(crescent(0.3, 0xb8d4ff), ball(0.06, 0xe8f2ff, 0.34, 0.24, 0, glowing(0x668ac0)), ball(0.04, 0xe8f2ff, -0.3, -0.26, 0, glowing(0x668ac0))),
  star_shard: () => group([[0, 0, 0.42, 0.2], [0.34, 0.3, 0.2, -0.6], [-0.32, -0.28, 0.17, 0.9]].map(([x, y, r, rz]) => { const m = mesh(new THREE.OctahedronGeometry(r), 0xffdc6a, x, y, 0, 0, 0.5, rz, glowing(0x8a6400)); m.scale.set(0.6, 1.3, 0.6); return m; })),
  torch: () => flameTorch(1), torch_2: () => flameTorch(2), torch_3: () => flameTorch(3), torch_4: () => flameTorch(4),
  small_toy: () => group(box(0.5, 0.42, 0.4, RED, 0, 0.3, 0), box(0.36, 0.3, 0.34, GOLD, 0, 0.68, 0), ball(0.05, DARK, -0.08, 0.72, 0.19), ball(0.05, DARK, 0.08, 0.72, 0.19), [-0.2, 0.2].map((x) => cyl(0.11, 0.11, 0.1, BLUE, x, 0.09, 0.2, Math.PI / 2))),
  music_button: () => group(cyl(0.45, 0.48, 0.14, BLUE, 0, 0, 0, Math.PI / 2), ball(0.11, CREAM, -0.09, -0.11, 0.1), box(0.045, 0.34, 0.05, CREAM, 0.0, 0.06, 0.11), box(0.17, 0.07, 0.05, CREAM, 0.08, 0.2, 0.11, 0, 0, -0.35)),
  furn_floorRug: () => viewedFlat(box(1.2, 0.05, 0.85, RED, 0, 0, 0), box(0.94, 0.06, 0.6, CREAM, 0, 0.005, 0), box(0.6, 0.07, 0.3, BLUE, 0, 0.01, 0), [-0.66, 0.66].map((x) => [-0.3, -0.1, 0.1, 0.3].map((z) => box(0.12, 0.03, 0.05, CREAM, x, 0, z))).flat()),
  furn_shelfF1: () => group(shelf(1.1, 0.8), books(-0.4, 0.07, 0.02, 7)),
  furn_shelfF2: () => group(shelf(0.8, 1.15), books(-0.28, 0.07, 0.02, 4), books(-0.1, 0.61, 0.02, 3)),
  furn_sofa2: () => group(box(1.3, 0.3, 0.6, GREEN, 0, 0.28, 0), box(1.3, 0.55, 0.16, GREEN, 0, 0.58, -0.28), [-0.72, 0.72].map((x) => box(0.16, 0.46, 0.62, 0x4a7e47, x, 0.38, 0)), [-0.32, 0.32].map((x) => box(0.6, 0.12, 0.5, 0x78b070, x, 0.49, 0.04)), legs(1.3, 0.5, 0.13, WOOD_D)),
  furn_armchair: () => group(box(0.65, 0.28, 0.62, RED, 0, 0.28, 0), box(0.65, 0.66, 0.16, RED, 0, 0.66, -0.28), [-0.4, 0.4].map((x) => box(0.15, 0.48, 0.64, 0x9a362c, x, 0.4, 0)), box(0.55, 0.12, 0.5, 0xd8685c, 0, 0.47, 0.04), legs(0.65, 0.5, 0.13, WOOD_D)),
  furn_vhsPile: () => group([0, 1, 2, 3].map((i) => group(box(0.75, 0.15, 0.45, DARK, (i % 2) * 0.08, 0.08 + i * 0.165, 0, 0, (i % 2 ? 0.18 : -0.1)), box(0.42, 0.08, 0.02, [CREAM, GOLD, RED, BLUE][i], (i % 2) * 0.08, 0.08 + i * 0.165, 0.24, 0, (i % 2 ? 0.18 : -0.1))))),
  furn_kettle: () => group(mesh(new THREE.SphereGeometry(0.38, 16, 12), METAL, 0, 0.34, 0), cyl(0.3, 0.34, 0.1, DARK, 0, 0.05, 0), cyl(0.05, 0.09, 0.4, METAL, 0.42, 0.46, 0, 0, 0, -0.9), ball(0.08, DARK, 0, 0.76, 0), mesh(new THREE.TorusGeometry(0.3, 0.045, 8, 16, Math.PI), DARK, 0, 0.6, 0)),
  furn_tvCushion: () => { const c = mesh(new THREE.SphereGeometry(0.55, 16, 10), 0xd9a441, 0, 0.17, 0); c.scale.y = 0.34; const rim = mesh(new THREE.TorusGeometry(0.52, 0.035, 8, 24), RED, 0, 0.17, 0, Math.PI / 2); return group(c, rim, ball(0.08, RED, 0, 0.36, 0)); },
  furn_floorLampR: () => group(lamp(1.05, CREAM, DARK)),
  furn_clock: () => group(box(0.55, 1.2, 0.28, WOOD_D, 0, 0.6, 0), cyl(0.2, 0.2, 0.04, CREAM, 0, 0.92, 0.15, Math.PI / 2, 0, 0, 20), box(0.025, 0.13, 0.02, DARK, 0, 0.98, 0.18), box(0.1, 0.025, 0.02, DARK, 0.05, 0.92, 0.18), box(0.34, 0.45, 0.02, DARK, 0, 0.38, 0.15), cyl(0.02, 0.02, 0.28, GOLD, 0, 0.42, 0.17), cyl(0.08, 0.08, 0.03, GOLD, 0, 0.27, 0.17, Math.PI / 2), mesh(new THREE.ConeGeometry(0.42, 0.24, 4), WOOD, 0, 1.32, 0, 0, Math.PI / 4)),
  furn_plantCorner: () => group(cyl(0.3, 0.2, 0.38, 0xc4764a, 0, 0.19, 0), [[0, 0.72, 0], [-0.24, 0.58, 0.05], [0.24, 0.6, -0.05], [0.05, 0.98, 0.02], [-0.14, 0.86, 0.12]].map(([x, y, z]) => ball(0.21, GREEN, x, y, z))),
  furn_lampPumpkin: () => group(mesh(new THREE.SphereGeometry(0.45, 14, 10), 0xe9862f, 0, 0.36, 0, 0, 0, 0, glowing(0x6a3000)), cyl(0.05, 0.08, 0.18, GREEN, 0, 0.84, 0), [-0.15, 0.15].map((x) => mesh(new THREE.ConeGeometry(0.08, 0.12, 3), 0xffe27a, x, 0.46, 0.43, 0, 0, 0, glowing(0xffc830))), box(0.3, 0.07, 0.03, 0xffe27a, 0, 0.24, 0.43)),
  furn_tvStand: () => group(box(1.15, 0.38, 0.5, WOOD, 0, 0.24, 0), box(0.5, 0.26, 0.02, WOOD_D, -0.27, 0.24, 0.26), box(0.5, 0.26, 0.02, WOOD_D, 0.27, 0.24, 0.26), box(0.7, 0.52, 0.36, DARK, 0, 0.72, 0), box(0.52, 0.38, 0.02, 0x8fc4d8, -0.04, 0.73, 0.19)),
  furn_console: () => group(box(0.9, 0.2, 0.65, METAL, 0, 0.1, 0), cyl(0.2, 0.2, 0.03, 0x70757e, -0.1, 0.215, -0.04), [0.3, 0.38].map((x) => cyl(0.035, 0.035, 0.04, DARK, x, 0.22, 0.2)), box(0.46, 0.12, 0.26, DARK, 0.05, 0.07, 0.62, 0, 0.2), ball(0.04, RED, 0.18, 0.15, 0.66), ball(0.04, BLUE, -0.02, 0.15, 0.6)),
  furn_synth: () => group(box(1.4, 0.16, 0.55, DARK, 0, 0.1, 0), Array.from({ length: 10 }, (_, i) => box(0.11, 0.05, 0.3, CREAM, -0.56 + i * 0.125, 0.2, 0.1)), [0, 1, 3, 4, 5, 7, 8].map((i) => box(0.065, 0.06, 0.17, 0x111014, -0.5 + i * 0.125, 0.23, 0.03)), Array.from({ length: 6 }, (_, i) => cyl(0.035, 0.035, 0.07, i % 2 ? GOLD : RED, -0.45 + i * 0.18, 0.21, -0.17)), [-0.73, 0.73].map((x) => box(0.08, 0.22, 0.57, WOOD, x, 0.11, 0))),
  furn_radio: () => group(box(1.0, 0.62, 0.34, RED, 0, 0.34, 0), cyl(0.2, 0.2, 0.03, DARK, -0.22, 0.34, 0.18, Math.PI / 2), box(0.34, 0.14, 0.02, CREAM, 0.24, 0.46, 0.18), [0.15, 0.34].map((x) => cyl(0.065, 0.065, 0.06, GOLD, x, 0.22, 0.19, Math.PI / 2)), cyl(0.012, 0.012, 0.6, METAL, 0.36, 0.9, 0, 0, 0, -0.45)),
  // はんだごてを主役に(斜めに大きく: 赤い握り → 黒いつば → 金属の軸 → 熱く光る先)。足元に、小さな糸はんだ
  furn_solderKit: () => { const iron = group(cyl(0.13, 0.13, 0.62, RED, 0, -0.42, 0), cyl(0.17, 0.17, 0.09, DARK, 0, -0.07, 0), cyl(0.06, 0.07, 0.52, METAL, 0, 0.24, 0), mesh(new THREE.ConeGeometry(0.06, 0.22, 10), 0xffb050, 0, 0.6, 0, 0, 0, 0, glowing(0xff6a10)), cyl(0.04, 0.04, 0.2, DARK, 0, -0.82, 0)); iron.rotation.z = -0.8;
    return viewed(group(iron, mesh(new THREE.TorusGeometry(0.17, 0.065, 8, 18), 0xc9d0da, 0.38, -0.4, 0.1)), 0.1, 0); },
  cassette_tape: () => viewed(group(box(1.3, 0.84, 0.18, 0x3a3f4c, 0, 0, 0), box(1.12, 0.5, 0.03, CREAM, 0, 0.11, 0.095), box(1.12, 0.09, 0.035, RED, 0, 0.29, 0.097), box(0.66, 0.24, 0.035, DARK, 0, 0.04, 0.1),
    [-0.22, 0.22].map((x) => group(cyl(0.1, 0.1, 0.03, 0xffffff, x, 0.04, 0.125, Math.PI / 2, 0, 0, 16), cyl(0.04, 0.04, 0.035, DARK, x, 0.04, 0.135, Math.PI / 2, 0, 0, 6))), box(0.8, 0.2, 0.2, 0x555c6c, 0, -0.3, 0.005), [-0.24, 0, 0.24].map((x) => cyl(0.035, 0.035, 0.03, DARK, x, -0.3, 0.11, Math.PI / 2))), 0.12, -0.2),
  furn_booksF1: () => group([0, 1, 2].map((i) => group(box(0.75, 0.15, 0.52, [RED, BLUE, GREEN][i], (i % 2) * 0.07, 0.08 + i * 0.16, 0, 0, i * 0.14 - 0.12), box(0.7, 0.1, 0.02, CREAM, (i % 2) * 0.07, 0.08 + i * 0.16, 0.265, 0, i * 0.14 - 0.12)))),
  furn_booksF2: () => group(books(-0.28, 0, 0, 6), box(0.05, 0.3, 0.26, METAL, -0.37, 0.15, 0), box(0.05, 0.3, 0.26, METAL, 0.37, 0.15, 0)),
};
export const ICON_MODEL_IDS = Object.keys(BUILDERS);
/** 絵専用のモデル。無いIDは null。 */
export function buildIconModel(id) { return BUILDERS[id] ? BUILDERS[id]() : null; }

/** v1.164: 手に持つモデル(手持ちのモデルが無い物)。絵のモデルを、手の大きさに縮める。無ければ null。 */
export function buildHandModel(id) {
  if (ITEM_SHAPES[id]) return ITEM_SHAPES[id]();
  const model = buildIconModel(id); if (!model) return null;
  model.traverse((o) => { if (o.isMesh && !o.visible) o.geometry = new THREE.BufferGeometry(); }); // 大きさ合わせ用の見えない枠は、数に入れない
  model.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(model), size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
  const k = (id.startsWith('furn_') ? 0.34 : 0.24) / Math.max(0.001, size.x, size.y, size.z);
  const inner = new THREE.Group(); inner.add(model); model.position.sub(c);
  const holder = new THREE.Group(); inner.scale.setScalar(k); inner.position.y = 0.08; holder.add(inner); return holder;
}
