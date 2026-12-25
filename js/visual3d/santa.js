// santa.js (v1.175) — クリスマスの夜、遠くの空を、サンタの乗ったソリが飛ぶ。
import * as THREE from 'three';
/** 端末の日時で、12月24日の18時から、25日の24時まで。 */
export function isSantaNight(d = new Date()) { return d.getMonth() === 11 && ((d.getDate() === 24 && d.getHours() >= 18) || d.getDate() === 25); }
// v1.178: 参考音源を解析した値。鈴の高さ(Hz)と強さ、鳴る間隔、余韻
const PARTIALS = [[2227, 1], [2397, 0.95], [2547, 0.85], [5093, 0.75], [5255, 0.69], [5857, 0.63], [6029, 0.57], [7600, 0.22], [9130, 0.45], [9474, 0.42], [9819, 0.43], [10163, 0.4], [10335, 0.33]];
export const SHAKE_SEC = 0.375;
/** スレイベルの「シャン」1回分。余韻は、次の1回に重なる。 */
export function sleighShake(ctx, rng = Math.random) {
  const sr = ctx.sampleRate, n = Math.floor(sr * 0.8), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const hits = [0, 0.009 + rng() * 0.006, 0.022 + rng() * 0.01]; // 鈴の玉が、続けて当たる
  for (const [f0, a] of PARTIALS) {
    const w = 2 * Math.PI * f0 * (1 + (rng() - 0.5) * 0.006) / sr, at = Math.floor(hits[Math.floor(rng() * 3)] * sr), ring = 0.3 + rng() * 0.25, ph = rng() * 6.28;
    for (let i = at; i < n; i++) { const t = (i - at) / sr; d[i] += a * Math.min(1, t / 0.0015) * (0.65 * Math.exp(-t / 0.03) + 0.35 * Math.exp(-t / ring)) * Math.sin(w * (i - at) + ph); }
  }
  for (const h of hits) { let prev = 0; const at = Math.floor(h * sr); for (let i = at; i < at + sr * 0.02 && i < n; i++) { const r = rng() * 2 - 1; d[i] += (r - prev) * 0.5 * Math.exp(-(i - at) / (sr * 0.004)); prev = r; } } // 当たる瞬間の、ざらつき
  let peak = 0; for (let i = 0; i < n; i++) { d[i] *= Math.min(1, (n - i) / (sr * 0.05)); peak = Math.max(peak, Math.abs(d[i])); }
  for (let i = 0; i < n; i++) d[i] *= 0.5 / peak;
  return buf;
}
/** 遠くのソリの鈴。効果音のバスへ、HRTFで方向を付けて出す。遠さは、こもり・こだま・控えめな音量で。 */
function createSleighBells(rng) {
  let g = null;
  function build() {
    const E = typeof window !== 'undefined' && window.SoundEngine; if (!E || !E.getSfxBus || !E.getSfxBus()) return null; // 音を有効にするまでは、鳴らさない
    const ctx = E.getContext(), input = ctx.createGain(), lp = ctx.createBiquadFilter(), fade = ctx.createGain(), pan = ctx.createPanner(), echo = ctx.createDelay(1), back = ctx.createGain(), wet = ctx.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 9500; fade.gain.value = 0; pan.panningModel = 'HRTF'; pan.rolloffFactor = 0; echo.delayTime.value = 0.23; back.gain.value = 0.2; wet.gain.value = 0.22;
    input.connect(lp); lp.connect(fade); lp.connect(echo); echo.connect(back); back.connect(echo); echo.connect(wet); wet.connect(fade); fade.connect(pan); pan.connect(E.getSfxBus());
    return { ctx, input, fade, pan, next: 0, count: 0, shakes: [sleighShake(ctx, rng), sleighShake(ctx, rng), sleighShake(ctx, rng)] };
  }
  return {
    /** level 0〜1(現れる時と去る時は、小さく)。rel = 聞き手から見た方向(右・上・後ろ)。 */
    play(level, rel) {
      g = g || build(); if (!g) return;
      const t = g.ctx.currentTime, len = Math.hypot(rel.x, rel.y, rel.z) || 1, k = 5 / len;
      for (const [p, v] of [[g.pan.positionX, rel.x], [g.pan.positionY, rel.y], [g.pan.positionZ, rel.z]]) p.setTargetAtTime(v * k, t, 0.1);
      g.fade.gain.setTargetAtTime(0.055 * level, t, 0.3);
      if (g.next < t) g.next = t + 0.05;
      while (g.next < t + 0.2) { const s = g.ctx.createBufferSource(), a = g.ctx.createGain(); s.buffer = g.shakes[g.count % 3]; a.gain.value = g.count % 2 ? 0.85 : 1; s.connect(a); a.connect(g.input); s.start(g.next); g.next += SHAKE_SEC; g.count++; }
    },
    stop() { if (g) g.fade.gain.setTargetAtTime(0, g.ctx.currentTime, 0.4); },
  };
}
export function createSanta(scene, rng = Math.random, relative = null, screenHeight = () => 270) {
  const bells = createSleighBells(rng);
  const root = new THREE.Group(); root.visible = false; scene.add(root);
  const mats = new Map(), mat = (c, glow = 0.5) => { if (!mats.has(c)) mats.set(c, new THREE.MeshLambertMaterial({ color: c, emissive: new THREE.Color(c).multiplyScalar(glow), fog: false })); return mats.get(c); };
  const ball = new THREE.SphereGeometry(1, 12, 10), box = new THREE.BoxGeometry(1, 1, 1), rod = new THREE.CylinderGeometry(1, 1, 1, 6), cone = new THREE.ConeGeometry(1, 1, 10);
  const add = (p, geo, color, pos, scale, rz = 0, rx = 0) => { const m = new THREE.Mesh(geo, mat(color)); m.position.set(...pos); m.scale.set(...scale); m.rotation.set(rx, 0, rz); p.add(m); return m; };
  const RED = 0xd4333c, WHITE = 0xf6f3ee, GOLD = 0xf2c14e, BROWN = 0x8a5a34, SKIN = 0xf0c3a0, DARK = 0x3a2a20, GREEN = 0x2f7a4a;
  // 進む向きは +x
  const sleigh = new THREE.Group(); root.add(sleigh);
  add(sleigh, box, RED, [0, 0, 0], [2.6, 0.35, 1.3]); for (const z of [-0.65, 0.65]) add(sleigh, box, RED, [-0.1, 0.45, z], [2.4, 0.7, 0.12]);
  add(sleigh, box, RED, [-1.3, 0.75, 0], [0.2, 1.3, 1.3], 0.25); add(sleigh, box, RED, [1.25, 0.5, 0], [0.2, 0.85, 1.3], -0.35);
  for (const z of [-0.65, 0.65]) { add(sleigh, box, GOLD, [-0.1, 0.83, z], [2.45, 0.1, 0.18]); add(sleigh, box, GOLD, [0.1, -0.6, z], [3.2, 0.11, 0.12]); add(sleigh, box, GOLD, [1.8, -0.38, z], [0.6, 0.11, 0.12], 0.8); for (const x of [-0.8, 0.8]) add(sleigh, rod, GOLD, [x, -0.38, z], [0.06, 0.45, 0.06]); }
  add(sleigh, ball, GREEN, [-0.9, 0.8, 0], [0.6, 0.65, 0.65]); add(sleigh, box, GOLD, [-0.9, 1.4, 0], [0.18, 0.2, 0.18]); // プレゼントの袋
  // サンタ
  const santa = new THREE.Group(); santa.position.set(0.15, 0.3, 0); sleigh.add(santa);
  add(santa, ball, RED, [0, 0.55, 0], [0.55, 0.65, 0.55]); add(santa, rod, DARK, [0, 0.38, 0], [0.55, 0.14, 0.55]); add(santa, box, GOLD, [0.54, 0.38, 0], [0.08, 0.18, 0.2]);
  add(santa, ball, SKIN, [0.05, 1.38, 0], [0.33, 0.33, 0.33]); add(santa, ball, WHITE, [0.24, 1.2, 0], [0.3, 0.3, 0.34]); add(santa, ball, 0xe07a70, [0.39, 1.38, 0], [0.08, 0.08, 0.08]);
  for (const z of [-0.14, 0.14]) add(santa, ball, DARK, [0.34, 1.48, z], [0.05, 0.05, 0.05]);
  add(santa, rod, WHITE, [0, 1.65, 0], [0.37, 0.14, 0.37]); add(santa, cone, RED, [-0.14, 1.98, 0], [0.32, 0.65, 0.32], 0.45); add(santa, ball, WHITE, [-0.34, 2.28, 0], [0.13, 0.13, 0.13]);
  const arm = new THREE.Group(); arm.position.set(0, 0.95, 0.5); santa.add(arm); add(arm, rod, RED, [0, 0.35, 0.12], [0.14, 0.75, 0.14], 0, 0.35); add(arm, ball, WHITE, [0, 0.74, 0.27], [0.17, 0.17, 0.17]); // 手を振る
  add(santa, rod, RED, [0.35, 0.82, -0.42], [0.13, 0.7, 0.13], -1.25);
  // トナカイ(2列 × 3頭)と、手綱
  const deer = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group(), x = 3.7 + Math.floor(i / 2) * 2.2; g.position.set(x, 0, i % 2 ? 0.6 : -0.6); root.add(g);
    add(g, ball, BROWN, [0, 0, 0], [0.72, 0.42, 0.34]); add(g, rod, BROWN, [0.6, 0.35, 0], [0.16, 0.65, 0.16], -0.7); add(g, ball, BROWN, [0.9, 0.66, 0], [0.32, 0.23, 0.22]);
    add(g, ball, i === 5 ? 0xff3b30 : DARK, [1.22, 0.63, 0], [0.11, 0.11, 0.11]); add(g, ball, WHITE, [-0.72, 0.14, 0], [0.16, 0.16, 0.16]);
    for (const z of [-0.14, 0.14]) { add(g, rod, GOLD, [0.82, 1.08, z * 1.4], [0.04, 0.6, 0.04], 0.25, z); add(g, rod, GOLD, [0.98, 1.15, z * 1.8], [0.035, 0.32, 0.035], -0.7); }
    const legs = [[0.4, -0.18], [0.4, 0.18], [-0.4, -0.18], [-0.4, 0.18]].map(([lx, lz]) => { const l = new THREE.Group(); l.position.set(lx, -0.2, lz); g.add(l); add(l, rod, BROWN, [0, -0.36, 0], [0.085, 0.72, 0.085]); add(l, ball, DARK, [0, -0.74, 0], [0.1, 0.09, 0.1]); return l; });
    deer.push({ g, legs, phase: i * 0.9 });
  }
  for (const z of [-0.6, 0.6]) add(root, box, DARK, [4.9, 0.12, z], [7.2, 0.05, 0.05]);
  for (const c of root.children) c.position.x -= 3; // 中心を、隊列の真ん中に
  root.scale.setScalar(1.7);
  // v1.179: きらきらの粒(通った後に残る)。1〜2ドットの白と淡い金を、ばらばらに瞬かせる
  const stars = Array.from({ length: 70 }, (_, i) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: [0xffffff, 0xfff1c4, 0xffdf80][i % 3], transparent: true, depthWrite: false, fog: false })); s.visible = false; s.userData = { life: 0, phase: rng() * 6.28 }; scene.add(s); return s; });
  let level = 0, flight = null, wait = 20 + rng() * 40, emit = 0, idx = 0, time = 0;
  const dir = new THREE.Vector3(), tail = new THREE.Vector3();
  const SEC = 50, R = 165; // v1.180: 50秒
  /** いま見ている方角の、遠くの空を、横切る。 */
  function launch(camera) {
    camera.getWorldDirection(dir); const side = rng() < 0.5 ? 1 : -1;
    flight = { t: 0, mid: Math.atan2(dir.z, dir.x), side, y: 44 + rng() * 14 };
    root.visible = true; fade(0);
  }
  /** v1.179: ソリ全体の濃さ。鈴の音の大きさと同じ値で、浮かび上がり、消えていく。 */
  function fade(v) { level = v; for (const m of mats.values()) { m.opacity = v; if (m.transparent !== v < 1) { m.transparent = v < 1; m.needsUpdate = true; } } }
  return {
    group: root, launch,
    get opacity() { return level; },
    get flying() { return !!flight; },
    update(dt, camera, { night = false, date = new Date() } = {}) {
      time += dt;
      if (!flight && (night || date.getDate() === 25) && isSantaNight(date)) { wait -= dt; if (wait <= 0) { wait = 120 + rng() * 120; launch(camera); } }
      if (flight) {
        flight.t += dt; const u = flight.t / SEC, a = flight.mid + flight.side * (u - 0.5) * 1.4;
        root.position.set(camera.position.x + Math.cos(a) * R, flight.y + Math.sin(time * 1.3) * 1.2, camera.position.z + Math.sin(a) * R);
        root.rotation.set(0, -(a + (flight.side * Math.PI) / 2), Math.sin(time * 1.3 + 1) * 0.05, 'YXZ');
        arm.rotation.x = Math.sin(time * 5) * 0.35;
        for (const d of deer) { const s = Math.sin(time * 7 + d.phase); d.legs.forEach((l, i) => { l.rotation.z = (i < 2 ? 1 : -1) * (0.45 + s * 0.55); }); d.g.position.y = Math.sin(time * 3.5 + d.phase) * 0.18; }
        for (emit += dt * 14; emit >= 1; emit -= 1) { const s = stars[idx++ % stars.length]; root.localToWorld(tail.set(-5.4 - rng() * 5, 0.2 + (rng() - 0.5) * 4, (rng() - 0.5) * 4)); s.position.copy(tail); s.userData.life = 1; s.userData.max = level; }
        fade(Math.max(0, Math.min(1, u * 12.5, (1 - u) * 6.25)));
        if (relative) { const p = root.position; bells.play(level, relative(p.x, p.y, p.z)); }
        if (u >= 1) { flight = null; root.visible = false; bells.stop(); }
      }
      const dot = (2 * Math.tan(((camera.fov || 60) * Math.PI) / 360)) / ((camera.zoom || 1) * Math.max(120, screenHeight()));
      for (const s of stars) {
        const l = (s.userData.life -= dt / 3); s.visible = l > 0; if (!s.visible) continue;
        s.material.opacity = Math.min(1, l * 1.6) * s.userData.max * (Math.sin(time * 14 + s.userData.phase) > -0.2 ? 1 : 0.15); s.scale.setScalar(dot * s.position.distanceTo(camera.position)); // 画面の、ちょうど1ドット s.position.y -= dt * 0.5;
      }
    },
  };
}
