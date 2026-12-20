// title-sfx.js (v1.138) — タイトルの「洋書の絵本」の効果音(Web Audio で、その場で合成。音のファイルは、使わない)。
//   ・本を開く: 革の表紙が、きしみながら持ち上がり、紙がこすれ、最後に、表紙が、ぱたん、と、左へ倒れる。
//   ・本を閉じる: 表紙が、持ち上がって、紙がこすれ、最後に、ぱたん、と、本に重なる。
//   ・ページをめくる: 紙の、しゅっ(帯域の動く、ノイズ)+ 小さなはためき+ ページが落ち着く、ごく小さな、音。
//   音は、部屋の音の経路(roomBus。ゲームの音の門を通らない)へ。設定の「効果音の音量」に、従う。AudioContext が、まだ無い時は、ユーザーの操作の中で、作る(ブラウザの決まり)。
const SE = () => (typeof window !== 'undefined' ? window.SoundEngine : null);

function ensure() {
  const E = SE(); if (!E || !E.init) return null;
  try { const ctx = E.init(); if (ctx && ctx.state === 'suspended' && E.resume) E.resume(); return ctx; } catch (e) { return null; }
}
function outBus(E) { return (E.getRoomBus && E.getRoomBus()) || (E.getSfxBus && E.getSfxBus()) || null; }
function volume(E) { const v = E.getSfxVolume ? E.getSfxVolume() : 1; return Math.max(0, Math.min(1.5, Number.isFinite(v) ? v : 1)); }
let noiseBuf = null;
function noise(ctx) { if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf; const n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); let last = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = last * 0.35 + w * 0.65; d[i] = last; } noiseBuf = b; return b; }

/** ノイズを、帯域フィルターに通して、音量の形(env)をつけて、鳴らす。freq: [開始, 終了] の中心周波数(Hz) */
function band(ctx, out, { t0, dur, f0, f1, q = 1.2, type = 'bandpass', gain = 0.2, attack = 0.02, hold = 0.4, pan = 0 }) {
  const src = ctx.createBufferSource(); src.buffer = noise(ctx); src.loop = true; src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(gain, t0 + attack); g.gain.setValueAtTime(gain, t0 + Math.max(attack, dur * hold)); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f); f.connect(g); let tail = g; if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); tail = p; } tail.connect(out); src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
}
function thump(ctx, out, { t0, f0 = 95, f1 = 48, dur = 0.16, gain = 0.5 }) { // 本が、机に、触れる、低い音
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + dur + 0.05);
}
function creak(ctx, out, { t0, dur, f0, f1, gain = 0.1 }) { // 革・糊の、きしみ(のこぎり波の、ゆっくりな、うなり+ノイズ)
  const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, t0); o.frequency.linearRampToValueAtTime(f1, t0 + dur * 0.6); o.frequency.linearRampToValueAtTime(f0 * 0.9, t0 + dur);
  const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 9 + Math.random() * 6; lg.gain.value = f0 * 0.05; lfo.connect(lg); lg.connect(o.frequency);
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = f0 * 3; f.Q.value = 5; const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(gain, t0 + dur * 0.25); g.gain.linearRampToValueAtTime(gain * 0.7, t0 + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(f); f.connect(g); g.connect(out); o.start(t0); lfo.start(t0); o.stop(t0 + dur + 0.05); lfo.stop(t0 + dur + 0.05);
}

function run(build) {
  const ctx = ensure(); if (!ctx) return false; const E = SE(), bus = outBus(E); if (!bus) return false;
  try { const v = volume(E); if (v <= 0) return true; const out = ctx.createGain(); out.gain.value = 0.7 * v; out.connect(bus); const t0 = ctx.currentTime + 0.02; build(ctx, out, t0); return true; } catch (e) { return false; }
}

