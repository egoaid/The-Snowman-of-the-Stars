// room-store.js (v1.127) — 部屋の状態(room_state)の、保存と読み込み。ブラウザの localStorage(この端末・全ワールド共通)。
//   保存の範囲は「全ワールド共通」にした: My Room は、プレイヤーの家で、ワールド(main_game の地形)とは、別。
//   保存できない・壊れている時は、null(呼ぶ側が、既定の部屋にする)。Nodeでも、動く(localStorage が無ければ、何もしない)。
import { serializeRoomState, parseRoomState, splitRoomState, sanitizeWorldPart, emptyWorldPart } from './room-state.js';
export const ROOM_STATE_KEY = 'snowman.roomState.v1';
export function loadRoomState(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try { const t = storage && storage.getItem(ROOM_STATE_KEY); return t ? parseRoomState(t) : null; } catch (e) { return null; }
}
export function saveRoomState(state, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try { if (!storage) return false; storage.setItem(ROOM_STATE_KEY, serializeRoomState(splitRoomState(state).base)); return true; } catch (e) { return false; } // v1.158: 全体共通の保存には、地形の家具を、入れない
}
// ---- v1.158: ユーザー・ワールドごとの保存(地形から拾った家具の、持ち物・配置・設定)。キー: snowman.roomWorld.v1.<ユーザーid>.<ワールドid>
export const ROOM_WORLD_KEY = 'snowman.roomWorld.v1';
const worldKey = (userId, worldId) => `${ROOM_WORLD_KEY}.${userId}.${worldId}`;
export function loadWorldRoomPart(userId, worldId, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try { const t = storage && userId && worldId && storage.getItem(worldKey(userId, worldId)); return t ? sanitizeWorldPart(JSON.parse(t)) : emptyWorldPart(); } catch (e) { return emptyWorldPart(); }
}
export function saveWorldRoomPart(userId, worldId, part, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try { if (!storage || !userId || !worldId) return false; storage.setItem(worldKey(userId, worldId), JSON.stringify(sanitizeWorldPart(part))); return true; } catch (e) { return false; }
}
export function clearWorldRoomPart(userId, worldId, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try { if (storage && userId && worldId) storage.removeItem(worldKey(userId, worldId)); } catch (e) { /* 消せなくても、続ける */ }
}
