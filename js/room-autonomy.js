// room-autonomy.js (v1.127) — 雪だるまの「自律行動」の、安全網と、家具の大きさ・種類に依存しない部品。画面にも three.js にも依存しない(Nodeで試験できる)。
//   目的: 家具が増えても、どんな配置・どんな大きさ・どんな行動でも、雪だるまの行動が、エラーで止まらないこと。
//   考え方(3つ):
//   ① 行動は、「計画」と「実行」の両方で、失敗してもよい。計画が作れなければ空(何もしない)、実行中に詰まったら、中断して、落ち着いた状態へ戻る。
//   ② 家具の寸法(足あと)から、立つ場所を、その場で探す(findStands)。家具ごとに「使う位置」を手で書かなくても、どんな大きさの家具でも、そばまで行って、向き合える。
//   ③ 専用の行動が、ひとつも選べない部屋でも、雪だるまは、自由に歩きまわる(wander)。
import { ROOM } from './room-layout.js';
import { inflate, insideInflated, planRouteSmart, BODY, WALL, SPOT_CLEAR } from './room-nav.js';

const fin = Number.isFinite;

/** 点が、部屋の中(壁から margin 以上、内側)か。margin が負なら、壁の外へ、その分まで、許す。 */
export const inRoom = (x, z, margin = WALL) => fin(x) && fin(z) && x >= ROOM.x0 + margin && x <= ROOM.x1 - margin && z >= ROOM.z0 + margin && z <= ROOM.z1 - margin;

const cache = new WeakMap(); // layout → { margin → 広げた障害物 }
function inflated(layout, margin) {
  let m = cache.get(layout); if (!m) { m = new Map(); cache.set(layout, m); }
  let v = m.get(margin); if (!v) { v = inflate(layout.obstacles || [], margin); m.set(margin, v); }
  return v;
}

/** 点が、部屋の中で、どの(歩けない)家具からも、margin 以上、離れているか。 */
export function isFree(layout, x, z, margin = SPOT_CLEAR) {
  if (!inRoom(x, z)) return false;
  for (const o of inflated(layout, margin)) if (insideInflated(o, x, z)) return false;
  return true;
}

/** (x,z) に、いちばん近い、立てる場所(らせん状に探す)。見つからなければ null。詰まった雪だるまを、助け出すための部品。 */
export function nearestFree(layout, x, z, opt = {}) {
  const margin = opt.margin == null ? SPOT_CLEAR : opt.margin, maxR = opt.maxR || 4;
  if (isFree(layout, x, z, margin)) return { x, z };
  for (let r = 0.1; r <= maxR + 1e-9; r += 0.1) {
    const n = Math.max(8, Math.round(r * 24));
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (isFree(layout, px, pz, margin)) return { x: px, z: pz }; }
  }
  return null;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * 家具(足あと fp = { cx, cz, hw, hd, ry })のまわりの、立てる場所の候補。どんな大きさ・向きの家具でも、寸法だけから、求める。
 * 4つの面(正面・右・左・うしろ)の、真ん中と両端ぎみの3点。家具のほうを向く(yaw)。部屋の中で、他の家具をふさがず、歩いて行ける場所だけ。
 * opt = { from(出発点 { x, z }。あれば、道の長さで、近い順に並べる), gap(家具の縁から、体の中心までの距離) }
 * 戻り値: [{ x, z, yaw, side, len }]
 */
export function findStands(layout, fp, opt = {}) {
  const gap = opt.gap == null ? SPOT_CLEAR + 0.12 : opt.gap, out = [];
  const ax = Math.cos(fp.ry), az = -Math.sin(fp.ry), bx = Math.sin(fp.ry), bz = Math.cos(fp.ry); // 局所x軸・局所z軸(世界)。局所 +z が、正面
  const sides = [
    { side: 'front', nx: bx, nz: bz, lx: ax, lz: az, d: fp.hd, ext: fp.hw }, { side: 'right', nx: ax, nz: az, lx: bx, lz: bz, d: fp.hw, ext: fp.hd },
    { side: 'left', nx: -ax, nz: -az, lx: bx, lz: bz, d: fp.hw, ext: fp.hd }, { side: 'back', nx: -bx, nz: -bz, lx: ax, lz: az, d: fp.hd, ext: fp.hw },
  ];
  for (const s of sides) for (const t of [0, -0.5, 0.5]) {
    const off = Math.max(-1, Math.min(1, t)) * Math.max(0, s.ext - 0.3), r = s.d + gap;
    const x = fp.cx + s.nx * r + s.lx * off, z = fp.cz + s.nz * r + s.lz * off;
    if (!isFree(layout, x, z, SPOT_CLEAR)) continue;
    const yaw = Math.atan2(fp.cx - x, fp.cz - z); // 家具の中心のほうを向く(me.yaw = atan2(dx, dz))
    let len = 0; if (opt.from) { const rt = planRouteSmart(opt.from, { x, z }, layout.obstacles || []); if (!rt) continue; let p = opt.from; for (const q of rt.path) { len += dist(p, q); p = q; } }
    out.push({ x, z, yaw, side: s.side, len });
  }
  if (opt.from) out.sort((a, b) => a.len - b.len);
  return out;
}