/** 本を開く(アニメーションの長さ: 約 1.9 秒) */
export function playBookOpen() {
  return run((ctx, out, t0) => {
    thump(ctx, out, { t0, f0: 120, f1: 70, dur: 0.1, gain: 0.25 }); // 表紙に、指が、かかる
    creak(ctx, out, { t0: t0 + 0.05, dur: 1.0, f0: 210, f1: 330, gain: 0.07 });
    band(ctx, out, { t0: t0 + 0.1, dur: 1.2, f0: 1500, f1: 4200, q: 0.9, gain: 0.07, attack: 0.15, hold: 0.5, pan: -0.15 }); // 紙・革のこすれ
    for (let i = 0; i < 4; i++) band(ctx, out, { t0: t0 + 0.5 + i * 0.22 + Math.random() * 0.06, dur: 0.14, f0: 2800 + Math.random() * 1500, f1: 1800, q: 1.4, gain: 0.06, attack: 0.01, hold: 0.2 });
    thump(ctx, out, { t0: t0 + 1.62, f0: 80, f1: 42, dur: 0.22, gain: 0.55 }); // 表紙が、左へ、ぱたん、と、倒れる
    band(ctx, out, { t0: t0 + 1.6, dur: 0.25, f0: 700, f1: 260, q: 0.8, type: 'lowpass', gain: 0.22, attack: 0.004, hold: 0.1 });
    band(ctx, out, { t0: t0 + 1.66, dur: 0.5, f0: 3600, f1: 1800, q: 1.0, gain: 0.04, attack: 0.02, hold: 0.2 }); // ページが、すこし、動く
  });
}
/** 本を閉じる(約 1.9 秒) */
export function playBookClose() {
  return run((ctx, out, t0) => {
    band(ctx, out, { t0, dur: 0.3, f0: 3200, f1: 1600, q: 1.0, gain: 0.06, attack: 0.02, hold: 0.3 });
    thump(ctx, out, { t0: t0 + 0.05, f0: 110, f1: 70, dur: 0.1, gain: 0.2 });
    creak(ctx, out, { t0: t0 + 0.25, dur: 0.9, f0: 320, f1: 200, gain: 0.06 });
    band(ctx, out, { t0: t0 + 0.2, dur: 1.2, f0: 4200, f1: 1500, q: 0.9, gain: 0.07, attack: 0.15, hold: 0.5, pan: 0.15 });
    thump(ctx, out, { t0: t0 + 1.6, f0: 85, f1: 40, dur: 0.26, gain: 0.6 }); // 表紙が、ぱたん、と、閉じる
    band(ctx, out, { t0: t0 + 1.58, dur: 0.3, f0: 800, f1: 240, q: 0.8, type: 'lowpass', gain: 0.26, attack: 0.004, hold: 0.1 });
    band(ctx, out, { t0: t0 + 1.62, dur: 0.35, f0: 2400, f1: 1200, q: 1.1, gain: 0.05, attack: 0.01, hold: 0.2 }); // 中の空気が、ふっと、出る
  });
}
/** ページをめくる(約 0.5 秒)。見出し・目次の行を、クリックした時 */
export function playPageTurn() {
  return run((ctx, out, t0) => {
    const dir = Math.random() < 0.5 ? -1 : 1;
    band(ctx, out, { t0, dur: 0.38, f0: 1300, f1: 5200, q: 0.8, gain: 0.16, attack: 0.04, hold: 0.45, pan: 0.12 * dir }); // しゅっ
    band(ctx, out, { t0: t0 + 0.04, dur: 0.3, f0: 5200, f1: 2200, q: 1.3, gain: 0.06, attack: 0.02, hold: 0.3, pan: -0.1 * dir });
    for (let i = 0; i < 3; i++) band(ctx, out, { t0: t0 + 0.12 + i * 0.07, dur: 0.07, f0: 3500 + Math.random() * 1800, f1: 2000, q: 2, gain: 0.05, attack: 0.005, hold: 0.2 }); // はためき
    band(ctx, out, { t0: t0 + 0.4, dur: 0.12, f0: 900, f1: 400, q: 0.8, type: 'lowpass', gain: 0.1, attack: 0.004, hold: 0.1 }); // 落ち着く
    thump(ctx, out, { t0: t0 + 0.41, f0: 140, f1: 90, dur: 0.07, gain: 0.12 });
  });
}
