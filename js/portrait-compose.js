// portrait-compose.js (v1.167) — 縦動画に、画面のHTML(ホットバー・持ち物・設定・編集画面・表紙のボタン)を、縦向きに置き直す。
/** 要素の種類と画面上の大きさから、出力(W×H)の置き場所 {s, ox, oy, box} を決める。 */
export function placeRect(kind, r, W, H) {
  let s, x, y;
  if (kind === 'hotbar') { s = (W * 0.8) / r.width; x = (W - r.width * s) / 2; y = H * 0.93 - r.height * s; }            // 小さめにして、下部
  else if (kind === 'bar') { s = Math.min((W * 0.94) / r.width, (H * 0.14) / r.height); x = (W - r.width * s) / 2; y = H * 0.95 - r.height * s; }
  else if (kind === 'list') { s = Math.min((W * 0.9) / r.width, (H * 0.34) / r.height); x = (W - r.width * s) / 2; y = H * 0.8 - r.height * s; }
  else if (kind === 'top') { s = Math.min((W * 0.9) / r.width, (H * 0.08) / r.height); x = (W - r.width * s) / 2; y = H * 0.04; }
  else { s = Math.min((W * 0.96) / r.width, (H * 0.82) / r.height); x = (W - r.width * s) / 2; y = (H - r.height * s) * 0.45; } // 持ち物・設定のページ
  return { s, ox: x - r.left * s, oy: y - r.top * s, box: { x, y, w: r.width * s, h: r.height * s } };
}
/** v1.169: 絵本が開いている時、左右のページが横幅に収まる変換 {s, ox, oy}。本が無ければ null。 */
export function bookView(roots, W, H) {
  const title = (roots || []).find((e) => e && e.id === 'titleScreen');
  if (!title || title.classList.contains('no-book')) return null;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const root of roots) {
    if (!root || !root.querySelectorAll) continue;
    for (const el of root.querySelectorAll('.book-left, .book-right, .set-tabs, .set-body, .set-x')) {
      const k = el.getBoundingClientRect(); if (!(k.width > 2 && k.height > 2)) continue;
      l = Math.min(l, k.left); t = Math.min(t, k.top); r = Math.max(r, k.right); b = Math.max(b, k.bottom);
    }
  }
  if (!(r > l)) return null;
  const s = Math.min((W * 0.86) / (r - l), (H * 0.8) / (b - t)); // 左右の余白は、表紙の縁
  const open = document.body.classList.contains('book-open'); /* v1.171: 開閉の印は、body に付く */ // v1.170: 閉じた表紙は、画面の中央を基準にする(見えないページの位置を使わない)
  const cx = open ? (l + r) / 2 : window.innerWidth / 2, cy = open ? (t + b) / 2 : window.innerHeight / 2;
  return { s, skip: '.lang-switch-title', shift: open ? 0 : W * 0.042, ox: W / 2 - cx * s, oy: H / 2 - cy * s };
}
const visible = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && el.getClientRects().length ? r : null; };
/** 画面に出ている要素 roots を、縦向きの置き場所へ。settings=false の時は、設定画面を入れない。 */
export function portraitItems(roots, { W, H, settings = true }) {
  const items = [], add = (el, kind, paper) => { const r = visible(el); if (r) items.push({ el, paper: !!paper, ...placeRect(kind, r, W, H) }); };
  for (const el of roots || []) {
    if (!el) continue;
    if (el.id === 'settingsPanel') { if (settings) add(el.querySelector('.set-body') || el, 'page', true); }         // 操作している側のページを、大きく
    else if (el.id === 'hotbarBar') add(el, 'hotbar');
    else if (el.id === 'titleScreen') { const page = el.querySelector('.book-right'); if (page && visible(page) && !el.classList.contains('settings-open')) { add(page, 'page', true); continue; } /* v1.168: 本のページ(目次)を、丸ごと */ const bs = [...el.querySelectorAll('button')].filter((b) => visible(b) && !b.closest('#settingsPanel')); bs.slice(0, 5).forEach((b, i) => { const r = b.getBoundingClientRect(), s = Math.min((W * 0.7) / r.width, (H * 0.055) / r.height), x = (W - r.width * s) / 2, y = H * 0.72 + i * H * 0.065; items.push({ el: b, paper: false, s, ox: x - r.left * s, oy: y - r.top * s, box: { x, y, w: r.width * s, h: r.height * s } }); }); }
    else if (el.querySelector && el.querySelector('.dh-side, .dh-bar')) { add(el.querySelector('.dh-top'), 'top'); add(el.querySelector('.dh-bar'), 'bar'); }
    else if (!/^intro-(guide|hint|skip)$/.test(el.className.split(' ')[0])) add(el, 'page'); // v1.168: 部屋の案内・名称は、入れない
  }
  return items;
}
