// v1.196: 木のテコ棒・大きな岩・石材の形(手持ち・地面・アイコンで共用)と、テコで起こす動き。
import * as THREE from 'three';
const toon = (c) => new THREE.MeshToonMaterial({ color: c });
export function createBigRockMesh(r = 0.45) {
  const g = new THREE.Group(), add = (s, c, x, y, z) => { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), toon(c)); m.position.set(x, y, z); m.rotation.set(x * 7, y * 5, z * 9); m.castShadow = m.receiveShadow = true; g.add(m); };
  add(r, 0x7d818a, 0, r * 0.7, 0); add(r * 0.55, 0x6c7079, r * 0.7, r * 0.35, r * 0.2); add(r * 0.3, 0x8a8e96, -r * 0.6, r * 0.2, r * 0.5);
  return g;
}
const box = (w, h, d, c, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(c)); m.position.set(x, y, z); return m; };
const group = (...m) => { const g = new THREE.Group(); g.add(...m); return g; };
export const ITEM_SHAPES = {
  wood_lever: () => group(box(0.035, 0.46, 0.035, 0x8c5f36, 0, 0.23), box(0.06, 0.08, 0.025, 0x6e4522, 0.012, 0.01)),
  big_rock: () => { const g = createBigRockMesh(0.09); return group(g); },
  glass: () => group(box(0.16, 0.2, 0.012, 0xbfe4ff, 0, 0.1)),
  roof_tile: () => group(box(0.14, 0.03, 0.18, 0x9a4632, 0, 0.02)),
  stone_block: () => group(box(0.16, 0.09, 0.11, 0x8b8f98, 0, 0.045)),
  beam: () => group(box(0.05, 0.3, 0.05, 0xd9a86c, 0, 0.15)),
  board: () => group(box(0.18, 0.24, 0.025, 0xc4915a, 0, 0.12)),
  wood_cube: () => group(box(0.14, 0.14, 0.14, 0xb98550, 0, 0.07)),
};
/** 岩の下にテコ棒を差し込んで起こす(約0.9秒)。終わったら done。 */
export function pryRock(scene, rockMesh, x, y, z, done) {
  const bar = new THREE.Group(); bar.add(box(0.07, 1.3, 0.07, 0x8c5f36, 0, 0.65)); bar.position.set(x + 0.55, y, z); scene.add(bar);
  const base = rockMesh.position.y, t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / 900);
    bar.rotation.z = 0.95 - 0.75 * k; rockMesh.position.y = base + 0.3 * Math.max(0, k - 0.3); rockMesh.rotation.z = -0.35 * k;
    if (k < 1) { requestAnimationFrame(step); return; }
    scene.remove(bar); rockMesh.position.y = base; rockMesh.rotation.z = 0; done();
  };
  step();
}
