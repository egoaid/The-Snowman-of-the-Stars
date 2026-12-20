// room-view-europe.js (v1.136) — 窓の外の景色B「ヨーロッパの街」(lofi の部屋の窓から見える、斜面に段々に重なる街並み)。作り直し(v1.135 の「1階から向かいの家を見る」構図を、やめた)。
//   部屋は、高い階にあり、窓から、丘の斜面に積み重なった街(アイボリー・砂色の壁、橙〜赤茶の瓦屋根、アーチ窓、煙突・屋根窓・バルコニー)を、見下ろす。丘の上には、教会の細い尖塔。奥ほど、空の色になじんで、薄く見える(空気遠近法)。
//   つくり: 街は、全部、数枚の「まとめたメッシュ」(壁・屋根・窓・灯り・木)。数百軒でも、描画の呼び出しは、少ない。奥の列ほど、うしろに、「もや」の板(空の地平線の色)を置いて、重ねる。
//   景色A(room-props.js の buildCity)と、同じ道具立て(root / state / setOutside / weatherState / sunInfo / update / forceHour / trainState …)。実時間の空・ゲーム本編の天気(雨・雪・雷)・屋根の雪。電車は、無い。固有名詞・ロゴ・文字は、使わない。
import * as THREE from 'three';
import { skyState } from '../intro-room-core.js';

const SRGB = THREE.SRGBColorSpace;
const c3 = (a) => new THREE.Color(a[0] / 255, a[1] / 255, a[2] / 255);
function mkRng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function canvasTex(w, h, draw, { nearest = false, repeat = false } = {}) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = SRGB; if (nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; } return t;
}
const clampN = (v) => Math.max(0, Math.min(1, v)), smooth = (a, b, x) => { const k = clampN((x - a) / (b - a)); return k * k * (3 - 2 * k); };

// ---- 配色(lofi の絵のような、あたたかい、くすんだ色) ----
const WALLS = [0xf0e4cc, 0xe8d4a8, 0xe0c590, 0xe6c1a0, 0xd8d2c4, 0xe5c9bd, 0xf2dc9a, 0xd9b27a, 0xefe6d6, 0xdcc7a4];
const ROOFS = [0xc8664a, 0xb85a40, 0xd47a52, 0xd9a07a, 0xc0704e, 0xc9a88a, 0x6f7a8c, 0x7d9aa0, 0xd08a62]; // 橙〜赤茶の瓦が、ほとんど。ところどころ、青灰・青緑の屋根
const LEAVES = [0x7d8a4a, 0x8f9a52, 0x6a7a42, 0xa6a458, 0x5f7a4c];
// ---- 丘の形: 手前(窓の下の、はるか下)から、奥へ向かって、せり上がる ----
const Z_NEAR = -24, SLOPE = 0.42, Y_NEAR = -14, ROW_GAP = 6.5, ROWS = 12; // 列 k は、z = -24 - 6.5k(窓から 24〜100m)。高さ y = -14 + 0.38 × (そこから先の奥行き)。窓(目の高さ 約1.5m)から、手前の屋根が、少し下に、奥へ行くほど、高く
const slopeY = (z) => Y_NEAR + (Z_NEAR - z) * SLOPE;
const LIGHT = new THREE.Vector3(-0.45, 0.75, 0.55).normalize(); // 絵の、ひなたの向き(面の、明るさの違いを、色に焼き込む)

// ---- まとめメッシュの部品 ----
const acc = () => ({ pos: [], col: [], uv: [] });
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _sc = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
function addGeo(a, geo, mat, color, { shade = true, tint = 1 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i).applyMatrix4(mat); a.pos.push(_v.x, _v.y, _v.z);
    let k = 1; if (shade && n) { _n.fromBufferAttribute(n, i).transformDirection(mat); k = 0.66 + 0.34 * Math.max(0, _n.dot(LIGHT)) + (_n.y > 0.5 ? 0.06 : 0); }
    a.col.push(color.r * k * tint, color.g * k * tint, color.b * k * tint);
  }
}
const mat4 = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) => { _q.setFromEuler(_e.set(0, ry, 0)); _sc.set(sx, sy, sz); _p.set(x, y, z); return _m.clone().compose(_p, _q, _sc); };
function toMesh(a, material, keep, renderOrder = 0) {
  const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3)); if (a.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(a.col, 3)); if (a.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
  const m = new THREE.Mesh(g, material); m.frustumCulled = false; m.renderOrder = renderOrder; return m;
}

