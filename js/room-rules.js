// room-rules.js (v1.126) — 部屋(My Room)の、家具の「配置のルール」。画面にも three.js にも依存しない(Nodeでも、アプリの中でも、動く)。
//   ドールハウスの編集画面は、家具を置く前に、必ず、ここで確かめる(厳格: ルールを破る置き方は、できない。手を離すと、元の場所へ戻る)。
//   目的は、プレイヤーが、どんな風に飾り付けても、雪だるまの自由行動が、止まらないこと。
//   ルール(problem の code):
//     outOfRoom       足あとが、部屋の壁の外へ、出ている
//     overlap         床の家具(歩けない物・低い物)どうしが、重なっている(敷物は、どこにでも重ねられる)
//     doorway         ドアの前(幅=ドアの幅、奥行き 0.9m)に、家具が、ある
//     openingBlocked  窓の前(奥行き 0.6m)に、窓の下端(0.8m)より背の高い家具が、ある
//     wallItemOnOpening  壁の飾りが、窓やドアに、かかっている
//     wallItemOverlap    壁の飾りどうしが、重なっている
//     wallBlocked     壁の飾りの前に、その飾りより背の高い家具が、ある(壁ぎわに、くっついている)
//     needsWall       壁に立てかける家具(MIDIキーボード・シンセ)が、壁についていない、または、向きが壁と合っていない
//     spotBlocked     雪だるまが立つ場所(家具ごとの「使う位置」)が、他の家具に、ふさがれている・壁に近すぎる
//     unreachable     椅子のわきから、その場所まで、歩ける道が、ない(お腹を引っ込めて通れる 0.2m を、あけて数える。v1.127.2: 以前は、0.35m)
//   「置いてよいか」は、置いたあとの配置が、置く前に無かった問題を、生まないか、で決める(置く前から、問題のある配置でも、悪化させなければ、置ける)。
import { ROOM, FURNITURE_BY_ID, OPENINGS, WALL_RANGE, isWallItem, isPlaceable } from './room-layout.js';
import { BODY, BODY_SQUEEZE, WALL, SPOT_CLEAR, inflate, insideInflated, planRouteStrict } from './room-nav.js';
import { normalizeState, layoutFromState, placeItem } from './room-state.js';
import { shelfStand } from './intro-room-core.js';

const PI = Math.PI;
export const EPS_OVERLAP = 0.01; // 1cm までの食い込みは、かまわない(モデルの端の丸み)
export const ROOM_TOL = 0.15; // 壁の外へ、はみ出してよい量(m)。足あとは、回した家具を囲む長方形なので、実物より、すこし大きい(テレビ台の角など)
export { SPOT_CLEAR }; // 定義は room-nav.js(行動の計画も、同じ値で、本棚の前の立つ場所を選ぶ)
const SPOT_KEYS = ['stand', 'front', 'side', 'pickup']; // 雪だるまが、歩いて行く場所(座る席・物を置く位置は、含まない)

// ---------------------------------------------------------------- 幾何
const axesOf = (r) => [[Math.cos(r.ry), -Math.sin(r.ry)], [Math.sin(r.ry), Math.cos(r.ry)]]; // 局所x軸・局所z軸(世界)
const projR = (r, ux, uz) => { const [[ax, az], [bx, bz]] = axesOf(r); return r.hw * Math.abs(ax * ux + az * uz) + r.hd * Math.abs(bx * ux + bz * uz); };
/** 回した長方形どうしが、eps より深く、重なっているか。 */
export function rectsOverlap(a, b, eps = EPS_OVERLAP) {
  for (const r of [a, b]) for (const [ux, uz] of axesOf(r)) { const d = Math.abs((b.cx - a.cx) * ux + (b.cz - a.cz) * uz); if (d >= projR(a, ux, uz) + projR(b, ux, uz) - eps) return false; }
  return true;
}
export function rectCorners(r) { const [[ax, az], [bx, bz]] = axesOf(r); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => ({ x: r.cx + ax * sx * r.hw + bx * sz * r.hd, z: r.cz + az * sx * r.hw + bz * sz * r.hd })); }
const aabbOf = (r) => { const c = rectCorners(r); return { x0: Math.min(...c.map((p) => p.x)), x1: Math.max(...c.map((p) => p.x)), z0: Math.min(...c.map((p) => p.z)), z1: Math.max(...c.map((p) => p.z)) }; };
const angDiff = (a, b) => { let d = (a - b) % (2 * PI); if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; return d; };
const WALL_ANGLE = { S: 0, N: PI, W: -PI / 2, E: PI / 2 }; // 壁に立てかける家具の、向き(局所 +z が、壁のほうを向く)

