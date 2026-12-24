import { renderPortrait } from '../portrait-render.js';
// title-book.js (v1.138) — タイトル画面の「洋書の絵本」(3D)。
//   設定: これは、My Room の雪だるまが遊んでいるゲーム(劇中劇)。机の上の、古い洋書の絵本が、ゲームのタイトル。
//   ・閉じた本: 濃紺の革の表紙。題名・ふちの二重線・角の唐草・星の飾りは、本物の3Dの金のレリーフ(輪郭を押し出して、面取りをした立体。金属のつや)。
//   ・表紙の中央は、「液晶モニターに映る3D映像」: 夜空・雪・眠る雪だるま・ドールハウス・星の松明を、小さな3Dシーンとして、低解像度(ドット風)で描き、表紙の窓に、映像として貼る。
//     絵は2Dのように見えるが、中身は3Dで、動いている(雪はこの映像の中だけで降る。雪だるまは、寝返りをうち、ときどき、起きて、座って、うとうとする)。
//   ・表紙(本のどこでも)を、クリックしても、「Start」へ進める。
//   ・「Start」で、本が開く(表紙が背を軸にめくれて、真上から見る)。開いた右のページが目次、左のページは見返し。
//   ・設定は、もう1ページ、めくった先(左も右も、羊皮紙のページ)に書かれる。ページは、3Dで、曲がりながら、めくれる(setFlipped)。
//   ・描画は、main game と同じ解像度(高さ 270 ピクセルの低解像度を、ドット風に拡大)。専用の描画器。タイトルが見えていない間は、描かない。
//   ・ページの上の文字(目次・ボタン)は、HTML。3Dの本のページの位置を、画面に投影して、CSS変数(--bk-*)で、HTMLの置き場所を合わせる。
import * as THREE from 'three';
import { createSnowmanCharacter } from './snowman.js';
import { createStarTorchMesh, tickStarTorch } from './star-torch.js';
import { createDollhouse } from './dollhouse-box.js';

const SRGB = THREE.SRGBColorSpace;
const BUF_H = 270; // main game の解像度(高さ)
const W = 3.0, H = 4.0, BT = 0.07, PT = 0.46, OV = 0.07; // ページの幅・高さ・表紙の厚み・ページ束の厚み・表紙のはみ出し
const COVER_W = W + OV * 2 + 0.02, COVER_H = H + OV * 2; // 表紙の板
const SPINE_X = -W / 2 - 0.05; // 背(ちょうつがい)の x
const CV_PX = [384, 504]; // 表紙の設計寸法(ピクセル)。窓・文字・飾りの位置は、この寸法で決める
const WIN = { x: 30, y: 206, w: 324, h: 232 }; // 表紙の「映像の窓」
const RELIEF_SCALE = 3; // 金のレリーフの元になる絵の、細かさ(設計寸法の何倍か)
const mkRng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth01 = (k) => { k = clamp01(k); return k * k * (3 - 2 * k); };
const SERIF = '"Palatino Linotype", Palatino, "Book Antiqua", "Hoefler Text", Georgia, "Times New Roman", serif';

function canvasTex(w, h, draw, { nearest = false, repeat = false } = {}) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = SRGB; t.anisotropy = 4;
  if (nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  return t;
}
function sparkle(g, x, y, r, col = '#fff') { // 4つの尖った、きらめきの星
  g.fillStyle = col; g.beginPath(); g.moveTo(x, y - r); g.quadraticCurveTo(x + r * 0.12, y - r * 0.12, x + r, y); g.quadraticCurveTo(x + r * 0.12, y + r * 0.12, x, y + r); g.quadraticCurveTo(x - r * 0.12, y + r * 0.12, x - r, y); g.quadraticCurveTo(x - r * 0.12, y - r * 0.12, x, y - r); g.fill();
}
function curl(g, x, y, dx, dy, s) { // 角の、唐草(巻き)の飾り
  g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + dx * 18 * s, y + dy * 2 * s, x + dx * 26 * s, y + dy * 20 * s, x + dx * 12 * s, y + dy * 24 * s); g.bezierCurveTo(x + dx * 4 * s, y + dy * 26 * s, x + dx * 4 * s, y + dy * 14 * s, x + dx * 12 * s, y + dy * 14 * s); g.stroke();
}

