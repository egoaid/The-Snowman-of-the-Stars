// moon-collect-fx.js (v1.160) — 月の石を回収した時の演出。
//   ・青白い光の輪が地面に広がる / 光の柱が、すっと立ち上がる / 光の粒が舞い上がる / 小さな三日月が、らせんを描いて昇って消える。
//   ・地形に埋まっていた月の石(strong)は、掘り起こした感じを出すため、輪が2重・粒と三日月が多め・柱が高め。
//   ・ライト(PointLight)は増やさない(ライトの数が変わると、全マテリアルのシェーダーが作り直されて、止まるため)。足し合わせ(Additive)の板と点だけで光らせる。
//   ・動きの計算(profileOf / sparkleAt / crescentAt / ringAt / pillarAt)は、画面に依存しない(Nodeで試験できる)。
import * as THREE from 'three';

export const FX = {
  normal: { sparkles: 22, crescents: 3, rings: 1, pillarH: 2.6, ringR: 2.4, life: 1.5 },
  strong: { sparkles: 38, crescents: 6, rings: 2, pillarH: 3.6, ringR: 3.4, life: 1.9 }, // 埋まっていた月の石
  maxBursts: 4,
};
export const profileOf = (strong) => (strong ? FX.strong : FX.normal);

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;

/** 光の輪: 半径(m)と明るさ(0〜1)。delay 秒あとから、0.9秒かけて、広がって消える。 */
export function ringAt(age, delay, maxR) {
  const u = clamp01((age - delay) / 0.9);
  if (age < delay) return { r: 0, a: 0 };
  return { r: 0.25 + (maxR - 0.25) * easeOut(u), a: 0.85 * (1 - u) ** 1.5 };
}
/** 光の柱: 高さ(m)と明るさ。0.15秒で立ち上がり、1秒ほどで消える。 */
export function pillarAt(age, maxH) {
  const u = clamp01(age / 1.0);
  return { h: maxH * easeOut(clamp01(age / 0.25)), a: Math.sin(Math.PI * Math.min(1, u * 1.15)) * 0.7 * (1 - u * 0.4) };
}
/** 光の粒1つ: 位置(中心からの相対 m)・大きさ・明るさ。p = {vx,vy,vz,life,size,tw} */
export function sparkleAt(p, age) {
  if (age >= p.life) return { x: 0, y: 0, z: 0, s: 0, a: 0 };
  const drag = Math.exp(-2.2 * age), k = (1 - drag) / 2.2; // 空気の抵抗で、だんだん遅くなる(積分)
  const u = age / p.life;
  return { x: p.vx * k, y: p.vy * k - 0.25 * age * age, z: p.vz * k, s: p.size * (0.6 + 0.4 * (1 - u)), a: Math.min(1, (1 - u) * 1.8) * (0.7 + 0.3 * Math.sin(age * 16 + p.tw)) };
}
/** 三日月1つ: らせんの軌道。c = {phase,turns,r0,r1,rise,life} */
export function crescentAt(c, age) {
  if (age >= c.life) return { x: 0, y: 0, z: 0, spin: 0, s: 0, a: 0 };
  const u = age / c.life, ang = c.phase + c.turns * Math.PI * 2 * easeOut(u), r = c.r0 + (c.r1 - c.r0) * u;
  return { x: Math.cos(ang) * r, y: c.rise * easeOut(u), z: Math.sin(ang) * r, spin: age * 5, s: 0.7 + 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.2)), a: Math.sin(Math.PI * Math.min(1, u * 1.05)) * 0.9 };
}

