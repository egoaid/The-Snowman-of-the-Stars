// record-cursor.js (v1.171) — 録画した動画にだけ描く、雪のミトンのカーソル(矢印・指さし・開いた手・握った手)。画面には描かない。
const st = { x: 0, y: 0, down: false, seen: false, touch: false, el: null };
const read = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 保存できなくても動く */ } };
export const cursorPrefs = { live: read('snowman.liveCursor', '1') === '1', style: read('snowman.cursorStyle', 'smooth'), on: read('snowman.recCursor', '1') === '1', size: read('snowman.recCursorSize', 'm') };
const SIZES = { s: 40, m: 56, l: 76 }; // 短い辺が1080の動画での、大きさ(px)
if (typeof window !== 'undefined' && window.addEventListener) {
  const track = (e) => { st.x = e.clientX; st.y = e.clientY; st.seen = true; st.touch = e.pointerType === 'touch'; st.el = e.target; };
  window.addEventListener('pointermove', track, true);
  window.addEventListener('pointerdown', (e) => { track(e); st.down = true; }, true);
  for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, () => { st.down = false; }, true);
  document.addEventListener('mouseleave', () => { st.seen = false; });
  const live = document.getElementById('liveCursorOn');
  if (live) { live.checked = cursorPrefs.live; live.addEventListener('change', () => { cursorPrefs.live = live.checked; write('snowman.liveCursor', live.checked ? '1' : '0'); }); }
  const look = document.getElementById('cursorStyle');
  if (look) { look.value = cursorPrefs.style; look.addEventListener('change', () => { cursorPrefs.style = look.value; write('snowman.cursorStyle', look.value); }); }
  startCursor3d().finally(() => { window.__cursorReady = true; });
  const on = document.getElementById('recCursorOn'), size = document.getElementById('recCursorSize');
  if (on) { on.checked = cursorPrefs.on; on.addEventListener('change', () => { cursorPrefs.on = on.checked; write('snowman.recCursor', on.checked ? '1' : '0'); }); }
  if (size) { size.value = cursorPrefs.size; size.addEventListener('change', () => { cursorPrefs.size = size.value; write('snowman.recCursorSize', size.value); }); }
}
export function cursorType(css, down, clickable) {
  if (css === 'grabbing' || (down && (css === 'grab' || css === 'move'))) return 'closed';
  if (css === 'grab' || css === 'move') return 'open';
  return css === 'pointer' || clickable ? 'point' : 'arrow';
}
const cssSeen = new WeakMap(); // 要素ごとに控える(毎回、html の class を外すと、画面全体の見た目を計算し直すことになる)
function cssCursor(el) {
  const key = `${el.getAttribute('style')}|${el.getAttribute('class')}|${st.down}|${el.disabled}`, hit = cssSeen.get(el); if (hit && hit.key === key) return hit.css;
  const root = document.documentElement, hidden = root.classList.contains('livecursor'); if (hidden) root.classList.remove('livecursor'); // 本来の種類を読む間だけ、戻す
  const css = getComputedStyle(el).cursor; if (hidden) root.classList.add('livecursor');
  cssSeen.set(el, { key, css }); return css;
}
/** いま描くカーソル(画面の座標と種類)。歩行中(マウスを固定中)や、指を離している間は null。 */
export function currentCursor() {
  if (!st.seen || (st.touch && !st.down) || document.pointerLockElement) return null;
  const el = st.el && st.el.nodeType === 1 ? st.el : null;
  const pad = st.touch && el && document.getElementById('touchControls'); if (pad && pad.style.display === 'block' && (pad.contains(el) || el.tagName === 'CANVAS')) return null; // 歩行中(画面のコントローラー)
  const css = el ? cssCursor(el) : '';
  return { x: st.x, y: st.y, el, type: cursorType(css, st.down, !!(el && el.closest('button,a,select,label,input,[role=button],.slot'))) };
}
let sprites = null, spec = null;
const spriteOf = (type) => (cursorPrefs.style === 'pixel' ? sprites.pixel[type] : sprites[type]);
const LIVE = { s: 30, m: 40, l: 54 }; // プレイ中の画面での大きさ(CSSのpx。48単位ぶん)
/** 3Dの絵を用意して、プレイ中のカーソル(画面の上に重ねる要素)を動かす。用意できなければ、本来のカーソルのまま。 */
async function startCursor3d() {
  try { const m = await import('./cursor-3d.js'); sprites = m.createCursorSprites(); spec = m.SPRITE; } catch (e) { console.warn('[cursor] 3Dのカーソルを作れません', e); return; }
  const style = document.createElement('style'); style.textContent = 'html.livecursor *{cursor:none!important}html.livecursor input[type=text],html.livecursor textarea{cursor:text!important}';
  const img = document.createElement('canvas'); img.width = img.height = spec.px; img.setAttribute('aria-hidden', 'true');
  img.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:100000;display:none';
  document.head.appendChild(style); document.body.appendChild(img);
  const g = img.getContext('2d'); let last = '', shown = '', cur = null;
  const tick = () => {
    const key = cursorPrefs.live ? [st.x, st.y, st.down, st.seen, st.el && st.el.style && st.el.style.cursor, !!document.pointerLockElement, cursorPrefs.size, cursorPrefs.style].join() : 'off';
    if (key !== last) {
      last = key; cur = cursorPrefs.live ? currentCursor() : null;
      if (cur && cur.el && cur.el.matches('input[type=text],textarea')) cur = null;
      document.documentElement.classList.toggle('livecursor', cursorPrefs.live && !st.touch);
      img.style.display = cur ? 'block' : 'none';
      if (cur) {
        const u = (LIVE[cursorPrefs.size] || LIVE.m) / 48;
        if (shown !== cur.type + cursorPrefs.style) { shown = cur.type + cursorPrefs.style; const sp = spriteOf(cur.type); img.width = sp.width; img.height = sp.height; img.style.imageRendering = cursorPrefs.style === 'pixel' ? 'pixelated' : 'auto'; g.drawImage(sp, 0, 0); }
        img.style.width = img.style.height = spec.units * u + 'px'; img.style.transform = `translate(${cur.x - spec.hx * u}px,${cur.y - spec.hy * u}px)`;
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
const NAVY = '#66739c', SNOW = '#fdfbf4', CUFF = '#eef0f6';
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
function star(c, x, y, r) { c.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, q = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); c.fillStyle = '#ffd34d'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = NAVY; c.stroke(); }
/** (x, y) を指す先(ホットスポット)にして描く。大きさは 48 を基準に拡大する。 */
export function drawCursor(c, type, x, y, shortSide) {
  if (!cursorPrefs.on) return;
  if (sprites) { const u = (SIZES[cursorPrefs.size] || SIZES.m) * shortSide / 1080 / 48; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.imageSmoothingEnabled = cursorPrefs.style !== 'pixel'; c.drawImage(spriteOf(type), x - spec.hx * u, y - spec.hy * u, spec.units * u, spec.units * u); c.restore(); return; }
  const k = ((SIZES[cursorPrefs.size] || SIZES.m) * shortSide) / 1080 / 48;
  c.save(); c.setTransform(k, 0, 0, k, x, y); c.globalAlpha = 1; c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = NAVY; c.fillStyle = SNOW;
  const paint = () => { c.stroke(); c.fill(); };
  if (type === 'arrow') {
    c.beginPath(); c.moveTo(0, 0); c.lineTo(30, 26); c.lineTo(18, 28); c.lineTo(24, 41); c.lineTo(16, 45); c.lineTo(10, 31); c.lineTo(1, 39); c.closePath(); paint(); star(c, 31, 41, 9);
  } else {
    if (type === 'point') { c.translate(-13, -2); rr(c, 7, 2, 12, 28, 6); paint(); rr(c, 5, 18, 32, 24, 11); paint(); }
    else if (type === 'open') { c.translate(-22, -24); rr(c, 9, 4, 26, 38, 13); paint(); rr(c, 1, 20, 14, 16, 7); paint(); }
    else { c.translate(-22, -26); rr(c, 9, 14, 28, 28, 12); paint(); rr(c, 6, 24, 18, 12, 6); paint(); }
    rr(c, 9, 40, 27, 10, 3); c.stroke(); c.fillStyle = CUFF; c.fill(); star(c, 25, 29, 6);
  }
  c.restore();
}
