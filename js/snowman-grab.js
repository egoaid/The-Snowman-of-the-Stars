// snowman-grab.js (v1.127.3) — ドールハウスの編集画面で、雪だるまを、上から「つまんで」動かす時の、体の動き。画面にも three.js にも依存しない(Nodeで試験できる)。
//   ・つまんでいる間: 手足を、バタバタ。持ち上げた瞬間・上下させた時は、頭・胴体・足が、バネのように、ビヨンビヨン(縦に伸び縮み)。
//   ・動かしている最中に、ピタッと止めると、慣性で、体が、動いていた向きへ、ぶらん(振り子)と、揺れ戻す。
//   ・離すと、落ちて、床で、ぽよんと弾み、ひと呼吸おいて、立つ。置いた場所が、家具の中なら、近くの空きへ、落ちる(呼ぶ側が、落ちる場所を決める)。
//   使い方: g = createGrab(); g.start(x, z); 毎コマ g.setTarget(x, z) / g.addLift(d); g.step(dt) → pose; g.release(landX, landZ); 毎コマ g.step(dt) → pose(g.active が false になるまで)。
//   pose = { x, z, lift(床からの高さ m), stretch(縦の伸び縮み。+は伸び、-は潰れ), lean:[x,z](頭が傾く向き。世界座標の水平ベクトル。大きさ ≒ ラジアン), flap(手足のばたばたの強さ 0〜1), phase(ばたばたの位相), held, landed(この1コマで着地した強さ。0なら、なし) }
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const GRAVITY = 9.8, LIFT_DEFAULT = 0.55, LIFT_RANGE = [0.2, 1.3];

export function createGrab() {
  const s = { active: false, held: false, x: 0, z: 0, vx: 0, vz: 0, tx: 0, tz: 0, lift: 0, liftV: 0, liftA: 0, liftT: LIFT_DEFAULT, stretch: 0, stretchV: 0, lx: 0, lxV: 0, lz: 0, lzV: 0, phase: 0, flap: 0, bounces: 0, landX: 0, landZ: 0, landedNow: 0 };
  const pose = () => ({ x: s.x, z: s.z, lift: s.lift, stretch: s.stretch, lean: [s.lx, s.lz], flap: s.flap, phase: s.phase, held: s.held, landed: s.landedNow });
  return {
    get active() { return s.active; }, get held() { return s.held; },
    /** つまむ: 床の (x, z) から、持ち上がる。ここで、ビヨン(縦に、伸びて、縮む)が、始まる。 */
    start(x, z) { Object.assign(s, { active: true, held: true, x, z, tx: x, tz: z, vx: 0, vz: 0, lift: 0, liftV: 0, liftT: LIFT_DEFAULT, stretch: 0, stretchV: 0, lx: 0, lxV: 0, lz: 0, lzV: 0, bounces: 0, landedNow: 0 }); },
    /** つまんだまま、動かす先(床の位置)。 */
    setTarget(x, z) { if (s.held) { s.tx = x; s.tz = z; } },
    /** つまんだまま、上げ下げする(m)。バネで、遅れて、ビヨンビヨンと、ついてくる。 */
    addLift(d) { if (s.held) s.liftT = clamp(s.liftT + d, LIFT_RANGE[0], LIFT_RANGE[1]); },
    /** 離す: (landX, landZ) へ、落ちる。 */
    release(landX, landZ) { if (!s.held) return; s.held = false; s.landX = landX; s.landZ = landZ; },
    /** 動きを、dt 秒、進める。 */
    step(dt) {
      dt = clamp(dt, 0, 0.05); s.landedNow = 0; if (!s.active) return pose();
      const sub = Math.max(1, Math.ceil(dt / 0.01)), h = dt / sub; // 細かく刻んで、安定させる
      for (let i = 0; i < sub; i++) {
        // 水平: つまんでいる間は、目標へ、なめらかに(ほぼ臨界減衰)。落ちる間は、落ちる場所へ、すっと
        if (s.held) { const k = 140, c = 2 * Math.sqrt(k) * 0.92; s.vx += (k * (s.tx - s.x) - c * s.vx) * h; s.vz += (k * (s.tz - s.z) - c * s.vz) * h; }
        else { const k = 90, c = 2 * Math.sqrt(k); s.vx += (k * (s.landX - s.x) - c * s.vx) * h; s.vz += (k * (s.landZ - s.z) - c * s.vz) * h; }
        s.x += s.vx * h; s.z += s.vz * h;
        // 傾き(慣性): 頭が、動いている向きと、逆へ、遅れて傾き、止めると、ぶらんと、揺れ戻す(振り子)
        const w = 10, zt = 0.22, tgtX = clamp(-s.vx * 0.06, -0.5, 0.5), tgtZ = clamp(-s.vz * 0.06, -0.5, 0.5);
        s.lxV += (-w * w * (s.lx - tgtX) - 2 * zt * w * s.lxV) * h; s.lzV += (-w * w * (s.lz - tgtZ) - 2 * zt * w * s.lzV) * h; s.lx += s.lxV * h; s.lz += s.lzV * h;
        // 高さ
        if (s.held) { const k = 260, c = 2 * 0.24 * Math.sqrt(k); s.liftA = k * (s.liftT - s.lift) - c * s.liftV; s.liftV += s.liftA * h; s.lift += s.liftV * h; if (s.lift < 0) { s.lift = 0; s.liftV = Math.max(0, s.liftV); } }
        else { s.liftA = -GRAVITY; s.liftV -= GRAVITY * h; s.lift += s.liftV * h;
          if (s.lift <= 0) { const hit = -s.liftV; s.lift = 0; if (hit > 0.2) { s.landedNow = Math.max(s.landedNow, hit); s.stretchV -= hit * 9; } // 着地: ぽよんと潰れる
            if (hit > 1.0 && s.bounces < 2) { s.liftV = hit * 0.24; s.bounces++; } else s.liftV = 0; } }
        // 縦の伸び縮み(バネ): 上へ加速すると、伸び(足が、遅れて、ついてくる)、止まると、縮む
        { const wS = 22, zS = 0.18; const f = s.held ? s.liftA * 0.6 : 0; s.stretchV += (-wS * wS * s.stretch - 2 * zS * wS * s.stretchV + f) * h; s.stretch += s.stretchV * h; s.stretch = clamp(s.stretch, -0.45, 0.5); }
      }
      // 手足: つまんでいる間は、ばたばた(速く動かすほど、必死になる)。落ちる間も、少し、ばたつく
      const speed = Math.hypot(s.vx, s.vz), target = s.held ? 1 : s.lift > 0.02 ? 0.6 : 0; s.flap += (target - s.flap) * Math.min(1, dt * (target > s.flap ? 12 : 7)); s.phase += dt * (11 + 7 * clamp(speed / 3, 0, 1)) * (0.4 + 0.6 * s.flap);
      if (!s.held && s.lift === 0 && s.bounces >= 0 && Math.abs(s.liftV) < 0.02 && Math.abs(s.stretch) < 0.012 && Math.abs(s.stretchV) < 0.08 && Math.hypot(s.vx, s.vz) < 0.05 && Math.abs(s.lx) < 0.02 && Math.abs(s.lz) < 0.02 && s.flap < 0.05) { s.active = false; s.x = s.landX; s.z = s.landZ; s.stretch = 0; s.lx = s.lz = 0; s.flap = 0; }
      return pose();
    },
  };
}