function makeGlowTexture() {
  if (typeof document === 'undefined') return null;
  const size = 64, c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(240,247,255,1)'); grad.addColorStop(0.3, 'rgba(190,215,255,0.55)'); grad.addColorStop(1, 'rgba(150,190,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

/**
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {() => THREE.BufferGeometry} o.createCrescentGeometry 三日月の形(月の石と同じ形を渡す)
 * @param {() => number} [o.rng]
 */
export function createMoonCollectFx(o) {
  const rng = o.rng || Math.random, tex = makeGlowTexture();
  const bursts = [], pool = [];
  const ringGeo = new THREE.RingGeometry(0.82, 1, 56), crescentGeo = o.createCrescentGeometry ? o.createCrescentGeometry(0.1) : new THREE.CircleGeometry(0.1, 12);
  const spriteMat = (color) => new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });

  function makeBurst() {
    const group = new THREE.Group(); group.visible = false; o.scene.add(group);
    const rings = [0, 1].map(() => { const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xcfe2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.visible = false; group.add(m); return m; });
    const pillar = new THREE.Sprite(spriteMat(0xdfeaff)); group.add(pillar);
    const sparks = []; for (let i = 0; i < FX.strong.sparkles; i++) { const s = new THREE.Sprite(spriteMat(i % 3 === 0 ? 0xffffff : 0xbcd4ff)); s.visible = false; group.add(s); sparks.push(s); }
    const cres = []; for (let i = 0; i < FX.strong.crescents; i++) { const m = new THREE.Mesh(crescentGeo, new THREE.MeshBasicMaterial({ color: 0xdcecff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })); m.visible = false; group.add(m); cres.push(m); }
    return { group, rings, pillar, sparks, cres, age: 0, prof: FX.normal, sp: [], cr: [] };
  }

  function burst(x, y, z, opts = {}) {
    const prof = profileOf(!!opts.strong);
    if (bursts.length >= FX.maxBursts) { const old = bursts.shift(); old.group.visible = false; pool.push(old); }
    const b = pool.pop() || makeBurst();
    b.age = 0; b.prof = prof; b.group.position.set(x, y, z); b.group.visible = true;
    b.sp = []; for (let i = 0; i < prof.sparkles; i++) { const a = rng() * Math.PI * 2, h = 0.5 + rng() * 1.1; b.sp.push({ vx: Math.cos(a) * h * 1.7, vz: Math.sin(a) * h * 1.7, vy: 1.6 + rng() * 2.6, life: 0.8 + rng() * (prof.life - 0.8), size: 0.14 + rng() * 0.2, tw: rng() * 6.28 }); }
    b.cr = []; for (let i = 0; i < prof.crescents; i++) b.cr.push({ phase: (i / prof.crescents) * Math.PI * 2 + rng(), turns: 0.7 + rng() * 0.5, r0: 0.25, r1: 0.9 + rng() * 0.5, rise: 1.6 + rng() * 1.6, life: 1.1 + rng() * 0.7 });
    bursts.push(b); return b;
  }

  function update(dt) {
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i]; b.age += Math.min(Math.max(dt, 0), 0.1); const p = b.prof;
      if (b.age >= p.life + 0.4) { b.group.visible = false; bursts.splice(i, 1); pool.push(b); continue; }
      for (let r = 0; r < 2; r++) { const m = b.rings[r]; if (r >= p.rings) { m.visible = false; continue; } const q = ringAt(b.age, r * 0.2, p.ringR * (1 - r * 0.25)); m.visible = q.a > 0.01; m.scale.set(q.r, q.r, 1); m.material.opacity = q.a; m.position.y = 0.04 + r * 0.01; }
      const pl = pillarAt(b.age, p.pillarH); b.pillar.visible = pl.a > 0.01; b.pillar.scale.set(0.9, Math.max(0.01, pl.h), 1); b.pillar.position.y = pl.h / 2; b.pillar.material.opacity = pl.a;
      for (let k = 0; k < b.sparks.length; k++) { const s = b.sparks[k], d = b.sp[k]; if (!d) { s.visible = false; continue; } const q = sparkleAt(d, b.age); s.visible = q.a > 0.01; s.position.set(q.x, 0.15 + q.y, q.z); s.scale.set(q.s, q.s, 1); s.material.opacity = q.a; }
      for (let k = 0; k < b.cres.length; k++) { const m = b.cres[k], d = b.cr[k]; if (!d) { m.visible = false; continue; } const q = crescentAt(d, b.age); m.visible = q.a > 0.01; m.position.set(q.x, 0.2 + q.y, q.z); m.rotation.set(0.5, q.spin, 0.3 * k); m.scale.setScalar(q.s); m.material.opacity = q.a; }
    }
  }
  function dispose() {
    for (const b of bursts.concat(pool)) { o.scene.remove(b.group); b.rings.forEach((m) => m.material.dispose()); b.pillar.material.dispose(); b.sparks.forEach((s) => s.material.dispose()); b.cres.forEach((m) => m.material.dispose()); }
    ringGeo.dispose(); crescentGeo.dispose(); if (tex) tex.dispose();
  }
  return { burst, update, dispose, activeCount: () => bursts.length };
}
