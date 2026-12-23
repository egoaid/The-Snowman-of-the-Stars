// snowman-squish.js (v1.168) — 雪だるまの、部分的な変形。押した所がへこみ、つまんだ所が伸びて、離すと揺れて戻る。
import * as THREE from 'three';
export const SQUISH = { pressR: 0.3, depth: 0.17, pullR: 0.34, maxPull: 0.85, stiff: 110, damp: 8 };
const smooth = (v) => { const u = Math.max(0, Math.min(1, v)); return u * u * (3 - 2 * u); };
/** 点 p(雪だるまの座標。y=0 が足元)の、変形後の位置。s = { c: 触れた点, n: 外向き, a: 押す量, o: 引く量 } */
export function deform(p, s, out) {
  const dx = p.x - s.c.x, dy = p.y - s.c.y, dz = p.z - s.c.z, d2 = dx * dx + dy * dy + dz * dz;
  const g = Math.exp(-d2 / SQUISH.pressR ** 2), ring = Math.exp(-d2 / (SQUISH.pressR * 2) ** 2) - g;
  const push = s.a * SQUISH.depth, w = Math.exp(-d2 / SQUISH.pullR ** 2) * smooth(p.y / 0.25); // 足元は、床に残る
  return out.set(p.x - s.n.x * push * g + p.x * 0.22 * s.a * ring + s.o.x * w, p.y - s.n.y * push * g + s.o.y * w, p.z - s.n.z * push * g + p.z * 0.22 * s.a * ring + s.o.z * w);
}
export function createSquish(root) {
  const s = { c: new THREE.Vector3(), n: new THREE.Vector3(0, 0, 1), a: 0, o: new THREE.Vector3() };
  const target = new THREE.Vector3(), vel = new THREE.Vector3(), v = new THREE.Vector3(), q = new THREE.Vector3();
  const inv = new THREE.Matrix4(), m = new THREE.Matrix4(), back = new THREE.Matrix4(), meshes = new Map();
  let holding = false, va = 0, on = false;
  function apply(active) {
    root.updateWorldMatrix(true, true); inv.copy(root.matrixWorld).invert();
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
      let base = meshes.get(o);
      if (!base) { if (!active) return; o.geometry = o.geometry.clone(); base = o.geometry.attributes.position.array.slice(); meshes.set(o, base); }
      const pos = o.geometry.attributes.position;
      if (!active) pos.array.set(base);
      else {
        m.multiplyMatrices(inv, o.matrixWorld); back.copy(m).invert();
        for (let i = 0; i < pos.count; i++) { v.fromArray(base, i * 3).applyMatrix4(m); deform(v, s, q).applyMatrix4(back); pos.setXYZ(i, q.x, q.y, q.z); }
      }
      pos.needsUpdate = true; o.geometry.computeBoundingSphere();
    });
  }
  return {
    /** 触れた点と面の向き(世界の座標)。 */
    press(point, normal) { root.updateWorldMatrix(true, false); s.c.copy(root.worldToLocal(point.clone())); s.n.copy(normal).transformDirection(inv.copy(root.matrixWorld).invert()); holding = true; target.set(0, 0, 0); va = 9; },
    /** つまんだ点を、世界の座標で delta だけ引く。 */
    pull(delta) { const len = delta.length(); target.copy(delta).transformDirection(inv.copy(root.matrixWorld).invert()).multiplyScalar(Math.min(SQUISH.maxPull, len)); },
    release() { holding = false; target.set(0, 0, 0); },
    update(dt) {
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120), goal = holding ? Math.max(0, 1 - target.length() * 3) : 0; // 引くほど、へこみは消える
        va += ((goal - s.a) * SQUISH.stiff - va * SQUISH.damp) * h; s.a += va * h;
        vel.addScaledVector(q.copy(target).sub(s.o), SQUISH.stiff * h).multiplyScalar(Math.exp(-SQUISH.damp * h)); s.o.addScaledVector(vel, h);
      }
      const active = holding || Math.abs(s.a) > 0.004 || s.o.lengthSq() > 2e-5 || vel.lengthSq() > 1e-3 || Math.abs(va) > 0.05;
      if (active || on) apply(active);
      if (!active) { s.a = va = 0; s.o.set(0, 0, 0); vel.set(0, 0, 0); }
      on = active;
    },
    get active() { return on || holding; },
  };
}
