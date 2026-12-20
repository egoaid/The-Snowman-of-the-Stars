// dollhouse-edit-core.js (v1.127) — ドールハウスの編集画面の、中核。画面にも three.js にも依存しない(Nodeで試験できる)。
//   room_state(room-state.js)を、読み書きする「編集の1回ぶん」(セッション)。家具の選択・ドラッグ・回転・追加・しまう・元に戻す・まとめて入れ替え。
//   置いてよいかは、いつも room-rules.js の canPlace で確かめる(厳格: 置けない場所には、置けない。赤く表示され、手を離すと、元の場所へ戻る)。
//   光線(ray)は { o:[x,y,z], d:[x,y,z] }(世界座標。d は、長さ1でなくても、よい)。
//   当たり判定は、3Dの形ではなく、家具の足あと(layout.footprints)と、壁の飾りの枠から、求める。家具の大きさ・種類が、増えても、そのまま、動く。
import { ROOM, FURNITURE_BY_ID, isWallItem, isPlaceable, CORE_IDS, WALL_RANGE } from './room-layout.js';
import { normalizeState, placeItem, removeItem, layoutFromState, presetAllTidy, presetStarter, presetMinimal, setDecor, setWindowView } from './room-state.js';
import { canPlace, suggestPlace, nearestValid, baselineOf, wallItemRect, problemText } from './room-rules.js';
import { rotSteps, orientToWall, snapToWalls } from './room-rotation.js'; // v1.127.2: 回転の刻み・壁への吸着・自動回転

const PI = Math.PI;
const WALL_PLANE = { N: { axis: 'z', at: ROOM.z0 }, S: { axis: 'z', at: ROOM.z1 }, W: { axis: 'x', at: ROOM.x0 }, E: { axis: 'x', at: ROOM.x1 } };
const wrap = (a) => { let r = a % (2 * PI); if (r > PI) r -= 2 * PI; if (r < -PI) r += 2 * PI; return r; };

/** 光線が、足あと(回した箱。高さ 0〜h)に当たる距離 t。当たらなければ null。 */
export function rayHitFootprint(ray, fp, minH = 0.06) {
  const ax = Math.cos(fp.ry), az = -Math.sin(fp.ry), bx = Math.sin(fp.ry), bz = Math.cos(fp.ry);
  const px = ray.o[0] - fp.cx, pz = ray.o[2] - fp.cz;
  const o = [px * ax + pz * az, ray.o[1], px * bx + pz * bz], d = [ray.d[0] * ax + ray.d[2] * az, ray.d[1], ray.d[0] * bx + ray.d[2] * bz];
  const lo = [-fp.hw, 0, -fp.hd], hi = [fp.hw, Math.max(fp.h || 0, minH), fp.hd];
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) { if (o[i] < lo[i] || o[i] > hi[i]) return null; continue; }
    let ta = (lo[i] - o[i]) / d[i], tb = (hi[i] - o[i]) / d[i]; if (ta > tb) { const s = ta; ta = tb; tb = s; }
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return null;
  }
  return t0;
}

/** 光線が、壁の飾り(枠 u0〜u1 × y0〜y1)に当たる距離 t と、壁の上の位置 { u, y }。当たらなければ null。 */
export function rayHitWallRect(ray, rect, pad = 0.04) {
  const pl = WALL_PLANE[rect.wall]; if (!pl) return null;
  const k = pl.axis === 'z' ? 2 : 0, along = pl.axis === 'z' ? 0 : 2;
  if (Math.abs(ray.d[k]) < 1e-12) return null;
  const t = (pl.at - ray.o[k]) / ray.d[k]; if (!(t > 0)) return null;
  const u = ray.o[along] + t * ray.d[along], y = ray.o[1] + t * ray.d[1];
  if (u < rect.u0 - pad || u > rect.u1 + pad || y < rect.y0 - pad || y > rect.y1 + pad) return null;
  return { t, u, y };
}

/** 光線 と 水平な面 y = h の交点 { x, z }。向きが、水平に近い・後ろ向きなら null。 */
export function rayToPlane(ray, h) {
  if (Math.abs(ray.d[1]) < 1e-9) return null; const t = (h - ray.o[1]) / ray.d[1]; if (!(t > 0)) return null;
  return { x: ray.o[0] + t * ray.d[0], z: ray.o[2] + t * ray.d[2], t };
}
/** 光線 と 壁の面の交点 { u, y }(壁に沿った位置と高さ)。 */
export function rayToWall(ray, wall) {
  const pl = WALL_PLANE[wall]; if (!pl) return null; const k = pl.axis === 'z' ? 2 : 0, along = pl.axis === 'z' ? 0 : 2;
  if (Math.abs(ray.d[k]) < 1e-12) return null; const t = (pl.at - ray.o[k]) / ray.d[k]; if (!(t > 0)) return null;
  return { u: ray.o[along] + t * ray.d[along], y: ray.o[1] + t * ray.d[1], t };
}

