// room-nav.js (v1.122) — 部屋の中の、道すじを決める(障害物をよける)。画面にも three.js にも依存しない(Nodeで試験できる)。
//   以前は、部屋の真ん中(hub)と、机の裏の出入口(GATE)を、手で決めていた。家具が動く(ドールハウスで、ユーザーが並べ替える)と
//   その道すじは、成り立たない。ここでは、家具の足あと(room-layout.js の obstacles)を、雪だるまの体の分だけ広げて、
//   その角をつないだ「見通しのグラフ」の、いちばん短い道を選ぶ(障害物の角を回る、ぴんと張った道すじ)。
//   ・出発点・行き先が、広げた足あと(体の分)の中に入っている家具は、その点につながる線分だけ、ゆるい足あと(RELAX=0.1m)で調べる(家具のすぐそばに立つ行動のため。v1.126.1)。
//   ・低い物(low)は、障害物にしない。
import { ROOM } from './room-layout.js';

export const BODY = 0.35; // 雪だるまの体の半径(経路用。家具との間に、これだけあける)
export const WALL = 0.3; // 壁から、あける距離
export const SPOT_CLEAR = 0.25; // 雪だるまが立つ場所と、他の家具の間に、あけておく距離(m)。歩く道(BODY=0.35m)より、すこしゆるい(家具のすぐ脇に立つ行動のため)
export const BODY_SQUEEZE = 0.2; // v1.127.2: お腹を引っ込めて、横向きに通る時の、体の半径。家具と家具の間が 0.4m あれば、通れる(ふつうは 0.7m)。通る時は、ゆっくり、体を細くする
export const RELAX = 0.1; // 出発点・行き先が、家具のすぐそばにある時に、その点につながる線分が、家具との間に、最低限あける距離

const EPS = 1e-6;
const rotU = (ob) => ({ ax: Math.cos(ob.ry), az: -Math.sin(ob.ry), bx: Math.sin(ob.ry), bz: Math.cos(ob.ry) }); // 局所x軸・局所z軸(世界)

/** 広げた障害物 { cx, cz, hw, hd, ax, az, bx, bz }(hw, hd は、体の分、広げてある)。 */
export function inflate(obstacles, body = BODY) {
  return obstacles.map((o) => ({ id: o.id, cx: o.cx, cz: o.cz, hw: o.hw + body, hd: o.hd + body, ...rotU(o) }));
}
const toLocal = (o, x, z) => { const dx = x - o.cx, dz = z - o.cz; return [dx * o.ax + dz * o.az, dx * o.bx + dz * o.bz]; };
/** 点が、広げた障害物の、内側(境界は、外)にあるか。 */
export const insideInflated = (o, x, z, tol = EPS) => { const [u, v] = toLocal(o, x, z); return Math.abs(u) < o.hw - tol && Math.abs(v) < o.hd - tol; };
/** 線分が、広げた障害物の、内側を通るか(境界をなぞるだけなら、通らない)。 */
function segHits(o, x0, z0, x1, z1) {
  const [u0, v0] = toLocal(o, x0, z0), [u1, v1] = toLocal(o, x1, z1);
  let t0 = 0, t1 = 1;
  for (const [a, d, h] of [[u0, u1 - u0, o.hw - EPS], [v0, v1 - v0, o.hd - EPS]]) {
    if (Math.abs(d) < 1e-12) { if (Math.abs(a) >= h) return false; continue; }
    let ta = (-h - a) / d, tb = (h - a) / d; if (ta > tb) { const s = ta; ta = tb; tb = s; }
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t1 - t0 <= 1e-9) return false;
  }
  return t1 - t0 > 1e-9;
}
const corners = (o) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => ({ x: o.cx + o.ax * sx * o.hw + o.bx * sz * o.hd, z: o.cz + o.az * sx * o.hw + o.bz * sz * o.hd }));
const inBounds = (p) => p.x >= ROOM.x0 + WALL - EPS && p.x <= ROOM.x1 - WALL + EPS && p.z >= ROOM.z0 + WALL - EPS && p.z <= ROOM.z1 - WALL + EPS;

/**
 * from → to の道すじ(途中の経由点つき。出発点は含まない・行き先は含む)。見通せるなら、そのまま [to]。
 * obstacles = layout.obstacles。opt = { body }。道が見つからない時も、止まらないよう、[to] を返す(厳密に調べたい時は、planRouteStrict)。
 */
export function planRoute(from, to, obstacles, opt = {}) { return planRouteStrict(from, to, obstacles, opt) || [{ x: to.x, z: to.z }]; } // 道が無い時も、止まらないよう、[to]

/**
 * from → to の道すじ。道が無い(家具で、ふさがれている)時は、null を返す(まっすぐ歩いて、家具を突き抜けたりしない)。
 * v1.126: 配置のルール(room-rules.js)の「歩ける道が、つながっているか」と、行動の計画の安全網が、これを使う。
 */
