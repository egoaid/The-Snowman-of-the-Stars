// room-state.js (v1.124) — 「部屋の状態(room_state)」: どの家具を持っていて(owned)、どれを部屋に置いていて(placed)、どこに置いたか。
//   画面にも three.js にも依存しない(Nodeで試験できる)。部屋(My Room)も、将来のドールハウスの編集画面も、この1つのデータだけを読み書きする
//   (2つの部屋が、別々の状態を持って、あとから、そろえる、ということはしない)。
//   ・owned: 持っている物。初期から部屋にある物(デスク一式)と、Dollhouse に初めから入っている物(初期セット・初めから入っている未設置の物)と、
//     地形から回収して、家具リストに登録した物。同じ物を何個回収しても、1つ。
//   ・placed: 部屋に置いた物と、その置き場所。床の物は { x, z, ry }、壁の飾りは { wall, u, y }。置いた物は、必ず owned。
//     他の家具に付く物(ゲーム機=テレビ台の上・机の上の小物)は、付いている家具が置いてある時だけ、置ける。
//   ・props: 家具ごとの設定(カーペットの色・額の種類と色・コルクボードのメモなど)。単純な値だけ。
//   ・windowView: 窓の外の景色('A' = 東京ふうの街 / 'B' = 初めから入っている、もう1つの景色。まだ作っていない)。
//   ・初期から部屋にある物(core: デスク一式)は、いつも置いてあり、外せない。置き場所を動かせない物(movable:false)は、既定の場所のまま。
//   ここから、置いてある物だけのレイアウト(room-layout.js の makeLayout)を作り、部屋は、そのレイアウトで組み立てる。
//   3つの状態: ① Dollhouse を設置する前(presetMinimal: デスク一式だけ) ② Dollhouse を初めて開いた時(presetStarter: 壁の飾りなどの初期セットが現れ、
//   初期セットの未設置の物が、家具リストに入る) ③ 全部入り(presetAll: v1.123 までの部屋。試験・確認用)。
//   保存(セーブ)への組み込みは、ドールハウスの実装のとき(保存の範囲=ワールドごとか、共通か、を、そのとき決める)。ここでは、形(serialize/parse)だけ。
import { ROOM, FURNITURE, FURNITURE_BY_ID, CORE_IDS, makeLayout, idsBySource, isPlaceable, isWallItem, clampWall, isWallName, FLOOR_PRESETS, WALL_PRESETS, DEFAULT_DECOR } from './room-layout.js';

