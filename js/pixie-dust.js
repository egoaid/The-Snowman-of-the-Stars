// pixie-dust.js (v1.127.1) — 魔法のキラキラ(ピクシーダスト)。ワイプが、その場で、小さくなって消える時と、小さな点から、大きくなって現れる時の、きらめき。
//   ・粒子の動き(stepParticles)と、出現・消失の動き(vanishScale / appearScale)は、画面に依存しない(Nodeで試験できる)。
//   ・描画(createPixieDust)は、画面全体を覆う透明な canvas に、足し合わせ(lighter)で、四角い星と、光のにじみを描く。クリックは、通さない(pointer-events: none)。
const TAU = Math.PI * 2;
const PALETTE = [[255, 244, 190], [255, 224, 140], [255, 255, 255], [190, 232, 255], [255, 205, 235], [215, 255, 215]]; // 金・白・水色・桃・薄緑

export const easeInCubic = (t) => t * t * t;
export const easeOutCubic = (t) => 1 - (1 - t) ** 3;
export const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** 消える時の大きさ(1 → 0)。はじめはゆっくり、最後は、すっと、点になる。 */
export const vanishScale = (t) => 1 - easeInCubic(clamp01(t));
/** 現れる時の大きさ(0 → 1)。点から、少し、はねるように、大きくなる。 */
export const appearScale = (t) => Math.max(0, easeOutBack(clamp01(t)));

/**
 * 粒子を、まとめて、つくる。(x, y)= きらめきの中心(画面のピクセル)、count = 数、power = 勢い(1が標準)、rand = 乱数。
 * 粒子 = { x, y, vx, vy, life(残り秒), max(はじめの秒), size, spin, tw(またたきの位相), c:[r,g,b], star(四角い星か、丸い粒か) }
 */
export function makeParticles(x, y, count = 60, power = 1, rand = Math.random) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = rand() * TAU, sp = (30 + rand() * 170) * power, max = 0.55 + rand() * 0.65;
    out.push({ x: x + Math.cos(a) * rand() * 6, y: y + Math.sin(a) * rand() * 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 25 * power, life: max, max,
      size: (2.2 + rand() * 4.6) * (0.8 + 0.4 * power), spin: (rand() - 0.5) * 6, tw: rand() * TAU, c: PALETTE[Math.floor(rand() * PALETTE.length) % PALETTE.length], star: rand() < 0.62 });
  }
  return out;
}
/** 粒子を、dt 秒、進める(空気の抵抗で、だんだん遅くなり、妖精の粉のように、ゆっくり、落ちる)。消えた粒子は、取り除く。list を、そのまま、書き換える。 */
export function stepParticles(list, dt) {
  const drag = Math.exp(-2.4 * dt);
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i]; p.life -= dt; if (p.life <= 0) { list.splice(i, 1); continue; }
    p.vx *= drag; p.vy = p.vy * drag + 70 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.tw += dt * 14;
  }
  return list;
}

/** 画面全体の、きらめき用の canvas。burst(x, y, 数, 勢い) で、きらめかせ、update(dt) を、毎コマ、呼ぶ。 */
export function createPixieDust(parent = document.body) {
  const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true');
  Object.assign(cv.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '95' });
  parent.appendChild(cv); const ctx = cv.getContext('2d'); let parts = [], w = 0, h = 0, dpr = 1;
  function fit() { dpr = Math.min(2, window.devicePixelRatio || 1); const nw = Math.round((document.documentElement.clientWidth || innerWidth) * dpr), nh = Math.round((document.documentElement.clientHeight || innerHeight) * dpr); if (nw !== w || nh !== h) { w = cv.width = nw; h = cv.height = nh; } }
  function star(x, y, r, rot) { ctx.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.28 : r, a = rot + (i * Math.PI) / 4; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); }
  function draw() {
    ctx.clearRect(0, 0, w, h); if (!parts.length) return; ctx.globalCompositeOperation = 'lighter';
    for (const p of parts) {
      const k = p.life / p.max, tw = 0.65 + 0.35 * Math.sin(p.tw), a = Math.min(1, k * 1.6) * tw, r = p.size * dpr * (0.5 + 0.5 * k), [R, G, B] = p.c, x = p.x * dpr, y = p.y * dpr;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2); g.addColorStop(0, `rgba(${R},${G},${B},${(a * 0.55).toFixed(3)})`); g.addColorStop(1, `rgba(${R},${G},${B},0)`); ctx.fillStyle = g; ctx.fillRect(x - r * 3.2, y - r * 3.2, r * 6.4, r * 6.4);
      ctx.fillStyle = `rgba(${R},${G},${B},${a.toFixed(3)})`; if (p.star) star(x, y, r * 1.5, p.spin * p.life); else { ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, TAU); ctx.fill(); }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  return {
    burst(x, y, count = 60, power = 1) { fit(); parts.push(...makeParticles(x, y, count, power)); if (parts.length > 400) parts.splice(0, parts.length - 400); },
    update(dt) { if (!parts.length && !w) return; fit(); stepParticles(parts, dt); draw(); },
    isActive: () => parts.length > 0,
    canvas: cv, // v1.141: 録画が、きらめきの絵(透明な2Dキャンバス)を、そのまま写す
    dispose() { parts = []; cv.remove(); },
  };
}
