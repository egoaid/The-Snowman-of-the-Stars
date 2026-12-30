import { SHELF_SLOTS } from '../shelf-display.js';
import { ITEM_DEFS } from '../items.js';
// dollhouse-editor.js (v1.127) — ドールハウスの編集画面。部屋(intro-room.js)を、俯瞰で見せ、家具を、ドラッグで動かす。
//   ・判定と操作の中身は dollhouse-edit-core.js(Nodeで試験できる)。ここは、その結果を、3Dの枠(緑=置ける / 赤=置けない)と、パネルで見せるだけ。
//   ・厳格(A): 置けない場所には、置けない。赤く表示され、手を離すと、元の場所へ戻る。
//   ・編集中は、部屋の行動を止める(room.setEditMode)。確定した配置は、onChange(state) で、保存する。完了すると onExit(state)。
//   ・雪だるまを、上から、つまんで動かせる(v1.127.3)。つまんでいる間は、手足をバタバタ。離すと、そこから自由行動を続ける。編集を閉じると、雪だるまは、必ず、パソコンの前(「空白の次元」: 編集中の出来事は、ワイプには映らない)。
import * as THREE from 'three';
import { createEditSession, placeSoundOf, rayToPlane } from '../dollhouse-edit-core.js';
import { rotSteps } from '../room-rotation.js';
import { layoutFromState } from '../room-state.js';
import { RULE_TEXT, wallItemRect } from '../room-rules.js';
import { FURNITURE_BY_ID, ROOM, FLOOR_PRESETS, WALL_PRESETS } from '../room-layout.js';
import { furnitureName, dhText, RULE_TEXT_EN } from '../room-names.js';
import { FEATURES } from '../feature-flags.js'; // v1.147: 窓の外の景色の選択欄(ヨーロッパの街がオフなら、選ぶ物が無いので、欄ごと出さない)

const GREEN = 0x66ff9a, RED = 0xff5a72, CYAN = 0x6fe3ff;
const WALL_AT = { N: ['z', ROOM.z0 + 0.03], S: ['z', ROOM.z1 - 0.03], W: ['x', ROOM.x0 + 0.03], E: ['x', ROOM.x1 - 0.03] };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const STYLE = `
.dh-root{position:absolute;inset:0;pointer-events:none;font:13px/1.4 system-ui,"Hiragino Sans","Noto Sans JP",sans-serif;color:#f4f1ff;z-index:5}
.dh-root *{box-sizing:border-box}
.dh-panel{background:rgba(18,16,30,.8);border:1px solid rgba(255,255,255,.18);border-radius:10px;pointer-events:auto}
.dh-top{position:absolute;top:8px;left:50%;transform:translateX(-50%);max-width:94%;padding:6px 12px;text-align:center}
.dh-title{font-weight:700}.dh-hint{font-size:11px;opacity:.8}.dh-status{font-size:12px;margin-top:2px;min-height:1.4em}.dh-status.bad{color:#ffb3c0}.dh-status.good{color:#a8ffcb}
.dh-side{position:absolute;top:84px;left:8px;bottom:70px;width:200px;padding:8px;overflow:auto}
.dh-h{font-size:12px;font-weight:700;margin:2px 0 6px;opacity:.9}
.dh-list{display:flex;flex-direction:column;gap:4px}
.dh-btn{font:inherit;color:inherit;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.28);border-radius:8px;padding:6px 10px;cursor:pointer;touch-action:manipulation}
.dh-btn:hover{background:rgba(255,255,255,.22)}.dh-btn[disabled]{opacity:.38;cursor:default}
.dh-btn.primary{background:#5b7cff;border-color:#a9baff;font-weight:700}
.dh-item{text-align:left;font-size:12px;padding:5px 8px}
.dh-presets{display:flex;gap:4px;flex-wrap:wrap;margin-top:6px}.dh-presets .dh-btn{font-size:11px;padding:4px 7px}
.dh-empty{font-size:12px;opacity:.7}
.dh-sws{display:flex;flex-wrap:wrap;gap:5px;margin:2px 0 8px}.dh-sw{width:24px;height:24px;border-radius:50%;border:2px solid rgba(255,255,255,.35);padding:0;cursor:pointer;touch-action:manipulation}.dh-sw:hover{border-color:#fff}.dh-sw.on{border-color:#fff;box-shadow:0 0 0 2px #5b7cff}.dh-sub{font-size:11px;opacity:.8;margin:4px 0 2px}
.dh-bar{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:96%;padding:8px}
.dh-toast{position:absolute;left:50%;bottom:78px;transform:translateX(-50%);max-width:92%;background:rgba(18,16,30,.92);border:1px solid rgba(255,255,255,.2);padding:6px 12px;border-radius:8px;opacity:0;transition:opacity .25s;pointer-events:none;text-align:center}
.dh-toast.show{opacity:1}.dh-toast.bad{border-color:#ff6b81;color:#ffd0d8}
@media (max-width:640px){.dh-side{width:136px;top:96px}.dh-hint{display:none}}
#introRoom.is-editing .intro-skip,#introRoom.is-editing .intro-guide,#introRoom.is-editing .intro-hint{display:none!important}
`;

