// room-camera.js (v1.127.4) — ワイプの画角に、雪だるまが、ちゃんと映っているかを確かめ、映っていなければ、見える位置へカメラを動かす。画面にも three.js にも依存しない(Nodeで試験できる)。
//   使う場面: ドールハウスの編集を終えて、ワイプへ戻る時(机を動かすと、画角が、壁の外・家具の裏・窓際へ行って、雪だるまが、見えなくなることがある)。
//   見える = ① 画角の中に入っている ② カメラが、部屋の中で、家具の中ではない ③ カメラと雪だるまの間に、背の高い家具が、ない。
import { ROOM } from './room-layout.js';
import { isFree, inRoom } from './room-autonomy.js';
const PI = Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 雪だるまの、胸のあたり(カメラが狙う点)。snow = { x, z, y(座っている時の席の高さ), seat }。 */
export const chestOf = (snow) => [snow.x, (snow.y || 0) + (snow.seat ? 0.65 : 0.95), snow.z];

/** 点 p が、画角 view({pos,target,fov(縦, 度)})の、中ほどに入っているか。aspect = 横/縦。 */
export function inView(view, aspect, p, margin = 0.85) {
  const f = norm(sub(view.target, view.pos)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f), q = sub(p, view.pos), z = dot(q, f); if (z < 0.2) return false;
  const tv = Math.tan((view.fov * PI) / 360), th = tv * aspect; return Math.abs(dot(q, r)) / z <= th * margin && Math.abs(dot(q, u)) / z <= tv * margin;
}

/** カメラ(from)から雪だるまの胸(to)を結ぶ線が、背の高い足あとに、さえぎられるか。 */
export function occluded(layout, from, to) {
  for (const fp of layout.footprints || []) {
    if (fp.kind !== 'solid' || !(fp.h > 0.3)) continue;
    const ax = Math.cos(fp.ry), az = -Math.sin(fp.ry), bx = Math.sin(fp.ry), bz = Math.cos(fp.ry);
    const ox = from[0] - fp.cx, oz = from[2] - fp.cz, dx = to[0] - from[0], dz = to[2] - from[2];
    const o = [ox * ax + oz * az, ox * bx + oz * bz], d = [dx * ax + dz * az, dx * bx + dz * bz], lo = [-fp.hw, -fp.hd], hi = [fp.hw, fp.hd];
    let t0 = 0, t1 = 1, hit = true;
    for (let i = 0; i < 2 && hit; i++) { if (Math.abs(d[i]) < 1e-12) { if (o[i] < lo[i] || o[i] > hi[i]) hit = false; continue; } let ta = (lo[i] - o[i]) / d[i], tb = (hi[i] - o[i]) / d[i]; if (ta > tb) { const s = ta; ta = tb; tb = s; } t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) hit = false; }
    if (!hit) continue;
    const yAt = (t) => from[1] + (to[1] - from[1]) * t; if (Math.min(yAt(t0), yAt(t1)) < fp.h) return true; // 線が、家具の背より、低い所を通る
  }
  return false;
}

const goodCamera = (layout, view, aspect, snow) => {
  const t = chestOf(snow), c = view.pos; if (!inRoom(c[0], c[2], 0.1) || c[1] < 0.3 || c[1] > ROOM.h - 0.2) return false;
  if (!isFree(layout, c[0], c[2], 0.12)) return false; // 家具の中にいない
  return inView(view, aspect, t) && !occluded(layout, c, t);
};
/**
 * 画角 view で、雪だるまが見えるなら、そのまま。見えなければ、雪だるまの正面(なければ、まわり)の、見える位置へ動かした画角。
 * 戻り値 { view, moved(動かしたか) }。どこも見つからなければ、元の画角(moved: false)。
 */
export function ensureVisible(view, aspect, snow, layout) {
  if (goodCamera(layout, view, aspect, snow)) return { view, moved: false };
  const t = chestOf(snow), fov = Math.max(30, Math.min(48, view.fov || 40)), front = Math.atan2(Math.sin(snow.yaw || 0), Math.cos(snow.yaw || 0));
  const offs = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.2, -2.2, PI]; // 正面から、だんだん横・うしろへ
  for (const r of [1.9, 2.4, 1.5, 3.0]) for (const off of offs) {
    const a = front + off, c = [t[0] + Math.sin(a) * r, 1.45, t[2] + Math.cos(a) * r], v = { pos: c, target: t, fov };
    if (goodCamera(layout, v, aspect, snow)) return { view: v, moved: true };
  }
  return { view, moved: false };
}
