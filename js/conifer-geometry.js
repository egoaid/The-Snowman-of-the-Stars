// conifer-geometry.js (v1.143) — 針葉樹(5段の枝葉)と、各段の雪の、形を作る。three.js に頼らない純粋な計算(Nodeで検証できる)。
//
// 作り直しの理由(v1.142までの針葉樹):
//   ・段ごとの ConeGeometry の頂点を、1つずつずらしていた。円錐の継ぎ目には、同じ位置の頂点が2つあり、別々にずらされるため、
//     継ぎ目に、ひび割れ(隙間)ができた。底面も無く、薄い円錐を重ねただけで、板のように見えた。
//   ・雪は、葉の色を白へ寄せ、法線方向へ一律に膨らませていた(木全体が白い円錐の集まりになる)。
// 新しい作り方:
//   ・1段 = 「傘」の形をした、閉じた立体(上の面・縁の厚み・下の面。頂点は、段の中で、すべて共有)。縁は、枝先(長い)と枝の間(短い)が交互に並ぶ。
//   ・幹は、中心を通る。段の下は、くぼんでいて、段と段の間から、幹と暗い下面が見える。
//   ・雪は、葉とは別の立体(キャップ)。各段の上の面に沿って、厚みを持って積もる。縁は波打ち、緑の枝先が、雪の下から見える。
//   ・雪の量(0〜1)は、頂点ごとの2つの値(aOff: 厚み方向のずれ / aShrink: 雪が少ない時の、頂点の、頂上へ向かうずれ)で、描画側(tree.js)が、GPUで切り替える。
//     雪が0の時は、キャップが、頂上へ縮んで、葉の表面にぴったり貼りつく(浮かない)。
// 単位: 木の大きさ(scale)= 1 の時の、メートル。原点は、いちばん下の段の縁の底。形は、変形(variant)ごとに、決まっている(同じ変形は、同じ形)。
export const CONIFER_TIERS = 5;
export const CONIFER_SIDES = 16; // 1段の、円周の分割(偶数。偶数番=枝先、奇数番=枝の間)
export const CONIFER_VARIANTS = 12;

const TAU = Math.PI * 2;
/** 決まった乱数(同じ種は、同じ並び)。 */
export function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * 変形(variant)ごとの、段の輪郭点。各段・各方位 i について、上の面の折れ線 A → M[i] → T[i](頂上 → 中ほど → 縁の上)と、
 * 縁の下 B[i]・下面の中ほど U[i]・下面の中心 C を、持つ。
 */
export function buildConiferShape(variant) {
  const rng = mulberry32((0x9e3779b1 ^ (variant * 7919 + 17)) >>> 0);
  const n = CONIFER_SIDES, T = CONIFER_TIERS, step = 3.2 / T, tiers = [];
  for (let t = 0; t < T; t++) {
    const tf = T > 1 ? t / (T - 1) : 0, R = 1.16 - 0.8 * tf, H = step * (0.85 + 0.4 * tf), rimBot = 0.8 * step * t, rimTop0 = rimBot + 0.1, rot = rng() * TAU; // 下の段ほど、平たく・広く
    const tier = { R, H, rimBot, apex: [0, rimTop0 + H, 0], C: [0, rimBot + 0.02 + 0.3 * H, 0], theta: [], tip: [], M: [], T: [], B: [], U: [] };
    for (let i = 0; i < n; i++) {
      const tip = i % 2 === 0, theta = rot + ((i + (rng() - 0.5) * 0.4) / n) * TAU, f = tip ? 1.0 + rng() * 0.16 : 0.64 + rng() * 0.12;
      const droop = tip ? 0.05 + rng() * 0.05 : -0.03 - rng() * 0.02, th = 0.07 + rng() * 0.03, c = Math.cos(theta), s = Math.sin(theta); // 枝先は、垂れ下がり・枝の間は、少し上がる
      const yT = rimTop0 - droop, rT = R * f;
      tier.theta.push(theta); tier.tip.push(tip);
      tier.T.push([c * rT, yT, s * rT]);
      tier.B.push([c * rT * 0.88, yT - th, s * rT * 0.88]);
      const rM = 0.5 * R * (0.55 + 0.45 * f);
      tier.M.push([c * rM, rimTop0 + H * 0.5 + (rng() - 0.5) * 0.03 * H, s * rM]);
      const rU = 0.46 * R * (0.55 + 0.45 * f);
      tier.U.push([c * rU, rimBot + 0.02 + 0.14 * H, s * rU]);
    }
    tiers.push(tier);
  }
  return { tiers, n };
}

