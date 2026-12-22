// video-recorder-core.js (v1.106) — 軽量な4K長時間録画のきまり。画面に依存しない(Nodeで試験できる)。
//   ・内部の描画は、480×270 のまま。出力のキャンバスへ、整数倍(4K=8倍・フルHD=4倍)の「最近傍」で拡大して、動画にする。
//     (480×270 のピクセル感を、そのまま、高解像度の動画にする。4Kで描画し直すわけではないので、軽い)
//   ・30fps。書き出しは、少しずつ(ファイルへ直接)。全フレームを、メモリに持たない。
export const SOURCE = { w: 480, h: 270 }; // 録画中の、内部の描画の大きさ(16:9。固定)
export const FPS = 30;
export const MODES = {
  '4k': { w: 3840, h: 2160, scale: 8 },
  fhd: { w: 1920, h: 1080, scale: 4 },
};
/** 出力の大きさ。内部の描画の、整数倍であること。 */
// v1.163: 縦動画(ショート動画用、9:16)。内部の描画を 270×480 にして、同じ整数倍で拡大する(4K=2160×3840・フルHD=1080×1920)。
export const sourceSize = (vertical) => (vertical ? { w: SOURCE.h, h: SOURCE.w } : { w: SOURCE.w, h: SOURCE.h });
export const VERTICAL_ZOOM = 0.75; // 縦は、左右が狭くなるので、カメラを少し引いて、まわりも入るようにする
export function outputSize(mode, vertical = false) { const m = MODES[mode] || MODES['4k']; return vertical ? { w: m.h, h: m.w, scale: m.scale } : { w: m.w, h: m.h, scale: m.scale }; }
/** 映像のビットレート(bps)。4K: ふつう20Mbps / 高め30Mbps、フルHD: 8 / 12Mbps。 */
export function bitrateFor(mode, quality) { const hi = quality === 'high'; return mode === 'fhd' ? (hi ? 12e6 : 8e6) : (hi ? 30e6 : 20e6); }
export const AUDIO_BPS = 192000;
/** 使える形式から、いちばん望ましいものを選ぶ(YouTube向け: MP4(H.264) → WebM(VP9) → WebM(VP8))。 */
export function pickMimeType(isSupported, mode = '4k') {
  const h264 = mode === 'fhd' ? 'avc1.640028' : 'avc1.640033'; // High profile: フルHD=Level 4.0 / 4K=Level 5.1
  const list = [`video/mp4;codecs=${h264},mp4a.40.2`, 'video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  for (const t of list) { try { if (isSupported(t)) return { mimeType: t, ext: t.startsWith('video/mp4') ? 'mp4' : 'webm' }; } catch (e) { /* 次へ */ } }
  return null;
}
export function fileName(date, ext) {
  const p = (n) => String(n).padStart(2, '0');
  return `snowman-${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.${ext}`;
}
export const estimateBytes = (sec, videoBps, audioBps = AUDIO_BPS) => Math.round((sec * (videoBps + audioBps)) / 8);
export function formatElapsed(sec) { const s = Math.max(0, Math.floor(sec)), p = (n) => String(n).padStart(2, '0'); return `${Math.floor(s / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`; }
export function formatBytes(b) { return b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(0)} MB` : `${Math.max(0, Math.round(b / 1e3))} KB`; }

/** 録画の経過時間。一時停止していた間(別のタブを見ていた間など)は、数えない。動画の長さと合う。 */
export function createPauseClock() {
  let start = null, pausedAt = null, paused = 0;
  return {
    start(now) { start = now; pausedAt = null; paused = 0; },
    pause(now) { if (start !== null && pausedAt === null) pausedAt = now; },
    resume(now) { if (pausedAt !== null) { paused += now - pausedAt; pausedAt = null; } },
    /** 経過(秒)。一時停止中は、止まっていた時刻までで、止まる。 */
    elapsed(now) { if (start === null) return 0; const end = pausedAt !== null ? pausedAt : now; return Math.max(0, (end - start - paused) / 1000); },
    isPaused: () => pausedAt !== null,
  };
}

/** 30fps に間引く。描画の速さが、30より速くても、遅くても、動画の速さが、実際の時間と合う。 */
export function createFramePacer(fps = FPS) {
  const step = 1000 / fps; let next = null;
  return {
    /** now(ms)で、1コマ、取り込むか。 */
    shouldCapture(now) {
      if (next === null) { next = now + step; return true; }
      if (now + 1 < next) return false;
      next += step; if (now - next > step * 3) next = now + step; // 大きく遅れたら、追いつこうとせず、やり直す(コマが、ばらばらに重ならないように)
      return true;
    },
    reset() { next = null; },
  };
}

/**
 * 書き出しの順番を守る(MediaRecorder のかたまりが、次々に来ても、順番に、ファイルへ書く)。
 * writable: { write(blob), close() }。書き込みに失敗したら、onError を呼んで、以後は受け取らない。
 */
export function createChunkSink({ writable, onError = () => {} }) {
  let chain = Promise.resolve(), bytes = 0, failed = false, closed = false;
  return {
    push(blob) {
      if (failed || closed) return chain;
      chain = chain.then(async () => { if (failed) return; try { await writable.write(blob); bytes += blob.size; } catch (e) { failed = true; onError(e); } });
      return chain;
    },
    async close() { closed = true; await chain; if (!failed) { try { await writable.close(); } catch (e) { failed = true; onError(e); } } return bytes; },
    bytes: () => bytes, hasFailed: () => failed,
  };
}
/** ファイルに直接書けない時の、メモリに溜める版(長時間は、できない。上限を超えたら、知らせる)。 */
export function createMemorySink({ limitBytes = 1.5e9, onLimit = () => {} } = {}) {
  const chunks = []; let bytes = 0, limited = false;
  return {
    push(blob) { if (limited) return Promise.resolve(); chunks.push(blob); bytes += blob.size; if (bytes >= limitBytes) { limited = true; onLimit(bytes); } return Promise.resolve(); },
    async close() { return bytes; }, bytes: () => bytes, chunks: () => chunks, hasFailed: () => false,
  };
}

// ---- v1.107/v1.108: ワイプ(画面の隅の小さな映像)。出力のキャンバスへ、毎コマ、描き足す。 ----
//   ワイプの内部の描画は、整数のピクセル数。出力が4Kなら4倍、フルHDなら2倍に、「最近傍」で拡大する(ピクセル感を保つ)。
//   形: 四角(rect)か、円(circle)。四角は、縦横比を選べる。円は、ピクセルで、ぎざぎざに切り抜く(ぼかさない)。
//   大きさ: 長いほうの辺(円は直径)が、出力の幅の何%か(10〜40)。 枠: 表示/非表示・幅(ワイプのピクセル数で1〜8)・色。
export const WIPE_ASPECTS = { '16:9': [16, 9], '4:3': [4, 3], '1:1': [1, 1], '3:4': [3, 4], '9:16': [9, 16] };
export const WIPE_CORNERS = ['br', 'bl', 'tr', 'tl']; // 右下・左下・右上・左上
export const WIPE_SIZE_MIN = 10, WIPE_SIZE_MAX = 40, WIPE_SIZE_DEFAULT = 20; // 出力の幅に対する%
export const WIPE_BORDER_MAX = 8, WIPE_BORDER_DEFAULT = 2; // 枠の幅(ワイプのピクセル数)
export const WIPE_BORDER_COLOR_DEFAULT = '#f3efe6';
// 画角(v1.109): 固定カメラ3つ(room=部屋全体・monitor=モニターを見ている雪だるま・face=顔のアップ)・custom=自分で決めた画角・auto=3つを時々カットで切り替え。
//   標準は「1つの画角に固定」。パン・徐々にズームは、しない。
export const WIPE_CAMS = ['room', 'monitor', 'face', 'custom']; // v1.117: 画角は、固定の3つ(部屋全体・モニターを見ている雪だるま・顔のアップ)と、自分で決めた画角。「3つを、ときどき切り替える」は廃止(部屋の映像が、そのままワイプになるため)
export const WIPE_CUSTOM_DEFAULT = { px: 0.45, py: 1.65, pz: 4.6, tx: -0.3, ty: 1.38, tz: 0.55, fov: 38 }; // 「モニターを見ている雪だるま」と同じ
const CUSTOM_RANGE = { px: [-3.4, 3.7], py: [0.3, 3.1], pz: [-2.0, 6.8], tx: [-3.6, 3.9], ty: [0.1, 3.3], tz: [-2.3, 7.0], fov: [12, 70] }; // 部屋の中(stream-room.js の ROOM と同じ広さ)
/** 設定(画面からの入力・保存された値)を、安全な値にそろえる。知らない値は、既定へ。 */
export function normalizeWipe(o) {
  o = o || {};
  const num = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  const shape = o.shape === 'circle' ? 'circle' : 'rect';
  return {
    shape,
    aspect: shape === 'circle' ? '1:1' : (WIPE_ASPECTS[o.aspect] ? o.aspect : '16:9'),
    corner: WIPE_CORNERS.includes(o.corner) ? o.corner : 'br',
    size: num(o.size, WIPE_SIZE_MIN, WIPE_SIZE_MAX, WIPE_SIZE_DEFAULT),
    frame: o.frame === undefined ? true : !!o.frame,
    borderWidth: num(o.borderWidth, 1, WIPE_BORDER_MAX, WIPE_BORDER_DEFAULT),
    borderColor: typeof o.borderColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.borderColor) ? o.borderColor.toLowerCase() : WIPE_BORDER_COLOR_DEFAULT,
    flip: !!o.flip, // 左右反転(鏡のように)。左に置いて、顔を右向きにしたい時に
    show: o.show === undefined ? true : !!o.show, // v1.117: ゲーム中の画面に、ワイプ(部屋の映像)を出すか。録画に入れるかは、別の設定(recWipe)
    cam: WIPE_CAMS.includes(o.cam) ? o.cam : 'room', // 既定は、これまでと同じ「部屋全体」
    camCustom: Object.fromEntries(Object.entries(CUSTOM_RANGE).map(([k, [lo, hi]]) => { const v = Number(o.camCustom && o.camCustom[k]); return [k, Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : WIPE_CUSTOM_DEFAULT[k]]; })),
  };
}
/** ワイプの置き場所と大きさ。mode=出力の種類、opts=設定(normalizeWipe にかける)。 */
export function wipeLayout(mode, opts, vertical = false) { const o = outputSize(mode, vertical); return wipeLayoutFor(o.w, o.h, opts); }
/** v1.117: 出力の大きさ(W×H。録画の映像でも、画面でも)に対する、ワイプの配置。k = W/960 が、ワイプの1ピクセルの大きさ。 */
export function wipeLayoutFor(W, H, opts) {
  const c = normalizeWipe(opts), o = { w: W, h: H }, k = o.w / 960; // k: 4K=4 / フルHD=2(ワイプの1ピクセルが、出力の何ピクセルか)
  const [aw, ah] = WIPE_ASPECTS[c.aspect], longer = Math.max(16, Math.round((o.w * c.size) / 100 / k));
  let rw, rh;
  if (aw >= ah) { rw = longer; rh = Math.max(1, Math.round((rw * ah) / aw)); } else { rh = longer; rw = Math.max(1, Math.round((rh * aw) / ah)); }
  if (c.shape === 'circle') rh = rw; // 円は、正方形の中
  const b = c.frame ? c.borderWidth : 0, w = rw * k, h = rh * k, margin = 20 * k; // 余白は、枠の最大(8)より大きい
  const x = c.corner === 'bl' || c.corner === 'tl' ? margin : o.w - margin - w, y = c.corner === 'tl' || c.corner === 'tr' ? margin : o.h - margin - h;
  return { x, y, w, h, rw, rh, k, b, W, H, shape: c.shape, aspect: c.aspect, corner: c.corner, color: c.borderColor, flip: c.flip };
}
/**
 * v1.117: 部屋の映像(部屋が全画面 ⇄ ワイプ の途中を含む)を、出力の絵に重ねる時の、位置・切り取り・枠・角丸。
 * L = wipeLayoutFor の結果 / p = 0(全画面の部屋)〜1(ワイプ。イージング後の値)/ srcW・srcH = 部屋のキャンバスの大きさ。
 * 部屋の絵は、枠の縦横比に合わせて、中央を切り取る(cover。画面の CSS と同じ)ので、画面と録画で同じ見た目になる。
 */
export function wipeComposite(L, p, srcW, srcH, flip = L.flip) {
  p = Math.max(0, Math.min(1, p)); const lerp = (a, b) => a + (b - a) * p;
  const dx = lerp(0, L.x), dy = lerp(0, L.y), dw = lerp(L.W, L.w), dh = lerp(L.H, L.h);
  const sa = srcW / srcH, da = dw / dh; let sx = 0, sy = 0, sw = srcW, sh = srcH;
  if (sa > da) { sw = srcH * da; sx = (srcW - sw) / 2; } else { sh = srcW / da; sy = (srcH - sh) / 2; }
  const border = L.b > 0 ? L.b * L.k * p : 0, radius = L.shape === 'circle' ? (p * Math.min(dw, dh)) / 2 : 0;
  return { full: p <= 1e-4, dx, dy, dw, dh, sx, sy, sw, sh, border, radius, flip: !!flip && p > 0.5, color: L.color };
}
/** ワイプの内側のピクセル(x,y: 0始まり)か。四角は、すべて内側。円は、中心からの距離で決める(ぼかさない)。 */
export function wipeInside(shape, rw, rh, x, y) {
  if (shape !== 'circle') return x >= 0 && y >= 0 && x < rw && y < rh;
  const dx = x + 0.5 - rw / 2, dy = y + 0.5 - rh / 2, r = rw / 2;
  return dx * dx + dy * dy <= r * r;
}
/** 枠のピクセルか。(x,y)は、枠を含めた外側の座標(0始まり。幅 rw+2b・高さ rh+2b)。内側のワイプの外で、幅 b の帯の中。 */
export function wipeFramePixel(shape, rw, rh, b, x, y) {
  if (b <= 0) return false;
  if (shape !== 'circle') { const ix = x - b, iy = y - b; return !(ix >= 0 && iy >= 0 && ix < rw && iy < rh) && x >= 0 && y >= 0 && x < rw + 2 * b && y < rh + 2 * b; }
  const dx = x + 0.5 - (rw + 2 * b) / 2, dy = y + 0.5 - (rh + 2 * b) / 2, r = rw / 2;
  return dx * dx + dy * dy <= (r + b) * (r + b) && dx * dx + dy * dy > r * r;
}

// ---- v1.140: 画面いっぱいの場面(ドールハウス編集画面・タイトルの絵本)の録画。 ----
//   画面(ウィンドウ)を、ゆがめず・切り取らず、出力(16:9)の中へ収める(contain)。ウィンドウが16:9でなければ、余白(黒い帯)ができる。
//   パネルや本のページ(HTML)も、画面の位置のまま、同じ変換で、出力へ置く。
/** 画面(vw×vh の CSS ピクセル)を、出力(W×H)へ収める変換。画面の座標 x → 出力の座標 ox + x*s。 */
export function containRect(vw, vh, W, H) {
  vw = Number(vw); vh = Number(vh);
  if (!(vw > 0) || !(vh > 0)) return { s: 1, ox: 0, oy: 0, w: W, h: H };
  const s = Math.min(W / vw, H / vh), w = vw * s, h = vh * s;
  return { s, ox: (W - w) / 2, oy: (H - h) / 2, w, h };
}
/** HTMLの重ね描き(パネルの文字など)を、描き直す間隔(ms)。描くのに時間がかかるほど、間を空ける(ゲームの重さに、影響させない)。 */
export function overlayGap(lastPaintMs, minGap = 80, maxGap = 500) {
  const t = Number(lastPaintMs); if (!(t >= 0)) return minGap;
  return Math.max(minGap, Math.min(maxGap, Math.round(t * 8)));
}

// ---- v1.142: ゲーム中のパネルが、録画の枠(ゲーム画面。16:9)より大きい・外へ出ている時の、収め方。 ----
//   ウィンドウが16:9より縦長だと、画面の高さ基準(94vh)のパネルが、ゲーム画面の上下より大きくなり、切れる。
//   その要素だけを、枠に収める(大きすぎれば、縮小。外へ出ていれば、中へ移動)。収まっていれば、そのまま(縮小しない)。
/** base = 画面→出力の変換(通常の録画)。R = 録画の枠(画面の中の位置)。r = 要素の位置。戻り値: その要素に使う変換 { s, ox, oy }。 */
export function fitIntoRect(base, R, r, tol = 1.5) {
  if (!R || !r || !(R.width > 0 && R.height > 0) || !(r.width > 0 && r.height > 0)) return base;
  if (r.left >= R.left - tol && r.top >= R.top - tol && r.right <= R.right + tol && r.bottom <= R.bottom + tol) return base; // 収まっている
  const f = Math.min(1, R.width / r.width, R.height / r.height), w = r.width * f, h = r.height * f;
  const cx = Math.max(R.left + w / 2, Math.min(R.right - w / 2, r.left + r.width / 2)), cy = Math.max(R.top + h / 2, Math.min(R.bottom - h / 2, r.top + r.height / 2));
  const ucx = r.left + r.width / 2, ucy = r.top + r.height / 2; // 要素の中心 → (cx, cy) へ。大きさは f 倍
  return { s: base.s * f, ox: base.ox + base.s * (cx - f * ucx), oy: base.oy + base.s * (cy - f * ucy) };
}