const WALL_IN = { N: [0, 1], S: [0, -1], W: [1, 0], E: [-1, 0] }; // 壁の、部屋の内側を向く向き (x, z)
const wallHitOk = (w, g) => { const [u0, u1] = WALL_RANGE[w]; return g.u >= u0 - 0.2 && g.u <= u1 + 0.2 && g.y >= 0 && g.y <= ROOM.h + 0.1; };
/**
 * v1.135: 壁の飾りをドラッグする時、光線が、どの壁のどこに当たるか { wall, u, y, t }。壁は、4つのどれでも。
 *   いま掛かっている壁(cur)の上に、ポインタがあれば、その壁のまま(表からでも、裏からでも)。外れたら、部屋の内側の面に、光線が当たる壁のうち、いちばん手前。無ければ null。
 */
export function rayToWallAny(ray, cur) {
  if (cur) { const g = rayToWall(ray, cur); if (g && wallHitOk(cur, g)) return { wall: cur, ...g }; }
  let best = null;
  for (const w of ['N', 'S', 'W', 'E']) { const g = rayToWall(ray, w); if (!g || !wallHitOk(w, g)) continue; const n = WALL_IN[w]; if (ray.d[0] * n[0] + ray.d[2] * n[1] >= 0) continue; if (!best || g.t < best.t) best = { wall: w, ...g }; }
  return best;
}

const SOFT_IDS = ['sofa', 'sofa2', 'armchair', 'tvCushion', 'floorRug', 'rugRound', 'kettle', 'vhsPile'], METAL_IDS = ['floorLamp', 'floorLampR', 'lampPumpkin', 'plantCorner', 'radio', 'solderKit'];
/** 置いた時の音: { kind: 'soft' | 'wood' | 'metal', weight: 0〜1 }。重さは、足あとの体積から(大きい家具ほど、重く、ドンッと)。壁の飾りは、軽い。 */
export function placeSoundOf(layout, id) {
  const f = FURNITURE_BY_ID[id]; if (!f) return { kind: 'wood', weight: 0.3 };
  if (f.mount === 'wall') return { kind: 'wood', weight: 0.1 };
  const fp = (layout.footprints || []).find((q) => q.id === id), vol = fp ? fp.hw * fp.hd * 4 * Math.max(0.1, fp.h || 0.3) : 0.3;
  return { kind: SOFT_IDS.includes(id) ? 'soft' : METAL_IDS.includes(id) ? 'metal' : 'wood', weight: Math.max(0, Math.min(1, vol / 2)) };
}

/**
 * 編集の1回ぶん。initialState = room_state(正規化される)。
 * 戻り値のメソッドは、すべて、例外を出さない(壊れた入力でも、何も起きないだけ)。
 */