/** 方位 i の、上の面の折れ線(頂上 → 中ほど → 縁の上)の、パラメータ u(0〜1)の点。 */
export function surfacePoint(tier, i, u) {
  const A = tier.apex, M = tier.M[i], Tt = tier.T[i];
  const lerp = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
  return u <= 0.5 ? lerp(A, M, u / 0.5) : lerp(M, Tt, (u - 0.5) / 0.5);
}
/** その点の、外向き(上向き)の法線。 */
function surfaceNormal(tier, i, u) {
  const A = tier.apex, M = tier.M[i], Tt = tier.T[i], c = Math.cos(tier.theta[i]), s = Math.sin(tier.theta[i]);
  const p = u <= 0.5 ? A : M, q = u <= 0.5 ? M : Tt, dx = q[0] - p[0], dz = q[2] - p[2], dy = q[1] - p[1];
  const sr = dx * c + dz * s; // 斜面の、放射方向の長さ(頂上から外へ)
  // 斜面ベクトル (sr, dy) を、+90°回した向き (-dy, sr) = 外・上
  return norm3([c * -dy, sr, s * -dy]);
}

/** 三角形を、順に並べる(帯: 頂上側の輪 P → 外側の輪 Q。どちらかが、1点(頂上・中心)の時は、扇)。 */
function band(tris, P, Q, n) {
  const pr = Array.isArray(P[0]), qr = Array.isArray(Q[0]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, p0 = pr ? P[i] : P, p1 = pr ? P[j] : P, q0 = qr ? Q[i] : Q, q1 = qr ? Q[j] : Q;
    if (pr && qr) { tris.push([p0, q1, q0]); tris.push([p0, p1, q1]); } else if (!pr) tris.push([p0, q1, q0]); else tris.push([p0, p1, q0]);
  }
}

/** 面の符号つき体積(正 = 外向きに、巻けている)。 */
export function signedVolume(tris) {
  let v = 0;
  for (const [a, b, c] of tris) v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  return v;
}

/**
 * 変形(variant)の、枝葉と雪の、形。
 * leaf: 枝葉(閉じた立体)。position / normal(面ごと) / color(面ごとの明暗)。
 * snow: 雪のキャップ。position(葉の表面の上の点)/ normal / aOff(雪が1の時の、厚み方向のずれ)/ aShrink(雪が0の時の、頂上へのずれ)。
 *   描画側(頂点シェーダー)で、  position + aOff * a + aShrink * (1 - a)   (a = 雪の量 0〜1)。
 * meta: 高さ・半径など。
 */
