// snowman-squish.js (v1.170) — 雪だるまの、部分的な変形。何か所でも同時に押す・引っ張ることができ、離すと、ゆっくり戻る。
import * as THREE from 'three';
export const SQUISH = { pressR: 0.3, depth: 0.17, pullR: 0.34, maxPull: 0.85, maxSpots: 10, returnSec: 6 };
const KEY = 'snowman.squishReturnSec2'; // v1.171: 既定を6秒にしたので、保存先を新しくする
export function setReturnSeconds(v) { const n = Number(v); if (n >= 0.5 && n <= 12) SQUISH.returnSec = n; return SQUISH.returnSec; }
/** スライダー(0〜100)と秒。中央(50)が6秒。左は0.5〜6秒、右は6〜12秒。 */
export const sliderToSec = (p) => Math.round((p <= 50 ? 0.5 + (p / 50) * 5.5 : 6 + ((p - 50) / 50) * 6) * 10) / 10;
export const secToSlider = (s) => (s <= 6 ? ((s - 0.5) / 5.5) * 50 : 50 + ((s - 6) / 6) * 50);
if (typeof document !== 'undefined' && document.getElementById) { // 設定の「操作」の、スライダー
  try { setReturnSeconds(localStorage.getItem(KEY)); } catch (e) { /* 読めなければ、既定のまま */ }
  const el = document.getElementById('squishReturn'), out = document.getElementById('squishReturnVal');
  if (el) {
    const show = () => { if (out) out.textContent = SQUISH.returnSec.toFixed(1) + ' s'; };
    el.value = String(secToSlider(SQUISH.returnSec)); show();
    el.addEventListener('input', () => { setReturnSeconds(sliderToSec(Number(el.value))); show(); try { localStorage.setItem(KEY, String(SQUISH.returnSec)); } catch (e) { /* 保存できなくても動く */ } });
  }
}
const smooth = (v) => { const u = Math.max(0, Math.min(1, v)); return u * u * (3 - 2 * u); };
/** 点 p(雪だるまの座標。y=0 が足元)の、変形後の位置。spots = [{ c: 触れた点, n: 外向き, a: 押す量, o: 引く量 }] の、足し合わせ。 */
export function deform(p, spots, out) {
  let x = p.x, y = p.y, z = p.z; const floor = smooth(p.y / 0.25); // 足元は、床に残る
  for (const s of spots) {
    const dx = p.x - s.c.x, dy = p.y - s.c.y, dz = p.z - s.c.z, d2 = dx * dx + dy * dy + dz * dz;
    const g = Math.exp(-d2 / SQUISH.pressR ** 2), ring = Math.exp(-d2 / (SQUISH.pressR * 2) ** 2) - g;
    const push = s.a * SQUISH.depth, w = Math.exp(-d2 / SQUISH.pullR ** 2) * floor;
    x += -s.n.x * push * g + p.x * 0.22 * s.a * ring + s.o.x * w; y += -s.n.y * push * g + s.o.y * w; z += -s.n.z * push * g + p.z * 0.22 * s.a * ring + s.o.z * w;
  }
  return out.set(x, y, z);
}
export function createSquish(root) {
  const spots = [], meshes = new Map(), v = new THREE.Vector3(), q = new THREE.Vector3();
  const inv = new THREE.Matrix4(), m = new THREE.Matrix4(), back = new THREE.Matrix4();
  let on = false;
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
        for (let i = 0; i < pos.count; i++) { v.fromArray(base, i * 3).applyMatrix4(m); deform(v, spots, q).applyMatrix4(back); pos.setXYZ(i, q.x, q.y, q.z); }
      }
      pos.needsUpdate = true; o.geometry.computeBoundingSphere();
    });
  }
  const held = (id) => spots.find((s) => s.holding && s.id === id);
  function release(id) { const s = held(id); if (s) { s.holding = false; s.t = 0; s.a0 = s.a; s.o0 = s.o.clone(); } }
  return {
    /** 指(id)ごとに、触れた点と面の向き(世界の座標)。戻りかけの所があっても、新しく押せる。 */
    press(id, point, normal) {
      release(id); root.updateWorldMatrix(true, false); inv.copy(root.matrixWorld).invert();
      const c = point.clone().applyMatrix4(inv); deform(c, spots, q); c.multiplyScalar(2).sub(q); // 今の変形を引いて、元の形の上の点にする
      spots.push({ id, c, n: normal.clone().transformDirection(inv), a: 0, o: new THREE.Vector3(), target: new THREE.Vector3(), holding: true, t: 0 });
      if (spots.length > SQUISH.maxSpots) spots.shift();
    },
    /** つまんだ点を、世界の座標で delta だけ引く。戻り値: 伸びの割合(0〜1)。 */
    pull(id, delta) { const s = held(id); if (!s) return 0; const len = Math.min(SQUISH.maxPull, delta.length()); s.target.copy(delta).transformDirection(inv.copy(root.matrixWorld).invert()).multiplyScalar(len); return len / SQUISH.maxPull; },
    release,
    releaseAll() { for (const s of spots) if (s.holding) release(s.id); },
    update(dt) {
      const h = Math.min(dt, 0.1), follow = 1 - Math.exp(-h * 14);
      for (let i = spots.length - 1; i >= 0; i--) {
        const s = spots[i];
        if (s.holding) { s.o.lerp(s.target, follow); s.a += (Math.max(0, 1 - s.target.length() * 3) - s.a) * follow; continue; } // 引くほど、へこみは消える
        s.t += h; const u = s.t / SQUISH.returnSec;
        if (u >= 1) { spots.splice(i, 1); continue; }
        const k = (1 - smooth(u)) * (1 + 0.06 * Math.sin(u * Math.PI * 6) * u); // ゆっくり戻り、終わりに、わずかに揺れる
        s.a = s.a0 * k; s.o.copy(s.o0).multiplyScalar(k);
      }
      const active = spots.length > 0;
      if (active || on) apply(active);
      on = active;
    },
    get active() { return spots.length > 0; },
  };
}