// ====================================================================================================
// 3Dのレリーフ(題名・飾り線)。白黒の「型」の絵を、輪郭にたどって、多角形にし、押し出して、面取りをする。型は、形の元データで、貼る絵ではない。
//   (3D用のフォントファイルは、同梱していないので、システムの書体の文字の輪郭を、ここで、読み取る。)
// ====================================================================================================
function paintReliefMask(g, W2, H2) { // 設計寸法(384×504)の座標で描く。g には、RELIEF_SCALE の拡大が、かかっている
  g.fillStyle = '#000'; g.fillRect(0, 0, W2, H2); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.lineCap = 'round';
  g.lineWidth = 3.2; g.strokeRect(14, 14, W2 - 28, H2 - 28); g.lineWidth = 1.6; g.strokeRect(21, 21, W2 - 42, H2 - 42); // 二重のふち
  g.lineWidth = 2.2; for (const [x, y, dx, dy] of [[28, 28, 1, 1], [W2 - 28, 28, -1, 1], [28, H2 - 28, 1, -1], [W2 - 28, H2 - 28, -1, -1]]) { curl(g, x, y, dx, dy, 1.15); sparkle(g, x + dx * 30, y + dy * 30, 7); }
  g.textAlign = 'center'; g.textBaseline = 'middle'; // 題名
  const line = (txt, y, size, spacing) => { g.font = `bold ${size}px ${SERIF}`; if ('letterSpacing' in g) g.letterSpacing = `${spacing}px`; g.fillText(txt, W2 / 2, y); if ('letterSpacing' in g) g.letterSpacing = '0px'; };
  line('THE', 64, 28, 6); line('SNOWMAN', 110, 52, 1); line('OF THE STARS', 158, 33, 2);
  g.lineWidth = 2; g.beginPath(); g.moveTo(70, 186); g.lineTo(W2 / 2 - 14, 186); g.moveTo(W2 / 2 + 14, 186); g.lineTo(W2 - 70, 186); g.stroke(); sparkle(g, W2 / 2, 186, 9);
  g.lineWidth = 3.4; g.beginPath(); if (g.roundRect) g.roundRect(WIN.x - 3, WIN.y - 3, WIN.w + 6, WIN.h + 6, 11); else g.rect(WIN.x - 3, WIN.y - 3, WIN.w + 6, WIN.h + 6); g.stroke(); // 映像の窓の、金の枠
  g.lineWidth = 2; g.beginPath(); g.moveTo(60, H2 - 44); g.bezierCurveTo(W2 * 0.3, H2 - 64, W2 * 0.4, H2 - 30, W2 / 2 - 16, H2 - 44); g.moveTo(W2 - 60, H2 - 44); g.bezierCurveTo(W2 * 0.7, H2 - 64, W2 * 0.6, H2 - 30, W2 / 2 + 16, H2 - 44); g.stroke(); sparkle(g, W2 / 2, H2 - 44, 12); // 下の飾り
}
/** 0〜1 の濃さの格子(w×h)から、しきい値 thr の等高線(閉じた折れ線)を、取り出す(マーチングスクエア)。点は、格子の座標。 */
function traceLoops(val, w, h, thr = 0.5) {
  const pts = new Map(), segs = [], key = (h_, i, j) => (j * w + i) * 2 + (h_ ? 0 : 1);
  const pt = (h_, i, j, va, vb) => { const k = key(h_, i, j); if (!pts.has(k)) { const t = (thr - va) / (vb - va || 1e-6); pts.set(k, h_ ? [i + t, j] : [i, j + t]); } return k; };
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
    const a = val[j * w + i], b = val[j * w + i + 1], c = val[(j + 1) * w + i + 1], d = val[(j + 1) * w + i];
    const idx = (a >= thr ? 8 : 0) | (b >= thr ? 4 : 0) | (c >= thr ? 2 : 0) | (d >= thr ? 1 : 0); if (idx === 0 || idx === 15) continue;
    const T = () => pt(true, i, j, a, b), R = () => pt(false, i + 1, j, b, c), B = () => pt(true, i, j + 1, d, c), L = () => pt(false, i, j, a, d), mid = (a + b + c + d) / 4 >= thr;
    switch (idx) {
      case 1: case 14: segs.push([L(), B()]); break; case 2: case 13: segs.push([B(), R()]); break; case 3: case 12: segs.push([L(), R()]); break;
      case 4: case 11: segs.push([T(), R()]); break; case 6: case 9: segs.push([T(), B()]); break; case 7: case 8: segs.push([T(), L()]); break;
      case 5: if (mid) segs.push([T(), L()], [B(), R()]); else segs.push([T(), R()], [L(), B()]); break;
      case 10: if (mid) segs.push([T(), R()], [L(), B()]); else segs.push([T(), L()], [B(), R()]); break;
      default: break;
    }
  }
  const adj = new Map(); segs.forEach((s, n) => { for (const k of s) { if (!adj.has(k)) adj.set(k, []); adj.get(k).push(n); } });
  const used = new Uint8Array(segs.length), loops = [];
  for (let n = 0; n < segs.length; n++) {
    if (used[n]) continue; used[n] = 1; const loop = [segs[n][0]]; let cur = segs[n][1], guard = 0;
    while (guard++ < 400000) { loop.push(cur); const next = (adj.get(cur) || []).find((m) => !used[m]); if (next === undefined) break; used[next] = 1; const s = segs[next]; cur = s[0] === cur ? s[1] : s[0]; }
    if (loop.length > 8) loops.push(loop.map((k) => pts.get(k)));
  }
  return loops;
}
function simplify(poly, eps) { // 閉じた折れ線の、点を減らす(Douglas–Peucker)。最も離れた2点で、2つに分けて、それぞれ、簡略化。
  const n = poly.length; if (n < 8) return poly; let ia = 0, ib = 0, best = -1;
  for (let i = 1; i < n; i++) { const d = (poly[i][0] - poly[0][0]) ** 2 + (poly[i][1] - poly[0][1]) ** 2; if (d > best) { best = d; ib = i; } }
  const dp = (pts) => { if (pts.length < 3) return pts; const a = pts[0], b = pts[pts.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1e-9; let md = 0, mi = 0;
    for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((pts[i][0] - a[0]) * dy - (pts[i][1] - a[1]) * dx) / len; if (d > md) { md = d; mi = i; } }
    if (md <= eps) return [a, b]; const l = dp(pts.slice(0, mi + 1)), r = dp(pts.slice(mi)); return l.slice(0, -1).concat(r); };
  const p1 = poly.slice(ia, ib + 1), p2 = poly.slice(ib).concat([poly[ia]]); return dp(p1).slice(0, -1).concat(dp(p2).slice(0, -1));
}
const area = (p) => { let s = 0; for (let i = 0, n = p.length; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
/** 輪郭の群を、「外側+穴」の形(Shape)にまとめる。奥行きの浅いレリーフ用 */
function loopsToShapes(loops, toX, toY) {
  const items = loops.map((p) => ({ p, a: Math.abs(area(p)), depth: 0, parent: -1 })).filter((o) => o.a > 2); items.sort((u, v) => v.a - u.a);
  for (let i = 0; i < items.length; i++) { let par = -1, depth = 0; for (let j = 0; j < i; j++) { const q = items[j]; if (q.a > items[i].a && inside(q.p, items[i].p[0][0], items[i].p[0][1])) { depth++; par = j; } } items[i].depth = depth; items[i].parent = par; }
  const shapes = new Map();
  items.forEach((o, i) => { if (o.depth % 2 === 0) { const s = new THREE.Shape(o.p.map(([x, y]) => new THREE.Vector2(toX(x), toY(y)))); shapes.set(i, s); } });
  items.forEach((o, i) => { if (o.depth % 2 === 1) { let par = o.parent; while (par >= 0 && !shapes.has(par)) par = items[par].parent; if (par >= 0) shapes.get(par).holes.push(new THREE.Path(o.p.map(([x, y]) => new THREE.Vector2(toX(x), toY(y))))); } });
  return [...shapes.values()];
}
function buildRelief() { // 金のレリーフの形(表紙の板の、上の面に立つ)。表紙の中心が原点・上方向が +y・奥行き方向が z
  const S = RELIEF_SCALE, mw = CV_PX[0] * S, mh = CV_PX[1] * S, cv = document.createElement('canvas'); cv.width = mw; cv.height = mh; const g = cv.getContext('2d'); g.scale(S, S); paintReliefMask(g, CV_PX[0], CV_PX[1]);
  const px = g.getImageData(0, 0, mw, mh).data, val = new Float32Array(mw * mh); for (let i = 0; i < mw * mh; i++) val[i] = px[i * 4] / 255;
  const loops = traceLoops(val, mw, mh, 0.5).map((p) => simplify(p, 0.55));
  const shapes = loopsToShapes(loops, (x) => (x / mw - 0.5) * COVER_W, (y) => (0.5 - y / mh) * COVER_H); // 形の y = -(奥行き z)
  const geo = new THREE.ExtrudeGeometry(shapes, { depth: 0.026, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.011, bevelOffset: -0.011, bevelSegments: 3, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2); // 形の +z(押し出し)→ +y(上)。形の y → -z
  return geo;
}
/** 表紙の革(上の面)。題名・飾りは、ここには描かない(金のレリーフが、3Dで立つ)。 */
function paintLeather(g, W2, H2) {
  const r = mkRng(11); g.fillStyle = '#1b2257'; g.fillRect(0, 0, W2, H2);
  for (let i = 0; i < 5200; i++) { const x = r() * W2, y = r() * H2, v = r(); g.fillStyle = v < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,10,0.10)'; g.fillRect(x, y, 1 + r() * 2, 1 + r() * 2); }
  const edge = g.createLinearGradient(0, 0, W2, 0); edge.addColorStop(0, 'rgba(0,0,0,0.38)'); edge.addColorStop(0.05, 'rgba(0,0,0,0)'); edge.addColorStop(0.97, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,0.3)'); g.fillStyle = edge; g.fillRect(0, 0, W2, H2);
  g.strokeStyle = 'rgba(0,0,10,0.45)'; g.lineWidth = 3; g.strokeRect(11, 11, W2 - 22, H2 - 22); // ふちの、革の、へこみ(影)
  g.fillStyle = 'rgba(0,0,10,0.55)'; g.fillRect(WIN.x - 5, WIN.y - 5, WIN.w + 10, WIN.h + 10); // 窓の、まわりの、くぼみ
}
function paintPage(g, W2, H2) {
  const r = mkRng(31); g.fillStyle = '#efe0bd'; g.fillRect(0, 0, W2, H2);
  for (let i = 0; i < 3200; i++) { g.fillStyle = r() < 0.5 ? 'rgba(120,80,30,0.05)' : 'rgba(255,255,255,0.08)'; g.fillRect(r() * W2, r() * H2, 1 + r() * 3, 1); }
  const v = g.createRadialGradient(W2 / 2, H2 / 2, W2 * 0.25, W2 / 2, H2 / 2, W2 * 0.8); v.addColorStop(0, 'rgba(255,240,200,0)'); v.addColorStop(1, 'rgba(120,80,30,0.32)'); g.fillStyle = v; g.fillRect(0, 0, W2, H2);
  const gut = g.createLinearGradient(0, 0, W2 * 0.18, 0); gut.addColorStop(0, 'rgba(60,35,10,0.5)'); gut.addColorStop(1, 'rgba(60,35,10,0)'); g.fillStyle = gut; g.fillRect(0, 0, W2 * 0.18, H2);
  g.strokeStyle = 'rgba(120,80,30,0.55)'; g.lineWidth = 2; g.strokeRect(18, 18, W2 - 36, H2 - 36); g.lineWidth = 1; g.strokeRect(24, 24, W2 - 48, H2 - 48);
}
function paintEndpaper(g, W2, H2) {
  const r = mkRng(41); g.fillStyle = '#1d2459'; g.fillRect(0, 0, W2, H2);
  for (let i = 0; i < 2400; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,12,0.12)'; g.fillRect(r() * W2, r() * H2, 2, 2); }
  for (let y = 24; y < H2; y += 44) for (let x = ((y / 44) % 2 ? 20 : 42); x < W2; x += 44) sparkle(g, x, y, 5, 'rgba(240,200,90,0.8)');
  g.strokeStyle = 'rgba(240,200,90,0.75)'; g.lineWidth = 3; g.strokeRect(14, 14, W2 - 28, H2 - 28);
}
function paintEdge(g, W2, H2) { g.fillStyle = '#f0e4c6'; g.fillRect(0, 0, W2, H2); for (let y = 0; y < H2; y += 3) { g.fillStyle = y % 6 ? 'rgba(150,110,60,0.35)' : 'rgba(255,255,255,0.35)'; g.fillRect(0, y, W2, 1); } }

// ====================================================================================================
// 表紙の「液晶モニター」の中の、3Dシーン(夜空・雪・眠る雪だるま・ドールハウス・星の松明)
// ====================================================================================================
export function buildScreenWorld(rand) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x141846);
  const cam = new THREE.PerspectiveCamera(33, WIN.w / WIN.h, 0.1, 80); cam.position.set(0, 1.3, 4.0); cam.lookAt(0, 0.5, 0);
  scene.add(new THREE.AmbientLight(0x7886cc, 1.05)); const moonL = new THREE.DirectionalLight(0xb9c6ff, 0.95); moonL.position.set(-3, 5, 3); scene.add(moonL);
  const warm = new THREE.DirectionalLight(0xffd8a0, 0.35); warm.position.set(3, 2, 4); scene.add(warm);
  // 空: 縦に色が変わる大きな球(頂点の色)+ 星(3Dの点)+ 天の川(細かい星の帯)+ 月
  const skyG = new THREE.SphereGeometry(30, 20, 14), col = []; const top = new THREE.Color(0x0b0f3a), mid = new THREE.Color(0x2f2a78), low = new THREE.Color(0x6a4a96);
  for (let i = 0; i < skyG.attributes.position.count; i++) { const y = skyG.attributes.position.getY(i) / 30, k = clamp01((y + 0.05) / 0.9), c = k > 0.5 ? mid.clone().lerp(top, (k - 0.5) * 2) : low.clone().lerp(mid, k * 2); col.push(c.r, c.g, c.b); }
  skyG.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); scene.add(new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false })));
  const NSTAR = 420, sp = new Float32Array(NSTAR * 3), scol = new Float32Array(NSTAR * 3);
  for (let i = 0; i < NSTAR; i++) { let x, y, z; if (i < 130) { const u = (rand() - 0.5) * 2.6, v = (rand() - 0.5) * 0.45, a = -0.5; x = u * Math.cos(a) - v * Math.sin(a); y = u * Math.sin(a) + v * Math.cos(a); x *= 9; y = 3.2 + y * 6.5 + 1.2; z = -12; } else { const az = (rand() - 0.5) * 2.2, el = 0.12 + rand() * 0.6; x = Math.sin(az) * Math.cos(el) * 14; y = Math.sin(el) * 14; z = -Math.cos(az) * Math.cos(el) * 14; }
    sp[i * 3] = x; sp[i * 3 + 1] = y; sp[i * 3 + 2] = z; const c = new THREE.Color(i < 130 ? 0xc9c0ff : 0xfff0c8).multiplyScalar(i < 130 ? 0.55 : 0.55 + rand() * 0.6); scol[i * 3] = c.r; scol[i * 3 + 1] = c.g; scol[i * 3 + 2] = c.b; }
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3)); starGeo.setAttribute('color', new THREE.BufferAttribute(scol, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false })); scene.add(stars);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), new THREE.MeshBasicMaterial({ color: 0xfff3c4 })); moon.position.set(-2.1, 2.55, -6); scene.add(moon);
  const moonCut = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 10), new THREE.MeshBasicMaterial({ color: 0x1b1f5a })); moonCut.position.set(-1.95, 2.62, -5.8); scene.add(moonCut); // 三日月
  // 遠くの丘と、森(シルエット)
  const hillMat = new THREE.MeshLambertMaterial({ color: 0x2a3a78 }), hillMat2 = new THREE.MeshLambertMaterial({ color: 0x1f2c62 });
  for (const [x, z, s, m] of [[-3.2, -3.6, 2.4, hillMat], [0.8, -4.2, 3.2, hillMat2], [3.6, -3.4, 2.2, hillMat], [-0.8, -3.0, 1.5, hillMat2]]) { const h = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), m); h.scale.set(s * 1.5, s * 0.55, s * 0.7); h.position.set(x, -0.1, z); scene.add(h); }
  const pineMat = new THREE.MeshLambertMaterial({ color: 0x2f6a58 }), pineDark = new THREE.MeshLambertMaterial({ color: 0x244f46 }), capMat = new THREE.MeshLambertMaterial({ color: 0xf6f9ff, emissive: 0x20283a }), trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a3b22 });
  function pine(x, z, s, dark) { const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const r = (0.36 - i * 0.07) * s, y = 0.28 * s + i * 0.22 * s; const c = new THREE.Mesh(new THREE.ConeGeometry(r, 0.36 * s, 7), (i + (dark ? 1 : 0)) % 2 ? pineDark : pineMat); c.position.y = y; g.add(c); const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.8, 0.17 * s, 7), capMat); cap.position.y = y + 0.1 * s; g.add(cap); }
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * s, 0.05 * s, 0.22 * s, 5), trunkMat); t.position.y = 0.1 * s; g.add(t); g.position.set(x, 0, z); scene.add(g); return g; }
  for (let i = 0; i < 16; i++) pine(-4.2 + i * 0.55 + rand() * 0.3, -2.6 - rand() * 1.2, 0.5 + rand() * 0.4, true); // 遠い、森
  // 雪の地面
  const snowMat = new THREE.MeshLambertMaterial({ color: 0xb4c4e8, emissive: 0x101830 });
  const ground = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.3, 28), snowMat); ground.scale.set(1, 1, 0.78); ground.position.y = -0.15; scene.add(ground);
  for (const [x, z, s] of [[-1.5, 0.5, 0.3], [1.5, 0.7, 0.34], [0.2, 1.1, 0.26], [-0.6, 0.0, 0.22], [1.0, -0.3, 0.2], [-2.2, -0.3, 0.3]]) { const m = new THREE.Mesh(new THREE.SphereGeometry(s, 10, 6), snowMat); m.scale.y = 0.42; m.position.set(x, 0.02, z); scene.add(m); }
  pine(-1.65, -0.35, 1.25); pine(-1.2, -0.7, 0.95); pine(1.75, -0.45, 1.2); pine(2.15, -0.1, 0.8); pine(-0.35, -0.95, 0.75); pine(0.5, -1.0, 0.65);
  const dh = createDollhouse(); dh.setGlow(true); dh.setNight(true); dh.group.scale.setScalar(0.44); dh.group.position.set(0.95, 0, -0.15); dh.group.rotation.y = -0.22; scene.add(dh.group); // ドールハウス(柵は、無い)
  const torch = createStarTorchMesh({ glow: true, sparkles: true }); torch.scale.setScalar(0.62); torch.position.set(-1.05, 0, 0.5); scene.add(torch); // 星の松明
  const torchLight = new THREE.PointLight(0xffe0a0, 1.15, 3.6, 1.7); torchLight.position.set(-1.05, 0.7, 0.65); scene.add(torchLight);
  const snowman = createSnowmanCharacter(0.44); snowman.group.position.set(-0.15, 0.02, 0.55); snowman.group.rotation.y = -0.3; scene.add(snowman.group); // 眠る雪だるま
  // 流れ星(3Dの細長い光)
  const streakTex = canvasTex(128, 16, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, 'rgba(255,240,180,0)'); gr.addColorStop(0.8, 'rgba(255,240,180,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, 2); g.lineTo(w, h - 2); g.closePath(); g.fill(); });
  const shoot = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.12), new THREE.MeshBasicMaterial({ map: streakTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); shoot.position.set(0, 2, -4); scene.add(shoot);
  // 降る雪(映像の中だけ)
  const NS = 300, snp = new Float32Array(NS * 3), snv = new Float32Array(NS);
  const box = { x: 4.2, y0: -0.1, y1: 3.8, z0: -3.5, z1: 3.0 };
  for (let i = 0; i < NS; i++) { snp[i * 3] = (rand() - 0.5) * 2 * box.x; snp[i * 3 + 1] = box.y0 + rand() * (box.y1 - box.y0); snp[i * 3 + 2] = box.z0 + rand() * (box.z1 - box.z0); snv[i] = 0.25 + rand() * 0.45; }
  const snGeo = new THREE.BufferGeometry(); snGeo.setAttribute('position', new THREE.BufferAttribute(snp, 3));
  const snowPts = new THREE.Points(snGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.95, depthWrite: false })); snowPts.frustumCulled = false; scene.add(snowPts);
  // 雪だるまの、眠りの周期
  const S = { name: 'sleep', t: 0, hold: 7, side: 1, roll: 0.9, rolls: 2, lie: 1, sit: 0, yawn: 0, eyes: 1, drowsy: 0 };
  const to = (cur, tgt, dt, rate) => cur + (tgt - cur) * (1 - Math.exp(-rate * dt));
  function stepSnowman(dt, t) {
    S.t += dt;
    switch (S.name) {
      case 'sleep': S.lie = to(S.lie, 1, dt, 4); S.sit = to(S.sit, 0, dt, 4); S.eyes = to(S.eyes, 1, dt, 5); S.drowsy = to(S.drowsy, 0, dt, 3); S.yawn = to(S.yawn, 0, dt, 4);
        if (S.t > S.hold) { S.t = 0; if (S.rolls > 0) { S.name = 'roll'; S.rolls--; } else { S.name = 'wake'; S.rolls = 2; } } break;
      case 'roll': { const k = smooth01(S.t / 1.7); const from = S.side * 0.9, goal = -S.side * 0.9; S.roll = lerp(from, goal, k); S.lie = 1 + 0.0 * k; S.eyes = to(S.eyes, 0.55, dt, 6); // 寝返り: ほんの少し、目が、開きかける
        if (S.t > 1.7) { S.side = -S.side; S.name = 'sleep'; S.t = 0; S.hold = 6 + rand() * 5; } break; }
      case 'wake': { // あくび → 目が開く → 起き上がって座る
        const y = Math.sin(clamp01(S.t / 2.6) * Math.PI); S.yawn = y; S.eyes = S.t < 1.0 ? 1 - smooth01(S.t / 1.0) * 0.1 : 1 - 0.9 * smooth01((S.t - 1.0) / 0.8); S.roll = to(S.roll, 0, dt, 3);
        if (S.t > 1.6) { const k = smooth01((S.t - 1.6) / 1.8); S.lie = 1 - k; S.sit = k; } if (S.t > 3.6) { S.name = 'doze'; S.t = 0; S.hold = 11 + rand() * 4; } break; }
      case 'doze': S.lie = to(S.lie, 0, dt, 6); S.sit = to(S.sit, 1, dt, 6); S.drowsy = to(S.drowsy, 1, dt, 3); S.yawn = to(S.yawn, 0, dt, 3);
        { const nod = Math.sin(S.t * 0.9) * 0.5 + 0.5; S.eyes = clamp01(0.35 + 0.65 * Math.pow(nod, 0.6)); if (S.t > 4.5 && S.t < 5.6) S.eyes = 0.1 + 0.7 * (1 - Math.abs(Math.sin((S.t - 4.5) * Math.PI / 1.1))); } // 一瞬、はっと、目が開く
        if (S.t > S.hold) { S.name = 'lie'; S.t = 0; } break;
      case 'lie': { const k = smooth01(S.t / 2.4); S.sit = 1 - k; S.lie = k; S.eyes = to(S.eyes, 1, dt, 3); S.drowsy = to(S.drowsy, 0, dt, 2); S.roll = 0.9 * S.side; if (S.t > 2.8) { S.name = 'sleep'; S.t = 0; S.hold = 8 + rand() * 4; } break; }
      default: break;
    }
    snowman.group.position.set(-0.15, 0.02, 0.55); // update が、持ち上げを、足すので、毎コマ、戻す
    snowman.setEmote({ sit: S.sit, lie: S.lie, roll: S.roll, yawn: S.yawn, eyesClosed: S.eyes, drowsy: S.drowsy, breath: 1, breathPhase: t * 1.05, sleeping: S.name === 'sleep' || S.name === 'roll' }); snowman.update(dt, t);
  }
  let shootT = 3;
  return {
    scene, cam, dh, torch, snowman, state: S,
    update(dt, t) {
      stepSnowman(dt, t); tickStarTorch(torch, t); torchLight.intensity = 1.1 + Math.sin(t * 1.7) * 0.12; dh.update(dt);
      stars.material.opacity = 0.8 + Math.sin(t * 2.1) * 0.12;
      shootT += dt; if (shootT > 9) shootT = 0; const k = shootT / 1.3; if (k < 1) { shoot.material.opacity = Math.sin(k * Math.PI); shoot.position.set(-1.8 + k * 3.4, 2.7 - k * 0.8, -4); shoot.rotation.z = -0.22; } else shoot.material.opacity = 0;
      const a = snGeo.attributes.position.array; for (let i = 0; i < NS; i++) { a[i * 3 + 1] -= snv[i] * dt; a[i * 3] += Math.sin(t * 0.7 + i) * 0.1 * dt; if (a[i * 3 + 1] < box.y0) { a[i * 3 + 1] = box.y1; a[i * 3] = (rand() - 0.5) * 2 * box.x; } } snGeo.attributes.position.needsUpdate = true;
    },
  };
}

