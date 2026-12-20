// room-radio.js (v1.148) — アンティークラジオの音(Harmonic Tapes RADIO edition を移植)。
//   ・音源: js/htape-radio-r4-20261217_4.js(古典スクリプト。最初のスイッチ(またはクリック)で、読み込む)。ゲーム本編と、同じ AudioContext を使う。
//   ・音質: TONE は low(0)で始める。帯域を 300Hz〜3.4kHz に狭める(AM.band)は、初期設定でオン(setBand で切り替え。設定画面は、ラジオ回収後に追加予定)。モノラル・軽い歪み・中域の持ち上げは、コードは残してあるが、オフ(AM.mono / distortion / midGain)。ホワイトノイズは、足さない。
//   ・2つの出口: ① 部屋(roomBus。ゲームの音の門を通らない)= 部屋が全画面の間、ふつうに聞こえる。
//                ② 世界(HRTF の立体音響 → 環境音バス。門を通る)= ゲームの間、置いてあるドールハウスの位置から、こもって漏れ聞こえる。カメラの位置・向きで、方向・距離が変わる。
//      どちらも、同じ1つのラジオの音(スイッチの入り切りは、部屋の側で行う。ゲームへ移っても、鳴り続ける)。
//   ・ドールハウスが、地形に置いてなければ、ゲームの間は、鳴らない。前面の扉が開いていると、少し明るく、大きく聞こえる。
//   ・Node(試験)や、音が出せない環境では、何もしない版になる。
const ENGINE_URL = typeof import.meta !== 'undefined' && import.meta.url ? new URL('../htape-radio-r4-20261217_4.js', import.meta.url).href : 'js/htape-radio-r4-20261217_4.js';
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const RADIO_STYLE_IDS = ['ambient_drone', 'ambient_piano', 'ambient_cinematic', 'ambient_pad'];
/** ラジオの設定(v1.155: 設定画面から、変えられる。Harmonic Tapes RADIO edition の設定 + 帯域のオン・オフ)。既定値は、これ。 */
export const RADIO_SETTINGS_DEFAULTS = {
  tone: 0, // TONE: 0 = low(暗い・やわらかい)〜 1 = bright(明るい)。ラジオらしい音にするため、既定は 0
  volume: 0.85, // 0〜1
  styles: [...RADIO_STYLE_IDS], // 選ばれる曲のスタイル(1つ以上)
  songMin: 1, songMax: 1.5, // 1曲の長さ(分。0.3〜12)
  betweenMode: 'cross', fade: 6, gap: 4, // 曲と曲の間: cross(クロスフェード)/ fade(フェードアウト → 間 → フェードイン)/ gap(間だけ)。fade 秒(0.5〜30)・gap 秒(0〜60)
  quality: 'light', // light(軽い。既定)/ standard
  setMode: 'variation', // variation(既定)/ auto
  harmonics: 0, // 0 = 自動 / 32 / 48 / 64(音の倍音の数。ラジオを作る時に決まるので、次にアプリを開いた時から)
  band: true, // 300Hz〜3.4kHz に帯域を狭める(AMラジオふう)
};
const clampNum = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
/** 保存・設定画面から来た値を、範囲に収めて、完全な設定にする(足りない項目は、既定値)。 */
export function sanitizeRadioSettings(raw) {
  const D = RADIO_SETTINGS_DEFAULTS, r = raw && typeof raw === 'object' ? raw : {};
  const styles = Array.isArray(r.styles) ? RADIO_STYLE_IDS.filter((id) => r.styles.includes(id)) : [...D.styles];
  const songMin = clampNum(r.songMin, 0.3, 12, D.songMin), songMax = Math.max(songMin, clampNum(r.songMax, 0.3, 12, D.songMax));
  return {
    tone: clampNum(r.tone, 0, 1, D.tone), volume: clampNum(r.volume, 0, 1, D.volume), styles: styles.length ? styles : [...D.styles],
    songMin, songMax, betweenMode: ['cross', 'fade', 'gap'].includes(r.betweenMode) ? r.betweenMode : D.betweenMode,
    fade: clampNum(r.fade, 0.5, 30, D.fade), gap: clampNum(r.gap, 0, 60, D.gap),
    quality: r.quality === 'standard' ? 'standard' : 'light', setMode: r.setMode === 'auto' ? 'auto' : 'variation',
    harmonics: [32, 48, 64].includes(Number(r.harmonics)) ? Number(r.harmonics) : 0, band: r.band === undefined ? D.band : !!r.band,
  };
}
/** 音源(HarmonicTapesRadio.create)の作り方の設定へ。 */
export const toEngineOptions = (s) => ({ styles: s.styles, songLength: { min: s.songMin, max: s.songMax }, between: { mode: s.betweenMode, fade: s.fade, gap: s.gap }, tone: s.tone, volume: s.volume, quality: s.quality, setMode: s.setMode, ...(s.harmonics ? { harmonics: s.harmonics } : {}) });
export const RADIO_DEFAULTS = toEngineOptions(RADIO_SETTINGS_DEFAULTS); // (v1.148 からの名前。互換のため)

