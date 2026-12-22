// intro-layer.js (v1.117) — 起動の「部屋の演出」を、画面に重ねる層。そして、ゲーム中の「ワイプ」そのもの。
//   ・部屋(visual3d/intro-room.js)のキャンバスを入れる枠(#introRoom)を、画面に固定する。
//   ・全画面 ⇄ ワイプ は、枠の位置・大きさ・枠線・円への角丸を、イージング(easeInOutCubic)で動かすだけ。中の絵(canvas)は、cover で、ゆがめずに切り取って見せる。
//   ・ワイプの形・縦横比・場所・大きさ・枠・左右反転は、設定(録画のワイプ設定と、同じもの)どおり。画角(部屋全体・モニター・顔・自分で決めた画角)も同じ。
//   ・部屋が全画面のあいだ(動いている最中も)は、ゲームへ、キー・クリック・ホイールを渡さず、ポインタロックも外す。ワイプのあいだは、ワイプへのクリックだけを受ける。
//   ・ゲーム画面(160×90の縮小コピー)を、部屋のモニターへ映す。
//   ・録画: 録画には、ここの映像(getRecordFrame: 部屋のキャンバスと、全画面⇄ワイプの進み具合 p)を、画面と同じ位置・形で、ゲーム画面に重ねて入れる。
//     だから、縮む途中・ワイプをクリックして部屋が全画面に戻る場面も、録画される。録画中は、ワイプが画面で隠れていても、部屋は動かして描く。
import { createModeMachine, fullRect, lerpRect, FULL_MS } from './intro-room-core.js';
import { wipeLayoutFor, normalizeWipe } from './video-recorder-core.js';
import { createDollhouseEditor } from './visual3d/dollhouse-editor.js'; // v1.127: ドールハウスの編集画面
import { layoutFromState } from './room-state.js';
import { createPixieDust, vanishScale, appearScale, easeOutCubic } from './pixie-dust.js'; // v1.127.1: ワイプが消える・現れる時の、妖精の粉

const KEY = 'snowman.introRoom'; // '0' なら、起動の部屋の演出を、出さない
const BUF_H = 270; // 描画の高さ(ピクセル)。ゲーム本編(480×270)と同じ粗さ
const NOOP = Object.freeze({
  enabled: false, cloneFurniture: () => null, mode: () => 'off', isBlocking: () => false, toWipe() {}, toRoom() {}, skip() {}, openDollhouse: () => false, isEditing: () => false, applyRoomState: () => false, mountRoomMini: () => false, unmountRoomMini() {}, renderRoomMini: () => false, setWipeSuppressed() {}, isWipeHidden: () => false, captureGame() {}, dispose() {},
  setWipeStyle() {}, setWipeView() {}, getWipeCameraView: () => null, setRecording() {}, getRecordFrame: () => null, getRecordTakeover: () => null, getRoomCanvas: () => null, refreshTexts() {},
  isEnabledSetting: () => readSetting(), setEnabledSetting: (v) => writeSetting(v),
});
function readSetting() { try { return localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } }
function writeSetting(v) { try { if (v) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '0'); } catch (e) { /* 保存できない環境では、保存しない */ } }

/**
 * opts = { canSkip()(v1.129: 「部屋をとばして」の表示。省略は、いつも表示), onEditorClosed()(v1.129: 編集の完了のクリックの中で、呼ぶ), getRoomState(), saveRoomState(state), getLang()(v1.127: ドールハウスの編集。getRoomState が無ければ、編集は開けない), labels: () => ({ book, keyboard, monitor, cup, lamp, lampOff, synth, sofa, snowman, wipe, skip, guide }), title, titleEn, createRoom(必須), onMode(mode) }
 * 戻り値: { enabled, mode(), isBlocking(), toWipe(), toRoom(), skip(), captureGame(canvas), dispose(), isEnabledSetting(), setEnabledSetting(bool),
 *          setWipeStyle(設定), setWipeView(画角), getWipeCameraView(), setRecording(bool), getRecordFrame(), getRoomCanvas() }
 */
