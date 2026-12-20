// intro-room-core.js (v1.113) — 起動の「部屋の演出」のきまり。画面にも three.js にも依存しない(Nodeで試験できる)。
//   ・アプリは、部屋(全画面)から始まる。雪だるまはソファでくつろいでいる。部屋のものをクリックすると、雪だるまが動く。
//   ・パソコンのモニターをクリック → 椅子に座り、ブラウザを開いてゲームのサイトへ → 部屋の映像が、イージングで小さくなって右下のワイプになる。
//   ・ワイプをクリックすると、部屋が全画面に戻る。
//   このファイルは「数式・状態の遷移・行動の計画(歩く道すじ、座る、本を取る…)」だけを持つ。

import { ROOM, DEFAULT_LAYOUT, FURNITURE_BY_ID } from './room-layout.js';
import { FEATURES } from './feature-flags.js'; // v1.147: ラジオを直せるか
import { planRoute, planRouteStrict, planRouteSmart, inflate, insideInflated, SPOT_CLEAR, WALL } from './room-nav.js';
import { findStands, randomFreePoint, visitTargets as visitTargetsOf, validateSteps } from './room-autonomy.js'; // v1.127: 家具の大きさに依存しない行動の部品・計画の検査
export { ROOM }; // 部屋の広さ(m)。定義は room-layout.js(stream-room.js も同じものを使う)

// ---------------------------------------------------------------- イージング・矩形
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const lerp = (a, b, k) => a + (b - a) * k;
/** ゆっくり動き出し、ゆっくり止まる(全画面↔ワイプの動きに使う)。 */
export const easeInOutCubic = (t) => { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
export const smoothstep = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
/** 角度の差を -π〜π にして返す(いちばん近い回り方)。 */
export function angleDiff(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
export const lerpAngle = (a, b, k) => a + angleDiff(a, b) * k;

export const FULL_MS = 950; // 全画面↔ワイプの動きの長さ(ミリ秒)

/** ワイプの置き場所(16:9)。ふつうは右下、タッチ操作の端末は(右下にボタンがあるので)右上。 */
export function wipeRect(vw, vh, { coarse = false } = {}) {
  const margin = Math.max(8, Math.min(18, Math.round(Math.min(vw, vh) * 0.02)));
  let w = Math.max(168, Math.min(460, Math.round(vw * (coarse ? 0.3 : 0.25))));
  w = Math.min(w, Math.round(vw * 0.5), Math.round((vh * 0.4) * 16 / 9));
  w = Math.max(96, w);
  const h = Math.round((w * 9) / 16);
  return { x: vw - w - margin, y: coarse ? margin : vh - h - margin, w, h };
}
export const fullRect = (vw, vh) => ({ x: 0, y: 0, w: vw, h: vh });
export const lerpRect = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) });

/**
 * 表示の状態: 'room'(全画面の部屋)/ 'toWipe'(縮んでいく)/ 'wipe'(右下の小さな窓)/ 'toRoom'(広がっていく)。
 * progress() は「ワイプらしさ」0(全画面)〜1(ワイプ)を、イージングをかけて返す。
 */
export function createModeMachine({ start = 'room', duration = FULL_MS } = {}) {
  let mode = start === 'wipe' ? 'wipe' : 'room', t = mode === 'wipe' ? 1 : 0; // t: 0=全画面 … 1=ワイプ(線形)
  const dur = Math.max(100, duration) / 1000;
  return {
    get mode() { return mode; },
    /** 全画面の部屋 → ワイプ。すでにワイプか縮んでいる最中なら、何もしない。 */
    toWipe() { if (mode === 'room' || mode === 'toRoom') mode = 'toWipe'; return mode; },
    /** ワイプ → 全画面の部屋。 */
    toRoom() { if (mode === 'wipe' || mode === 'toWipe') mode = 'toRoom'; return mode; },
    /** すぐ切り替える(動きなし)。 */
    jump(m) { if (m === 'wipe') { mode = 'wipe'; t = 1; } else { mode = 'room'; t = 0; } },
    update(dt) {
      if (mode === 'toWipe') { t = Math.min(1, t + dt / dur); if (t >= 1) mode = 'wipe'; }
      else if (mode === 'toRoom') { t = Math.max(0, t - dt / dur); if (t <= 0) mode = 'room'; }
      return mode;
    },
    linear: () => t,
    progress: () => easeInOutCubic(t),
    /** 部屋が全画面のあいだ(動いている最中も含む)は、ゲームの操作を止める。 */
    isBlocking: () => mode !== 'wipe',
    isMoving: () => mode === 'toWipe' || mode === 'toRoom',
  };
}

// ---------------------------------------------------------------- 部屋の中の、場所(m)
//   v1.122: 場所(SPOTS)と本棚(SHELVES)は、家具の定義表(room-layout.js)から導く。以前は、ここに、座標を直接書いていた。
//   家具が動いた時(将来のドールハウス)は、makeLayout({ 家具のid: { x, z, ry } }) で作った layout を、planAction / tidy / route へ渡す。
//   渡さなければ、既定の配置(DEFAULT_LAYOUT。ここの SPOTS / SHELVES と同じ)。
export const SPOTS = DEFAULT_LAYOUT.spots;
/** 本棚(stream-room.js の置き方と同じ)。front=前を向く向き(ry)。w=横幅。 */
export const SHELVES = DEFAULT_LAYOUT.shelves;
export const SHELF_STAND = 0.82; // 棚の中心から、立つ場所までの距離(胴体の半径0.5+棚の奥行きの半分。腕が、伸びすぎない近さ)
/** 本棚の前に立つ場所と、本棚のほうを向く向き。lateral=棚の横方向のずらし(-1〜1)。 */
export function shelfStand(shelf, lateral = 0) {
  const fx = Math.sin(shelf.ry), fz = Math.cos(shelf.ry); // 棚の前の向き(世界)
  const lx = Math.cos(shelf.ry), lz = -Math.sin(shelf.ry); // 棚の横の向き(局所のx)
  const off = Math.max(-1, Math.min(1, lateral)) * Math.max(0, shelf.w / 2 - 0.65);
  return { x: shelf.x + fx * SHELF_STAND + lx * off, z: shelf.z + fz * SHELF_STAND + lz * off, yaw: Math.atan2(-fx, -fz) };
}

