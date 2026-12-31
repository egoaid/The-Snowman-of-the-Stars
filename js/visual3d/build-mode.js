// v1.188: 建築台と、空間に浮かべて組み立てる建築モード。材料は「完成」するまで減らない。
import * as THREE from 'three';
import { partMesh, glassMaterial } from './part-mesh.js';
import { saltbox, bridge, BASE, archBetween, materialsOf } from '../builds.js';
import { N, MAX_PARTS, PARTS, overlaps, snapPlace, encodeBuild, getBuildName, setBuildName, decodeBuild, buildSvg } from '../builds.js';
const S = 0.0575; // 目の1つ(m)
const sound = (name) => { const u = window.SoundEngine && window.SoundEngine.UiSounds; if (u && u.play) u.play(name); }; // v1.189
const toon = (c, o = {}) => new THREE.MeshToonMaterial({ color: c, emissive: c, emissiveIntensity: 0.42, ...o }); // v1.190: 暗くならないように

// v1.189: 長方形の木工作業台(万力・ノコギリ・金づち・ノミ・カンナ)。工具は、浮かぶ建築の邪魔にならない低い位置
export function createBuildTableMesh() {
  const g = new THREE.Group();
  const wood = toon(0xb98550), dark = toon(0x6e4522), iron = toon(0x6b7483), steel = toon(0xc7d0da), red = toon(0x9c4a32);
  const box = (w, h, d, mat, x, y, z, rz = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.z = rz; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  box(1.5, 0.11, 0.84, wood, 0, 0.66, 0); // 天板
  for (const x of [-0.64, 0.64]) for (const z of [-0.32, 0.32]) box(0.12, 0.9, 0.12, dark, x, 0.16, z); // 脚
  box(1.3, 0.06, 0.66, dark, 0, 0.12, 0); // 下の棚
  box(1.5, 0.3, 0.05, dark, 0, 0.86, -0.42); // 奥の工具掛け
  // 万力(右端)
  box(0.06, 0.16, 0.3, iron, 0.78, 0.66, 0.16); box(0.06, 0.16, 0.3, iron, 0.88, 0.66, 0.16); box(0.24, 0.03, 0.03, steel, 0.93, 0.64, 0.16); box(0.02, 0.02, 0.18, steel, 1.05, 0.64, 0.16);
  // ノコギリ(左の側面に掛ける)
  box(0.02, 0.16, 0.46, steel, -0.77, 0.46, -0.04); box(0.04, 0.18, 0.14, red, -0.77, 0.47, 0.25);
  // 金づち・ノミ(工具掛け)
  box(0.04, 0.22, 0.03, wood, -0.42, 0.84, -0.38); box(0.16, 0.06, 0.05, iron, -0.42, 0.96, -0.38);
  for (const x of [-0.12, 0.02, 0.16]) { box(0.035, 0.11, 0.035, red, x, 0.93, -0.38); box(0.022, 0.13, 0.015, steel, x, 0.81, -0.38); }
  // カンナ(天板の上)
  box(0.3, 0.09, 0.12, red, -0.48, 0.76, 0.26); box(0.05, 0.09, 0.08, steel, -0.46, 0.83, 0.26, -0.5);
  return g;
}

export function createBuildMode({ scene, camera, canvas }) {
  let s = null;
  function open(at, api, onClose) {
    if (s) return false;
    const ja = document.documentElement.lang === 'ja', T = (j, e) => (ja ? j : e);
    const group = new THREE.Group(); group.position.set(at.x, at.y + 1.0, at.z); scene.add(group);
    const cubeGeo = new THREE.BoxGeometry(S, S, S);
    const mats = [toon(0xd9a86c), toon(0xc4915a)];
    const partGeo = PARTS.map((d) => new THREE.BoxGeometry(...d.size.map((v) => v * S))), partEdge = partGeo.map((g) => new THREE.EdgesGeometry(g));
    const list = () => cells.map((m) => m.userData.p);
    let type = 0, moveMode = false, cellsSide = 10, archFrom = null, archMode = false;
    const inArea = (p) => { const lo = (N - cellsSide * 4) / 2; return p.x >= lo && p.z >= lo && p.x + PARTS[p.t].size[0] <= N - lo && p.z + PARTS[p.t].size[2] <= N - lo; };
    const glass = glassMaterial(), unseen = new THREE.MeshBasicMaterial({ visible: false }), MAT = { wood_cube: ['立方体', 'cubes'], beam: ['角材', 'beams'], board: ['板', 'boards'], glass: ['ガラス', 'glass'], roof_tile: ['瓦', 'tiles'], star_shard: ['星のかけら', 'star shards'] };
    const icon = (t) => { const d = PARTS[t]; if (!d.shape) return buildSvg([{ x: 0, y: 0, z: 0, t }], '22px'); const p = d.shape === 'base' ? 'M3 14H21V20H3ZM9 14V20M15 14V20' : d.shape === 'door' ? 'M6 22V3H18V22ZM15 13H15.5' : d.shape === 'floor' ? 'M2 16L10 10H22L14 16Z' : d.shape === 'lamp' ? 'M8 7H16V18H8ZM6 5H18' : d.shape === 'stair' ? 'M3 21V16H8V11H13V6H21V21Z' : d.shape === 'slope' || d.shape === 'tile' ? 'M3 21L21 5V21Z' : 'M4 4H20V20H4ZM12 4V20M4 12H20'; return `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${p}" fill="${d.shape === 'base' ? '#8b8f98' : d.shape === 'window' ? '#bfe4ff' : d.shape === 'tile' ? '#a04a35' : d.shape === 'lamp' ? '#ffd98a' : '#d9a86c'}" stroke="#5d3d22" stroke-width="2"/></svg>`; };
    const left = (t) => api.have(PARTS[t].mat);
    const centre = (p) => new THREE.Vector3(...[p.x, p.y, p.z].map((v, k) => (v + PARTS[p.t].size[k] / 2 - (k === 1 ? 0 : N / 2)) * S));
    const edge = new THREE.LineBasicMaterial({ color: 0x5d3d22 });
    const ghost = new THREE.Mesh(cubeGeo, new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.45, depthWrite: false })); ghost.visible = false; group.add(ghost);
    const base = new THREE.Mesh(new THREE.PlaneGeometry(N * S, N * S), new THREE.MeshBasicMaterial({ color: 0x8fb4ff, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }));
    base.rotation.x = -Math.PI / 2; group.add(base);
    const grid = new THREE.GridHelper(N * S, N / 4, 0xcfe0ff, 0xcfe0ff); group.add(grid);
    const cells = [], history = [];
    const ray = new THREE.Raycaster(), pointers = new Map();
    let az = Math.atan2(camera.position.x - at.x, camera.position.z - at.z), el = 0.5, dist = 4.2, drag = null, pinch = 0, done = 0;

    const overlay = document.createElement('div'); overlay.id = 'buildMode';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99000;touch-action:none;font:13px system-ui,sans-serif;color:#f6eed2';
    const bar = document.createElement('div');
    // v1.192: 持ち物と同じ木のデザイン。つまみをドラッグすると、上下左右の端に吸着する
    const WOOD = 'position:absolute;box-sizing:border-box;background:repeating-linear-gradient(90deg,rgba(0,0,0,.08) 0 2px,transparent 2px 46px),linear-gradient(#c98a4e,#9a5f33);border:3px solid #4a2a12;border-radius:12px;box-shadow:0 3px 10px rgba(0,0,0,.5);padding:6px 8px;text-align:center;color:#2b1606;overflow:hidden;display:flex;flex-direction:column;';
    const DOCKS = {
      bottom: 'left:50%;transform:translateX(-50%);bottom:calc(8px + env(safe-area-inset-bottom,0px));width:max-content;max-width:96vw;max-height:45vh',
      top: 'left:50%;transform:translateX(-50%);top:calc(8px + env(safe-area-inset-top,0px));width:max-content;max-width:96vw;max-height:45vh',
      left: 'left:8px;top:50%;transform:translateY(-50%);width:172px;max-height:92vh',
      right: 'right:8px;top:50%;transform:translateY(-50%);width:172px;max-height:92vh',
    };
    const dock = (side) => { bar.style.cssText = WOOD + (DOCKS[side] || DOCKS.bottom); bar.dataset.dock = DOCKS[side] ? side : 'bottom'; };
    const handle = document.createElement('div'); handle.id = 'buildHandle'; handle.textContent = '⠿⠿⠿';
    handle.title = T('ドラッグで移動', 'Drag to move'); handle.style.cssText = 'cursor:grab;touch-action:none;user-select:none;letter-spacing:3px;font-size:15px;padding:0 24px 2px';
    let moving = false;
    handle.addEventListener('pointerdown', (e) => { handle.setPointerCapture(e.pointerId); moving = true; });
    handle.addEventListener('pointermove', (e) => { // 引いている間、画面も一緒に動く
      if (!moving) return;
      Object.assign(bar.style, { right: 'auto', bottom: 'auto', transform: 'none', left: `${Math.max(0, Math.min(innerWidth - bar.offsetWidth, e.clientX - bar.offsetWidth / 2))}px`, top: `${Math.max(0, Math.min(innerHeight - bar.offsetHeight, e.clientY - 14))}px` });
    });
    handle.addEventListener('pointerup', (e) => {
      const d = { left: e.clientX / innerWidth, right: 1 - e.clientX / innerWidth, top: e.clientY / innerHeight, bottom: 1 - e.clientY / innerHeight };
      const side = Object.keys(d).sort((a, b) => d[a] - d[b])[0];
      moving = false; dock(side); sizeThumb(); sound('grab'); try { localStorage.setItem('snowman.buildDock', side); } catch (err) { /* 覚えられなくても動く */ }
    });
    let saved = 'bottom'; try { saved = localStorage.getItem('snowman.buildDock') || saved; } catch (err) { /* 既定の位置 */ }
    dock(saved);
    const info = document.createElement('div'), palette = document.createElement('div'), row = document.createElement('div'), owned = document.createElement('div');
    // v1.193: つまみだけ固定し、中身は全体で1つのスクロール。つまみ(右の棒)は自分で描く(独自カーソルが消えないように)
    const scroller = document.createElement('div'); scroller.style.cssText = 'overflow-y:auto;min-height:0;scrollbar-width:none;touch-action:pan-y;padding-right:10px';
    const nameInput = document.createElement('input'); nameInput.id = 'buildName'; nameInput.maxLength = 24; nameInput.placeholder = T('作品の名前', 'Name your work');
    nameInput.style.cssText = 'width:100%;max-width:220px;box-sizing:border-box;margin-top:4px;padding:6px;border-radius:8px;border:2px solid #7a4a22;background:#f6e7c8;color:#2b1606;user-select:text';
    const thumb = document.createElement('div'); thumb.id = 'buildScroll'; thumb.style.cssText = 'position:absolute;right:2px;width:9px;border-radius:5px;background:#3a2312;touch-action:none';
    const sizeThumb = () => { const h = scroller.clientHeight, all = scroller.scrollHeight; thumb.style.display = all > h + 1 ? 'block' : 'none'; if (all > h) { thumb.style.height = `${Math.max(28, h * h / all)}px`; thumb.style.top = `${scroller.offsetTop + (h - thumb.offsetHeight) * scroller.scrollTop / (all - h)}px`; } };
    scroller.addEventListener('scroll', sizeThumb);
    let grip = null;
    thumb.addEventListener('pointerdown', (e) => { thumb.setPointerCapture(e.pointerId); grip = { y: e.clientY, top: scroller.scrollTop }; });
    thumb.addEventListener('pointermove', (e) => { if (grip) scroller.scrollTop = grip.top + (e.clientY - grip.y) * (scroller.scrollHeight - scroller.clientHeight) / Math.max(1, scroller.clientHeight - thumb.offsetHeight); });
    thumb.addEventListener('pointerup', () => { grip = null; });
    scroller.append(info, palette, nameInput, row, owned); bar.append(handle, scroller, thumb);
    const currentId = () => encodeBuild(list()); overlay.appendChild(bar);
    const btn = (label, on, parent) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'margin:4px 3px 0;padding:7px 12px;border-radius:8px;border:2px solid #7a4a22;background:#3a2312;color:#f6e7c8;box-shadow:inset 0 2px 6px rgba(0,0,0,.45);cursor:pointer'; b.addEventListener('click', on); parent.appendChild(b); return b; };
    let msg = '';
    const say = (text) => { msg = text; refresh(); };
    function refresh() {
      info.textContent = msg || T(`丸太 ${api.count('log')} ・ 部品 ${cells.length} ・ クリックで置く・右クリック(長押し)で外す・ドラッグで回す`, `Logs ${api.count('log')} · Parts ${cells.length} · click: add · right-click / hold: remove · drag: turn`);
      palette.textContent = '';
      const ARROW = ['↑', '←', '↓', '→'];
      btn(T(`広さ ${cellsSide}×${cellsSide}`, `Area ${cellsSide}×${cellsSide}`), () => { cellsSide = cellsSide >= 10 ? 4 : cellsSide + 2; const k = cellsSide * 4 / N; base.scale.set(k, k, 1); grid.scale.set(k, 1, k); sound('grab'); say(''); }, palette);
      const ab = btn(T('🌉 アーチ橋(土台2つを選ぶ)', '🌉 Arch (pick 2 foundations)'), () => { archMode = !archMode; archFrom = null; sound('grab'); say(archMode ? T('1つ目の土台をクリックしてください。', 'Click the first foundation.') : ''); }, palette); if (archMode) ab.style.background = '#d9913f';
      PARTS.forEach((d, t) => {
        if (d.shape === 'arch') return;
        if (d.dir !== undefined && t !== (PARTS[type].shape === d.shape ? type : t - d.dir)) return; // 階段・斜めは、ボタン1つで向きを切り替える
        const b = btn('', () => { type = d.dir !== undefined && t === type ? t - d.dir + ((d.dir + 1) % 4) : t; sound('grab'); say(''); }, palette);
        b.innerHTML = icon(t); b.append(` ${T(d.ja, d.en)}${d.dir !== undefined ? ARROW[d.dir] : ''} ${d.mat === 'none' ? T('(石材1)', '(1 stone)') : left(t)}`); b.style.verticalAlign = 'middle';
        b.setAttribute('aria-pressed', String(t === type)); b.addEventListener('click', () => { archMode = false; }); if (t === type) b.style.background = '#d9913f'; if (left(t) <= 0) b.style.opacity = '0.5';
      });
      btn(T('🌉 アーチ橋を作る(石材2)', '🌉 Build an arch bridge (2 stone)'), () => {
        if (done) return; if (list().length) { api.stow(); clear(); }
        const taken = []; for (const p of bridge()) { if (!api.takeMat(PARTS[p.t].mat)) break; taken.push(p); }
        if (taken.length < bridge().length) { for (const p of taken) api.giveMat(PARTS[p.t].mat); say(T('丸太が足りません。', 'Not enough logs.')); return; }
        for (const p of taken) put(p, false); save(); sound('craft'); nameInput.value = T('橋', 'Bridge'); api.changed(); say(T('橋ができました。', 'Bridge built.'));
      }, palette);
      const need = materialsOf(saltbox()), lack = Object.entries(need).map(([m, n]) => `${T(...MAT[m])} ${n}${T('(持てる', ' (avail ')}${api.have(m)})`).join(' / ');
      const pb = btn(T('🏠 ソルトボックスの家を作る', '🏠 Build a saltbox house'), () => {
        if (done) return; if (list().length) { api.stow(); clear(); }
        const taken = [];
        for (const p of saltbox()) { if (!api.takeMat(PARTS[p.t].mat)) break; taken.push(p); }
        if (taken.length < saltbox().length) { for (const p of taken) api.giveMat(PARTS[p.t].mat); say(T('材料が足りません。丸太と石材を増やしてください。', 'Not enough logs or stone.')); }
        else { for (const p of taken) put(p, false); save(); sound('craft'); nameInput.value = T('ソルトボックスの家', 'Saltbox house'); api.changed(); say(T('できました。部品は自由に直せます。', 'Done. You can edit every part.')); }
      }, palette);
      const note = document.createElement('div'); note.style.fontSize = '11px'; note.textContent = T(`家の材料: ${lack}。丸太1=角材・板16、立方体1。石材1=ガラス4・瓦4`, `House needs: ${lack}. 1 log = 16 beams/boards or 1 cube. 1 stone = 4 glass or tiles`); palette.appendChild(note); void pb;
      owned.textContent = ''; setTimeout(sizeThumb, 0);
      const item = (from, key, id, label) => {
        const line = document.createElement('div'); line.innerHTML = buildSvg(decodeBuild(id), '26px'); line.append(` ${getBuildName(id) || label}`);
        btn(T('改名', 'Rename'), () => { setBuildName(id, nameInput.value); api.changed(); say(''); }, line); owned.appendChild(line);
        btn(T('編集', 'Edit'), () => { if (api.edit(from, key)) { nameInput.value = getBuildName(id); reload(); sound('open'); say(''); api.changed(); } }, line);
        if (from === 'table') btn(T('持ち物へ', 'To bag'), () => { say(api.toBag(key) ? '' : T('持ち物に空きがありません。', 'Your bag is full.')); api.changed(); }, line);
        btn(T('解体', 'Take apart'), () => { if (api.apart(from, key)) sound('saw'); say(''); api.changed(); }, line);
      };
      api.works().forEach((id, i) => item('table', i, id, T('建築台', 'on table')));
      for (const o of api.owned()) item('bag', o.id, o.id, `${T('持ち物', 'in bag')} ×${o.count}`);
    }
    const clear = () => { for (const m of cells) group.remove(m); cells.length = 0; history.length = 0; };
    const reload = () => { clear(); for (const p of api.load()) put(p, false); };
    function put(p, record = true) {
      const m = partMesh(p.t, S, mats[(p.x + p.y + p.z) % 2], glass); m.position.copy(centre(p)); m.userData.p = p; m.userData.hit = new THREE.Mesh(partGeo[p.t], unseen); m.add(m.userData.hit); group.add(m); cells.push(m); if (record) history.push([true, p]);
    }
    function take(p, record = true) { unmark(); const i = cells.findIndex((m) => m.userData.p === p); group.remove(cells[i]); cells.splice(i, 1); if (record) history.push([false, p]); }
    const fits = (p, rest = list()) => !rest.some((q) => overlaps(p, q)); // v1.202: 空中にも、自由に置ける
    const meshOf = (p) => cells.find((m) => m.userData.p === p);
    /** 部品 from を to の場所へ。材料の数は変わらない。 */
    function move(from, to, record = true) {
      if (!fits(to, list().filter((q) => q !== from))) return false;
      take(from, false); put(to, false); if (record) history.push(['move', from, to]); save(); return true;
    }
    /** 指した所: { add: 置く部品, hit: 指している部品 } */
    function pick(e, t = type, skip = null) {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera({ x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 }, camera);
      group.updateMatrixWorld();
      const h = ray.intersectObjects([...cells.filter((m) => m.userData.p !== skip).map((m) => m.userData.hit), base], false)[0]; if (!h) return {};
      const l = group.worldToLocal(h.point.clone()), at = [l.x / S + N / 2, l.y / S, l.z / S + N / 2];
      if (t === BASE) { const g = (v) => Math.max(0, Math.min(N - 4, Math.round((v - 2) / 4) * 4)); return { add: { x: g(at[0]), y: 0, z: g(at[2]), t }, hit: h.object === base ? null : h.object.parent.userData.p }; }
      const hit = h.object === base ? null : h.object.parent.userData.p, n = hit ? h.face.normal : { x: 0, y: 1, z: 0 };
      return { add: snapPlace(t, hit, at, [Math.round(n.x), Math.round(n.y), Math.round(n.z)]), hit };
    }
    const save = () => api.save(list());
    /** v1.204: 土台を2つ選ぶと、長さを合わせたアーチ橋を置く。 */
    function pickArch(e) {
      const { hit } = pick(e); if (done) return;
      if (!hit || hit.t !== BASE) { say(T('土台をクリックしてください。', 'Click a foundation.')); return; }
      if (!archFrom) { archFrom = hit; sound('grab'); say(T('もう片方の土台をクリックしてください。', 'Now click the other foundation.')); return; }
      const span = archBetween(archFrom, hit); archFrom = null;
      if (!span) say(T('土台は、前後にまっすぐ、4〜10マス離して置いてください。', 'Line the foundations up front to back, 4 to 10 cells apart.'));
      else if (list().some((q) => overlaps(span, q))) say(T('ほかの木材と重なります。', 'It would overlap.'));
      else if (!api.takeMat(PARTS[span.t].mat)) say(T('丸太が足りません。', 'Not enough logs.'));
      else { put(span); save(); sound('craft'); api.changed(); say(''); }
    }
    function add(e) {
      if (archMode) { pickArch(e); return; }
      const { add: p } = pick(e); if (!p || done) return;
      if (!inArea(p)) { say(T('作業する広さの外です。', 'Outside the work area.')); return; }
      if (cells.length >= MAX_PARTS) say(T('部品は200個までです。', 'Up to 200 parts.'));
      else if (list().some((q) => overlaps(p, q))) say(T('ほかの木材と重なります。', 'It would overlap.'));
      else if (!api.takeMat(PARTS[p.t].mat)) say(T('丸太が足りません。', 'Not enough logs.'));
      else { put(p); save(); sound('place'); api.changed(); say(''); }
    }
    function drop(p, record) {
      take(p, record); api.giveMat(PARTS[p.t].mat); save(); sound('grab'); api.changed(); say(''); return true;
    }
    function remove(e) { const { hit } = pick(e); if (hit && !done) drop(hit, true); }
    function undo() {
      const last = history.pop(); if (!last) return;
      const [added, p, to] = last;
      if (added === 'move') { if (!move(to, p, false)) history.push(last); else { sound('grab'); say(''); } return; }
      if (added) { if (!drop(p, false)) history.push(last); } else if (fits(p) && api.takeMat(PARTS[p.t].mat)) { put(p, false); save(); sound('place'); say(''); } else history.push(last);
    }
    function finish() {
      if (!cells.length || done) return;
      save(); setBuildName(currentId(), nameInput.value); const to = api.finish(); if (!to) return;
      done = performance.now(); sound('craft'); api.changed();
      say(to === 'bag' ? T('完成！持ち物に入りました。', 'Finished! It is in your bag.') : T('完成！建築台にしまいました。', 'Finished! It is stored on the table.'));
    }
    function stow() { if (!cells.length || done) return; save(); setBuildName(currentId(), nameInput.value); api.stow(); nameInput.value = ''; clear(); sound('grab'); api.changed(); say(T('建築台に保存しました。', 'Saved on the table.')); }
    const pad = document.createElement('div'); pad.style.display = 'none'; row.before(pad);
    let sel = null;
    const lit = new THREE.MeshBasicMaterial({ color: 0xffe37a }), ghostMat = new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.5, depthWrite: false });
    const paint = (p, mt) => meshOf(p).traverse((o) => { if (o.isMesh && o !== meshOf(p).userData.hit) { o.userData.orig = o.userData.orig || o.material; o.material = mt || o.userData.orig; } });
    const select = (p) => { if (sel && meshOf(sel)) paint(sel, null); sel = p; if (p) paint(p, lit); };
    const shift = (to) => { const from = sel; if (!from) { say(T('先に、動かす部品をクリックしてください。', 'Click a part first.')); return; } select(null); if (to && move(from, to)) { select(to); sound('place'); say(''); } else { select(from); say(T('そちらへは動かせません。', 'It cannot move that way.')); } };
    /** 画面の向きに合わせて1目動かす(dx=右、dz=手前、dy=上)。 */
    const nudge = (dx, dy, dz) => { if (!sel) { shift(null); return; } const q = Math.round(az / (Math.PI / 2)) * Math.PI / 2, c = Math.round(Math.cos(q)), n = Math.round(Math.sin(q)); const to = { ...sel, x: sel.x + dx * c + dz * n, y: sel.y + dy, z: sel.z - dx * n + dz * c }; shift([to.x, to.y, to.z].every((v, k) => v >= 0 && v + PARTS[to.t].size[k] <= N) ? to : null); };
    for (const [label, v] of [['←', [-1, 0, 0]], ['→', [1, 0, 0]], [T('奥', 'Back'), [0, 0, -1]], [T('手前', 'Front'), [0, 0, 1]], [T('▲上', '▲Up'), [0, 1, 0]], [T('▼下', '▼Down'), [0, -1, 0]]]) btn(label, () => nudge(...v), pad);
    /** 部品をクリックで選ぶ。選んだ後に、ほかの面や台をクリックすると、そこへ移す。 */
    function pickMove(e) {
      const { hit } = pick(e); if (hit && hit !== sel) { select(hit); sound('grab'); say(T('矢印で1目ずつ動かすか、移したい面をクリック。', 'Use the arrows, or click where it should go.')); return; }
      if (sel) { const { add: to } = pick(e, sel.t, sel); if (to) shift(to); }
    }
    const mv = btn(T('移動', 'Move'), () => { moveMode = !moveMode; select(null); pad.style.display = moveMode ? '' : 'none'; mv.style.background = moveMode ? '#d9913f' : '#3a2312'; ghost.visible = false; say(moveMode ? T('動かす部品をクリックしてください。', 'Click a part to move.') : ''); setTimeout(sizeThumb, 0); }, row);
    btn(T('保存', 'Save'), stow, row);
    btn(T('元に戻す', 'Undo'), undo, row); btn(T('完成', 'Finish'), finish, row); btn(T('やめる', 'Close'), () => { sound('close'); close(); }, row);

    ghost.material.visible = false;
    let ghostType = -1; const marks = [], markMat = new THREE.LineBasicMaterial({ color: 0xffe37a, depthTest: false });
    const unmark = () => { for (const l of marks.splice(0)) { l.parent.remove(l); l.geometry.dispose(); } };
    /** 指している部品を、その形の輪郭で示す。 */
    const mark = (p) => { unmark(); const m = p && meshOf(p); if (!m) return; const found = []; m.traverse((o) => { if (o.isMesh && o !== m.userData.hit) found.push(o); }); for (const o of found) { const l = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 25), markMat); l.renderOrder = 9; o.add(l); marks.push(l); } };
    const shapeGhost = (t) => { if (t === ghostType) return; ghostType = t; ghost.clear(); const m = partMesh(t, S, lit, lit); m.traverse((o) => { if (o.isMesh) o.material = ghostMat; }); ghost.add(m); };
    const ghostAt = (e) => { const { add: p, hit } = pick(e); mark(done ? null : hit); ghost.visible = !moveMode && !!p && !done && left(type) > 0 && fits(p); if (ghost.visible) { shapeGhost(p.t); ghost.position.copy(centre(p)); } };
    const spread = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
    const zoom = (k) => { dist = Math.min(8, Math.max(2, dist * k)); };
    overlay.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); if (bar.contains(e.target)) return;
      pointers.set(e.pointerId, e); overlay.setPointerCapture(e.pointerId);
      if (pointers.size === 2) { pinch = spread(); clearTimeout(drag && drag.hold); drag = null; return; }
      drag = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, moved: false, button: e.button };
      if (e.pointerType === 'touch') drag.hold = setTimeout(() => { if (drag && !drag.moved) { remove(e); drag = null; } }, 500);
    });
    overlay.addEventListener('pointermove', (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e);
      if (pointers.size === 2) { const d = spread(); if (d > 0) zoom(pinch / d); pinch = d; return; }
      if (!drag) { ghostAt(e); return; }
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) { drag.moved = true; ghost.visible = false; clearTimeout(drag.hold); }
      if (drag.moved) { az -= (e.clientX - drag.px) * 0.008; el = Math.min(1.45, Math.max(0.08, el + (e.clientY - drag.py) * 0.006)); }
      drag.px = e.clientX; drag.py = e.clientY;
    });
    const up = (e) => {
      e.stopPropagation(); pointers.delete(e.pointerId);
      if (drag) { clearTimeout(drag.hold); if (!drag.moved && e.type === 'pointerup') { if (moveMode) pickMove(e); else if (drag.button === 2) remove(e); else add(e); ghostAt(e); } drag = null; }
    };
    overlay.addEventListener('pointerup', up); overlay.addEventListener('pointercancel', up);
    overlay.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const ev of ['mousedown', 'mouseup', 'click']) overlay.addEventListener(ev, (e) => e.stopPropagation());
    overlay.addEventListener('wheel', (e) => { e.stopPropagation(); if (bar.contains(e.target)) return; e.preventDefault(); zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });
    const onKey = (e) => { e.stopPropagation(); if (e.target === nameInput) return; const ar = { ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 0, -1], ArrowDown: [0, 0, 1], PageUp: [0, 1, 0], PageDown: [0, -1, 0] }[e.code]; if (moveMode && ar) { e.preventDefault(); nudge(...ar); return; } if (e.code === 'Escape') close(); else if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undo(); } };
    window.addEventListener('keydown', onKey, true);
    function close() {
      if (!s) return;
      window.removeEventListener('keydown', onKey, true); overlay.remove(); scene.remove(group); const hot = document.getElementById('hotbarBar'); if (hot) hot.style.visibility = ''; const wipe = document.getElementById('introRoom'); if (wipe) wipe.style.visibility = '';
      cubeGeo.dispose(); partGeo.forEach((g) => g.dispose()); partEdge.forEach((g) => g.dispose()); base.geometry.dispose(); grid.geometry.dispose();
      s = null; if (onClose) onClose();
    }
    s = {
      apply() { // 毎フレーム、描画の直前に、カメラを建築台のまわりへ
        const target = new THREE.Vector3(at.x, at.y + 1.3, at.z);
        camera.position.set(target.x + Math.sin(az) * Math.cos(el) * dist, target.y + Math.sin(el) * dist, target.z + Math.cos(az) * Math.cos(el) * dist);
        camera.lookAt(target); camera.updateMatrixWorld();
        group.position.y = at.y + 1.0 + Math.sin(performance.now() / 900) * 0.02; // 星の力で、ふわりと浮く
        if (done) { const k = Math.max(0.01, 1 - (performance.now() - done) / 900); group.scale.setScalar(k); group.rotation.y += 0.12; if (k <= 0.01) close(); }
      },
    };
    document.body.appendChild(overlay); const hot = document.getElementById('hotbarBar'); if (hot) hot.style.visibility = 'hidden'; const wipe = document.getElementById('introRoom'); if (wipe) wipe.style.visibility = 'hidden'; reload(); nameInput.value = list().length ? getBuildName(currentId()) : ''; refresh(); sound('open'); return true;
  }
  return { open, apply() { if (s) s.apply(); }, isOpen: () => !!s };
}