export function createEditSession(initialState, { maxUndo = 60 } = {}) {
  let state = normalizeState(initialState), selected = null, drag = null;
  const undoStack = [];
  const names = (id) => (FURNITURE_BY_ID[id] ? id : String(id));
  const push = () => { undoStack.push(state); if (undoStack.length > maxUndo) undoStack.shift(); };
  const commit = (next) => { push(); state = next; };

  const self = {
    get state() { return state; },
    get selected() { return selected; },
    get dragging() { return !!drag; },
    layout: () => layoutFromState(state),
    select(id) { selected = id && state.placed[id] ? id : null; return selected; },

    /** 光線が当たった、いちばん手前の家具 { id, t, point:[x,y,z], wall?, movable }。無ければ null。 */
    hitTest(ray) {
      try {
        const layout = layoutFromState(state); let best = null;
        const consider = (id, t, extra) => { if (!best || t < best.t) best = { id, t, point: [ray.o[0] + ray.d[0] * t, ray.o[1] + ray.d[1] * t, ray.o[2] + ray.d[2] * t], ...extra }; };
        for (const fp of layout.footprints) { const t = rayHitFootprint(ray, fp, fp.kind === 'flat' ? 0.03 : 0.06); if (t != null) consider(fp.id, fp.kind === 'flat' ? t + 0.5 : t, {}); } // 敷物は、他の家具より、後(下)
        for (const e of layout.furniture) { const f = FURNITURE_BY_ID[e.id]; if (f.mount !== 'wall') continue; const h = rayHitWallRect(ray, wallItemRect(f, e.place)); if (h) consider(e.id, h.t, { wall: e.place.wall, wallPoint: { u: h.u, y: h.y } }); }
        if (best && FURNITURE_BY_ID[best.id] && FURNITURE_BY_ID[best.id].attachedTo && FURNITURE_BY_ID[best.id].foot && state.placed[FURNITURE_BY_ID[best.id].attachedTo]) best.id = FURNITURE_BY_ID[best.id].attachedTo; // 足あとの有る付属物(椅子)をつかんだら、付いている家具(机)をつかんだことにする
        if (best) best.movable = !!FURNITURE_BY_ID[best.id] && (FURNITURE_BY_ID[best.id].movable !== false);
        return best;
      } catch (e) { return null; }
    },

    /** ドラッグを始める。hit = hitTest の結果。動かせない物は、false。 */
    beginDrag(hit, ray) {
      try {
        if (drag || !hit || !hit.movable || !state.placed[hit.id]) return false;
        const id = hit.id, place = state.placed[id], base = baselineOf(state);
        if (isWallItem(id)) { const g = rayToWallAny(ray, place.wall); if (!g) return false; const same = g.wall === place.wall; drag = { id, wall: true, base, from: { ...place }, curWall: place.wall, du: same ? place.u - g.u : 0, dy: same ? place.y - g.y : 0, last: null }; }
        else { const h = hit.point[1], g = rayToPlane(ray, h); if (!g) return false; drag = { id, wall: false, base, from: { ...place }, planeY: h, dx: place.x - g.x, dz: place.z - g.z, ry: place.ry, last: null }; }
        selected = id; return true;
      } catch (e) { drag = null; return false; }
    },
    /** ドラッグ中。その位置に置くと、どうなるか { id, place, ok, problems[文字], state(見た目の状態) }。ここでは、確定しない。 */
    dragTo(ray) {
      try {
        if (!drag) return null; const id = drag.id; let want;
        if (drag.wall) { const g = rayToWallAny(ray, drag.curWall); if (!g) return drag.last; const same = g.wall === drag.from.wall; drag.curWall = g.wall; want = { wall: g.wall, u: g.u + (same ? drag.du : 0), y: g.y + (same ? drag.dy : 0) }; } // v1.135: 壁も、替えられる(前面の壁にも)
        else {
          const g = rayToPlane(ray, drag.planeY); if (!g) return drag.last; want = { x: g.x + drag.dx, z: g.z + drag.dz, ry: drag.ry };
          // v1.127.2: 壁の近くでは、背を壁へ向けて回り(自動回転)、壁へ寄る(吸着)。吸着で置けなくなる時は、吸着なしで試す
          const o = orientToWall(id, want); if (o) want = { ...want, ry: o.ry }; const snapped = snapToWalls(id, want);
          if (snapped.x !== want.x || snapped.z !== want.z) { const rs = canPlace(state, id, snapped, { baseline: drag.base }); if (rs.ok) want = snapped; }
        }
        const res = canPlace(state, id, want, { baseline: drag.base });
        const shown = res.state && res.state.placed[id] ? res.state : placeItem(state, id, want); // 置けなくても、見た目は、その位置(赤く表示)
        drag.want = want; drag.last = { id, place: shown.placed[id], ok: res.ok, problems: res.problems || [], state: shown };
        return drag.last;
      } catch (e) { return drag && drag.last; }
    },
    /** 手を離す。置けるなら、確定(元に戻せる)。置けなければ、元の場所のまま。 */
    endDrag() {
      try {
        if (!drag) return { committed: false, ok: false, problems: [] };
        const d = drag; drag = null; const last = d.last;
        if (last && last.ok && last.state) { const moved = JSON.stringify(last.place) !== JSON.stringify(d.from); if (moved) { commit(normalizeState(last.state)); return { committed: true, ok: true, problems: [], id: d.id }; } return { committed: false, ok: true, problems: [], id: d.id }; }
        return { committed: false, ok: false, problems: last ? last.problems : [], id: d.id };
      } catch (e) { drag = null; return { committed: false, ok: false, problems: [] }; }
    },
    cancelDrag() { drag = null; },

    /** 回す(床の家具。dir = +1 / -1。deg = 刻み(度)。その家具で選べない刻みは、使える最大の刻みにする)。壁の飾りは、回せない。回せない時は、少し(0.5m まで)ずらして、回す。 */
    rotate(id, dir = 1, deg = 90) {
      try {
        id = id || selected; if (!id || !state.placed[id]) return { ok: false, reason: 'needSel', problems: [] };
        if (isWallItem(id)) return { ok: false, reason: 'noWallRot', problems: [] };
        const steps = rotSteps(id), d = steps.includes(deg) ? deg : steps[steps.length - 1], p = state.placed[id], ry = wrap(p.ry + (dir < 0 ? -1 : 1) * (d * PI) / 180), want = { x: p.x, z: p.z, ry };
        let res = canPlace(state, id, want);
        if (!res.ok) { const np = nearestValid(state, id, want, { radius: 0.5 }); if (np) res = canPlace(state, id, np); } // 回せない時は、回せる所まで、少しずらす
        if (!res.ok) return { ok: false, reason: 'rule', problems: res.problems, id }; commit(normalizeState(res.state)); return { ok: true, problems: [], id };
      } catch (e) { return { ok: false, reason: 'error', problems: [] }; }
    },
    /** 部屋から外して、しまう(持ち物には、残る)。初期から部屋にある物は、しまえない。付いている物(ゲーム機など)も、外れる。 */
    remove(id) {
      try { id = id || selected; if (!id || !state.placed[id]) return { ok: false, reason: 'needSel' }; if (CORE_IDS.includes(id)) return { ok: false, reason: 'core', id };
        commit(removeItem(state, id)); if (selected === id) selected = null; return { ok: true, id };
      } catch (e) { return { ok: false, reason: 'error' }; }
    },
    /** しまってある家具を、部屋に置く(置ける場所を、探す)。置ける場所が無ければ、{ ok:false, reason:'full' }。 */
    add(id) {
      try {
        if (!id || !FURNITURE_BY_ID[id] || !isPlaceable(id) || !state.owned.includes(id) || state.placed[id]) return { ok: false, reason: 'notAvailable', id };
        const place = suggestPlace(state, id, { maxTries: 900 }); if (!place) return { ok: false, reason: 'full', id };
        const next = placeItem(state, id, place); if (!next.placed[id]) return { ok: false, reason: 'full', id };
        commit(next); selected = id; return { ok: true, id, place };
      } catch (e) { return { ok: false, reason: 'error', id }; }
    },
    /** しまってある(持っていて、置いていない)家具。初期から部屋にある物は、含まない。 */
    stored: () => state.owned.filter((id) => isPlaceable(id) && !state.placed[id] && !CORE_IDS.includes(id)),
    canUndo: () => undoStack.length > 0,
    undo() { if (!undoStack.length) return false; state = undoStack.pop(); drag = null; if (selected && !state.placed[selected]) selected = null; return true; },
    /** まとめて入れ替え(全部入り(持っている物だけ) / 初期セット / 殺風景)。持ち物は、減らない。 */
    applyPreset(name) {
      try {
        const next = name === 'all' ? presetAllTidy() : name === 'starter' ? presetStarter() : name === 'min' ? presetMinimal() : null; if (!next) return false;
        // v1.151: 持ち物(しまってある家具)は、増やさない。「全部入り」は、持っている物だけを、きれいに並べる。初期セット・殺風景は、初期セットの分だけ、持ち物に足す(最初から持っている物)。
        const owned = name === 'all' ? [...state.owned] : [...new Set([...state.owned, ...next.owned])];
        const placed = {}; for (const id of Object.keys(next.placed)) if (owned.includes(id)) placed[id] = next.placed[id];
        commit(normalizeState({ ...next, owned, placed, props: state.props, windowView: state.windowView, decor: state.decor })); selected = null; return true;
      } catch (e) { return false; }
    },
    /** v1.135: 窓の外の景色を選ぶ('A' = 東京ふうの夜景 / 'B' = ヨーロッパの街。B は、持っている時だけ)。元に戻せる。 */
    setWindowView(view) { try { if ((view !== 'A' && view !== 'B') || state.windowView === view) return { ok: false }; const next = setWindowView(state, view); if (next.windowView !== view) return { ok: false }; commit(next); return { ok: true, view }; } catch (e) { return { ok: false }; } },
    /** v1.135: 床の色(kind='floor')・壁紙の色(kind='wall')を選ぶ。元に戻せる。選択肢に無いid・同じ色なら、何もしない。 */
    setDecor(kind, id) {
      try { if ((kind !== 'floor' && kind !== 'wall') || typeof id !== 'string' || state.decor[kind] === id) return { ok: false }; const next = setDecor(state, { [kind]: id }); if (next.decor[kind] !== id) return { ok: false }; commit(next); return { ok: true, kind, id }; } catch (e) { return { ok: false }; }
    },
    /** 問題の説明(日本語)。 */
    problemTexts: (problems) => (problems || []).map(problemText),
    names,
  };
  return self;
}