/** 壁の飾りの、壁に沿った範囲 [u0,u1] と、高さの範囲 [y0,y1]。 */
export function wallItemRect(f, place) { const b = f.box; return { wall: place.wall, u0: place.u - b.w / 2, u1: place.u + b.w / 2, y0: place.y + b.y0, y1: place.y + b.y1, depth: b.depth }; }
/** 床の足あとの、壁に沿った範囲と、壁までの距離。 */
function wallSide(fp, wall) {
  const a = aabbOf(fp);
  if (wall === 'W') return { u0: a.z0, u1: a.z1, dist: a.x0 - ROOM.x0 };
  if (wall === 'E') return { u0: a.z0, u1: a.z1, dist: ROOM.x1 - a.x1 };
  if (wall === 'N') return { u0: a.x0, u1: a.x1, dist: a.z0 - ROOM.z0 };
  return { u0: a.x0, u1: a.x1, dist: ROOM.z1 - a.z1 };
}

// ---------------------------------------------------------------- 説明(編集画面の、赤い表示用)
export const RULE_TEXT = {
  outOfRoom: '部屋の外に、はみ出します',
  overlap: '他の家具と、重なります',
  doorway: 'ドアの前は、ふさげません',
  openingBlocked: '窓の前に、背の高い家具は、置けません',
  wallItemOnOpening: '窓やドアに、かかります',
  wallItemOverlap: '他の壁の飾りと、重なります',
  wallBlocked: '壁の飾りが、家具に、隠れます',
  needsWall: '壁に立てかける家具です(壁にくっつけてください)',
  spotBlocked: '雪だるまが使う場所が、ふさがれます',
  unreachable: '雪だるまが、歩いて行けなくなります',
  notOwned: 'まだ、持っていません',
  needsParent: '先に、付く家具(ゲーム機はテレビ台、ランプは低い本棚)を、置いてください',
  notPlaceable: '置けません',
};
export const problemText = (p) => (RULE_TEXT[p.code] || p.code) + (p.other ? `(${p.other})` : '');
const keyOf = (p) => `${p.code}|${p.id}|${p.other || ''}|${p.detail || ''}`;

// ---------------------------------------------------------------- ルールの確認
/** 雪だるまが、歩いて行く場所の一覧 [{ id(家具), name(場所の名前), key, x, z }]。 */
export function walkPoints(layout) {
  const out = [];
  for (const e of layout.furniture) for (const [name, sp] of Object.entries(e.spots || {})) for (const key of SPOT_KEYS) if (sp[key] && Number.isFinite(sp[key].x)) out.push({ id: e.id, name, key, x: sp[key].x, z: sp[key].z });
  // 本棚の前に立つ場所(本を取る時)の、真ん中(v1.126.1)。計画は、棚の幅の中で、ずらした場所も選ぶが、その場所が、ふさがっていたら、他の場所を選ぶ。真ん中は、いつも、使える必要がある
  for (const sh of layout.shelves) { const e = layout.furniture.find((f) => f.shelfId === sh.id), st = shelfStand(sh, 0); out.push({ id: e.id, name: 'shelf', key: 'stand0', x: st.x, z: st.z }); }
  return out;
}

/**
 * レイアウトが、ルールを守っているか。戻り値: { ok, problems[{code,id,other?,detail?}] }。
 * opts.fast = true なら、歩ける道(unreachable)は、調べない(置き場所を探す時の、足切り用)。
 */
