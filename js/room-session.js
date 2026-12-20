// room-session.js (v1.158) — 部屋の状態(room_state)の、持ち方。家具の所有を、ユーザー・ワールドごとに、分ける。
//   家具の状態は、3段階だけ:
//     ① 未回収 = 地形に落ちているだけ。持ち物(しまってある家具)にも、my room にも、無い。
//     ② 回収済み = そのユーザーの、そのワールドで、拾った。持ち物(しまってある家具)に入る。my room には、まだ、出ない。
//     ③ 配置済み = 編集画面で、プレイヤーが、家具リストから追加した時だけ、my room に出る。
//   保存は、2つ:
//     ・全体共通(snowman.roomState.v1) = 初期セットの家具・机/窓/椅子の配置・飾り・窓の景色。地形の家具は、入れない。
//     ・ユーザー × ワールドごと(snowman.roomWorld.v1.<ユーザーid>.<ワールドid>) = そのワールドで拾った家具の、持ち物・配置・設定(修理した印)。
//   新しいユーザー・新しいワールドは、ワールド側の保存が、空なので、初期セットだけから、始まる。
//   ワールドの切り替えは、ページを読み込み直すので、起動のたびに、bindWorld で、いまのユーザー・ワールドへ結ぶ。
import { presetFirstTime, splitRoomState, composeRoomState, emptyWorldPart, withCollected, sanitizeWorldPart, repairItem } from './room-state.js';
import { loadRoomState, saveRoomState, loadWorldRoomPart, saveWorldRoomPart } from './room-store.js';

/**
 * @param {object} o
 * @param {Storage} [o.storage] localStorage(試験では、偽物)
 * @param {object|null} [o.roomSet] 試験用の ?roomset= の状態(保存しない。地形の家具は、持っていない物として、取り除く)
 */
export function createRoomSession({ storage, roomSet = null } = {}) {
  let base = splitRoomState(roomSet || loadRoomState(storage) || presetFirstTime()).base;
  let world = emptyWorldPart(), ids = null, state = composeRoomState(base, world);
  const persist = () => { if (roomSet) return; saveRoomState(base, storage); if (ids) saveWorldRoomPart(ids.userId, ids.worldId, world, storage); };
  const recompose = () => { state = composeRoomState(base, world); return state; };
  return {
    /** いまの部屋の状態(初期セット + このワールドで拾った家具)。 */
    state: () => state,
    /** いまのユーザー・ワールドへ結ぶ(ワールドが無ければ null)。そのワールドで拾った家具が、読み込まれる。 */
    bindWorld(userId, worldId) { ids = userId && worldId ? { userId, worldId } : null; world = ids ? loadWorldRoomPart(userId, worldId, storage) : emptyWorldPart(); return recompose(); },
    /** 編集画面などから、部屋の状態が変わった(保存する。base と world に分かれる)。 */
    commit(st) { const sp = splitRoomState(st); base = sp.base; world = ids ? sp.world : emptyWorldPart(); recompose(); persist(); return state; },
    /** 拾った(世界の回収記録から戻す時も、同じ)。持ち物に入る。my room には、置かない。 */
    collect(furnitureIds) { const before = JSON.stringify(world.owned); world = withCollected(world, ids ? (Array.isArray(furnitureIds) ? furnitureIds : [furnitureIds]) : []); if (JSON.stringify(world.owned) !== before) { recompose(); persist(); return true; } return false; },
    /** 壊れた電化製品を、直した。 */
    repair(id) { return this.commit(repairItem(state, id)); },
    /** 保存の中身(試験・確認用)。 */
    debug: () => ({ base, world, ids }),
  };
}
