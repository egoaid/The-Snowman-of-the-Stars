/**
 * ui-sounds.js
 * 画面上の操作そのものに対する、小さな効果音(v1.41)。ワールドの中の音源では
 * ないので、位置は持たない(HRTFのPannerNodeを使わず、直接マスターへつなぐ)。
 * 今のところホットバーの選択切り替え音のみ。
 */
(function () {
  'use strict';

  const SoundEngine = (window.SoundEngine = window.SoundEngine || {});

  const UiSounds = {
    _started: false,
    _output: null,

    ensureStarted() {
      if (this._started) return true;
      const ctx = SoundEngine.getContext();
      if (!ctx) return false;
      this._started = true;
      const output = ctx.createGain();
      output.gain.value = 0.5; // v1.41: 「控えめな音量」の指定どおり、ここで一段絞っておく
      output.connect(SoundEngine.getSfxBus());
      this._output = output;
      return true;
    },

    /** ホットバーの選択が切り替わった時の、小さくかわいい音。 */
    playHotbarSelect() {
      if (!this.ensureStarted()) return;
      const ctx = SoundEngine.getContext();
      const now = ctx.currentTime + 0.005;
      // 2音を少しずらして重ねる、軽いガラスのようなクリック音。
      [[1568, 0, 0.16, 0.16], [2637, 0.02, 0.1, 0.22]].forEach(([freq, delay, gain, decay]) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const g = ctx.createGain();
        const t0 = now + delay;
        const t1 = t0 + decay;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(gain, t0 + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t1);
        osc.connect(g);
        g.connect(this._output);
        osc.start(t0);
        osc.stop(t1 + 0.05);
      });
    },
  };

  SoundEngine.UiSounds = UiSounds;

  // v1.181: 持ち物・タブ・作業台・模様替えの、控えめな効果音。部屋が全画面の時は、ゲームの音の門が閉じるので、マスターへ直接つなぐ
  let bus = null, noise = null;
  function out() {
    const ctx = SoundEngine.getContext && SoundEngine.getContext(); if (!ctx || !SoundEngine.getMasterGain()) return null;
    if (!bus) { bus = ctx.createGain(); bus.connect(SoundEngine.getMasterGain()); noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    bus.gain.value = 0.4 * (SoundEngine.getSfxVolume ? SoundEngine.getSfxVolume() : 1);
    return ctx;
  }
  function env(ctx, src, at, gain, dur, attack) { const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + dur); src.connect(g); g.connect(bus); src.start(at); src.stop(at + dur + 0.05); }
  function tone(ctx, at, f, f2, dur, gain, type) { const o = ctx.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f2, at + dur); env(ctx, o, at, gain, dur, 0.004); }
  function hiss(ctx, at, type, f, f2, dur, gain, attack) { const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(); s.buffer = noise; fl.type = type; fl.Q.value = 0.9; fl.frequency.setValueAtTime(f, at); fl.frequency.exponentialRampToValueAtTime(f2, at + dur); s.connect(fl); const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + dur); fl.connect(g); g.connect(bus); s.start(at, Math.random() * 0.5); s.stop(at + dur + 0.05); }
  const wood = (ctx, at, f, gain) => { tone(ctx, at, f, f * 0.7, 0.09, gain, 'triangle'); hiss(ctx, at, 'bandpass', f * 4, f * 3, 0.035, gain * 0.5, 0.002); };
  const SOUNDS = {
    open: (c, t) => { hiss(c, t, 'lowpass', 700, 2200, 0.22, 0.22, 0.07); wood(c, t + 0.16, 260, 0.12); }, // 布の袋を開ける
    grab: (c, t) => wood(c, t, 520, 0.22), // コッ
    place: (c, t) => { wood(c, t, 300, 0.25); wood(c, t + 0.05, 230, 0.14); }, // コトン
    tab: (c, t) => { hiss(c, t, 'highpass', 1800, 4200, 0.13, 0.12, 0.04); hiss(c, t + 0.07, 'bandpass', 3000, 1600, 0.09, 0.08, 0.02); }, // 紙をめくる
    craft: (c, t) => { wood(c, t, 340, 0.28); wood(c, t + 0.15, 390, 0.28); tone(c, t + 0.32, 1760, 1755, 0.45, 0.07); tone(c, t + 0.36, 2637, 2630, 0.4, 0.045); }, // トントン、リン
    furnish: (c, t) => { // 大小の家具が、次々に置かれる(約1.5秒)
      [[0, 95, 0.4], [0.14, 210, 0.22], [0.25, 130, 0.33], [0.41, 320, 0.18], [0.52, 80, 0.42], [0.68, 250, 0.2], [0.8, 160, 0.28], [0.93, 420, 0.14], [1.05, 110, 0.36], [1.22, 280, 0.18]].forEach(([d, f, g]) => { wood(c, t + d, f, g); hiss(c, t + d, 'lowpass', f * 6, f * 2, 0.12, g * 0.5, 0.005); });
      tone(c, t + 1.36, 1568, 1565, 0.4, 0.05);
    },
  };
  const play = (name) => { const ctx = out(); if (ctx) SOUNDS[name](ctx, ctx.currentTime + 0.005); };
  UiSounds.play = play;
  if (typeof document === 'undefined' || !document.addEventListener) return;
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target : null; if (!t) return;
    if (t.closest('.set-tab, #invTabs button')) play('tab');
    else if (t.closest('.inv-recipe, #spCraftStar, #spCraftMoon, #spCraftTorch, #spCraftTorchLog, #spAttachStar, #spAttachMoon')) play('craft');
    else if (t.closest('.dh-presets .dh-btn[data-key="presetAll"]')) play('furnish');
  }, true);
  if (typeof MutationObserver === 'undefined') return;
  const panel = document.getElementById('inventoryPanel'), held = document.getElementById('invCursor');
  const shown = (el) => !!el && !!el.style.display && el.style.display !== 'none';
  if (panel) { let was = shown(panel); new MutationObserver(() => { const is = shown(panel); if (is && !was) play('open'); was = is; }).observe(panel, { attributes: true, attributeFilter: ['style'] }); }
  if (held) { // 持ち上げたら「掴む」、置いたり入れ替えたりしたら「置く」
    let prev = '';
    new MutationObserver(() => { const now = shown(held) ? held.innerHTML : ''; if (now !== prev && shown(panel)) play(prev ? 'place' : 'grab'); prev = now; }).observe(held, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true });
  }
})();