/** v1.151: 家具の入手の決まり(地形から拾った物だけが、持ち物になる)の版。この印が無い保存は、古い決まり(全部持っている)で作られているので、読み込む時に、拾っていない家具を、持ち物と配置から外す。 */
export const ACQ_VERSION = 3; // v1.156: 2 = 古い保存(「全部入り」の不具合で、初期セットの家具が、ぜんぶ並んでいた)を、初期の配置へ、一度だけ、戻した / v1.158: 3 = 地形の家具の所有は、ユーザーとワールドごとの保存へ分けた(全体共通の保存には、地形の家具を、入れない)
export const ROOM_STATE_VERSION = 3; // v1.135: decor(床の色・壁紙の色)を追加(古い版は、既定の色で読める)
const PI = Math.PI;
const MARGIN = 0; // 置き場所は、部屋の壁の中に収める(壁ぎわの家具=本棚などが、既定で壁にぴったり付くので、余白は、とらない)
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapAngle = (a) => { let r = a % (2 * PI); if (r > PI) r -= 2 * PI; if (r < -PI) r += 2 * PI; return r; };
const defaultPlace = (id) => ({ ...FURNITURE_BY_ID[id].place });
const known = (id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(FURNITURE_BY_ID, id);
const movable = (id) => known(id) && FURNITURE_BY_ID[id].movable !== false;
const ORDER = FURNITURE.map((f) => f.id);

const MAX_PROP_KEYS = 16, MAX_KEY = 40, MAX_STR = 2000;
/** 家具ごとの設定を、単純な値(文字・数・真偽)だけにする。キーは16個まで・文字は2000字まで。 */
export function sanitizeProps(p) {
  const out = {}; if (!p || typeof p !== 'object' || Array.isArray(p)) return out;
  let n = 0;
  for (const k of Object.keys(p)) {
    if (n >= MAX_PROP_KEYS) break; if (k.length === 0 || k.length > MAX_KEY) continue; const v = p[k];
    if (typeof v === 'string') out[k] = v.slice(0, MAX_STR); else if (isNum(v)) out[k] = v; else if (typeof v === 'boolean') out[k] = v; else continue;
    n++;
  }
  return out;
}

/** どんな入力も、正しい room_state にする(知らない家具は捨てる・数でない置き場所は既定へ・壁の外は内側へ・core は必ず置く・付く家具が無い物は外す)。 */
export function normalizeState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const owned = new Set(CORE_IDS), placed = {};
  if (Array.isArray(src.owned)) for (const id of src.owned) if (known(id)) owned.add(id);
  const srcPlaced = src.placed && typeof src.placed === 'object' && !Array.isArray(src.placed) ? src.placed : {};
  for (const id of Object.keys(srcPlaced)) {
    if (!known(id) || !isPlaceable(id)) continue;
    const q = srcPlaced[id], d = defaultPlace(id);
    if (isWallItem(id)) placed[id] = clampWall(q, d);
    else if (!movable(id) || !q || !isNum(q.x) || !isNum(q.z)) placed[id] = d;
    else placed[id] = { x: clamp(q.x, ROOM.x0 + MARGIN, ROOM.x1 - MARGIN), z: clamp(q.z, ROOM.z0 + MARGIN, ROOM.z1 - MARGIN), ry: isNum(q.ry) ? wrapAngle(q.ry) : d.ry };
    owned.add(id);
  }
  for (const id of CORE_IDS) if (!placed[id]) placed[id] = defaultPlace(id);
  for (const id of Object.keys(placed)) { const par = FURNITURE_BY_ID[id].attachedTo; if (par && !placed[par]) delete placed[id]; } // 付く家具が、置いてなければ、置けない(持ち物には、残る)
  const props = {}; const srcProps = src.props && typeof src.props === 'object' && !Array.isArray(src.props) ? src.props : {};
  for (const id of Object.keys(srcProps)) if (known(id) && owned.has(id)) { const sp = sanitizeProps(srcProps[id]); if (Object.keys(sp).length) props[id] = sp; }
  const ownedList = ORDER.filter((id) => owned.has(id));
  const windowView = src.windowView === 'B' && owned.has('viewB') ? 'B' : 'A';
  const sd = src.decor && typeof src.decor === 'object' ? src.decor : {};
  const decor = { floor: FLOOR_PRESETS.some((p) => p.id === sd.floor) ? sd.floor : DEFAULT_DECOR.floor, wall: WALL_PRESETS.some((p) => p.id === sd.wall) ? sd.wall : DEFAULT_DECOR.wall }; // 知らない色は、既定へ
  return { version: ROOM_STATE_VERSION, acq: ACQ_VERSION, owned: ownedList, placed, props, windowView, decor };
}

const stateOf = (ownedIds, placedIds) => { const placed = {}; for (const id of placedIds) placed[id] = defaultPlace(id); return normalizeState({ owned: ownedIds, placed }); };
/** ① Dollhouse を設置する前の部屋(デスク一式だけ。殺風景)。新しい世界は、ここから始まる。 */
export function presetMinimal() { return normalizeState({}); }
export const presetBeforeDollhouse = presetMinimal;
/** ② Dollhouse を、初めて開いた時: 設置済みの初期セット(壁の飾りなど)が現れ、初めから入っている未設置の物(緑のソファ・本棚セット・カーペット・クッション・MIDIキーボード・ジャックオーランタン・景色B)が、家具リストに入る。 */
export function presetStarter() { const starter = idsBySource('starter'); return stateOf([...CORE_IDS, ...starter, ...idsBySource('stock')], [...CORE_IDS, ...starter]); }
/** ③ 全部入り(v1.123 までの部屋と同じ。全家具が、既定の場所にある)。試験・確認用。 */
export function presetAll() { // v1.147: 全部入り(試験・確認用)では、壊れている電化製品(シンセ・テレビデオ・ゲーム機)は、直ってある。ラジオは、直せない(Harmonic Tapes の移植後)
  const placeable = ORDER.filter(isPlaceable); const st = stateOf(ORDER, placeable), props = { ...st.props }; for (const id of ['synth', 'tvStand', 'console']) props[id] = { ...(props[id] || {}), repaired: true }; return normalizeState({ ...st, props }); }