export function checkLayout(layout, opts = {}) {
  const problems = []; const seen = new Set();
  const add = (code, id, other, detail) => { const p = { code, id, other: other || null, detail: detail || '' }; const k = keyOf(p); if (!seen.has(k)) { seen.add(k); problems.push(p); } };
  const fps = layout.footprints;
  // 1) 壁の中に収まる
  for (const fp of fps) for (const c of rectCorners(fp)) if (c.x < ROOM.x0 - ROOM_TOL || c.x > ROOM.x1 + ROOM_TOL || c.z < ROOM.z0 - ROOM_TOL || c.z > ROOM.z1 + ROOM_TOL) { add('outOfRoom', fp.id); break; }
  // 2) 重ならない(敷物は、どこにでも)
  const solids = fps.filter((f) => f.kind !== 'flat');
  for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) { if (FURNITURE_BY_ID[solids[i].id].core && FURNITURE_BY_ID[solids[j].id].core) continue; /* デスクと椅子は、そういう配置 */ if (rectsOverlap(solids[i], solids[j])) add('overlap', solids[i].id, solids[j].id); }
  // 3) ドアの前・窓の前
  for (const [name, op] of Object.entries(OPENINGS)) {
    const north = op.wall === 'N', zone = { cx: (op.u0 + op.u1) / 2, cz: north ? ROOM.z0 + op.clear / 2 : ROOM.z1 - op.clear / 2, hw: (op.u1 - op.u0) / 2, hd: op.clear / 2, ry: 0 };
    for (const fp of solids) { if (op.y0 > 0 && !(fp.h > op.y0)) continue; if (rectsOverlap(fp, zone)) add(op.y0 > 0 ? 'openingBlocked' : 'doorway', fp.id, name); }
  }
  // 4) 壁の飾り
  const walls = layout.furniture.filter((e) => FURNITURE_BY_ID[e.id].mount === 'wall');
  for (let i = 0; i < walls.length; i++) {
    const a = walls[i], fa = FURNITURE_BY_ID[a.id], ra = wallItemRect(fa, a.place);
    for (const [name, op] of Object.entries(OPENINGS)) if (op.wall === ra.wall && ra.u0 < op.u1 && ra.u1 > op.u0 && ra.y0 < op.y1 && ra.y1 > op.y0) add('wallItemOnOpening', a.id, name);
    for (let j = i + 1; j < walls.length; j++) { const b = walls[j], rb = wallItemRect(FURNITURE_BY_ID[b.id], b.place); if (rb.wall === ra.wall && ra.u0 < rb.u1 - 0.02 && ra.u1 > rb.u0 + 0.02 && ra.y0 < rb.y1 - 0.02 && ra.y1 > rb.y0 + 0.02) add('wallItemOverlap', a.id, b.id); }
    for (const fp of solids) { if (!(fp.h > ra.y0)) continue; const ws = wallSide(fp, ra.wall); if (ws.dist <= ra.depth + 0.05 && ws.u0 < ra.u1 && ws.u1 > ra.u0) add('wallBlocked', a.id, fp.id); }
  }
  // 5) 壁に立てかける家具は、壁に
  for (const fp of fps) {
    if (!FURNITURE_BY_ID[fp.id].lean) continue;
    let best = null; for (const w of ['N', 'S', 'W', 'E']) { const d = wallSide(fp, w).dist; if (!best || d < best.d) best = { w, d }; }
    if (best.d > 0.25 || Math.abs(angDiff(fp.ry, WALL_ANGLE[best.w])) > 0.15) add('needsWall', fp.id, null, best.w);
  }
  // 6) 雪だるまが立つ場所は、空けておく
  const infl = inflate(layout.obstacles, SPOT_CLEAR), pts = walkPoints(layout);
  for (const p of pts) {
    const ex = new Set([p.id, FURNITURE_BY_ID[p.id].attachedTo].filter(Boolean)); for (const o of layout.furniture) if (FURNITURE_BY_ID[o.id].attachedTo === p.id) ex.add(o.id);
    for (const o of infl) if (!ex.has(o.id) && insideInflated(o, p.x, p.z)) add('spotBlocked', p.id, o.id, `${p.name}.${p.key}`);
    if (p.x < ROOM.x0 + WALL - 1e-6 || p.x > ROOM.x1 - WALL + 1e-6 || p.z < ROOM.z0 + WALL - 1e-6 || p.z > ROOM.z1 - WALL + 1e-6) add('spotBlocked', p.id, 'wall', `${p.name}.${p.key}`);
  }
  // 7) 歩ける道が、つながっている(椅子のわきから、全ての場所へ)
  if (!opts.fast && layout.spots.chair) {
    const root = layout.spots.chair.side;
    for (const p of pts) { if (p.name === 'chair') continue; if (problems.some((q) => q.code === 'spotBlocked' && q.id === p.id && q.detail === `${p.name}.${p.key}`)) continue; if (!planRouteStrict(root, p, layout.obstacles, { body: BODY_SQUEEZE })) add('unreachable', p.id, null, `${p.name}.${p.key}`); }
  }
  return { ok: problems.length === 0, problems };
}

