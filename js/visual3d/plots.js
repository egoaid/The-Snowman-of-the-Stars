// v1.195: 建築用の空き地。川の両側に1つずつ。シードと川の形から決まる(three.js に依存しない)。
export const PLOT = { feather: 4, sizes: [12, 11, 10, 9, 8] };
/** 川のどちら側か(+1 / -1)。いちばん近い川の点で、流れの向きに対する左右を見る。 */
export function sideOfRiver(x, z, line) {
  let best = 0, bd = Infinity;
  line.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } });
  const a = line[Math.max(0, best - 1)], b = line[Math.min(line.length - 1, best + 1)];
  return (b.x - a.x) * (z - line[best].z) - (b.z - a.z) * (x - line[best].x) >= 0 ? 1 : -1;
}
export function pickPlots({ line, riverEdgeDistanceAt, playableRadius, avoid = [], riseAt = () => 0 }) {
  const out = [];
  for (const side of [1, -1]) {
    for (const radius of PLOT.sizes) {
      let best = null;
      const lim = playableRadius - radius - 0.5;
      for (let x = -lim; x <= lim; x += 2) for (let z = -lim; z <= lim; z += 2) {
        if (Math.hypot(x, z) > lim || riverEdgeDistanceAt(x, z) < radius + 2 || sideOfRiver(x, z, line) !== side) continue;
        if (avoid.concat(out).some((o) => Math.hypot(o.x - x, o.z - z) < o.radius + radius + 1)) continue;
        const score = riseAt(x, z, radius);
        if (!best || score < best.score) best = { x, z, radius, side, score };
      }
      if (best) { out.push(best); break; }
    }
  }
  return out;
}