/**
 * ③' 全部入り(整理版 v1.127.1)。全家具が部屋にあり、しかも、どれも重ならず、雪だるまの歩ける道も、ふさがない。
 * presetAll は、v1.123 までの部屋そのもの(2つ目のソファ・安楽椅子・スタンド・本棚・観葉植物などが重なる)なので、編集の「全部入り」と、保存が無い時の部屋は、こちらを使う。
 * 3Dの部品は、既定の場所を原点に作ってあるため、既定の場所(room-layout.js)は、変えずに、ここで、置き場所だけ、ずらす。
 */
const TIDY_MOVES = {
  sofa2: { x: 3.05, z: 4.7, ry: -Math.PI / 2 }, armchair: { x: -2.7, z: -1.75, ry: 0 }, floorLampR: { x: 3.5, z: 6.0, ry: 0 },
  vhsPile: { x: 2.0, z: -1.95, ry: 0.4 }, sideTableR: { x: 3.25, z: 3.2, ry: 0 }, plantCorner: { x: -2.0, z: 6.2, ry: 0 }, clock: { wall: 'N', u: 2.1, y: 0.95 },
};
export function presetAllTidy() { let s = presetAll(); for (const [id, pos] of Object.entries(TIDY_MOVES)) s = placeItem(s, id, pos); return s; }
/**
 * v1.128: 初めての人の部屋(保存した部屋が、まだ無い時)。置き場所は、初期セット(簡素)。v1.150: 持ち物も、初期セットだけ(以前は、置ける家具ぜんぶ)。
 * ドールハウスを、地形で拾って置くまで、雪だるまの部屋は、簡素なまま。
 */
export function presetFirstTime() { return presetStarter(); } // v1.150: 初期セット(20点)だけ。地形に落ちている家具は、拾うと、家具リストに入る(ownItem)。
/** v1.150: 部屋を、初期の飾りつけに戻す。ただし、すでに拾った家具(持ち物)と、直した印は、残す。 */
export function resetRoomKeepOwned(state) { const st = presetStarter(), s = normalizeState(state || {}); const owned = [...new Set([...st.owned, ...s.owned])]; return normalizeState({ ...st, owned, props: s.props }); }
/** URL の ?roomset=min(minimal / bare)で、設置前の殺風景な部屋、?roomset=starter で、初期セットが入った部屋。それ以外は、全部入り。 */
export function resolveRoomSet(name) { const n = String(name == null ? '' : name).toLowerCase(); return n === 'min' || n === 'minimal' || n === 'bare' ? presetMinimal() : n === 'starter' ? presetStarter() : presetAll(); }