/** 状態(room_state)が、ルールを守っているか。 */
export function checkState(state, opts) { const layout = layoutFromState(state); return { layout, ...checkLayout(layout, opts) }; }
/** 問題の集合(「置く前から、あった問題」との差を取るための、目印)。 */
export const baselineOf = (state, opts) => new Set(checkState(state, opts).problems.map(keyOf));

/**
 * 家具(id)を、place に置いてよいか(厳格)。置いたあとの配置が、置く前に無かった問題を、生まなければ、ok。
 * place = 床の家具は { x, z, ry }、壁の飾りは { u, y }。opts.baseline = baselineOf(state)(省くと、ここで計算する)。
 * 戻り値: { ok, problems(新しく生まれる問題), state(置いたあとの状態。ok でなければ、使わない) }。
 */
export function canPlace(state, id, place, opts = {}) {
  const s0 = normalizeState(state);
  if (!FURNITURE_BY_ID[id] || !isPlaceable(id)) return { ok: false, problems: [{ code: 'notPlaceable', id }], state: s0 };
  if (!s0.owned.includes(id)) return { ok: false, problems: [{ code: 'notOwned', id }], state: s0 };
  const def = FURNITURE_BY_ID[id];
  if (def.movable === false && !def.attachedTo) return { ok: false, problems: [{ code: 'notPlaceable', id }], state: s0 }; // デスク一式は、動かせない
  const s1 = placeItem(s0, id, def.movable === false ? undefined : place), base = opts.baseline || baselineOf(s0); // 他の家具に付く物(カップ・ゲーム機・ランプ)は、付く家具の場所に、決まる
  if (def.attachedTo && !s1.placed[id]) return { ok: false, problems: [{ code: 'needsParent', id, other: def.attachedTo }], state: s0 };
  const after = checkState(s1, { fast: opts.fast });
  const fresh = after.problems.filter((p) => !base.has(keyOf(p)));
  return { ok: fresh.length === 0, problems: fresh, state: s1 };
}