// ---------------------------------------------------------------- 行動の計画
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const same = (a, b) => dist(a, b) < 0.05;
/**
 * from → to の道すじ(途中の経由点つき)。近くても、遠くても、家具の足あと(layout.obstacles)をよけて、いちばん短い道を選ぶ(room-nav.js)。
 * v1.122: 以前は、部屋の真ん中(hub)と、机の裏の出入口(椅子の右側 x=1.25)を、手で決めていた。
 */
export function route(from, to, layout = DEFAULT_LAYOUT) { return planRoute(from, to, layout.obstacles); }
/** 道が引けなかった(家具で、ふさがれている)。行動を、取りやめる合図。 */
class NoRoute extends Error {}
const walkIn = (from, to, layout) => {
  if (same(from, to)) return null;
  const r = planRouteSmart(from, to, layout.obstacles); // v1.127.2: ふつうの体で通れなければ、お腹を引っ込めて通る
  if (!r) throw new NoRoute(`no route (${from.x.toFixed(2)},${from.z.toFixed(2)}) → (${to.x.toFixed(2)},${to.z.toFixed(2)})`); // v1.126: 家具を突き抜けて歩かず、行動を取りやめる
  return r.squeeze.some(Boolean) ? { t: 'walk', path: r.path, squeeze: r.squeeze } : { t: 'walk', path: r.path };
};

// ---------------------------------------------------------------- v1.127.5: 座る家具の仲間(ソファ・2つ目のソファ・安楽椅子)と、テレビを見る席
export const COUCHES = ['sofa', 'sofa2', 'armchair'];
export const isCouch = (seat) => COUCHES.includes(seat);
const couchesOf = (L) => COUCHES.filter((id) => L.byId[id] && L.spots[id]); // 置いてあって、座る場所の有る物
const nearestCouch = (L, p) => { const c = couchesOf(L); c.sort((a, b) => Math.hypot(L.spots[a].seat.x - p.x, L.spots[a].seat.z - p.z) - Math.hypot(L.spots[b].seat.x - p.x, L.spots[b].seat.z - p.z)); return c[0] || null; };
/** 2点の間(平面)を、背の高い(1m以上の)歩けない家具(ignore 以外)が、さえぎるか。 */
function blockedBetween(L, a, b, ignore) {
  for (const fp of L.footprints) {
    if (fp.kind !== 'solid' || !(fp.h > 1.0) || ignore.includes(fp.id)) continue;
    const ox = a.x - fp.cx, oz = a.z - fp.cz, dx = b.x - a.x, dz = b.z - a.z, c = Math.cos(fp.ry), sn = Math.sin(fp.ry);
    const o = [ox * c - oz * sn, ox * sn + oz * c], d = [dx * c - dz * sn, dx * sn + dz * c], lo = [-fp.hw, -fp.hd], hi = [fp.hw, fp.hd]; let t0 = 0, t1 = 1, hit = true;
    for (let i = 0; i < 2 && hit; i++) { if (Math.abs(d[i]) < 1e-12) { if (o[i] < lo[i] || o[i] > hi[i]) hit = false; continue; } let ta = (lo[i] - o[i]) / d[i], tb = (hi[i] - o[i]) / d[i]; if (ta > tb) { const q = ta; ta = tb; tb = q; } t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) hit = false; }
    if (hit) return true;
  }
  return false;
}
/**
 * テレビ(・ゲーム・ビデオ)を見られる席: テレビのほうを向いて座れるソファ・安楽椅子(距離 1.2〜5.2m・向きのずれ 57°以内・間に背の高い家具が無い)+ 床の席 'tv'(layout.spots.tv=床クッション、または、テレビの真ん前の床)。
 * テレビ台が無ければ、空。
 */
export function watchSeats(L) {
  const tv = L.byId.tvStand; if (!tv) return []; const tp = tv.place, out = [];
  for (const id of couchesOf(L)) {
    const sp = L.spots[id], d = Math.hypot(sp.seat.x - tp.x, sp.seat.z - tp.z); if (d < 1.2 || d > 5.2) continue;
    const a = sp.yaw - Math.atan2(tp.x - sp.seat.x, tp.z - sp.seat.z); if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > 1.0) continue;
    if (blockedBetween(L, sp.seat, tp, [id, 'tvStand'])) continue; out.push(id);
  }
  if (L.spots.tv) out.push('tv');
  return out;
}
/** テレビを見る席を、くじで選ぶ。向いて座れるソファ・安楽椅子が有れば、そちら(床の席は、ときどき)。 */
const pickWatchSeat = (L, rand) => { const ws = watchSeats(L), couches = ws.filter(isCouch), pool = couches.length && (!ws.includes('tv') || rand() >= 0.2) ? couches : ws; return pool[Math.floor(rand() * pool.length)]; };
const isWatchSeat = (L, seat) => !!seat && watchSeats(L).includes(seat);

/**
 * いまの状態から、あとかたづけ(立つ・ものを元の場所へ戻す・ヘッドセットを外す)の手順を作る。
 * st = { x, z, seat: null|'sofa'|'chair'|'floor', carry: null|'book'|'kb'|'cup'|'synth'|'headset', headset: 'desk'|'head'|'hand', synthAt: 'wall'|'floor'|'hand', cupAt: 'desk'|'table'|'hand' }
 * opt.cupTo = 'desk' なら、持っているカップは、机へ(これからパソコンへ行く時)。ふだんは、サイドテーブルへ。
 * 戻り値 { steps, pos }(あとかたづけが終わった時の位置)
 */
