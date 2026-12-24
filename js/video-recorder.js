import { currentCursor, drawCursor } from './record-cursor.js';
import { portraitItems, bookView } from './portrait-compose.js';
// video-recorder.js (v1.106) — 軽量な4K長時間録画(画面と、MediaRecorder を使う部分)。きまりは video-recorder-core.js。
//   内部の描画(480×270)を、整数倍の最近傍で拡大して、出力のキャンバスに描き、映像+音(マスター出力)を、MediaRecorder で、少しずつ書き出す。
//   ファイルへは、File System Access API(Chrome・Edge)で、直接書く(数時間でも、メモリを使わない)。使えないブラウザでは、メモリに溜める(短時間だけ)。
import { sourceSize, FPS, outputSize, bitrateFor, AUDIO_BPS, pickMimeType, fileName, estimateBytes, createFramePacer, createChunkSink, createMemorySink, createPauseClock, wipeLayout, normalizeWipe, wipeComposite, containRect, overlayGap, fitIntoRect } from './video-recorder-core.js';
import { paintDom } from './dom-paint.js'; // v1.140: 画面のHTML(パネル・本のページの文字)を、録画の絵へ、描き写す

// getRoomFrame(v1.117): 部屋の映像を返す関数。戻り値: { canvas, p }(p = 0: 部屋が全画面 〜 1: 右下などのワイプ。イージング後の値)。
//   画面に出ている「部屋 ⇄ ワイプ」と同じものを、ゲーム画面の上に重ねて録画する(縮む途中・ワイプをクリックして部屋が全画面に戻る場面も、含めて)。
//
// getTakeover(v1.140): 画面いっぱいの場面(ドールハウスの編集画面・タイトルの絵本)の間だけ、ゲーム画面の代わりに録るものを返す関数。無ければ null(いつもどおり、ゲーム画面+ワイプ)。
//   戻り値: { kind, view: { w, h }(画面の大きさ。CSSピクセル), layers: [{ canvas, rect: { x, y, w, h }(画面の中の位置), alpha } | { draw(ctx, map), alpha }], roots: [HTML要素](パネルや本のページ。文字として描き写す) }
//   画面は、ゆがめず・切り取らず、16:9の出力へ収める。新しい3Dの描画は、しない(すでに描かれたキャンバスを、写すだけ。HTMLは、間引いて描き、描いた絵を、毎コマ、写す)。
//
// getHud(v1.141): 通常の録画(ゲーム画面+ワイプ)の上に、重ねて描き写すHTML。今、画面に出ているものだけの配列(設定パネル・インベントリ・編集の左上の画面・ホットバーなど)。無ければ null / 空。
//   ゲーム画面の範囲(16:9に固定された画面)に合わせて、描き写す。ワイプの下・きらめきの下。
// getOverlays(v1.141): どの場面でも、いちばん上に重ねる、画面の座標の絵(きらめき)。[{ canvas, rect: { x, y, w, h } }]。
export function createVideoRecorder({ getSourceCanvas, getRoomFrame = null, getTakeover = null, getPortraitGame = null, getHud = null, getOverlays = null, onState = () => {}, nowMs = () => performance.now() } = {}) {
  let wipeOn = false, wipeLayoutNow = null;
  let ovl = null, ovlCtx = null, ovlAt = -1e9, ovlGap = 80, ovlKind = '', hudOn = false; // v1.140: HTMLの重ね描き用の絵(出力と同じ大きさ。録画中の、画面いっぱいの場面だけ)
  let pauseClock = createPauseClock(), pausedByHidden = false;
  let rec = null, out = null, octx = null, pacer = createFramePacer(FPS), sink = null, startedAt = 0, info = null, audioDest = null, masterRef = null, fsMode = false, failedMsg = '';
  const SE = () => (typeof window !== 'undefined' ? window.SoundEngine : null);
  const supported = () => typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';

  // 別のタブ・隠れたウィンドウでは、ブラウザが、描画を止める(これは、止められない)。
  //   以前は、そのあいだ、同じ絵のまま、録画が続いていた(フリーズした映像)。いまは、自動で一時停止して、戻ったら、続きから録画する(隠れていた間は、録画されない)。
  function onVisibility() {
    if (!rec) return;
    if (document.hidden) {
      if (rec.state === 'recording') { try { rec.pause(); } catch (e) { return; } pauseClock.pause(nowMs()); pausedByHidden = true; onState('paused'); }
    } else if (pausedByHidden) {
      pausedByHidden = false; pacer.reset(); try { rec.resume(); } catch (e) { return; } pauseClock.resume(nowMs()); onState('resumed', info);
    }
  }
  function disposeWipe() { wipeOn = false; wipeLayoutNow = null; }
  /** 角丸の四角(r が、短い辺の半分以上なら、円・だ円)の、パスを作る。 */
  function pathRR(c, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2)); c.beginPath();
    if (r <= 0.01) { c.rect(x, y, w, h); return; }
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function cleanupAudio() { try { if (masterRef && audioDest) masterRef.disconnect(audioDest); } catch (e) { /* もう外れている */ } audioDest = null; masterRef = null; }

  let srcSize = sourceSize(false), portrait = false, withSettings = true;
  async function start({ mode = '4k', quality = 'normal', wipe: wipeOpt = null, vertical = false, settings = true } = {}) {
    portrait = !!vertical; withSettings = !!settings;
    srcSize = sourceSize(false); // v1.167: 画面は、縦の録画でも横のまま
    if (rec) return false;
    if (!supported()) { onState('unsupported'); return false; }
    const src = getSourceCanvas && getSourceCanvas();
    if (!src) return false;
    const size = outputSize(mode, vertical), pick = pickMimeType((t) => MediaRecorder.isTypeSupported(t), mode);
    if (!pick) { onState('unsupported'); return false; }
    // 保存先(ボタンを押した、その場で選ぶ必要がある)
    let writable = null; fsMode = false; failedMsg = '';
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({ suggestedName: fileName(new Date(), pick.ext), types: [{ description: 'Video', accept: { [pick.mimeType.split(';')[0]]: ['.' + pick.ext] } }] });
        writable = await handle.createWritable(); fsMode = true;
      } catch (e) { if (e && e.name === 'AbortError') { onState('cancelled'); return false; } /* 使えない: メモリへ */ }
    }
    sink = fsMode ? createChunkSink({ writable, onError: (e) => { failedMsg = String(e && e.message || e); stop(true); onState('error', failedMsg); } }) : createMemorySink({ onLimit: () => { onState('limit'); stop(); } });
    out = document.createElement('canvas'); out.width = size.w; out.height = size.h;
    octx = out.getContext('2d', { alpha: false }); octx.imageSmoothingEnabled = false; // 最近傍(ぼかさない)
    // ワイプ(任意): 作れなければ、ワイプなしで、録画を続ける(録画そのものは、止めない)
    wipeOn = false; wipeLayoutNow = null;
    if (wipeOpt && wipeOpt.enabled && getRoomFrame) { try { wipeLayoutNow = wipeLayout(mode, wipeOpt, vertical); wipeOn = true; } catch (e) { disposeWipe(); onState('wipe-failed'); } }
    const stream = out.captureStream(FPS);
    // 音: マスターの出力を、そのまま録る
    try {
      const se = SE(), ctx = se && se.getContext && se.getContext(), master = se && se.getMasterGain && se.getMasterGain();
      if (ctx && master && ctx.createMediaStreamDestination) { audioDest = ctx.createMediaStreamDestination(); master.connect(audioDest); masterRef = master; for (const t of audioDest.stream.getAudioTracks()) stream.addTrack(t); }
    } catch (e) { /* 音なしで録る */ }
    try { rec = new MediaRecorder(stream, { mimeType: pick.mimeType, videoBitsPerSecond: bitrateFor(mode, quality), audioBitsPerSecond: AUDIO_BPS }); }
    catch (e) { cleanupAudio(); disposeWipe(); onState('unsupported'); return false; }
    rec.ondataavailable = (ev) => { if (ev.data && ev.data.size && sink) sink.push(ev.data); };
    rec.onstop = () => { /* 後始末は stop() */ };
    info = { mode, quality, size, pick, videoBps: bitrateFor(mode, quality), fsMode, wipe: wipeOn };
    pacer.reset(); startedAt = nowMs(); pauseClock.start(startedAt); pausedByHidden = false;
    document.addEventListener('visibilitychange', onVisibility);
    rec.start(2000); // 2秒ごとに、書き出す
    onState('recording', info);
    return true;
  }

  /** 毎フレーム、描画のあとに呼ぶ。30fps に間引いて、出力のキャンバスへ、拡大して描く。 */
  function captureFrame() {
    if (!rec || rec.state !== 'recording') return;
    const src = getSourceCanvas && getSourceCanvas(); if (!src) return;
    if (!pacer.shouldCapture(nowMs())) return;
    let tk = null; if (getTakeover) { try { tk = getTakeover(); } catch (e) { tk = null; } } // v1.140: 編集画面・絵本の間は、そちらを録る
    if (portrait) { drawPortrait(tk, src); return; }
    if (tk) { drawTakeover(tk); return; }
    if (src.width !== srcSize.w || src.height !== srcSize.h) return; // 録画の大きさ(横480×270・縦270×480)に固定されている間だけ、取り込む(ゆがめない)
    octx.drawImage(src, 0, 0, out.width, out.height);
    drawHud(src); // v1.141: 画面に出ている、パネル・ホットバー(ゲーム画面の上、ワイプの下)
    if (wipeOn) drawRoom();
    drawExtras(containFromRect(src)); // v1.141: きらめき(いちばん上)
    paintCursor(null, src);
  }
  /** v1.167: 縦の1コマ。場面は、縦の画角で描き直した絵だけを使う(横の映像は、入れない)。画面のHTMLは、縦向きに置き直す。 */
  function drawPortrait(tk, src) {
    const W = out.width, H = out.height;
    octx.save();
    try {
      octx.setTransform(1, 0, 0, 1, 0, 0); octx.globalAlpha = 1; octx.fillStyle = '#05060c'; octx.fillRect(0, 0, W, H); octx.imageSmoothingEnabled = false;
      const book = tk && tk.kind === 'title' ? bookView(tk.roots, W, H) : null; // v1.169: 見開きの本を、画面と同じ並びで、横幅いっぱいに
      if (tk) {
        const v = tk.view || {}, s = H / v.h, cover = { s, ox: (W - v.w * s) / 2, oy: 0 }; // 色の幕などは、全面を覆う
        for (const ly of tk.layers || []) { try { if (typeof ly.draw === 'function') { octx.save(); try { ly.draw(octx, cover, v); } finally { octx.restore(); } } else if (book && ly.book) drawLayer(ly, { s: book.s, ox: book.ox + book.shift, oy: book.oy }, v); /* 閉じた表紙は、3Dの本が少し左に写るので、本だけ中央へ寄せる */ else if (ly.portrait) { const cv = ly.portrait(); if (cv) { octx.globalAlpha = ly.alpha === undefined ? 1 : ly.alpha; octx.drawImage(cv, 0, 0, W, H); octx.globalAlpha = 1; } } } catch (e) { /* この層だけ、飛ばす */ } }
      } else { const cv = safeCall(getPortraitGame); if (cv) octx.drawImage(cv, 0, 0, W, H); }
      if (book) drawDomOverlay('portrait-book', [{ roots: tk.roots.filter((el) => withSettings || el.id !== 'settingsPanel'), m: book }], W, H);
      else drawPortraitHud(tk ? tk.roots : safeCall(getHud), W, H);
    } catch (e) { /* この1コマは、あきらめる */ } finally { octx.restore(); }
    paintCursor(tk, src);
  }
  /** v1.171: カーソルを、いちばん上に。縦録画では、指している物の置き直し先に合わせる。 */
  function paintCursor(tk, src) {
    const cur = currentCursor(); if (!cur) return;
    const W = out.width, H = out.height; let m;
    if (!portrait) m = tk ? containRect((tk.view || {}).w, (tk.view || {}).h, W, H) : containFromRect(src);
    else {
      m = tk && tk.kind === 'title' ? bookView(tk.roots, W, H) : null;
      if (!m) {
        const items = portraitItems((tk ? tk.roots : safeCall(getHud)) || [], { W, H, settings: withSettings });
        m = items.find((it) => cur.el && it.el.contains(cur.el));
      }
      if (!m) { const s = (H / Math.min(window.innerHeight, (window.innerWidth * 9) / 16)) * 0.75; m = { s, ox: W / 2 - (window.innerWidth / 2) * s, oy: H / 2 - (window.innerHeight / 2) * s }; } // 3Dの場面: 縦の画角(引き 0.75)と同じ対応
    }
    const x = m.ox + cur.x * m.s, y = m.oy + cur.y * m.s;
    drawCursor(octx, cur.type, Math.max(0, Math.min(W - 8, x)), Math.max(0, Math.min(H - 8, y)), Math.min(W, H));
  }
  function drawPortraitHud(roots, W, H) {
    const items = roots && roots.length ? portraitItems(roots, { W, H, settings: withSettings }) : [];
    if (!items.length) return;
    for (const it of items) if (it.paper) { const b = it.box, p = W * 0.02; pathRR(octx, b.x - p, b.y - p, b.w + 2 * p, b.h + 2 * p, p); octx.fillStyle = '#ecd9ae'; octx.fill(); }
    drawDomOverlay('portrait', items.map((it) => ({ roots: [it.el], m: { s: it.s, ox: it.ox, oy: it.oy } })), W, H);
  }
  /** ゲーム画面(src)の、画面の中の位置から、出力への変換(通常の録画の、HTMLやきらめきを置くため)。 */
  function containFromRect(src) { const r = src.getBoundingClientRect(), s = r.width > 0 ? out.width / r.width : 1; return { s, ox: -r.left * s, oy: -r.top * s }; }
  function safeCall(fn) { if (!fn) return null; try { return fn(); } catch (e) { return null; } }
  /** v1.141: 通常の録画の上に、画面に出ているHTMLを、重ねる。何も出ていなければ、何もしない(描かず、控えも作らない)。
   *  v1.142: 録画の枠(ゲーム画面。16:9)より、パネルが大きい・外へ出ている時は、その要素だけを、枠に収める(縮小・移動)。ゲーム画面の構図は、変えない。 */
  function drawHud(src) {
    const roots = safeCall(getHud);
    if (!roots || !roots.length) { hudOn = false; return; }
    hudOn = true; const R = src.getBoundingClientRect(), base = containFromRect(src), groups = [];
    for (const el of roots) { let m = base; try { m = fitIntoRect(base, R, el.getBoundingClientRect()); } catch (e) { /* 測れない要素は、そのまま */ } groups.push({ roots: [el], m }); }
    drawDomOverlay('game', groups, out.width, out.height);
  }
  /** v1.141: どの場面でも、いちばん上に重ねる絵(きらめき)。画面の座標の絵を、変換 m で置く。 */
  function drawExtras(m) {
    const list = safeCall(getOverlays); if (!list || !list.length) return;
    for (const ly of list) { try { drawLayer(ly, m); } catch (e) { /* この絵だけ、飛ばす */ } }
  }
  /** 1枚の層(キャンバス・または描く関数)を、変換 m で、出力へ。角丸・枠・左右反転・切り取り(cover)・透明度に、対応する。 */
  function drawLayer(ly, m, v) {
    octx.save();
    try {
      octx.globalAlpha = ly.alpha === undefined ? 1 : Math.max(0, Math.min(1, ly.alpha));
      if (typeof ly.draw === 'function') { ly.draw(octx, m, v || {}); return; }
      const cv = ly.canvas; if (!cv || !(cv.width > 0 && cv.height > 0) || !ly.rect || !(ly.rect.w > 0 && ly.rect.h > 0)) return;
      const x = m.ox + ly.rect.x * m.s, y = m.oy + ly.rect.y * m.s, w = ly.rect.w * m.s, h = ly.rect.h * m.s;
      let sx = 0, sy = 0, sw = cv.width, sh = cv.height;
      if (ly.cover) { const sa = sw / sh, da = w / h; if (sa > da) { sw = sh * da; sx = (cv.width - sw) / 2; } else { sh = sw / da; sy = (cv.height - sh) / 2; } } // 枠に合わせて、中央を切り取る(画面の CSS と同じ)
      const rad = (ly.radius || 0) * m.s;
      if (ly.border && ly.border.w > 0) { const bw = ly.border.w * m.s; pathRR(octx, x - bw, y - bw, w + 2 * bw, h + 2 * bw, rad + bw); octx.fillStyle = ly.border.color || '#f3efe6'; octx.fill(); }
      if (rad > 0.01) { pathRR(octx, x, y, w, h, rad); octx.clip(); }
      if (ly.flip) { octx.translate(x + w, y); octx.scale(-1, 1); octx.drawImage(cv, sx, sy, sw, sh, 0, 0, w, h); } else octx.drawImage(cv, sx, sy, sw, sh, x, y, w, h);
    } finally { octx.restore(); }
  }

  /** v1.140: 画面いっぱいの場面を、出力へ。画面を収める(contain)→ 下の絵(キャンバス)→ HTMLの文字(間引いて描く)→ きらめき の順。失敗しても、この1コマだけ。 */
  function drawTakeover(tk) {
    const W = out.width, H = out.height, v = tk.view || {}, m = containRect(v.w, v.h, W, H);
    octx.save();
    try {
      octx.setTransform(1, 0, 0, 1, 0, 0); octx.globalAlpha = 1; octx.fillStyle = '#05060c'; octx.fillRect(0, 0, W, H); octx.imageSmoothingEnabled = false; // 余白(画面が16:9でない時)・ピクセル感は、ぼかさない
      for (const ly of tk.layers || []) { try { drawLayer(ly, m, v); } catch (e) { /* この層だけ、飛ばす */ } }
      if (tk.roots && tk.roots.length) drawDomOverlay(tk.kind, [{ roots: tk.roots, m }], W, H);
      drawExtras(m);
    } catch (e) { /* この1コマは、あきらめる */ } finally { octx.restore(); }
    paintCursor(tk, null);
  }
  /** HTMLを、文字として描き写した絵(出力と同じ大きさ)を、出力へ重ねる。groups = [{ roots, m }](要素のまとまりごとに、変換 m)。描き直しは、間引く(描くのに時間がかかるほど、間を空ける)。場面や変換が変わったら、すぐ描き直す。 */
  function drawDomOverlay(kind, groups, W, H) {
    if (!ovl) { ovl = document.createElement('canvas'); ovl.width = W; ovl.height = H; ovlCtx = ovl.getContext('2d'); ovlAt = -1e9; }
    const key = kind + '|' + groups.map((g) => `${g.m.s.toFixed(3)},${Math.round(g.m.ox)},${Math.round(g.m.oy)}`).join(';'), now = nowMs();
    if (key !== ovlKind) { ovlKind = key; ovlAt = -1e9; }
    if (now - ovlAt >= ovlGap) {
      ovlAt = now; const t0 = performance.now(); ovlCtx.setTransform(1, 0, 0, 1, 0, 0); ovlCtx.clearRect(0, 0, W, H);
      for (const g of groups) paintDom(ovlCtx, g.roots, { s: g.m.s, ox: g.m.ox, oy: g.m.oy, skip: g.m.skip });
      ovlGap = overlayGap(performance.now() - t0);
    }
    octx.save(); octx.globalAlpha = 1; octx.setTransform(1, 0, 0, 1, 0, 0); octx.drawImage(ovl, 0, 0); octx.restore();
  }
  /** 部屋の映像を、ゲーム画面の上に重ねる。全画面(p=0)なら、フレーム全体に。縮む途中・ワイプ(p=1)は、枠・円・左右反転も、画面と同じに。 */
  function drawRoom() {
    let saved = false;
    try {
      const rf = getRoomFrame(); if (!rf || !rf.canvas || !(rf.canvas.width > 0)) return;
      const L = wipeLayoutNow, C = wipeComposite(L, rf.p, rf.canvas.width, rf.canvas.height, L.flip), k = rf.k === undefined ? 1 : rf.k; // k: きらめきの演出で、ワイプが、点へ縮む・点から広がる時の、大きさ(画面と同じ)
      if (k < 0.01) return;
      if (k !== 1) { const cx = C.dx + C.dw / 2, cy = C.dy + C.dh / 2; C.dw *= k; C.dh *= k; C.dx = cx - C.dw / 2; C.dy = cy - C.dh / 2; C.border *= k; C.radius *= k; }
      octx.save(); saved = true; octx.imageSmoothingEnabled = false; // 部屋の粗いピクセルを、そのまま拡大(最近傍)
      if (C.border > 0.4) { pathRR(octx, C.dx - C.border, C.dy - C.border, C.dw + 2 * C.border, C.dh + 2 * C.border, C.radius + C.border); octx.fillStyle = C.color; octx.fill(); } // 枠(外側)
      if (!C.full) { pathRR(octx, C.dx, C.dy, C.dw, C.dh, C.radius); octx.clip(); }
      if (C.flip) { octx.translate(C.dx + C.dw, C.dy); octx.scale(-1, 1); octx.drawImage(rf.canvas, C.sx, C.sy, C.sw, C.sh, 0, 0, C.dw, C.dh); }
      else octx.drawImage(rf.canvas, C.sx, C.sy, C.sw, C.sh, C.dx, C.dy, C.dw, C.dh);
    } catch (e) { disposeWipe(); onState('wipe-failed'); }
    finally { if (saved) octx.restore(); } // 失敗しても、切り抜きの設定が、残らないように
  }

  async function stop(silent) {
    if (!rec) return null;
    const r = rec; rec = null; document.removeEventListener('visibilitychange', onVisibility);
    await new Promise((resolve) => { r.onstop = resolve; try { r.stop(); } catch (e) { resolve(); } });
    cleanupAudio(); disposeWipe();
    let bytes = 0, saved = false;
    try {
      bytes = await sink.close();
      if (!fsMode && !sink.hasFailed() && bytes > 0) { // メモリに溜めた分を、ダウンロードとして渡す
        const blob = new Blob(sink.chunks(), { type: info.pick.mimeType.split(';')[0] }), a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = fileName(new Date(), info.pick.ext); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); saved = true;
      } else saved = fsMode && !sink.hasFailed();
    } catch (e) { failedMsg = String(e && e.message || e); }
    const seconds = pauseClock.elapsed(nowMs()); // 一時停止していた間は、数えない
    out = null; octx = null; sink = null; ovl = null; ovlCtx = null; ovlKind = '';
    if (!silent) onState('stopped', { bytes, seconds, saved, fsMode });
    return { bytes, seconds, saved };
  }

  return {
    start, stop, captureFrame, supported,
    isRecording: () => !!rec,
    stats() { const sec = rec ? pauseClock.elapsed(nowMs()) : 0; return { seconds: sec, bytes: sink ? Math.max(sink.bytes(), 0) : 0, estimate: info ? estimateBytes(sec, info.videoBps) : 0, fsMode, info }; },
  };
}