/** 部屋の、ふつうに歩ける(体の分だけ、家具から離れた)場所を、くじで選ぶ。歩いて行けて、少し遠い所。無ければ null。 */
export function randomFreePoint(layout, from, rand = Math.random, opt = {}) {
  const tries = opt.tries || 40, minDist = opt.minDist == null ? 1.0 : opt.minDist;
  for (let i = 0; i < tries; i++) {
    const x = ROOM.x0 + WALL + rand() * (ROOM.x1 - ROOM.x0 - 2 * WALL), z = ROOM.z0 + WALL + rand() * (ROOM.z1 - ROOM.z0 - 2 * WALL);
    if (!isFree(layout, x, z, BODY)) continue;
    if (dist(from, { x, z }) < minDist) continue;
    if (!planRouteSmart(from, { x, z }, layout.obstacles || [])) continue;
    return { x, z, yaw: (rand() * 2 - 1) * Math.PI };
  }
  return null;
}

/** 立って、そばで見たり使ったりできる家具(歩けない物。初期から部屋にある物は、除く)の足あと。専用の行動が無い家具も、visit の相手になる。 */
export function visitTargets(layout, isCore = () => false) {
  return (layout.footprints || []).filter((f) => f.kind === 'solid' && !isCore(f.id) && f.hw > 0.05 && f.hd > 0.05 && fin(f.cx) && fin(f.cz));
}

// ---------------------------------------------------------------- 手順の検査(計画の安全網)
const NUMERIC_KEYS = ['yaw', 'dur'];
/**
 * 計画(手順の並び)が、実行して、よいものか。数が、有限でない・歩く点が、部屋のずっと外・形が、おかしい、なら false。
 * 実行側(intro-room.js)が、どんな計画でも、受け取って、落ちない、ための、入り口の検査。
 */
export function validateSteps(steps) {
  if (!Array.isArray(steps)) return false;
  for (const s of steps) {
    if (!s || typeof s !== 'object' || typeof s.t !== 'string') return false;
    for (const k of NUMERIC_KEYS) if (s[k] != null && !fin(s[k])) return false;
    if (s.t === 'walk') {
      if (!Array.isArray(s.path) || !s.path.length) return false;
      for (const q of s.path) if (!q || !fin(q.x) || !fin(q.z) || !inRoom(q.x, q.z, -0.3)) return false;
      if (s.squeeze != null && (!Array.isArray(s.squeeze) || s.squeeze.length !== s.path.length)) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------- 実行の安全網
/**
 * 歩いている時の、詰まりの見張り。行き先までの距離が、patience 秒の間、minGain(m)も、縮まなければ 'stuck'。1つの手順が、maxTotal 秒を超えても 'stuck'。
 * update(dt, distance) を、毎コマ呼ぶ。次の経由点へ移ったら、reset()。
 */
export function createWalkWatch({ patience = 3.0, minGain = 0.05, maxTotal = 120 } = {}) {
  let best = Infinity, since = 0, total = 0;
  return {
    reset() { best = Infinity; since = 0; },
    resetAll() { best = Infinity; since = 0; total = 0; },
    update(dt, distance) {
      total += dt;
      if (!fin(distance)) return 'stuck';
      if (distance < best - minGain) { best = distance; since = 0; } else since += dt;
      return since > patience || total > maxTotal ? 'stuck' : null;
    },
  };
}

/** 手順の種類ごとの、制限時間(秒)。これを超えたら、その行動は、中断する。do は、その長さ + 余裕。 */
export function stepLimit(s) {
  if (!s) return 60;
  switch (s.t) {
    case 'walk': return 120;
    case 'do': return s.what === 'pc' ? 40 : (fin(s.dur) ? s.dur : 60) + 20;
    case 'camera': return 15;
    default: return 30; // face / reach / sit / stand / pick / place / equip / toggle
  }
}
