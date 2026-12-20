// broadleaf-geometry.js
// v1.145: 広葉樹の形(three.js に依存しない、数値だけの生成)。実行確認は node verify_broadleaf.mjs。
//
// 参考画像(hardwood-1〜3)のとおり、
//   ・幹から大枝が、高さをずらして、分かれる → 大枝から中枝 → 小枝、と、階層になる。
//   ・枝は、先に行くほど細く、少し曲がる。全体は、左右対称にしない(枝ごとに、長さ・太さ・向きが、ばらつく)。
//   ・幹の根元は、広がる(根張り)。
//   ・葉は、枝先に付く、平たいドーム状の塊(下側は、枝が見える。上面は、面のはっきりした低ポリ)。
// 枝は、ぜんぶ、1つの「つながったメッシュ」(bark)にまとめる。円柱を並べて球で継ぐ、これまでの作り方はやめた。
// 子の枝は、親の枝の中心線から生えて、根元の太さを親の太さに合わせるので、段差や隙間ができない。
//
// 戻り値の配列は、すべて「面ごとに分けた(三角形ごとに頂点を持つ)」形。法線は、面の法線(平らな陰影)。

export const BROADLEAF_SIDES = 6;        // 枝の断面の角数
export const BROADLEAF_TRUNK_SIDES = 8;  // 幹の断面の角数
export const BROADLEAF_BARK_RGB = [1, 1, 1]; // 樹皮の基準色は、材質側(ここは、明暗の倍率だけ)

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function () {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** 向き d に垂直な、2本の単位ベクトル(u×v = d)。 */
function perpFrame(d) {
  const ref = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(ref, d));
  const v = cross(d, u);
  return [u, v];
}

/** 順番に頂点を足していく、面ごとの三角形バッファ。 */
class TriBuffer {
  constructor() { this.position = []; this.normal = []; this.color = []; }
  tri(a, b, c, shade) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) {
      this.position.push(p[0], p[1], p[2]);
      this.normal.push(n[0], n[1], n[2]);
      this.color.push(shade[0], shade[1], shade[2]);
    }
  }
  toArrays() {
    return { position: new Float32Array(this.position), normal: new Float32Array(this.normal), color: new Float32Array(this.color) };
  }
}

/**
 * 枝1本(中心線の点列と、各点の太さ)を、角柱の管にして buf へ足す。
 * 断面は、点ごとに、平行移動で受け渡す(ねじれない)。先端は、細い尖りで閉じる(根元は、親の中に入る)。
 */
function addTube(buf, pts, radii, sides, rng, capTip) {
  const n = pts.length;
  const rings = [];
  let d = norm(sub(pts[1], pts[0]));
  let [u, v] = perpFrame(d);
  u = norm(add(u, mul(v, rng() * 2))); v = cross(d, u); // 断面の向きの初期値を、枝ごとに、ばらす
  u = norm(cross(v, d)); v = cross(d, u);
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const t = norm(sub(b, a));
    // 前の断面の u を、新しい向き t に垂直な面へ、射影し直す
    u = norm(sub(u, mul(t, dot(u, t))));
    v = cross(t, u);
    const ring = [];
    const rot = rng() * 0.4;
    for (let k = 0; k < sides; k++) {
      const th = (k / sides) * Math.PI * 2 + (i === 0 ? 0 : rot * 0.15);
      const rr = radii[i] * (0.93 + rng() * 0.14); // 角ごとの、わずかな凸凹(低ポリらしい不揃い)
      ring.push(add(pts[i], add(mul(u, Math.cos(th) * rr), mul(v, Math.sin(th) * rr))));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const k2 = (k + 1) % sides;
      const a = rings[i][k], b = rings[i][k2], c = rings[i + 1][k2], dd = rings[i + 1][k];
      const sh1 = barkShade(rng, a, b, c), sh2 = barkShade(rng, a, c, dd);
      buf.tri(a, b, c, sh1);
      buf.tri(a, c, dd, sh2);
    }
  }
  if (capTip) { // 先端の尖り
    const last = pts[n - 1], dir = norm(sub(pts[n - 1], pts[n - 2]));
    const apex = add(last, mul(dir, radii[n - 1] * 1.6));
    for (let k = 0; k < sides; k++) {
      const k2 = (k + 1) % sides;
      buf.tri(rings[n - 1][k], rings[n - 1][k2], apex, barkShade(rng, rings[n - 1][k], rings[n - 1][k2], apex));
    }
  }
}