export function createIntroLayer(opts = {}) {
  let params; try { params = new URLSearchParams(location.search); } catch (e) { params = new URLSearchParams(''); }
  if (params.get('room') === '0' || !readSetting() || typeof document === 'undefined') return NOOP;
  let skipStart = false; try { skipStart = sessionStorage.getItem('snowman.skipStart') === '1'; } catch (e) { /* 既定どおり */ } // ワールドを選んで読み込み直した直後は、部屋を、とばす
  const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const labels = () => { try { return (opts.labels && opts.labels()) || {}; } catch (e) { return {}; } };

  const box = document.createElement('div'); box.id = 'introRoom'; box.setAttribute('role', 'group');
  const hint = document.createElement('div'); hint.className = 'intro-hint'; hint.hidden = true;
  const guide = document.createElement('div'); guide.className = 'intro-guide';
  const skipBtn = document.createElement('button'); skipBtn.type = 'button'; skipBtn.className = 'intro-skip';
  let room;
  const startAtWipe = skipStart;
  try {
    room = opts.createRoom({
      labels, title: opts.title, titleEn: opts.titleEn, startAtPc: startAtWipe, launched: startAtWipe,
      onLaunch: () => { machine.toWipe(); },
      onHover: (text, x, y) => { if (!text) { hint.hidden = true; return; } hint.textContent = text; hint.hidden = false; hint.style.left = Math.min(x + 14, innerWidth - 150) + 'px'; hint.style.top = (y + 18) + 'px'; },
    });
  } catch (e) { console.warn('[intro-room] 部屋を作れなかったので、とばします', e); return NOOP; } // WebGLが足りない等。ゲームには、影響しない
  const machine = createModeMachine({ start: startAtWipe ? 'wipe' : 'room', duration: FULL_MS });
  box.appendChild(room.canvas); box.appendChild(guide); box.appendChild(hint); box.appendChild(skipBtn); document.body.appendChild(box);
  room.canvas.style.imageRendering = 'pixelated'; box.style.boxSizing = 'content-box';

  let dioUntil = 0; // v1.130: ドールハウスの中に、部屋(立体)を置いている間は、ワイプを出さない設定でも、部屋を動かす(その期限)
  let fx = null, dust = null; // v1.127.1: 編集の出入りの演出(vanish=ワイプが縮んで消える → in=編集画面が現れる / out=編集画面が消える → spark=きらめき → appear=点から大きくなる)
  const getDust = () => dust || (dust = createPixieDust());
  let suppress = false, hiddenByBook = false; // v1.139: タイトルの本が見えている間は、ワイプを出さない(suppress = 本が見えている / hiddenByBook = きらめいて消えて、いま、隠れている)
  let editor = null, wantEdit = false, editFrom = 'room', pendingFinal = null; // v1.127: ドールハウスの編集画面(editFrom = 編集を始めた時の画面。終わったら、そこへ戻る)
  let raf = 0, last = performance.now(), lastRender = 0, vw = 0, vh = 0, lastMode = '', guideTimer = 0, disposed = false, recording = false;
  const born = performance.now();
  let wipeStyle = normalizeWipe({}); // 設定(形・縦横比・場所・大きさ・枠・左右反転・ワイプを出すか)
  const gameBuf = document.createElement('canvas'); gameBuf.width = 160; gameBuf.height = 90; const gctx = gameBuf.getContext('2d'); let gameAt = -1e9, haveFrame = false;

  function refreshTexts() { const L = labels(); skipBtn.textContent = L.skip || 'Skip'; guide.textContent = L.guide || ''; if (machine.mode === 'wipe') box.title = L.wipe || ''; }
  function fitBuffer() { // 画面の縦横比に合わせた、低解像度の描画サイズ
    vw = document.documentElement.clientWidth || innerWidth; vh = document.documentElement.clientHeight || innerHeight;
    if (window.__recStage) { vw = window.__recStage.w; vh = window.__recStage.h; } // v1.164: 縦の録画中は、9:16 の舞台の大きさで描く
    const aspect = Math.max(0.55, Math.min(2.4, vw / Math.max(1, vh)));
    room.setSize(Math.round(BUF_H * aspect), BUF_H);
  }
  function exitLocks() { try { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* なくても、よい */ } try { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); } catch (e) { /* なくても、よい */ } }
  function applyMode() {
    const m = machine.mode;
    if (m !== lastMode) {
      const was = lastMode; lastMode = m;
      const blocking = machine.isBlocking();
      room.setInteractive(m === 'room');
      if (room.setAudioMode) room.setAudioMode(m); // 部屋の音: 全画面は通常、ワイプ(ゲーム)の間は、完全に消す
      if (opts.setGameAudio) { try { opts.setGameAudio(m === 'wipe' || m === 'toWipe'); } catch (e) { /* 音の側の失敗は、部屋に、影響させない */ } } // ゲームの音: 部屋が全画面の間は、完全に消す
      if (m === 'toWipe' && room.enterWipe) room.enterWipe(); // カメラが、ワイプの画角へ動く
      if (m === 'toRoom' && room.leaveWipe) room.leaveWipe(); // カメラが、自由に見まわしていた画角へ戻る
      box.classList.toggle('is-wipe', m === 'wipe'); box.classList.toggle('is-room', m === 'room');
      document.body.classList.toggle('intro-room-open', blocking);
      if (m === 'room' || m === 'toRoom') { exitLocks(); }
      if (m === 'room') { clearTimeout(guideTimer); guide.classList.add('show'); guideTimer = setTimeout(() => guide.classList.remove('show'), 9000); }
      else guide.classList.remove('show');
      hint.hidden = true; box.title = m === 'wipe' ? (labels().wipe || '') : '';
      if (opts.onMode) { try { opts.onMode(m, was); } catch (e) { /* 画面の側の失敗は、部屋に、影響させない */ } }
      if (m === 'wipe') wantEdit = false; else if (wantEdit && m === 'room') { wantEdit = false; startEditor(); } // ワイプから、編集を頼まれていた: 部屋が全画面になったら、編集を始める
    }
  }
  function startEditor() {
    if (editor || disposed || !opts.getRoomState) return;
    try {
      editor = createDollhouseEditor({ room, host: box, getState: opts.getRoomState, onChange: (st) => { if (opts.saveRoomState) opts.saveRoomState(st); }, onExit: closeEditor, getLang: opts.getLang, keepEditMode: () => editFrom === 'wipe' && machine.mode === 'wipe' && wipeStyle.show });
      editor.open(); box.title = ''; document.body.classList.add('intro-room-open'); exitLocks();
      if (room.setAudioMode) room.setAudioMode('edit'); // 編集中は、部屋の環境音は消し、家具を置く音だけ。音は、main_game のもの
      if (opts.setGameAudio) { try { opts.setGameAudio(true); } catch (e) { /* 音の側の失敗は、編集に、影響させない */ } }
    } catch (e) { console.warn('[dollhouse] 編集画面を開けませんでした', e); editor = null; box.classList.remove('is-editing'); try { room.setEditMode(false); } catch (x) { /* 済 */ } room.setInteractive(machine.mode === 'room'); }
  }
  /** 編集の終わり。ワイプから始めた時は、編集画面(俯瞰のまま)が、すっと消えてから、部屋を元へ戻す(部屋の全画面は、一度も映らない)→ ワイプの場所で、きらめいて、点から大きくなって現れる。 */
  function closeEditor(finalState) {
    editor = null; if (opts.onEditorClosed) { try { opts.onEditorClosed(); } catch (e) { /* 歩行へ戻せなくても、続ける */ } } // 完了のクリック(ユーザー操作)の中で、すぐ呼ぶ(ポインタロックは、操作の中でしか取れない)
    try { if (opts.saveRoomState) opts.saveRoomState(finalState); } catch (e) { /* 保存できない環境でも、続ける */ }
    if (editFrom === 'wipe' && machine.mode === 'wipe' && wipeStyle.show) { pendingFinal = finalState; fx = { kind: 'out', t: 0, dur: 0.3 }; return; } // 部屋は、まだ、編集モードのまま(消えている間に、戻す)
    restoreAfterEdit(finalState);
  }
  /** 部屋を、編集の前の状態へ(配置の反映・パソコンの前・カメラ・音・入力)。 */
  function restoreAfterEdit(finalState) {
    try { room.setEditMode(false); } catch (e) { /* 済 */ }
    try { room.setLayout(layoutFromState(finalState)); } catch (e) { console.warn('[dollhouse] 配置の反映に失敗', e); }
    try { if (room.isLaunched()) room.startAtPc(); } catch (e) { /* ゲームを遊ぶ姿勢への復帰に失敗しても、部屋は、動く */ }
    const m = machine.mode; room.setInteractive(m === 'room'); if (room.setAudioMode) room.setAudioMode(m);
    if (opts.setGameAudio) { try { opts.setGameAudio(m === 'wipe' || m === 'toWipe'); } catch (e) { /* 済 */ } }
    document.body.classList.toggle('intro-room-open', machine.isBlocking());
    if (editFrom === 'wipe' && m === 'wipe') { try { if (room.reframeWipe) room.reframeWipe(); else if (room.enterWipe) room.enterWipe(); } catch (e) { /* カメラが戻らなくても、続ける */ } box.title = labels().wipe || ''; }
    else if (editFrom === 'wipe' && m === 'room') machine.toWipe(); // (途中で、全画面になっていた時の、念のため)
  }
  /** 画面の中での、ワイプの配置(設定どおり。タッチ端末は、右下のボタンを避けて、右下の指定を右上へ)。 */
  function wipeLayoutNow() { const st = wipeStyle; return wipeLayoutFor(vw, vh, { ...st, corner: coarse && st.corner === 'br' ? 'tr' : st.corner }); }
  /** 編集の出入りの演出を、dt 秒、進める。ワイプの場所(中心)で、きらめかせる。 */
  function fxStep(dt) {
    if (!fx) return;
    fx.t += dt; const u = Math.min(1, fx.t / fx.dur), Lw = wipeLayoutNow(), cx = Lw.x + Lw.w / 2, cy = Lw.y + Lw.h / 2;
    if (fx.kind === 'vanish') { // 縮んでいく縁から、ときどき、きらめきが、こぼれる。最後に、ぱっと、きらめいて、消える
      fx.acc = (fx.acc || 0) + dt * 45 * (0.3 + u); const s = vanishScale(u);
      while (fx.acc >= 1) { fx.acc -= 1; const a = Math.random() * Math.PI * 2; getDust().burst(cx + Math.cos(a) * Lw.w * s * 0.5, cy + Math.sin(a) * Lw.h * s * 0.5, 2, 0.35); }
      if (fx.t >= fx.dur) { getDust().burst(cx, cy, 100, 1.3); fx = { kind: 'in', t: 0, dur: 0.4 }; startEditor(); if (!editor) fx = null; }
    } else if (fx.kind === 'bookvanish') { // v1.139: 本が出る時に、ワイプが消える。ドールハウス編集で消える時と、同じ、きらめき(縮む縁から、こぼれて、最後に、ぱっと、弾ける)
      fx.acc = (fx.acc || 0) + dt * 45 * (0.3 + u); const s2 = vanishScale(u);
      while (fx.acc >= 1) { fx.acc -= 1; const a = Math.random() * Math.PI * 2; getDust().burst(cx + Math.cos(a) * Lw.w * s2 * 0.5, cy + Math.sin(a) * Lw.h * s2 * 0.5, 2, 0.35); }
      if (fx.t >= fx.dur) { getDust().burst(cx, cy, 100, 1.3); fx = null; hiddenByBook = true; }
    } else if (fx.kind === 'in') { if (fx.t >= fx.dur) fx = null; }
    else if (fx.kind === 'out') { if (fx.t >= fx.dur) { if (pendingFinal) { const st = pendingFinal; pendingFinal = null; restoreAfterEdit(st); } fx = { kind: 'spark', t: 0, dur: 0.3, fired: false }; } } // 編集画面が、消えきってから(箱は、見えない)、部屋を、元へ戻す
    else if (fx.kind === 'spark') { if (!fx.fired) { fx.fired = true; getDust().burst(cx, cy, 100, 1.3); } if (fx.t >= fx.dur) fx = { kind: 'appear', t: 0, dur: 0.55 }; }
    else if (fx.kind === 'appear') { if (fx.t >= fx.dur) fx = null; }
  }
  let fxK = 1; // v1.141: きらめきの演出で、ワイプが、縮む・広がる時の、画面と同じ大きさ(録画が、ワイプを同じ大きさで描くため)
  function layout() {
    fxK = 1;
    const Lw = wipeLayoutNow(), p = machine.progress(), r = lerpRect(fullRect(vw, vh), { x: Lw.x, y: Lw.y, w: Lw.w, h: Lw.h }, p);
    box.classList.toggle('rec-wipe-hidden', !!window.__recStage && p >= 0.999 && !editor && !wantEdit); // v1.164: 縦の録画中は、ワイプを出さない
    let bw = Lw.b > 0 ? Lw.b * Lw.k * p : 0; if (bw < 0.4) bw = 0; // 枠は、ワイプの外側(中身の大きさは、変えない)
    const rad = wipeStyle.shape === 'circle' ? (p * Math.min(r.w, r.h)) / 2 : 0;
    const s = box.style; s.left = (r.x - bw).toFixed(1) + 'px'; s.top = (r.y - bw).toFixed(1) + 'px'; s.width = r.w.toFixed(1) + 'px'; s.height = r.h.toFixed(1) + 'px';
    s.borderWidth = bw.toFixed(2) + 'px'; s.borderColor = Lw.color; s.borderRadius = (rad + bw).toFixed(1) + 'px'; s.boxShadow = 'none';
    s.zIndex = machine.mode === 'wipe' ? '61' : '80'; // ワイプは、起動画面(60)より上、ほかの画面(設定など)の上
    room.canvas.style.transform = wipeStyle.flip && p > 0.5 ? 'scaleX(-1)' : ''; // 左右反転は、ワイプの時だけ
    // v1.127.1: ドールハウスの編集の出入り。編集画面は、画面いっぱい(ワイプからではなく、ゲームの上に、現れる)。ワイプは、その場所で、大きさだけが、変わる
    const fk = fx && fx.kind, u = fx ? Math.min(1, fx.t / fx.dur) : 0;
    if (editor || fk === 'in' || fk === 'out') {
      const f = fullRect(vw, vh); s.left = f.x + 'px'; s.top = f.y + 'px'; s.width = f.w + 'px'; s.height = f.h + 'px'; s.borderWidth = '0px'; s.borderRadius = '0px'; s.zIndex = '80'; room.canvas.style.transform = '';
      s.opacity = fk === 'in' ? easeOutCubic(u).toFixed(3) : fk === 'out' ? (1 - u).toFixed(3) : ''; s.transform = ''; s.visibility = '';
    } else if (fk === 'vanish' || fk === 'bookvanish' || fk === 'appear' || fk === 'spark') {
      const k = fk === 'vanish' || fk === 'bookvanish' ? vanishScale(u) : fk === 'appear' ? appearScale(u) : 0; fxK = k; s.opacity = ''; s.transformOrigin = '50% 50%'; s.transform = `scale(${k.toFixed(4)})`; s.visibility = k < 0.01 ? 'hidden' : '';
    } else { s.opacity = ''; s.transform = ''; s.visibility = ''; }
    box.classList.toggle('is-wipe', machine.mode === 'wipe' && !editor && !fx);
    skipBtn.style.display = opts.canSkip && !opts.canSkip() ? 'none' : ''; // v1.129: ワールドが、できていない間は、「部屋をとばして、ゲームへ」を出さない
  }
  // v1.140: 録画のための、部屋の絵の控え。編集画面の間だけ、部屋を描いた直後の絵を、2Dキャンバスへ写す(録画は、別の描画の流れから読むので、描いた直後でないと、空になる)。描き直しは、しない
  let snap = null, snapCtx = null;
  function grabSnap() {
    try {
      const c = room.canvas; if (!(c.width > 0 && c.height > 0)) return;
      if (!snap) { snap = document.createElement('canvas'); snapCtx = snap.getContext('2d'); }
      if (snap.width !== c.width || snap.height !== c.height) { snap.width = c.width; snap.height = c.height; }
      snapCtx.drawImage(c, 0, 0);
    } catch (e) { /* 控えられなくても、部屋は、動く */ }
  }
  function tick(now) {
    raf = requestAnimationFrame(tick); if (disposed) return;
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    machine.update(dt); applyMode(); fxStep(dt); layout(); if (dust) dust.update(dt);
    // v1.139: 本が見えている間は、ワイプを出さない。ワイプの場所に着いたら(部屋が縮み終えたら)、きらめいて消える。本が消える(ゲームが始まる)と、きらめいて、点から大きくなって現れる
    if (suppress && machine.mode === 'wipe' && !hiddenByBook && !editor && !fx) { if (wipeStyle.show) fx = { kind: 'bookvanish', t: 0, dur: 0.55 }; else hiddenByBook = true; }
    const hide = machine.mode === 'wipe' && (!wipeStyle.show || hiddenByBook) && !editor && !fx; // ワイプを出さない設定・本が見えている間
    box.style.display = hide ? 'none' : '';
    const dioActive = now < dioUntil; // v1.129: ドールハウスの扉を開けて、中の部屋を、映している間は、ワイプを出さない設定でも、部屋を動かす
    if (hide && !recording && !dioActive) return; // 画面にも録画にも出ない間は、動かさない・描かない
    room.update(dt);
    const every = machine.mode === 'wipe' && !recording && !editor && !fx && now >= dioUntil ? 66 : 33; // ドールハウスの中を見ている間は、なめらかに(30fps) // ワイプは15fps程度。全画面と、録画中は、30fps程度
    if (now - lastRender >= every - 1) { lastRender = now; try { room.render(); } catch (e) { console.warn('[intro-room] 描画に失敗', e); } if (recording && (editor || fx || machine.mode !== 'wipe')) grabSnap(); }
  }
  function onResize() { fitBuffer(); layout(); }
  window.addEventListener('resize', onResize); document.addEventListener('fullscreenchange', () => setTimeout(onResize, 100));

  // ---- ゲームへ渡さない(部屋が全画面のあいだ)・ワイプのクリック ----
  const stop = (e) => { e.stopPropagation(); };
  for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'dblclick', 'wheel', 'touchstart', 'touchmove', 'touchend', 'contextmenu']) box.addEventListener(ev, stop, { passive: false });
  box.addEventListener('click', (e) => { e.stopPropagation(); if (machine.mode === 'wipe' && !editor && !fx) machine.toRoom(); });
  skipBtn.addEventListener('click', (e) => { e.stopPropagation(); api.skip(); });
  const isTyping = (e) => { const t = e.target; return !!(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)); };
  const passKey = (e) => e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key || '') || (e.key || '').toLowerCase() === 'f'; // フルスクリーン(F)・ブラウザの操作は、そのまま
  function onKey(e, down) {
    if ((!machine.isBlocking() && !editor) || isTyping(e)) return;
    if (editor) { // v1.127: 編集中の、キー(R=回す・Delete=しまう・Ctrl+Z=戻す・Esc=完了・矢印=視点)
      const k = (e.key || '').toLowerCase(), mod = e.ctrlKey || e.metaKey || e.altKey;
      if ((!mod && ['r', 'delete', 'backspace', 'escape', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) || ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'z')) { editor.keyEvent(e, down); e.stopImmediatePropagation(); e.preventDefault(); return; }
    }
    if (passKey(e)) return;
    room.keyEvent(e, down); e.stopImmediatePropagation(); if (/^(Arrow|\s)/.test(e.key || '') || e.key === ' ') e.preventDefault();
  }
  window.addEventListener('keydown', (e) => onKey(e, true), true); window.addEventListener('keyup', (e) => onKey(e, false), true);
  window.addEventListener('blur', () => room.clearKeys());

  const api = {
    enabled: true,
    mode: () => machine.mode,
    isBlocking: () => machine.isBlocking(),
    toWipe() { machine.toWipe(); },
    toRoom() { if (machine.mode === 'wipe' && (editor || fx)) return; machine.toRoom(); }, // v1.139: 本の「部屋に戻る」からも呼ぶ(ワイプを押したのと、同じ)
    /** v1.127: ドールハウスの編集画面を開く(ワイプなら、いったん、部屋が全画面に戻ってから)。開けない時は false。 */
    openDollhouse() {
      if (disposed || editor || wantEdit || fx || !opts.getRoomState) return false;
      if (machine.mode === 'room') { editFrom = 'room'; startEditor(); return !!editor; }
      if (machine.mode === 'wipe') { editFrom = 'wipe'; document.body.classList.add('intro-room-open'); exitLocks(); /* ゲームの入力を、すぐ止める(縮んで消える間も、歩けない) */ if (!wipeStyle.show) { startEditor(); return !!editor; } fx = { kind: 'vanish', t: 0, dur: 0.65 }; return true; } // ワイプが、その場で、小さくなって消える → 編集画面
      return false; // 動いている最中
    },
    /**
     * v1.139: タイトルの本(ワールド選択・目次・設定)が見えている間は、ワイプを出さない(My Room は、将来、ユーザーごと・ワールドごとに別々。ワールドを選ぶ画面に、ワイプは、そぐわない)。
     * on=true: ワイプが出ていれば、きらめいて消える / on=false: 消えていれば、きらめいて、点から大きくなって現れる(ゲームが始まった時)。
     */
    setWipeSuppressed(on) {
      on = !!on; if (on === suppress) return; suppress = on;
      if (on) { if (fx && (fx.kind === 'spark' || fx.kind === 'appear')) fx = null; } // 現れている途中なら、そのまま、消える側へ
      else if (hiddenByBook) { hiddenByBook = false; if (machine.mode === 'wipe' && wipeStyle.show && !editor && !fx) fx = { kind: 'spark', t: 0, dur: 0.3, fired: false }; }
      else if (fx && fx.kind === 'bookvanish') fx = null; // 消えている途中で、本が、消えた: 消すのを、やめる
    },
    isWipeHidden: () => hiddenByBook || (suppress && machine.mode === 'wipe'),
    isEditing: () => !!editor || wantEdit || !!fx,
    /**
     * v1.130: ドールハウスの中に、縮小した本物の My Room を置く(ゲーム側が、ドールハウスを描く瞬間だけ、呼ぶ。部屋の中身を、holder へ、一時的に、移す)。
     * ワイプと同じ部屋(同じ家具・同じ雪だるま・同じ行動)を、別のカメラから描くだけ。置けない時は false。描いたら、すぐ unmountRoomMini。
     */
    cloneFurniture(id, o) { try { return room && room.cloneFurniture ? room.cloneFurniture(id, o) : null; } catch (e) { return null; } }, // v1.150: 地形に落ちている家具の見た目(部屋の部品の複製)
    mountRoomMini(holder) {
      if (disposed || editor || fx || machine.mode !== 'wipe' || !room.mountMiniature) return false; dioUntil = performance.now() + 400;
      try { return room.mountMiniature(holder); } catch (e) { return false; }
    },
    /** v1.132: 縮小した My Room を、ゲームの描画器で、重ねて描く(部屋の中身を、ゲームの scene へ移さない。ちらつきの原因だった光・影の混ざりを、無くす)。描けた時は true。 */
    renderRoomMini(gameRenderer, gameCamera, holder) {
      if (disposed || editor || fx || machine.mode !== 'wipe' || !room.renderMiniature) return false; dioUntil = performance.now() + 400;
      try { return room.renderMiniature(gameRenderer, gameCamera, holder); } catch (e) { return false; }
    },
    unmountRoomMini() { try { if (room.unmountMiniature) room.unmountMiniature(); } catch (e) { /* 戻せなくても、続ける */ } },
    /** v1.129: 部屋の配置を、まるごと入れ替える(「部屋を初期セットに戻す」)。編集中は、何もしない。 */
    applyRoomState(st) { if (disposed || editor || fx) return false; try { room.setLayout(layoutFromState(st)); if (room.isLaunched()) room.startAtPc(); if (opts.saveRoomState) opts.saveRoomState(st); return true; } catch (e) { console.warn('[room] 配置の入れ替えに失敗', e); return false; } },
    /** 部屋の演出をとばして、すぐ、ゲームへ(雪だるまは、パソコンの前でゲームを遊ぶ状態になって、部屋はワイプへ縮む)。 */
    skip() { if (machine.mode !== 'room') return; if (!room.isLaunched()) room.startAtPc(); machine.toWipe(); },
    /** ワイプの見た目の設定(normalizeWipe の結果): 形・縦横比・場所・大きさ・枠・左右反転・画面に出すか。 */
    setWipeStyle(o) { wipeStyle = normalizeWipe(o); if (vw) layout(); },
    /** ワイプの画角(pos・target・fov)。ワイプの間は、すぐ、そちらへ動く。起動の直後は、動きなしで。 */
    setWipeView(v, instant) { if (room.setWipeCamera) room.setWipeCamera(v, instant || performance.now() - born < 2000); },
    getWipeCameraView() { return room.getWipeCameraView ? room.getWipeCameraView() : null; },
    /** 録画中は、ワイプが画面で隠れていても、部屋を動かして描き、ワイプも30fpsで描く。 */
    setRecording(v) { recording = !!v; },
    /** 録画へ渡す部屋の映像: { canvas, p } (p = 0 部屋が全画面 〜 1 ワイプ。イージング後)。 */
    getRecordFrame() { return disposed ? null : { canvas: room.canvas, p: machine.progress(), mode: machine.mode, k: fxK }; },
    /** v1.141: きらめき(画面全体の、透明な2Dキャンバス)。粒が、飛んでいる間だけ。録画が、いちばん上に、そのまま写す。 */
    getRecordDust() { if (disposed || !dust || !dust.isActive() || !(dust.canvas.width > 0)) return null; return { canvas: dust.canvas, rect: { x: 0, y: 0, w: document.documentElement.clientWidth || innerWidth, h: document.documentElement.clientHeight || innerHeight } }; },
    /**
     * v1.140: 編集画面(出入りのフェードを含む)の間、録画が、ゲーム画面の代わりに録るもの。編集画面でなければ null。
     * { kind: 'edit', layers: [{ canvas(部屋の絵の控え), rect(画面の中の位置), alpha(フェードの透明度) }], roots: [編集パネルの要素] }。view は、呼ぶ側(画面の大きさ)が足す。
     */
    getRecordTakeover() {
      if (!disposed && !editor && !fx && machine.mode !== 'wipe') { // v1.141: 起動時の、部屋の全画面と、ワイプへ縮む・戻る動き(ワイプの録画の設定に、関係なく、録る)
        if (!snap) return null;
        const r = box.getBoundingClientRect(), bcs = getComputedStyle(box), bw = parseFloat(bcs.borderTopWidth) || 0, p = machine.progress();
        const inner = { x: r.left + bw, y: r.top + bw, w: r.width - 2 * bw, h: r.height - 2 * bw };
        return { kind: 'room', layers: [{ canvas: snap, rect: inner, cover: true, flip: !!wipeStyle.flip && p > 0.5, radius: wipeStyle.shape === 'circle' ? (p * Math.min(inner.w, inner.h)) / 2 : 0, border: bw > 0.4 ? { w: bw, color: bcs.borderTopColor } : null }], roots: [guide, hint, skipBtn], backdrop: true };
      }
      if (disposed || !(editor || (fx && (fx.kind === 'in' || fx.kind === 'out')))) return null;
      if (!snap) return null; // まだ、1枚も、控えていない(編集の最初の1コマ): いつもの録画へ
      const r = room.canvas.getBoundingClientRect(), o = box.style.opacity, alpha = o === '' ? 1 : Math.max(0, Math.min(1, parseFloat(o)));
      return { kind: 'edit', layers: [{ canvas: snap, rect: { x: r.left, y: r.top, w: r.width, h: r.height }, alpha: Number.isFinite(alpha) ? alpha : 1 }], roots: editor && editor.root ? [editor.root] : [] };
    },
    getRoomCanvas() { return room.canvas; },
    /** ゲームの描画の直後に呼ぶ。ゲーム画面を、160×90 に縮めて、部屋のモニターへ渡す(0.1秒に1回)。 */
    captureGame(c) {
      if (disposed) return;
      const now = performance.now(); if (now - gameAt < 100) return; gameAt = now;
      try { gctx.drawImage(c, 0, 0, 160, 90); if (!haveFrame) { haveFrame = true; room.setGameFrame(gameBuf); } } catch (e) { /* 取れなければ、前のまま */ }
    },
    refreshTexts,
    isEnabledSetting: readSetting, setEnabledSetting: writeSetting,
    dispose() { disposed = true; pendingFinal = null; if (dust) { dust.dispose(); dust = null; } fx = null; if (editor) { try { editor.dispose(); } catch (e) { /* 済 */ } editor = null; } if (opts.setGameAudio) { try { opts.setGameAudio(true); } catch (e) { /* 済 */ } } // 部屋が無くなったら、ゲームの音は、いつも通す
      cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); try { room.dispose(); } catch (e) { /* もう、捨てられている */ } box.remove(); document.body.classList.remove('intro-room-open'); },
    room, // 試験用
  };
  fitBuffer(); refreshTexts(); applyMode(); layout();
  if (startAtWipe && room.enterWipe) room.enterWipe(true);
  raf = requestAnimationFrame(tick);
  return api;
}
