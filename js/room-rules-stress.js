// room-rules-stress.js (v1.126) — 配置のルール(room-rules.js)の、大量のランダム検証。画面にも three.js にも依存しない(アプリの中のボタンからも、Nodeからも、動く)。
//   ランダムな「回収」「追加」「移動」「外す」を、何回もくり返し、次を確かめる:
//     ① ルールが「置いてよい」と言った配置は、いつも、ルールを守っている(途中でも、最後でも)
//     ② その配置で、選べる行動は、ぜんぶ、計画できる(計画が空にならない)
//     ③ 歩く道は、家具の中を通らず、部屋の外へ出ない
//     ④ 自動行動(pickAuto)が、20回選んだ行動も、ぜんぶ、計画できる
//   うまくいかなかった時は、その配置(room_state の保存の形)を、ログに残す(あとで、同じ配置を、再現できる)。
//   使い方: const st = createRulesStress({ runs: 1000, seed: 1 }); while (!st.step(40)) { /* 40ms ずつ。進み具合: st.progress() */ } const log = st.log();
import { FURNITURE, FURNITURE_BY_ID, ROOM, WALL_RANGE, isPlaceable, isWallItem } from './room-layout.js';
import { presetStarter, ownItem, placeItem, removeItem, layoutFromState, serializeRoomState } from './room-state.js';
import { checkState, canPlace, baselineOf, suggestPlace, nearestValid } from './room-rules.js';
import { availableActions, planAction, pickAuto, pickAutoSmart, visitTargets } from './intro-room-core.js';
import { countInside } from './room-nav.js';

/** 乱数(同じ seed なら、同じ並びになる)。 */
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const COLLECTIBLE = FURNITURE.filter((f) => (f.source === 'stock' || f.source === 'collect') && isPlaceable(f.id)).map((f) => f.id);