export function tidy(st, opt = {}) {
  const L = opt.layout || DEFAULT_LAYOUT, S = L.spots, walk = (a, b) => walkIn(a, b, L); // v1.122: 場所は、layout(家具の定義表)から
  const steps = []; let pos = { x: st.x, z: st.z }; let carry = st.carry;
  const go = (to) => { const w = walk(pos, to); if (w) steps.push(w); pos = { x: to.x, z: to.z }; };
  const putCup = (to0) => { const to = to0 === 'table' && !L.byId.sideTable ? 'desk' : to0, sp = to === 'desk' ? S.cupDesk : S.table;  go(sp.stand); steps.push({ t: 'face', yaw: sp.yaw }, { t: 'reach', target: sp.target }, { t: 'place', what: 'cup', at: to }); carry = null; }; // v1.127.4: サイドテーブルが無ければ、机の上へ
  const takeOffHeadset = () => { const sp = S.headsetDesk; go(sp.stand); steps.push({ t: 'face', yaw: sp.yaw }, { t: 'equip', on: false }, { t: 'place', what: 'headset', at: 'desk', target: sp.target }); };
  if (st.seat) {
    steps.push({ t: 'stand', seat: st.seat });
    pos = st.seat === 'floor' ? { ...S.floor.front } : st.seat === 'tv' && S.tv ? { ...S.tv.front } : isCouch(st.seat) && S[st.seat] ? { ...S[st.seat].front } : { ...S.chair.side };
    if (isCouch(st.seat) && S[st.seat] && carry === 'book') { steps.push({ t: 'face', yaw: S[st.seat].frontYaw }, { t: 'place', what: 'book', at: st.seat }); carry = null; } // ソファのほう(-x)を向いて、本を置く // 読んでいた本は、ソファの上へ
    if (st.seat === 'chair' && st.headset === 'head') takeOffHeadset();
    if (st.seat === 'floor' && st.synthAt === 'floor') { // 床のシンセを持ち上げて、壁へ立てかけ直す
      go(S.floor.pickup); steps.push({ t: 'face', yaw: S.floor.pickupYaw }, { t: 'reach', target: S.floor.synthReach }, { t: 'pick', what: 'synth', from: 'floor' }); carry = 'synth';
    }
  }
  if (carry === 'pad') { const sp = S.console; go(sp.stand); steps.push({ t: 'face', yaw: sp.yaw }, { t: 'reach', target: sp.padTarget }, { t: 'place', what: 'pad', at: 'console' }); carry = null; } // コントローラは、ゲーム機のところへ戻す
  if (carry === 'vhs') { const sp = S.vhsPile; go(sp.stand); steps.push({ t: 'face', yaw: sp.yaw }, { t: 'reach', target: sp.target }, { t: 'place', what: 'vhs', at: 'pile' }); carry = null; } // テープは、山へ戻す
  if (carry === 'kettle') { const sp = S.kettle; go(sp.stand); steps.push({ t: 'face', yaw: sp.yaw }, { t: 'reach', target: sp.target }, { t: 'place', what: 'kettle', at: 'mat' }); carry = null; } // ケトルベルは、マットへ戻す
  if (carry === 'cup') putCup(opt.cupTo === 'desk' ? 'desk' : 'table');
  if (carry === 'synth') { go(S.synth.stand); steps.push({ t: 'face', yaw: S.synth.yaw }, { t: 'place', what: 'synth', at: 'wall' }); carry = null; }
  if (carry === 'kb') { go(S.kb.stand); steps.push({ t: 'face', yaw: S.kb.yaw }, { t: 'place', what: 'kb', at: 'wall' }); carry = null; }
  if (carry === 'book') { const c = nearestCouch(L, pos); if (c) { go(S[c].front); steps.push({ t: 'face', yaw: S[c].frontYaw }, { t: 'place', what: 'book', at: c }); } carry = null; } // 立ったまま持っている(途中)。ソファの上へ置きに行く
  if (carry === 'headset') { const sp = S.headsetDesk; go(sp.stand); steps.push({ t: 'face', yaw: sp.yaw }, { t: 'place', what: 'headset', at: 'desk', target: sp.target }); carry = null; }
  if (!st.seat && st.headset === 'head') takeOffHeadset(); // 立ったまま着けている(途中)
  return { steps, pos };
}

/**
 * v1.123: 行動が成り立つのに、部屋に置いてある必要がある家具(room-layout.js の id)。ぜんぶ、置いてある時だけ、その行動を選べる。
 * (book は、本棚のどれか1つ + ソファ。)置いていない家具を使う行動は、計画が、空になる(部屋は、何もしない)。
 * 将来の新しい行動は、ここに「必要な家具」を足す。monitor(パソコン)・pcfeed(ショート動画)・pcchat(AIチャット)・doze(居眠り)は、デスク一式(初期から、ある)だけで成り立つ。window(窓際で外を眺める)は、窓(部屋そのもの)が要る。
 */