// ---------------------------------------------------------------- 置き場所を探す
const GRID = 0.25;
/** 候補の置き場所を、既定の場所に近い順に並べる。 */
export function candidatePlaces(id, step = GRID) {
  const f = FURNITURE_BY_ID[id], d = f.place, out = [];
  if (isWallItem(id)) { // v1.135: 既定の壁を先に、そのあと、ほかの壁(前面・左右・奥)も
    const first = [{ wall: d.wall, u: d.u, y: d.y }];
    for (const w of [d.wall, ...['N', 'W', 'E', 'S'].filter((x) => x !== d.wall)]) { const [u0, u1] = WALL_RANGE[w], arr = []; for (let u = u0; u <= u1 + 1e-9; u += step * 0.4) arr.push({ wall: w, u: +u.toFixed(3), y: d.y }); if (w === d.wall) arr.sort((a, b) => Math.abs(a.u - d.u) - Math.abs(b.u - d.u)); first.push(...arr); }
    return first; }
  const rots = [d.ry, d.ry + PI / 2, d.ry + PI, d.ry - PI / 2];
  if (f.lean) { // 壁に立てかける家具: 4つの壁ぎわを、順に
    const gap = f.foot.hd + 0.02;
    for (const w of ['N', 'S', 'W', 'E']) for (let t = 0; t <= 1.0001; t += 0.04) {
      const q = w === 'S' ? { x: ROOM.x0 + 0.3 + t * (ROOM.x1 - ROOM.x0 - 0.6), z: ROOM.z1 - gap } : w === 'N' ? { x: ROOM.x0 + 0.3 + t * (ROOM.x1 - ROOM.x0 - 0.6), z: ROOM.z0 + gap } : w === 'W' ? { x: ROOM.x0 + gap, z: ROOM.z0 + 0.3 + t * (ROOM.z1 - ROOM.z0 - 0.6) } : { x: ROOM.x1 - gap, z: ROOM.z0 + 0.3 + t * (ROOM.z1 - ROOM.z0 - 0.6) };
      out.push({ x: +q.x.toFixed(3), z: +q.z.toFixed(3), ry: WALL_ANGLE[w] });
    }
    out.unshift({ x: d.x, z: d.z, ry: d.ry }); // 既定の場所を、いちばん先に
  } else {
    for (let x = ROOM.x0; x <= ROOM.x1 + 1e-9; x += step) for (let z = ROOM.z0; z <= ROOM.z1 + 1e-9; z += step) for (const ry of rots) out.push({ x: +x.toFixed(3), z: +z.toFixed(3), ry });
    out.unshift({ x: d.x, z: d.z, ry: d.ry });
  }
  out.sort((a, b) => Math.hypot(a.x - d.x, a.z - d.z) + 0.05 * Math.abs(angDiff(a.ry, d.ry)) - (Math.hypot(b.x - d.x, b.z - d.z) + 0.05 * Math.abs(angDiff(b.ry, d.ry))));
  return out;
}
/**
 * 持っている家具(id)を、部屋に「追加」する時の、置き場所を探す(既定の場所が、ふさがっていれば、近くの空いた場所)。
 * 見つからなければ null(部屋が、いっぱい)。足切り(fast)で絞ってから、歩ける道まで、確かめる。
 */
export function suggestPlace(state, id, opts = {}) {
  const s0 = normalizeState(state); if (!FURNITURE_BY_ID[id] || !isPlaceable(id) || !s0.owned.includes(id)) return null;
  const def = FURNITURE_BY_ID[id]; if (def.movable === false) { if (!def.attachedTo) return null; const r = canPlace(s0, id, undefined); return r.ok ? r.state.placed[id] : null; } // 付く物は、付く家具の場所(置き場所は、動かせない)
  const base = baselineOf(s0); let tried = 0;
  for (const c of candidatePlaces(id, opts.step)) {
    if (opts.maxTries && ++tried > opts.maxTries) break;
    if (!canPlace(s0, id, c, { baseline: base, fast: true }).ok) continue;
    const full = canPlace(s0, id, c, { baseline: base }); if (full.ok) return full.state.placed[id];
  }
  return null;
}
/** 家具(id)を、ルールを守るまま、できるだけ近い場所へ寄せる(ドラッグ中の、吸着用)。置けなければ null。 */
export function nearestValid(state, id, want, opts = {}) {
  const s0 = normalizeState(state), base = baselineOf(s0), f = FURNITURE_BY_ID[id]; if (!f || !isPlaceable(id) || f.movable === false || !s0.owned.includes(id) || !want) return null;
  if (canPlace(s0, id, want, { baseline: base }).ok) return want;
  const step = opts.step || 0.1, rad = opts.radius || 1.0, wall = isWallItem(id);
  const cands = []; for (let dx = -rad; dx <= rad + 1e-9; dx += step) for (let dz = wall ? 0 : -rad; dz <= (wall ? 0 : rad) + 1e-9; dz += step) cands.push(wall ? { u: want.u + dx, y: want.y } : { x: want.x + dx, z: want.z + dz, ry: want.ry });
  cands.sort((a, b) => (wall ? Math.abs(a.u - want.u) - Math.abs(b.u - want.u) : Math.hypot(a.x - want.x, a.z - want.z) - Math.hypot(b.x - want.x, b.z - want.z)));
  for (const c of cands) if (canPlace(s0, id, c, { baseline: base, fast: true }).ok && canPlace(s0, id, c, { baseline: base }).ok) return c;
  return null;
}