export function planRouteStrict(from, to, obstacles, opt = {}) {
  const body = opt.body == null ? BODY : opt.body, relax = opt.relax == null ? RELAX : opt.relax;
  const full = inflate(obstacles, body), tight = inflate(obstacles, relax);
  // 出発点・行き先が、家具のすぐそば(体の分より近い)にある時(家具のそばに立つ行動のため)、その家具は、その点につながる線分だけ、ゆるい足あと(relax)で調べる。
  //   ゆるい足あとの中に、その点が、ある時は、その家具を、無視する(その家具自身の、そばに立つ場合)。v1.126.1: 以前は、その家具を、道すじ全体で、無視していたので、家具を突き抜ける道が、できた。
  const mode = (pt) => full.map((o, i) => (insideInflated(tight[i], pt.x, pt.z) ? 0 : insideInflated(o, pt.x, pt.z) ? 1 : 2)); // 0=無視 / 1=ゆるい / 2=ふつう
  const mF = mode(from), mT = mode(to);
  const nodes = [{ x: from.x, z: from.z }, { x: to.x, z: to.z }];
  const blockedIdx = (ia, ib) => {
    const a = nodes[ia], b = nodes[ib];
    for (let i = 0; i < full.length; i++) {
      const ma = ia === 0 ? mF[i] : ia === 1 ? mT[i] : 2, mb = ib === 0 ? mF[i] : ib === 1 ? mT[i] : 2, m = Math.min(ma, mb);
      if (m === 0) continue;
      if (segHits(m === 1 ? tight[i] : full[i], a.x, a.z, b.x, b.z)) return true;
    }
    return false;
  };
  if (!blockedIdx(0, 1)) return [{ x: to.x, z: to.z }];
  for (const o of full) for (const c of corners(o)) if (inBounds(c) && !full.some((q) => q !== o && insideInflated(q, c.x, c.z))) nodes.push(c); // 他の家具の足あと(広げた)の中に入る角は、使わない
  const n = nodes.length, dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
  dist[0] = 0;
  for (let it = 0; it < n; it++) {
    let u = -1; for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || dist[u] === Infinity) break; done[u] = true; if (u === 1) break;
    for (let v = 0; v < n; v++) {
      if (done[v]) continue; const d = Math.hypot(nodes[u].x - nodes[v].x, nodes[u].z - nodes[v].z); if (dist[u] + d >= dist[v]) continue;
      if (!blockedIdx(u, v)) { dist[v] = dist[u] + d; prev[v] = u; }
    }
  }
  if (dist[1] === Infinity) return null; // 道が無い(家具で、ふさがれている)
  const path = []; for (let v = 1; v >= 0 && v !== -1; v = prev[v]) { if (v !== 0) path.push({ x: nodes[v].x, z: nodes[v].z }); }
  return path.reverse();
}

/**
 * v1.127.2: まず、ふつうの体で通れる道。無ければ、お腹を引っ込めて(BODY_SQUEEZE)通れる道。戻り値 { path, squeeze: [区間ごとの true/false] } か、どちらも無ければ null。
 * squeeze[i] = path[i] へ向かう区間が、ふつうの体では通れない狭さを、通る(その区間は、体を細くして、ゆっくり歩く)。出発点・行き先のそばで、家具へ近づくだけの区間は、数えない。
 */
export function planRouteSmart(from, to, obstacles, opt = {}) {
  const normal = planRouteStrict(from, to, obstacles, opt); if (normal) return { path: normal, squeeze: normal.map(() => false) };
  const path = planRouteStrict(from, to, obstacles, { ...opt, body: BODY_SQUEEZE }); if (!path) return null;
  const full = inflate(obstacles, BODY), flags = []; let p = from;
  for (const q of path) {
    const len = Math.hypot(q.x - p.x, q.z - p.z), k = Math.max(1, Math.ceil(len / 0.05)); let sq = false;
    for (let i = 0; i <= k && !sq; i++) { const m = { x: p.x + ((q.x - p.x) * i) / k, z: p.z + ((q.z - p.z) * i) / k }; if (Math.hypot(m.x - from.x, m.z - from.z) < BODY + 0.1 || Math.hypot(m.x - to.x, m.z - to.z) < BODY + 0.1) continue; if (full.some((o) => insideInflated(o, m.x, m.z, 0.012))) sq = true; }
    flags.push(sq); p = q;
  }
  return { path, squeeze: flags };
}

/** 道すじの途中が、障害物の中(広げない足あとの中)に、入っていないか(試験用)。入っている点の数を返す。 */
export function countInside(from, path, obstacles, step = 0.05) {
  let bad = 0, p = from;
  for (const q of path) {
    const len = Math.hypot(q.x - p.x, q.z - p.z), k = Math.max(1, Math.ceil(len / step));
    for (let i = 0; i <= k; i++) { const m = { x: p.x + ((q.x - p.x) * i) / k, z: p.z + ((q.z - p.z) * i) / k }; for (const o of obstacles) { const [u, v] = toLocal({ ...o, ...rotU(o) }, m.x, m.z); if (Math.abs(u) < o.hw - 0.01 && Math.abs(v) < o.hd - 0.01) { bad++; break; } } }
    p = q;
  }
  return bad;
}