/** v1.147: 壊れている電化製品を、直す(props[id].repaired = true)。持っていない物は、そのまま。 */
export function repairItem(state, id) { const s = normalizeState(state); if (!known(id) || !s.owned.includes(id)) return s; return normalizeState({ ...s, props: { ...s.props, [id]: { ...(s.props[id] || {}), repaired: true } } }); }
/** v1.147: 持っている、壊れた電化製品のうち、直せる物(シンセ・テレビ台・ゲーム機)を、ぜんぶ直す(試験用)。ラジオは、直さない。 */
export function repairAll(state) { let s = normalizeState(state); for (const id of ['synth', 'tvStand', 'console']) s = repairItem(s, id); return s; }
/** 回収した物を、持ち物(家具リスト)へ登録する。同じ物は、何個でも、1つ。 */
export function ownItem(state, id) { const s = normalizeState(state); if (!known(id)) return s; return normalizeState({ ...s, owned: [...s.owned, id] }); }
/** 持っている物を、部屋に置く(pos を省くと、既定の場所。壁の飾りは { u, y })。持っていない物・置かない物(景色)は、置けない(そのまま)。 */
export function placeItem(state, id, pos) {
  const s = normalizeState(state); if (!known(id) || !isPlaceable(id) || !s.owned.includes(id)) return s;
  const d = defaultPlace(id), q = pos || {};
  const place = isWallItem(id) ? { wall: isWallName(q.wall) ? q.wall : d.wall, u: isNum(q.u) ? q.u : d.u, y: isNum(q.y) ? q.y : d.y } : { x: isNum(q.x) ? q.x : d.x, z: isNum(q.z) ? q.z : d.z, ry: isNum(q.ry) ? q.ry : d.ry };
  return normalizeState({ ...s, placed: { ...s.placed, [id]: place } });
}
/** 部屋に置いた物を、外す(持ち物には、残る)。core は、外せない。その家具に付いている物(テレビ台のゲーム機など)も、外れる。 */
export function removeItem(state, id) {
  const s = normalizeState(state); if (!known(id) || CORE_IDS.includes(id)) return s;
  const placed = { ...s.placed }; delete placed[id]; return normalizeState({ ...s, placed });
}
/** 家具ごとの設定(色・額の種類・メモなど)を、まるごと入れ替える。持っていない家具には、付けられない。 */
export function setProps(state, id, props) { const s = normalizeState(state); if (!known(id) || !s.owned.includes(id)) return s; return normalizeState({ ...s, props: { ...s.props, [id]: props } }); }
/** 窓の外の景色を選ぶ('B' は、持っている時だけ)。 */
export function setWindowView(state, view) { return normalizeState({ ...normalizeState(state), windowView: view }); }
/** v1.135: 床の色・壁紙の色を選ぶ({ floor?, wall? }。選択肢のid)。知らない色は、変えない。 */
export function setDecor(state, d) { const s = normalizeState(state), q = d || {}, okF = FLOOR_PRESETS.some((p) => p.id === q.floor), okW = WALL_PRESETS.some((p) => p.id === q.wall); return normalizeState({ ...s, decor: { floor: okF ? q.floor : s.decor.floor, wall: okW ? q.wall : s.decor.wall } }); } // 知らない色は、いまの色のまま
/** 置いてある物のid。 */
export const placedIds = (state) => Object.keys(normalizeState(state).placed);

/** room_state → 置いてある物だけのレイアウト。 */
export function layoutFromState(state) {
  const s = normalizeState(state);
  const layout = makeLayout(s.placed, { only: Object.keys(s.placed) });
  layout.windowView = s.windowView; layout.props = s.props; layout.decor = s.decor; // 部屋が、景色や家具の設定を読む
  return layout;
}

/** 保存用の文字列。 */
export function serializeRoomState(state) { return JSON.stringify(normalizeState(state)); }
/** 文字列 → room_state。壊れていたら null(呼ぶ側で、初期の部屋にする)。知らない版の物も、できる範囲で読む(v1 の物も読める)。 */
/** v1.151: 古い保存(acq の印が無い)から、地形に落ちている家具(まだ拾っていない物)を、持ち物・配置・設定から外す。拾った物は、ゲームを読み込む時に、持ち物へ戻る(onFurnitureSync)。 */
export function stripUncollected(o) {
  const out = { ...o }, collect = new Set(idsBySource('collect'));
  out.owned = Array.isArray(o.owned) ? o.owned.filter((id) => !collect.has(id)) : o.owned;
  if (o.placed && typeof o.placed === 'object' && !Array.isArray(o.placed)) { out.placed = {}; for (const id of Object.keys(o.placed)) if (!collect.has(id)) out.placed[id] = o.placed[id]; }
  if (o.props && typeof o.props === 'object' && !Array.isArray(o.props)) { out.props = {}; for (const id of Object.keys(o.props)) if (!collect.has(id)) out.props[id] = o.props[id]; }
  return out;
}
/** v1.156: 古い保存(acq が 2 より前)の、家具の置き場所を、初期の配置(壁の飾り5点)へ戻す。机・窓・椅子(CORE)の位置と、持ち物・設定・窓の景色・飾りは、そのまま。 */
export function resetToInitialArrangement(o) {
  const init = presetStarter(), placed = { ...init.placed }; const oldPlaced = o && o.placed && typeof o.placed === 'object' ? o.placed : {};
  for (const id of CORE_IDS) if (oldPlaced[id]) placed[id] = oldPlaced[id];
  return { ...o, placed };
}
/**
 * v1.157: 保存の読み込み。`acq`(家具の入手の決まりの版)が、現在の ACQ_VERSION より古い保存(印が無い物・acq=1 を含む)は、
 *   ① 地形に落ちている家具(未回収)を、持ち物・配置・設定から外し(stripUncollected)、② 配置を、初期の配置へ戻す(resetToInitialArrangement)。
 * 過去に実際に拾った家具は、ここでは失われても、ゲームを読み込む時に、世界側の回収記録から、持ち物(しまってある家具)へ戻る(scene3d の onFurnitureSync → ownItem)。戻っても、my room には、置かない。
 * 家具の状態は、3段階だけ: 未回収(どこにも無い)→ 回収済み(owned。しまってある家具)→ 配置済み(placed。my room に出る。編集画面で、プレイヤーが追加した時だけ)。
 */