export function buildConiferGeometry(variant) {
  const { tiers, n } = buildConiferShape(variant), rng = mulberry32((0x85ebca6b ^ (variant * 104729 + 3)) >>> 0);
  const leafTris = [], leafMeta = [];
  const snowTris = [], snowOff = [], snowShr = []; // 雪: 三角形ごとに、3頂点の [position, aOff, aShrink]
  for (let t = 0; t < tiers.length; t++) {
    const tr = tiers[t], tf = tiers.length > 1 ? t / (tiers.length - 1) : 0, tris = [];
    // ---- 枝葉: 頂上 A → 中ほど M → 縁の上 T → 縁の下 B → 下面の中ほど U → 下面の中心 C(頂点は、段の中で、共有) ----
    band(tris, tr.apex, tr.M, n); band(tris, tr.M, tr.T, n); band(tris, tr.T, tr.B, n); band(tris, tr.B, tr.U, n); band(tris, tr.U, tr.C, n);
    for (const tri of tris) leafTris.push(tri);
    for (let k = 0; k < tris.length; k++) leafMeta.push({ tf, r: rng() }); // 面ごとの色は、向きが決まってから、つける
    // ---- 雪のキャップ: 上の面の折れ線に沿った、5つの輪(頂上・内側・外側・縁の上・縁の下) ----
    const thScale = 0.7 + 0.3 * (tr.R / 1.12), apexOff = [0, 0.11 * thScale, 0];
    const U1 = 0.42, U2 = 0.7, SHR = 0.4, rings = [[], [], [], []], uEdge = [];
    for (let i = 0; i < n; i++) uEdge.push((tr.tip[i] ? 0.87 : 0.76) + (rng() - 0.5) * 0.08);
    const ringU = [() => U1, () => U2, (i) => uEdge[i], (i) => Math.min(0.985, uEdge[i] + 0.055)], ringTh = [0.085, 0.085, 0.058, 0];
    const mk = (i, u, th) => { const p = surfacePoint(tr, i, u), nn = surfaceNormal(tr, i, u), q = surfacePoint(tr, i, u * SHR); return { p, off: [nn[0] * th * thScale, nn[1] * th * thScale, nn[2] * th * thScale], shr: [q[0] - p[0], q[1] - p[1], q[2] - p[2]] }; };
    const apexV = { p: tr.apex, off: apexOff, shr: [0, 0, 0] };
    for (let r = 0; r < 4; r++) for (let i = 0; i < n; i++) rings[r].push(mk(i, ringU[r](i), ringTh[r]));
    const sBand = (P, Q) => {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, p0 = Array.isArray(P) ? P[i] : P, p1 = Array.isArray(P) ? P[j] : P, q0 = Q[i], q1 = Q[j];
        snowTris.push([p0, q1, q0]);
        if (Array.isArray(P)) snowTris.push([p0, p1, q1]);
      }
    };
    sBand(apexV, rings[0]); sBand(rings[0], rings[1]); sBand(rings[1], rings[2]); sBand(rings[2], rings[3]);
  }
  // ---- 向きの確認: 外向きでなければ、全部、巻き直す(帯の向きは、そろっているので、全体を反転する) ----
  if (signedVolume(leafTris) < 0) { for (const t of leafTris) { const x = t[1]; t[1] = t[2]; t[2] = x; } }
  const snowFlip = (() => { // 雪は、葉の上の面と、同じ向き(上・外)。1つ目の面の法線が、下向きなら、反転
    const t = snowTris[0], a = [t[0].p[0] + t[0].off[0], t[0].p[1] + t[0].off[1], t[0].p[2] + t[0].off[2]], b = [t[1].p[0] + t[1].off[0], t[1].p[1] + t[1].off[1], t[1].p[2] + t[1].off[2]], c = [t[2].p[0] + t[2].off[0], t[2].p[1] + t[2].off[1], t[2].p[2] + t[2].off[2]];
    return norm3(cross(sub(b, a), sub(c, a)))[1] < 0;
  })();
  if (snowFlip) for (const t of snowTris) { const x = t[1]; t[1] = t[2]; t[2] = x; }
  // ---- 面ごとの色(明暗): 上の面は、明るく・段が上ほど、少し、黄緑に。縁は、中間。下面は、暗い ----
  const leafCols = leafTris.map(([a, b, c], f) => {
    const ny = norm3(cross(sub(b, a), sub(c, a)))[1], { tf, r } = leafMeta[f];
    const k = ny > 0.35 ? 0.82 + r * 0.56 + tf * 0.08 : ny > -0.2 ? 0.66 + r * 0.26 : 0.38 + r * 0.16; // 面ごとの明暗: 明るい黄緑〜暗い深緑まで、はっきり
    return [k * (0.86 + r * 0.2), k * (1.0 + tf * 0.04), k * (0.7 + (1 - r) * 0.2 + tf * 0.04)];
  });
  // ---- 配列へ(面ごとの法線 = 平らな陰影。頂点の位置は、共有しているので、隙間は、できない) ----
  const lp = new Float32Array(leafTris.length * 9), ln = new Float32Array(leafTris.length * 9), lc = new Float32Array(leafTris.length * 9);
  // 面の色は、巻き直しても、面の順序は、同じ
  for (let f = 0; f < leafTris.length; f++) {
    const [a, b, c] = leafTris[f], nrm = norm3(cross(sub(b, a), sub(c, a))), col = leafCols[f];
    [a, b, c].forEach((v, k) => { const o = f * 9 + k * 3; lp[o] = v[0]; lp[o + 1] = v[1]; lp[o + 2] = v[2]; ln[o] = nrm[0]; ln[o + 1] = nrm[1]; ln[o + 2] = nrm[2]; lc[o] = col[0]; lc[o + 1] = col[1]; lc[o + 2] = col[2]; });
  }
  const sp = new Float32Array(snowTris.length * 9), sn = new Float32Array(snowTris.length * 9), so = new Float32Array(snowTris.length * 9), ss = new Float32Array(snowTris.length * 9);
  for (let f = 0; f < snowTris.length; f++) {
    const tri = snowTris[f], full = tri.map((v) => [v.p[0] + v.off[0], v.p[1] + v.off[1], v.p[2] + v.off[2]]), nrm = norm3(cross(sub(full[1], full[0]), sub(full[2], full[0])));
    tri.forEach((v, k) => { const o = f * 9 + k * 3; sp[o] = v.p[0]; sp[o + 1] = v.p[1]; sp[o + 2] = v.p[2]; sn[o] = nrm[0]; sn[o + 1] = nrm[1]; sn[o + 2] = nrm[2]; so[o] = v.off[0]; so[o + 1] = v.off[1]; so[o + 2] = v.off[2]; ss[o] = v.shr[0]; ss[o + 1] = v.shr[1]; ss[o + 2] = v.shr[2]; });
  }
  const top = tiers[tiers.length - 1], maxR = Math.max(...tiers.map((tr) => Math.max(...tr.T.map((p) => Math.hypot(p[0], p[2])))));
  return { leaf: { position: lp, normal: ln, color: lc }, snow: { position: sp, normal: sn, aOff: so, aShrink: ss }, meta: { topY: top.apex[1], maxRadius: maxR, tiers: tiers.length, leafTriangles: leafTris.length, snowTriangles: snowTris.length, tierRimY: tiers.map((t) => t.rimBot) }, tris: { leaf: leafTris } };
}