export const ACTION_NEEDS = {
  monitor: [], pcfeed: [], pcchat: [], window: ['window'], doze: [], sofa: ['sofa'], sofa2: ['sofa2'], armchair: ['armchair'], lamp: ['lampPumpkin'], keyboard: ['kb', 'sofa'], synth: ['synth', 'floorRug'],
  cup: ['cup'], kettle: ['kettle'], tv: ['tvStand'], vhs: ['tvStand', 'vhsPile'], console: ['tvStand', 'console'], // v1.127.4: cup は、サイドテーブルが要らない(無ければ、カップは、机の上へ置く)
  book: [],
  radio: ['radio'], repair: ['solderKit'], // v1.147: ラジオのスイッチ(壊れている間は、入れても、鳴らない)・はんだごて修理セット(壊れた電化製品を、直しに行く)
};
const SHELF_IDS = ['shelfR', 'shelfF1', 'shelfF2', 'shelfL'];
// ---------------------------------------------------------------- v1.147: 壊れている電化製品(地形に落ちている物は、壊れている。はんだごて修理セットで、直すと、使える)
/** 壊れていることがある家具(id)。直した印は、room_state の props[id].repaired = true。直す順番は、この並び。 */
export const BROKEN_IDS = ['synth', 'tvStand', 'console', 'radio'];
/** その行動を使うのに、壊れていてはいけない家具。 */
const WORKING_NEEDS = { synth: ['synth'], tv: ['tvStand'], vhs: ['tvStand'], console: ['tvStand', 'console'] };
/** その家具は、いま壊れているか。props を持たない layout(試験用の既定の部屋)は、壊れていないとみなす。 */
export function isBroken(layout, id) { return !!(layout && layout.byId && layout.byId[id] && layout.props && BROKEN_IDS.includes(id) && !(layout.props[id] && layout.props[id].repaired)); }
/** 置いてあって、壊れている物(直す順)。 */
export const brokenOnes = (layout) => BROKEN_IDS.filter((id) => isBroken(layout, id));
/** 直せる物か(ラジオは、移植が済むまで、直せない)。 */
export const canRepair = (id) => id !== 'radio' || !!FEATURES.radioRepairable;
/** 直す時に、立つ場所・向き・手を伸ばす先(家具ごと)。 */
export function repairSpot(layout, id) {
  const S = layout.spots;
  if (id === 'synth') return { stand: S.synth.stand, yaw: S.synth.yaw, target: S.synth.reach };
  if (id === 'tvStand') return { stand: S.tvDeck.stand, yaw: S.tvDeck.yaw, target: S.tvDeck.target };
  if (id === 'console') return { stand: S.console.stand, yaw: S.console.yaw, target: S.console.target };
  if (id === 'radio') return { stand: S.radio.stand, yaw: S.radio.yaw, target: S.radio.target };
  return null;
}
/** この layout で、その行動を計画できるか(必要な家具が、ぜんぶ置いてあるか)。 */
export function canPlan(action, layout = DEFAULT_LAYOUT) {
  if (!action || !(action.type in ACTION_NEEDS)) return false;
  if (!ACTION_NEEDS[action.type].every((id) => layout.byId[id])) return false;
  if (WORKING_NEEDS[action.type] && WORKING_NEEDS[action.type].some((id) => isBroken(layout, id))) return false; // v1.147: 壊れている電化製品は、使えない
  if (action.type === 'repair') return brokenOnes(layout).length > 0; // 直す物が、ある時だけ
  // v1.127.5: 本とコーヒーは、座れる家具(ソファ・2つ目のソファ・安楽椅子)の、どれか1つ。テレビ・ゲーム・ビデオは、テレビのほうを向いて座れる席(床の席でもよい=床クッションは、要らない)
  const couches = couchesOf(layout).length;
  if (action.type === 'book') return couches > 0 && layout.shelves.length > 0; // v1.153: 本が入っている本棚が、有る時だけ
  if (action.type === 'cup') return couches > 0;
  if (action.type === 'tv' || action.type === 'vhs' || action.type === 'console') return watchSeats(layout).length > 0;
  return true;
}
/** この layout で、選べる行動の種類(ACTION_NEEDS の名前)。 */
export function availableActions(layout = DEFAULT_LAYOUT) { return Object.keys(ACTION_NEEDS).filter((type) => canPlan({ type }, layout)); }

/**
 * クリックされたものに応じた、一連の手順。
 * action = { type: 'book', shelf: 'R'|'F1'|'F2'|'L' } | { type: 'keyboard' } | { type: 'monitor' } | { type: 'sofa' }
 * st = { x, z, seat, carry, launched }。手順の種類:
 *   walk{path} / face{yaw} / sit{seat} / stand{seat} / reach / pick{what} / place{what,at} / camera{view} / do{what,dur} / emit{event}
 */
export function planAction(action, st, rand = Math.random, layout = DEFAULT_LAYOUT) {
  // v1.127: どんな時も、例外を外へ出さない(計画が作れなければ、空 = 何もしない)。道が無い(NoRoute)のは、ふつうのこと。それ以外の失敗は、報告だけして、空にする。
  try {
    const steps = action && (action.type === 'visit' || action.type === 'wander') ? planGeneric(action, st, rand, layout) : planActionInner(action, st, rand, layout);
    if (!validateSteps(steps)) { reportPlanError(new Error('invalid plan'), action); return []; } // 数が壊れている・部屋のずっと外を歩く、計画は、実行しない
    return steps;
  } catch (e) { if (!(e instanceof NoRoute)) reportPlanError(e, action); return []; }
}
let planErrorHandler = (e, action) => { try { console.warn('[room] 行動の計画に失敗(何もしません)', action && action.type, e); } catch (x) { /* 報告できなくても、よい */ } };
/** 計画の失敗の、報告先を替える(試験・ログ用)。 */
export function setPlanErrorHandler(fn) { planErrorHandler = typeof fn === 'function' ? fn : () => {}; }
function reportPlanError(e, action) { try { planErrorHandler(e, action); } catch (x) { /* 報告の失敗は、無視 */ } }

// ---------------------------------------------------------------- v1.127: 家具の種類・大きさに依存しない、汎用の行動
//   専用の行動(本・ソファ・テレビ…)が無い家具(これから増える家具も)でも、雪だるまは、そばへ行って、向き合う(visit)。
//   専用の行動が、何も選べない部屋でも、自由に、歩きまわる(wander)。どちらも、家具の足あと(寸法)から、その場で、立つ場所を探す。
/** 'visit' の相手になる家具(歩けない物。初期から部屋にある物は、除く)。 */
export const visitTargets = (layout) => visitTargetsOf(layout, (id) => !!(FURNITURE_BY_ID[id] && FURNITURE_BY_ID[id].core));
/** 汎用の行動の種類(ACTION_NEEDS には、入れない: 専用の行動の一覧とは、別)。 */
export const GENERIC_ACTIONS = ['visit', 'wander'];
function planGeneric(action, st, rand, L) {
  const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
  if (action.type === 'wander') {
    const to = randomFreePoint(L, pos, rand); if (!to) return [];
    const w = walkIn(pos, to, L); if (w) steps.push(w);
    steps.push({ t: 'face', yaw: to.yaw }, { t: 'do', what: 'look', dur: 2.5 + rand() * 3.5 });
    return steps;
  }
  const fp = visitTargets(L).find((f) => f.id === action.id); if (!fp) return [];
  const cands = findStands(L, fp, { from: pos }); if (!cands.length) return [];
  const c = cands[Math.min(cands.length - 1, Math.floor(rand() * Math.min(2, cands.length)))]; // 近い2つのうちの、どちらか
  const w = walkIn(pos, c, L); if (w) steps.push(w);
  steps.push({ t: 'face', yaw: c.yaw }, { t: 'do', what: 'admire', dur: 3 + rand() * 4 });
  return steps;
}

