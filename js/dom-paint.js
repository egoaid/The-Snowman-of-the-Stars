// dom-paint.js (v1.140) — 画面の HTML(パネル・ボタン・文字)を、キャンバスへ、描き写す。録画専用。
//   ドールハウスの編集パネル・タイトルの絵本の目次や設定のページは HTML なので、キャンバスの録画には入らない。
//   そこで、画面にある要素の「位置・色・文字」を読み取って、同じ場所へ、描き直す(画像として撮るのではなく、文字は、文字として描く。だから、4Kでも、くっきり)。
//   ・描くのは、背景色・線形グラデーション・枠線・角丸・文字(影・下線)・入力部品(つまみ・チェック・選択・文字入力)・::before の文字(目次の I. II. など)。
//   ・見えない要素(display:none・opacity 0)は、飛ばす。親の透明度は、掛け合わせる。はみ出しは、overflow で切り取る。
//   ・重くしない: 描き直しは、呼ぶ側が、間引く(video-recorder.js)。ここは、要素の数と時間に、上限を持つ。失敗しても、例外は、外へ出さない。
const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
/** 1〜3999 の数を、大文字のローマ数字へ(目次の番号: I. II. III. …)。 */
export function romanUpper(n) { n = Math.floor(Number(n)); if (!(n > 0) || n > 3999) return String(n); let o = ''; for (const [v, r] of ROMAN) while (n >= v) { o += r; n -= v; } return o; }

const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const isClear = (c) => !c || c === 'transparent' || /^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(\.0+)?\s*\)$/.test(c) || /^rgb\(\s*\d+\s+\d+\s+\d+\s*\/\s*0(\.0+)?%?\s*\)$/.test(c);
const COLOR_RE = /(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}|\b(?:white|black|transparent)\b)/g;