export function parseRoomState(text) {
  try {
    let o = JSON.parse(text); if (!o || typeof o !== 'object') return null;
    if (!(o.acq >= ACQ_VERSION)) { // v1.158: acq が 3 より古い保存は、地形の家具(未回収)を外す。acq が 2 より古ければ、さらに、配置を、初期の配置へ戻す(acq=2 の、正常な配置は、残す)
      // 異常な保存の見分け方: 地形の家具を、10点以上、持ち物にしている(「全部入り」の不具合が、作った状態)。ふつうに遊んで、数点を拾った保存(acq=2)の配置は、残す。
      const hadCollect = Array.isArray(o.owned) ? o.owned.filter((id) => idsBySource('collect').includes(id)).length : 0;
      o = stripUncollected(o); if (!(o.acq >= 2) || hadCollect >= 10) o = resetToInitialArrangement(o);
    }
    return normalizeState(o);
  } catch (e) { return null; }
}

// ---------------------------------------------------------------- v1.158: 家具の所有を、ユーザー・ワールドごとに、分ける
/**
 * 部屋の状態を、2つに分ける。
 *   base  = 全体共通の保存へ(初期セットの家具・机/窓/椅子の配置・飾り・窓の景色)。地形の家具は、入れない。
 *   world = そのユーザーのそのワールドの保存へ(そのワールドで、拾った家具の、持ち物・配置・設定(修理した印))。
 */
export function splitRoomState(state) {
  const s = normalizeState(state), collect = new Set(idsBySource('collect')), only = (obj, keep) => { const o = {}; for (const id of Object.keys(obj || {})) if (collect.has(id) === keep) o[id] = obj[id]; return o; };
  return { base: normalizeState({ ...s, owned: s.owned.filter((id) => !collect.has(id)), placed: only(s.placed, false), props: only(s.props, false) }), world: { owned: s.owned.filter((id) => collect.has(id)), placed: only(s.placed, true), props: only(s.props, true) } };
}
/** ワールドごとの保存(world)の、形を整える。地形の家具だけを、残す。 */
export function sanitizeWorldPart(raw) {
  const collect = new Set(idsBySource('collect')), r = raw && typeof raw === 'object' ? raw : {}, pick = (obj) => { const o = {}; if (obj && typeof obj === 'object' && !Array.isArray(obj)) for (const id of Object.keys(obj)) if (collect.has(id)) o[id] = obj[id]; return o; };
  return { owned: [...new Set((Array.isArray(r.owned) ? r.owned : []).filter((id) => collect.has(id)))], placed: pick(r.placed), props: pick(r.props) };
}
export const emptyWorldPart = () => ({ owned: [], placed: {}, props: {} });
/** そのワールドで、拾った家具を、持ち物に足す(複数回でも、1つだけ。置かない)。 */
export function withCollected(world, ids) { const w = sanitizeWorldPart(world), collect = new Set(idsBySource('collect')); return { ...w, owned: [...new Set([...w.owned, ...(Array.isArray(ids) ? ids : []).filter((id) => collect.has(id))])] }; }
/** base と world から、いまの部屋の状態を作る。持っていない(拾っていない)地形の家具は、持ち物にも、配置にも、入らない。 */
export function composeRoomState(base, world) {
  const b = splitRoomState(base).base, w = sanitizeWorldPart(world);
  return normalizeState({ ...b, owned: [...b.owned, ...w.owned], placed: { ...b.placed, ...w.placed }, props: { ...b.props, ...w.props } });
}