function barkShade(rng, a, b, c) {
  const n = norm(cross(sub(b, a), sub(c, a)));
  const up = Math.max(0, n[1]);
  const s = 0.74 + up * 0.12 + rng() * 0.14; // 上向きの面は少し明るく、面ごとに少しばらつく
  return [s, s * 0.97, s * 0.94];
}

/**
 * 広葉樹の骨組みと、枝・葉の形を作る。
 * @param {number} scale
 * @param {number} seed
 * @param {{angle:number,dirX:number,dirZ:number}|null} leanOptions 川岸の斜面で、幹を傾ける
 * @param {'full'|'simple'} detail 'full'=大木(枝の階層を、豊かに)、'simple'=背景の森(軽く)
 * @param {{tiers:number, branchCounts:number[], leavesPerTwig:number, leafSizeScale:number}} params
 */
export function buildBroadleafGeometry(scale, seed, leanOptions, detail, params) {
  const rng = makeRng(seed * 7919 + 13);
  const full = detail === 'full';
  const tiers = Math.max(1, Math.min(4, params.tiers | 0));
  const bc = params.branchCounts;
  const leavesPerTwig = Math.max(1, params.leavesPerTwig || 1);
  const leafSizeScale = params.leafSizeScale || 1;

  const bark = new TriBuffer();
  const tipPoints = []; // 最も細い枝の先(葉の候補): {p, dir, r, level}
  let maxY = 0, maxHoriz = 0.3 * scale;
  const note = (p, pad) => { maxY = Math.max(maxY, p[1] + pad); maxHoriz = Math.max(maxHoriz, Math.hypot(p[0], p[2]) + pad); };

  const canopySpan = 1.5 * scale;
  const trunkR0 = 0.22 * scale;
  const trunkLen = (full ? 1.75 : 1.95) * scale;
  const biasAz = rng() * Math.PI * 2;
  const bias = [Math.cos(biasAz) * 0.16, 0, Math.sin(biasAz) * 0.16]; // 全体を、少し、片側へ偏らせる(左右対称にしない)

  // 枝の本数(設定値 → この作りでの本数)
  const nLimbs = Math.max(3, Math.min(8, (bc[0] | 0) + (full ? 2 : 0)));
  const nKids = [0, 0, Math.max(1, bc[1] | 0), Math.max(1, (bc[2] | 0) - 1), 1];

  /** 枝1本を作って、子を生やす。level 0=幹。 */
  function grow(start, dir0, length, r0, level, depthLeft) {
    const segs = level === 0 ? 8 : level === 1 ? 6 : level === 2 ? 4 : 3;
    const tipRatio = level === 0 ? 0.5 : 0.38;
    const sides = level === 0 ? BROADLEAF_TRUNK_SIDES : BROADLEAF_SIDES;
    const pts = [start], radii = [];
    let d = norm(dir0);
    const step = length / segs;
    const bend = level === 0 ? 0.1 : level === 1 ? 0.2 : 0.28;
    const upPull = level === 0 ? 0.0 : level === 1 ? 0.07 : level === 2 ? 0.03 : -0.02;
    for (let i = 0; i < segs; i++) {
      d = norm(add(add(d, [(rng() - 0.5) * bend, (rng() - 0.5) * bend * 0.6 + upPull, (rng() - 0.5) * bend]), mul(bias, level === 0 ? 0.0 : 0.05)));
      pts.push(add(pts[i], mul(d, step)));
    }
    for (let i = 0; i <= segs; i++) {
      const s = i / segs;
      let r = r0 * (1 - (1 - tipRatio) * Math.pow(s, 0.85));
      if (level === 0) { // 根張り(根元だけ広がる)
        const h = pts[i][1] / scale;
        r *= 1 + 0.55 * Math.exp(-h / 0.16);
      }
      radii.push(r);
    }
    const isTip = depthLeft === 0;
    // 根元を、親の中心線の少し内側から始める(隙間を作らない)ため、根元の点だけ、わずかに、後ろへずらす
    if (level > 0) pts[0] = sub(pts[0], mul(norm(dir0), r0 * 0.6));
    addTube(bark, pts, radii, sides, rng, isTip);
    for (const p of pts) note(p, radii[0] * 0.2);

    const tip = pts[pts.length - 1];
    const tipDir = norm(sub(tip, pts[pts.length - 2]));
    const tipR = radii[radii.length - 1];
    if (isTip) { tipPoints.push({ p: tip, dir: tipDir, r: tipR, level }); return; }

    // --- 子の枝 ---
    let kids, tFrom, tTo;
    if (level === 0) { kids = nLimbs; tFrom = full ? 0.42 : 0.5; tTo = 0.98; }
    else { kids = nKids[level + 1] || 1; tFrom = 0.3; tTo = 0.9; }
    const az0 = rng() * Math.PI * 2;
    for (let j = 0; j < kids; j++) {
      const t = kids === 1 ? 0.8 : tFrom + (tTo - tFrom) * ((j + rng() * 0.6) / kids);
      const idxF = t * segs, i0 = Math.min(segs - 1, Math.floor(idxF)), fr = idxF - i0;
      const base = add(mul(pts[i0 + (level > 0 ? 0 : 0)], 1 - fr), mul(pts[i0 + 1], fr));
      const rHere = radii[i0] * (1 - fr) + radii[i0 + 1] * fr;
      const segDir = norm(sub(pts[i0 + 1], pts[i0]));
      const [u, v] = perpFrame(segDir);
      const az = az0 + j * 2.399 + (rng() - 0.5) * 0.7; // 黄金角で、まわりに散らす
      const ang = ((level === 0 ? 46 + rng() * 26 : 34 + rng() * 30) * Math.PI) / 180;
      let cd = add(mul(segDir, Math.cos(ang)), mul(add(mul(u, Math.cos(az)), mul(v, Math.sin(az))), Math.sin(ang)));
      cd = norm(add(cd, [bias[0] * 0.6, level === 0 ? 0.1 : 0.06, bias[2] * 0.6]));
      const lenF = level === 0 ? 0.62 + rng() * 0.4 : 0.52 + rng() * 0.4;
      const lenK = (level === 0 ? 1.0 : 0.8) * canopySpan * lenF * Math.pow(0.82, level) * (1 - 0.35 * t * (level === 0 ? 1 : 0.6));
      const rK = Math.min(rHere * 0.95, rHere * (0.66 + rng() * 0.14));
      grow(base, cd, lenK, rK, level + 1, depthLeft - 1);
    }
    // 枝先を、そのまま延ばす(幹・大枝は、先まで続く)。先は、頂の枝として、1本、足す
    const lastLen = length * (level === 0 ? 0.5 : 0.55) * (0.9 + rng() * 0.2);
    grow(tip, add(tipDir, mul(bias, 0.5)), lastLen, tipR * 0.95, level + 1, depthLeft - 1);
  }

  // 幹の向き(斜面では、傾ける)
  let trunkDir = [0, 1, 0];
  if (leanOptions) {
    const { angle, dirX, dirZ } = leanOptions;
    trunkDir = norm([dirX * Math.sin(angle), Math.cos(angle), dirZ * Math.sin(angle)]);
  }
  grow([0, 0, 0], trunkDir, trunkLen, trunkR0, 0, tiers);

  // --- 葉の塊 ---
  // 枝先ごとに、平たいドームを置く。近すぎるものは、まとめる(参考画像のように、塊が大きく、重なりながら並ぶ)。
  const domeBase = canopySpan * (full ? 0.38 : 0.44) * leafSizeScale;
  const maxDomes = full ? 22 : 9;
  const domes = [];
  const order = tipPoints.slice().sort(() => rng() - 0.5);
  for (const tp of order) {
    const R = domeBase * (0.78 + rng() * 0.44);
    const squish = 0.56 + rng() * 0.12;
    const center = add(tp.p, [0, R * squish * 0.2, 0]);
    let tooClose = false;
    for (const dm of domes) { if (Math.hypot(dm.center[0] - center[0], (dm.center[1] - center[1]) * 1.6, dm.center[2] - center[2]) < (dm.R + R) * 0.68) { tooClose = true; break; } }
    if (domes.length >= maxDomes) break;
    if (tooClose) continue;
    domes.push({ center, R, squish });
    if (leavesPerTwig > 1 && rng() < (leavesPerTwig - 1) * 0.4) { // まとまり具合: 少し離して、もう1つ
      const a = rng() * Math.PI * 2, o = R * 0.85;
      const c2 = add(center, [Math.cos(a) * o, (rng() - 0.4) * R * 0.3, Math.sin(a) * o]);
      domes.push({ center: c2, R: R * (0.6 + rng() * 0.25), squish });
    }
  }
  // 頂上にも、1つ(頂の枝の先が、間引きで、無くならないように)
  const topTip = tipPoints.reduce((m, t) => (t.p[1] > m.p[1] ? t : m), tipPoints[0]);
  if (topTip && !domes.some((dm) => Math.hypot(dm.center[0] - topTip.p[0], dm.center[2] - topTip.p[2]) < dm.R * 0.5 && dm.center[1] >= topTip.p[1] - 0.01)) {
    const R = domeBase * 0.85;
    domes.push({ center: add(topTip.p, [0, R * 0.1, 0]), R, squish: 0.62 });
  }

  const icoDetail = full ? 2 : 1;
  const domeMeshes = domes.map((dm, i) => buildDome(dm, icoDetail, rng, seed, i));
  for (const m of domeMeshes) {
    note([m.center[0], m.center[1] + m.topY, m.center[2]], 0);
    maxHoriz = Math.max(maxHoriz, Math.hypot(m.center[0], m.center[2]) + m.R);
  }
  const topY = Math.max(maxY, ...domeMeshes.map((m) => m.center[1] + m.topY));

  return {
    bark: bark.toArrays(),
    domes: domeMeshes,
    top: topY,
    radius: Math.max(canopySpan, maxHoriz),
    trunkHeight: trunkLen,
  };
}