export function createRulesStress({ runs = 1000, seed = 1, maxFailures = 50, actionsPerRun = 12, opsPerRun = 40 } = {}) {
  const log = {
    kind: 'room-rules-stress', params: { runs, seed, actionsPerRun, opsPerRun }, startedAt: new Date().toISOString(), finishedAt: null, elapsedMs: 0,
    counts: { runs: 0, opsTried: 0, accepted: 0, rejected: 0, fullChecks: 0, placedAtEnd: 0, actionsPlanned: 0, walksChecked: 0, autoPicks: 0, failures: 0 },
    rejectedByCode: {}, rejectExamples: {}, failures: [], summary: '',
  };
  let run = 0, t0 = null;
  const fail = (kind, detail, state, extra) => { log.counts.failures++; if (log.failures.length < maxFailures) log.failures.push({ run, kind, detail, state: serializeRoomState(state), ...(extra || {}) }); };

  function randomPlace(rng, id, base) { // ランダムな置き場所(壁の中に、収まるとは、かぎらない: ルールが、はじくか、を確かめる)
    const d = FURNITURE_BY_ID[id].place;
    if (isWallItem(id)) { const [u0, u1] = WALL_RANGE[d.wall]; return { u: u0 + rng() * (u1 - u0), y: 0.4 + rng() * (ROOM.h - 0.8) }; }
    if (rng() < 0.3) return { x: base.x + (rng() - 0.5) * 0.8, z: base.z + (rng() - 0.5) * 0.8, ry: base.ry }; // いまの場所の近く
    return { x: ROOM.x0 + rng() * (ROOM.x1 - ROOM.x0), z: ROOM.z0 + rng() * (ROOM.z1 - ROOM.z0), ry: [0, Math.PI / 2, Math.PI, -Math.PI / 2, rng() * 6.28 - 3.14][Math.floor(rng() * 5)] };
  }
  const reject = (problems, id, place) => { log.counts.rejected++; for (const p of problems) { log.rejectedByCode[p.code] = (log.rejectedByCode[p.code] || 0) + 1; const ex = (log.rejectExamples[p.code] = log.rejectExamples[p.code] || []); if (ex.length < 3) ex.push({ id, other: p.other || null, detail: p.detail || '', place }); } };

  function oneRun(i) {
    const rng = mulberry32(seed * 100003 + i * 7919 + 1);
    let state = presetStarter();
    for (const id of COLLECTIBLE) if (rng() < 0.85) state = ownItem(state, id); // 回収
    for (let k = 0; k < opsPerRun; k++) {
      const placed = Object.keys(state.placed), ownedNot = state.owned.filter((id) => isPlaceable(id) && !state.placed[id]);
      const r = rng(); let id, place, res;
      log.counts.opsTried++;
      if (r < 0.3 && ownedNot.length) { id = ownedNot[Math.floor(rng() * ownedNot.length)]; place = suggestPlace(state, id, { maxTries: 600 }); if (!place) { reject([{ code: 'noRoom', id }], id, null); continue; } res = canPlace(state, id, place); }
      else if (r < 0.8 && placed.length) { const mv = placed.filter((x) => FURNITURE_BY_ID[x].movable !== false); if (!mv.length) continue; id = mv[Math.floor(rng() * mv.length)]; place = randomPlace(rng, id, state.placed[id]); res = canPlace(state, id, place, { baseline: baselineOf(state) }); }
      else if (r < 0.9 && placed.length) { const mv = placed.filter((x) => FURNITURE_BY_ID[x].movable !== false); if (!mv.length) continue; id = mv[Math.floor(rng() * mv.length)]; const want = randomPlace(rng, id, state.placed[id]); place = nearestValid(state, id, want, { radius: 0.6, step: 0.15 }); if (!place) { reject([{ code: 'noNearby', id }], id, want); continue; } res = canPlace(state, id, place); }
      else { const rm = placed.filter((x) => !FURNITURE_BY_ID[x].core); if (!rm.length) continue; id = rm[Math.floor(rng() * rm.length)]; state = removeItem(state, id); log.counts.accepted++; continue; }
      if (!res.ok) { reject(res.problems, id, place); continue; }
      state = res.state; log.counts.accepted++;
      if (log.counts.accepted % 5 === 0) { log.counts.fullChecks++; const full = checkState(state); if (!full.ok) fail('acceptedButInvalid', full.problems.slice(0, 4).map((p) => `${p.code}:${p.id}${p.other ? '/' + p.other : ''}`).join(' '), state, { op: { id, place } }); }
    }
    // ① 最後の配置が、ルールを守っている
    log.counts.fullChecks++; const fin = checkState(state);
    if (!fin.ok) { fail('finalInvalid', fin.problems.slice(0, 4).map((p) => `${p.code}:${p.id}${p.other ? '/' + p.other : ''}`).join(' '), state); return; }
    log.counts.placedAtEnd += Object.keys(state.placed).length;
    for (const f of safetyCheck(fin.layout, rng, actionsPerRun, log.counts)) fail(f.kind, f.detail, state); // ② ③ ④
  }

  return {
    /** 約 ms ミリ秒ぶん、進める。終わったら true。 */
    step(ms = 40) {
      if (t0 === null) t0 = Date.now(); const end = Date.now() + ms;
      while (run < runs && Date.now() < end) { oneRun(run); run++; log.counts.runs = run; }
      log.elapsedMs = Date.now() - t0;
      if (run >= runs) { log.finishedAt = new Date().toISOString(); log.summary = summarize(log); return true; }
      return false;
    },
    progress: () => ({ done: run, runs, failures: log.counts.failures, elapsedMs: t0 === null ? 0 : Date.now() - t0 }),
    log: () => { log.summary = summarize(log); return log; },
  };
}

function summarize(l) {
  const c = l.counts, codes = Object.entries(l.rejectedByCode).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(' ');
  return `${c.failures === 0 ? 'OK' : 'NG'} runs=${c.runs} ops=${c.opsTried} accepted=${c.accepted} rejected=${c.rejected} fullChecks=${c.fullChecks} actionsPlanned=${c.actionsPlanned} walks=${c.walksChecked} autoPicks=${c.autoPicks} failures=${c.failures} elapsed=${(l.elapsedMs / 1000).toFixed(1)}s | rejected by: ${codes}`;
}

