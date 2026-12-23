// room-squeeze.js (v1.166) — ソファで横になって寝る雪だるまと、「スクイーズ」(ふにゅっと潰れて、ゆっくり戻る)。画面に依存しない(Nodeで試験できる)。
export const SQUEEZE = {
  tap: 0.62,        // クリック1回で潰れる量(0〜1)
  pressRate: 7,     // 押している間、最大へ近づく速さ
  returnRate: 0.95, // 戻る速さ(小さいほど、ゆっくり)。およそ3〜4秒で、元の形
  waitMin: 3, waitRange: 3,   // ソファで何もしていない時間が、これを過ぎると、うとうとし始める
  napMin: 75, napRange: 60,   // 寝ている長さ(秒)。この間、部屋の自動行動は、割り込まない
  lieSec: 7, riseSec: 3.5,    // 少しずつ横になる時間・起き上がる時間
  restMin: 240, restRange: 120, // 起きたあと、次に自分から寝るまで(この間は、部屋のほかのことをする)
  autoChance: 0.2,           // 自動行動で、昼寝をしにソファへ行く割合
};
export function createSqueeze(rng = Math.random) {
  const s = { amount: 0, target: 0, holding: false };
  return {
    press() { s.holding = true; s.target = Math.max(s.target, SQUEEZE.tap); },
    release() { s.holding = false; },
    update(dt) {
      if (s.holding) s.target += (1 - s.target) * Math.min(1, dt * 1.6); // 長く押すほど、深く
      else s.target *= Math.exp(-dt * SQUEEZE.returnRate);                // 離すと、ゆっくり戻る
      s.amount += (s.target - s.amount) * Math.min(1, dt * SQUEEZE.pressRate * (s.target > s.amount ? 1.6 : 1));
      if (!s.holding && s.target < 0.004) { s.target = 0; if (s.amount < 0.004) s.amount = 0; }
      return s.amount;
    },
    get amount() { return s.amount; }, get holding() { return s.holding; },
  };
}
/** 寝転がった体(体の軸=ローカルx が、上下)の伸び縮み。上下に潰れて、横へ膨らむ。 */
export const squeezeScale = (a) => ({ up: 1 - 0.46 * a, long: 1 + 0.2 * a, side: 1 + 0.32 * a });
/** いつ横になって、いつ起きるか。canRest=ソファで何もしていない。戻り値は、寝ているか。 */
export function createNapTimer(rng = Math.random) {
  let idle = 0, left = 0, rest = 0, wait = SQUEEZE.waitMin + rng() * SQUEEZE.waitRange;
  return {
    sleepNow() { idle = 0; rest = 0; left = SQUEEZE.napMin + rng() * SQUEEZE.napRange; }, // ソファをクリックした時など
    update(dt, canRest, busy) { // busy: つぶされている間は、起きない
      if (rest > 0) rest -= dt;
      if (!canRest) { if (left > 0) rest = SQUEEZE.restMin + rng() * SQUEEZE.restRange; idle = 0; left = 0; return false; }
      if (left > 0) { if (!busy) left -= dt; if (left <= 0) { idle = 0; rest = SQUEEZE.restMin + rng() * SQUEEZE.restRange; wait = SQUEEZE.waitMin + rng() * SQUEEZE.waitRange; } return left > 0; }
      if (rest > 0) return false;
      idle += dt; if (idle >= wait) left = SQUEEZE.napMin + rng() * SQUEEZE.napRange;
      return left > 0;
    },
  };
}

const smooth = (a, b, v) => { const u = Math.max(0, Math.min(1, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
/** 寝る姿勢。p=0(座っている)→1(横になった)。まず、うとうと(目が閉じ、首が、こくりと落ちる)、それから、体が、少しずつ傾く。 */
export function napPose(p, t = 0) {
  const lie = smooth(0.28, 1, p), drowsy = smooth(0.04, 0.3, p);
  return { lie, drowsy, nod: drowsy * (1 - lie) * 0.16 * Math.max(0, Math.sin(t * 2.1)) ** 3, breath: lie * 0.025 * Math.sin(t * 1.5) };
}