/** 角丸(px)。'50%' や '999px' は、短い辺の半分までに丸める。 */
function radiiOf(cs, w, h) {
  const one = (v) => { const t = String(v || '0').split(' ')[0]; const n = num(t); const px = t.endsWith('%') ? (n / 100) * Math.min(w, h) : n; return Math.max(0, Math.min(px, w / 2, h / 2)); };
  return [one(cs.borderTopLeftRadius), one(cs.borderTopRightRadius), one(cs.borderBottomRightRadius), one(cs.borderBottomLeftRadius)];
}
function rrPath(c, x, y, w, h, r) {
  c.beginPath();
  if (!r || (r[0] <= 0.01 && r[1] <= 0.01 && r[2] <= 0.01 && r[3] <= 0.01)) { c.rect(x, y, w, h); return; }
  c.moveTo(x + r[0], y); c.lineTo(x + w - r[1], y); c.arcTo(x + w, y, x + w, y + r[1], r[1]);
  c.lineTo(x + w, y + h - r[2]); c.arcTo(x + w, y + h, x + w - r[2], y + h, r[2]);
  c.lineTo(x + r[3], y + h); c.arcTo(x, y + h, x, y + h - r[3], r[3]);
  c.lineTo(x, y + r[0]); c.arcTo(x, y, x + r[0], y, r[0]); c.closePath();
}
/** linear-gradient(...) → キャンバスのグラデーション(色の並びと向きだけ。複雑なものは、近似)。作れなければ null。 */
function gradientOf(c, css, r) {
  const m = /linear-gradient\((.*)\)/s.exec(css); if (!m) return null;
  const body = m[1], first = body.split(',')[0].trim();
  let ang = 180; // 既定: 上から下
  const dm = /^(-?\d+(?:\.\d+)?)deg$/.exec(first);
  if (dm) ang = parseFloat(dm[1]); else if (/^to\s/.test(first)) { const k = first.replace(/^to\s+/, ''); ang = { top: 0, right: 90, bottom: 180, left: 270, 'top right': 45, 'right top': 45, 'bottom right': 135, 'right bottom': 135, 'bottom left': 225, 'left bottom': 225, 'top left': 315, 'left top': 315 }[k] ?? 180; }
  const stops = []; const re = new RegExp(COLOR_RE.source + '\\s*(-?\\d+(?:\\.\\d+)?%)?', 'g'); let mm;
  while ((mm = re.exec(body))) stops.push({ c: mm[1], p: mm[2] ? parseFloat(mm[2]) / 100 : null });
  if (stops.length < 2) return null;
  stops[0].p = stops[0].p ?? 0; stops[stops.length - 1].p = stops[stops.length - 1].p ?? 1;
  for (let i = 1; i < stops.length - 1; i++) if (stops[i].p === null) { let j = i; while (stops[j].p === null) j++; const a = stops[i - 1].p, b = stops[j].p; for (let k = i; k < j; k++) stops[k].p = a + ((b - a) * (k - i + 1)) / (j - i + 1); }
  const rad = (ang * Math.PI) / 180, dx = Math.sin(rad), dy = -Math.cos(rad), len = Math.abs(r.w * dx) + Math.abs(r.h * dy), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const g = c.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2);
  for (const s of stops) { try { g.addColorStop(Math.max(0, Math.min(1, s.p)), s.c); } catch (e) { /* 読めない色は、飛ばす */ } }
  return g;
}
function setLetterSpacing(c, v) { try { if ('letterSpacing' in c) { c.letterSpacing = v && v !== 'normal' ? v : '0px'; return true; } } catch (e) { /* 使えない */ } return !v || v === 'normal'; }
function fontOf(cs) { return `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; }
function ascentOf(c, size) { try { const m = c.measureText('x'); if (m && m.fontBoundingBoxAscent > 0) return m.fontBoundingBoxAscent; } catch (e) { /* 近似へ */ } return size * 0.8; }
function textXform(cs) { const t = cs.textTransform; return t === 'uppercase' ? (s) => s.toUpperCase() : t === 'lowercase' ? (s) => s.toLowerCase() : (s) => s; }
/** text-shadow の最初の1つ(色・x・y・ぼかし)。無ければ null。 */
function shadowOf(cs) { const v = cs.textShadow; if (!v || v === 'none') return null; const cm = /(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8})/.exec(v); if (!cm) return null; const rest = v.replace(cm[1], ' ').trim().split(/\s+/).map((t) => parseFloat(t)).filter((n) => Number.isFinite(n)); return { color: cm[1], x: rest[0] || 0, y: rest[1] || 0, blur: rest[2] || 0 }; }
function withShadow(st, sh, fn) { const c = st.ctx; if (!sh) { fn(); return; } c.save(); c.shadowColor = sh.color; c.shadowOffsetX = sh.x * st.s; c.shadowOffsetY = sh.y * st.s; c.shadowBlur = sh.blur * st.s; fn(); c.restore(); }

/** 文字の並びを、1行ずつ、実際の位置へ描く。範囲(Range)で、1語ずつ、位置を測る(折り返し・字間・中央寄せの結果が、そのまま、合う)。 */
function paintTextNode(node, cs, st) {
  const text = node.nodeValue; if (!text || !/\S/.test(text) || cs.visibility === 'hidden') return;
  const c = st.ctx, xf = textXform(cs), size = num(cs.fontSize, 14);
  c.font = fontOf(cs); c.fillStyle = cs.color; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  const spacingOk = setLetterSpacing(c, cs.letterSpacing), asc = ascentOf(c, size), sh = shadowOf(cs);
  const ul = /underline/.test(cs.textDecorationLine || ''), ulDot = /dotted|dashed/.test(cs.textDecorationStyle || ''), ulColor = cs.textDecorationColor && !isClear(cs.textDecorationColor) ? cs.textDecorationColor : cs.color;
  const range = st.range || (st.range = document.createRange());
  const rectOf = (a, b) => { try { range.setStart(node, a); range.setEnd(node, b); return range.getClientRects(); } catch (e) { return []; } };
  const drawAt = (str, r) => { withShadow(st, sh, () => c.fillText(xf(str), r.left, r.top + asc)); if (ul) { c.save(); c.strokeStyle = ulColor; c.lineWidth = Math.max(1, size / 14); if (ulDot) c.setLineDash([c.lineWidth, c.lineWidth * 1.6]); c.beginPath(); c.moveTo(r.left, r.bottom - 1); c.lineTo(r.right, r.bottom - 1); c.stroke(); c.restore(); } };
  // 語(英数字・記号の連なり)ごと / 1文字ずつ(日本語・絵文字など)に区切る
  const WORD = /[A-Za-z0-9'’.,!?:;/()+%\-_&@#*]/; let i = 0;
  while (i < text.length) {
    const ch = text[i]; if (/\s/.test(ch)) { i++; continue; }
    let j = i + 1;
    if (WORD.test(ch)) { while (j < text.length && WORD.test(text[j])) j++; } else { const cp = text.codePointAt(i); j = i + (cp > 0xffff ? 2 : 1); while (j < text.length && /[\u200d\ufe0f\u20e3]/.test(text[j])) j++; }
    const rs = rectOf(i, j);
    if (rs.length === 1 && spacingOk) drawAt(text.slice(i, j), rs[0]);
    else if (rs.length >= 1) { // 折り返された語・字間を、描き方が使えない時: 1文字ずつ
      for (let k = i; k < j; k++) { if (/\s/.test(text[k])) continue; const r1 = rectOf(k, k + 1); if (r1.length) drawAt(text[k], r1[0]); }
    }
    i = j;
  }
  if (!spacingOk) setLetterSpacing(c, 'normal');
  setLetterSpacing(c, 'normal');
}
/** 最初の文字の「ベースライン」と左端(::before を、そろえる目安)。 */
function firstTextMetrics(el, st) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) { if (!/\S/.test(n.nodeValue || '')) continue; const cs = getComputedStyle(n.parentElement); const range = st.range || (st.range = document.createRange()); try { range.selectNodeContents(n); } catch (e) { continue; } const rs = range.getClientRects(); if (!rs.length) continue; st.ctx.font = fontOf(cs); return { baseline: rs[0].top + ascentOf(st.ctx, num(cs.fontSize, 14)) }; }
  return null;
}
function paintPseudoBefore(el, cs, r, st) {
  let pcs; try { pcs = getComputedStyle(el, '::before'); } catch (e) { return; }
  let content = pcs && pcs.content; if (!content || content === 'none' || content === 'normal') return;
  let str = null;
  const lit = /^"(.*)"$/s.exec(content) || /^'(.*)'$/s.exec(content);
  if (lit) str = lit[1];
  else { const cm = /^counter\(\s*[\w-]+\s*(?:,\s*([\w-]+))?\s*\)(?:\s*"(.*)")?$/s.exec(content); if (cm) { let idx = 1; for (let p = el.previousElementSibling; p; p = p.previousElementSibling) if (p.className === el.className && getComputedStyle(p).display !== 'none') idx++; str = (cm[1] === 'upper-roman' ? romanUpper(idx) : String(idx)) + (cm[2] || ''); } }
  if (!str || !str.trim()) return;
  const c = st.ctx, size = num(pcs.fontSize, 14); c.font = fontOf(pcs); c.fillStyle = pcs.color; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  const pl = num(cs.paddingLeft) + num(cs.borderLeftWidth), pt = num(cs.paddingTop) + num(cs.borderTopWidth);
  const fm = firstTextMetrics(el, st); // 隣の文字の、ベースラインに合わせる(目次の番号と見出しが、同じ高さに並ぶ)
  c.fillText(str, r.left + pl, fm ? fm.baseline : r.top + pt + ascentOf(c, size));
}
function paintBorders(c, cs, r, rad) {
  const w = [num(cs.borderTopWidth), num(cs.borderRightWidth), num(cs.borderBottomWidth), num(cs.borderLeftWidth)];
  const sty = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle], col = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor];
  const on = (i) => w[i] > 0 && sty[i] !== 'none' && sty[i] !== 'hidden' && !isClear(col[i]);
  if (!on(0) && !on(1) && !on(2) && !on(3)) return;
  const dash = (i) => (sty[i] === 'dotted' ? [w[i], w[i] * 1.8] : sty[i] === 'dashed' ? [w[i] * 3, w[i] * 2] : []);
  c.save();
  if (w[0] === w[1] && w[1] === w[2] && w[2] === w[3] && col[0] === col[1] && col[1] === col[2] && col[2] === col[3] && sty[0] === sty[1] && sty[1] === sty[2] && sty[2] === sty[3] && on(0)) {
    c.lineWidth = w[0]; c.strokeStyle = col[0]; c.setLineDash(dash(0)); rrPath(c, r.x + w[0] / 2, r.y + w[0] / 2, r.w - w[0], r.h - w[0], rad.map((v) => Math.max(0, v - w[0] / 2))); c.stroke();
  } else {
    const L = [[r.x, r.y + w[0] / 2, r.x + r.w, r.y + w[0] / 2], [r.x + r.w - w[1] / 2, r.y, r.x + r.w - w[1] / 2, r.y + r.h], [r.x, r.y + r.h - w[2] / 2, r.x + r.w, r.y + r.h - w[2] / 2], [r.x + w[3] / 2, r.y, r.x + w[3] / 2, r.y + r.h]];
    for (let i = 0; i < 4; i++) { if (!on(i)) continue; c.lineWidth = w[i]; c.strokeStyle = col[i]; c.setLineDash(dash(i)); c.beginPath(); c.moveTo(L[i][0], L[i][1]); c.lineTo(L[i][2], L[i][3]); c.stroke(); }
  }
  c.restore();
}
/** 入力部品(スライダー・チェック・選択・文字入力)。 */
function paintControl(el, cs, r, st) {
  const c = st.ctx, tag = el.tagName, type = (el.type || '').toLowerCase(), accent = cs.accentColor && cs.accentColor !== 'auto' ? cs.accentColor : '#5b9cf5';
  const pad = [num(cs.paddingLeft) + num(cs.borderLeftWidth), num(cs.paddingTop) + num(cs.borderTopWidth), num(cs.paddingRight) + num(cs.borderRightWidth), num(cs.paddingBottom) + num(cs.borderBottomWidth)];
  const drawVal = (str, color) => { // 入力欄の文字: 欄の縦の真ん中に、文字の高さの中心を合わせる
    if (!str) return; c.save(); c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip(); c.font = fontOf(cs); c.fillStyle = color || cs.color; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    const size = num(cs.fontSize, 14); let asc = size * 0.8, desc = size * 0.2; try { const m = c.measureText('x'); if (m.fontBoundingBoxAscent > 0) { asc = m.fontBoundingBoxAscent; desc = m.fontBoundingBoxDescent; } } catch (e) { /* 近似 */ }
    c.fillText(str, r.x + pad[0], r.y + r.h / 2 + (asc - desc) / 2); c.restore();
  };
  if (tag === 'INPUT' && type === 'range') {
    const min = num(el.min, 0), max = num(el.max, 100), v = num(el.value, min), f = max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0, cy = r.y + r.h / 2, x0 = r.x + 8, x1 = r.x + r.w - 8;
    c.save(); c.lineCap = 'round'; c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,0.28)'; c.beginPath(); c.moveTo(x0, cy); c.lineTo(x1, cy); c.stroke();
    c.strokeStyle = accent; c.beginPath(); c.moveTo(x0, cy); c.lineTo(x0 + (x1 - x0) * f, cy); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(x0 + (x1 - x0) * f, cy, 7, 0, Math.PI * 2); c.fill(); c.restore(); return true;
  }
  if (tag === 'INPUT' && (type === 'checkbox' || type === 'radio')) {
    const sz = Math.min(r.w, r.h, 18), x = r.x + (r.w - sz) / 2, y = r.y + (r.h - sz) / 2; c.save(); c.lineWidth = 1.5;
    if (type === 'radio') { c.beginPath(); c.arc(x + sz / 2, y + sz / 2, sz / 2 - 1, 0, Math.PI * 2); c.strokeStyle = el.checked ? accent : 'rgba(255,255,255,0.7)'; c.stroke(); if (el.checked) { c.fillStyle = accent; c.beginPath(); c.arc(x + sz / 2, y + sz / 2, sz / 4, 0, Math.PI * 2); c.fill(); } }
    else { rrPath(c, x + 0.75, y + 0.75, sz - 1.5, sz - 1.5, [3, 3, 3, 3]); if (el.checked) { c.fillStyle = accent; c.fill(); c.strokeStyle = accent; c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(x + sz * 0.25, y + sz * 0.52); c.lineTo(x + sz * 0.43, y + sz * 0.7); c.lineTo(x + sz * 0.76, y + sz * 0.3); c.stroke(); } else { c.strokeStyle = 'rgba(255,255,255,0.7)'; c.stroke(); } }
    c.restore(); return true;
  }
  if (tag === 'SELECT') { const o = el.options && el.options[el.selectedIndex]; drawVal(o ? o.text : '', cs.color); c.save(); c.fillStyle = cs.color; const ax = r.x + r.w - 12, ay = r.y + r.h / 2; c.beginPath(); c.moveTo(ax - 4, ay - 2); c.lineTo(ax + 4, ay - 2); c.lineTo(ax, ay + 3); c.closePath(); c.fill(); c.restore(); return true; }
  if (tag === 'TEXTAREA' || (tag === 'INPUT' && ['text', 'search', 'email', 'url', 'tel', 'number', 'password', ''].includes(type))) {
    const raw = el.value || ''; const str = type === 'password' ? '•'.repeat(raw.length) : raw; if (str) drawVal(str, cs.color); else if (el.placeholder) drawVal(el.placeholder, 'rgba(120,120,120,0.7)'); return true;
  }
  if (tag === 'INPUT' && type === 'color') { c.save(); rrPath(c, r.x + 3, r.y + 3, r.w - 6, r.h - 6, [3, 3, 3, 3]); c.fillStyle = el.value || '#000'; c.fill(); c.restore(); return true; }
  return false;
}
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'CANVAS', 'VIDEO', 'AUDIO', 'IFRAME', 'OBJECT']);
// v1.141: インライン SVG(インベントリのアイテムのアイコン)。種類ごとに、1度だけ画像にして、使い回す(読み込みが済むまでの、ごく短い間は、描かない)
const svgCache = new Map();
function paintSvg(el, cs, r, st) {
  if (!(r.w > 0 && r.h > 0)) return;
  const key = `${cs.color}|${Math.round(r.w)}x${Math.round(r.h)}|${el.outerHTML}`; let e = svgCache.get(key);
  if (!e) {
    if (svgCache.size > 300) svgCache.clear();
    e = { img: new Image(), ok: false }; svgCache.set(key, e);
    try {
      const cl = el.cloneNode(true); if (cl.getAttribute('viewBox')) { cl.setAttribute('width', String(r.w)); cl.setAttribute('height', String(r.h)); }
      cl.setAttribute('style', `color:${cs.color}`); if (!cl.getAttribute('xmlns')) cl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      e.img.onload = () => { e.ok = true; }; e.img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(cl));
    } catch (x) { /* 画像にできない図は、描かない */ }
  }
  if (e.ok) { try { st.ctx.drawImage(e.img, r.x, r.y, r.w, r.h); } catch (x) { /* 描けない図は、飛ばす */ } }
}
function walk(el, parentAlpha, st) {
  if (st.over || st.count++ >= st.max) { st.over = true; return; } if ((st.count & 15) === 0 && performance.now() > st.deadline) { st.over = true; return; }
  if (!el || el.nodeType !== 1 || SKIP.has(el.tagName)) return;
  if (st.skip && el.matches(st.skip)) return;
  const cs = getComputedStyle(el); if (cs.display === 'none') return;
  const alpha = parentAlpha * (cs.opacity === '' ? 1 : num(cs.opacity, 1)); if (alpha <= 0.004) return;
  if (el.tagName.toLowerCase() === 'svg') { if (cs.visibility !== 'hidden') { const b = el.getBoundingClientRect(); st.ctx.save(); st.ctx.globalAlpha = alpha; paintSvg(el, cs, { x: b.left, y: b.top, w: b.width, h: b.height }, st); st.ctx.restore(); } return; }
  if (el.tagName === 'IMG') { const b = el.getBoundingClientRect(); if (cs.visibility !== 'hidden' && el.complete && el.naturalWidth && b.width > 0) { st.ctx.save(); st.ctx.globalAlpha = alpha; st.ctx.drawImage(el, b.left, b.top, b.width, b.height); st.ctx.restore(); } return; } // v1.168: アイテムの絵
  const c = st.ctx, contents = cs.display === 'contents', rb = contents ? null : el.getBoundingClientRect(), visible = cs.visibility !== 'hidden';
  const hasBox = !!rb && (rb.width > 0 || rb.height > 0), r = hasBox ? { x: rb.left, y: rb.top, w: rb.width, h: rb.height } : null;
  c.save(); c.globalAlpha = alpha; let control = false;
  if (hasBox && visible) {
    const rad = radiiOf(cs, r.w, r.h);
    if (!isClear(cs.backgroundColor)) { rrPath(c, r.x, r.y, r.w, r.h, rad); c.fillStyle = cs.backgroundColor; c.fill(); }
    const bi = cs.backgroundImage; if (bi && bi !== 'none' && bi.includes('linear-gradient')) { const g = gradientOf(c, bi, r); if (g) { rrPath(c, r.x, r.y, r.w, r.h, rad); c.fillStyle = g; c.fill(); } }
    paintBorders(c, cs, r, rad);
    control = paintControl(el, cs, r, st);
    const ox = cs.overflowX, oy = cs.overflowY; if ((ox !== 'visible' && ox !== '') || (oy !== 'visible' && oy !== '')) { const bw = [num(cs.borderTopWidth), num(cs.borderRightWidth), num(cs.borderBottomWidth), num(cs.borderLeftWidth)]; rrPath(c, r.x + bw[3], r.y + bw[0], Math.max(0, r.w - bw[1] - bw[3]), Math.max(0, r.h - bw[0] - bw[2]), rad); c.clip(); } // はみ出しは、切り取る
    if (!control && el.tagName !== 'TEXTAREA') paintPseudoBefore(el, cs, r, st);
  } else if (contents || !hasBox) { /* 箱が無い(display: contents など)。中身だけ、描く */ }
  if (!control && el.tagName !== 'SELECT' && el.tagName !== 'TEXTAREA') {
    for (let n = el.firstChild; n; n = n.nextSibling) { if (n.nodeType === 1) walk(n, alpha, st); else if (n.nodeType === 3 && (hasBox || contents)) paintTextNode(n, cs, st); }
  }
  c.restore();
}
/** 親の、透明度の積(roots の先頭より外側)。 */
function ancestorAlpha(el) { let a = 1; for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).opacity; if (o !== '') a *= num(o, 1); } return a; }

/**
 * roots の要素(と、その中身)を、ctx へ描く。画面の座標(CSSピクセル)を、ctx の座標へ変換する: x → ox + x*s。
 * 戻り値: 描いた要素の数。budgetMs を超えたら、そこで、やめる(ゲームを止めない)。
 */
export function paintDom(ctx, roots, { s = 1, ox = 0, oy = 0, maxNodes = 6000, budgetMs = 30, skip = '' } = {}) {
  const st = { ctx, s, skip, count: 0, max: maxNodes, over: false, range: null, deadline: performance.now() + budgetMs };
  ctx.save();
  try {
    ctx.setTransform(s, 0, 0, s, ox, oy);
    for (const root of roots || []) { if (!root || !root.isConnected) continue; walk(root, ancestorAlpha(root), st); }
  } catch (e) { /* 描けない所は、飛ばす。録画は、続ける */ }
  finally { try { ctx.restore(); } catch (e) { /* 済 */ } }
  return st.over ? -st.count : st.count; // 負: 上限(数・時間)で、途中でやめた
}