/**
 * その配置(layout)で、選べる行動は、ぜんぶ、計画でき、歩く道は、家具を通らず、部屋の外へ出ないか。自動行動が選ぶ行動も、同じ。
 * 問題の一覧 [{ kind, detail }] を返す(空なら、問題なし)。counts を渡すと、数を足す。ログから拾った配置の、再現にも使う(verify_roomrules.mjs)。
 */
export function safetyCheck(layout, rng, actionsPerRun = 12, counts = null) {
  const fails = [], cnt = counts || { actionsPlanned: 0, walksChecked: 0, autoPicks: 0 };
  const acts = availableActions(layout);
  const starts = [{ seat: 'chair', ...layout.spots.chair.seat }]; if (layout.spots.sofa) starts.push({ seat: 'sofa', ...layout.spots.sofa.seat }); starts.push({ seat: null, x: layout.spots.chair.side.x, z: layout.spots.chair.side.z });
  const mkSt = (st0) => ({ x: st0.x, z: st0.z, seat: st0.seat, carry: null, headset: layout.byId.headset ? 'desk' : 'none', cupAt: layout.byId.cup ? 'desk' : 'none' });
  const already = (type, st) => (type === 'sofa' && st.seat === 'sofa') || (type === 'sofa2' && st.seat === 'sofa2'); // すでに、そこに座っている: 何もしないのが、仕様
  const checkPlan = (plan, type) => {
    for (const s of plan) if (s.t === 'walk') {
      cnt.walksChecked++; let prev = null;
      for (const q of s.path) {
        if (!Number.isFinite(q.x) || !Number.isFinite(q.z) || q.x < ROOM.x0 || q.x > ROOM.x1 || q.z < ROOM.z0 || q.z > ROOM.z1) { fails.push({ kind: 'walkOutOfRoom', detail: type }); return; }
        if (prev && countInside(prev, [q], layout.obstacles) > 0) { fails.push({ kind: 'walkThroughFurniture', detail: type }); return; }
        if (!prev && countInside(q, [q], layout.obstacles) > 0) { fails.push({ kind: 'walkThroughFurniture', detail: `${type} (waypoint)` }); return; }
        prev = q;
      }
    }
  };
  for (const type of acts) for (const st0 of starts) {
    const action = type === 'book' ? { type, shelf: layout.shelves[Math.floor(rng() * layout.shelves.length)].id } : { type }, st = mkSt(st0);
    const plan = planAction(action, st, rng, layout); cnt.actionsPlanned++;
    if (!plan.length) { if (!already(type, st)) fails.push({ kind: 'emptyPlan', detail: `${type} (start ${st0.seat || 'standing'})` }); continue; }
    checkPlan(plan, type);
  }
  // v1.127: 汎用の行動(家具のそばへ行く visit・自由に歩く wander)は、どんな配置でも、計画が、例外を出さず、歩く道が、家具を通らない
  for (const st0 of starts) {
    const gen = [{ type: 'wander' }, ...visitTargets(layout).map((f) => ({ type: 'visit', id: f.id }))];
    for (const a of gen) { let plan; try { plan = planAction(a, mkSt(st0), rng, layout); } catch (e) { fails.push({ kind: 'genericThrew', detail: `${a.type}${a.id ? ':' + a.id : ''}` }); continue; } cnt.actionsPlanned++; if (plan.length) checkPlan(plan, a.type); }
  }
  { const a = pickAutoSmart(layout, null, rng); if (!a) fails.push({ kind: 'smartPickNull', detail: '' }); }
  let last = null;
  for (let k = 0; k < actionsPerRun; k++) {
    const a = pickAuto(layout, last, rng); if (!a) break; last = a.type; cnt.autoPicks++;
    const st = mkSt(starts[Math.floor(rng() * starts.length)]), plan = planAction(a, st, rng, layout);
    if (!plan.length) { if (!already(a.type, st)) fails.push({ kind: 'autoEmptyPlan', detail: a.type }); continue; }
    checkPlan(plan, a.type);
  }
  return fails;
}
