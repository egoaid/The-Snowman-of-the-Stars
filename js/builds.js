// v1.190: 建築(8×8×8)。部品の形と位置はアイテムIDに入るので、保存の形式は変えない。
export const N = 40, MAX_PARTS = 200; // v1.191: 目の細かさを4倍に(角材の太さ=1)
/** size・at は、マス(1)の中の大きさと中心。mat は使う材料。 */
export const PARTS = [
  { key: 'cube', mat: 'wood_cube', size: [4, 4, 4], ja: '立方体', en: 'Cube' },
  { key: 'pillar', mat: 'beam', size: [1, 4, 1], ja: '柱', en: 'Pillar' },
  { key: 'beamX', mat: 'beam', size: [4, 1, 1], ja: '梁(横)', en: 'Beam ↔' },
  { key: 'beamZ', mat: 'beam', size: [1, 1, 4], ja: '梁(奥)', en: 'Beam ↕' },
  { key: 'floor', mat: 'board', size: [4, 1, 4], ja: '床・屋根板', en: 'Floor' },
  { key: 'wallX', mat: 'board', size: [4, 4, 1], ja: '壁(正面)', en: 'Wall ↔' },
  { key: 'wallZ', mat: 'board', size: [1, 4, 4], ja: '壁(側面)', en: 'Wall ↕' },
];
// v1.199: 7〜10=階段(向き0〜3)、11〜14=斜め、15・16=窓
for (const [shape, mat, ja, en] of [['stair', 'wood_cube', '階段', 'Stairs'], ['slope', 'wood_cube', '斜め', 'Slope']]) for (let dir = 0; dir < 4; dir++) PARTS.push({ key: shape + dir, shape, dir, mat, size: [4, 4, 4], ja, en });
PARTS.push({ key: 'winX', shape: 'window', mat: 'glass', size: [4, 4, 1], ja: '窓(正面)', en: 'Window ↔' }, { key: 'winZ', shape: 'window', mat: 'glass', size: [1, 4, 4], ja: '窓(側面)', en: 'Window ↕' });
// v1.201: 17〜20=屋根瓦(向き0〜3)、21=ドア、22=床板、23=ランプ
for (let dir = 0; dir < 4; dir++) PARTS.push({ key: 'tile' + dir, shape: 'tile', dir, mat: 'roof_tile', size: [4, 4, 4], ja: '屋根瓦', en: 'Roof tiles' });
PARTS.push({ key: 'door', shape: 'door', mat: 'beam', size: [4, 4, 1], ja: 'ドア', en: 'Door' }, { key: 'board0', shape: 'floor', mat: 'board', size: [4, 1, 4], ja: '床板', en: 'Floorboard' }, { key: 'lamp', shape: 'lamp', mat: 'star_shard', size: [1, 1, 1], ja: 'ランプ', en: 'Lamp' });
// v1.203: 24=土台(1マス=約2m。地形に接する所。材料は、建てる時の石材1個)
PARTS.push({ key: 'base', shape: 'base', mat: 'none', size: [4, 1, 4], ja: '土台', en: 'Foundation' });
export const BASE = PARTS.length - 1;
/** 建てる時の石材の数。土台を置いていない建築は、全面の土台(64個)。 */
export const stoneFor = (parts) => parts.filter((p) => p.t === BASE).length || 64;
// v1.204: 25〜31=アーチ橋(長さ4〜10マス。前後の向き)
for (let cells = 4; cells <= 10; cells++) PARTS.push({ key: 'arch' + cells, shape: 'arch', cells, mat: 'wood_cube', size: [6, 1, cells * 4], ja: 'アーチ橋', en: 'Arch span' });
export const archType = (cells) => BASE + Math.max(4, Math.min(10, cells)) - 3;
/** 2つの土台の間に、長さを合わせたアーチ橋を置く(前後にそろっている時だけ)。 */
export function archBetween(a, b) {
  if (a.x !== b.x || a.z === b.z) return null;
  const z = Math.min(a.z, b.z), cells = (Math.abs(a.z - b.z) + 4) / 4;
  return Number.isInteger(cells) && cells >= 4 && cells <= 10 ? { x: Math.max(0, a.x - 1), y: 0, z, t: archType(cells) } : null;
}
/** アーチ橋(長さ約20m)。両端の土台だけが地面に接する。 */
export function bridge() { const a = { x: 1, y: 0, z: 0, t: BASE }, b = { x: 1, y: 0, z: 36, t: BASE }; return [a, b, archBetween(a, b)]; }
/** ソルトボックスハウス(二階建て。後ろの屋根が長い)。 */
export function saltbox() {
  const out = [], put = (t, x, y, z) => out.push({ x, y, z, t }), xs = [1, 5, 9, 13, 17, 21];
  for (const x of xs) { put(x === 5 || x === 17 ? 15 : 5, x, 0, 0); if (x !== 9) put(x === 1 || x === 21 ? 15 : 5, x, 0, 15); }
  for (const x of [0, 25]) for (const z of [0, 4, 8, 12]) { put(z === 8 ? 16 : 6, x, 0, z); put(3, x, 4, z); }
  for (const x of xs) for (const z of [0, 4, 8, 12]) if (!(x === 5 && z === 8)) put(4, x, 4, z);
  put(7, 5, 0, 8); // 2階へ上る階段
  for (const x of xs) put(x === 5 || x === 17 ? 15 : 5, x, 5, 15);
  for (const x of [0, 25]) for (const z of [4, 8, 12]) put(z === 12 ? 16 : 6, x, 5, z); // 4 は、屋根裏の妻壁
  for (const x of xs) { put(19, x, 9, 12); put(17, x, 9, 8); put(17, x, 5, 4); for (const z of [1, 5, 9, 11]) put(22, x, 0, z); } // 階段の下まで、床板
  put(21, 9, 0, 15); put(23, 13, 3, 16); // 玄関と、ポーチライト
  for (const [x, y, z] of [[1, 3, 6], [24, 3, 6], [1, 7, 12], [24, 7, 12]]) put(23, x, y, z);
  return out;
}
/** 部品は { x, y, z, t }。x,y,z は小さい側の角。 */
export function materialsOf(parts) { const m = {}; for (const p of parts) { const k = PARTS[p.t].mat; if (k !== 'none') m[k] = (m[k] || 0) + 1; } return m; }
const lo = (p, k) => [p.x, p.y, p.z][k], hi = (p, k) => lo(p, k) + PARTS[p.t].size[k];
const cross = (a, b, k) => lo(a, k) < hi(b, k) && lo(b, k) < hi(a, k);
// v1.202: 床板は、階段の下や、ほかの床板と重ねて敷ける
export const overlaps = (a, b) => (a.t === BASE) === (b.t === BASE) && !([a, b].some((p) => PARTS[p.t].shape === 'floor') && [a, b].every((p) => ['floor', 'stair'].includes(PARTS[p.t].shape))) && cross(a, b, 0) && cross(a, b, 1) && cross(a, b, 2);
/** 地面にあるか、下の木材に少しでも乗っている。 */
/** 面どうしが接している(角や辺だけの接触は、含まない)。 */
export const touches = (a, b) => [0, 1, 2].some((k) => (hi(a, k) === lo(b, k) || hi(b, k) === lo(a, k)) && [0, 1, 2].every((j) => j === k || cross(a, b, j)));
/** 地面にあるか、上下左右前後のどれかの面が、木材に接している。 */
export const supported = (p, parts) => p.y === 0 || parts.some((q) => q !== p && touches(p, q));
/** すべての部品が、接着をたどって地面まで届く(宙に取り残される物がない)。 */
export function grounded(parts) {
  const seen = new Set(parts.filter((p) => p.y === 0)), todo = [...seen];
  while (todo.length) { const a = todo.pop(); for (const b of parts) if (!seen.has(b) && touches(a, b)) { seen.add(b); todo.push(b); } }
  return seen.size === parts.length;
}
/** 作品の名前(形ごと)。この端末のブラウザに覚える。 */
const NAMES = 'snowman.buildNames.v1';
const names = () => { try { return JSON.parse(localStorage.getItem(NAMES)) || {}; } catch (e) { return {}; } };
export const getBuildName = (id) => names()[id] || '';
export function setBuildName(id, name) { try { const all = names(), n = String(name).trim().slice(0, 24); if (n) all[id] = n; else delete all[id]; localStorage.setItem(NAMES, JSON.stringify(all)); } catch (e) { /* 覚えられなくても、作品は残る */ } }
/**
 * 置く場所。base=指した部品(地面なら null)、point=指した点、normal=指した面の向き。
 * 面にぴったり付け、ほかの向きは、近ければ端をそろえる。
 */