/** AMラジオふうの、音のつくり。
 *  band: 300Hz〜3.4kHz に帯域を狭める(v1.152: 初期設定は、オン。設定画面で、切り替えられる(setBand))。
 *  mono / distortion: モノラル化・軽い歪み(v1.149 でオフにした。コードは残してある)。midGain: 1.1kHz付近の持ち上げ(dB。0 = なし)。 */
export const AM = { band: true, mono: false, distortion: false, hp: 300, lp: 3400, midHz: 1100, midGain: 0, drive: 1.6, level: 0.9 };
/** ドールハウスから、漏れて聞こえる時の、こもり具合(閉じている/前面の扉が開いている)。 */
export const LEAK = { closed: { lp: 1100, gain: 0.55 }, open: { lp: 2800, gain: 1.0 } };

function makeStub() { return { enabled: false, setBand() {}, isBand: () => false, getSettings: () => sanitizeRadioSettings(), setSettings: (p) => sanitizeRadioSettings(p), isOn: () => false, state: () => 'off', prepare: async () => false, start: async () => false, stop() {}, toggle: async () => false, setMode() {}, update() {}, setWorld() {}, dispose() {} }; }

export function createRoomRadio({ SE, loadScript, engineUrl = ENGINE_URL, onError, settings: initial, onSettingsChange } = {}) {
  SE = SE || (typeof window !== 'undefined' ? window.SoundEngine : null);
  if (!SE || !SE.getContext || !SE.getRoomBus || !SE.getAmbientBus || !SE.createSpatialPanner || typeof document === 'undefined') return makeStub();
  let ctx = null, engine = null, making = null, on = false, mode = 'room', st = 'off', err = null;
  let settings = sanitizeRadioSettings(initial);
  let bandGain = null, bypassGain = null, bandOn = settings.band;
  let inNode = null, roomGain = null, worldGain = null, worldLp = null, panner = null, volNode = null;
  let worldRel = null, worldOpen = false, lastKey = -1;

  function buildChain() {
    ctx = SE.getContext();
    inNode = ctx.createGain(); if (AM.mono) { inNode.channelCount = 1; inNode.channelCountMode = 'explicit'; inNode.channelInterpretation = 'speakers'; } // AM.mono の時だけ、左右を混ぜて、モノラルに
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = AM.hp; hp.Q.value = 0.7;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = AM.lp; lp.Q.value = 0.8;
    const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = AM.midHz; mid.Q.value = 0.9; mid.gain.value = AM.midGain;
    const sh = ctx.createWaveShaper(); const n = 1024, curve = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(x * AM.drive) / Math.tanh(AM.drive); } sh.curve = curve; sh.oversample = '2x'; // ごく軽い歪み
    volNode = ctx.createGain(); volNode.gain.value = AM.level * (SE.getAmbientVolume ? SE.getAmbientVolume() : 1);
    // 2本の道: 帯域を狭める道(bandGain)と、そのままの道(bypassGain)。setBand で、切り替える(切り替えの音の途切れを避けるため、どちらも、つないだまま、音量だけ入れ替える)
    bandGain = ctx.createGain(); bypassGain = ctx.createGain(); inNode.connect(bandGain); inNode.connect(bypassGain);
    let tail = lp; bandGain.connect(hp); hp.connect(lp);
    if (AM.midGain) { lp.connect(mid); tail = mid; }
    if (AM.distortion) { tail.connect(sh); tail = sh; }
    tail.connect(volNode); bypassGain.connect(volNode); applyBand(true);
    roomGain = ctx.createGain(); roomGain.gain.value = mode === 'room' ? 1 : 0; volNode.connect(roomGain); roomGain.connect(SE.getRoomBus()); // ① 部屋
    worldLp = ctx.createBiquadFilter(); worldLp.type = 'lowpass'; worldLp.Q.value = 0.7; worldLp.frequency.value = LEAK.closed.lp;
    worldGain = ctx.createGain(); worldGain.gain.value = 0; volNode.connect(worldGain); worldGain.connect(worldLp); // ② 世界(立体音響)
    panner = SE.createSpatialPanner(0, 0, -4, false); if (SE.setSpatialProfile) SE.setSpatialProfile(panner, { rolloff: 0.55, refDistance: 2.5, air: 45 });
    worldLp.connect(panner); panner.connect(SE.getAmbientBus());
  }
  const loadEngine = loadScript || ((url) => new Promise((res, rej) => { if (window.HarmonicTapesRadio) return res(); const s = document.createElement('script'); s.src = url; s.async = true; s.onload = () => res(); s.onerror = () => rej(new Error('radio engine load failed')); document.head.appendChild(s); }));
  /** 音源を読み込んで、ラジオを作る(音は出さない)。最初のクリックで、呼んでおく。 */
  function prepare() {
    if (engine) return Promise.resolve(true); if (making) return making;
    making = (async () => {
      try {
        st = 'loading'; await loadEngine(engineUrl); if (!window.HarmonicTapesRadio) throw new Error('HarmonicTapesRadio missing');
        if (!ctx) buildChain();
        engine = await window.HarmonicTapesRadio.create({ audioContext: ctx, connect: false, ...toEngineOptions(settings) });
        engine.output.connect(inNode); st = 'ready'; return true;
      } catch (e) { err = e; st = 'error'; making = null; if (onError) { try { onError(e); } catch (x) { /* 通知できなくても、続ける */ } } return false; }
    })();
    return making;
  }
  async function start() {
    if (on) return true; if (!(await prepare())) return false;
    try { if (SE.resume) SE.resume(); await engine.start(); on = true; st = 'on'; syncGains(); return true; } catch (e) { err = e; st = 'error'; if (onError) { try { onError(e); } catch (x) { /* 続ける */ } } return false; }
  }
  function applyBand(immediate) { if (!bandGain) return; const t = ctx.currentTime; if (immediate) { bandGain.gain.value = bandOn ? 1 : 0; bypassGain.gain.value = bandOn ? 0 : 1; } else { bandGain.gain.setTargetAtTime(bandOn ? 1 : 0, t, 0.05); bypassGain.gain.setTargetAtTime(bandOn ? 0 : 1, t, 0.05); } }
  /** 帯域を狭める(300Hz〜3.4kHz)のオン・オフ。 */
  function setBand(on) { bandOn = !!on; settings = { ...settings, band: bandOn }; applyBand(false); }
  /** 設定を、まとめて変える(範囲に収める)。音源が動いていれば、すぐ(曲の長さ・曲の間・スタイル・quality・setMode は、次の曲から)反映する。harmonics は、次にアプリを開いた時から。 */
  function setSettings(patch) {
    settings = sanitizeRadioSettings({ ...settings, ...(patch || {}) }); bandOn = settings.band; applyBand(false);
    if (engine) { try { engine.setStyles(settings.styles); engine.setSongLength(settings.songMin, settings.songMax); engine.setBetween(settings.betweenMode, settings.fade, settings.gap); engine.setTone(settings.tone); engine.setVolume(settings.volume); engine.setQuality(settings.quality); engine.setSetMode(settings.setMode); } catch (e) { /* 反映できなくても、続ける */ } }
    if (onSettingsChange) { try { onSettingsChange({ ...settings }); } catch (e) { /* 保存できなくても、続ける */ } }
    return { ...settings };
  }
  function stop() { if (!on) return; on = false; st = 'ready'; try { engine.stop(); } catch (e) { /* 止まらなくても、続ける */ } syncGains(); }
  async function toggle() { if (on) { stop(); return false; } return start(); }
  function syncGains() {
    if (!ctx || !roomGain) return; const t = ctx.currentTime;
    roomGain.gain.setTargetAtTime(mode === 'room' && on ? 1 : 0, t, 0.12);
    const wOn = mode === 'world' && on && !!worldRel;
    const lk = worldOpen ? LEAK.open : LEAK.closed;
    worldGain.gain.setTargetAtTime(wOn ? lk.gain : 0, t, 0.25); worldLp.frequency.setTargetAtTime(lk.lp, t, 0.4);
  }
  /** 'room' = 部屋が全画面 / 'world' = ゲーム(ワイプを含む)。 */
  function setMode(m) { mode = m === 'world' ? 'world' : 'room'; syncGains(); }
  /** ゲームの間、毎コマ: rel = 聞き手から見た、ドールハウスの位置 {x,y,z}(置いてなければ null)・open = 前面の扉が開いているか。 */
  function setWorld(rel, open) {
    worldOpen = !!open; const had = !!worldRel; worldRel = rel || null;
    if (panner && rel) SE.applySpatialPosition(panner, rel.x, rel.y, rel.z);
    const key = (worldRel ? 1 : 0) + (worldOpen ? 2 : 0); if (had !== !!worldRel || key !== lastKey) { lastKey = key; syncGains(); }
    if (volNode && SE.getAmbientVolume) volNode.gain.setTargetAtTime(AM.level * SE.getAmbientVolume(), ctx.currentTime, 0.05); // 設定画面の環境音の音量に、従う
  }
  function dispose() { stop(); try { if (engine && engine.dispose) engine.dispose(); } catch (e) { /* 続ける */ } engine = null; making = null; }
  return { enabled: true, setBand, isBand: () => bandOn, getSettings: () => ({ ...settings, styles: [...settings.styles] }), setSettings, isOn: () => on, state: () => st, error: () => err, prepare, start, stop, toggle, setMode, setWorld, update: setWorld, dispose, _chain: () => ({ inNode, roomGain, worldGain, worldLp, panner }) };
}