// ---- 葉のドーム ----
// 正二十面体を細分して、下側を平らに、上側を丸く、ふちを不揃いに。面ごとに頂点を分けて、平らな面にする。
function icoBase(detail) {
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < detail; s++) {
    const cache = new Map();
    const mid = (a, b) => {
      const k = a < b ? a + '_' + b : b + '_' + a;
      if (cache.has(k)) return cache.get(k);
      V.push(norm(mul(add(V[a], V[b]), 0.5)));
      cache.set(k, V.length - 1);
      return V.length - 1;
    };
    const nf = [];
    for (const [a, b, c] of F) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    F = nf;
  }
  return { V, F };
}
const ICO_CACHE = {};

function buildDome(dm, icoDetail, rng, seed, idx) {
  if (!ICO_CACHE[icoDetail]) ICO_CACHE[icoDetail] = icoBase(icoDetail);
  const { V, F } = ICO_CACHE[icoDetail];
  const ph = rng() * 6.28, ph2 = rng() * 6.28;
  const P = V.map((n) => {
    // 上は丸く、下は平らに(下側の y を、押しつぶす)。ふちは、角度で、凸凹に
    let y = n[1] >= 0 ? n[1] * dm.squish : n[1] * dm.squish * 0.42;
    const ang = Math.atan2(n[2], n[0]);
    const rim = 1 + 0.12 * Math.sin(ang * 3 + ph) + 0.07 * Math.sin(ang * 5 + ph2) + 0.05 * Math.sin((n[0] * 7 + n[2] * 6 + n[1] * 5) + idx);
    const horiz = rim * (1 + 0.04 * (rng() - 0.5));
    return [n[0] * dm.R * horiz, y * dm.R * (1 + 0.05 * Math.sin(n[0] * 9 + n[2] * 7 + ph)), n[2] * dm.R * horiz];
  });
  const buf = new TriBuffer();
  let topY = 0;
  for (const [a, b, c] of F) {
    const A = P[a], B = P[b], C = P[c];
    const n = norm(cross(sub(B, A), sub(C, A)));
    // 面ごとの明暗: 上向きは明るく、下向きは暗く(参考画像のように、下側が影になる)。面ごとに少しばらつく
    const s = Math.min(1, 0.52 + 0.5 * Math.max(0, n[1]) + (n[1] < 0 ? 0 : 0.02) + (rng() - 0.5) * 0.14);
    buf.tri(A, B, C, [s, s, s]);
    topY = Math.max(topY, A[1], B[1], C[1]);
  }
  const arr = buf.toArrays();
  return { center: dm.center, R: dm.R, topY, ...arr };
}