export function snapPlace(t, base, point, normal) {
  const size = PARTS[t].size, v = [0, 1, 2].map((k) => {
    if (base && normal[k] > 0) return base.t === BASE && k === 1 ? 0 : hi(base, k); // 土台の上は、地面の高さから
    if (base && normal[k] < 0) return lo(base, k) - size[k];
    if (!base && k === 1) return 0;
    let m = Math.round(point[k] - size[k] / 2);
    if (base) { if (Math.abs(m - lo(base, k)) <= 1) m = lo(base, k); else if (Math.abs(m + size[k] - hi(base, k)) <= 1) m = hi(base, k) - size[k]; }
    return Math.max(0, Math.min(N - size[k], m));
  });
  return v.every((m, k) => m >= 0 && m + size[k] <= N) ? { x: v[0], y: v[1], z: v[2], t } : null;
}
export function encodeBuild(parts) { return 'build5_' + parts.map((p) => (((p.y * N + p.z) * N + p.x) * 32 + p.t)).sort((a, b) => a - b).map((n) => n.toString(36).padStart(5, '0')).join(''); }
/** 以前の建築のマス(c)を、今の細かい目に直す。 */
const fromCell = (x, y, z, t) => { const s = PARTS[t].size; return { x: x * 4 + Math.floor((4 - s[0]) / 2), y: y * 4 + (t === 2 || t === 3 ? 3 : 0), z: z * 4 + Math.floor((4 - s[2]) / 2), t }; };
/** v1.204: 土台の上の木材が1目浮いて保存された建築を、下ろす。 */
function settle(parts) {
  const rest = parts && parts.filter((p) => p.t !== BASE);
  return rest && rest.length && rest.length < parts.length && Math.min(...rest.map((p) => p.y)) === 1 ? parts.map((p) => (p.t === BASE ? p : { ...p, y: p.y - 1 })) : parts;
}
export function decodeBuild(id) { return settle(decodeRaw(id)); }
function decodeRaw(id) {
  if (typeof id !== 'string') return null;
  const m = /^build([2345])_([0-9a-z]+)$/.exec(id);
  if (m) {
    const w = m[1] === '2' ? 3 : m[1] === '5' ? 5 : 4, G = m[1] === '2' ? 8 : m[1] === '5' ? N : 32, B = +m[1] >= 4 ? 32 : 8, s = m[2], out = [];
    if (s.length % w || s.length / w > MAX_PARTS) return null;
    for (let i = 0; i < s.length; i += w) {
      const n = parseInt(s.slice(i, i + w), 36), c = Math.floor(n / B), t = n % B;
      if (c >= G * G * G || !PARTS[t]) return null;
      const x = c % G, y = Math.floor(c / (G * G)), z = Math.floor(c / G) % G;
      out.push(m[1] !== '2' ? { x, y, z, t } : fromCell(x, y, z, t));
    }
    return out;
  }
  if (!/^build_[0-9a-z]{1,25}$/.test(id)) return null; // v1.186〜1.189(5×5×5の立方体)
  let v = 0n; for (const ch of id.slice(6)) v = v * 36n + BigInt(parseInt(ch, 36));
  if (v <= 0n || v >> 125n) return null;
  const out = [];
  for (let i = 0; i < 125; i++) if ((v >> BigInt(i)) & 1n) out.push(fromCell((i % 5) + 1, Math.floor(i / 25), (Math.floor(i / 5) % 5) + 1, 0));
  return out;
}
/** 斜め上から見た絵(SVG)。 */
export function buildSvg(parts, size = '1em') {
  if (!parts.length) return '';
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, body = '';
  const P = (x, y, z) => { const X = (x - z) * 9, Y = (x + z) * 5 - y * 10; minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y); return `${X.toFixed(1)},${Y.toFixed(1)}`; };
  const face = (pts, fill) => { body += `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="#5d3d22" stroke-width=".8"/>`; };
  for (const p of [...parts].sort((a, b) => (a.x + a.y + a.z) - (b.x + b.y + b.z))) {
    const [x0, y0, z0] = [p.x, p.y, p.z].map((v) => v / 4), [x1, y1, z1] = [p.x, p.y, p.z].map((v, k) => (v + PARTS[p.t].size[k]) / 4);
    face([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], '#e8bd85');
    face([P(x0, y1, z1), P(x1, y1, z1), P(x1, y0, z1), P(x0, y0, z1)], '#b98550');
    face([P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), P(x1, y0, z0)], '#96673c');
  }
  return `<svg viewBox="${minX - 1} ${minY - 1} ${maxX - minX + 2} ${maxY - minY + 2}" width="${size}" height="${size}" style="vertical-align:-0.14em" aria-hidden="true">${body}</svg>`;
}