export function createTitleBook({ host, reducedMotion = false, onCoverClick = null, sfx = null } = {}) {
  const canvas = document.createElement('canvas'); canvas.className = 'title-book-canvas'; host.insertBefore(canvas, host.firstChild);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(1); renderer.setClearColor(0x000000, 0); canvas.style.imageRendering = 'pixelated';
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 60);
  const rand = mkRng(77);
  // ---- 光 ----
  scene.add(new THREE.AmbientLight(0x7482c8, 1.0)); const key = new THREE.DirectionalLight(0xffdcae, 1.3); key.position.set(-3, 6, 5); scene.add(key);
  const fill = new THREE.DirectionalLight(0x8fa6ff, 0.45); fill.position.set(4, 3, -2); scene.add(fill);
  // ---- 本 ----
  const book = new THREE.Group(); scene.add(book);
  const leather = new THREE.MeshLambertMaterial({ color: 0x232a66 }), ribbonMat = new THREE.MeshLambertMaterial({ color: 0xb1272f });
  const gold = new THREE.MeshPhongMaterial({ color: 0xf2c24a, specular: 0xffefb0, shininess: 90, emissive: 0x5a3a08 }); // 金のレリーフ・背の帯(つやのある金)
  const edgeTex = canvasTex(8, 64, paintEdge, { nearest: true }), edgeMat = new THREE.MeshLambertMaterial({ map: edgeTex });
  const pageTex = canvasTex(256, 340, (g, w, h) => paintPage(g, w, h)), pageTop = new THREE.MeshBasicMaterial({ map: pageTex });
  const endTex = canvasTex(256, 336, paintEndpaper);
  const coverTex = canvasTex(CV_PX[0], CV_PX[1], (g, w, h) => paintLeather(g, w, h));
  const mk = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
  const backBoard = mk(new THREE.BoxGeometry(COVER_W, BT, COVER_H), leather, SPINE_X + COVER_W / 2, BT / 2, 0); book.add(backBoard);
  const pages = mk(new THREE.BoxGeometry(W, PT, H), [edgeMat, edgeMat, pageTop, edgeMat, edgeMat, edgeMat], 0.02, BT + PT / 2, 0); book.add(pages);

  // ---- めくれるページ(いちばん上の1枚)。背のそばを軸に、左へ倒れる。倒れる途中は、先が遅れて、曲がる ----
  const LEAF_N = 14, LEAF_X = -W / 2 + 0.04, LEAF_REST = BT + 0.014; // 軸の x / 左へ倒れた時の高さ(表紙の裏の上)
  const leafPos = new Float32Array((LEAF_N + 1) * 2 * 3), leafUv = new Float32Array((LEAF_N + 1) * 2 * 2), leafIdxF = [], leafIdxB = [];
  for (let i = 0; i <= LEAF_N; i++) for (let k = 0; k < 2; k++) { const n = i * 2 + k; leafUv[n * 2] = i / LEAF_N; leafUv[n * 2 + 1] = k === 0 ? 1 : 0; } // k=0: 奥(-z) / k=1: 手前(+z)
  for (let i = 0; i < LEAF_N; i++) { const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1; leafIdxF.push(a, b, c, b, d, c); leafIdxB.push(a, c, b, b, c, d); }
  const leafGeoF = new THREE.BufferGeometry(), leafGeoB = new THREE.BufferGeometry(), posAttr = new THREE.BufferAttribute(leafPos, 3), uvAttr = new THREE.BufferAttribute(leafUv, 2);
  for (const [g, idx] of [[leafGeoF, leafIdxF], [leafGeoB, leafIdxB]]) { g.setAttribute('position', posAttr); g.setAttribute('uv', uvAttr); g.setIndex(idx); }
  const leafFront = new THREE.Mesh(leafGeoF, new THREE.MeshBasicMaterial({ map: pageTex, side: THREE.FrontSide })), leafBack = new THREE.Mesh(leafGeoB, new THREE.MeshBasicMaterial({ map: pageTex, side: THREE.FrontSide }));
  leafFront.frustumCulled = leafBack.frustumCulled = false; const leafHinge = new THREE.Group(); leafHinge.add(leafFront, leafBack); leafHinge.position.set(LEAF_X, BT + PT + 0.004, 0); book.add(leafHinge);
  function bendLeaf(flipK) { // flipK: 0..1。中ほどで、いちばん、曲がる
    const th = flipK * Math.PI, curl = Math.sin(th) * 0.075, dx = (W - 0.04) / LEAF_N, z0 = -H / 2 + 0.02, z1 = H / 2 - 0.02; let x = 0, y = 0;
    for (let i = 0; i <= LEAF_N; i++) { for (let k = 0; k < 2; k++) { const n = (i * 2 + k) * 3; leafPos[n] = x; leafPos[n + 1] = y; leafPos[n + 2] = k === 0 ? z0 : z1; } const phi = -curl * (i + 0.5) / LEAF_N * 2.2; x += dx * Math.cos(phi); y += dx * Math.sin(phi); }
    posAttr.needsUpdate = true;
  }
  bendLeaf(0);
  const spine = mk(new THREE.BoxGeometry(0.12, PT + BT * 2 + 0.02, COVER_H), leather, SPINE_X - 0.03, (PT + BT * 2) / 2, 0); book.add(spine);
  for (const z of [-1.5, -0.9, 0.9, 1.5]) book.add(mk(new THREE.BoxGeometry(0.14, PT + BT * 2 + 0.05, 0.07), gold, SPINE_X - 0.03, (PT + BT * 2) / 2, z));
  book.add(mk(new THREE.BoxGeometry(0.2, 0.03, 0.8), ribbonMat, -0.6, BT + PT * 0.5, H / 2 + 0.3));
  const rs = new THREE.Mesh(new THREE.CircleGeometry(0.07, 5), new THREE.MeshBasicMaterial({ color: 0xf6d56a })); rs.rotation.x = -Math.PI / 2; rs.position.set(-0.6, BT + PT * 0.5 + 0.02, H / 2 + 0.52); book.add(rs);
  const topY = BT + PT;
  const hinge = new THREE.Group(); hinge.position.set(SPINE_X, topY + BT / 2, 0); book.add(hinge);
  const coverMats = [leather, leather, new THREE.MeshLambertMaterial({ map: coverTex }), new THREE.MeshBasicMaterial({ map: endTex }), leather, leather];
  const cover = mk(new THREE.BoxGeometry(COVER_W, BT, COVER_H), coverMats, COVER_W / 2, 0, 0); hinge.add(cover);
  const face = new THREE.Group(); face.position.set(COVER_W / 2, BT / 2, 0); hinge.add(face); // 表紙の、上の面(座標の原点 = 表紙の中心)
  // 3Dの金のレリーフ(題名・ふち・唐草・星・窓の枠)
  const reliefGeo = buildRelief(); const relief = new THREE.Mesh(reliefGeo, gold); face.add(relief);
  // 液晶モニター: 3Dシーンを、低解像度で、描き込んだ、映像を、窓に貼る
  const world = buildScreenWorld(rand);
  const RT_W = 224, RT_H = Math.round(RT_W * WIN.h / WIN.w);
  const rt = new THREE.WebGLRenderTarget(RT_W, RT_H, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, depthBuffer: true, generateMipmaps: false });
  const winW = (WIN.w / CV_PX[0]) * COVER_W, winH = (WIN.h / CV_PX[1]) * COVER_H, winX = ((WIN.x + WIN.w / 2) / CV_PX[0] - 0.5) * COVER_W, winZ = ((WIN.y + WIN.h / 2) / CV_PX[1] - 0.5) * COVER_H;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(winW, winH), new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: false })); screen.rotation.x = -Math.PI / 2; screen.position.set(winX, 0.004, winZ); face.add(screen);
  const glareTex = canvasTex(128, 96, (g, w, h) => { const d = g.createLinearGradient(0, 0, w, h); d.addColorStop(0, 'rgba(255,255,255,0.20)'); d.addColorStop(0.35, 'rgba(255,255,255,0.05)'); d.addColorStop(0.36, 'rgba(255,255,255,0)'); d.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = d; g.fillRect(0, 0, w, h);
    const v = g.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.72); v.addColorStop(0, 'rgba(0,0,10,0)'); v.addColorStop(1, 'rgba(0,0,12,0.55)'); g.fillStyle = v; g.fillRect(0, 0, w, h); }); // ガラスの映り込み+ふちの暗がり
  const glare = new THREE.Mesh(new THREE.PlaneGeometry(winW, winH), new THREE.MeshBasicMaterial({ map: glareTex, transparent: true, depthWrite: false })); glare.rotation.x = -Math.PI / 2; glare.position.set(winX, 0.0065, winZ); face.add(glare);

  // ---- 状態・カメラ ----
  let flip = 0, flipTarget = 0, flipState = 'flat', flipSoundTarget = 0;
  const flipListeners = new Set(); const setFlipState = (f) => { if (f === flipState) return; flipState = f; for (const fn of flipListeners) fn(f); };
  let open = 0, openTarget = 0, bookState = 'closed', t = 0, sway = 0, lastFrame = 0, running = true, aspect = 16 / 9, narrow = false, hover = 0, hoverTarget = 0;
  const listeners = new Set(); const setState = (s) => { if (s === bookState) return; bookState = s; host.dataset.book = s; for (const f of listeners) f(s); };
  host.dataset.book = 'closed';
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), op = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  function openPose(out) { // 開いた本を、真上から。見える幅・高さに、ぴったり収める(横長: 見開き / 縦長: 右のページだけ)
    const tan = Math.tan((camera.fov * Math.PI) / 360), spreadW = narrow ? W + 0.9 : COVER_W + W + 1.0, spreadH = H + 1.35, d = Math.max(spreadW / (2 * tan * aspect), spreadH / (2 * tan));
    out.look.set(narrow ? 0.0 : (SPINE_X - COVER_W + W / 2) / 2 - 0.02, 0, 0); out.pos.set(out.look.x, d, 0);
  }
  function layoutCamera() {
    const k = ease(open), closedPos = _a.set(0.35, 6.1, 5.4), closedLook = _b.set(0.1, 0.1, 0.8);
    const tanV = Math.tan((camera.fov * Math.PI) / 360), L0 = closedPos.length(), dV = 5.0 / (2 * tanV * 0.76), dH = 5.6 / (2 * tanV * aspect * 0.92); closedPos.multiplyScalar(Math.max(dV, dH) / L0); // 本と「Start」が、画面に収まるように
    openPose(op); camPos.lerpVectors(closedPos, op.pos, k); camLook.lerpVectors(closedLook, op.look, k); camera.position.copy(camPos); camera.up.set(0, 1 - k, -k).normalize(); camera.lookAt(camLook);
  }
  function applyBook(dtSec) {
    sway += dtSec; hover += (hoverTarget - hover) * Math.min(1, dtSec * 8); const k = ease(open), idle = 1 - k;
    book.position.y = (Math.sin(sway * 0.9) * 0.03 + hover * 0.07) * idle; book.rotation.y = (-0.3 + Math.sin(sway * 0.5) * 0.05 + hover * 0.03) * idle; book.rotation.x = 0;
    hinge.rotation.z = k * Math.PI * 0.999; hinge.position.y = THREE.MathUtils.lerp(topY + BT / 2, BT / 2, ease(clamp01((open - 0.55) / 0.45)));
    face.visible = k < 0.6;
    const fk = ease(flip); leafHinge.rotation.z = fk * Math.PI * 0.999; leafHinge.position.y = THREE.MathUtils.lerp(BT + PT + 0.004, LEAF_REST, ease(clamp01((flip - 0.5) / 0.5))); bendLeaf(flip);
  }
  function resize() {
    const cw = host.clientWidth || 960, ch = host.clientHeight || 540; aspect = cw / ch; narrow = aspect < 1.05;
    const bw = Math.max(200, Math.min(720, Math.round(BUF_H * aspect))); renderer.setSize(bw, BUF_H, false); camera.aspect = aspect; camera.fov = narrow ? 36 : 32; camera.updateProjectionMatrix();
  }
  /** ページの位置(画面のピクセル)を、CSS変数へ。右のページ / 左のページ(表紙の裏) / 見開き全体。設定の画面も、使うので、:root にも、出す */
  function publishRects() {
    const cw = host.clientWidth || 960, ch = host.clientHeight || 540, q = new THREE.Vector3(), proj = (x, y, z) => { q.set(x, y, z).project(camera); return [(q.x * 0.5 + 0.5) * cw, (-q.y * 0.5 + 0.5) * ch]; };
    const yTop = topY + 0.001, [rx0, ry0] = proj(-W / 2 + 0.04, yTop, -H / 2), [rx1, ry1] = proj(W / 2, yTop, H / 2);
    const useLeaf = flip > 0.5, lx1 = useLeaf ? LEAF_X : SPINE_X - 0.02, lx0 = useLeaf ? LEAF_X - (W - 0.04) : SPINE_X - COVER_W, ly = useLeaf ? LEAF_REST + 0.001 : BT, lzh = useLeaf ? H / 2 - 0.02 : COVER_H / 2, [lxa, lya] = proj(lx0, ly, -lzh), [lxb, lyb] = proj(lx1, ly, lzh); // めくった後の左のページは、羊皮紙のページ
    const R = { x: Math.min(rx0, rx1), y: Math.min(ry0, ry1), w: Math.abs(rx1 - rx0), h: Math.abs(ry1 - ry0) }, L = { x: Math.min(lxa, lxb), y: Math.min(lya, lyb), w: Math.abs(lxb - lxa), h: Math.abs(lyb - lya) };
    const sx = narrow ? R.x : L.x, sw = narrow ? R.w : R.x + R.w - L.x, gap = narrow ? 0 : Math.max(0, R.x - (L.x + L.w));
    const px = (v) => `${Math.round(v)}px`, vars = { '--bk-rx': px(R.x), '--bk-ry': px(R.y), '--bk-rw': px(R.w), '--bk-rh': px(R.h), '--bk-lx': px(L.x), '--bk-ly': px(L.y), '--bk-lw': px(L.w), '--bk-lh': px(L.h), '--bk-sx': px(sx), '--bk-sy': px(R.y), '--bk-sw': px(sw), '--bk-sh': px(R.h), '--bk-gap': px(gap) };
    for (const [n, v] of Object.entries(vars)) { for (const el of [host, document.documentElement]) if (el.style.getPropertyValue(n) !== v) el.style.setProperty(n, v); } // v1.173: 変わった時だけ書く(毎コマ、全体を計算し直させない)
    host.dataset.bookNarrow = narrow ? '1' : '0'; document.documentElement.dataset.bookNarrow = narrow ? '1' : '0';
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { resize(); layoutCamera(); camera.updateMatrixWorld(); publishRects(); }) : null; if (ro) ro.observe(host);
  resize();

  // ---- クリック・ホバー(閉じた本の、どこでも、「Start」へ) ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); const pickTargets = [cover, pages, backBoard, spine, relief];
  function hitBook(ev) { const r = canvas.getBoundingClientRect(); if (!r.width) return false; ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -(((ev.clientY - r.top) / r.height) * 2 - 1)); ray.setFromCamera(ndc, camera); return ray.intersectObjects(pickTargets, false).length > 0; }
  const isUi = (el) => !!(el && el.closest && el.closest('button, a, input, select, textarea, .lang-switch, .title-footer, .book-left, .book-right'));
  const onMove = (ev) => { if (bookState !== 'closed' || isUi(ev.target) || host.classList.contains('settings-open')) { hoverTarget = 0; host.classList.remove('book-hover'); return; } const h = hitBook(ev); hoverTarget = h ? 1 : 0; host.classList.toggle('book-hover', h); };
  const onClick = (ev) => { if (bookState !== 'closed' || !onCoverClick || isUi(ev.target) || host.classList.contains('settings-open') || host.classList.contains('hidden')) return; if (hitBook(ev)) onCoverClick(); };
  const onLeave = () => { hoverTarget = 0; host.classList.remove('book-hover'); };
  host.addEventListener('pointermove', onMove); host.addEventListener('click', onClick); host.addEventListener('pointerleave', onLeave);

  function frame(now) {
    if (!running) return; raf = requestAnimationFrame(frame);
    const visible = !host.classList.contains('hidden') && host.getClientRects().length > 0; if (!visible) { lastFrame = now; return; }
    if (now - lastFrame < 33) return; // 30fps(ドット風)
    const real = (now - lastFrame) / 1000 || 0.033, dt = Math.min(0.1, real); lastFrame = now; t += dt; // 動きは、1コマ 0.1秒までに、抑える。本の開閉は、実際の時間で進める(重い端末でも、音と、ずれない)
    // ページが、めくれている間は、本を閉じない。本が、開ききる前は、ページを、めくらない(順番: 開く → めくる / 戻す → 閉じる)
    if (open !== openTarget && flip < 0.001) { const dir = Math.sign(openTarget - open), spd = reducedMotion ? 99 : 1 / 1.9; open = clamp01(open + dir * Math.min(0.4, real) * spd); if (Math.abs(open - openTarget) < 1e-4) open = openTarget; if (open === openTarget) setState(open === 1 ? 'open' : 'closed'); }
    if (flip !== flipTarget && open >= 0.999) {
      if (flipSoundTarget !== flipTarget) { flipSoundTarget = flipTarget; if (sfx && sfx.page) { try { sfx.page(); } catch (e) { /* 音が出なくても、進める */ } } }
      setFlipState('flipping'); const dir = Math.sign(flipTarget - flip), spd = reducedMotion ? 99 : 1 / 0.95; flip = clamp01(flip + dir * Math.min(0.4, real) * spd); if (Math.abs(flip - flipTarget) < 1e-4) flip = flipTarget;
      if (flip === flipTarget) setFlipState(flip === 1 ? 'flipped' : 'flat');
    }
    if (open < 0.6) { world.update(dt, t); renderer.setRenderTarget(rt); renderer.render(world.scene, world.cam); renderer.setRenderTarget(null); } // 映像は、本が、開ききる前だけ、更新する
    applyBook(dt); layoutCamera(); camera.updateMatrixWorld(); if (open > 0.02 || bookState !== 'closed' || flip > 0) publishRects();
    renderer.render(scene, camera);
    if (capOn) grabCapture(); // v1.140: 録画中だけ、描いた直後の絵を、控える(録画は、別の描画の流れから、読むため。描き直しは、しない)
  }
  // v1.140: 録画用の控え。録画中だけ、絵本の絵(描いた直後)を、同じ大きさの2Dキャンバスへ写す。録画していない時は、何もしない
  let capOn = false, capCv = null, capCtx = null;
  function grabCapture() {
    try {
      const w = canvas.width, h = canvas.height; if (!(w > 0 && h > 0)) return;
      if (!capCv) { capCv = document.createElement('canvas'); capCtx = capCv.getContext('2d'); }
      if (capCv.width !== w || capCv.height !== h) { capCv.width = w; capCv.height = h; }
      capCtx.clearRect(0, 0, w, h); capCtx.drawImage(canvas, 0, 0);
    } catch (e) { /* 控えられなくても、本は、動く */ }
  }
  let raf = requestAnimationFrame(frame);
  applyBook(0); layoutCamera(); camera.updateMatrixWorld(); publishRects();

  return {
    canvas, scene, camera, book, world,
    /** 開く / 閉じる。instant=true なら、アニメーションなし(ゲームから、タイトルへ戻った時など)。アニメーションの時は、音を鳴らす */
    setOpen(on, { instant = false } = {}) {
      const was = openTarget; openTarget = on ? 1 : 0; if (!on) flipTarget = 0; // 閉じる時は、先に、ページを戻す
      if (instant || reducedMotion) { open = openTarget; if (!on) { flip = 0; flipTarget = 0; flipSoundTarget = 0; setFlipState('flat'); } setState(on ? 'open' : 'closed'); applyBook(0); layoutCamera(); camera.updateMatrixWorld(); publishRects(); }
      else if (open !== openTarget) { setState(on ? 'opening' : 'closing'); if (was !== openTarget && sfx) { try { (on ? sfx.open : sfx.close)(); } catch (e) { /* 音が出なくても、進める */ } } }
    },
    /** もう1ページ、めくる(設定のページ)/ 戻す。本が、開ききってから、めくれる。閉じる時は、先に、戻る。instant=true なら、アニメーションなし */
    setFlipped(on, { instant = false } = {}) { flipTarget = on ? 1 : 0; if (on) flipSoundTarget = flipSoundTarget; if (instant || reducedMotion) { if (open >= 0.999 || !on) { flip = flipTarget; flipSoundTarget = flipTarget; setFlipState(flip === 1 ? 'flipped' : 'flat'); applyBook(0); publishRects(); } } },
    getFlipState: () => flipState, onFlip(f) { flipListeners.add(f); return () => flipListeners.delete(f); },
    isOpen: () => bookState === 'open', getState: () => bookState, onState(f) { listeners.add(f); return () => listeners.delete(f); },
    layout() { publishRects(); }, getOpenAmount: () => open,
    /** v1.140: 録画のための、絵の控え。on=true の間、描くたびに、控える。getCaptureCanvas() が、その2Dキャンバス(まだ、無ければ null)。 */
    setCapture(on) { capOn = !!on; if (!capOn) { capCv = null; capCtx = null; } },
    capturePortrait() { return (this._portrait = renderPortrait({ renderer, scene, camera, out: this._portrait, zoom: 0.62, restore: () => renderer.render(scene, camera) })); }, // v1.167: 本が左右に切れないように、引いて写す
    getCaptureCanvas: () => (capOn && capCv && capCv.width > 0 ? capCv : null),
    dispose() { running = false; cancelAnimationFrame(raf); host.removeEventListener('pointermove', onMove); host.removeEventListener('click', onClick); host.removeEventListener('pointerleave', onLeave); if (ro) ro.disconnect(); rt.dispose(); renderer.dispose(); canvas.remove(); },
  };
}
