// v1.205: 見守りの雪だるまが、気まぐれに建築で遊ぶ(家: 玄関から2階へ上り、戻って玄関先から飛び降りる / 橋: 渡って戻る)。
import { PARTS, BASE, saltbox } from '../builds.js';
export const U = 0.5;
/** 建築の中の目(gx,gz)を、世界の座標へ。 */
export function worldOf(parts, x, z, yaw) {
  const span = (a, k) => [Math.min(...parts.map((p) => p[a])), Math.max(...parts.map((p) => p[a] + PARTS[p.t].size[k]))];
  const [x0, x1] = span('x', 0), [z0, z1] = span('z', 2), c = Math.cos(yaw), s = Math.sin(yaw);
  return (gx, gz) => { const lx = (gx - (x0 + x1) / 2) * U, lz = (gz - (z0 + z1) / 2) * U; return { x: x + lx * c + lz * s, z: z - lx * s + lz * c }; };
}
/** 遊びの道順。遊べない建築は null。jump=その点まで飛ぶ。 */
export function routeFor(parts, x, z, yaw) {
  const at = worldOf(parts, x, z, yaw), P = (gx, gz, jump) => ({ ...at(gx, gz), jump: !!jump });
  const arch = parts.find((p) => PARTS[p.t].shape === 'arch');
  if (arch) { const [w, , len] = PARTS[arch.t].size, mx = arch.x + w / 2, a = arch.z - 2, b = arch.z + len + 2; return [P(mx, a), P(mx, arch.z + 1), P(mx, b - 3), P(mx, b), P(mx, b - 3), P(mx, arch.z + len / 2), P(mx, a)]; }
  const house = saltbox(), isHouse = parts.filter((p) => p.t !== BASE).length && house.filter((h) => PARTS[h.t].shape === 'stair').every((h) => parts.some((p) => p.t === h.t && p.x === h.x && p.z === h.z));
  if (!isHouse) return null;
  return [P(11, 24), P(11, 17), P(11, 13), P(11, 6), P(7, 6), P(7, 13.5), P(17, 13.5), P(21, 13.5), P(7, 13.5), P(7, 6), P(11, 6), P(11, 13), P(11, 16.5), P(18, 16.8), P(18, 23, true)];
}
/** step(dt) → { x, y, z, yaw, done }。surface(x,z,足元) は足場の高さ。 */
export function createPlay(route, start, surface, speed = 1.6) {
  const pos = { x: start.x, y: start.y, z: start.z, yaw: 0, done: false };
  let i = 0, hop = null;
  return {
    pos,
    step(dt) {
      const to = route[i]; if (!to) { pos.done = true; return pos; }
      const dx = to.x - pos.x, dz = to.z - pos.z, d = Math.hypot(dx, dz);
      if (d > 0.01) pos.yaw = Math.atan2(dx, dz);
      if (to.jump) { // ぴょんと飛び降りる
        hop = hop || { x: pos.x, y: pos.y, z: pos.z, t: 0, y1: surface(to.x, to.z, pos.y) };
        hop.t = Math.min(1, hop.t + dt / 0.9);
        pos.x = hop.x + (to.x - hop.x) * hop.t; pos.z = hop.z + (to.z - hop.z) * hop.t; pos.y = hop.y + (hop.y1 - hop.y) * hop.t + Math.sin(Math.PI * hop.t) * 0.9;
        if (hop.t >= 1) { hop = null; i++; }
        return pos;
      }
      const move = Math.min(d, speed * dt);
      if (d > 0.01) { pos.x += dx / d * move; pos.z += dz / d * move; }
      pos.y = surface(pos.x, pos.z, pos.y);
      if (d - move < 0.05) i++;
      return pos;
    },
  };
}
