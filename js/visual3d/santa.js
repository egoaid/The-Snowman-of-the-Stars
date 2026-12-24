// santa.js (v1.175) — クリスマスの夜、遠くの空を、サンタの乗ったソリが飛ぶ。
import * as THREE from 'three';
/** 端末の日時で、12月24日の18時から、25日の6時まで。 */
export function isSantaNight(d = new Date()) { return d.getMonth() === 11 && ((d.getDate() === 24 && d.getHours() >= 18) || (d.getDate() === 25 && d.getHours() < 6)); }
export function createSanta(scene, rng = Math.random) {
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
  // きらきらの小さな星(通った後に残る)
  const tex = (() => { const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.fillStyle = '#fff3b0'; g.fillRect(7, 0, 2, 16); g.fillRect(0, 7, 16, 2); g.fillRect(5, 5, 6, 6); const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; return t; })();
  const stars = Array.from({ length: 70 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); s.visible = false; s.userData.life = 0; scene.add(s); return s; });
  let flight = null, wait = 20 + rng() * 40, emit = 0, idx = 0, time = 0;
  const dir = new THREE.Vector3(), tail = new THREE.Vector3();
  const SEC = 40, R = 165;
  /** いま見ている方角の、遠くの空を、横切る。 */
  function launch(camera) {
    camera.getWorldDirection(dir); const side = rng() < 0.5 ? 1 : -1;
    flight = { t: 0, mid: Math.atan2(dir.z, dir.x), side, y: 44 + rng() * 14 };
    root.visible = true;
  }
  return {
    group: root, launch,
    get flying() { return !!flight; },
    update(dt, camera, { night = false, date = new Date() } = {}) {
      time += dt;
      if (!flight && night && isSantaNight(date)) { wait -= dt; if (wait <= 0) { wait = 120 + rng() * 120; launch(camera); } }
      if (flight) {
        flight.t += dt; const u = flight.t / SEC, a = flight.mid + flight.side * (u - 0.5) * 1.5;
        root.position.set(camera.position.x + Math.cos(a) * R, flight.y + Math.sin(time * 1.3) * 1.2, camera.position.z + Math.sin(a) * R);
        root.rotation.set(0, -(a + (flight.side * Math.PI) / 2), Math.sin(time * 1.3 + 1) * 0.05, 'YXZ');
        arm.rotation.x = Math.sin(time * 5) * 0.35;
        for (const d of deer) { const s = Math.sin(time * 7 + d.phase); d.legs.forEach((l, i) => { l.rotation.z = (i < 2 ? 1 : -1) * (0.45 + s * 0.55); }); d.g.position.y = Math.sin(time * 3.5 + d.phase) * 0.18; }
        for (emit += dt * 16; emit >= 1; emit -= 1) { const s = stars[idx++ % stars.length]; root.localToWorld(tail.set(-4.6 - rng(), 0.2 + (rng() - 0.5) * 1.4, (rng() - 0.5) * 1.4)); s.position.copy(tail); s.userData.life = 1; }
        if (u >= 1) { flight = null; root.visible = false; }
      }
      for (const s of stars) {
        const l = (s.userData.life -= dt / 3.5); s.visible = l > 0; if (!s.visible) continue;
        s.material.opacity = l * (0.55 + 0.45 * Math.sin(time * 11 + s.position.x)); s.scale.setScalar(0.8 + l * 1.3); s.position.y -= dt * 0.5;
      }
    },
  };
}