/**
 * opts = { room(createIntroRoom の戻り値), host(パネルを入れる枠), getState(), onChange(state), onExit(state), getLang() }
 * 戻り値: { open(), finish(), dispose(), keyEvent(e, down) → 処理したか, session }
 */
export function createDollhouseEditor(opts) {
  const { room, host } = opts, cv = room.canvas;
  const lang = () => (opts.getLang ? opts.getLang() : 'ja');
  const T = (k, p) => dhText(lang(), k, p), NAME = (id) => furnitureName(id, lang());
  const ruleText = (p) => ((lang() === 'en' ? RULE_TEXT_EN[p.code] : RULE_TEXT[p.code]) || p.code) + (p.other && FURNITURE_BY_ID[p.other] ? ` (${NAME(p.other)})` : '');
  const reasons = (ps) => { const u = [...new Set((ps || []).map(ruleText))]; return u.slice(0, 2).join(' / '); };
  const session = createEditSession(opts.getState());
  const orbit = { az: 0, el: 1.0, R: 13, target: [0.15, 0.5, 2.35] };
  let opened = false, disposed = false, mode = null, lastX = 0, lastY = 0, hoverAt = 0, dragMoveAt = 0, toastTimer = 0;
  const pts = new Map(); let pinch = null, snowPlaneY = 0, snowOff = { x: 0, z: 0 };

  // ---------------------------------------------------------------- パネル
  if (!document.getElementById('dhStyle')) { const st = document.createElement('style'); st.id = 'dhStyle'; st.textContent = STYLE; document.head.appendChild(st); }
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (text, tip, fn, cls = '') => { const b = el('button', `dh-btn ${cls}`.trim(), text); b.type = 'button'; if (tip) b.title = tip; b.addEventListener('click', (e) => { e.stopPropagation(); try { fn(); } catch (err) { console.warn('[dollhouse]', err); } }); return b; };
  const root = el('div', 'dh-root');
  const top = el('div', 'dh-panel dh-top'), titleEl = el('div', 'dh-title'), hintEl = el('div', 'dh-hint'), statusEl = el('div', 'dh-status'); top.append(titleEl, hintEl, statusEl);
  const side = el('div', 'dh-panel dh-side'), sideH = el('div', 'dh-h'), list = el('div', 'dh-list'), presetH = el('div', 'dh-h'), presets = el('div', 'dh-presets'); presetH.style.marginTop = '10px'; side.append(sideH, list, presetH, presets);
  const bar = el('div', 'dh-panel dh-bar'), toast = el('div', 'dh-toast');
  const bRotL = btn('', '', () => doRotate(-1)), bRotR = btn('', '', () => doRotate(1)), bStep = btn('', '', () => cycleStep()), bRemove = btn('', '', () => doRemove()), bUndo = btn('', '', () => doUndo());
  const bTop = btn('', '', () => setView(1.47)), bObl = btn('', '', () => setView(0.9)), bIn = btn('', '', () => zoom(0.85)), bOut = btn('', '', () => zoom(1.18)), bDone = btn('', '', () => finish(), 'primary');
  bar.append(bRotL, bRotR, bStep, bRemove, bUndo, bTop, bObl, bIn, bOut, bDone);
  const presetBtns = [['all', 'presetAll'], ['starter', 'presetStarter'], ['min', 'presetMin']].map(([name, key]) => { const b = btn('', '', () => doPreset(name)); b.dataset.key = key; presets.appendChild(b); return b; });
  // v1.135: 床の色・壁紙の色(選ぶと、すぐ、部屋に映る。元に戻せる)
  const decorH = el('div', 'dh-h'), floorSub = el('div', 'dh-sub'), floorSws = el('div', 'dh-sws'), wallSub = el('div', 'dh-sub'), wallSws = el('div', 'dh-sws'); decorH.style.marginTop = '10px'; side.append(decorH, floorSub, floorSws, wallSub, wallSws);
  const viewSub = el('div', 'dh-sub'), viewRow = el('div', 'dh-presets'); side.append(viewSub, viewRow);
  if (!FEATURES.windowViewEurope) { viewSub.style.display = 'none'; viewRow.style.display = 'none'; }
  const viewBtns = ['A', 'B'].map((v) => { const b = btn('', '', () => doView(v)); b.dataset.view = v; viewRow.appendChild(b); return b; });
  const swatches = [];
  for (const [kind, presets_, row] of [['floor', FLOOR_PRESETS, floorSws], ['wall', WALL_PRESETS, wallSws]]) for (const pr of presets_) {
    const b = el('button', 'dh-sw'); b.type = 'button'; b.style.background = `#${pr.color.toString(16).padStart(6, '0')}`; b.dataset.kind = kind; b.dataset.id = pr.id;
    b.addEventListener('click', (e) => { e.stopPropagation(); try { doDecor(kind, pr); } catch (err) { console.warn('[dollhouse] decor', err); } }); row.appendChild(b); swatches.push([b, kind, pr]);
  }
  // v1.187: 本棚の上のかざり
  const shelfBox = el('div');
  if (opts.shelf) side.prepend(shelfBox);
  function refreshShelf() {
    if (!opts.shelf) return;
    const en = opts.getLang && opts.getLang() === 'en', owned = opts.shelf.owned(), now = opts.shelf.visible();
    shelfBox.textContent = ''; shelfBox.appendChild(el('h3', '', en ? 'On the bookshelves' : '本棚のかざり'));
    if (!owned.length) { shelfBox.appendChild(el('div', 'dh-empty', en ? 'No builds yet (make one at a workbench).' : '建築がありません(作業台で作れます)。')); return; }
    const title = en ? { L: 'Low shelf (by the radio)', R: 'Tall shelf', F1: 'Door side, left', F2: 'Door side, right' } : { L: '低い本棚(ラジオの横)', R: '背の高い本棚', F1: 'ドアの左の本棚', F2: 'ドアの右の本棚' };
    const there = SHELF_SLOTS.filter(([slot]) => room.hasShelf(slot.split(':')[0]));
    if (!there.length) shelfBox.appendChild(el('div', 'dh-empty', en ? 'Place a bookshelf in the room first.' : '先に、本棚を部屋に置いてください。'));
    there.forEach(([slot]) => {
      const label = el('label', '', `${title[slot.split(':')[0]]} ${Number(slot.split(':')[1]) + 1} `), sel = el('select');
      sel.dataset.slot = slot;
      sel.appendChild(new Option(en ? 'None' : 'なし', ''));
      owned.forEach((o, n) => sel.appendChild(new Option(`${n + 1}. ${ITEM_DEFS[o.id].name} ×${o.count}`, o.id)));
      sel.value = now[slot] || '';
      sel.addEventListener('change', () => { opts.shelf.set(slot, sel.value); refreshShelf(); });
      label.style.display = 'block'; label.appendChild(sel); shelfBox.appendChild(label);
    });
  }
  root.append(top, side, bar, toast);

  function texts() {
    titleEl.textContent = T('title'); hintEl.textContent = T('hint'); sideH.textContent = T('stored'); presetH.textContent = T('presets');
    bStep.title = T('stepTip'); bRotL.textContent = T('rotL'); bRotR.textContent = T('rotR'); bRotL.title = bRotR.title = T('rotTip'); bRemove.textContent = T('remove'); bRemove.title = T('removeTip'); bUndo.textContent = T('undo'); bUndo.title = T('undoTip');
    bTop.textContent = T('viewTop'); bObl.textContent = T('viewObl'); bIn.textContent = T('zoomIn'); bOut.textContent = T('zoomOut'); bDone.textContent = T('done'); bDone.title = T('doneTip');
    for (const b of presetBtns) b.textContent = T(b.dataset.key);
    viewSub.textContent = T('windowView'); for (const b of viewBtns) b.textContent = T(b.dataset.view === 'B' ? 'viewB' : 'viewA');
    decorH.textContent = T('decorH'); floorSub.textContent = T('floorColor'); wallSub.textContent = T('wallColor'); hintEl.title = T('hint2');
    for (const [b, , pr] of swatches) b.title = lang() === 'en' ? pr.name[1] : pr.name[0];
  }
  function refreshDecor() { const st = session.state, d = st.decor || {}; for (const b of viewBtns) { b.classList.toggle('primary', st.windowView === b.dataset.view); b.disabled = b.dataset.view === 'B' && !st.owned.includes('viewB'); } for (const [b, kind, pr] of swatches) b.classList.toggle('on', d[kind] === pr.id); }
  function refreshList() {
    setTimeout(refreshShelf, 0); // 本棚を置く・しまうと、飾り場所も変わる
    list.textContent = ''; const ids = session.stored();
    if (!ids.length) { list.appendChild(el('div', 'dh-empty', T('storedEmpty'))); return; }
    for (const id of ids) { const b = btn(NAME(id), T('addTip'), () => doAdd(id), 'dh-item'); list.appendChild(b); }
  }
  const stepMap = new Map(); // 家具ごとの、回転の刻み(度)。選べる刻みが2つ以上の家具だけ
  const curStep = (id) => { const s = rotSteps(id), v = stepMap.get(id); return s.includes(v) ? v : s[s.length - 1]; };
  function cycleStep() { const id = session.selected; if (!id) return say(T('needSel'), true); const s = rotSteps(id); if (s.length < 2) return; stepMap.set(id, s[(s.indexOf(curStep(id)) + 1) % s.length]); refreshButtons(); }
  function refreshButtons() {
    const sel = session.selected, can = !!sel && !session.dragging; const f = sel && FURNITURE_BY_ID[sel];
    bStep.style.display = can && f && f.mount !== 'wall' && rotSteps(sel).length > 1 ? '' : 'none'; if (sel) bStep.textContent = T('stepBtn', { d: curStep(sel) });
    bRotL.disabled = bRotR.disabled = !can || !f || f.mount === 'wall'; bRemove.disabled = !can; bUndo.disabled = !session.canUndo();
  }
  function status(text, cls = '') { statusEl.textContent = text || ''; statusEl.className = `dh-status ${cls}`.trim(); }
  function say(text, bad = false) { toast.textContent = text; toast.className = `dh-toast show${bad ? ' bad' : ''}`; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.className = 'dh-toast'; }, 2600); }
  const selStatus = () => { const s = session.selected; status(s ? T('sel', { n: NAME(s) }) : ''); };

  // ---------------------------------------------------------------- 枠(置ける=緑 / 置けない=赤 / 選択=水色)
  const outGeo = new THREE.BufferGeometry(); outGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  const outMat = new THREE.LineBasicMaterial({ color: CYAN, depthTest: false, transparent: true });
  const outline = new THREE.LineLoop(outGeo, outMat); outline.renderOrder = 999; outline.frustumCulled = false; outline.visible = false;
  function setOutline(id, state, color) {
    try {
      const f = FURNITURE_BY_ID[id], p = state.placed[id]; if (!f || !p) { outline.visible = false; return; }
      const a = outGeo.attributes.position.array; let c;
      if (f.mount === 'wall') {
        const r = wallItemRect(f, p), [axis, at] = WALL_AT[r.wall];
        c = axis === 'z' ? [[r.u0, r.y0, at], [r.u1, r.y0, at], [r.u1, r.y1, at], [r.u0, r.y1, at]] : [[at, r.y0, r.u0], [at, r.y0, r.u1], [at, r.y1, r.u1], [at, r.y1, r.u0]];
      } else {
        const fp = layoutFromState(state).footprints.find((q) => q.id === id); if (!fp) { outline.visible = false; return; }
        const ax = Math.cos(fp.ry), az = -Math.sin(fp.ry), bx = Math.sin(fp.ry), bz = Math.cos(fp.ry);
        c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => [fp.cx + ax * sx * fp.hw + bx * sz * fp.hd, 0.05, fp.cz + az * sx * fp.hw + bz * sz * fp.hd]);
      }
      for (let i = 0; i < 4; i++) { a[i * 3] = c[i][0]; a[i * 3 + 1] = c[i][1]; a[i * 3 + 2] = c[i][2]; }
      outGeo.attributes.position.needsUpdate = true; outMat.color.setHex(color); outline.visible = true;
    } catch (e) { outline.visible = false; }
  }
  const refreshOutline = () => { const s = session.selected; if (s) setOutline(s, session.state, CYAN); else outline.visible = false; };
  const preview = (state) => { try { room.previewLayout(layoutFromState(state)); } catch (e) { console.warn('[dollhouse] 見た目の更新に失敗', e); } };

  // ---------------------------------------------------------------- カメラ
  function applyCam() { const ce = Math.cos(orbit.el), t = orbit.target; room.setEditCamera([t[0] + orbit.R * Math.sin(orbit.az) * ce, t[1] + orbit.R * Math.sin(orbit.el), t[2] + orbit.R * Math.cos(orbit.az) * ce], t, 46); }
  function setView(el_) { orbit.el = el_; applyCam(); }
  function zoom(k) { orbit.R = clamp(orbit.R * k, 5, 24); applyCam(); }

  // ---------------------------------------------------------------- 操作
  function placeSound(id) { try { if (room.placeSound && id) { const s = placeSoundOf(layoutFromState(session.state), id); room.placeSound(s.kind, s.weight); } } catch (e) { /* 音の失敗は、編集に、影響させない */ } }
  const commitRoom = (state) => { try { if (room.commitLayout) room.commitLayout(layoutFromState(state)); else room.previewLayout(layoutFromState(state)); } catch (e) { console.warn('[dollhouse] 配置の反映に失敗', e); } };
  function afterChange(msg, bad = false) { commitRoom(session.state); refreshDecor(); refreshList(); refreshOutline(); refreshButtons(); selStatus(); try { if (opts.onChange) opts.onChange(session.state); } catch (e) { console.warn('[dollhouse] 保存に失敗', e); } if (msg) say(msg, bad); }
  function doRotate(dir) {
    const id = session.selected; if (!id) return say(T('needSel'), true);
    const r = session.rotate(id, dir, curStep(id));
    if (r.ok) { afterChange(T('rotated', { n: NAME(id) })); placeSound(id); } else say(r.reason === 'noWallRot' ? T('noWallRot') : T('cantRotate', { n: NAME(id), r: reasons(r.problems) }), true);
  }
  function doRemove() {
    const id = session.selected; if (!id) return say(T('needSel'), true);
    const r = session.remove(id); if (r.ok) afterChange(T('removed', { n: NAME(id) })); else say(T('cantRemove', { n: NAME(id) }), true);
  }
  function doAdd(id) { const r = session.add(id); if (r.ok) { afterChange(T('added', { n: NAME(id) })); placeSound(id); } else say(T('full', { n: NAME(id) }), true); }
  function doView(v) { const r = session.setWindowView(v); if (r.ok) afterChange(T('viewSet', { n: T(v === 'B' ? 'viewB' : 'viewA') })); }
  function doDecor(kind, pr) { const r = session.setDecor(kind, pr.id); if (r.ok) afterChange(T('decorSet', { k: T(kind === 'floor' ? 'floorColor' : 'wallColor'), n: lang() === 'en' ? pr.name[1] : pr.name[0] })); }
  function doUndo() { if (session.undo()) afterChange(T('undone')); else say(T('nothingUndo'), true); }
  function doPreset(name) { if (session.applyPreset(name)) afterChange(T('applied')); }

  function startOrbit(e) { mode = 'orbit'; lastX = e.clientX; lastY = e.clientY; }
  function onDown(e) {
    try {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* 取れなくても、動く */ }
      e.preventDefault();
      if (pts.size === 2) { if (mode === 'drag') { session.cancelDrag(); room.setEditBusy && room.setEditBusy(false); preview(session.state); refreshOutline(); } if (mode === 'snow') { room.releaseSnowman(); status(''); } const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, R: orbit.R }; mode = 'pinch'; return; }
      if (pts.size > 2) return;
      if (e.button === 1 || e.button === 2) return startOrbit(e);
      const ray = room.rayFromClient(e.clientX, e.clientY); if (!ray) return startOrbit(e);
      const hit = session.hitTest(ray), sh = room.snowmanHit ? room.snowmanHit(ray) : null;
      if (sh && (!hit || sh.t <= hit.t + 0.2) && room.grabSnowman()) { // 雪だるまを、つまむ(家具より、手前〜少し奥でも、雪だるまを優先)
        const g = rayToPlane(ray, sh.point[1]); snowPlaneY = sh.point[1]; snowOff = g ? { x: sh.pos.x - g.x, z: sh.pos.z - g.z } : { x: 0, z: 0 }; session.select(null); refreshOutline(); refreshButtons(); status(T('snowHeld'), ''); mode = 'snow'; cv.style.cursor = 'grabbing'; return;
      }
      if (!hit) { session.select(null); refreshOutline(); refreshButtons(); selStatus(); return startOrbit(e); }
      session.select(hit.id); refreshOutline(); refreshButtons(); selStatus();
      if (!hit.movable) { say(T('fixed', { n: NAME(hit.id) }), true); return startOrbit(e); }
      if (session.beginDrag(hit, ray)) { mode = 'drag'; room.setEditBusy && room.setEditBusy(true); cv.style.cursor = 'grabbing'; } else startOrbit(e);
    } catch (err) { console.warn('[dollhouse] down', err); mode = null; }
  }
  function onMove(e) {
    try {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (mode === 'pinch' && pts.size >= 2 && pinch) { const [a, b] = [...pts.values()]; orbit.R = clamp(pinch.R * (pinch.d / (Math.hypot(a.x - b.x, a.y - b.y) || 1)), 5, 24); applyCam(); return; }
      if (mode === 'orbit') { const dx = e.clientX - lastX, dy = e.clientY - lastY; lastX = e.clientX; lastY = e.clientY; orbit.az -= dx * 0.006; orbit.el = clamp(orbit.el + dy * 0.005, 0.45, 1.5); applyCam(); return; }
      if (mode === 'snow') { const ray = room.rayFromClient(e.clientX, e.clientY), g = ray && rayToPlane(ray, snowPlaneY); if (g) room.moveGrabbed(g.x + snowOff.x, g.z + snowOff.z); return; }
      if (mode === 'drag') {
        const now = performance.now(); if (now - dragMoveAt < 30) return; dragMoveAt = now;
        const ray = room.rayFromClient(e.clientX, e.clientY); if (!ray) return; const r = session.dragTo(ray); if (!r) return;
        preview(r.state); setOutline(r.id, r.state, r.ok ? GREEN : RED); status(r.ok ? T('ok') : T('drag', { n: NAME(r.id), r: reasons(r.problems) }), r.ok ? 'good' : 'bad'); return;
      }
      const now = performance.now(); if (now - hoverAt < 80 || e.buttons) return; hoverAt = now; // ふだんは、家具の上で、手のカーソル
      const ray = room.rayFromClient(e.clientX, e.clientY), hit = ray && session.hitTest(ray), sh = ray && room.snowmanHit ? room.snowmanHit(ray) : null; cv.style.cursor = sh && (!hit || sh.t <= hit.t + 0.2) ? 'grab' : hit ? (hit.movable ? 'grab' : 'not-allowed') : 'default';
    } catch (err) { console.warn('[dollhouse] move', err); }
  }
  function onUp(e) {
    try {
      pts.delete(e.pointerId); try { cv.releasePointerCapture(e.pointerId); } catch (x) { /* 済 */ }
      if (mode === 'pinch') { if (pts.size < 2) { mode = null; pinch = null; } return; }
      if (mode === 'snow') { room.releaseSnowman(); mode = null; cv.style.cursor = 'grab'; status(''); return; }
      if (mode === 'drag') {
        const id = session.selected, r = session.endDrag(); mode = null; room.setEditBusy && room.setEditBusy(false); cv.style.cursor = 'grab';
        if (r.committed) { afterChange(T('moved', { n: NAME(r.id || id) })); placeSound(r.id || id); }
        else { preview(session.state); refreshOutline(); refreshButtons(); selStatus(); if (!r.ok) say(T('putBack', { r: reasons(r.problems) }), true); }
        return;
      }
      mode = null;
    } catch (err) { console.warn('[dollhouse] up', err); mode = null; }
  }
  const onWheel = (e) => { e.preventDefault(); if (mode === 'snow') room.liftGrabbed(-e.deltaY * 0.0009); else zoom(e.deltaY > 0 ? 1.1 : 0.9); }; // つまんでいる間のホイールは、上げ下げ(ビヨンビヨン)
  const noMenu = (e) => e.preventDefault();

  /** キー(intro-layer が、渡す)。処理したら true。 */
  function keyEvent(e, down) {
    if (!down || !opened) return false; const k = (e.key || '').toLowerCase();
    if (k === 'r') { doRotate(e.shiftKey ? -1 : 1); return true; }
    if (k === 'delete' || k === 'backspace') { doRemove(); return true; }
    if ((e.ctrlKey || e.metaKey) && k === 'z') { doUndo(); return true; }
    if (k === 'escape') { finish(); return true; }
    if (k === 'arrowleft') { orbit.az += 0.12; applyCam(); return true; } if (k === 'arrowright') { orbit.az -= 0.12; applyCam(); return true; }
    if (k === 'arrowup') { orbit.el = clamp(orbit.el + 0.08, 0.45, 1.5); applyCam(); return true; } if (k === 'arrowdown') { orbit.el = clamp(orbit.el - 0.08, 0.45, 1.5); applyCam(); return true; }
    return false;
  }

  function open() {
    if (opened || disposed) return; opened = true;
    room.setEditMode(true); room.scene.add(outline); host.classList.add('is-editing'); host.appendChild(root); texts(); refreshList(); refreshDecor(); refreshButtons(); refreshShelf(); status('');
    preview(session.state); applyCam(); cv.style.cursor = 'default';
    cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove); cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('wheel', onWheel, { passive: false }); cv.addEventListener('contextmenu', noMenu);
  }
  function dispose(keepEditMode = false) { // keepEditMode: 編集画面の見た目(俯瞰)のまま、部屋を残す(ワイプへ戻る時、部屋の全画面が一瞬映らないよう、消えきるまで、元へ戻さない)
    if (disposed) return; disposed = true;
    cv.removeEventListener('pointerdown', onDown); cv.removeEventListener('pointermove', onMove); cv.removeEventListener('pointerup', onUp); cv.removeEventListener('pointercancel', onUp);
    cv.removeEventListener('wheel', onWheel); cv.removeEventListener('contextmenu', noMenu);
    try { room.scene.remove(outline); outGeo.dispose(); outMat.dispose(); } catch (e) { /* 済 */ }
    root.remove(); host.classList.remove('is-editing'); clearTimeout(toastTimer);
    if (!keepEditMode) { try { room.setEditMode(false); } catch (e) { /* 済 */ } }
  }
  function finish() { if (disposed) return; session.cancelDrag(); if (room.setEditBusy) room.setEditBusy(false); const st = session.state; dispose(!!(opts.keepEditMode && opts.keepEditMode())); try { if (opts.onExit) opts.onExit(st); } catch (e) { console.warn('[dollhouse] 終了処理に失敗', e); } }

  return { open, finish, dispose, keyEvent, session, root }; // root: 録画が、パネルを、文字として描き写すために、渡す(v1.140)
}