export function buildEuropeView({ scene, keep, seed = 23 }) {
  const rand = mkRng(seed), root = new THREE.Group(), content = new THREE.Group(); root.add(content); scene.add(root);
  const _dir = new THREE.Vector3();
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  // ---- 空・星・月・太陽・ちぎれ雲 ----
  const skyCv = document.createElement('canvas'); skyCv.width = 4; skyCv.height = 128; const sg = skyCv.getContext('2d');
  const skyTex = keep(new THREE.CanvasTexture(skyCv)); skyTex.colorSpace = SRGB;
  const dome = new THREE.Mesh(keep(new THREE.SphereGeometry(100, 16, 12)), keep(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false })));
  dome.position.set(0, 0, -30); dome.renderOrder = -10; content.add(dome);
  const starPos = new Float32Array(300 * 3);
  for (let i = 0; i < 300; i++) { const a = rand() * Math.PI * 2, e = 0.1 + rand() * 1.2, r = 92; starPos[i * 3] = Math.cos(a) * Math.cos(e) * r; starPos[i * 3 + 1] = Math.sin(e) * r; starPos[i * 3 + 2] = -30 - Math.abs(Math.sin(a)) * Math.cos(e) * r; }
  const starGeo = keep(new THREE.BufferGeometry()); starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = keep(new THREE.PointsMaterial({ color: 0xfff6d8, size: 0.7, transparent: true, opacity: 0, depthWrite: false, fog: false })); const stars = new THREE.Points(starGeo, starMat); stars.renderOrder = -9; content.add(stars);
  const moonTex = keep(canvasTex(64, 64, (g) => { g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(42, 27, 21, 0, Math.PI * 2); g.fill(); }));
  const moon = new THREE.Mesh(keep(new THREE.PlaneGeometry(9, 9)), keep(new THREE.MeshBasicMaterial({ map: moonTex, transparent: true, depthWrite: false, fog: false }))); moon.position.set(-10, 24, -86); moon.renderOrder = -8; content.add(moon);
  const sunTex = keep(canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 4, 32, 32, 32); r.addColorStop(0, 'rgba(255,248,214,1)'); r.addColorStop(0.35, 'rgba(255,226,150,0.85)'); r.addColorStop(1, 'rgba(255,220,140,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }));
  const sun = new THREE.Mesh(keep(new THREE.PlaneGeometry(22, 22)), keep(new THREE.MeshBasicMaterial({ map: sunTex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }))); sun.position.set(-18, 16, -88); sun.renderOrder = -8; content.add(sun);
  const cloudTex = keep(canvasTex(256, 64, (g, W, H) => { g.clearRect(0, 0, W, H); const r2 = mkRng(9); for (let i = 0; i < 26; i++) { const x = 30 + r2() * (W - 60), y = H * 0.55 + (r2() - 0.5) * 12, r = 8 + r2() * 16; const gr = g.createRadialGradient(x, y, 1, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); } }));
  const clouds = []; for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(46 + rand() * 24, 12 + rand() * 5)), keep(new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false, opacity: 0.7 }))); m.position.set(-60 + i * 30 + rand() * 10, 22 + rand() * 16, -92); m.renderOrder = -7; content.add(m); clouds.push(m); }

  // ---- 窓の模様(アーチ窓 / 四角い窓+バルコニーの手すり)と、夜の灯り(同じ模様の、灯った窓) ----
  const TW = 4.2, TH = 3.2; // 模様1枚(窓2つ・1階ぶん)の、実際の大きさ(m)
  const winPath = (g, x, y, w, h, arch) => { g.beginPath(); if (arch) { g.moveTo(x, y + h); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, y + h); } else { g.rect(x, y, w, h); } g.closePath(); };
  function winTile(arch, lit) {
    return canvasTex(128, 64, (g, W, H) => {
      g.clearRect(0, 0, W, H);
      for (const cx of [32, 96]) {
        const w = arch ? 28 : 30, h = arch ? 46 : 38, x = cx - w / 2, y = arch ? 8 : 10;
        if (!lit) { g.fillStyle = 'rgba(150,120,86,0.85)'; winPath(g, x - 3, y - 3, w + 6, h + 6, arch); g.fill(); } // 窓枠(壁より、少し暗い)
        g.fillStyle = lit ? '#ffc674' : '#60738c'; winPath(g, x, y, w, h, arch); g.fill();
        if (!lit) { g.fillStyle = 'rgba(190,210,230,0.35)'; g.fillRect(x + 2, y + (arch ? 12 : 3), w * 0.35, h * 0.35); }
        g.fillStyle = lit ? 'rgba(120,70,30,0.55)' : 'rgba(90,70,52,0.9)'; g.fillRect(x + w / 2 - 1, y + (arch ? 6 : 0), 2, h - (arch ? 6 : 0)); g.fillRect(x, y + h * 0.45, w, 2); // 窓の桟
        if (!lit) { g.fillStyle = 'rgba(244,234,210,0.95)'; g.fillRect(x - 4, y + h + 3, w + 8, 3); } // 窓台
        if (!lit && !arch) { g.fillStyle = 'rgba(48,42,40,0.9)'; g.fillRect(x - 3, y + h - 8, w + 6, 2); for (let b = 0; b < 6; b++) g.fillRect(x - 2 + b * ((w + 4) / 5), y + h - 8, 1.6, 9); } // 鉄の手すり
      }
      if (!lit) { g.fillStyle = 'rgba(255,250,236,0.4)'; g.fillRect(0, H - 3, W, 3); } // 階の境の帯
    }, { repeat: true });
  }
  const litAtlas = (arch) => canvasTex(1024, 512, (g, W, H) => { // 8×8 枚。灯る窓は、ばらばら(まったく灯らない枚・ぜんぶ灯る枚も)
    const r2 = mkRng(arch ? 3 : 4); for (let ty = 0; ty < 8; ty++) for (let tx = 0; tx < 8; tx++) for (const cx of [32, 96]) { if (r2() > 0.55) continue; const w = arch ? 28 : 30, h = arch ? 46 : 38, x = tx * 128 + cx - w / 2, y = ty * 64 + (arch ? 8 : 10);
      g.fillStyle = r2() < 0.8 ? '#ffc674' : '#ffe3ae'; winPath(g, x, y, w, h, arch); g.fill(); g.fillStyle = 'rgba(110,60,26,0.5)'; g.fillRect(x + w / 2 - 1, y + (arch ? 6 : 0), 2, h - (arch ? 6 : 0)); g.fillRect(x, y + h * 0.45, w, 2); } }, { repeat: true });
  const glassTex = [winTile(true), winTile(false)].map(keep), litTex = [litAtlas(true), litAtlas(false)].map(keep);

  // ---- 街を組む(壁・屋根・窓・灯り・煙突・木を、それぞれ、1つのメッシュへ) ----
  const bodies = acc(), roofs = acc(), snowRoofs = acc(), trims = acc(), trees = acc(), terrainA = acc(), glass = [acc(), acc()], lit = [acc(), acc()];
  const boxG = new THREE.BoxGeometry(1, 1, 1), coneG = new THREE.ConeGeometry(1, 1, 4, 1, false), icoG = new THREE.IcosahedronGeometry(1, 0), cylG = new THREE.CylinderGeometry(1, 1, 1, 8);
  const prismCache = new Map();
  function prism(d) { const key = d.toFixed(1); if (prismCache.has(key)) return prismCache.get(key); const sh = new THREE.Shape(); sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, 1); sh.closePath(); const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5); g.rotateY(Math.PI / 2); keep(g); prismCache.set(key, g); return g; } // 棟が x 方向の、切妻の屋根(高さ1・長さ1)
  const buildings = [];
  const addPlane = (a, x, y, z, w, h, uvFn) => { const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2; a.pos.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z); const [ua, ub, va, vb] = uvFn(w, h); a.uv.push(ua, va, ub, va, ub, vb, ua, va, ub, vb, ua, vb); };
  function house(x, z, w, h, d, row) {
    const base = slopeY(z), y0 = base - 2.2, bh = h + 2.2, wall = new THREE.Color(pick(WALLS)), shade = 0.92 + rand() * 0.1 - row * 0.004;
    addGeo(bodies, boxG, mat4(x, y0 + bh / 2, z, w, bh, d), wall, { tint: shade });
    const kind = rand(), roofC = new THREE.Color(pick(ROOFS)), rh = Math.min(3.2, w * 0.22 + 0.8); let ridgeY = base + h;
    if (kind < 0.72) { addGeo(roofs, prism(d + 0.9), mat4(x, base + h, z, w + 0.8, rh, 1, 0).setPosition(x, base + h, z), roofC, { tint: 0.95 + rand() * 0.1 }); // 棟が、横(x)
      addGeo(snowRoofs, prism(d + 0.9), mat4(x, base + h + 0.12, z, w + 0.85, rh * 0.98, 1, 0), new THREE.Color(1, 1, 1), { shade: false }); }
    else if (kind < 0.9) { addGeo(roofs, coneG, mat4(x, base + h + rh * 0.5, z, Math.max(w, d) * 0.78, rh, Math.max(w, d) * 0.78, Math.PI / 4).setPosition(x, base + h + rh * 0.5, z), roofC); addGeo(snowRoofs, coneG, mat4(x, base + h + rh * 0.5 + 0.1, z, Math.max(w, d) * 0.8, rh * 0.98, Math.max(w, d) * 0.8, Math.PI / 4), new THREE.Color(1, 1, 1), { shade: false }); } // 寄せ棟(ピラミッド型)
    else { const slate = new THREE.Color(rand() < 0.5 ? 0x6f7a8c : 0x7d9aa0); addGeo(roofs, boxG, mat4(x, base + h + 0.9, z, w + 0.5, 1.8, d + 0.5), slate); addGeo(snowRoofs, boxG, mat4(x, base + h + 1.85, z, w + 0.55, 0.16, d + 0.55), new THREE.Color(1, 1, 1), { shade: false }); // 屋根裏階(マンサード風の、平らな、暗い屋根)+屋根窓
      for (let i = 0; i < Math.max(1, Math.floor(w / 3.2)); i++) { const dx = x - w / 2 + (i + 0.5) * (w / Math.max(1, Math.floor(w / 3.2))); addGeo(trims, boxG, mat4(dx, base + h + 1.0, z + d / 2 + 0.28, 1.1, 1.1, 0.5), new THREE.Color(0xe9ddc4)); addGeo(trims, coneG, mat4(dx, base + h + 1.75, z + d / 2 + 0.3, 0.95, 0.5, 0.5, Math.PI / 4), roofC); } ridgeY = base + h + 1.8; }
    if (rand() < 0.65) addGeo(trims, boxG, mat4(x + (rand() - 0.5) * w * 0.6, ridgeY + 0.5, z - d * 0.2, 0.8, 2.0, 0.8), new THREE.Color(0xa15a44)); // 煙突
    if (rand() < 0.3) { const fl = Math.floor(rand() * Math.floor(h / TH)); const bx = x + (rand() - 0.5) * (w - 3); addGeo(trims, boxG, mat4(bx, base + 1.1 + fl * TH + 0.9, z + d / 2 + 0.5, 2.6, 0.18, 1.0), new THREE.Color(0xd9cdb2)); } // バルコニーの床板
    const style = rand() < 0.62 ? 0 : 1, gz = z + d / 2 + 0.03, gh = h - 0.1, gy = base + gh / 2 + 0.1, fl = Math.max(1, Math.floor(gh / TH)), hh = fl * TH, ox = Math.floor(rand() * 8) / 8, oy = Math.floor(rand() * 8) / 8;
    addPlane(glass[style], x, base + hh / 2 + 0.2, gz, w, hh, (pw, ph) => [0, pw / TW, 0, ph / TH]);
    addPlane(lit[style], x, base + hh / 2 + 0.2, gz + 0.02, w, hh, (pw, ph) => [ox, ox + pw / TW / 8, oy, oy + ph / TH / 8]);
    buildings.push({ cx: x, cz: z, w, h });
  }
  for (let k = 0; k < ROWS; k++) {
    const z = Z_NEAR - ROW_GAP * k; let x = -52 - rand() * 4;
    while (x < 52) { const w = 3.6 + rand() * 3.0, h = 7.6 + rand() * 4.2 + (k % 3) * 0.4, d = 5.5; house(x + w / 2, z - rand() * 1.2, w, h, d, k); x += w + 0.12 + rand() * 0.5; }
  }
  // 丘の上の、教会(細い尖塔と、身廊)
  { const z = Z_NEAR - ROW_GAP * 6, b = slopeY(z) - 2, stone = new THREE.Color(0xeadfc6), teal = new THREE.Color(0x6e9a8e), x = -9;
    addGeo(bodies, boxG, mat4(x, b + 6.2, z, 3.8, 12.4, 3.8), stone); addGeo(bodies, boxG, mat4(x - 6.4, b + 3.6, z + 0.5, 9.5, 7.2, 5), stone); addGeo(bodies, boxG, mat4(x, b + 13.5, z, 3.0, 2.2, 3.0), stone); // 塔・身廊・鐘楼
    addGeo(roofs, coneG, mat4(x, b + 18.1, z, 3.0, 6.4, 3.0, Math.PI / 4), teal); addGeo(roofs, prism(5.6), mat4(x - 6.4, b + 7.2, z + 0.5, 9.9, 2.8, 1, 0), new THREE.Color(0xb85a40));
    addGeo(trims, boxG, mat4(x, b + 21.8, z, 0.16, 1.5, 0.16), new THREE.Color(0xd8b24a)); addGeo(trims, boxG, mat4(x, b + 21.95, z, 0.8, 0.16, 0.16), new THREE.Color(0xd8b24a)); // 十字
    for (const dy of [3, 9]) addGeo(trims, boxG, mat4(x, b + dy + 1, z + 1.95, 0.7, 2.0, 0.1), new THREE.Color(0x5a4a40), { shade: false }); // 細い窓
    buildings.push({ cx: x, cz: z, w: 4.2, h: 15 }); }
  // 斜面(家の隙間・うしろに見える地面)と、木々
  { const NX = 40, NZ = 28, x0 = -110, x1 = 110, z0 = Z_NEAR + 6, z1 = -160, idx = (i, j) => [x0 + (x1 - x0) * (i / NX), z0 + (z1 - z0) * (j / NZ)];
    const gcol = (x, z) => { const t = 0.5 + 0.5 * Math.sin(x * 0.07 + z * 0.05), c = new THREE.Color(0x7d8a4a).lerp(new THREE.Color(0xa28b5a), t * 0.5); return c; };
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const [xa, za] = idx(i, j), [xb, zb] = idx(i + 1, j + 1), ya = slopeY(za) - 0.3 + Math.sin(xa * 0.2) * 0.4, yb = slopeY(zb) - 0.3 + Math.sin(xb * 0.2) * 0.4, c = gcol(xa, za);
      terrainA.pos.push(xa, ya, za, xb, ya, za, xb, yb, zb, xa, ya, za, xb, yb, zb, xa, yb, zb); for (let q = 0; q < 6; q++) terrainA.col.push(c.r, c.g, c.b); }
    for (let i = 0; i < 360; i++) { const z = Z_NEAR - 3 - rand() * ROW_GAP * ROWS, x = -70 + rand() * 140, r = 0.9 + rand() * 1.5; addGeo(trees, icoG, mat4(x, slopeY(z) + r * 0.8, z, r * 1.1, r, r * 1.1), new THREE.Color(pick(LEAVES)), { tint: 0.85 + rand() * 0.2 }); }
    for (let i = 0; i < 140; i++) { const z = Z_NEAR - ROW_GAP * ROWS - rand() * 40, x = -90 + rand() * 180, r = 2 + rand() * 3; addGeo(trees, icoG, mat4(x, slopeY(z) + r * 0.7, z, r * 1.4, r, r * 1.4), new THREE.Color(pick(LEAVES)), { tint: 0.8 + rand() * 0.2 }); } } // 街の奥の、丘の森
  const vcMat = (o = {}) => keep(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, ...o }));
  const bodyMat = vcMat(), roofMat = vcMat(), trimMat = vcMat(), treeMat = vcMat(), terrainMat = vcMat(), snowMat = vcMat({ transparent: true, opacity: 0 });
  const bodyMesh = toMesh(bodies, bodyMat, keep), roofMesh = toMesh(roofs, roofMat, keep), trimMesh = toMesh(trims, trimMat, keep), treeMesh = toMesh(trees, treeMat, keep), terrainMesh = toMesh(terrainA, terrainMat, keep), snowMesh = toMesh(snowRoofs, snowMat, keep, 2); snowMesh.visible = false;
  const glassMats = [0, 1].map((i) => keep(new THREE.MeshBasicMaterial({ map: glassTex[i], transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }))), litMats = [0, 1].map((i) => keep(new THREE.MeshBasicMaterial({ map: litTex[i], transparent: true, opacity: 0, depthWrite: false, fog: false, side: THREE.DoubleSide })));
  const glassMeshes = [0, 1].map((i) => toMesh(glass[i], glassMats[i], keep, 1)), litMeshes = [0, 1].map((i) => toMesh(lit[i], litMats[i], keep, 1));
  for (const m of [terrainMesh, bodyMesh, roofMesh, trimMesh, treeMesh, ...glassMeshes, ...litMeshes, snowMesh]) content.add(m);
  // ---- 遠くの丘の、シルエット(稜線)。街のうしろ ----
  const hillMats = [];
  for (const [z, hgt, seed2, k] of [[-158, 44, 3, 0.55], [-134, 32, 7, 0.8]]) {
    const m = keep(new THREE.MeshBasicMaterial({ color: 0x5a6a52, transparent: true, depthWrite: false, fog: false })); hillMats.push({ m, k });
    m.map = keep(canvasTex(1024, 128, (g, W, H) => { const r2 = mkRng(seed2); g.clearRect(0, 0, W, H); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, H);
      for (let x = 0; x <= W; x += 8) { const y = H * 0.5 + Math.sin(x * 0.011 + seed2) * H * 0.2 + Math.sin(x * 0.037 + seed2 * 2) * H * 0.08; g.lineTo(x, y); } g.lineTo(W, H); g.closePath(); g.fill();
      for (let x = 0; x < W; x += 6 + r2() * 8) { const yy = H * 0.5 + Math.sin(x * 0.011 + seed2) * H * 0.2 + Math.sin(x * 0.037 + seed2 * 2) * H * 0.08; g.beginPath(); g.arc(x, yy, 5 + r2() * 6, 0, Math.PI * 2); g.fill(); } }));
    const p = new THREE.Mesh(keep(new THREE.PlaneGeometry(520, hgt)), m); p.position.set(0, slopeY(z) + hgt / 2 - 6, z); content.add(p);
  }
  // ---- もや(空気遠近法): 列のあいだに、空の地平線の色の板を、重ねる。奥の列ほど、何枚も重なって、薄く、空へなじむ ----
  const hazeTex = keep(canvasTex(4, 128, (g, W, H) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }));
  const hazes = []; for (const [zi, a] of [[0.6, 0.09], [2.4, 0.11], [4.2, 0.13], [6.0, 0.15], [7.8, 0.17], [9.6, 0.19], [11.8, 0.22]]) { const z = Z_NEAR - ROW_GAP * zi + 1.2; const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(520, 70)), keep(new THREE.MeshBasicMaterial({ map: hazeTex, transparent: true, depthWrite: false, fog: false, opacity: a }))); m.position.set(0, slopeY(z) + 14, z); m.renderOrder = 0.5; content.add(m); hazes.push({ m, a }); }

  // ---- 窓の外の天気(ゲーム本編と同じ) ----
  const outside = { weather: 'clear', season: 'summer' };
  let cloudK = 0, rainK = 0, snowK = 0, snowCover = 0, paintedCloud = -1, lastCover = -1, hourNow = 16, flashT = -1, nextFlash = 5, flash = 0, starBase = 0, moonBase = 0, sunBase = 0, tmr = 0;
  const BOX = { x0: -12, x1: 10, y0: -10, y1: 14, z0: -34, z1: -2.6 }, NR = 420, NS = 320;
  const rainP = new Float32Array(NR * 3), snowP = new Float32Array(NS * 3);
  for (let i = 0; i < NR; i++) { rainP[i * 3] = BOX.x0 + rand() * (BOX.x1 - BOX.x0); rainP[i * 3 + 1] = BOX.y0 + rand() * (BOX.y1 - BOX.y0); rainP[i * 3 + 2] = BOX.z0 + rand() * (BOX.z1 - BOX.z0); }
  for (let i = 0; i < NS; i++) { snowP[i * 3] = BOX.x0 + rand() * (BOX.x1 - BOX.x0); snowP[i * 3 + 1] = BOX.y0 + rand() * (BOX.y1 - BOX.y0); snowP[i * 3 + 2] = BOX.z0 + rand() * (BOX.z1 - BOX.z0); }
  const rainGeo = keep(new THREE.BufferGeometry()), rainSeg = new Float32Array(NR * 6); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainSeg, 3)); rainGeo.setDrawRange(0, 0);
  const rainLines = new THREE.LineSegments(rainGeo, keep(new THREE.LineBasicMaterial({ color: 0xaec8e8, transparent: true, opacity: 0.5, depthWrite: false, fog: false }))); rainLines.frustumCulled = false; rainLines.visible = false; rainLines.renderOrder = 4; content.add(rainLines);
  const snowGeo = keep(new THREE.BufferGeometry()), snowPos = new Float32Array(NS * 3); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3)); snowGeo.setDrawRange(0, 0);
  const snowPts = new THREE.Points(snowGeo, keep(new THREE.PointsMaterial({ color: 0xffffff, size: 0.22, transparent: true, opacity: 0.9, depthWrite: false, fog: false }))); snowPts.frustumCulled = false; snowPts.visible = false; snowPts.renderOrder = 4; content.add(snowPts);
  function weatherTargets() { const w = outside.weather, s = outside.season; let cloud = w === 'drizzle' ? 0.55 : w === 'rain' ? 0.8 : w === 'storm' ? 1 : w === 'snow' ? 0.7 : 0; if (w === 'clear') { if (s === 'tsuyu') cloud = 0.35; else if (s === 'typhoon') cloud = 0.25; }
    return { cloud, rain: w === 'drizzle' ? 0.3 : w === 'rain' ? 0.7 : w === 'storm' ? 1 : 0, snow: w === 'snow' ? 0.85 : 0, cover: s === 'winter' || w === 'snow' ? 1 : 0 }; }
  let lastHourKey = -1, state = skyState(16);
  const grey = (a, k) => { const l = 0.3 * a[0] + 0.59 * a[1] + 0.11 * a[2], g = l * 0.92 + 8; return [a[0] + (g - a[0]) * k, a[1] + (g - a[1]) * k, a[2] + (g - a[2]) * k]; };
  function paintSky(s) { const k = cloudK * 0.7, g = sg.createLinearGradient(0, 0, 0, 128), css = (a) => { const c = grey(a, k); return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`; };
    g.addColorStop(0, css(s.top)); g.addColorStop(0.28, css(s.mid)); g.addColorStop(0.49, css(s.hor)); g.addColorStop(0.5, css(s.hor)); g.addColorStop(1, css(s.hor)); sg.fillStyle = g; sg.fillRect(0, 0, 4, 128); skyTex.needsUpdate = true; paintedCloud = cloudK; }
  const sunAlt = (h) => (h > 6 && h < 19 ? 70 * Math.sin((Math.PI * (h - 6)) / 13) : 0);
  function placeSun() { const alt = sunAlt(hourNow), vis = alt * 0.3, low = clampN((14 - alt) / 14); sun.position.set(-6 + (hourNow - 18) * 4, 4 + 86 * Math.tan((vis * Math.PI) / 180), -88); sun.material.color.setRGB(1, 1 - 0.38 * low, 1 - 0.7 * low); sun.scale.setScalar(1 + 0.7 * low); }
  const tintC = new THREE.Color(), horC = new THREE.Color();
  function applyState(s) {
    state = s; paintSky(s); placeSun(); const nt = s.night, m = 1 - 0.7 * Math.pow(nt, 0.85); horC.copy(c3(s.hor)); tintC.setRGB(1, 1, 1).lerp(horC, 0.33).multiplyScalar(m);
    bodyMat.color.copy(tintC); roofMat.color.copy(tintC); trimMat.color.copy(tintC); terrainMat.color.copy(tintC).multiplyScalar(0.92); treeMat.color.copy(tintC).multiplyScalar(0.9); snowMat.color.copy(tintC);
    for (const g of glassMats) g.color.setRGB(1, 1, 1).multiplyScalar(0.55 + 0.45 * (1 - nt)); for (const l of litMats) l.opacity = Math.pow(nt, 0.7);
    for (const h of hillMats) { _c.copy(horC).multiplyScalar(0.55 + 0.25 * (1 - nt)).lerp(c3(s.mid), 0.2 + 0.4 * h.k); h.m.color.copy(_c).multiplyScalar(m * 0.8 + 0.2); }
    for (const z of hazes) { z.m.material.color.copy(horC); z.m.material.opacity = z.a * (0.85 + 0.5 * cloudK); } // 夜も、地平線の色(暗い青)の、もや → 奥の街が、夜空へしずむ
    starBase = Math.max(0, (nt - 0.55) / 0.45); moonBase = nt > 0.5 ? clampN((nt - 0.5) / 0.4) : 0; sunBase = sunAlt(hourNow) > 0 ? clampN((0.8 - nt) / 0.3) : 0;
    for (const c of clouds) c.material.color.setRGB(1, 1, 1).lerp(horC, 0.3).multiplyScalar(0.4 + 0.6 * (1 - nt));
  }
  function applyCloud() { starMat.opacity = starBase * (1 - cloudK * 0.9); moon.visible = moonBase > 0.01; moon.material.opacity = moonBase * (1 - cloudK * 0.85); sun.visible = sunBase > 0.01; sun.material.opacity = sunBase * (1 - cloudK * 0.95); for (const c of clouds) c.material.opacity = (0.75 - 0.4 * state.night) * (1 - 0.3 * cloudK); }
  return {
    root, content, buildings, signs: [], train: new THREE.Group(), get state() { return state; },
    setOutside(o) { if (!o) return; if (typeof o.weather === 'string') outside.weather = o.weather; if (typeof o.season === 'string') outside.season = o.season; },
    weatherState() { return { cloud: cloudK, rain: rainK, snow: snowK, cover: snowCover, flash }; },
    sunInfo() { return { power: smooth(15, 17.2, hourNow) * (1 - smooth(18.5, 19.3, hourNow)) * (1 - cloudK * 0.92), alt: sunAlt(hourNow), flash, cloud: cloudK, hour: hourNow }; },
    visibleCount() { return content.visible ? buildings.length : 0; },
    update(t, dt, date, camera) {
      const hour = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600, key = Math.floor(hour * 240);
      hourNow = hour; if (key !== lastHourKey) { lastHourKey = key; applyState(skyState(hour)); }
      let lookingOut = true; if (camera) { camera.getWorldDirection(_dir); lookingOut = _dir.z < 0.25; } content.visible = lookingOut; // 部屋の中を見ている時は、描かない(root の見える・見えないは、部屋が決める。編集画面では、隠す)
      const tg = weatherTargets(), kk = Math.min(1, dt * 0.35);
      cloudK += (tg.cloud - cloudK) * kk; rainK += (tg.rain - rainK) * Math.min(1, dt * 0.5); snowK += (tg.snow - snowK) * Math.min(1, dt * 0.5); snowCover += Math.sign(tg.cover - snowCover) * Math.min(Math.abs(tg.cover - snowCover), dt * 0.08);
      if (Math.abs(cloudK - paintedCloud) > 0.02) { paintSky(state); for (const z of hazes) z.m.material.opacity = z.a * (0.85 + 0.5 * cloudK); } applyCloud();
      tmr += dt; for (let i = 0; i < clouds.length; i++) { clouds[i].position.x += dt * (0.25 + i * 0.05); if (clouds[i].position.x > 110) clouds[i].position.x = -110; }
      if (outside.weather === 'storm') { nextFlash -= dt; if (nextFlash <= 0 && flashT < 0) { flashT = 0; nextFlash = 3 + rand() * 9; } } else if (flashT < 0) nextFlash = 2 + rand() * 4;
      if (flashT >= 0) { flashT += dt; const e = flashT; flash = e < 0.08 ? 1 : e < 0.14 ? 0.15 : e < 0.24 ? 0.9 : e < 0.5 ? 0.9 * (1 - (e - 0.24) / 0.26) : 0; if (e > 0.5) { flashT = -1; flash = 0; } } else flash = 0;
      dome.material.color.setScalar(1 + 0.8 * flash);
      if (lookingOut) {
        const wind = outside.weather === 'storm' ? 0.35 : 0.12;
        rainLines.visible = rainK > 0.01; if (rainLines.visible) { const n = Math.min(NR, Math.floor(NR * rainK)), v = 16 + 6 * rainK, len = 0.9; for (let i = 0; i < n; i++) { let x = rainP[i * 3], y = rainP[i * 3 + 1] - v * dt, z = rainP[i * 3 + 2]; x += wind * v * dt; if (y < BOX.y0 || x > BOX.x1) { y = BOX.y1 + rand() * 2; x = BOX.x0 + rand() * (BOX.x1 - BOX.x0); } rainP[i * 3] = x; rainP[i * 3 + 1] = y; rainP[i * 3 + 2] = z; rainSeg[i * 6] = x; rainSeg[i * 6 + 1] = y; rainSeg[i * 6 + 2] = z; rainSeg[i * 6 + 3] = x - wind * len; rainSeg[i * 6 + 4] = y + len; rainSeg[i * 6 + 5] = z; } rainGeo.setDrawRange(0, n * 2); rainGeo.attributes.position.needsUpdate = true; }
        snowPts.visible = snowK > 0.01; if (snowPts.visible) { const n = Math.min(NS, Math.floor((NS * snowK) / 0.85)); for (let i = 0; i < n; i++) { let x = snowP[i * 3] + (Math.sin(t * 0.7 + i) * 0.5 + wind) * dt, y = snowP[i * 3 + 1] - 1.3 * dt, z = snowP[i * 3 + 2]; if (y < BOX.y0 || x > BOX.x1 || x < BOX.x0) { y = BOX.y1 + rand() * 2; x = BOX.x0 + rand() * (BOX.x1 - BOX.x0); } snowP[i * 3] = x; snowP[i * 3 + 1] = y; snowPos[i * 3] = x; snowPos[i * 3 + 1] = y; snowPos[i * 3 + 2] = z; } snowGeo.setDrawRange(0, n); snowGeo.attributes.position.needsUpdate = true; }
        if (Math.abs(snowCover - lastCover) > 0.004) { lastCover = snowCover; snowMesh.visible = snowCover > 0.03; snowMat.opacity = Math.min(1, snowCover * 1.1); }
      }
    },
    forceHour(h) { hourNow = h; lastHourKey = -1; applyState(skyState(h)); applyCloud(); },
    trainState() { return { on: false, x: 0, kind: 'none', speed: 0, pitch: 1, cars: 0, dir: 1 }; },
    trainKinds: [], pickTrainForTest() { return 'none'; }, forceTrain() { /* 景色Bには、電車は無い */ },
  };
}