function planActionInner(action, st, rand, layout) {
  if (!action || !canPlan(action, layout)) return []; // v1.123: 必要な家具が、置いていなければ、何もしない
  const L = layout, S = L.spots, walk = (a, b) => walkIn(a, b, L);
  if (action.type === 'monitor') {
    if (st.seat === 'chair') return [{ t: 'camera', view: 'monitor' }, { t: 'do', what: 'pc' }];
    const td = tidy(st, { cupTo: 'desk', layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const go = (to) => { const w = walk(pos, to); if (w) steps.push(w); pos = { x: to.x, z: to.z }; };
    if (st.cupAt === 'table' && st.carry !== 'cup' && L.byId.cup && L.byId.sideTable) { // サイドテーブルのカップを、先に、机へ移す
      go(S.table.stand); steps.push({ t: 'face', yaw: S.table.yaw }, { t: 'reach', target: S.table.target }, { t: 'pick', what: 'cup', from: 'table' });
      go(S.cupDesk.stand); steps.push({ t: 'face', yaw: S.cupDesk.yaw }, { t: 'reach', target: S.cupDesk.target }, { t: 'place', what: 'cup', at: 'desk' });
    }
    if ((st.headset || 'desk') === 'desk' && L.byId.headset) { // 机の上のヘッドセットを、頭にかけてから、座る
      const sp = S.headsetDesk; go(sp.stand); steps.push({ t: 'face', yaw: sp.yaw }, { t: 'reach', target: sp.target }, { t: 'pick', what: 'headset', from: 'desk' }, { t: 'equip', on: true });
    }
    go(S.chair.side);
    steps.push({ t: 'sit', seat: 'chair' }, { t: 'camera', view: 'monitor' }, { t: 'do', what: 'pc' });
    return steps;
  }
  // v1.125: 初期の部屋で成り立つ行動(自動行動で使う)。パソコンの新しい画面・窓際で外を眺める・居眠り
  if (action.type === 'pcfeed' || action.type === 'pcchat' || action.type === 'doze') {
    const dur = action.dur || (action.type === 'doze' ? 15 + rand() * 15 : 20 + rand() * 20), doing = { t: 'do', what: action.type, dur };
    if (st.seat === 'chair') return [doing]; // もう、パソコンの前にいる
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const w = walk(pos, S.chair.side); if (w) steps.push(w); pos = { ...S.chair.side };
    steps.push({ t: 'sit', seat: 'chair' }, doing);
    return steps;
  }
  if (action.type === 'window') { // 窓の前へ行って、外を眺める → もとの席へ戻る(ソファに座っていたら、ソファへ。それ以外は、パソコンの前へ)
    const back = isCouch(st.seat) && S[st.seat] ? st.seat : 'chair';
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const go = (to) => { const w = walk(pos, to); if (w) steps.push(w); pos = { x: to.x, z: to.z }; };
    go(S.window.stand); steps.push({ t: 'face', yaw: S.window.yaw }, { t: 'do', what: 'window', dur: action.dur || 10 + rand() * 10 });
    go(back === 'chair' ? S.chair.side : S[back].front); steps.push({ t: 'sit', seat: back });
    return steps;
  }
  if (action.type === 'cup') { // カップをクリック(または、読書中に飲みたくなる): カップを取って、ソファ(どれにするかは、雪だるまの気まぐれ)で飲む → サイドテーブルへ(無ければ、机の上へ)置く → (読書していたなら)本を取って再開
    if (st.carry === 'cup' && isCouch(st.seat)) return [];
    const couches = couchesOf(L); if (!couches.length) return [];
    const resume = st.carry === 'book' && isCouch(st.seat) && couches.includes(st.seat);
    const seat = resume ? st.seat : couches[Math.floor(rand() * couches.length)]; // 読書の続きなら、同じ席。そうでなければ、気まぐれ
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const go = (to) => { const w = walk(pos, to); if (w) steps.push(w); pos = { x: to.x, z: to.z }; };
    const from = st.cupAt === 'table' && L.byId.sideTable ? 'table' : 'desk', sp = from === 'table' ? S.table : S.cupDesk;
    go(sp.stand); steps.push({ t: 'face', yaw: sp.yaw }, { t: 'reach', target: sp.target }, { t: 'pick', what: 'cup', from });
    go(S[seat].front); steps.push({ t: 'sit', seat }, { t: 'do', what: 'drink', dur: DRINK_TOTAL(3) });
    steps.push({ t: 'stand', seat }); pos = { ...S[seat].front };
    { const home = L.byId.sideTable ? 'table' : 'desk', hs = home === 'table' ? S.table : S.cupDesk; go(hs.stand); steps.push({ t: 'face', yaw: hs.yaw }, { t: 'reach', target: hs.target }, { t: 'place', what: 'cup', at: home }); } // サイドテーブルへ。無ければ、机の上へ
    go(S[seat].front); steps.push({ t: 'sit', seat });
    if (resume) steps.push({ t: 'reach', target: S[seat].bookTarget }, { t: 'pick', what: 'book', from: seat, keep: true }, { t: 'do', what: 'read', dur: 40 + rand() * 40 });
    return steps;
  }
  if (action.type === 'radio') { // v1.147: ラジオのスイッチを入れる(壊れている間は、入れても、光らず、鳴らない)。そのあと、ソファなどへ
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const w = walk(pos, S.radio.stand); if (w) steps.push(w); pos = { ...S.radio.stand };
    steps.push({ t: 'face', yaw: S.radio.yaw }, { t: 'reach', target: S.radio.target }, { t: 'switchRadio' });
    { const c = couchesOf(L)[0]; if (c) { const w2 = walk(pos, S[c].front); if (w2) steps.push(w2); steps.push({ t: 'sit', seat: c }); } }
    return steps;
  }
  if (action.type === 'repair') { // v1.147: はんだごて修理セット: 壊れている電化製品の前へ、1つずつ行って、直す(直せない物は、「修理できませんでした」)
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    { const k = S.solderKit; const w = walk(pos, k.stand); if (w) steps.push(w); pos = { ...k.stand }; steps.push({ t: 'face', yaw: k.yaw }, { t: 'reach', target: k.target }, { t: 'do', what: 'takeKit', dur: 1.2 }); }
    for (const id of brokenOnes(L)) {
      const sp = repairSpot(L, id); if (!sp) continue;
      const w = walk(pos, sp.stand); if (w) steps.push(w); pos = { ...sp.stand };
      steps.push({ t: 'face', yaw: sp.yaw }, { t: 'reach', target: sp.target }, { t: 'do', what: 'solder', dur: 7.0 }, { t: 'repair', id, ok: canRepair(id) });
    }
    { const k = S.solderKit; const w = walk(pos, k.stand); if (w) steps.push(w); pos = { ...k.stand }; steps.push({ t: 'face', yaw: k.yaw }, { t: 'reach', target: k.target }, { t: 'do', what: 'putKit', dur: 1.2 }); }
    { const c = couchesOf(L)[0]; if (c) { const w2 = walk(pos, S[c].front); if (w2) steps.push(w2); steps.push({ t: 'sit', seat: c }); } }
    return steps;
  }
  if (action.type === 'lamp') { // ランプのスイッチを入れる(入っていれば、切る)。そのあと、ソファへ
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const w = walk(pos, S.lamp.stand); if (w) steps.push(w); pos = { ...S.lamp.stand };
    steps.push({ t: 'face', yaw: S.lamp.yaw }, { t: 'reach', target: S.lamp.target }, { t: 'toggle', what: 'lamp' });
    { const c = couchesOf(L)[0]; if (c) { const w2 = walk(pos, S[c].front); if (w2) steps.push(w2); steps.push({ t: 'sit', seat: c }); } } // ソファ(などの座れる家具)が、あれば、座る
    return steps;
  }
  if (action.type === 'synth') { // 大きなシンセ(14.2kg): 重そうに運んで、床へ寝かせ、床に座って弾く
    if (st.seat === 'floor' && st.synthAt === 'floor') return [];
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const w = walk(pos, S.synth.stand); if (w) steps.push(w); pos = { ...S.synth.stand };
    steps.push({ t: 'face', yaw: S.synth.yaw }, { t: 'reach', target: S.synth.reach }, { t: 'pick', what: 'synth', from: 'wall' });
    const w2 = walk(pos, S.floor.front); if (w2) steps.push({ ...w2, heavy: true });
    steps.push({ t: 'sit', seat: 'floor' }, { t: 'do', what: 'floorplay', dur: 80 + rand() * 60 }); return steps;
  }
  if (action.type === 'keyboard') {
    if (st.carry === 'kb' && st.seat === 'sofa') return []; // もう弾いている
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const w = walk(pos, S.kb.stand); if (w) steps.push(w); pos = { ...S.kb.stand };
    steps.push({ t: 'face', yaw: S.kb.yaw }, { t: 'reach' }, { t: 'pick', what: 'kb' });
    const w2 = walk(pos, S.sofa.front); if (w2) steps.push(w2);
    steps.push({ t: 'sit', seat: 'sofa' }, { t: 'do', what: 'play', dur: 90 + rand() * 60 });
    return steps;
  }
  const sitDown = (seat, extra) => { // 片づけてから、その席へ座る(extra=座ったあとの手順)
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const go = (to) => { const w = walk(pos, to); if (w) steps.push(w); pos = { x: to.x, z: to.z }; };
    return { steps, go, finish: () => { go(S[seat].front); steps.push({ t: 'sit', seat }, ...(extra || [])); return steps; } };
  };
  if (action.type === 'sofa2') { // 2つ目のソファ(右の壁ぎわ)をクリック: 座ってくつろぐ
    if (st.seat === 'sofa2') return []; return sitDown('sofa2').finish();
  }
  if (action.type === 'armchair') { // 安楽椅子をクリック: 座ってくつろぐ(v1.127.5)
    if (st.seat === 'armchair') return []; return sitDown('armchair').finish();
  }
  // v1.127.5: テレビ・ビデオ・ゲームは、テレビのほうを向いて座れる席から選ぶ(ソファ・安楽椅子・床。床クッションが無くても、テレビの真ん前の床)
  if (action.type === 'tv') { // テレビデオをクリック: テレビを向いて座って、いま入っているテープの映画を見る
    if (st.activity === 'watch' && st.carry !== 'pad' && isWatchSeat(L, st.seat)) return [];
    const seat = pickWatchSeat(L, rand); if (!seat) return [];
    return sitDown(seat, [{ t: 'do', what: 'watch', dur: 70 + rand() * 50 }]).finish();
  }
  if (action.type === 'vhs') { // ビデオテープの山をクリック: テープを1本取って、テレビデオに入れ替えて、座って、別の映画を見る
    const seat = pickWatchSeat(L, rand); if (!seat) return [];
    const sd = sitDown(seat); const steps = sd.steps; let at = null; const go = sd.go; void at;
    go(S.vhsPile.stand); steps.push({ t: 'face', yaw: S.vhsPile.yaw }, { t: 'reach', target: S.vhsPile.target }, { t: 'pick', what: 'vhs', from: 'pile' });
    go(S.tvDeck.stand); steps.push({ t: 'face', yaw: S.tvDeck.yaw }, { t: 'reach', target: S.tvDeck.target }, { t: 'place', what: 'vhs', at: 'deck' });
    go(S[seat].front); steps.push({ t: 'sit', seat }, { t: 'do', what: 'watch', dur: 70 + rand() * 50 }); return steps;
  }
  if (action.type === 'console') { // ゲーム機(コントローラ)をクリック: コントローラを持って、テレビの前に座って、ゲームをする
    if (st.carry === 'pad' && st.activity === 'game' && isWatchSeat(L, st.seat)) return [];
    const seat = pickWatchSeat(L, rand); if (!seat) return [];
    const sd = sitDown(seat); const steps = sd.steps; const go = sd.go;
    go(S.console.stand); steps.push({ t: 'face', yaw: S.console.yaw }, { t: 'reach', target: S.console.padTarget }, { t: 'pick', what: 'pad', from: 'console' });
    go(S[seat].front); steps.push({ t: 'sit', seat }, { t: 'do', what: 'game', dur: 80 + rand() * 60 }); return steps;
  }
  if (action.type === 'kettle') { // ケトルベルをクリック: 窓の前のマットで、ケトルベルを持ち上げて、筋トレ
    if (st.carry === 'kettle') return [];
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; let pos = td.pos;
    const w = walk(pos, S.kettle.stand); if (w) steps.push(w);
    steps.push({ t: 'face', yaw: S.kettle.yaw }, { t: 'reach', target: S.kettle.target }, { t: 'pick', what: 'kettle', from: 'mat' }, { t: 'do', what: 'workout', dur: 34 + rand() * 24 },
      { t: 'face', yaw: S.kettle.yaw }, { t: 'reach', target: S.kettle.target }, { t: 'place', what: 'kettle', at: 'mat' });
    return steps;
  }
  if (action.type === 'sofa') { // ソファをクリック: 座ってくつろぐ
    if (st.seat === 'sofa') return [];
    const td = tidy(st, { layout: L }); const steps = [...td.steps]; const w = walk(td.pos, S.sofa.front); if (w) steps.push(w);
    steps.push({ t: 'sit', seat: 'sofa' }); return steps;
  }
  if (action.type === 'book') {
    if (action.shelf && !L.shelves.find((s) => s.id === action.shelf)) return []; // v1.153: 本が入っていない(空の)本棚では、本を取れない
    const shelf = L.shelves.find((s) => s.id === action.shelf) || L.shelves[0];
    // v1.126.1: 本棚の前に立つ場所は、棚の幅の中で、ずらして選ぶ(まず、くじ。そこが、他の家具にふさがれていたり、歩いて行けなければ、真ん中・左右へ)
    const shelfFurn = 'shelf' + shelf.id, others = inflate(L.obstacles.filter((o) => o.id !== shelfFurn), SPOT_CLEAR);
    const standFree = (p) => p.x >= ROOM.x0 + WALL && p.x <= ROOM.x1 - WALL && p.z >= ROOM.z0 + WALL && p.z <= ROOM.z1 - WALL && !others.some((o) => insideInflated(o, p.x, p.z));
    const pickStand = (from) => { for (const lat of [rand() * 2 - 1, 0, -0.5, 0.5, -1, 1]) { const stand = shelfStand(shelf, lat); if (!standFree(stand)) continue; try { return { stand, w: walk(from, stand) }; } catch (e) { if (!(e instanceof NoRoute)) throw e; } } throw new NoRoute('no free stand at the shelf'); };
    let steps = [], pos, stand;
    if (st.carry === 'book') { // 読んでいる(持っている)本は、先に、この本棚へ戻す。そのあとで、別の本を取る
      pos = { x: st.x, z: st.z };
      if (st.seat) { steps.push({ t: 'stand', seat: st.seat }); pos = isCouch(st.seat) && S[st.seat] ? { ...S[st.seat].front } : { ...S.chair.side }; }
      const sw = pickStand(pos); stand = sw.stand; if (sw.w) steps.push(sw.w); pos = { x: stand.x, z: stand.z };
      steps.push({ t: 'face', yaw: stand.yaw }, { t: 'place', what: 'book', at: 'shelf', shelf: shelf.id });
    } else {
      const td = tidy(st, { layout: L }); steps = [...td.steps]; pos = td.pos;
      const sw = pickStand(pos); stand = sw.stand; if (sw.w) steps.push(sw.w); pos = { x: stand.x, z: stand.z };
      steps.push({ t: 'face', yaw: stand.yaw });
    }
    steps.push({ t: 'reach' }, { t: 'pick', what: 'book', shelf: shelf.id });
    const couch = nearestCouch(L, stand) || couchesOf(L)[0]; if (!couch) return []; // その本棚に、いちばん近い、座れる家具(ソファ・2つ目のソファ・安楽椅子)で読む
    const w2 = walk(pos, S[couch].front); if (w2) steps.push(w2);
    steps.push({ t: 'sit', seat: couch }, { t: 'do', what: 'read', dur: 70 + rand() * 50 });
    return steps;
  }
  return [];
}

/**
 * v1.125: 自動行動の監督役(最小版)が、次の行動を、くじで選ぶ。部屋で、選べる行動(availableActions)から選ぶ。
 *   ・monitor(ゲームを始めてしまう)と cup(飲みたくなった時だけ)は、選ばない。
 *   ・直前と同じ行動は、選ばない(選べる行動が、それだけなら、選ばない = null)。
 *   ・初期の部屋で成り立つ行動(pcfeed・pcchat・window・doze)は、他の行動より、選ばれやすい。
 * last = 直前に選んだ行動の type。rand = 0以上1未満の乱数。戻り値: 行動 { type, ... } か null。
 */
export const AUTO_WEIGHTS = { pcfeed: 3, pcchat: 3, window: 3, doze: 2, sofa: 1, lamp: 1, keyboard: 1, synth: 1, kettle: 1, tv: 1, vhs: 1, console: 1, sofa2: 1, armchair: 1, book: 1 };
export function pickAuto(layout, last, rand = Math.random) {
  const cands = availableActions(layout).filter((type) => (AUTO_WEIGHTS[type] || 0) > 0 && type !== last);
  if (!cands.length) return null;
  const total = cands.reduce((a, type) => a + AUTO_WEIGHTS[type], 0); let r = rand() * total, type = cands[cands.length - 1];
  for (const c of cands) { r -= AUTO_WEIGHTS[c]; if (r < 0) { type = c; break; } }
  if (type === 'book') { const shelves = layout.shelves; return { type, shelf: shelves[Math.floor(rand() * shelves.length)].id }; }
  return { type };
}

/**
 * v1.127: 自動行動の選び方(監督役が使う)。専用の行動(pickAuto)を、基本に、ときどき、家具のそばへ行って眺める(visit)。
 * 専用の行動が、何も選べない部屋では、必ず、何かする(visit か wander)。→ どんな配置でも、雪だるまは、ずっと、自由に動く。
 */
export function pickAutoSmart(layout, last, rand = Math.random) {
  const base = pickAuto(layout, last, rand), targets = visitTargets(layout);
  if (targets.length && last !== 'visit' && rand() < (base ? 0.2 : 0.6)) return { type: 'visit', id: targets[Math.floor(rand() * targets.length)].id };
  return base || { type: 'wander' };
}

/** 道すじの長さ(m)。 */
export function pathLength(from, path) {
  let len = 0, p = from; for (const q of path) { len += dist(p, q); p = q; } return len;
}

// ---------------------------------------------------------------- パソコンの画面の流れ(ブラウザを開く → URLを打つ → 読み込む → ページが出る)
export const PC = { open: 0.9, type: 1.7, enter: 0.4, load: 1.0, page: 0.9, hold: 0.6, back: 1.4 };
/** 最初の起動(fresh): ブラウザを開いてゲームのサイトへ。2回目以降(戻ってきた時): すぐ、ゲームの画面に切り替える短い流れ。 */
export function pcTotal(fresh) { return fresh ? PC.open + PC.type + PC.enter + PC.load + PC.page + PC.hold : PC.back; }
export function pcSequence(t, fresh) {
  if (!fresh) return { stage: 'game', open: 1, typed: 1, enter: 0, load: 1, page: 1, done: t >= PC.back };
  let u = t;
  const open = clamp01(u / PC.open); u -= PC.open;
  const typed = clamp01(u / PC.type); u -= PC.type;
  const enter = u >= 0 && u < PC.enter ? 1 : 0; u -= PC.enter;
  const load = clamp01(u / PC.load); u -= PC.load;
  const page = clamp01(u / PC.page); u -= PC.page;
  const done = u >= PC.hold;
  const stage = page > 0 ? 'page' : load > 0 ? 'load' : typed > 0 ? 'type' : 'open';
  return { stage, open, typed, enter, load, page, done };
}

// ---------------------------------------------------------------- 窓の外の街の、空と明かり(実時間)
const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mixC = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
// 時刻(0〜24)ごとの空: top=天頂 mid=中ほど hor=地平線 bld=ビルの色 glass=窓ガラス night=夜の度合い(明かり・星)
const SKY_KEYS = [
  { h: 0, top: hex(0x070a1c), mid: hex(0x141b3f), hor: hex(0x2a2f5e), bld: hex(0x1d2142), glass: hex(0x232a52), night: 1 },
  { h: 5, top: hex(0x0c1230), mid: hex(0x2b2f63), hor: hex(0x5b4a7a), bld: hex(0x252a52), glass: hex(0x2c3460), night: 0.9 },
  { h: 6.2, top: hex(0x34508f), mid: hex(0xd68f8a), hor: hex(0xffc58a), bld: hex(0x4a4f78), glass: hex(0x7d8fb6), night: 0.35 },
  { h: 8, top: hex(0x5f9be0), mid: hex(0xa9d1f2), hor: hex(0xe3f1fa), bld: hex(0x8b97b5), glass: hex(0x9cc3e6), night: 0 },
  { h: 16, top: hex(0x5f9be0), mid: hex(0xa9d1f2), hor: hex(0xf2f1e4), bld: hex(0x8b97b5), glass: hex(0x9cc3e6), night: 0 },
  { h: 17.8, top: hex(0x3f5fa8), mid: hex(0xe39a6a), hor: hex(0xffc47a), bld: hex(0x55507a), glass: hex(0xc6a07a), night: 0.25 },
  { h: 19.2, top: hex(0x141a45), mid: hex(0x5a3f78), hor: hex(0xd0695a), bld: hex(0x2f2b58), glass: hex(0x3a3a68), night: 0.8 },
  { h: 20.5, top: hex(0x070a1c), mid: hex(0x141b3f), hor: hex(0x2a2f5e), bld: hex(0x1d2142), glass: hex(0x232a52), night: 1 },
  { h: 24, top: hex(0x070a1c), mid: hex(0x141b3f), hor: hex(0x2a2f5e), bld: hex(0x1d2142), glass: hex(0x232a52), night: 1 },
];
/** 実時刻(時, 0〜24 の小数)から、空と街の色・夜の度合いを返す(色は [r,g,b] の0〜255)。 */
export function skyState(hour) {
  const h = ((hour % 24) + 24) % 24; let i = 0; while (i < SKY_KEYS.length - 2 && h >= SKY_KEYS[i + 1].h) i++;
  const a = SKY_KEYS[i], b = SKY_KEYS[i + 1], k = clamp01((h - a.h) / (b.h - a.h || 1));
  const kk = smoothstep(k); const o = {};
  for (const key of ['top', 'mid', 'hor', 'bld', 'glass']) o[key] = mixC(a[key], b[key], kk);
  o.night = a.night + (b.night - a.night) * kk; return o;
}

// ---------------------------------------------------------------- 振り子時計(実時間)
/** 時計の針の角度(rad。12時の向きが0、時計まわりが正)。 */
export function clockAngles(date) {
  const h = date.getHours() % 12, m = date.getMinutes(), s = date.getSeconds() + date.getMilliseconds() / 1000;
  return { hour: ((h + m / 60) / 12) * Math.PI * 2, minute: ((m + s / 60) / 60) * Math.PI * 2, second: (s / 60) * Math.PI * 2 };
}
/** 振り子の振れ角(rad)。周期2秒。 */
export const pendulumAngle = (tSec, amp = 0.2) => amp * Math.sin((tSec / 2) * Math.PI * 2);

// ---------------------------------------------------------------- 飲む動き(ソファで)。カップを口へ → 傾けて飲む → 戻す、を数回
export const DRINK = { lift: 1.1, sip: 1.7, lower: 1.1, rest: 1.3, lead: 0.6 };
export const DRINK_CYCLE = DRINK.lift + DRINK.sip + DRINK.lower + DRINK.rest;
export const DRINK_TOTAL = (n = 3) => DRINK.lead + n * DRINK_CYCLE;
/** t(秒)での、カップの位置(0=手元・1=口もと)・傾き(0〜1)・のけぞり(0〜1)・口を開けるか。 */
export function drinkState(t) {
  if (t < DRINK.lead) return { pos: 0, tilt: 0, headBack: 0, mouth: false, cycle: 0 };
  const u = (t - DRINK.lead) % DRINK_CYCLE, cycle = Math.floor((t - DRINK.lead) / DRINK_CYCLE);
  if (u < DRINK.lift) { const k = smoothstep(u / DRINK.lift); return { pos: k, tilt: k, headBack: k, mouth: false, cycle }; }
  const us = u - DRINK.lift; if (us < DRINK.sip) return { pos: 1, tilt: 1 + 0.15 * Math.sin(us * 3), headBack: 1, mouth: us > 0.3 && us < 1.1, cycle };
  const ud = us - DRINK.sip; if (ud < DRINK.lower) { const k = smoothstep(ud / DRINK.lower); return { pos: 1 - k, tilt: 1 - k, headBack: 1 - k, mouth: false, cycle }; }
  return { pos: 0, tilt: 0, headBack: 0, mouth: false, cycle };
}
