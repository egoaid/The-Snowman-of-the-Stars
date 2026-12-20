// room-rotation.js (v1.127.2) — 家具の回転の刻み・壁への吸着・背を壁へ向ける自動回転。画面にも three.js にも依存しない(Nodeで試験できる)。
//   ・回転の刻み(度): 家具ごとに、選べる角度が違う。ソファなどは 45° と 90° を選べる。本棚などは 90° だけ。
//   ・壁への吸着: 家具の縁が、壁の近く(SNAP_DIST)まで来ると、ほぼ密着(SNAP_GAP)まで、すっと寄る。
//   ・自動回転: 背のある家具(ソファ・本棚など)を、壁の近く(ORIENT_DIST)へドラッグすると、背を壁へ向けて、回る。→ 先に回さなくても、壁際へ置ける。
import { ROOM, FURNITURE_BY_ID } from './room-layout.js';
const PI = Math.PI;

/** 90° だけ回せる家具(大きな本棚・低い本棚・壁に立てかける物)。ほかの床の家具は、45° と 90° を選べる。 */
export const ROT_90_ONLY = ['shelfR', 'shelfF1', 'shelfF2', 'shelfL', 'kb', 'synth', 'desk'];
/** 選べる回転の刻み(度)。 */
export const rotSteps = (id) => (ROT_90_ONLY.includes(id) ? [90] : [45, 90]);
/** 背を壁へ向ける向きに、自動で回る家具。 */
export const WALL_BACKED = ['sofa', 'sofa2', 'armchair', 'shelfR', 'shelfF1', 'shelfF2', 'shelfL', 'tvStand'];
export const SNAP_DIST = 0.3, SNAP_GAP = 0.02, ORIENT_DIST = 0.9;
const WALL_RY = { N: 0, S: PI, W: PI / 2, E: -PI / 2 }; // その壁に、背を向ける時の ry(正面 = (sin ry, cos ry)。背は、その反対)

/** 家具 id を place({x,z,ry})に置いた時の足あと { cx, cz, hw, hd, ry }。足あとの定義が無い家具(壁の飾りなど)は null。 */
export function footAt(id, place) {
  const f = FURNITURE_BY_ID[id]; if (!f || !f.foot || place.x == null) return null;
  const ox = f.foot.ox * Math.cos(place.ry) + f.foot.oz * Math.sin(place.ry), oz = -f.foot.ox * Math.sin(place.ry) + f.foot.oz * Math.cos(place.ry);
  return { cx: place.x + ox, cz: place.z + oz, hw: f.foot.hw, hd: f.foot.hd, ry: place.ry };
}
/** 足あとを囲む、軸に平行な箱。 */
export function aabbOf(r) {
  const ax = Math.cos(r.ry), az = -Math.sin(r.ry), bx = Math.sin(r.ry), bz = Math.cos(r.ry), ex = Math.abs(ax) * r.hw + Math.abs(bx) * r.hd, ez = Math.abs(az) * r.hw + Math.abs(bz) * r.hd;
  return { x0: r.cx - ex, x1: r.cx + ex, z0: r.cz - ez, z1: r.cz + ez };
}
const gapTo = (b, wall) => (wall === 'N' ? b.z0 - ROOM.z0 : wall === 'S' ? ROOM.z1 - b.z1 : wall === 'W' ? b.x0 - ROOM.x0 : ROOM.x1 - b.x1);

/** 壁の近くへ来た、背のある家具の向きを、背が壁を向くように。戻り値 { ry, wall } か、近くに壁が無ければ null。 */
export function orientToWall(id, want) {
  if (!WALL_BACKED.includes(id)) return null; let best = null;
  for (const wall of ['N', 'S', 'W', 'E']) {
    const p = { ...want, ry: WALL_RY[wall] }, r = footAt(id, p); if (!r) return null; const g = gapTo(aabbOf(r), wall);
    if (g < ORIENT_DIST && (!best || g < best.g)) best = { ry: WALL_RY[wall], wall, g };
  }
  return best ? { ry: best.ry, wall: best.wall } : null;
}

/** 軸1本ぶんの吸着: g0 = 小さい側の壁との隙間、g1 = 大きい側の壁との隙間。動かす量(小さい側へ寄せるなら負・大きい側なら正)。 */
function snap1(g0, g1) {
  const n0 = g0 < SNAP_DIST && g0 > -0.05, n1 = g1 < SNAP_DIST && g1 > -0.05;
  if (n0 && (!n1 || g0 <= g1)) return -(g0 - SNAP_GAP);
  if (n1) return g1 - SNAP_GAP;
  return 0;
}
/** 壁の近く(SNAP_DIST 以内)の縁を、壁へ、ほぼ密着(SNAP_GAP)まで寄せる。x と z は、別々(角へも、寄る)。寄せた place を返す。 */
export function snapToWalls(id, want) {
  const r = footAt(id, want); if (!r) return want; const b = aabbOf(r);
  return { ...want, x: want.x + snap1(b.x0 - ROOM.x0, ROOM.x1 - b.x1), z: want.z + snap1(b.z0 - ROOM.z0, ROOM.z1 - b.z1) };
}
