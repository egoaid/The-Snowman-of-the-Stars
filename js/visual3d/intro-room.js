import { partMesh, glassMaterial } from './part-mesh.js'; // v1.201
import { SHELF_SLOTS } from '../shelf-display.js';
import { decodeBuild, PARTS as BUILD_PARTS } from '../builds.js'; // この中の PARTS(家具)とは別物
// intro-room.js (v1.113) — 起動の「部屋の演出」の、3Dの部屋と、雪だるま。
//   ・部屋は stream-room.js(録画のワイプと同じ部屋)を使う。ソファ(本棚のとなり)と机・椅子・モニターを足す。
//   ・雪だるまは、本編と同じモデル(createSnowmanCharacter)。最初は、ソファでくつろいでいる。
//   ・視点は、ドラッグで見まわす・ホイール/つまむ で寄り引き・WASD/矢印キーで、部屋の中を動く。
//   ・クリック: 本棚 → 本を取って、ソファで読む / MIDIキーボード → 取って、ソファで弾く / ソファ → 座ってくつろぐ /
//              モニター → 椅子に座り、ブラウザを開いてゲームのサイトへ(onLaunch が呼ばれ、部屋は右下のワイプになる)/ 雪だるま → ぴょん。
//   ・録画には、いっさい触れない(録画のワイプは、stream-wipe.js の、別の部屋。録画されるのは、ゲーム画面だけ)。
//   描画は、480×270 ふうの低解像度(呼び出し側が setSize で決める)。ピクセルの粗さは、ゲーム本編と同じ作品の表現。
import * as THREE from 'three';
import { createSnowmanCharacter } from './snowman.js';
import { createMidiKeyboard } from './midi-keyboard.js';
import { buildCity, createBookBundle, createRolledRug, createRadio, createSolderKit, createPendulumClock, createBigSynth, createDeskMic, createMiniMixer, createHeadset, createCup, createLampPumpkin, createSideTable, createBook, createTvStand, createGamePad, createVhsPile, createVhsTape, createKettlebell, createFloorCushion, createExerciseMat } from './room-props.js';
import { buildStreamRoom, ROOM } from './stream-room.js';
import { getSmoothGradientMap } from './shading.js';
import { createTvScreen, FILM_COUNT, GAMES } from './tv-screen.js';
import { buildEuropeView } from './room-view-europe.js';
import { FEATURES } from '../feature-flags.js'; // v1.147: ヨーロッパの街のオン/オフ
import { WIPE_VIEWS, fitFov, OP_TUNE, clampView, cloneView } from './room-views.js';
import { DEFAULT_LAYOUT, FURNITURE_BY_ID, rigidMove, rotY, WALL_YAW, wallPoint, floorPreset, wallPreset, DEFAULT_DECOR } from '../room-layout.js';
import { isBroken, planAction, availableActions, pickAuto, pickAutoSmart, pathLength, pcSequence, pcTotal, drinkState, easeInOutCubic, smoothstep, clamp01, lerp, lerpAngle, angleDiff } from '../intro-room-core.js';

import { createWalkWatch, stepLimit, nearestFree, isFree } from '../room-autonomy.js';
import { ensureVisible } from '../room-camera.js'; // v1.127.4: 編集を終えてワイプへ戻る時、雪だるまが見える位置へ
import { createSquish, SQUISH } from '../snowman-squish.js';
import { createGrab } from '../snowman-grab.js'; // v1.127.3: 雪だるまを、上から、つまんで動かす // v1.127: 自律行動の安全網

const MAX_DT = 0.1;
import { createSqueeze, createNapTimer, squeezeScale, napPose, SQUEEZE } from '../room-squeeze.js'; // v1.166
import { renderPortrait } from '../portrait-render.js';
let portraitCanvas = null;
const isCouch = (seat) => seat === 'sofa' || seat === 'sofa2' || seat === 'armchair'; // v1.127.5: 座れる家具の仲間(読書・コーヒー・テレビも、どれでも)
const WALK_SPEED = 1.25, WALK_HEAVY = 0.55; // m/s(大きなシンセ 14.2kg を抱えている間は、ゆっくり)
const DEFAULT_VIEW = { pos: [2.2, 1.6, 5.6], target: [-2.6, 0.75, 2.4], fov: 54 }; // 起動の画角: ソファ・低い本棚・机が、見える
const FOV_RANGE = [24, 80];
const ATOMIC = new Set(['sit', 'stand', 'pick', 'place', 'equip', 'toggle']); // 途中で止めない手順(立つ・座る・取る・置く)

export function createIntroRoom(opts = {}) {
  const rand = opts.rand || Math.random;
  // v1.123: 部品は、全部、既定の場所で作る。どの家具が置いてあるか・どこに置いたかは、レイアウト(room-layout.js の makeLayout。room-state.js の room_state から作る)が決める。
  //   最後に applyLayout(opts.layout) が、置いていない家具を隠し、置き場所を動かす。あとから api.setLayout(layout) で、変えられる(ドールハウスの編集のあと)。
  let layout = DEFAULT_LAYOUT;
  let SPOTS = layout.spots, SHELVES = layout.shelves;
  const placeAt = (obj, id, y = 0) => { const q = layout.byId[id].place; obj.position.set(q.x, y, q.z); obj.rotation.y = q.ry; return obj; }; // 家具(id)を、定義表の置き場所へ
  const audio = opts.audio || null; // 部屋の音(js/audio/room-audio.js)。無くても動く
  const sfx = (name, pos, data) => { if (audio) { try { audio.sfx(name, pos, data); } catch (e) { /* 音の失敗は、動きに影響させない */ } } };
  const nowFn = opts.nowFn || (() => new Date()); // 実時間(窓の外の空・時計)。試験では、差し替える
  const labels = opts.labels || (() => ({}));
  const canvas = document.createElement('canvas');
  const renderer = opts.renderer || new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power', preserveDrawingBuffer: true }); // v1.118: preserveDrawingBuffer=true(部屋は15〜30fpsでしか描かないため、描いていないフレームに drawImage で読むと、空の絵になる。これが、プレビューの空白と、録画の点滅の原因だった)。 opts.renderer: 試験用(WebGLの無いNodeで、動きだけ確かめる)
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x1c1a24, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 600); // v1.119: 窓の外の遠くの街まで、描く(far 160 → 600)
  camera.rotation.order = 'YXZ';
  const grad = getSmoothGradientMap();
  const toon = (color) => new THREE.MeshToonMaterial({ color, gradientMap: grad });
  const owned = [];
  const keep = (x) => { owned.push(x); return x; };
  const box = (w, h, d, mat, x, y, z, parent = scene) => { const m = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, d)), mat); m.position.set(x, y, z); parent.add(m); return m; };
  const tag = (obj, pick) => { obj.userData.pick = pick; return obj; };
  const pickRoots = [];

  // ---- 明かり(録画のワイプの部屋と同じ。夜の部屋) ----
  const hemi = new THREE.HemisphereLight(0x8a9bd6, 0x4a3a30, 0.85); scene.add(hemi); const hemiBase = new THREE.Color(0x8a9bd6), hemiWarm = new THREE.Color(0xffb27a);
  // v1.127.3: デスク一式の「枠」。机・モニター・椅子・キーボード・マウスパッド・卓上ライト・ミキサー・マイク・ソーサー・机まわりの明かりは、既定の机の場所で作り、この枠に入れる。
  //   机を動かすと、枠が、平行移動と回転をする(applyDeskFrame)。机まわりの座標を使う行動(マウス・カップ・ヘッドセット・画角)は、現在の椅子の位置から、毎回、求める。
  const deskSet = new THREE.Group(); scene.add(deskSet);
  const lampLight = new THREE.PointLight(0xffc27a, 7, 6, 1.6); lampLight.position.set(-1.7, 1.55, 0.6); deskSet.add(lampLight);
  const screenLight = new THREE.PointLight(0x9fd0ff, 4.2, 4.5, 1.7); screenLight.position.set(-0.7, 1.1, 0.9); deskSet.add(screenLight);
  const key = new THREE.DirectionalLight(0xdfe6ff, 0.55); key.position.set(2.5, 3, 4); scene.add(key);

  // ---- 部屋 ----
  const wallMat = keep(toon(0x6f7fa8)), trimMat = keep(toon(0x3d3548)), woodMat = keep(toon(0x6a4a33)), darkMat = keep(toon(0x2b2f3a)); keep(toon(0x8b6b4e));
  const room = buildStreamRoom({ scene, toon, keep, box, wallMat, trimMat, woodMat, darkMat, grad, omit: { bean: true, plaque: true, kb: true, backWall: true, cornerPlant: true } }); // ビーンバッグ(ソファの場所)・銀の盾・壁に立てかけたキーボード(縦に置き直す)・奥の壁(窓の穴をあけて作り直す)
  box(9, 0.18, 0.12, trimMat, -0.4, 0.09, -2.22);
  const rugRound = [];
  { const rug = new THREE.Mesh(keep(new THREE.CircleGeometry(1.25, 28)), keep(toon(0xb03a48))); rug.rotation.x = -Math.PI / 2; rug.position.set(0.1, 0.012, 0.35); scene.add(rug); rugRound.push(rug);
    const rugIn = new THREE.Mesh(keep(new THREE.CircleGeometry(0.8, 28)), keep(toon(0xe9d8b4))); rugIn.rotation.x = -Math.PI / 2; rugIn.position.set(0.1, 0.016, 0.35); scene.add(rugIn); rugRound.push(rugIn); }
  // 奥の壁: 窓の穴(幅1.5 × 高さ1.9)をあけた壁。穴の外側には、3Dの街がある(room-props.js の buildCity)
  { const H = ROOM.h, t = 0.1, zc = ROOM.z0 - t / 2, x0 = ROOM.x0 - 0.1, x1 = ROOM.x1 + 0.1;
    box(-1.7 - x0, H, t, wallMat, (x0 - 1.7) / 2, H / 2, zc); box(x1 + 0.2, H, t, wallMat, (x1 - 0.2) / 2, H / 2, zc); // 穴の左と右
    box(1.5, 0.8, t, wallMat, -0.95, 0.4, zc); box(1.5, H - 2.7, t, wallMat, -0.95, 2.7 + (H - 2.7) / 2, zc); // 穴の下と上
    box(1.66, 0.08, 0.1, woodMat, -0.95, 2.74, -2.2); box(1.66, 0.08, 0.1, woodMat, -0.95, 0.8, -2.2); box(0.08, 2, 0.1, woodMat, -1.78, 1.77, -2.2); box(0.08, 2, 0.1, woodMat, -0.12, 1.77, -2.2); box(0.05, 1.9, 0.08, woodMat, -0.95, 1.77, -2.2); // 窓枠(まんなかに桟)
    box(1.8, 0.04, 0.22, woodMat, -0.95, 0.78, -2.16); } // 窓の下の出っぱり
  const cityN0 = scene.children.length; const cityA = buildCity({ scene, keep }); const cityAObjs = scene.children.slice(cityN0);
  // v1.135: 窓の外の景色は、2つ(A=東京ふうの夜景 / B=ヨーロッパの街)。どちらも作っておき、room_state の windowView で、見せる方だけ、見せる(使わない方は、隠して、更新もしない)
  const cityN1 = scene.children.length; const cityB = buildEuropeView({ scene, keep }); const cityBObjs = scene.children.slice(cityN1); for (const o of cityBObjs) o.visible = false;
  let city = cityA, cityObjs = cityAObjs, windowViewKey = 'A'; // v1.127: 窓の外の街(編集画面では隠す)
  // ---- 西陽(v1.119): 窓は、西向き。夕方、窓の形の橙色の光だまりが床にのび、部屋が、橙色に染まる(影は、計算しない。軽い方式) ----
  const sunLight = new THREE.DirectionalLight(0xff9448, 0); sunLight.position.set(-1.5, 2.4, -7); scene.add(sunLight);
  const sunPt = new THREE.PointLight(0xff8a3c, 0, 8, 1.4); sunPt.position.set(-0.95, 1.9, -1.2); scene.add(sunPt);
  const patchGeo = keep(new THREE.BufferGeometry()); const patchPos = new Float32Array(12);
  patchGeo.setAttribute('position', new THREE.BufferAttribute(patchPos, 3)); patchGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); patchGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const patchTex = (() => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const g = cv.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = gr; g.fillRect(2, 2, 60, 124); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fillRect(31, 0, 2, 128); g.fillRect(0, 0, 2, 128); g.fillRect(62, 0, 2, 128); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return keep(t); })(); // 窓の桟(まんなかの縦の線)が、光だまりにも、写る
  const patch = new THREE.Mesh(patchGeo, keep(new THREE.MeshBasicMaterial({ map: patchTex, color: 0xffa24a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))); patch.frustumCulled = false; patch.visible = false; patch.renderOrder = 5; scene.add(patch);
  /** 太陽の高さ alt(度)から、窓の穴(x -1.7〜-0.2、y 0.8〜2.7、壁は z -2.3)の、床への写り方を、決める。低いほど、奥まで、のびる(部屋の奥の壁で、止める)。 */
  function updateSunPatch(alt) {
    const tanE = Math.tan((Math.max(6, Math.min(40, alt)) * Math.PI) / 180), sx = 0.22, zMax = ROOM.z1 - 0.05;
    const zb = Math.min(zMax, -2.3 + 0.8 / tanE), zt = Math.min(zMax, -2.3 + 2.7 / tanE), db = zb + 2.3, dt2 = zt + 2.3;
    const v = [-1.7 + sx * db, 0.02, zb, -0.2 + sx * db, 0.02, zb, -0.2 + sx * dt2, 0.02, zt, -1.7 + sx * dt2, 0.02, zt];
    for (let i = 0; i < 12; i++) patchPos[i] = v[i]; patchGeo.attributes.position.needsUpdate = true;
  }
  let pictureWindowObjs = [], windowShelfObjs = [];
  { const w0 = scene.children.length; const pm = keep(toon(0xf2d34f)); box(0.62, 0.8, 0.03, keep(toon(0x2a2f55)), 1.0, 2.0, -2.22); const st = new THREE.Mesh(keep(new THREE.CircleGeometry(0.2, 5)), pm); st.position.set(1.0, 2.04, -2.2); scene.add(st); pictureWindowObjs = scene.children.slice(w0); const w1 = scene.children.length; // 窓際の額なしの絵(星)
    box(1.0, 0.05, 0.28, woodMat, -2.7, 1.55, -2.1); box(0.16, 0.22, 0.16, keep(toon(0x4a9a63)), -2.95, 1.69, -2.1); box(0.2, 0.14, 0.18, keep(toon(0xd2693a)), -2.55, 1.64, -2.1); windowShelfObjs = scene.children.slice(w1); } // 窓際の小さな棚と、その上の2つのオブジェ

  // ---- ソファ(左の壁ぎわ。低い本棚のとなり。+x=部屋の中を向く) ----
  function makeSofa(c) { const sofa = new THREE.Group();
  { const fab = keep(toon(c[0])), fab2 = keep(toon(c[1])), cush = keep(toon(c[2])), cush2 = keep(toon(c[3]));
    box(2.0, 0.3, 1.1, fab2, 0, 0.2, 0, sofa); // 土台
    box(1.74, 0.11, 0.84, fab, 0, 0.395, 0.1, sofa); // 座面のクッション(上面 y=0.45)
    box(2.0, 0.72, 0.2, fab2, 0, 0.71, -0.45, sofa); // 背もたれ
    box(0.9, 0.42, 0.14, fab, -0.45, 0.72, -0.3, sofa).rotation.x = -0.12; box(0.9, 0.42, 0.14, fab, 0.45, 0.72, -0.3, sofa).rotation.x = -0.12; // 背のクッション
    box(0.14, 0.4, 1.0, fab2, -0.93, 0.5, 0.03, sofa); box(0.14, 0.4, 1.0, fab2, 0.93, 0.5, 0.03, sofa); // ひじかけ
    for (const [lx, lz] of [[-0.9, -0.48], [0.9, -0.48], [-0.9, 0.48], [0.9, 0.48]]) box(0.07, 0.1, 0.07, darkMat, lx, 0.05, lz, sofa);
    const c1 = box(0.34, 0.34, 0.1, cush, -0.7, 0.66, -0.12, sofa); c1.rotation.set(-0.3, 0.2, 0.15); const c2 = box(0.3, 0.3, 0.1, cush2, 0.68, 0.64, -0.13, sofa); c2.rotation.set(-0.3, -0.25, -0.1); }
  return sofa; }
  const sofa = makeSofa([0x5f7f72, 0x4d6a5e, 0xd2a05a, 0xc4604a]); placeAt(sofa, 'sofa'); scene.add(sofa);
  tag(sofa, { type: 'sofa' }); pickRoots.push(sofa);
  // ソファのわきの、床置きの小さなランプ(くつろぐ場所の、暖かい明かり)
  const floorLampS = new THREE.Group();
  { const g = floorLampS; g.position.set(-3.4, 0, 0.35); scene.add(g); const base = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.13, 0.15, 0.04, 12)), darkMat); base.position.y = 0.02; g.add(base);
    const pole = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.012, 0.012, 1.25, 6)), darkMat); pole.position.y = 0.65; g.add(pole);
    const sh = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.13, 0.19, 0.24, 12, 1, true)), keep(new THREE.MeshBasicMaterial({ color: 0xffdca0, side: THREE.DoubleSide, toneMapped: false }))); sh.position.y = 1.32; g.add(sh); }
  const sofaLight = new THREE.PointLight(0xffc88a, 2.6, 5, 1.5); sofaLight.position.set(-3.0, 1.5, 1.2); scene.add(sofaLight);
  // サイドテーブル(ソファの、机がわの横)
  const sideTable = createSideTable({ toon, keep }); placeAt(sideTable.group, 'sideTable'); scene.add(sideTable.group); // 低い本棚の前・ソファの端のとなり(v1.118: scene.add が、コメントの中に入っていて、テーブルが、シーンに入っていなかった)
  // ---- v1.121: 2つ目のソファ(右の壁ぎわ・手前)・テレビデオ・ゲーム機・ビデオテープの山・ケトルベル・運動マット ----
  const sofa2 = makeSofa([0x7a5560, 0x634452, 0xe0c070, 0x5a8aa8]); placeAt(sofa2, 'sofa2'); scene.add(sofa2); tag(sofa2, { type: 'sofa2' }); pickRoots.push(sofa2);
  const tvScreen = createTvScreen();
  const tvStand = createTvStand({ toon, keep, screenTex: tvScreen.texture }); placeAt(tvStand.group, 'tvStand'); scene.add(tvStand.group); // 奥の右の角に、斜めに(振り子時計の下あたり)
  tag(tvStand.group, { type: 'tv' }); tag(tvStand.con, { type: 'console' }); pickRoots.push(tvStand.group);
  const tvLight = new THREE.PointLight(0x9fb8ff, 1.6, 4.4, 1.7); tvLight.position.set(2.6, 0.85, -0.4); scene.add(tvLight); // 画面の色の、部屋への映り込み
  const cushion = createFloorCushion({ toon, keep }).group; cushion.position.set(SPOTS.tv.seat.x, 0, SPOTS.tv.seat.z); scene.add(cushion);
  const exMat = createExerciseMat({ toon, keep }).group; exMat.position.set(SPOTS.kettle.target.x, 0, SPOTS.kettle.target.z + 0.25); scene.add(exMat);
  const kettle = createKettlebell({ toon, keep }); placeAt(kettle.group, 'kettle', 0.014); scene.add(kettle.group); tag(kettle.group, { type: 'kettle' }); pickRoots.push(kettle.group);
  const vhsPile = createVhsPile({ toon, keep, rand }); placeAt(vhsPile.group, 'vhsPile'); scene.add(vhsPile.group); tag(vhsPile.group, { type: 'vhs' }); pickRoots.push(vhsPile.group);
  const tapeObj = createVhsTape({ toon, keep, color: 0xe8d070 }); const tape = tapeObj.group; tape.visible = false; scene.add(tape); // 手に持つ、1本のテープ
  const padA = createGamePad({ toon, keep }).group, padB = createGamePad({ toon, keep }).group; // padA=雪だるまが使う / padB=ゲーム機のそばに置いたまま
  for (const [pad, h] of [[padA, tvStand.padHome], [padB, tvStand.padHomeB]]) { pad.position.set(h.x, h.y, h.z); pad.rotation.y = h.ry; tvStand.group.add(pad); tag(pad, { type: 'console' }); }
  const cordMat = keep(new THREE.LineBasicMaterial({ color: 0x2b2b30 })), CORD_N = 14;
  const cords = [padA, padB].map((pad, i) => { const geo = keep(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CORD_N * 3), 3)); const line = new THREE.Line(geo, cordMat); line.frustumCulled = false; scene.add(line); return { pad, port: i === 0 ? tvStand.portL : tvStand.portR, line }; });
  const _cw = new THREE.Vector3(), _cp = new THREE.Vector3();
  function updateCords() { // コントローラのコード: ゲーム機の差し込み口 → コントローラ。たるませる
    for (const c of cords) { tvStand.con.localToWorld(_cw.copy(c.port)); c.pad.getWorldPosition(_cp); const pos = c.line.geometry.attributes.position, len = _cw.distanceTo(_cp);
      for (let i = 0; i < CORD_N; i++) { const k = i / (CORD_N - 1), sag = Math.min(0.3, 0.05 + len * 0.18) * Math.sin(Math.PI * k); pos.setXYZ(i, _cw.x + (_cp.x - _cw.x) * k, Math.max(0.012, _cw.y + (_cp.y - _cw.y) * k - sag), _cw.z + (_cp.z - _cw.z) * k); } pos.needsUpdate = true; }
  }

  // ---- 机・モニター・椅子・キーボード・マウス(録画のワイプの部屋と、同じ置き方。画角が、そのまま使える) ----
  const deskTopY = 0.78;
  const desk = new THREE.Group(); deskSet.add(desk);
  box(2.0, 0.06, 1.4, woodMat, -1.1, deskTopY, 0.75, desk);
  for (const [lx, lz] of [[-2.05, 0.12], [-0.2, 0.12], [-2.05, 1.38], [-0.2, 1.38]]) box(0.06, deskTopY, 0.06, darkMat, lx, deskTopY / 2, lz, desk);
  let deskPc = null;
  { // v1.171: 机の下の、自作ゲーミングPC(強化ガラスの側板・虹色のファン・水冷・グラボ・マザーボード)。机と一緒に動く
    const pc = new THREE.Group(); pc.position.set(-1.78, 0, 0.45); pc.scale.setScalar(1.12); deskSet.add(pc); pc.rotation.y = -0.39; deskPc = pc; // 起動の視点(DEFAULT_VIEW)から、側面と前面の両方が見える向き
    const lit = (hex) => keep(new THREE.MeshBasicMaterial({ color: hex, toneMapped: false }));
    const part = (geo, mat, x, y, z) => { const m = new THREE.Mesh(keep(geo), mat); m.position.set(x, y, z); pc.add(m); return m; };
    const slab = (w, h, d, mat, x, y, z) => part(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
    const shell = keep(new THREE.MeshStandardMaterial({ color: 0x101116, roughness: 0.5, metalness: 0.4 }));
    for (const [w, h, d, x, y, z] of [[0.3, 0.04, 0.52, 0, 0.04, 0], [0.3, 0.03, 0.52, 0, 0.64, 0], [0.02, 0.6, 0.52, -0.14, 0.34, 0], [0.3, 0.6, 0.02, 0, 0.34, -0.25], ]) slab(w, h, d, shell, x, y, z); // 側面(+x)と前面(+z)は、ガラス
    slab(0.01, 0.48, 0.42, lit(0x14432f), -0.12, 0.34, 0); // マザーボード
    for (let i = 0; i < 4; i++) slab(0.02, 0.14, 0.012, lit([0xff4d88, 0xffd34d, 0x4dff9a, 0x4db8ff][i]), -0.1, 0.45, 0.07 + i * 0.03); // メモリ
    slab(0.2, 0.05, 0.38, lit(0x3a3f52), -0.02, 0.25, -0.01); slab(0.015, 0.02, 0.36, lit(0x66e0ff), 0.09, 0.26, -0.01); // グラボ
    const block = part(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 16), lit(0xbfe9ff), -0.09, 0.44, -0.06); block.rotation.z = Math.PI / 2; // 水冷ヘッド
    for (const dz of [-0.025, 0.025]) { const tube = part(new THREE.TorusGeometry(0.075, 0.012, 6, 16, Math.PI / 2), lit(0x2b2f3a), -0.07, 0.49, -0.06 + dz); tube.rotation.y = Math.PI / 2; }
    slab(0.18, 0.05, 0.4, shell, -0.02, 0.59, 0); // ラジエーター
    // v1.174: 空気の流れに合わせる。前面3つで吸い、背面の上と天面(ラジエーターの下)2つで吐く。最後の値は、ファンの軸('z' = 前後、'y' = 上下)
    [[0, 0.16, 0.215, 'z'], [0, 0.31, 0.215, 'z'], [0, 0.46, 0.215, 'z'], [0, 0.47, -0.225, 'z'], [0, 0.55, -0.09, 'y'], [0, 0.55, 0.075, 'y']].forEach(([x, y, z, axis], i) => {
      const mat = lit(0xff0000), fan = new THREE.Group(); fan.position.set(x, y, z); if (axis === 'y') fan.rotation.x = Math.PI / 2; pc.add(fan);
      const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(0.065, 0.011, 6, 20)), mat); fan.add(ring);
      for (let b = 0; b < 3; b++) { const blade = new THREE.Mesh(keep(new THREE.BoxGeometry(0.11, 0.018, 0.004)), mat); blade.rotation.z = (b * Math.PI) / 3; ring.add(blade); }
      ring.onBeforeRender = () => { const t = performance.now() / 1000; mat.color.setHSL((t * 0.12 + i * 0.22) % 1, 1, 0.58); ring.rotation.z = t * 5; };
    });
    const glassMat = keep(new THREE.MeshStandardMaterial({ color: 0x9fc4ff, transparent: true, opacity: 0.14, roughness: 0.08, metalness: 0.6, depthWrite: false }));
    for (const m of [slab(0.008, 0.57, 0.48, glassMat, 0.145, 0.34, 0), slab(0.28, 0.57, 0.008, glassMat, 0, 0.34, 0.256)]) m.renderOrder = 2;
  }
  const monitor = new THREE.Group(); monitor.position.set(-1.2, deskTopY + 0.03, 0.82); monitor.rotation.y = 0.96; deskSet.add(monitor);
  box(0.26, 0.02, 0.18, darkMat, 0, 0.01, 0, monitor); box(0.04, 0.18, 0.04, darkMat, 0, 0.1, 0, monitor); box(0.86, 0.5, 0.05, darkMat, 0, 0.42, 0, monitor);
  const scr = document.createElement('canvas'); scr.width = 160; scr.height = 90; const sctx = scr.getContext('2d'); sctx.imageSmoothingEnabled = true;
  const scrTex = keep(new THREE.CanvasTexture(scr)); scrTex.colorSpace = THREE.SRGBColorSpace; scrTex.magFilter = THREE.NearestFilter; scrTex.minFilter = THREE.NearestFilter; scrTex.generateMipmaps = false;
  const screenMesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.78, 0.44)), keep(new THREE.MeshBasicMaterial({ map: scrTex, toneMapped: false }))); screenMesh.position.set(0, 0.42, 0.028); monitor.add(screenMesh);
  { const lb = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.09, 0.1, 0.03, 10)), darkMat); lb.position.set(-1.95, deskTopY + 0.045, 0.5); deskSet.add(lb);
    const la = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.012, 0.012, 0.62, 5)), darkMat); la.position.set(-1.95, deskTopY + 0.36, 0.5); la.rotation.z = -0.25; deskSet.add(la);
    const ls = new THREE.Mesh(keep(new THREE.ConeGeometry(0.12, 0.14, 10, 1, true)), keep(new THREE.MeshBasicMaterial({ color: 0xffd9a0, side: THREE.DoubleSide, toneMapped: false }))); ls.position.set(-1.83, deskTopY + 0.66, 0.5); ls.rotation.z = 0.5; deskSet.add(ls); }
  // 作る時は、いつも、既定の机・椅子の場所で。机を動かした後の、現在の椅子の位置・向きは、chairX / chairZ / faceYaw(applyDeskFrame が、更新)
  const CH0 = DEFAULT_LAYOUT.spots.chair, DESK0 = FURNITURE_BY_ID.desk.place;
  const seatY = CH0.seatY; let chairX = CH0.seat.x, chairZ = CH0.seat.z, faceYaw = CH0.yaw;
  const chair = new THREE.Group(); chair.position.set(chairX, 0, chairZ); chair.rotation.y = faceYaw; deskSet.add(chair);
  { const cm = keep(toon(0x3b4a8a)); box(0.66, 0.08, 0.62, cm, 0, seatY - 0.04, 0, chair); box(0.6, 0.6, 0.08, cm, 0, seatY + 0.34, -0.34, chair).rotation.x = -0.08; box(0.05, seatY - 0.08, 0.05, darkMat, 0, (seatY - 0.08) / 2, 0, chair);
    for (let a = 0; a < 5; a++) { const w = box(0.34, 0.03, 0.04, darkMat, Math.cos(a * 1.2566) * 0.17, 0.03, Math.sin(a * 1.2566) * 0.17, chair); w.rotation.y = -a * 1.2566; } }
  let fx = Math.sin(faceYaw), fz = Math.cos(faceYaw), rx = -Math.cos(faceYaw), rz = Math.sin(faceYaw);
  const deskPoint = (f, r, y) => new THREE.Vector3(chairX + fx * f + rx * r, y, chairZ + fz * f + rz * r);
  const KB_F = 0.76, KB_Y = deskTopY + 0.045, MOUSE_F = 0.78, MOUSE_R = 0.43;
  const deskKb = new THREE.Group(); deskKb.position.copy(deskPoint(KB_F, 0, KB_Y)); deskKb.rotation.y = faceYaw; deskSet.add(deskKb);
  box(0.5, 0.025, 0.19, darkMat, 0, 0, 0, deskKb);
  const keys = []; { const km = keep(toon(0x59607a)); for (let r = 0; r < 4; r++) for (let c = 0; c < 12; c++) { const kx = (c - 5.5) * 0.039, kz = (r - 1.5) * 0.037; box(0.031, 0.012, 0.029, km, kx, 0.018, kz, deskKb); keys.push({ x: kx, z: kz }); } }
  const keyGlow = new THREE.Mesh(keep(new THREE.BoxGeometry(0.036, 0.016, 0.034)), keep(new THREE.MeshBasicMaterial({ color: 0x7fe8ff, toneMapped: false }))); keyGlow.visible = false; deskKb.add(keyGlow); // いま打っているキーの光
  const mouseP0 = deskPoint(MOUSE_F, MOUSE_R, deskTopY + 0.033);
  { const pad = box(0.26, 0.006, 0.22, keep(toon(0x3a3350)), mouseP0.x, mouseP0.y, mouseP0.z, deskSet); pad.rotation.y = faceYaw; }
  const mouseMesh = box(0.07, 0.03, 0.11, keep(toon(0xe6e6ea)), mouseP0.x, deskTopY + 0.051, mouseP0.z); mouseMesh.rotation.y = faceYaw + 0.12;
  const mouseBtn = box(0.066, 0.004, 0.04, keep(toon(0x9aa0b0)), 0, 0.0155, 0.026, mouseMesh);
  tag(desk, { type: 'monitor' }); tag(monitor, { type: 'monitor' }); tag(chair, { type: 'monitor' }); tag(deskKb, { type: 'monitor' });
  pickRoots.push(desk, monitor, chair, deskKb);
  // ---- 机の上の小物: カップ(コーヒーか紅茶)・卓上マイク・小型ミキサー・ヘッドセット(録画のワイプと同じ形) ----
  const CUP_REST = deskPoint(0.92, -0.62, deskTopY + 0.042);
  const cup = createCup({ toon, keep, rand }); cup.root.position.copy(CUP_REST); cup.root.rotation.y = faceYaw; cup.saucer.position.set(CUP_REST.x, deskTopY + 0.036, CUP_REST.z); scene.add(cup.root); deskSet.add(cup.saucer);
  const mic = createDeskMic({ toon, keep, P0: deskPoint(1.25, 0.58, deskTopY + 0.03), P1: (() => { const q = deskPoint(1.25, 0.58, 1.2); return q; })(), P3: deskPoint(0.98, 0.16, 1.1), M0: deskPoint(0.72, 0, 1.36) }); deskSet.add(mic.group);
  { const hitProxy = (parent, r) => { const m = new THREE.Mesh(keep(new THREE.SphereGeometry(r, 8, 6)), keep(new THREE.MeshBasicMaterial({ visible: false }))); m.visible = false; parent.add(m); return m; }; hitProxy(cup.root, 0.12); tag(cup.root, { type: 'cup' }); tag(cup.saucer, { type: 'cup' }); pickRoots.push(cup.root, cup.saucer); }
  const mixer = createMiniMixer({ keep }); { const b = deskPoint(1.25, 0.58, deskTopY + 0.03), to = new THREE.Vector3(-1.1 - b.x, 0, 0.75 - b.z).normalize(); mixer.group.position.copy(b).addScaledVector(to, 0.3); } // v1.172: マイクのそばへ
  mixer.group.rotation.y = 0.15; deskSet.add(mixer.group);
  const headset = createHeadset({ toon, keep }); const HEADSET_REST_SCALE = 0.6; headset.group.scale.setScalar(HEADSET_REST_SCALE); headset.group.position.set(-1.55, deskTopY + 0.03 + 0.115 * HEADSET_REST_SCALE + 0.012, 1.15); headset.group.rotation.y = 0.4; scene.add(headset.group);
  const headsetRest = { p: headset.group.position.clone(), q: headset.group.quaternion.clone(), sc: headset.group.scale.clone() }, headsetRest0 = { p: headset.group.position.clone(), q: headset.group.quaternion.clone() };

  // ---- 本棚・MIDIキーボード(stream-room.js が返す) ----
  const shelfGroups = new Map();
  const displays = []; const litSlots = new Set(); let displaySig = '{}'; // v1.187
  const displayGeo = { cube: keep(new THREE.BoxGeometry(1, 1, 1)), stand: keep(new THREE.BoxGeometry(0.3, 0.016, 0.3)) };
  const displayMat = [0xd9a86c, 0xb98550, 0x3b2a22].map((c) => keep(toon(c)));
  room.shelves.forEach((g, i) => { const id = ['R', 'F1', 'F2', 'L'][i]; shelfGroups.set(id, g); tag(g, { type: 'book', shelf: id }); pickRoots.push(g); });
  // ---- MIDIキーボードと、大きなシンセ(実寸 幅1.018m・14.2kg): 手前の壁に、縦に立てかける ----
  /** 長辺がx・鍵盤が+y向きの部品を、長辺を縦に、鍵盤を部屋のほう(-z)へ向けて、壁(+z)へ、すこし寄りかからせる。 */
  function leanOnWall(obj, x, halfLen, lean = 0.1) {
    const stand = new THREE.Group(); stand.position.set(x, 0, ROOM.z1 - 0.12); scene.add(stand);
    const pivot = new THREE.Group(); pivot.rotation.x = lean; stand.add(pivot); // 足もとを軸に、上が壁へ傾く
    obj.rotation.order = 'YXZ'; obj.rotation.set(0, -Math.PI / 2, Math.PI / 2); obj.position.set(0, halfLen + 0.012, 0); pivot.add(obj); return { stand, pivot };
  }
  const midi = createMidiKeyboard(); const kbObj = midi.group; // 実寸(長さ0.66m)のまま。もとの1.45倍には、しない
  const kbLean = leanOnWall(kbObj, layout.byId.kb.place.x, 0.33, 0.1); tag(kbObj, { type: 'keyboard' }); pickRoots.push(kbObj);
  const bigSynth = createBigSynth({ keep }); const synthLean = leanOnWall(bigSynth.group, layout.byId.synth.place.x, 0.509, 0.09); // タグは、行動(運ぶ・床で弾く)を作る次の版で付ける
  const kbHome = { parent: kbLean.pivot, pos: kbObj.position.clone(), rot: kbObj.rotation.clone(), scale: kbObj.scale.clone() };
  const synthShadow = (() => { const fl = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.5, 0.35)), keep(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false }))); fl.rotation.x = -Math.PI / 2; fl.position.set(-0.6, 0.013, ROOM.z1 - 0.2); scene.add(fl); return fl; })(); // 足もとの影
  const synthHome = { parent: synthLean.pivot, pos: bigSynth.group.position.clone(), rot: bigSynth.group.rotation.clone(), scale: bigSynth.group.scale.clone() };
  tag(bigSynth.group, { type: 'synth' }); pickRoots.push(bigSynth.group);
  scene.updateMatrixWorld(true);
  const kbHomeWorld = kbObj.getWorldPosition(new THREE.Vector3());
  // ---- 低い本棚(ソファのとなり)の上の、ジャックオーランタンの小型ランプ(ゲームの中と同じ顔。はじめは、電源オフ) ----
  const lamp = createLampPumpkin({ keep, radius: 0.11 }); placeAt(lamp.group, 'lampPumpkin', 1.51); scene.add(lamp.group); // v1.118: 顔は、部屋の中(+x。本棚の正面)を向く(以前は、+zの壁を向いて、横顔に見えていた)
  { const m = new THREE.Mesh(keep(new THREE.SphereGeometry(0.2, 8, 6)), keep(new THREE.MeshBasicMaterial({ visible: false }))); m.visible = false; m.position.y = 0.12; lamp.group.add(m); tag(lamp.group, { type: 'lamp' }); pickRoots.push(lamp.group); }
  // ---- v1.147: アンティークラジオ(低い本棚の天板の上。壊れていて、スイッチを入れても、光らず、鳴らない)・はんだごて修理セット(下の段の収納箱の中) ----
  const radio = createRadio({ toon, keep }); placeAt(radio.group, 'radio', 1.5); scene.add(radio.group);
  { const m = new THREE.Mesh(keep(new THREE.BoxGeometry(0.42, 0.34, 0.2)), keep(new THREE.MeshBasicMaterial({ visible: false }))); m.visible = false; m.position.y = 0.14; radio.group.add(m); tag(radio.group, { type: 'radio' }); pickRoots.push(radio.group); }
  const kit = createSolderKit({ toon, keep }); placeAt(kit.group, 'solderKit', 0.125); kit.group.position.z += 0.6; scene.add(kit.group); // 収納箱は、棚の手前側(棚の中心から、+0.6m)。箱の底の高さ
  { const m = new THREE.Mesh(keep(new THREE.BoxGeometry(0.6, 0.2, 0.3)), keep(new THREE.MeshBasicMaterial({ visible: false }))); m.visible = false; m.position.y = 0.08; kit.group.add(m); tag(kit.group, { type: 'repair' }); pickRoots.push(kit.group); }
  const spark = new THREE.Mesh(keep(new THREE.SphereGeometry(0.014, 8, 6)), keep(new THREE.MeshBasicMaterial({ color: 0xffa24a, toneMapped: false, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }))); spark.visible = false; scene.add(spark); // はんだごての先の、小さな火花
  const radioAudio = opts.radioAudio || { isOn: () => false, start: async () => false, stop() {}, prepare: async () => false }; // v1.148: ラジオの音(index.html が、room-radio.js を渡す)
  // ---- v1.149: はんだごては、右手に、持つ。修理の間は、先を、家電へ当てる(先が、ぽうっと光り、火花がちらつく) ----
  const ironHome = { pos: kit.iron.position.clone(), quat: kit.iron.quaternion.clone() }; let ironHeld = false, ironAim = null;
  const tipGlow = new THREE.Mesh(keep(new THREE.SphereGeometry(0.012, 8, 6)), keep(new THREE.MeshBasicMaterial({ color: 0xff6a2a, toneMapped: false, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }))); tipGlow.position.set(0.108, 0, 0); kit.iron.add(tipGlow);
  function dropIron() { if (!ironHeld && kit.iron.parent === kit.group) return; ironHeld = false; ironAim = null; kit.group.add(kit.iron); kit.iron.position.copy(ironHome.pos); kit.iron.quaternion.copy(ironHome.quat); tipGlow.material.opacity = 0; } // 箱へ、戻す
  let radioOn = false, radioPending = false, lastReachV = null;
  const notice = (key, vars) => { try { const L = labels() || {}; let s = L[key]; if (!s) return; if (vars) for (const k of Object.keys(vars)) s = s.replace('{' + k + '}', vars[k]); if (opts.notice) opts.notice(s, key); } catch (e) { /* 表示できなくても、続ける */ } };
  const lampLightPt = new THREE.PointLight(0xffa640, 0, 7, 1.8); lampLightPt.position.set(-3.3, 1.7, 5.35); scene.add(lampLightPt);
  // ---- 壁の振り子時計(実時間。音は鳴らさない) ----
  const clock = createPendulumClock({ toon, keep }); clock.group.position.set(2.6, 0.95, ROOM.z0); scene.add(clock.group);

  // ---- 本(雪だるまが、棚から取る) ----
  const bookObj = createBook({ toon, keep, rand }); bookObj.randomize(rand); const book = bookObj.group; book.visible = false; scene.add(book); // M字に開く・色と大きさが、取るたびに変わる
  const flapPivot = bookObj.flapPivot;

  // ---- 雪だるま(本編と同じモデル)。rig = 置き場所と向き(座る時の前のめりも、ここ) ----
  const snow = createSnowmanCharacter(1);
  const rig = new THREE.Group(); rig.rotation.order = 'YXZ'; scene.add(rig); rig.add(snow.group);
  tag(snow.group, { type: 'snowman' }); pickRoots.push(snow.group);
  const armL = snow.torchSocket.parent, armR = snow.itemSocket.parent; // 左(モデルのx>0側)・右
  const ARM_LEN = 0.55, ARM_MAX = 1.5, ARM_MAX_PC = 2.1; // PC操作だけは、録画のワイプと同じ(机が近く、伸びすぎない配置)。 // 腕を伸ばす上限(1.5倍)。それより遠い所へは、届かせようとせず、近くへ立つ(以前は2.1倍まで伸びて、腕が異様に長くなった)
  const _lt = new THREE.Vector3(), _u = new THREE.Vector3(), _tip = new THREE.Vector3(), _tmp = new THREE.Vector3(), _tmp2 = new THREE.Vector3();
  const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  /** 腕を、狙いの点へ向ける(stream-wipe.js の aimArm と同じ式)。w=0〜1 で、ふだんの腕の動きと混ぜる。 */
  function aimArm(arm, tip, target, w, max = ARM_MAX) {
    const r0 = { x: arm.rotation.x, z: arm.rotation.z, sx: arm.scale.x, sy: arm.scale.y, sz: arm.scale.z };
    arm.parent.updateWorldMatrix(true, false);
    _lt.copy(target); arm.parent.worldToLocal(_lt); _u.copy(_lt).sub(arm.position);
    const dist = _u.length() || 1; _u.divideScalar(dist);
    const rz = clampN(-Math.asin(clampN(_u.x, -1, 1)), -2.6, 2.6), rx = Math.atan2(_u.z, _u.y);
    const sy = clampN(dist / ARM_LEN, 0.7, max), sxz = Math.sqrt(sy);
    arm.rotation.x = lerp(r0.x, rx, w); arm.rotation.z = lerp(r0.z, rz, w); arm.scale.set(lerp(r0.sx, sxz, w), lerp(r0.sy, sy, w), lerp(r0.sz, sxz, w));
    arm.updateMatrixWorld(true);
  }

  // ---- 雪だるまの、いまの状態 ----
  const seat0 = seatOf(SPOTS), me = { x: seat0.x, z: seat0.z, y: seat0.y, yaw: seat0.yaw, sitK: 1, seat: seat0.seat, carry: null, walking: false, activity: 'idle', lean: 0 };
  let thirstT = 60, laughT = 12, padClickT = 0.3, strideAcc = 0, player = null, flapOn = false, sipEdge = false, pcSipEdge = false, lastNight = -1;
  const handNote = { L: { x: 0.15, press: 0, seen: false }, R: { x: -0.15, press: 0, seen: false } }; // いま弾いた音の、鍵盤の上の位置(手がそこへ行く)
  const squeeze = createSqueeze(), napTimer = createNapTimer(); const nap = { on: false, p: 0, k: 0, h: 0, want: false };
  const squish = createSquish(snow.group); // v1.168
  function rayAt(x, y) { const r = canvas.getBoundingClientRect(); ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); } // v1.166: ソファで横になる・つぶして遊ぶ
  const mePos = (dy = 0.6) => ({ x: me.x, y: me.y + dy, z: me.z }); const ikErr = { L: 0, R: 0 };
  let launched = !!opts.launched; // もう、ゲームのサイトへ行ったか(2回目以降は、短い流れ)
  let t = 0, yawnT = -1, nextYawn = 12 + rand() * 14, joyT = 0, blinkTalk = 0;
  let queue = [], cur = null, curStep = null, pending = null;
  const armW = { L: 0, R: 0 }; const armTgt = { L: null, R: null }; // 腕の狙い(世界の点)と、混ぜる割合(なめらかに)
  const tipPos = { L: new THREE.Vector3(), R: new THREE.Vector3() }, tipInit = { L: false, R: false };

  // ---- カメラ(見まわす・動く・ゆっくり寄る) ----
  let editAuto = false, editBusy = false, grab = createGrab(), heldPose = null, grabShock = false; // v1.127.3: 編集中の自由行動(つまんだあと、始まる)・家具をドラッグ中(行動を止める)・つまんでいる雪だるま
  let editMode = false; // v1.127: ドールハウスの編集中(行動を止め、カメラは編集画面が決める)
  const cam = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 54, tween: null, locked: false };
  function viewToCam(v) {
    const pos = new THREE.Vector3(...v.pos), d = new THREE.Vector3(...v.target).sub(pos).normalize();
    return { pos, pitch: Math.asin(clampN(d.y, -1, 1)), yaw: Math.atan2(-d.x, -d.z), fov: v.fov };
  }
  function setView(v) { const c = viewToCam(v); cam.pos.copy(c.pos); cam.yaw = c.yaw; cam.pitch = c.pitch; cam.fov = c.fov; cam.tween = null; applyCamera(); }
  function tweenTo(v, dur = 1.2) { const c = viewToCam(v); cam.tween = { t: 0, dur, fp: cam.pos.clone(), tp: c.pos, fy: cam.yaw, ty: cam.yaw + angleDiff(cam.yaw, c.yaw), fpi: cam.pitch, tpi: c.pitch, ff: cam.fov, tf: c.fov }; }
  // ---- ワイプの画角: ゲームを始めて部屋が縮む時、カメラが、設定した画角へ動く。ワイプをクリックして部屋が全画面に戻る時は、もとの(自由に見まわしていた)画角へ戻る ----
  let wipeView = null, freeSnap = null, inWipe = false;
  const camSnapshot = () => ({ pos: cam.pos.clone(), yaw: cam.yaw, pitch: cam.pitch, fov: cam.fov, xf: deskXfNow }); // xf: そのときの、机の場所(机を動かしたら、保存したカメラも、ずらす)
  function tweenToSnap(sn, dur) { cam.tween = { t: 0, dur, fp: cam.pos.clone(), tp: sn.pos.clone(), fy: cam.yaw, ty: cam.yaw + angleDiff(cam.yaw, sn.yaw), fpi: cam.pitch, tpi: sn.pitch, ff: cam.fov, tf: sn.fov }; }
  /** いまのカメラを、画角(pos・target・fov)で返す。target は、正面3m先。 */
  function getCameraView() { const cp = Math.cos(cam.pitch), f = new THREE.Vector3(-Math.sin(cam.yaw) * cp, Math.sin(cam.pitch), -Math.cos(cam.yaw) * cp); const t = cam.pos.clone().addScaledVector(f, 3); return { pos: [cam.pos.x, cam.pos.y, cam.pos.z], target: [t.x, t.y, t.z], fov: cam.fov }; }
  let size = { w: 480, h: 270 };
  function applyCamera() {
    camera.position.copy(cam.pos); camera.rotation.set(cam.pitch, cam.yaw, 0);
    camera.fov = fitFov(cam.fov, camera.aspect); camera.updateProjectionMatrix();
  }
  function updateCamera(dt) {
    if (editMode) { cam.tween = null; applyCamera(); return; } // v1.127: 編集中は、編集画面が、カメラを決める(部屋の中に、収めない)
    if (cam.tween) {
      const tw = cam.tween; tw.t += dt; const k = easeInOutCubic(tw.t / tw.dur);
      cam.pos.lerpVectors(tw.fp, tw.tp, k); cam.yaw = lerp(tw.fy, tw.ty, k); cam.pitch = lerp(tw.fpi, tw.tpi, k); cam.fov = lerp(tw.ff, tw.tf, k);
      if (tw.t >= tw.dur) cam.tween = null;
    }
    // WASD/矢印: 部屋の中を動く(話の最中は、動かない)
    if (interactive && !cam.locked && !cam.tween && keysDown.size) {
      const sp = (keysDown.has('shift') ? 3.2 : 1.8) * dt, fwd = (keysDown.has('w') || keysDown.has('arrowup') ? 1 : 0) - (keysDown.has('s') || keysDown.has('arrowdown') ? 1 : 0), str = (keysDown.has('d') || keysDown.has('arrowright') ? 1 : 0) - (keysDown.has('a') || keysDown.has('arrowleft') ? 1 : 0);
      cam.pos.x += (-Math.sin(cam.yaw) * fwd + Math.cos(cam.yaw) * str) * sp; cam.pos.z += (-Math.cos(cam.yaw) * fwd - Math.sin(cam.yaw) * str) * sp;
    }
    cam.pos.x = clampN(cam.pos.x, ROOM.x0 + 0.25, ROOM.x1 - 0.25); cam.pos.z = clampN(cam.pos.z, ROOM.z0 + 0.3, ROOM.z1 - 0.25); cam.pos.y = clampN(cam.pos.y, 0.4, ROOM.h - 0.25);
    cam.pitch = clampN(cam.pitch, -1.25, 1.25); cam.fov = clampN(cam.fov, FOV_RANGE[0], FOV_RANGE[1]);
    applyCamera();
  }

  // ---- 見まわし・クリック(ポインタ) ----
  let interactive = true;
  const keysDown = new Set();
  const ptrs = new Map(); let drag = null, pinch = null, lastHoverAt = 0;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pickAt(clientX, clientY) {
    const r = canvas.getBoundingClientRect(); if (!r.width || !r.height) return null;
    // canvas は、枠にあわせて、はみ出す(cover)ことがある。画面上の位置 → 描いた絵の中の位置
    const k = Math.max(r.width / size.w, r.height / size.h), iw = size.w * k, ih = size.h * k, ox = r.left + (r.width - iw) / 2, oy = r.top + (r.height - ih) / 2;
    ndc.set(((clientX - ox) / iw) * 2 - 1, -(((clientY - oy) / ih) * 2 - 1)); if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) return null;
    scene.updateMatrixWorld(true); ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(pickRoots, true);
    for (const h of hits) { let o = h.object; while (o) { if (o.userData && o.userData.pick) return { ...o.userData.pick, dist: h.distance }; o = o.parent; } }
    return null;
  }
  const labelOf = (p) => { if (!p || p.type === 'snowman') return null; const L = labels() || {}; if (p.type === 'lamp') return (world.lampOn ? L.lampOff : L.lamp) || null; if (p.type === 'radio') return ((radioOn || (radioAudio && radioAudio.isOn())) && !isBroken(layout, 'radio') ? L.radioOff : L.radio) || null; return L[p.type] || null; }; // v1.152: 鳴っている間は、「スイッチを切る」
  const pinches = new Map(); // v1.170: 指(ポインター)ごとの、つまみ
  function startPinch(e) {
    const front = pickAt(e.clientX, e.clientY); // v1.171: どこで何をしていても、つまめる
    rayAt(e.clientX, e.clientY); const h = ray.intersectObject(snow.group, true).find((i) => i.object.isMesh && i.object.visible);
    if (!h || (front && front.type !== 'snowman' && front.dist < h.distance - 0.15)) return false;
    canvas.style.cursor = 'grabbing';
    squish.press(e.pointerId, h.point, h.face.normal.clone().transformDirection(h.object.matrixWorld)); sfx('squish', mePos(0.3));
    pinches.set(e.pointerId, { start: ray.ray.at(h.distance, new THREE.Vector3()), dist: h.distance, x: e.clientX, y: e.clientY, at: performance.now() });
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 取れなくても、動く */ }
    return true;
  }
  function movePinch(e) {
    const p = pinches.get(e.pointerId), now = performance.now(); rayAt(e.clientX, e.clientY);
    const amount = squish.pull(e.pointerId, ray.ray.at(p.dist, new THREE.Vector3()).sub(p.start));
    const speed = Math.hypot(e.clientX - p.x, e.clientY - p.y) / Math.max(16, now - p.at); p.x = e.clientX; p.y = e.clientY; p.at = now;
    sfx('stretch', mePos(0.3), { id: e.pointerId, amount, speed: Math.min(1, speed) });
  }
  function endPinch(e) {
    pinches.delete(e.pointerId); canvas.style.cursor = 'grab'; squish.release(e.pointerId); sfx('unstretch', mePos(0.3), { id: e.pointerId, sec: SQUISH.returnSec });
    if (nap.k <= 0.6 && !curStep && !queue.length) joyT = 1.6;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* もう、離れている */ }
  }
  function endAllPinches() { for (const id of [...pinches.keys()]) endPinch({ pointerId: id }); }
  function onDown(e) {
    if (audio) audio.unlock(); // 最初のクリックで、ブラウザが、音を出す許可を出す
    if (!interactive) return;
    if (startPinch(e)) { e.preventDefault(); return; } // v1.170: 雪だるまをつまむ指は、視点・ズームに使わない
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 取れなくても、動く */ }
    if (ptrs.size === 1) drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, moved: false };
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), fov: cam.fov }; if (drag) drag.moved = true; }
    e.preventDefault();
  }
  function onMove(e) {
    if (!interactive) return;
    if (pinches.has(e.pointerId)) { movePinch(e); return; }
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y) || 1; if (!cam.locked) cam.fov = clampN(pinch.fov * (pinch.d / d), FOV_RANGE[0], FOV_RANGE[1]); return; }
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly; drag.lx = e.clientX; drag.ly = e.clientY;
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) drag.moved = true;
      if (drag.moved && !cam.locked) { const k = 0.0042 * (cam.fov / 54); cam.yaw += dx * k; cam.pitch += dy * k; cam.tween = null; }
      if (opts.onHover) opts.onHover(null, 0, 0);
      return;
    }
    const now = performance.now(); if (now - lastHoverAt < 70) return; lastHoverAt = now;
    const p = pickAt(e.clientX, e.clientY); canvas.style.cursor = p && p.type !== 'snowman' ? 'pointer' : 'grab';
    if (opts.onHover) opts.onHover(labelOf(p), e.clientX, e.clientY);
  }
  function onUp(e) {
    if (pinches.has(e.pointerId)) { endPinch(e); return; }
    const was = drag && drag.id === e.pointerId ? drag : null;
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; if (ptrs.size === 0) drag = null; else if (drag && drag.id === e.pointerId) drag = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* もう、離れている */ }
    if (!interactive || !was || was.moved) return;
    const p = pickAt(e.clientX, e.clientY); if (p) api.act(p);
  }
  function onWheel(e) { if (!interactive || cam.locked) return; cam.fov = clampN(cam.fov * Math.exp(e.deltaY * 0.0012), FOV_RANGE[0], FOV_RANGE[1]); e.preventDefault(); }
  /** キー入力は、intro-layer.js が(ゲーム本編へ渡さずに)ここへ渡す。WASD/矢印で動く・Shiftで速く。 */
  function onKey(e, down) {
    if (!interactive) return; const tg = e.target; if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable)) return;
    const k = (e.key || '').toLowerCase(); if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { if (down) keysDown.add(k); else keysDown.delete(k); }
  }
  canvas.style.touchAction = 'none'; canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onUp);
  let tapAt = null; // v1.201: 本棚の模型をクリックすると、中の明かりがつく・消える
  canvas.addEventListener('pointerdown', (e) => { tapAt = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!tapAt || Math.hypot(e.clientX - tapAt[0], e.clientY - tapAt[1]) > 6 || !displays.length) return;
    const b = canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), camera);
    let o = ray.intersectObjects(displays, true)[0]; o = o && o.object;
    while (o && !o.userData.slot) o = o.parent; if (!o) return;
    const on = !litSlots.has(o.userData.slot); litSlots[on ? 'add' : 'delete'](o.userData.slot);
    o.userData.glass.emissive.setHex(on ? 0xffb347 : 0); o.userData.glass.opacity = on ? 0.95 : 0.45;
  });
  canvas.addEventListener('wheel', onWheel, { passive: false }); canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerleave', () => { if (opts.onHover) opts.onHover(null, 0, 0); });

  // ---- 行動(手順の実行) ----
  let lastEmote = null, gazeYaw = 0, autoIdle = 0, autoWait = 8 + rand() * 6, lastAuto = null, autoCount = 0; // v1.125
  function dozeLevel(s) { // 居眠りの、ようす(s=do の手順)。eyes=目の閉じ具合 / droop=首の落ち具合(5秒ごとに、ゆっくり落ちて、かくんと戻る) / wake=はっと起きる
    const rem = s.dur - s.k, a = clamp01(s.k / 2.5), eyes = Math.min(a, clamp01((rem - 0.4) / 0.6)), ph = (s.k % 5.2) / 5.2;
    const droop = ph < 0.78 ? smooth(ph / 0.78) : 1 - smooth((ph - 0.78) / 0.12);
    return { eyes, droop: rem < 1.2 ? 0 : droop * a, wake: rem < 1.2 && rem > 0.1 ? Math.sin(clamp01((1.2 - rem) / 1.0) * Math.PI) : 0 };
  }
  const world = { cupAt: 'desk', headset: 'desk', synthAt: 'wall', lampOn: false, film: Math.floor(rand() * FILM_COUNT), tvBlue: 0, game: 'platformer' }; // もの、いまの置き場所(計画の材料)
  const stateNow = () => ({ x: me.x, z: me.z, seat: me.seat, carry: me.carry, activity: me.activity, launched, cupAt: world.cupAt, headset: world.headset, synthAt: world.synthAt });
  const V3 = THREE.Vector3, Q4 = THREE.Quaternion, Y_UP = new THREE.Vector3(0, 1, 0);
  const modelX = () => new V3(Math.cos(me.yaw), 0, -Math.sin(me.yaw)); // 雪だるまの左手がわ(モデルの x+)の、世界での向き
  const fwdV = () => new V3(Math.sin(me.yaw), 0, Math.cos(me.yaw));
  const tgtV = (o) => new V3(o.x, o.y, o.z);
  const armFor = (target) => (new V3(target.x - me.x, 0, target.z - me.z).dot(modelX()) >= 0 ? 'L' : 'R'); // 目標に近い肩の側の腕
  const gripV = () => modelX().multiplyScalar(0.0875).add(new V3(0, 0.0625, 0)); // カップの、持つ位置(録画のワイプと同じ)
  const smooth = smoothstep;
  // ---- v1.121: ビデオテープ・コントローラ・ケトルベル(手に持つ物) ----
  const OBJ = { vhs: tape, pad: padA, kettle: kettle.group };
  const TAPE_COLS = [0xd8cfa0, 0xe8a0a0, 0xa0c8e8, 0xb8e0a0, 0xe8d070, 0xc8a0e0, 0xf0f0e8, 0xe0b080];
  const home = {}; // 取る前の、もとの置き場所(最初に取る時に、そのまま覚える)
  const homeOf = (what) => home[what] || (home[what] = grabPose(OBJ[what]));
  const pilePose = () => { const q0 = layout.byId.vhsPile.place; return { p: new V3(q0.x, 0.15, q0.z), q: new Q4(), sc: new V3(1, 1, 1) }; }; // v1.123: ビデオテープの山の置き場所について行く
  const sockScale = () => { snow.itemSocket.updateWorldMatrix(true, false); return new V3().setFromMatrixScale(snow.itemSocket.matrixWorld).x || 1; };
  const holdK = (what) => (what === 'kettle' ? 0.8 : 1) / sockScale(); // 手(右)の持ち物の、大きさ(世界の見かけが、同じになるように)
  const holdPose = (what) => { const k = holdK(what); return localPose(snow.itemSocket, new V3(0, 0.02, 0.08), Q0, new V3(k, k, k)); };
  const deckSlotW = () => tvStand.group.localToWorld(tvStand.slot.clone());
  const tvRy = () => layout.byId.tvStand.place.ry; // テレビ台の向き(置き場所について行く)
  const tvFwd = () => new V3(Math.sin(tvRy()), 0, Math.cos(tvRy())); // テレビ台の正面(世界)
  function placePose(s, u) { // 置く動き: テープは、差し込み口の手前まで運んでから、奥へ押し込む
    const what = s.what;
    if (what === 'vhs' && s.at === 'deck') { const slot = deckSlotW(), f = tvFwd(), q = new Q4().setFromEuler(new THREE.Euler(0, tvRy(), 0)); const pre = { p: slot.clone().addScaledVector(f, 0.16), q, sc: new V3(1, 1, 1) }, inn = { p: slot.clone().addScaledVector(f, -0.07), q, sc: new V3(1, 1, 1) }; return u < 0.55 ? mixPose(s.p0, pre, smooth(u / 0.55), 0.03) : mixPose(pre, inn, smooth((u - 0.55) / 0.45)); }
    if (what === 'vhs') return mixPose(s.p0, pilePose(), smooth(u), 0.05);
    return mixPose(s.p0, homeOf(what), smooth(u), 0.05);
  }
  const WK_PERIOD = 2.6; // ケトルベルを、1回、振る長さ(秒)
  const workoutPhase = () => ({ h: 0.5 - 0.5 * Math.cos(((t / WK_PERIOD) % 1) * Math.PI * 2) }); // 0=股の下 / 1=胸の高さ
  /** ものの、世界での姿勢を控え、別の姿勢へ動かす(持つ・置く・かぶる)ための道具 */
  function grabPose(obj) { obj.updateWorldMatrix(true, false); const p = new V3(), q = new Q4(), sc = new V3(); obj.matrixWorld.decompose(p, q, sc); return { p, q, sc }; }
  function setWorld(obj, pose) { if (obj.parent !== scene) scene.add(obj); obj.position.copy(pose.p); obj.quaternion.copy(pose.q); obj.scale.copy(pose.sc); }
  function mixPose(a, b, k, lift = 0) { const p = a.p.clone().lerp(b.p, k); p.y += lift * Math.sin(Math.PI * k); return { p, q: a.q.clone().slerp(b.q, k), sc: a.sc.clone().lerp(b.sc, k) }; }
  function localPose(parent, lp, lq, ls) { parent.updateWorldMatrix(true, false); const m = new THREE.Matrix4().compose(lp, lq, ls).premultiply(parent.matrixWorld); const p = new V3(), q = new Q4(), sc = new V3(); m.decompose(p, q, sc); return { p, q, sc }; }
  function putLocal(obj, parent, lp, lq, ls) { parent.add(obj); obj.position.copy(lp); obj.quaternion.copy(lq); obj.scale.copy(ls); }
  const Q0 = new Q4(), ONE = new V3(1, 1, 1);
  const synthHoldQ = new Q4().setFromEuler(new THREE.Euler(0.12, 0, 0)), synthHoldP = new V3(0, 0.62, 0.8);
  const synthFloorPose = () => ({ p: new V3(SPOTS.floor.synth.x, 0.0, SPOTS.floor.synth.z), q: new Q4(), sc: ONE.clone() }); // 床に寝かせる(鍵盤は上)
  const headPose = () => localPose(snow.headGroup, new V3(), Q0, ONE);
  const handPose = (hscale = 0.45) => localPose(snow.itemSocket, new V3(0, 0.02, 0.08), Q0, new V3(hscale, hscale, hscale));
  const cupRestPose = () => ({ p: CUP_REST.clone(), yaw: faceYaw }), tableCupPose = () => { const q = layout.byId.sideTable.place; return { p: new V3(q.x, 0.55, q.z), yaw: Math.PI / 2 + q.ry }; }; // v1.122: サイドテーブルの置き場所について行く
  const synthEnds = () => [bigSynth.group.localToWorld(new V3(0.42, 0.07, 0.05)), bigSynth.group.localToWorld(new V3(-0.42, 0.07, 0.05))];
  const cupHoldPos = () => { const f = fwdV(), mx = modelX(); return new V3(me.x + f.x * 0.55 + mx.x * 0.25, me.y + 0.78 - 0.23 * me.sitK, me.z + f.z * 0.55 + mx.z * 0.25); }; // 手に持った(飲まない時の)カップの位置
  const DUR = { cup: 0.6, headset: 0.7, synth: 1.9, book: 0.55, kb: 0.55, vhs: 0.7, pad: 0.7, kettle: 0.85 };

  function begin(step) {
    curStep = { ...step, k: 0 }; const s = curStep;
    switch (step.t) {
      case 'walk': s.pts = [{ x: me.x, z: me.z }, ...step.path]; s.seg = 1; s.sq = step.squeeze || null; break;
      case 'sit': { s.from = { x: me.x, z: me.z, yaw: me.yaw }; const S = SPOTS[step.seat]; s.to = { x: S.seat.x, z: S.seat.z, yaw: S.yaw, y: S.seatY }; s.dur = step.seat === 'floor' ? 1.3 : 1.15; if (step.seat === 'floor' && me.carry === 'synth') s.p0 = grabPose(bigSynth.group); break; }
      case 'stand': { const S = SPOTS[step.seat]; s.from = { x: me.x, z: me.z }; s.to = { ...(S.front || S.side) }; sfx('stand', mePos(0.8)); break; }
      case 'camera': cam.locked = true; cam.tween = null; tweenTo(step.view === 'monitor' ? deskView(WIPE_VIEWS.monitor) : DEFAULT_VIEW, 1.3); break;
      case 'do': me.activity = step.what; s.dur = step.what === 'pc' ? pcTotal(!launched) : (step.dur || 60); s.fresh = !launched; s.fired = false; if (step.what === 'pc') cam.locked = true; if (step.what === 'read') thirstT = 40 + rand() * 50; if (step.what === 'game') world.game = GAMES[Math.floor(rand() * GAMES.length)]; if (step.what === 'pcfeed') { screenState.mode = 'feed'; feedReset(); } if (step.what === 'pcchat') { screenState.mode = 'chat'; chatReset(); } if (step.what === 'doze') { screenState.mode = 'dim'; } break; // v1.125: パソコンの新しい画面・居眠り(画面が暗くなる)
      case 'reach': { s.dur = 0.9; if (step.target) { s.tv = tgtV(step.target); s.arm = armFor(s.tv); lastReachV = s.tv; } else { const nx = queue[0]; s.what = nx && nx.t === 'pick' ? nx.what : 'book'; s.shelf = nx && nx.shelf; } break; }
      case 'pick': { s.dur = DUR[step.what] || 0.55; s.done = false; if (step.what === 'synth') s.p0 = grabPose(bigSynth.group); if (step.what === 'headset') s.p0 = grabPose(headset.group);
        if (OBJ[step.what]) { if (step.what === 'vhs') { tapeObj.labelMat.color.setHex(TAPE_COLS[Math.floor(rand() * TAPE_COLS.length)]); tape.visible = true; setWorld(tape, pilePose()); } else homeOf(step.what); s.p0 = grabPose(OBJ[step.what]); } break; }
      case 'place': { s.dur = step.what === 'synth' ? 1.8 : (step.what === 'vhs' && step.at === 'deck') ? 1.7 : 0.8; s.done = false; if (OBJ[step.what]) s.p0 = grabPose(OBJ[step.what]); if (step.what === 'synth') s.p0 = grabPose(bigSynth.group); if (step.what === 'headset') s.p0 = grabPose(headset.group); if (step.what === 'cup') { s.p0 = grabPose(cup.root); s.spot = step.at === 'desk' ? cupRestPose() : tableCupPose(); } break; }
      case 'equip': { s.dur = 1.3; s.p0 = grabPose(headset.group); if (!step.on) { setWorld(headset.group, s.p0); } break; }
      case 'toggle': s.dur = 0.8; s.done = false; break;
      case 'switchRadio': s.dur = 1.1; s.done = false; break; // v1.147
      // (do の、takeKit / putKit は、s.done を使う: 下の do の開始で、false にする)
      case 'repair': s.dur = 0.6; s.done = false; break; // v1.147
      default: break;
    }
  }
  function finish() { curStep = null; }
  function setQueue(steps) { queue = steps.slice(); curStep = null; me.walking = false; if (queue.some((q) => q.t === 'stand' || q.t === 'walk')) { if (me.activity === 'pc' || me.activity === 'pcgame') pcReset(); me.activity = 'idle'; } } // 立つ・歩く手順があれば、いまの活動(読む・弾く・パソコン)は、終わり
  function stepDone() { return curStep === null; }

  function reachTarget(step) { // 本棚・キーボードへ手を伸ばす先(世界の点)
    if (step.what === 'kb') return kbHomeWorld.clone().add(new V3(0, 0.2, -0.05));
    const f = fwdV(), sR = modelX().multiplyScalar(-1); // 前と、右手のがわ
    return new V3(me.x + f.x * 0.64 + sR.x * 0.34, 1.1 + 0.12 * Math.sin(me.x * 1.7 + me.z), me.z + f.z * 0.64 + sR.z * 0.34); // 肩のすぐ前(腕が伸びすぎない近さ)
  }
  function runStep(dt) {
    const s = curStep; if (!s) return;
    s.k += dt; const u = s.dur ? clamp01(s.k / s.dur) : 0;
    switch (s.t) {
      case 'walk': {
        const target = s.pts[s.seg]; if (!target) { me.walking = false; return finish(); }
        const dx = target.x - me.x, dz = target.z - me.z, d = Math.hypot(dx, dz);
        const want = d > 0.02 ? Math.atan2(dx, dz) : me.yaw, diff = angleDiff(me.yaw, want);
        me.yaw += clampN(diff, -7 * dt, 7 * dt);
        if (Math.abs(diff) > 0.7) { me.walking = false; return; } // 向きが合うまでは、その場で回る
        const squeezing = !!(s.sq && s.sq[s.seg - 1]); // v1.127.2: 家具の間の狭い所は、お腹を引っ込めて、ゆっくり
        const spd = (me.carry === 'synth' ? WALK_HEAVY : WALK_SPEED) * (squeezing ? 0.55 : 1); // 14.2kgのシンセを抱えている間は、ゆっくり
        me.walking = true; const step = Math.min(d, spd * dt); me.x += (dx / (d || 1)) * step; me.z += (dz / (d || 1)) * step;
        strideAcc += step; if (strideAcc >= (me.carry === 'synth' ? 0.95 : 0.62)) { strideAcc = 0; sfx('step', { x: me.x, y: 0.05, z: me.z }, { heavy: me.carry === 'synth' }); } // 一歩ごとの足音(床の木)。重いシンセを抱えている時は、重い足音
        if (d - step < 0.03) { s.seg++; if (s.seg >= s.pts.length) { me.walking = false; finish(); } }
        break;
      }
      case 'face': { me.yaw += clampN(angleDiff(me.yaw, s.yaw), -5 * dt, 5 * dt); if (Math.abs(angleDiff(me.yaw, s.yaw)) < 0.03 && s.k > 0.15) finish(); break; }
      case 'reach': { if (s.tv) armTgt[s.arm] = s.tv; else armTgt.R = reachTarget(s); if (s.k >= s.dur) finish(); break; }
      case 'pick': {
        const what = s.what;
        if (what === 'kb') armTgt.L = armTgt.R = kbHomeWorld.clone().add(new V3(0, 0.2, -0.05));
        else if (what === 'book' && isCouch(s.from)) { const bt = SPOTS[s.from].bookTarget, tv = new V3(bt.x, bt.y, bt.z); armTgt[armFor(tv)] = tv; }
        else if (what === 'book') armTgt.R = reachTarget({ what: 'book', shelf: s.shelf });
        else if (what === 'cup') { const sp = s.from === 'table' ? tableCupPose() : cupRestPose(); armTgt.L = sp.p.clone().add(gripV()); }
        else if (what === 'headset') armTgt.R = s.p0.p.clone();
        if (what === 'synth') { // ゆっくり持ち上げて、体の前へ(重そうに)
          const hold = localPose(snow.group, synthHoldP, synthHoldQ, ONE); setWorld(bigSynth.group, mixPose(s.p0, hold, smooth(u), 0.08)); const [a, b] = synthEnds(); armTgt.L = a; armTgt.R = b;
          if (u >= 1 && !s.done) { s.done = true; putLocal(bigSynth.group, snow.group, synthHoldP.clone(), synthHoldQ.clone(), ONE.clone()); me.carry = 'synth'; world.synthAt = 'hand'; sfx('thud', mePos(0.7), { heavy: false }); }
        } else if (what === 'headset') { setWorld(headset.group, mixPose(s.p0, handPose(), smooth(u))); if (u >= 1 && !s.done) { s.done = true; me.carry = 'headset'; world.headset = 'hand'; const hp = handPose(); putLocal(headset.group, snow.itemSocket, new V3(0, 0.02, 0.08), Q0.clone(), hp.sc.clone().divideScalar(1)); headset.group.scale.setScalar(0.45); } }
        else if (OBJ[what]) { // v1.121: ビデオテープ・コントローラ・ケトルベルを、手へ持ち上げる
          setWorld(OBJ[what], mixPose(s.p0, holdPose(what), smooth(u), 0.05));
          if (u >= 1 && !s.done) { s.done = true; me.carry = what; const k = holdK(what); putLocal(OBJ[what], snow.itemSocket, new V3(0, 0.02, 0.08), Q0.clone(), new V3(k, k, k)); if (what === 'kettle') OBJ[what].rotation.set(0, 0, 0); sfx(what === 'kettle' ? 'thud' : 'headset', mePos(0.7), { heavy: what === 'kettle' }); }
        }
        else if (u > 0.5 && !s.done) {
          s.done = true; me.carry = what;
          if (what === 'book') { if (!s.keep) bookObj.randomize(rand); bookObj.setOpen(false); book.visible = true; } // 別の本を取るたびに、色と大きさを変える。読みかけの本を取り直す時は、同じ本
          if (what === 'cup') { world.cupAt = 'hand'; sfx('clink', cup.root.position, null); } else sfx('thud', mePos(0.7), { heavy: false });
        }
        if (s.k >= s.dur) { if (!s.done) { s.done = true; me.carry = what; } finish(); }
        break;
      }
      case 'sit': {
        const k = smooth(s.k / s.dur), T = s.to, F = s.from;
        me.x = lerp(F.x, T.x, k); me.z = lerp(F.z, T.z, k); me.yaw = lerpAngle(F.yaw, T.yaw, k); me.sitK = k; me.y = T.y * k; me.walking = false;
        if (!s.sfxd && s.k > s.dur * 0.72) { s.sfxd = true; sfx(s.seat === 'floor' && s.p0 ? 'thud' : 'sit', mePos(0.2), { heavy: true }); } // 座った音(床にシンセを置く時は、ドスン)
        if (s.p0) { const tgt = synthFloorPose(); setWorld(bigSynth.group, mixPose(s.p0, tgt, k, 0.12)); const [a, b] = synthEnds(); armTgt.L = a; armTgt.R = b; } // 抱えていたシンセを、床へ寝かせる
        if (s.k >= s.dur) { me.seat = s.seat; me.sitK = 1; me.y = T.y; me.x = T.x; me.z = T.z; me.yaw = T.yaw; if (s.p0) { setWorld(bigSynth.group, synthFloorPose()); me.carry = null; world.synthAt = 'floor'; } finish(); }
        break;
      }
      case 'stand': {
        const k = smooth(s.k / 0.95), F = s.from, T = s.to, S = SPOTS[s.seat];
        me.x = lerp(F.x, T.x, k); me.z = lerp(F.z, T.z, k); me.sitK = 1 - k; me.y = S.seatY * (1 - k);
        if (s.k >= 0.95) { me.seat = null; me.sitK = 0; me.y = 0; me.x = T.x; me.z = T.z; finish(); }
        break;
      }
      case 'place': {
        const what = s.what;
        if (what === 'kb') armTgt.L = armTgt.R = kbHomeWorld.clone().add(new V3(0, 0.2, -0.05));
        else if (what === 'book' && isCouch(s.at)) { const sp = SPOTS[s.at], br = sp.bookRest, fdx = sp.front.x - sp.seat.x, fdz = sp.front.z - sp.seat.z, fl = Math.hypot(fdx, fdz) || 1, tv = new V3(br.x + (fdx / fl) * 0.3, br.y + 0.15, br.z + (fdz / fl) * 0.3); armTgt[armFor(tv)] = tv; } // 本を置く場所の、少し手前
        else if (what === 'book' && s.at === 'shelf') armTgt.R = reachTarget({ what: 'book', shelf: s.shelf });
        else if (what === 'cup') armTgt.L = lerpV(s.p0.p, s.spot.p, smooth(u), 0.04).add(gripV());
        else if (what === 'headset') armTgt.R = s.target ? tgtV(s.target) : headsetRest.p.clone();
        if (what === 'cup') { const p = lerpV(s.p0.p, s.spot.p, smooth(u), 0.05); cup.root.position.copy(p); cup.root.rotation.y = lerpAngle(me.yaw, s.spot.yaw, smooth(u)); }
        if (what === 'synth') { const home = localPose(synthHome.parent, synthHome.pos, new Q4().setFromEuler(synthHome.rot), synthHome.scale); setWorld(bigSynth.group, mixPose(s.p0, home, smooth(u), 0.05)); const [a, b] = synthEnds(); armTgt.L = a; armTgt.R = b; }
        if (what === 'headset') setWorld(headset.group, mixPose(s.p0, headsetRest, smooth(u), 0.06));
        if (OBJ[what]) { const pose = placePose(s, u); setWorld(OBJ[what], pose); const tp = pose.p.clone(); armTgt[armFor(tp)] = tp; } // 物を運びながら、手も、ついていく
        if (u >= 1 && !s.done) {
          s.done = true;
          if (what === 'kb') { kbHome.parent.add(kbObj); kbObj.position.copy(kbHome.pos); kbObj.rotation.copy(kbHome.rot); kbObj.scale.copy(kbHome.scale); }
          else if (what === 'book' && s.at === 'shelf') { book.visible = false; bookObj.setOpen(false); } // 本棚へ戻した
          else if (what === 'book') { scene.add(book); bookObj.setOpen(false); { const br = SPOTS[s.at].bookRest, sry = layout.byId[s.at].place.ry, jit = (rand() - 0.5) * 0.3, ax = Math.sin(sry - Math.PI / 2), az = Math.cos(sry - Math.PI / 2); book.position.set(br.x + ax * jit, br.y, br.z + az * jit); book.rotation.set(0, 0.6 + rand() * 0.5 + (sry - Math.PI / 2), 0); } book.scale.setScalar(1); book.visible = true; } // v1.122: 本の置き場所は、ソファの置き場所について行く(ソファの幅の向きに、ばらつかせる)
          else if (what === 'cup') { world.cupAt = s.at; cup.root.position.copy(s.spot.p); cup.root.rotation.y = s.spot.yaw; }
          else if (what === 'synth') { synthHome.parent.add(bigSynth.group); bigSynth.group.position.copy(synthHome.pos); bigSynth.group.rotation.copy(synthHome.rot); bigSynth.group.scale.copy(synthHome.scale); world.synthAt = 'wall'; }
          else if (what === 'headset') { scene.add(headset.group); headset.group.position.copy(headsetRest.p); headset.group.quaternion.copy(headsetRest.q); headset.group.scale.copy(headsetRest.sc); world.headset = 'desk'; }
          else if (OBJ[what]) {
            if (what === 'vhs') { tape.visible = false; if (s.at === 'deck') { world.film = (world.film + 1 + Math.floor(rand() * (FILM_COUNT - 1))) % FILM_COUNT; world.tvBlue = 2.0; sfx('vhs', deckSlotW()); s.sfxDone = true; } } // テープを入れると、青い画面(▶ PLAY)のあと、別の映画
            else setWorld(OBJ[what], homeOf(what));
          }
          if (!s.sfxDone) sfx(what === 'cup' ? 'clink' : what === 'headset' ? 'headset' : what === 'book' ? 'stand' : 'thud', what === 'cup' ? cup.root.position : mePos(0.5), { heavy: what === 'synth' || what === 'kettle' });
          me.carry = null;
        }
        if (s.k >= s.dur) finish(); break;
      }
      case 'equip': { // ヘッドセットを、両手で、頭にかける(外す)
        const hp = new V3(); snow.headGroup.getWorldPosition(hp); const mx = modelX(); armTgt.L = hp.clone().addScaledVector(mx, 0.5); armTgt.R = hp.clone().addScaledVector(mx, -0.5);
        if (s.on) { setWorld(headset.group, mixPose(s.p0, headPose(), smooth(u))); }
        else { setWorld(headset.group, mixPose(s.p0, handPose(), smooth(u))); }
        if (u >= 1 && !s.done) { s.done = true; sfx('headset', mePos(1.4)); if (s.on) { putLocal(headset.group, snow.headGroup, new V3(), Q0.clone(), ONE.clone()); world.headset = 'head'; me.carry = null; } else { putLocal(headset.group, snow.itemSocket, new V3(0, 0.02, 0.08), Q0.clone(), new V3(0.45, 0.45, 0.45)); world.headset = 'hand'; me.carry = 'headset'; } }
        if (s.k >= s.dur) finish(); break;
      }
      case 'toggle': { armTgt[armFor(tgtV(SPOTS.lamp.target))] = tgtV(SPOTS.lamp.target); if (u > 0.5 && !s.done) { s.done = true; lamp.setOn(!lamp.isOn()); world.lampOn = lamp.isOn(); sfx('lamp', tgtV(SPOTS.lamp.target), { on: lamp.isOn() }); } if (s.k >= s.dur) finish(); break; }
      case 'switchRadio': { // v1.147: ラジオの音量つまみを回して、スイッチを入れる(入っていれば、切る)。壊れている間は、光らず、鳴らない
        const kp = radio.group.localToWorld(radio.knobTarget.clone()); armTgt[armFor(kp)] = kp;
        if (u > 0.5 && !s.done) {
          s.done = true;
          if (isBroken(layout, 'radio')) { radioOn = !radioOn; radio.setKnob(radioOn); radio.setLit(false); sfx('lamp', kp, { on: radioOn }); if (radioOn) notice('radioBroken'); } // 壊れている: つまみだけ回る。光らず、鳴らない
          else { // 直っている: スイッチを入れると、光って、音楽が流れる(もう一度で、止まる)。音は、ゲーム(main game)へ移っても、ドールハウスから漏れて、鳴り続ける(room-radio.js)
            radioOn = !radioAudio.isOn(); radio.setKnob(radioOn); radio.setLit(radioOn); sfx('lamp', kp, { on: radioOn });
            if (radioOn) { radioPending = true; radioAudio.start().then((okk) => { radioPending = false; if (!okk) { radioOn = false; radio.setKnob(false); radio.setLit(false); notice('radioFailed'); } }); } else radioAudio.stop();
            if (opts.onRadio) { try { opts.onRadio(radioOn); } catch (e) { /* 続ける */ } }
          }
        }
        if (s.k >= s.dur) finish(); break;
      }
      case 'repair': { // v1.147: 直せたら、直った印を付けて、保存する。直せなければ、「修理できませんでした」
        if (u > 0.5 && !s.done) {
          s.done = true; spark.visible = false;
          if (s.ok) {
            layout.props = { ...(layout.props || {}), [s.id]: { ...((layout.props || {})[s.id] || {}), repaired: true } };
            sfx('lamp', lastReachV || mePos(0.8), { on: true }); if (opts.onRepair) { try { opts.onRepair(s.id); } catch (e) { /* 保存できなくても、続ける */ } }
            notice('repairDone', { n: (labels() || {})['name_' + s.id] || '' });
          } else notice('repairFail', { n: (labels() || {})['name_' + s.id] || '' });
        }
        if (s.k >= s.dur) finish(); break;
      }
      case 'camera': { if (!cam.tween) finish(); break; }
      case 'do': {
        if (s.what === 'solder' && lastReachV) { // v1.149: 右手に持ったはんだごての先を、家電へ当てて、直す(近づく → 当てて、細かく動かす(火花・先の光)→ 離す)
          const u2 = clampN(s.k / s.dur, 0, 1), near = smooth(clampN(u2 / 0.14, 0, 1)) * (1 - smooth(clampN((u2 - 0.9) / 0.1, 0, 1))), working = u2 > 0.16 && u2 < 0.88;
          const T = lastReachV, dir = new V3(T.x - me.x, (T.y - (me.y + 1.0)) * 0.5, T.z - me.z).normalize(), side = new V3(-dir.z, 0, dir.x);
          const wob = working ? 1 : 0, jx = Math.sin(s.k * 9.3) * 0.012 * wob, jy = Math.sin(s.k * 7.1 + 1) * 0.008 * wob;
          const back = 0.17 + 0.3 * (1 - near); // こての長さ(握りから先まで) + 離れている時の間合い
          armTgt.R = new V3(T.x - dir.x * back + side.x * (jx + 0.06 * (1 - near)), T.y - dir.y * back + jy + 0.1 * (1 - near), T.z - dir.z * back + side.z * (jx + 0.06 * (1 - near)));
          ironAim = T.clone(); me.activity = 'solder';
          spark.visible = working; if (working) { spark.position.copy(T); spark.material.opacity = 0.5 + 0.5 * Math.abs(Math.sin(s.k * 23 + Math.sin(s.k * 7))); spark.scale.setScalar(0.7 + 0.6 * Math.abs(Math.sin(s.k * 31))); }
          tipGlow.material.opacity = 0.35 + 0.35 * near + (working ? 0.25 * Math.abs(Math.sin(s.k * 5)) : 0);
          if (s.k >= s.dur) { spark.visible = false; ironAim = null; me.activity = 'idle'; finish(); } break;
        }
        if ((s.what === 'takeKit' || s.what === 'putKit') && lastReachV) { // v1.149: 収納箱から、はんだごてを、右手に取る / 箱へ、戻す
          armTgt.R = lastReachV; if (s.k > s.dur * 0.5 && !s.done) { s.done = true; if (s.what === 'takeKit') { ironHeld = true; scene.add(kit.iron); tipGlow.material.opacity = 0.2; sfx('headset', lastReachV, {}); } else { dropIron(); sfx('thud', lastReachV, { heavy: false }); } }
          if (s.k >= s.dur) { me.activity = 'idle'; finish(); } break; }
        if (s.what === 'pc') {
          const seq = pcSequence(s.k, s.fresh); screenState.seq = seq; screenState.mode = seq.stage === 'game' ? 'game' : 'pc';
          if (seq.done && !s.fired) { s.fired = true; launched = true; screenState.mode = 'game'; me.activity = 'pcgame'; cam.locked = false; if (opts.onLaunch) opts.onLaunch(); finish(); }
        } else if (s.k >= s.dur) { me.activity = 'idle'; finish(); }
        break;
      }
      default: finish();
    }
  }
  const lerpV = (a, b, k, lift = 0) => { const p = a.clone().lerp(b, k); p.y += lift * Math.sin(Math.PI * k); return p; };
  // ---- v1.127: 自律行動の安全網 ----
  //   どんな家具の配置・大きさ・行動でも、雪だるまが、エラーで止まらないように。実行中の失敗(例外・詰まり・時間切れ)は、行動を中断して、落ち着いた状態(ソファ、無ければパソコンの前)へ戻る。
  //   家具が動いた・外れた時は、applyLayout が、いつも、行動をやめて、元へ戻す(resetRuntime)ので、実行中の行動が、無くなった家具を、使い続けることは、ない。
  const walkWatch = createWalkWatch(); let watchStep = null, watchSeg = -1;
  const safety = { recovers: 0, last: null };
  function recover(reason) {
    safety.recovers++; safety.last = { reason: String(reason && reason.message ? reason.message : reason), step: curStep ? curStep.t : null, at: t };
    try { console.warn('[intro-room] 行動を中断して、落ち着きます:', safety.last.reason, safety.last.step); } catch (e) { /* 報告できなくても、よい */ }
    try { resetRuntime(); } catch (e) { queue = []; cur = null; curStep = null; pending = null; me.walking = false; me.activity = 'idle'; }
    autoIdle = 0; autoWait = 3 + rand() * 3; walkWatch.resetAll(); watchStep = null;
  }
  function guardedRun(dt) {
    const s = curStep; if (!s) return;
    runStep(dt);
    if (!curStep || curStep !== s) return; // 手順が、終わった
    if (s.k > stepLimit(s)) return recover('timeout:' + s.t);
    if (s.t === 'walk') { // 歩いているのに、行き先に、近づかない(家具・角に、引っかかった)
      if (watchStep !== s) { watchStep = s; watchSeg = -1; walkWatch.resetAll(); }
      if (watchSeg !== s.seg) { watchSeg = s.seg; walkWatch.reset(); }
      const tg = s.pts[s.seg]; if (tg && walkWatch.update(dt, Math.hypot(tg.x - me.x, tg.z - me.z)) === 'stuck') recover('stuck');
    }
  }
  function advance(dt) {
    try {
      if (!curStep && pending) { const a = pending; pending = null; setQueue(planAction(a, stateNow(), rand, layout)); }
      if (!curStep && queue.length && nap.p <= 0) begin(queue.shift()); // v1.167: 寝ていたら、起き上がってから
      if (curStep) guardedRun(dt);
      if (!curStep && queue.length) begin(queue.shift()); // 手順の切れ目で、動きが止まらないように
    } catch (e) { recover(e); }
  }

  // ---- パソコンの画面 ----
  const screenState = { mode: launched ? 'game' : 'desk', seq: null, gameFrame: null, cursor: { x: 80, y: 46 }, click: 0 };
  const FONT = '"Hiragino Sans","Noto Sans JP","Yu Gothic",sans-serif';
  function drawDesk(c) { const g = c.createLinearGradient(0, 0, 160, 90); g.addColorStop(0, '#1b2740'); g.addColorStop(1, '#2d3e66'); c.fillStyle = g; c.fillRect(0, 0, 160, 90);
    c.fillStyle = 'rgba(255,255,255,0.14)'; for (let i = 0; i < 3; i++) { c.fillRect(8, 8 + i * 17, 11, 11); } c.fillStyle = '#10151f'; c.fillRect(0, 82, 160, 8); c.fillStyle = '#7fb4ff'; c.fillRect(3, 84, 6, 4); }
  function drawPage(c, a = 1) { // ゲームの起動画面(ゲームのサイトの、見た目)
    const g = c.createLinearGradient(0, 0, 0, 90); g.addColorStop(0, '#08102a'); g.addColorStop(1, '#27346b'); c.globalAlpha = a; c.fillStyle = g; c.fillRect(0, 0, 160, 90);
    c.fillStyle = '#fff6c8'; for (const [x, y] of [[12, 10], [30, 24], [128, 8], [110, 30], [20, 52], [144, 50], [70, 8], [150, 24], [48, 14], [100, 14]]) c.fillRect(x, y, 2, 2);
    c.fillStyle = '#fff3b0'; c.beginPath(); c.arc(128, 22, 8, 0, Math.PI * 2); c.fill(); c.fillStyle = '#1a2552'; c.beginPath(); c.arc(131, 20, 7.2, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#eef3ff'; c.beginPath(); c.arc(14, 88, 22, 0, Math.PI * 2); c.arc(54, 92, 26, 0, Math.PI * 2); c.arc(110, 90, 24, 0, Math.PI * 2); c.arc(150, 88, 20, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fafaf8'; c.beginPath(); c.arc(80, 70, 11, 0, Math.PI * 2); c.fill(); c.beginPath(); c.arc(80, 55, 8, 0, Math.PI * 2); c.fill(); c.fillStyle = '#1a1612'; c.fillRect(74, 41, 12, 9); c.fillRect(72, 49, 16, 2); c.fillStyle = '#b03030'; c.fillRect(74, 47, 12, 2);
    c.fillStyle = '#e8700a'; c.fillRect(81, 55, 6, 1); c.fillStyle = '#2c2822'; c.fillRect(77, 53, 1.5, 1.5); c.fillRect(82, 53, 1.5, 1.5);
    c.fillStyle = '#ffffff'; c.font = `bold 13px ${FONT}`; c.textAlign = 'center'; c.fillText(opts.title || '星の雪だるま', 80, 30); c.font = `7px ${FONT}`; c.fillStyle = '#c9d6ff'; c.fillText(opts.titleEn || 'The Snowman of the Stars', 80, 40); c.globalAlpha = 1; }
  function drawBrowser(c, seq) {
    drawDesk(c); const k = easeInOutCubic(seq.open), w = lerp(40, 150, k), h = lerp(24, 80, k), x = 80 - w / 2, y = 44 - h / 2;
    c.fillStyle = '#e9edf5'; c.fillRect(x, y, w, h); c.fillStyle = '#39445f'; c.fillRect(x, y, w, 7); c.fillStyle = '#ff6b6b'; c.fillRect(x + 3, y + 2.5, 2, 2); c.fillStyle = '#ffd166'; c.fillRect(x + 7, y + 2.5, 2, 2); c.fillStyle = '#7ddc8a'; c.fillRect(x + 11, y + 2.5, 2, 2);
    if (seq.open < 0.85) return;
    const url = 'snowman-of-the-stars'; c.fillStyle = '#ffffff'; c.fillRect(x + 4, y + 9, w - 8, 8); c.strokeStyle = '#9aa6c0'; c.lineWidth = 0.6; c.strokeRect(x + 4, y + 9, w - 8, 8);
    const n = Math.floor(seq.typed * url.length); c.fillStyle = '#1c2438'; c.font = `6px ${FONT}`; c.textAlign = 'left'; c.fillText(url.slice(0, n) + (seq.stage === 'type' && Math.floor(t * 4) % 2 ? '|' : ''), x + 7, y + 15);
    if (seq.enter) { c.fillStyle = '#7fe8ff'; c.fillRect(x + w - 16, y + 10, 10, 6); c.fillStyle = '#10151f'; c.fillText('Enter', x + w - 15, y + 15); }
    if (seq.stage === 'load') { c.fillStyle = '#d5dbea'; c.fillRect(x + 4, y + 22, w - 8, h - 26); c.fillStyle = '#7fb4ff'; c.fillRect(x + 4, y + 18, (w - 8) * seq.load, 2); }
    if (seq.stage === 'page') { c.save(); c.beginPath(); c.rect(x + 4, y + 18, w - 8, h - 22); c.clip(); c.translate(x + 4 - 80 * (1 - 1) + 0, y + 18); c.scale((w - 8) / 160, (h - 22) / 90); drawPage(c, seq.page); c.restore(); }
  }
  function drawCursor(c, x, y, click) { x = Math.round(x); y = Math.round(y);
    if (click > 0.02) { c.strokeStyle = `rgba(255,255,255,${click})`; c.lineWidth = 1; c.beginPath(); c.arc(x, y, 3 + (1 - click) * 7, 0, Math.PI * 2); c.stroke(); }
    c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 10); c.lineTo(x + 2.6, y + 7.6); c.lineTo(x + 4.6, y + 12); c.lineTo(x + 6.4, y + 11.2); c.lineTo(x + 4.4, y + 6.9); c.lineTo(x + 7.6, y + 6.9); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 1; c.strokeStyle = '#000'; c.stroke(); }
  // ---- v1.125: パソコンの新しい画面(ショート動画・AIチャット・暗い画面)。160×90 の小さな画面に、絵だけで描く ----
  const feedSt = { seed: 1, prev: 1, swipeT: 1, likeT: 0, prog: 0, swipes: 0 };
  function feedReset() { feedSt.seed = feedSt.prev = 1 + Math.floor(rand() * 1e6); feedSt.swipeT = 1; feedSt.likeT = 0; feedSt.prog = 0; }
  function feedSwipe() { feedSt.prev = feedSt.seed; feedSt.seed = 1 + Math.floor(rand() * 1e6); feedSt.swipeT = 0; feedSt.prog = 0; feedSt.swipes++; if (rand() < 0.4) feedSt.likeT = 1; if (rand() < 0.3) joyT = Math.max(joyT, 1.0); } // 次の動画へ(ときどき、ハート・笑う)
  const hsl = (h, sat, l) => `hsl(${Math.round(h) % 360},${sat}%,${l}%)`;
  function drawClip(c, seed, ox, oy) { // 縦長の動画1枚(44×80): 空の色・太陽(月)・丘
    const h = (seed * 137) % 360, w = 44, ht = 80, g = c.createLinearGradient(0, oy, 0, oy + ht); g.addColorStop(0, hsl(h, 65, 58)); g.addColorStop(1, hsl(h + 50, 70, 30)); c.fillStyle = g; c.fillRect(ox, oy, w, ht);
    c.fillStyle = 'rgba(255,248,210,0.9)'; c.beginPath(); c.arc(ox + 10 + (seed % 7) * 4, oy + 14 + (seed % 5) * 4, 5 + (seed % 3), 0, Math.PI * 2); c.fill();
    c.fillStyle = hsl(h + 120, 40, 22); c.beginPath(); c.ellipse(ox + 12, oy + ht - 4, 30, 16, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = hsl(h + 160, 45, 17); c.beginPath(); c.ellipse(ox + 38, oy + ht - 2, 26, 12, 0, 0, Math.PI * 2); c.fill();
  }
  function drawFeed(c, dt) {
    const f = feedSt; f.swipeT = Math.min(1, f.swipeT + dt * 3.2); f.likeT = Math.max(0, f.likeT - dt * 1.6); f.prog = (f.prog + dt / 7) % 1;
    c.fillStyle = '#0b0d12'; c.fillRect(0, 0, 160, 90);
    c.fillStyle = 'rgba(255,255,255,0.07)'; for (let i = 0; i < 4; i++) c.fillRect(6, 10 + i * 14, 34, 9); for (let i = 0; i < 5; i++) c.fillRect(118, 10 + i * 13, 36, 8); // 左のメニューと、右のコメント欄(うすく)
    const e = easeInOutCubic(f.swipeT), x = 58; c.save(); c.beginPath(); c.rect(x, 5, 44, 80); c.clip(); drawClip(c, f.prev, x, 5 - e * 80); drawClip(c, f.seed, x, 5 + (1 - e) * 80); c.restore();
    c.fillStyle = 'rgba(255,255,255,0.85)'; c.fillRect(x + 4, 70, 22, 2); c.fillStyle = 'rgba(255,255,255,0.55)'; c.fillRect(x + 4, 75, 30, 2); // 字幕の線
    const hx = x + 37, pop = f.likeT > 0 ? 1 + 0.5 * Math.sin(Math.min(1, (1 - f.likeT) * 2) * Math.PI) : 1; // 右がわ: ハート・コメント・共有
    c.fillStyle = f.likeT > 0 ? '#ff4d6d' : 'rgba(255,255,255,0.85)'; c.beginPath(); c.arc(hx - 1.7 * pop, 50, 2.2 * pop, 0, Math.PI * 2); c.arc(hx + 1.7 * pop, 50, 2.2 * pop, 0, Math.PI * 2); c.fill(); c.beginPath(); c.moveTo(hx - 3.7 * pop, 51); c.lineTo(hx + 3.7 * pop, 51); c.lineTo(hx, 56.5 * (0.9 + 0.1 * pop)); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.85)'; c.fillRect(hx - 3, 61, 6, 4.5); c.beginPath(); c.moveTo(hx - 2, 65); c.lineTo(hx - 3.4, 67.4); c.lineTo(hx, 65); c.fill(); c.beginPath(); c.moveTo(hx - 3, 74); c.lineTo(hx + 3.4, 71); c.lineTo(hx + 3.4, 77); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.3)'; c.fillRect(x, 84, 44, 1); c.fillStyle = '#ffffff'; c.fillRect(x, 84, 44 * f.prog, 1); // 進み具合
  }
  const chatSt = { phase: 'ask', t: 0, items: [], typing: true, replies: 0, askW: 30, lines: 3, reply: [], shown: 0 };
  function chatReset() { Object.assign(chatSt, { phase: 'ask', t: 0, items: [], typing: true, replies: 0, askW: 24 + Math.floor(rand() * 44), lines: 2 + Math.floor(rand() * 3), reply: [], shown: 0 }); }
  function chatStep(dt) { // 質問を打つ(3秒)→ 送る → 考える(…)→ 返事が1行ずつ出る → 読む(2.6秒)→ また質問
    const s = chatSt; s.t += dt;
    if (s.phase === 'ask' && s.t >= 3.0) { s.items.push({ who: 'u', w: s.askW > 50 ? [s.askW, s.askW - 22] : [s.askW] }); s.phase = 'think'; s.t = 0; s.typing = false; }
    else if (s.phase === 'think' && s.t >= 1.5) { s.phase = 'reply'; s.t = 0; s.shown = 0; s.reply = Array.from({ length: s.lines }, () => 40 + Math.floor(rand() * 56)); }
    else if (s.phase === 'reply') { s.shown = Math.min(s.reply.length, Math.floor(s.t / 0.7) + 1); if (s.t >= s.reply.length * 0.7 + 0.6) { s.items.push({ who: 'a', w: s.reply.slice() }); s.replies++; s.phase = 'read'; s.t = 0; } }
    else if (s.phase === 'read' && s.t >= 2.6) { s.phase = 'ask'; s.t = 0; s.typing = true; s.askW = 24 + Math.floor(rand() * 44); s.lines = 2 + Math.floor(rand() * 3); while (s.items.length > 4) s.items.shift(); }
  }
  function drawChat(c, dt) {
    chatStep(dt); const s = chatSt;
    c.fillStyle = '#14171f'; c.fillRect(0, 0, 160, 90); c.fillStyle = '#1e2330'; c.fillRect(0, 0, 160, 9); c.fillStyle = '#7fb4ff'; c.beginPath(); c.arc(8, 4.5, 2.6, 0, Math.PI * 2); c.fill(); c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillRect(14, 3.2, 26, 2.4);
    const bubbles = s.items.map((it) => ({ who: it.who, w: it.w }));
    if (s.phase === 'think') bubbles.push({ who: 'a', dots: true, w: [14] }); else if (s.phase === 'reply') bubbles.push({ who: 'a', w: s.reply.slice(0, s.shown) });
    const hOf = (b) => 4 + b.w.length * 4.4 + 2; let total = 0; for (const b of bubbles) total += hOf(b) + 2; let y = Math.min(13, 72 - total);
    for (const b of bubbles) {
      const mw = Math.max(...b.w), w = Math.min(112, mw) + 8, h = hOf(b) - 2, x = b.who === 'u' ? 152 - w : 8;
      c.fillStyle = b.who === 'u' ? '#3b7bf6' : '#2a2f3d'; c.fillRect(x, y, w, h);
      if (b.dots) { for (let i = 0; i < 3; i++) { c.fillStyle = `rgba(255,255,255,${0.35 + 0.5 * Math.max(0, Math.sin(t * 6 - i * 0.9))})`; c.beginPath(); c.arc(x + 4 + 3 + i * 3.6, y + h / 2, 1.1, 0, Math.PI * 2); c.fill(); } }
      else { c.fillStyle = b.who === 'u' ? 'rgba(255,255,255,0.9)' : 'rgba(207,214,230,0.85)'; b.w.forEach((lw, i) => c.fillRect(x + 4, y + 3 + i * 4.4, Math.min(112, lw), 2.2)); }
      y += hOf(b) + 2;
    }
    c.fillStyle = '#222735'; c.fillRect(8, 76, 144, 11); c.fillStyle = 'rgba(255,255,255,0.85)'; if (s.phase === 'ask') c.fillRect(12, 80.4, Math.max(1, s.askW * Math.min(1, s.t / 3.0)), 2.2); c.fillStyle = '#3b7bf6'; c.beginPath(); c.arc(146, 81.5, 3.2, 0, Math.PI * 2); c.fill(); // 入力欄: 打った分だけ、伸びる
  }
  function drawDim(c) { c.fillStyle = '#04060a'; c.fillRect(0, 0, 160, 90); c.fillStyle = 'rgba(180,200,255,0.5)'; for (let i = 0; i < 5; i++) c.fillRect((i * 37 + t * 3) % 160, (i * 23 + 8 * Math.sin(t * 0.3 + i)) % 90, 1.2, 1.2); } // 居眠り中: 画面は暗く、星が、ゆっくり漂う
  let mouseDf = 0, mouseDr = 0, clickT = 9, nextClick = 1.3;
  function drawScreen(dt) {
    const sm = screenState; sctx.save();
    if (sm.mode === 'pc' && sm.seq) drawBrowser(sctx, sm.seq);
    else if (sm.mode === 'game') { if (sm.gameFrame && sm.gameFrame.width > 0) { try { sctx.drawImage(sm.gameFrame, 0, 0, 160, 90); } catch (e) { drawPage(sctx); } } else drawPage(sctx); }
    else if (sm.mode === 'feed') drawFeed(sctx, dt);
    else if (sm.mode === 'chat') drawChat(sctx, dt);
    else if (sm.mode === 'dim') drawDim(sctx);
    else drawDesk(sctx);
    if (sm.mode === 'game' || sm.mode === 'pc' || sm.mode === 'feed' || sm.mode === 'chat') { sm.cursor.x = 80 + mouseDr * 420; sm.cursor.y = 46 - mouseDf * 300; sm.click = Math.max(0, sm.click - dt * 4); if (!(sm.mode === 'pc' && sm.seq && sm.seq.stage !== 'open')) drawCursor(sctx, sm.cursor.x, sm.cursor.y, sm.click); }
    sctx.restore(); scrTex.needsUpdate = true;
  }

  // ---- 毎コマ ----
  function applyCarry() {
    if (me.carry === 'book') {
      if (me.activity === 'read' && isCouch(me.seat)) { if (book.parent !== snow.group) { snow.group.add(book); } bookObj.setOpen(true); book.position.set(0, 0.7, 0.5); book.rotation.set(-1.0, 0, 0); book.scale.setScalar(1.25); }
      else { if (book.parent !== snow.itemSocket) snow.itemSocket.add(book); bookObj.setOpen(false); book.position.set(0, 0.04, 0.07); book.rotation.set(-0.5, 0.3, 0.1); book.scale.setScalar(0.9); }
    } else if (me.carry === 'kb') {
      if (kbObj.parent !== snow.group) { snow.group.add(kbObj); kbObj.rotation.order = 'XYZ'; kbObj.rotation.set(0.18, 0, 0); kbObj.scale.setScalar(1); }
      kbObj.position.set(0, me.seat === 'sofa' ? 0.5 : 0.62, 0.58); kbObj.rotation.set(me.seat === 'sofa' ? 0.12 : 0.22, 0, 0);
    } else if (me.carry === 'pad') {
      if (me.activity === 'game') { if (padA.parent !== snow.group) { snow.group.add(padA); padA.scale.setScalar(1.25); } padA.position.set(0, 0.34, 0.4); padA.rotation.set(-0.45, 0, 0); } // ゲーム中は、膝の上の前で、両手で持つ
      else if (padA.parent !== snow.itemSocket && !(curStep && (curStep.t === 'pick' || curStep.t === 'place'))) { const k = holdK('pad'); putLocal(padA, snow.itemSocket, new V3(0, 0.02, 0.08), Q0.clone(), new V3(k, k, k)); }
    } else if (me.carry === 'kettle') {
      if (me.activity === 'workout') { const ph = workoutPhase(); if (kettle.group.parent !== snow.group) { snow.group.add(kettle.group); kettle.group.scale.setScalar(1); kettle.group.rotation.set(0, 0, 0); } kettle.group.position.set(0, lerp(0.2, 0.95, ph.h), lerp(0.2, 0.62, ph.h)); } // 股の下から、胸の高さまで、振り上げる
      else if (kettle.group.parent !== snow.itemSocket && !(curStep && (curStep.t === 'pick' || curStep.t === 'place'))) { const k = holdK('kettle'); putLocal(kettle.group, snow.itemSocket, new V3(0, 0.02, 0.08), Q0.clone(), new V3(k, k, k)); kettle.group.rotation.set(0, 0, 0); }
    } else if (me.carry === 'synth' && bigSynth.group.parent === snow.group) {
      bigSynth.group.position.set(synthHoldP.x, synthHoldP.y + (me.walking ? -0.025 * (0.5 + 0.5 * Math.sin(t * 6.2)) : 0), synthHoldP.z); // 重くて、一歩ごとに、すこし沈む
    }
  }

  // ---- パソコンの操作: 録画のワイプ(v1.116まで stream-wipe.js)と同じ動き(キーを打つ・マウス・ときどきカップで飲む)をそのまま移植 ----
  const DESK_SND0 = { x: -0.4, y: 0.9, z: 0.8 }, DESK_SND = { ...DESK_SND0 };
  const KEY_TOP = deskTopY + 0.07, hoverY = KEY_TOP + 0.03;
  const kbWorld = (x, z, y) => deskKb.localToWorld(new V3(x, y, z));
  const LEFT_KEYS = keys.filter((k) => k.x > 0.02 && k.x < 0.2), RIGHT_KEYS = keys.filter((k) => k.x < -0.02 && k.x > -0.2), WASD_KEYS = keys.filter((k) => k.x > 0.03 && k.x < 0.16 && k.z < 0.02);
  const pickOne = (arr) => arr[Math.floor(rand() * arr.length)];
  const pickNear = (arr, prev) => { const near = prev ? arr.filter((k) => k !== prev && Math.hypot(k.x - prev.x, (k.z - prev.z) * 1.4) < 0.085) : []; return near.length ? pickOne(near) : pickOne(arr); };
  const pcOp = { mode: 'game', modeT: 12 + rand() * 8, mouseDf: 0, mouseDr: 0, clickT: 99, nextClick: 1.2, tapNext: { L: 0.3, R: 0.6 }, press: { L: 0, R: 0 }, key: { L: null, R: null }, keyHold: 0, handLocal: { L: { x: 0.12, z: -0.02 }, R: { x: -0.12, z: 0.0 } }, cursorClick: 0, switchT: 0 };
  const pcDrink = { t: -1, next: 9 + rand() * 8, level: 1, settled: false };
  const pcBurst = { t: -1, next: 6 + rand() * 6, k: 0 };
  const D_REACH = 0.9, D_LIFT = 1.1, D_SIP = 1.7, D_LOWER = 1.1, D_REL = 0.7, D_ALL = D_REACH + D_LIFT + D_SIP + D_LOWER + D_REL;
  const armRate = { L: 12, R: 12 };
  let pcActive = false, pcHeadBack = 0, pcMouth = null;
  function pcReset() { pcDrink.t = -1; pcDrink.settled = false; pcDrink.next = 9 + rand() * 8; cup.root.position.copy(CUP_REST); cup.root.rotation.y = faceYaw; cup.tilt.rotation.x = 0; keyGlow.visible = false; pcMouth = null; pcHeadBack = 0; snow.setMouthOpen(null); pcOp.press.L = pcOp.press.R = 0; }
  function pcPre(dt) {
    pcOp.forced = me.activity === 'pcfeed' || me.activity === 'pcchat'; // v1.125: ショート動画(マウス)・AIチャット(質問を打つ間だけ、キーボード)は、手の動きを、画面に合わせる
    if (me.activity === 'pcfeed') pcOp.mode = 'game'; else if (me.activity === 'pcchat') pcOp.mode = chatSt.typing ? 'type' : 'game'; // 勢い(10〜20秒に1回、2秒ほど、せわしなくなる)。雪だるまの update より前に決める
    pcBurst.next -= dt; if (pcBurst.t < 0 && pcBurst.next <= 0) pcBurst.t = 0;
    if (pcBurst.t >= 0) { pcBurst.t += dt; if (pcBurst.t > 2.2) { pcBurst.t = -1; pcBurst.next = 10 + rand() * 10; } }
    const bt = pcBurst.t >= 0 ? Math.sin(Math.min(1, pcBurst.t / 2.2) * Math.PI) : 0; pcBurst.k += (bt - pcBurst.k) * Math.min(1, dt * 8);
    snow.setIntensity(0.12 + 0.55 * pcBurst.k); snow.setPerform({ pat: 0.25 + 0.6 * pcBurst.k, sway: 0.25 + 0.6 * pcBurst.k, arms: 0, t: t * (1 + 0.6 * pcBurst.k) });
  }
  function pcPost(dt) { // 雪だるまの update のあと: 頭・マウス・キー・カップ・手の狙い
    const op = pcOp, burstK = pcBurst.k, nose = new V3(), mx = modelX(), f = fwdV();
    snow.headGroup.rotation.x += 0.1 - OP_TUNE.lean * 0.6 + 0.06 * Math.sin(t * 0.9) + 0.16 * burstK; snow.headGroup.rotation.y = Math.sin(t * 0.5) * 0.05 + 0.04 * burstK * Math.sin(t * 6);
    op.switchT = Math.max(0, op.switchT - dt);
    if (!op.forced) op.modeT -= dt; if (!op.forced && op.modeT <= 0) { op.mode = op.mode === 'game' ? 'type' : 'game'; op.modeT = op.mode === 'type' ? 3 + rand() * 3 : 10 + rand() * 12; op.tapNext.L = 0.1; op.tapNext.R = 0.25; op.switchT = 0.7; }
    const speed = 1 + 1.8 * burstK;
    if (op.mode === 'game') {
      const amp = 1 + 0.9 * burstK, tdf = (0.05 * Math.sin(t * 0.7 + 1) + 0.035 * Math.sin(t * 1.9)) * amp, tdr = (0.07 * Math.sin(t * 0.9) + 0.045 * Math.sin(t * 2.3 + 2)) * amp;
      op.mouseDf += (tdf - op.mouseDf) * Math.min(1, dt * 6); op.mouseDr += (tdr - op.mouseDr) * Math.min(1, dt * 6);
      op.nextClick -= dt * speed; if (op.nextClick <= 0) { op.clickT = 0; op.cursorClick = 1; op.nextClick = me.activity === 'pcfeed' ? 3 + rand() * 3.5 : 0.8 + rand() * 2.2; sfx('mouse', DESK_SND); if (me.activity === 'pcfeed') feedSwipe(); }
    }
    op.clickT += dt; const click = op.clickT < 0.14 ? Math.sin((op.clickT / 0.14) * Math.PI) : 0; op.cursorClick = Math.max(0, op.cursorClick - dt * 4);
    const mouseP = deskPoint(MOUSE_F + op.mouseDf, MOUSE_R + op.mouseDr, deskTopY + 0.051);
    mouseMesh.position.set(mouseP.x, mouseP.y, mouseP.z); mouseMesh.rotation.y = faceYaw + 0.12 + op.mouseDr * 1.5; mouseBtn.position.y = 0.0155 - 0.003 * click;
    for (const h of ['L', 'R']) {
      const active = (op.mode === 'type' || h === 'L') && !(h === 'L' && pcDrink.t >= 0);
      op.press[h] = Math.max(0, op.press[h] - dt * 9);
      if (active) { op.tapNext[h] -= dt * speed; if (op.tapNext[h] <= 0) { const set = op.mode === 'type' ? (h === 'L' ? LEFT_KEYS : RIGHT_KEYS) : WASD_KEYS, k = pickNear(set, op.key[h]); op.key[h] = k; op.press[h] = 1; op.handLocal[h].x = k.x; op.handLocal[h].z = k.z; op.keyHold = 0.09; sfx('key', DESK_SND); op.tapNext[h] = (op.mode === 'type' ? 0.11 + rand() * 0.2 : 0.22 + rand() * 0.75) + (h === 'R' ? 0.06 : 0); } }
    }
    op.keyHold -= dt; const shown = op.press.L > op.press.R ? 'L' : 'R'; keyGlow.visible = op.keyHold > 0 && !!op.key[shown]; if (keyGlow.visible) keyGlow.position.set(op.key[shown].x, 0.02, op.key[shown].z);
    // ときどき(game のあいだ)、左手でカップを取って飲む
    pcDrink.next -= dt; if (pcDrink.t < 0 && op.mode === 'game' && pcDrink.next <= 0 && world.cupAt === 'desk') { pcDrink.t = 0; }
    let drinkTgt = null, tilt = 0, headBack = 0, held = false, mouth = null;
    if (pcDrink.t >= 0) {
      pcDrink.t += dt; const T = pcDrink.t, tl = T - D_REACH, ts = tl - D_LIFT, td = ts - D_SIP, tr = td - D_LOWER;
      snow.getNoseTipWorld(nose); const S = new V3(nose.x + f.x * 0.14 - mx.x * 0.03, nose.y - 0.165, nose.z + f.z * 0.14 - mx.z * 0.03); const GRIP = gripV();
      let pos = CUP_REST.clone();
      if (T < D_REACH) drinkTgt = CUP_REST.clone().add(GRIP).add(new V3(0, 0.03 * (1 - T / D_REACH), 0));
      else if (tl < D_LIFT) { const k = smooth(tl / D_LIFT); pos.lerp(S, k); pos.y += 0.05 * Math.sin(Math.PI * k); tilt = 0.62 * k; headBack = k; held = true; }
      else if (ts < D_SIP) { pos.copy(S); pos.y += 0.005 * Math.sin(ts * 5); tilt = 0.62 + 0.1 * Math.sin(ts * 3); headBack = 1; held = true; if (ts > 0.3 && ts < 1.1) mouth = 0.2; }
      else if (td < D_LOWER) { const k = smooth(td / D_LOWER); pos.copy(S).lerp(CUP_REST, k); pos.y += 0.05 * Math.sin(Math.PI * k); tilt = 0.62 * (1 - k); headBack = 1 - k; held = true; }
      if (held) drinkTgt = pos.clone().add(GRIP);
      if (td >= D_LOWER && !pcDrink.settled) { pcDrink.settled = true; pcDrink.level -= 0.2; if (pcDrink.level < 0.3) pcDrink.level = 1; }
      if (T >= D_ALL) { pcDrink.t = -1; pcDrink.settled = false; op.switchT = 0.8; pcDrink.next = 25 + rand() * 30; }
    }
    if (mouth && !pcSipEdge) sfx('sip', mePos(1.2)); pcSipEdge = !!mouth; snow.setMouthOpen(mouth); snow.headGroup.rotation.x -= 0.14 * headBack;
    if (pcDrink.t < 0 || !held) cup.root.position.copy(CUP_REST);
    cup.root.rotation.y = faceYaw; cup.tilt.rotation.x = -tilt; cup.liquid.position.y = 0.088 - (1 - pcDrink.level) * 0.03; cup.liquid.visible = tilt < 0.7;
    let tgtL = kbWorld(op.handLocal.L.x, op.handLocal.L.z, hoverY - KB_Y - 0.03 * op.press.L);
    const tgtR = op.mode === 'game' ? new V3(mouseP.x, deskTopY + 0.085 - 0.02 * click, mouseP.z) : kbWorld(op.handLocal.R.x, op.handLocal.R.z, hoverY - KB_Y - 0.03 * op.press.R);
    if (drinkTgt) tgtL = drinkTgt;
    armTgt.L = tgtL; armTgt.R = tgtR;
    armRate.L = op.switchT > 0 || (pcDrink.t >= 0 && (pcDrink.t < D_REACH || pcDrink.t > D_ALL - D_REL)) ? 5 : op.press.L > 0.5 ? 18 : 11; armRate.R = op.switchT > 0 ? 5 : op.press.R > 0.5 ? 18 : 11;
    pcHeldCup = held;
    mouseDf = op.mouseDf; mouseDr = op.mouseDr; screenState.click = op.cursorClick;
  }
  let pcHeldCup = false;

  function handTargets(dt) {
    const hold = (obj, lx, lz, ly = 0.02) => obj.localToWorld(new V3(lx, ly, lz));
    const inStep = curStep && (['reach', 'pick', 'place', 'equip', 'toggle'].includes(curStep.t) || (curStep.t === 'sit' && curStep.p0));
    armRate.L = armRate.R = 12;
    if (pcActive) { pcPost(dt); return; }
    if (inStep) return;
    armTgt.L = armTgt.R = null;
    if (me.carry === 'book' && me.activity === 'read' && isCouch(me.seat)) { const d = bookObj.dims; armTgt.L = hold(book, d.pw * 0.85, d.ph * 0.4, 0.03); armTgt.R = hold(book, -d.pw * 0.85, d.ph * 0.4, 0.03); }
    else if (me.carry === 'kb') {
      if (me.activity === 'play' && player && handNote.L.seen && handNote.R.seen) { armTgt.L = hold(kbObj, handNote.L.x, 0.0, 0.05 - 0.03 * handNote.L.press); armTgt.R = hold(kbObj, handNote.R.x, 0.0, 0.05 - 0.03 * handNote.R.press); } // いま鳴らした音の位置へ、手が行って、押す
      else if (me.activity === 'play') { const a = Math.sin(t * 3.1), b = Math.sin(t * 2.6 + 1.3); armTgt.L = hold(kbObj, 0.14 + 0.1 * a, 0.0, 0.05); armTgt.R = hold(kbObj, -0.14 - 0.1 * b, 0.0, 0.05); }
      else { armTgt.L = hold(kbObj, 0.27, 0.0, 0.03); armTgt.R = hold(kbObj, -0.27, 0.0, 0.03); }
    } else if (me.carry === 'synth') { const [a, b] = synthEnds(); armTgt.L = a; armTgt.R = b; }
    else if (me.activity === 'floorplay' && me.seat === 'floor' && player && handNote.L.seen && handNote.R.seen) { armTgt.L = hold(bigSynth.group, -handNote.L.x, 0.07, 0.09 - 0.03 * handNote.L.press); armTgt.R = hold(bigSynth.group, -handNote.R.x, 0.07, 0.09 - 0.03 * handNote.R.press); } // 床のシンセは、雪だるまと向かい合うので、左右が逆
    else if (me.activity === 'floorplay' && me.seat === 'floor') { const a = Math.sin(t * 2.7), b = Math.sin(t * 2.2 + 1.1); armTgt.L = hold(bigSynth.group, 0.15 + 0.2 * a, 0.07, 0.09); armTgt.R = hold(bigSynth.group, -0.15 - 0.2 * b, 0.07, 0.09); }
    else if (me.carry === 'pad' && me.activity === 'game') { const a = Math.sin(t * 8.3), b = Math.sin(t * 6.1 + 1); armTgt.L = hold(padA, 0.07 + 0.012 * a, 0.01, 0.035); armTgt.R = hold(padA, -0.07 - 0.012 * b, 0.01, 0.035); } // 親指が、ボタンの上で、こまかく動く
    else if (me.carry === 'kettle' && me.activity === 'workout') { armTgt.L = hold(kettle.group, 0.045, 0, kettle.handleY); armTgt.R = hold(kettle.group, -0.045, 0, kettle.handleY); } // 両手で、持ち手を握る
    else if (me.carry === 'cup') {
      const ds = me.activity === 'drink' && curStep && curStep.t === 'do' ? drinkState(curStep.k) : { pos: 0, tilt: 0, headBack: 0, mouth: false };
      const nose = new V3(); snow.getNoseTipWorld(nose); const f = fwdV(), mx = modelX(); const S = new V3(nose.x + f.x * 0.14 - mx.x * 0.03, nose.y - 0.165, nose.z + f.z * 0.14 - mx.z * 0.03);
      const rest = cupHoldPos(), pos = rest.clone().lerp(S, ds.pos); pos.y += 0.2 * ds.pos * (1 - ds.pos);
      armTgt.L = pos.add(gripV()); sipTilt = 0.62 * ds.tilt; sipHeadBack = ds.headBack; sipMouth = ds.mouth ? 0.2 : null; if (ds.mouth && !sipEdge) sfx('sip', mePos(1.2)); sipEdge = ds.mouth;
    }
  }
  let sipTilt = 0, sipHeadBack = 0, sipMouth = null;
  const X_AXIS = new V3(1, 0, 0), _ip = new V3(), _id = new V3();
  function updateIron() { // v1.149: 持っているはんだごては、右手に付いて動く。先は、狙う所(家電)か、前の斜め上
    if (!ironHeld) return; snow.group.updateWorldMatrix(true, true); snow.itemSocket.getWorldPosition(_ip);
    if (ironAim) _id.copy(ironAim).sub(_ip); else { _id.copy(fwdV()).multiplyScalar(0.8); _id.y += 0.55; }
    if (_id.lengthSq() < 1e-6) return; _id.normalize(); kit.iron.position.copy(_ip).addScaledVector(_id, 0.06); kit.iron.quaternion.setFromUnitVectors(X_AXIS, _id);
  }
  function updateSnowman(dt) {
    const onSofa = isCouch(me.seat);
    const dozing = me.activity === 'doze' && me.seat === 'chair', windowing = me.activity === 'window' && !me.walking && !!curStep && curStep.t === 'do';
    pcActive = me.seat === 'chair' && !(curStep && curStep.t === 'stand') && !dozing; // 居眠り中は、パソコンを操作しない
    const heavy = me.carry === 'synth', floorplay = me.activity === 'floorplay' && me.seat === 'floor';
    const tvSeat = me.seat === 'tv' || isCouch(me.seat), gaming = me.activity === 'game' && tvSeat, watching = me.activity === 'watch' && tvSeat, working = me.activity === 'workout' && me.carry === 'kettle', wk = working ? workoutPhase() : null;
    rig.position.set(me.x, me.y - (working ? 0.07 * (1 - wk.h) : 0), me.z); rig.rotation.y = me.yaw; rig.scale.set(1 - 0.4 * (me.squeeze || 0), 1, 1 + 0.07 * (me.squeeze || 0)); // 横向きに、細くなる(お腹を引っ込める) rig.rotation.z = gaming ? 0.06 * Math.sin(t * 1.4) + 0.04 * Math.sin(t * 3.3) : 0; // ゲーム中は、体が、左右にゆれる
    const chairNow = me.seat === 'chair' || (curStep && curStep.t === 'sit' && curStep.seat === 'chair');
    const leanT = working ? 0.5 * (1 - wk.h) : gaming ? 0.16 * me.sitK : heavy ? -0.16 : floorplay ? 0.38 * me.sitK : chairNow ? (dozing ? -0.1 : OP_TUNE.lean) * me.sitK : 0;
    me.lean += (leanT - me.lean) * Math.min(1, dt * 5); rig.rotation.x = me.lean + (pcActive ? 0.03 * Math.sin(t * 0.6) + 0.05 * pcBurst.k : 0) + (heavy && me.walking ? 0.03 * Math.sin(t * 3.1) : 0);
    if (heldPose) { // v1.127.3: つままれている・落ちている: 慣性の傾き(頭が傾く向き=世界の水平ベクトル → 雪だるまの前後・左右へ)と、縦の伸び縮み(バネ)
      const f = [Math.sin(me.yaw), Math.cos(me.yaw)], lf = [Math.cos(me.yaw), -Math.sin(me.yaw)], ln = heldPose.lean; rig.rotation.x = ln[0] * f[0] + ln[1] * f[1]; rig.rotation.z = -(ln[0] * lf[0] + ln[1] * lf[1]);
      const sy = 1 + heldPose.stretch, sxz = 1 / Math.sqrt(Math.max(0.5, sy)); rig.scale.set(sxz, sy, sxz); // 伸びれば細く、潰れれば太く(体積は、ほぼ、一定)
    }
    // v1.166: ソファで何もしていないと、ときどき横になって寝る。クリック(長押し)で、ふにゅっと潰れて、ゆっくり戻る
    nap.on = napTimer.update(dt, onSofa && me.activity === 'idle' && !curStep && !queue.length && !pending && !heldPose && !me.walking, squish.active);
    if (nap.want && onSofa && !curStep && !queue.length && !pending) { nap.want = false; napTimer.sleepNow(); nap.on = true; }
    else if (nap.want && !curStep && !queue.length && !pending) nap.want = false; // ソファへ行けなかった時は、あきらめる(自動行動が、止まったままにならないように)
    nap.p = heldPose ? 0 : Math.max(0, Math.min(1, nap.p + (nap.on ? dt / SQUEEZE.lieSec : -dt / SQUEEZE.riseSec))); // 少しずつ、横になる・起き上がる
    const pose = napPose(nap.p, t); nap.k = pose.lie;
    const sq = squeeze.update(dt); if (!nap.on) squeeze.release();
    if (pose.nod > 0 && nap.k === 0) rig.rotation.x = me.lean + pose.nod; // うとうと
    if (nap.k > 0) {
      if (!nap.h) { const b = new THREE.Box3().setFromObject(snow.group); nap.h = Math.max(0.5, Math.min(1.4, b.max.y - b.min.y)); }
      const k = nap.k, half = nap.h / 2, rad = nap.h * 0.27, sc = squeezeScale(sq * k);
      rig.rotation.x = me.lean * (1 - k); rig.rotation.z = (Math.PI / 2) * k;
      rig.position.x += Math.cos(me.yaw) * half * k * sc.long; rig.position.z -= Math.sin(me.yaw) * half * k * sc.long;
      rig.position.y += rad * k * sc.up;
      rig.scale.set(sc.up * (1 + pose.breath), sc.long, sc.side * (1 + pose.breath));
    } else if (!heldPose) rig.rotation.z = 0;
    let yawn = 0;
    if (yawnT >= 0) { yawnT += dt; yawn = Math.sin(clamp01(yawnT / 2.6) * Math.PI); if (yawnT > 2.6) { yawnT = -1; nextYawn = 18 + rand() * 20; } }
    else if (onSofa && me.activity === 'idle' && !curStep) { nextYawn -= dt; if (nextYawn <= 0) yawnT = 0; }
    const reading = me.activity === 'read', playing = me.activity === 'play' || floorplay;
    if (pcActive) { pcPre(dt); }
    else { snow.setIntensity(working ? 0.6 : gaming ? 0.3 : playing ? 0.5 : heavy ? 0.35 : joyT > 0 ? 0.5 : 0.08); snow.setPerform(playing ? { pat: 0.7, sway: 0.7, arms: 0, t } : null); }
    const dz = dozing && curStep && curStep.t === 'do' && curStep.what === 'doze' ? dozeLevel(curStep) : null; // 居眠り: 目が閉じていく・首が、かくんと落ちる・はっと起きる
    const em = { sit: me.sitK, breath: 1, breathPhase: dz ? t * 0.55 : t, yawn: me.seat && !playing && !pcActive ? yawn : 0, drowsy: dz || pose.drowsy > 0.6 ? 1 : pose.drowsy > 0 ? pose.drowsy : onSofa && me.activity === 'idle' && !curStep ? 0.25 : 0, eyesClosed: dz ? dz.eyes : 0 }; lastEmote = em; snow.setEmote(em);
    if (gaming) { padClickT -= dt; if (padClickT <= 0) { padClickT = 0.08 + rand() * 0.4; sfx('pad', mePos(0.5)); } } // ゲーム中は、ボタンを押す、小さな音
    if ((watching || gaming) && !curStep) { laughT -= dt; if (laughT <= 0) { laughT = 14 + rand() * 24; joyT = 1.2; } } // 映画やゲームの途中で、ときどき、笑う
    { const sqT = me.walking && curStep && curStep.t === 'walk' && curStep.sq && curStep.sq[curStep.seg - 1] ? 1 : 0; me.squeeze = (me.squeeze || 0) + (sqT - (me.squeeze || 0)) * Math.min(1, dt * 7); } // お腹を引っ込める(なめらかに)
    snow.setWalking(me.walking); snow.setJoyful(joyT > 0);
    joyT = Math.max(0, joyT - dt);
    snow.setDangle(heldPose ? { on: heldPose.flap, phase: heldPose.phase, headX: -heldPose.lean[0] * 0.25 * Math.sin(me.yaw) - heldPose.lean[1] * 0.25 * Math.cos(me.yaw), headZ: 0.12 * Math.sin(heldPose.phase * 0.7) * heldPose.flap } : null); if (heldPose && heldPose.held) { snow.setShock({ startled: 0.85 }); grabShock = true; } else if (grabShock) { snow.setShock(null); grabShock = false; }
    snow.group.position.set(0, 0, 0); snow.update(dt, t); snow.group.rotation.y = Math.sin(t * 0.35) * 0.03;
    if (!pcActive) { snow.headGroup.rotation.y = 0; if (pcDrink.t >= 0 || pcHeldCup) pcReset(); } // 首の向きは、毎コマ、決め直す(モデルは y を元へ戻さない。足し算にすると、溜まって、ぐるぐる回った)
    sipTilt = 0; sipHeadBack = 0; sipMouth = null;
    rig.updateMatrixWorld(true); applyCarry(); book.updateMatrixWorld(true); kbObj.updateMatrixWorld(true); bigSynth.group.updateMatrixWorld(true); handTargets(dt);
    if (dz) snow.headGroup.rotation.x += 0.1 + 0.5 * dz.droop - 0.3 * dz.wake;
    if (windowing) { // 窓の外を眺める: 電車が来たら、目で追う。夜は、空(月)を、すこし見上げる
      const ts = city.trainState(), mx = modelX(), want = ts.on ? clampN(Math.atan2((ts.x - me.x) * mx.x, 15) * 0.7, -0.6, 0.6) : 0.3 * Math.sin(t * 0.45); // 線路は、窓の外、約15m。そちらを向く(首は、±35度まで)
      gazeYaw += (want - gazeYaw) * Math.min(1, dt * 2.5); snow.headGroup.rotation.y = gazeYaw; snow.headGroup.rotation.x += -0.03 - 0.2 * city.state.night;
    } else gazeYaw = 0;
    if (!pcActive) { if (reading) snow.headGroup.rotation.x += 0.28 + 0.02 * Math.sin(t * 0.7); if (playing) snow.headGroup.rotation.x += 0.16; if (gaming) snow.headGroup.rotation.x += 0.08; snow.headGroup.rotation.x -= 0.14 * sipHeadBack; snow.setMouthOpen(sipMouth); }
    rig.updateMatrixWorld(true);
    const cap = pcActive ? ARM_MAX_PC : ARM_MAX;
    for (const [h, arm, tip] of [['L', armL, snow.torchSocket], ['R', armR, snow.itemSocket]]) {
      const tg = armTgt[h]; armW[h] += ((tg ? 1 : 0) - armW[h]) * Math.min(1, dt * 7);
      if (armW[h] < 0.01) { tipInit[h] = false; ikErr[h] = 0; continue; }
      if (tg) { if (!tipInit[h]) { tip.getWorldPosition(tipPos[h]); tipInit[h] = true; } tipPos[h].lerp(tg, Math.min(1, dt * armRate[h])); }
      aimArm(arm, tip, tipPos[h], armW[h], cap); tip.getWorldPosition(_tip); ikErr[h] = _tip.distanceTo(tipPos[h]); // 手の先と、狙いの、ずれ(試験用)
    }
    // カップ: 手に持っている間は、手(左)について行く(録画のワイプと同じ。カップは、傾いても、まっすぐのまま)
    if (world.cupAt === 'hand' && !(curStep && curStep.t === 'place' && curStep.what === 'cup')) { cup.root.position.copy(tipPos.L).sub(gripV()); cup.root.rotation.y = me.yaw; cup.tilt.rotation.x = -sipTilt; cup.liquid.visible = sipTilt < 0.7; }
    else if (pcActive && pcHeldCup) { cup.root.position.copy(tipPos.L).sub(gripV()); }
    else if (world.cupAt === 'hand') { /* 置いている最中は、手順が動かす */ }
    else if (world.cupAt !== 'hand' && !pcActive) { cup.tilt.rotation.x = 0; cup.liquid.visible = true; }
    if (me.carry === 'book' && me.activity === 'read') { // ときどき、ページをめくる
      const cycle = (t % 7.5); if (cycle < 0.6 && isCouch(me.seat)) { if (!flapOn) { flapOn = true; sfx('page', mePos(0.7)); } flapPivot.visible = true; flapPivot.rotation.z = Math.PI * easeInOutCubic(cycle / 0.6); } else { flapPivot.visible = false; flapOn = false; } // ページが、背を軸に、上へ起きて、左へ倒れる
    }
    const lampTarget = lamp.isOn() ? 5.5 : 0; lampLightPt.intensity += (lampTarget * (0.92 + 0.08 * Math.sin(t * 7.3 + Math.sin(t * 2.1) * 2)) - lampLightPt.intensity) * Math.min(1, dt * 5);
  }

  /** 弾く時は、音(ピアノ / 4オペFMブラス)を鳴らし、鳴らした音の位置へ、手を動かす。弾き終わる・別のことをしたら、止める */
  function managePlayer(dt) {
    const want = me.carry === 'kb' && me.activity === 'play' && me.seat === 'sofa' ? 'piano' : (me.activity === 'floorplay' && me.seat === 'floor') ? 'brass' : null;
    if (player && (!want || player.kind !== want)) { player.stop(); player = null; handNote.L.seen = handNote.R.seen = false; }
    if (want && !player && audio) player = audio.startPlayer({ kind: want, seed: Math.floor(rand() * 1e9) + 1, getPos: () => mePos(0.7) });
    if (player) for (const n of player.update(dt)) {
      const half = want === 'piano' ? 0.3 : 0.38, x = lerp(half, -half, clamp01((n.midi - (want === 'piano' ? 36 : 30)) / 60)); // 低い音は、雪だるまの左(モデルのx+)
      const arms = n.hand === 'S' ? ['L', 'R'] : [n.hand === 'L' ? 'L' : 'R']; for (const h of arms) { handNote[h].x = n.hand === 'S' ? (h === 'L' ? half * 0.45 : -half * 0.45) : x; handNote[h].press = 1; handNote[h].seen = true; }
    }
    for (const h of ['L', 'R']) handNote[h].press = Math.max(0, handNote[h].press - dt * 6);
  }
  /** 新しい画面(ショート動画・チャット・暗い画面)は、その行動のあいだだけ。クリックで別の行動へ移ったら、元の画面(デスクトップ / ゲーム)へ戻す。 */
  function fixScreenMode() { const m = screenState.mode; if ((m === 'feed' && me.activity !== 'pcfeed') || (m === 'chat' && me.activity !== 'pcchat') || (m === 'dim' && me.activity !== 'doze')) screenState.mode = launched ? 'game' : 'desk'; }
  /**
   * v1.125: 自動行動の監督役(最小版)。ゲームを始める前の部屋で、クリックされないまま、しばらくたつと、次の行動を、くじで選ぶ(core の pickAuto)。
   *   opts.autoLife が true の時だけ動く(試験では、勝手に動かないように、既定は、false)。ゲームを始めたあと・パソコンの画角の最中・行動の最中は、動かない。
   *   クリックされたら、待ち時間は、最初から数え直す(クリックが、いつも、優先)。
   */
  function superviseAuto(dt) {
    if (!opts.autoLife) return;
    if ((launched && !editAuto) || cam.locked || curStep || queue.length || pending || me.activity !== 'idle' || nap.on || nap.p > 0 || nap.want) { autoIdle = 0; return; }
    autoIdle += dt; if (autoIdle < autoWait) return;
    autoIdle = 0; autoWait = 6 + rand() * 8;
    if (!isCouch(me.seat) && rand() < SQUEEZE.autoChance && planAction({ type: 'sofa' }, stateNow(), rand, layout).length) { nap.want = true; autoCount++; lastAuto = 'sofa'; pending = { type: 'sofa' }; return; } // v1.167: 昼寝をしに、ソファへ
    const a = pickAutoSmart(layout, lastAuto, rand); if (!a) return; // v1.127: 専用の行動 + 家具のそばへ行く(visit)+ 自由に歩く(wander)
    lastAuto = a.type; if (!planAction(a, stateNow(), rand, layout).length) { autoWait = 1; return; } // 何も起きない行動(すでに、そこにいる等)は、数えず、すぐ、選び直す
    autoCount++; pending = a; // advance が、計画して、始める
  }
  function update(dtSec) {
    const dt = Math.max(0, Math.min(MAX_DT, +dtSec || 1 / 30)); t += dt;
    if (editMode) stepGrab(dt);
    if (!editMode || (editAuto && !grab.active && !editBusy)) { advance(dt); fixScreenMode(); superviseAuto(dt); managePlayer(dt); } // v1.127: 編集中は、行動を止める(つまんだあと・家具をドラッグしていない間だけ、自由行動)
    updateCamera(dt); if (editMode) updateShell(); updateSnowman(dt); updateIron(); drawScreen(dt);
    if (me.activity === 'read' && isCouch(me.seat) && !curStep && !queue.length && !pending) { thirstT -= dt; if (thirstT <= 0) { thirstT = 50 + rand() * 50; api.act({ type: 'cup', thirst: true }); } } // 読書中に、ときどき、飲みたくなる
    if (layout.byId.tvStand) { world.tvBlue = Math.max(0, world.tvBlue - dt); // テレビの画面: 映画(テープの映画)/ ゲーム / テープを入れた直後の青い画面
      if (me.activity === 'game' && (me.seat === 'tv' || isCouch(me.seat))) tvScreen.setMode('game', { game: world.game }); else if (isBroken(layout, 'tvStand')) tvScreen.setMode('static'); else if (world.tvBlue > 0) tvScreen.setMode('blue'); else tvScreen.setMode('movie', { film: world.film });
      tvScreen.update(t, dt); const tc = tvScreen.tint(); tvLight.color.setRGB(tc[0], tc[1], tc[2]); tvLight.intensity = 1.5 + 0.5 * Math.sin(t * 6.1) * Math.sin(t * 2.3); updateCords(); }
    const now = nowFn();
    if (opts.getOutside) { try { const o = opts.getOutside(); if (o) city.setOutside(o); } catch (e) { /* ゲームの側の準備前は、そのまま */ } } // v1.119: 窓の外の天気・季節は、ゲーム本編と同じ
    if (layout.byId.radio && !isBroken(layout, 'radio')) { const on = radioAudio.isOn(); if (!radioPending && on !== radioOn) { radioOn = on; radio.setKnob(on); radio.setLit(on); } } // ラジオの光・つまみは、音の状態に合わせる
    city.update(t, dt, now, camera);
    { const si = city.sunInfo(), pw = si.power; // 西陽
      sunLight.intensity = 1.1 * pw; sunPt.intensity = 5 * pw; hemi.color.copy(hemiBase).lerp(hemiWarm, 0.55 * pw); hemi.intensity = (0.85 + 0.25 * pw + 0.5 * si.flash) * (editMode ? 1.6 : 1);
      patch.visible = pw > 0.01 && !editMode; if (patch.visible) { patch.material.opacity = 0.6 * pw; updateSunPatch(si.alt); } } clock.update(t, now); cup.update(t, 0);
    if (audio) { const ts = city.trainState(); audio.update(dt, { x: cam.pos.x, y: cam.pos.y, z: cam.pos.z, yaw: cam.yaw }, ts.on, ts.x, ts); const nk = city.state.night; if (Math.abs(nk - lastNight) > 0.02) { lastNight = nk; audio.setNight(nk); } }
    const glow = screenState.mode === 'game' ? 0.7 : screenState.mode === 'dim' ? 0.1 : 0.4; screenLight.intensity = 3.6 + 1.2 * glow + 0.3 * Math.sin(t * 9); lampLight.intensity = 6.5 + 0.2 * Math.sin(t * 1.3); room.update(t);
  }

  // ---- v1.123: 家具の部品(置いてある物だけを見せる) ----
  //   部品は、全部、既定の場所で作ってある。ここで、家具ごとに「3D・明かり・クリックの対象・いっしょに動く物」をまとめ、applyLayout が、見せる・隠す・動かす。
  const fol = (obj) => ({ obj, x0: obj.position.x, y0: obj.position.y, z0: obj.position.z, ry0: obj.rotation.y, q0: obj.quaternion.clone(), tilted: Math.abs(obj.rotation.x) > 1e-9 || Math.abs(obj.rotation.z) > 1e-9 }); // その家具について行く物(いまの位置を、基準として覚える)
  const part = (objs, o = {}) => { const lights = o.lights || []; return { objs, lights, follow: (o.follow || [...objs, ...lights]).map(fol), picks: o.picks || [] }; };
  const sp = room.parts, shelf = (id) => shelfGroups.get(id);
  for (const o of sp.armchair.objs) tag(o, { type: 'armchair' }); // v1.127.5: 安楽椅子も、クリックで座れる
  const PARTS = {
    sofa: part([sofa], { lights: [sofaLight], picks: [sofa] }),
    floorLamp: part([floorLampS]),
    sideTable: part([sideTable.group]),
    sofa2: part([sofa2], { picks: [sofa2] }),
    tvStand: part([tvStand.group], { lights: [tvLight], follow: [tvStand.group, tvLight], picks: [tvStand.group] }),
    console: part([tvStand.con, padA, padB, ...cords.map((c) => c.line)], { follow: [] }), // ゲーム機・コントローラー・ケーブル(テレビ台について行く。別の回収品)
    pictureWindow: part(pictureWindowObjs), windowShelf: part(windowShelfObjs),
    tvCushion: part([cushion]),
    vhsPile: part([vhsPile.group], { picks: [vhsPile.group] }),
    kettle: part([kettle.group, exMat], { picks: [kettle.group] }),
    kb: part([kbLean.stand], { picks: [kbObj] }),
    synth: part([synthLean.stand, synthShadow], { picks: [bigSynth.group] }),
    lampPumpkin: part([lamp.group], { lights: [lampLightPt], picks: [lamp.group] }),
    radio: part([radio.group], { picks: [radio.group] }), solderKit: part([kit.group], { picks: [kit.group] }),
    clock: part([clock.group]),
    rugRound: part(rugRound),
    cup: part([cup.root, cup.saucer], { follow: [], picks: [cup.root, cup.saucer] }),
    headset: part([headset.group], { follow: [] }),
    mixer: part([mixer.group], { follow: [] }),
    mic: part([mic.group], { follow: [] }),
    shelfR: part([shelf('R')], { picks: [shelf('R')] }), shelfF1: part([shelf('F1')], { picks: [shelf('F1')] }), booksF1: part([shelf('F1').userData.books], { follow: [] }), booksF2: part([shelf('F2').userData.books], { follow: [] }), /* v1.156: 本は、本棚の子。本棚と一緒に動く(follow を空にして、本だけが、別に動かないようにする) */ shelfF2: part([shelf('F2')], { picks: [shelf('F2')] }), shelfL: part([shelf('L')], { picks: [shelf('L')] }),
    armchair: part(sp.armchair.objs, { picks: sp.armchair.objs }), sideTableR: part(sp.sideTableR.objs), floorLampR: part(sp.floorLampR.objs, { lights: sp.floorLampR.lights }), plantCorner: part(sp.plantCorner.objs), floorRug: part(sp.floorRug.objs),
    fairyLights: part(sp.fairyLights.objs), corkBoard: part(sp.corkBoard.objs), pictureFairy: part(sp.pictureFairy.objs), frameLeftCat: part(sp.frameLeftCat.objs), frameFrontMountain: part(sp.frameFrontMountain.objs), frameFrontSea: part(sp.frameFrontSea.objs), frameFrontCat: part(sp.frameFrontCat.objs), // 壁の飾り(stream-room.js)
  };
  const furniturePicks = new Set(Object.values(PARTS).flatMap((q) => q.picks));
  const pickBase = pickRoots.filter((o) => !furniturePicks.has(o)); // 机・モニター・椅子・キーボード・雪だるま(いつも、クリックできる)
  const homePose = (obj, ref) => { obj.position.copy(ref.pos); obj.rotation.copy(ref.rot); obj.scale.copy(ref.scale); };
  /** いまの行動をやめて、持ち物を、元の場所へ戻し、雪だるまを、落ち着いた状態にする(レイアウトを変える前の、あとかたづけ)。 */
  function resetRuntime() {
    if (player) { player.stop(); player = null; handNote.L.seen = handNote.R.seen = false; }
    queue = []; cur = null; curStep = null; pending = null; me.walking = false; me.activity = 'idle'; me.carry = null; cam.locked = false;
    pcReset();
    kbHome.parent.add(kbObj); homePose(kbObj, kbHome); synthHome.parent.add(bigSynth.group); homePose(bigSynth.group, synthHome);
    scene.add(book); book.visible = false; bookObj.setOpen(false); flapPivot.visible = false; flapOn = false;
    scene.add(tape); tape.visible = false;
    for (const [pad, h] of [[padA, tvStand.padHome], [padB, tvStand.padHomeB]]) { tvStand.group.add(pad); pad.position.set(h.x, h.y, h.z); pad.rotation.set(0, h.ry, 0); pad.scale.setScalar(1); }
    scene.add(kettle.group); kettle.group.position.y = 0.014; kettle.group.rotation.set(0, 0, 0); kettle.group.scale.setScalar(1);
    scene.add(cup.root); cup.root.position.copy(CUP_REST); cup.root.rotation.set(0, faceYaw, 0); cup.tilt.rotation.x = 0; cup.liquid.visible = true;
    scene.add(headset.group); headset.group.position.copy(headsetRest.p); headset.group.quaternion.copy(headsetRest.q); headset.group.scale.copy(headsetRest.sc);
    if (lamp.isOn()) lamp.setOn(false);
    dropIron(); radioOn = radioAudio.isOn() && !isBroken(layout, 'radio'); radio.setKnob(radioOn); radio.setLit(radioOn); if (!layout.byId.radio && radioAudio.isOn()) radioAudio.stop(); // 鳴っている間は、そのまま(行動を止めても、ラジオは、止めない)。ラジオを部屋から外したら、止める
     spark.visible = false; lastReachV = null; // v1.147
    Object.assign(world, { cupAt: layout.byId.cup ? 'desk' : 'none', headset: layout.byId.headset ? 'desk' : 'none', synthAt: 'wall', lampOn: false, tvBlue: 0 });
    const seat = seatOf(SPOTS);
    Object.assign(me, { seat: seat.seat, x: seat.x, z: seat.z, y: seat.y, yaw: seat.yaw, sitK: 1, lean: 0 });
  }
  /** 落ち着く席(ソファ。無ければ、パソコンの前)。 */
  function seatOf(S) { const c = ['sofa', 'sofa2', 'armchair'].find((id) => S[id]); return c ? { seat: c, ...S[c].seat, y: S[c].seatY, yaw: S[c].yaw } : { seat: 'chair', ...S.chair.seat, y: S.chair.seatY, yaw: S.chair.yaw }; } // ソファが無い部屋では、パソコンの前
  /** 置いてある家具だけを見せ、置き場所へ動かす(部品は、全部、既定の場所で作ってあるので、既定の場所からの動き分だけ、動かす)。 */
  function applyLayout(L) { layout = L; SPOTS = L.spots; SHELVES = L.shelves; positionParts(L); resetRuntime(); }
  /** 部品の、見える・見えない・置き場所だけを、L に合わせる(行動は、そのまま。編集画面の、ドラッグ中の見た目用)。 */
  // ---- v1.127.3: デスク一式の枠(机を動かすと、机・モニター・椅子・キーボード・マウスパッド・卓上ライト・ミキサー・マイク・ソーサー・明かりが、いっしょに動く)
  const deskXf = (L) => { const p1 = (L && L.byId && L.byId.desk && L.byId.desk.place) || DESK0; return { p0: DESK0, p1, dry: p1.ry - DESK0.ry }; };
  let deskXfNow = deskXf(null);
  const frame3 = (xf, v) => { const [x, z] = rotY(v.x - xf.p0.x, v.z - xf.p0.z, xf.dry); return new V3(xf.p1.x + x, v.y, xf.p1.z + z); }; // 既定の机の場所で書いた点 → いまの机の場所の点
  const viewXf = (v) => { const a = frame3(deskXfNow, new V3(v.pos[0], v.pos[1], v.pos[2])), b = frame3(deskXfNow, new V3(v.target[0], v.target[1], v.target[2])); return clampView({ pos: [a.x, a.y, a.z], target: [b.x, b.y, b.z], fov: v.fov }); };
  const sameView = (a, b) => !!a && !!b && a.fov === b.fov && a.pos.every((x, i) => Math.abs(x - b.pos[i]) < 1e-6) && a.target.every((x, i) => Math.abs(x - b.target[i]) < 1e-6);
  const deskView = (v) => viewXf(cloneView(v)); // 机に付く画角(モニター・顔)を、いまの机の場所へ
  let wipeDeskRel = false; // ワイプの画角が、机に付く標準の画角(モニター・顔)か。そうなら、机に合わせて動く。「自分で決めた画角」は、そのまま
  const currentWipeView = () => (wipeDeskRel ? viewXf(wipeView) : wipeView);
  function applyDeskFrame(L) {
    const xf = deskXf(L); deskXfNow = xf; const [rx0, rz0] = rotY(xf.p0.x, xf.p0.z, xf.dry);
    deskSet.rotation.y = xf.dry; deskSet.position.set(xf.p1.x - rx0, 0, xf.p1.z - rz0); deskSet.updateMatrixWorld(true); wireDesk(); wirePower(L); wireTv(L);
    const ch = L && L.spots && L.spots.chair; if (ch) { chairX = ch.seat.x; chairZ = ch.seat.z; faceYaw = ch.yaw; fx = Math.sin(faceYaw); fz = Math.cos(faceYaw); rx = -Math.cos(faceYaw); rz = Math.sin(faceYaw); }
    CUP_REST.copy(deskPoint(0.92, -0.62, deskTopY + 0.042));
    { const q = frame3(xf, new V3(DESK_SND0.x, DESK_SND0.y, DESK_SND0.z)); DESK_SND.x = q.x; DESK_SND.y = q.y; DESK_SND.z = q.z; }
    headsetRest.p.copy(frame3(xf, headsetRest0.p)); headsetRest.q.copy(new Q4().setFromAxisAngle(new V3(0, 1, 0), xf.dry).multiply(headsetRest0.q));
    { const mp = deskPoint(MOUSE_F + pcOp.mouseDf, MOUSE_R + pcOp.mouseDr, deskTopY + 0.051); mouseMesh.position.set(mp.x, mp.y, mp.z); mouseMesh.rotation.y = faceYaw + 0.12 + pcOp.mouseDr * 1.5; } // マウスは、枠に入れていない(毎コマ、現在の椅子から置く)
    if (!editMode && inWipe && wipeDeskRel && wipeView) setView(currentWipeView()); // 机に付く画角は、机について行く
  }
  /**
   * v1.127.5: ワイプから部屋(全画面)へ戻る時のカメラ(ワイプへ入る前の、自由なカメラ)を、机を動かした分だけ、同じようにずらし、雪だるまが見えなければ、見える位置へ動かす。
   * (机を動かしたあと、ワイプから戻ると、誰もいない窓際を写していた。)机を動かしていなければ、そのまま。
   */
  function reframeSnap(sn) {
    if (!sn.xf || (sn.xf.p1.x === deskXfNow.p1.x && sn.xf.p1.z === deskXfNow.p1.z && sn.xf.p1.ry === deskXfNow.p1.ry)) return sn;
    const unframe = (xf, v) => { const [x, z] = rotY(v.x - xf.p1.x, v.z - xf.p1.z, -xf.dry); return new V3(xf.p0.x + x, v.y, xf.p0.z + z); }, map = (v) => frame3(deskXfNow, unframe(sn.xf, v));
    const d = new V3(-Math.sin(sn.yaw) * Math.cos(sn.pitch), Math.sin(sn.pitch), -Math.cos(sn.yaw) * Math.cos(sn.pitch)), tgt = sn.pos.clone().addScaledVector(d, 3), a = map(sn.pos), b = map(tgt);
    const r = ensureVisible(clampView({ pos: [a.x, a.y, a.z], target: [b.x, b.y, b.z], fov: sn.fov }), camera.aspect || 16 / 9, { x: me.x, z: me.z, y: me.y, seat: me.seat, yaw: me.yaw }, layout), c = viewToCam(r.view);
    return { pos: new V3(r.view.pos[0], r.view.pos[1], r.view.pos[2]), yaw: c.yaw, pitch: c.pitch, fov: c.fov, xf: deskXfNow };
  }
  // ---- v1.172: 配線。机の上の線(HDMI・USB・マイク)は机と一緒に動く。電源は、一番近い壁のコンセントへ引き直す
  const cableMat = keep(new THREE.MeshBasicMaterial({ color: 0x15161b })), plateMat = keep(new THREE.MeshBasicMaterial({ color: 0xe9e4d8 }));
  const cableGeo = (pts, rad) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.15), 48, rad, 5);
  const OUTLETS = [[ROOM.x0 + 0.03, 0.75, Math.PI / 2], [ROOM.x1 - 0.03, 1.0, -Math.PI / 2], [-1.0, ROOM.z0 + 0.03, 0], [-2.4, ROOM.z1 - 0.03, Math.PI]];
  for (const [x, z, ry] of OUTLETS) {
    const o = new THREE.Group(); o.position.set(x, 0.32, z); o.rotation.y = ry; scene.add(o);
    o.add(new THREE.Mesh(keep(new THREE.BoxGeometry(0.14, 0.2, 0.02)), plateMat));
    for (const y of [-0.045, 0.045]) for (const dx of [-0.022, 0.022]) { const slot = new THREE.Mesh(keep(new THREE.BoxGeometry(0.01, 0.032, 0.008)), cableMat); slot.position.set(dx, y, 0.013); o.add(slot); }
  }
  let powerCable = null, wired = false, usbCable = null, micCable = null;
  const pcPort = (x, y) => { deskPc.updateMatrix(); return new V3(x, y, -0.27).applyMatrix4(deskPc.matrix); }; // 背面の端子(机の枠の座標)
  function wireDesk() {
    if (wired || !deskPc) return; wired = true;
    const add = (pts, rad) => { const c = new THREE.Mesh(keep(cableGeo(pts, rad)), cableMat); deskSet.add(c); return c; };
    const hdmi = pcPort(0.06, 0.45), mon = new V3(-1.2 - 0.05 * Math.sin(0.96), deskTopY + 0.3, 0.82 - 0.05 * Math.cos(0.96));
    add([hdmi, new V3(hdmi.x - 0.08, 0.66, hdmi.z - 0.14), new V3(-1.55, deskTopY - 0.06, 0.45), new V3(mon.x - 0.14, deskTopY + 0.05, mon.z - 0.1), mon], 0.012);
    const mx = mixer.group.position, usb = pcPort(-0.05, 0.3), y = deskTopY + 0.042;
    usbCable = add([new V3(mx.x - 0.08, y, mx.z - 0.05), new V3(mx.x - 0.45, y, mx.z - 0.3), new V3(-1.7, y, 0.3), new V3(-1.75, deskTopY - 0.12, 0.08), new V3(usb.x - 0.05, usb.y, usb.z - 0.12), usb], 0.008);
    const m = deskPoint(1.25, 0.58, y);
    micCable = add([m, new V3((m.x + mx.x) / 2 + 0.07, y, (m.z + mx.z) / 2 + 0.07), new V3(mx.x + 0.07, y, mx.z)], 0.008);
  }
  /** 機器の背面の点 a(世界の座標)から、床を通って、一番近いコンセントへ。 */
  function plug(a) {
    let best = null; for (const o of OUTLETS) if (!best || Math.hypot(o[0] - a.x, o[1] - a.z) < Math.hypot(best[0] - a.x, best[1] - a.z)) best = o;
    const n = [Math.sin(best[2]), Math.cos(best[2])], foot = new V3(best[0] + n[0] * 0.08, 0.016, best[1] + n[1] * 0.08), drop = new V3(a.x + (foot.x - a.x) * 0.12, 0.016, a.z + (foot.z - a.z) * 0.12);
    const c = new THREE.Mesh(cableGeo([a, drop, new V3((drop.x + foot.x) / 2, 0.016, (drop.z + foot.z) / 2), foot, new V3(best[0] + n[0] * 0.04, 0.27, best[1] + n[1] * 0.04)], 0.016), cableMat); scene.add(c); return c;
  }
  let tvCable = null, rcaDone = false;
  function wireTv(L) {
    if (tvCable) { scene.remove(tvCable); tvCable.geometry.dispose(); tvCable = null; }
    if (!rcaDone) { // ゲーム機 → テレビの背面(赤・白・黄)。ゲーム機の子にして、ゲーム機と一緒に出し入れする
      rcaDone = true; const con = tvStand.con, at = (x, y, z) => new V3(x, y, z).sub(con.position);
      [0xd8303a, 0xf2f2ee, 0xf2c62e].forEach((color, i) => { const dx = i * 0.03; con.add(new THREE.Mesh(keep(cableGeo([at(-0.5 + dx, 0.415, -0.1), at(-0.46 + dx, 0.39, -0.24 - dx), at(-0.2, 0.39, -0.34 - dx), at(-0.06, 0.48 + dx, -0.5)], 0.008)), keep(new THREE.MeshBasicMaterial({ color })))); });
    }
    if (L && L.byId && !L.byId.tvStand) return;
    tvStand.group.updateMatrixWorld(true); tvCable = plug(tvStand.group.localToWorld(new V3(0.3, 0.5, -0.62)));
  }
  function wirePower(L) {
    const has = (id) => !L || !L.byId || !!L.byId[id]; // ミキサー・マイクが置かれていない時は、その線も出さない
    if (usbCable) { usbCable.visible = has('mixer'); micCable.visible = has('mixer') && has('mic'); }
    if (powerCable) { scene.remove(powerCable); powerCable.geometry.dispose(); powerCable = null; }
    if (!deskPc || (L && L.byId && !L.byId.desk)) return;
    deskSet.updateMatrixWorld(true); powerCable = plug(deskSet.localToWorld(pcPort(-0.07, 0.12)));
  }

  // ---- v1.130: ドールハウスの中の、縮小した部屋(mountMiniature)の準備。光の一覧・南の壁に付く物の一覧は、配置が変わる時だけ、作り直す ----
  let mini = null, layoutVersion = 0, miniCacheData = null;
  const _mqP = new V3(), _mqQ = new THREE.Quaternion(), _mqS = new V3(), _mqQi = new THREE.Quaternion(), _mqCp = new V3(), _mqCq = new THREE.Quaternion(), _mqCs = new V3(), miniCam = new THREE.PerspectiveCamera(); // v1.132: 縮小した部屋を描くための、部屋の座標のカメラ(使い回し)
  function miniCache() {
    if (miniCacheData && miniCacheData.ver === layoutVersion) return miniCacheData;
    const lights = []; scene.traverse((o) => { if (o.isLight) lights.push(o); });
    const shl = collectShell(), south = [], bb = new THREE.Box3(), ctr = new V3(); scene.updateMatrixWorld(true);
    for (const o of scene.children) { // 中心が、南の壁ぎわ(ドアのある側。南の壁・ドア・壁に付く本棚や絵)の物。雪だるまは、除く
      if (o.isLight || o === rig || o === camera || o === deskSet) continue; bb.setFromObject(o); if (bb.isEmpty()) continue; bb.getCenter(ctr); if (ctr.z > ROOM.z1 - 0.45) south.push(o);
    }
    miniCacheData = { ver: layoutVersion, lights, south, shell: shl }; return miniCacheData;
  }
  // v1.135: 床の色・壁紙の色(room_state.decor)。部屋の材質の色を替えるだけ(ワイプも、ドールハウスの中のミニチュアも、同じ材質を使うので、いっしょに替わる)
  function applyWindowView(k) {
    const key = k === 'B' && FEATURES.windowViewEurope ? 'B' : 'A'; /* v1.147: ヨーロッパの街は、オフ(feature-flags.js) */ if (key === windowViewKey) return; for (const o of cityObjs) o.visible = false; windowViewKey = key; city = key === 'B' ? cityB : cityA; cityObjs = key === 'B' ? cityBObjs : cityAObjs;
    if (!editMode) for (const o of cityObjs) o.visible = true; if (opts.getOutside) { try { const o = opts.getOutside(); if (o) city.setOutside(o); } catch (e) { /* 準備前 */ } } city.forceHour && city.update(0, 0.016, new Date(), camera);
  }
  function applyDecor(d) { const q = d || DEFAULT_DECOR; wallMat.color.setHex(wallPreset(q.wall).color); if (room.floorMat) room.floorMat.color.setHex(floorPreset(q.floor).color); }
  function positionParts(L) {
    layoutVersion++; applyDeskFrame(L); applyDecor(L.decor); applyWindowView(L.windowView);
    for (const [id, pt] of Object.entries(PARTS)) {
      const f = L.byId[id], on = !!f;
      for (const o of pt.objs) o.visible = on;
      for (const l of pt.lights) l.visible = on;
      if (on) {
        const par = FURNITURE_BY_ID[id].attachedTo, pe = par && L.byId[par] ? par : null; // 他の家具に付く物(ランプ=低い本棚)は、付く家具の動きについて行く
        const p0 = DEFAULT_LAYOUT.byId[pe || id].place, p1 = pe ? L.byId[pe].place : f.place;
        if (p0.wall) { // 壁の飾り: 壁に沿って動かす。v1.135: 別の壁へも移せる(壁の面の点 P0 → P1 への、回転+移動。向きは、移った壁の内側を向く)
          const w1 = p1.wall || p0.wall, dth = WALL_YAW[w1] - WALL_YAW[p0.wall], P0 = wallPoint(p0.wall, p0.u), P1 = wallPoint(w1, p1.u), dy = p1.y - p0.y;
          for (const fo of pt.follow) {
            const [rx, rz] = rotY(fo.x0 - P0.x, fo.z0 - P0.z, dth); fo.obj.position.set(P1.x + rx, fo.y0 + dy, P1.z + rz);
            if (Math.abs(dth) < 1e-9) fo.obj.quaternion.copy(fo.q0); else if (!fo.obj.isLight) fo.obj.quaternion.setFromAxisAngle(Y_UP, dth).multiply(fo.q0);
          } } // 同じ壁なら、これまでどおり、壁に沿った平行移動と、同じ結果
        else for (const fo of pt.follow) { const m = rigidMove({ x: fo.x0, z: fo.z0 }, p0, p1); fo.obj.position.x = m.x; fo.obj.position.z = m.z; if (!fo.obj.isLight) { if (fo.tilted) fo.obj.quaternion.setFromAxisAngle(Y_UP, p1.ry - p0.ry).multiply(fo.q0); else fo.obj.rotation.y = fo.ry0 + (p1.ry - p0.ry); } } // v1.127.4: 寝かせた敷物(傾いた向きの物)は、世界の上向きの軸で回す(rotation.y を足すと、傾く)。ふつうの物は、従来どおり
      }
    }
    pickRoots.length = 0; pickRoots.push(...pickBase); for (const [id, pt] of Object.entries(PARTS)) if (L.byId[id]) pickRoots.push(...pt.picks);
  }

  // ---- v1.127: ドールハウスの編集画面(俯瞰)のための、部屋の側の入り口 ----
  //   部屋の殻(天井・4つの壁)は、箱(BoxGeometry)で、そのまま scene に、置いてある。初めて編集に入る時に、位置で、見分ける。
  let shell = null;
  function collectShell() {
    if (shell) return shell; shell = { ceiling: [], N: [], S: [], W: [], E: [] }; scene.updateMatrixWorld(true);
    const bb = new THREE.Box3(), e = 0.03;
    for (const o of scene.children) {
      if (!o.isMesh || !o.geometry || o.geometry.type !== 'BoxGeometry') continue; bb.setFromObject(o);
      if (bb.min.y >= ROOM.h - e) shell.ceiling.push(o);
      else if (bb.max.z <= ROOM.z0 + e && bb.max.z - bb.min.z < 0.25) shell.N.push(o);
      else if (bb.min.z >= ROOM.z1 - e && bb.max.z - bb.min.z < 0.25) shell.S.push(o);
      else if (bb.max.x <= ROOM.x0 + e && bb.max.x - bb.min.x < 0.25) shell.W.push(o);
      else if (bb.min.x >= ROOM.x1 - e && bb.max.x - bb.min.x < 0.25) shell.E.push(o);
    }
    return shell;
  }
  /** 編集中: カメラが、部屋の、壁の外にあるとき、その壁だけ、隠す(ドールハウスのように、中が見える)。天井は、いつも隠す。 */
  function updateShell() {
    const sh = collectShell(), p = camera.position;
    for (const o of sh.ceiling) o.visible = false;
    for (const o of sh.N) o.visible = !(p.z < ROOM.z0);
    for (const o of sh.S) o.visible = !(p.z > ROOM.z1);
    for (const o of sh.W) o.visible = !(p.x < ROOM.x0);
    for (const o of sh.E) o.visible = !(p.x > ROOM.x1);
  }
  let camSaved = null; // 編集に入る前の、カメラ(終わったら、戻す)
  function setEditMode(on) {
    on = !!on; if (on === editMode) return; editMode = on;
    if (on) {
      camSaved = { pos: cam.pos.clone(), yaw: cam.yaw, pitch: cam.pitch, fov: cam.fov }; resetRuntime(); if (launched) seatAtPc(); editAuto = false; editBusy = false; endAllPinches(); grab = createGrab(); heldPose = null; interactive = false; drag = null; pinch = null; ptrs.clear(); keysDown.clear(); canvas.style.cursor = 'default'; // 雪だるまは、席で、ひと休み
      for (const o of cityObjs) o.visible = false; patch.visible = false; renderer.setClearColor(0x15141b, 1); collectShell(); updateShell();
    } else {
      editAuto = false; editBusy = false; grab = createGrab(); heldPose = null; if (grabShock) { snow.setShock(null); grabShock = false; }
      if (camSaved) { cam.pos.copy(camSaved.pos); cam.yaw = camSaved.yaw; cam.pitch = camSaved.pitch; cam.fov = camSaved.fov; camSaved = null; cam.tween = null; applyCamera(); }
      for (const o of cityObjs) o.visible = true; renderer.setClearColor(0x1c1a24, 1);
      const sh = collectShell(); for (const k of Object.keys(sh)) for (const o of sh[k]) o.visible = true;
    }
  }
  /** 画面上の位置(clientX/Y)から、カメラの光線 { o:[x,y,z], d:[x,y,z] }。絵の外なら null。 */
  function rayFromClient(clientX, clientY) {
    const r = canvas.getBoundingClientRect(); if (!r.width || !r.height) return null;
    const k = Math.max(r.width / size.w, r.height / size.h), iw = size.w * k, ih = size.h * k, ox = r.left + (r.width - iw) / 2, oy = r.top + (r.height - ih) / 2;
    ndc.set(((clientX - ox) / iw) * 2 - 1, -(((clientY - oy) / ih) * 2 - 1)); if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) return null;
    camera.updateMatrixWorld(true); ray.setFromCamera(ndc, camera); const o = ray.ray.origin, d = ray.ray.direction;
    return { o: [o.x, o.y, o.z], d: [d.x, d.y, d.z] };
  }
  /** 編集中のカメラ(位置・見る点・画角)。 */
  function setEditCamera(pos, target, fov) { const c = viewToCam({ pos, target, fov: fov || 46 }); cam.pos.set(pos[0], pos[1], pos[2]); cam.yaw = c.yaw; cam.pitch = c.pitch; cam.fov = c.fov; cam.tween = null; applyCamera(); }
  /** 編集中の見た目(家具の位置)だけを、L に合わせる。雪だるまは、L の席へ(行動は、していない)。確定は、setLayout。 */
  function previewLayout(L) { positionParts(L); if (me.seat === 'chair' && L.spots.chair) { const c = L.spots.chair; Object.assign(me, { x: c.seat.x, z: c.seat.z, yaw: c.yaw }); } } // 椅子に座っている雪だるまは、机についていく。それ以外は、動かさない(確定は commitLayout)
  /** ゲームを遊んでいる姿勢(椅子に座り、ヘッドセットを付けて、パソコンを操作する)。startAtPc と同じ。カメラは、動かさない。 */
  function seatAtPc() {
    launched = true; screenState.mode = 'game'; Object.assign(me, { seat: 'chair', x: SPOTS.chair.seat.x, z: SPOTS.chair.seat.z, y: SPOTS.chair.seatY, yaw: SPOTS.chair.yaw, sitK: 1, lean: 0, activity: 'pcgame', carry: null, walking: false });
    putLocal(headset.group, snow.headGroup, new V3(), Q0.clone(), ONE.clone()); world.headset = 'head';
  }
  /** その場に、立つ(行動は、していない)。 */
  function standAt(x, z) { Object.assign(me, { seat: null, x, z, y: 0, sitK: 0, lean: 0, activity: 'idle', carry: null, walking: false }); }
  /**
   * 編集中: 家具の配置を、確定して、行動に反映する(家具の見た目・行動の元のレイアウト)。
   * つまんだあと(editAuto)の雪だるまは、いまの場所に、立ったまま(家具の中なら、近くの空きへ)、行動を選び直す。それまでは、席(パソコンの前 / ソファ)のまま。
   */
  function commitLayout(L) {
    const was = { x: me.x, z: me.z };
    layout = L; SPOTS = L.spots; SHELVES = L.shelves; positionParts(L); resetRuntime();
    if (editAuto) { const p = nearestFree(L, was.x, was.z, { margin: 0.25 }) || nearestFree(L, SPOTS.chair.side.x, SPOTS.chair.side.z, { margin: 0.25 }) || { x: SPOTS.chair.side.x, z: SPOTS.chair.side.z }; standAt(p.x, p.z); autoIdle = 0; autoWait = 2 + rand() * 2; }
    else if (launched) seatAtPc();
  }
  // ---- v1.127.3: 雪だるまを、上から、つまむ(ドールハウスの編集画面)
  const GRAB_R = 0.4;
  /** 光線が、雪だるまに当たるか。当たれば { t, point:[x,y,z], pos:{x,z} }(円柱で、近似)。 */
  function snowmanHit(r) {
    const y0 = me.seat || grab.active ? me.y : 0, y1 = y0 + 1.35, ox = r.o[0] - me.x, oz = r.o[2] - me.z, dx = r.d[0], dz = r.d[2], a = dx * dx + dz * dz, cand = []; let best = null;
    if (a > 1e-12) { const b = 2 * (ox * dx + oz * dz), c = ox * ox + oz * oz - GRAB_R * GRAB_R, disc = b * b - 4 * a * c; if (disc >= 0) { const sq = Math.sqrt(disc); cand.push((-b - sq) / (2 * a), (-b + sq) / (2 * a)); } }
    if (Math.abs(r.d[1]) > 1e-9) for (const yy of [y0, y1]) cand.push((yy - r.o[1]) / r.d[1]); // 上と下の面
    for (const t of cand) { if (!(t > 0)) continue; const y = r.o[1] + r.d[1] * t, px = ox + dx * t, pz = oz + dz * t; if (y < y0 - 1e-6 || y > y1 + 1e-6 || px * px + pz * pz > GRAB_R * GRAB_R + 1e-6) continue; if (!best || t < best.t) best = { t, point: [r.o[0] + dx * t, y, r.o[2] + r.d[2] * t], pos: { x: me.x, z: me.z } }; }
    return best;
  }
  function grabSnowman() { if (!editMode || grab.active) return false; const x = me.x, z = me.z; resetRuntime(); standAt(x, z); grab.start(x, z); heldPose = grab.step(0); return true; }
  const clampRoom = (x, z) => ({ x: Math.max(ROOM.x0 + 0.3, Math.min(ROOM.x1 - 0.3, x)), z: Math.max(ROOM.z0 + 0.3, Math.min(ROOM.z1 - 0.3, z)) });
  function moveGrabbed(x, z) { if (!grab.held) return; const c = clampRoom(x, z); grab.setTarget(c.x, c.z); }
  function liftGrabbed(d) { grab.addLift(d); }
  /** 離す: いまの真下へ。そこが、家具の中なら、近くの空きへ落ちる。そのあと、雪だるまは、自由行動を始める。 */
  function releaseSnowman() {
    if (!grab.held) return false; const p = heldPose || { x: me.x, z: me.z }, c = clampRoom(p.x, p.z);
    const land = isFree(layout, c.x, c.z, 0.25) ? c : (nearestFree(layout, c.x, c.z, { margin: 0.25 }) || { x: SPOTS.chair.side.x, z: SPOTS.chair.side.z });
    grab.release(land.x, land.z); editAuto = true; return true;
  }
  /** 毎コマ(編集中): つままれている・落ちている雪だるまを、進める。 */
  function stepGrab(dt) {
    if (!grab.active) { heldPose = null; return; }
    heldPose = grab.step(dt); me.x = heldPose.x; me.z = heldPose.z; me.y = heldPose.lift; me.seat = null; me.sitK = 0; me.walking = false; me.activity = 'idle';
    if (heldPose.landed > 0.3) sfx('place', null, { kind: 'soft', weight: 0.25 }); // ぽよん
    if (!grab.active) { me.y = 0; heldPose = null; autoIdle = 0; autoWait = 2 + rand() * 2; }
  }
  function setEditBusy(v) { editBusy = !!v; if (editBusy) me.walking = false; }

  // ---- 外へ見せるもの ----
  const api = {
    canvas, renderer, scene, camera, snow, me,
    update,
    render() { renderer.render(scene, camera); },
    updateSquish(dt) { squish.update(dt); },
    capturePortrait() { return (portraitCanvas = renderPortrait({ renderer, scene, camera, out: portraitCanvas, restore: () => renderer.render(scene, camera) })); }, // v1.167
    /**
     * v1.130: ドールハウスの中に、縮小した本物の My Room を、立体のまま、置く。ゲーム側が、ドールハウスを描く、その瞬間だけ、部屋の中身(光以外の、一番上の物すべて)を、
     * holder(縮尺と位置を持つ入れ物。ゲームの scene の中)へ、移す。描き終えたら unmountMiniature で、部屋の scene へ、すぐ戻す。
     * 家具・雪だるま・行動は、ワイプと、まったく同じ物(別の雪だるまも、別の行動も、作らない)。ドアのある側(南)の壁と、そこに付く物・天井・外の街は、見えなくする。
     * 部屋の光は、ゲームの側へ移さない(光の数が変わると、ゲームの描画が、毎回、組み直しになるため)。部屋の中は、ドールハウスの中の明かりが、照らす。
     */
    mountMiniature(holder) {
      if (mini || !holder || editMode) return false;
      const c = miniCache(), kids = scene.children.filter((o) => !o.isLight && o !== camera), rec = { kids, vis: [] };
      const hide = (o) => { if (o) { rec.vis.push([o, o.visible]); o.visible = false; } };
      for (const l of c.lights) hide(l);
      for (const o of c.south) hide(o); for (const o of c.shell.ceiling) hide(o); for (const o of c.shell.S) hide(o); for (const o of cityObjs) hide(o); hide(patch);
      for (const k of kids) holder.add(k);
      mini = rec; return true;
    },
    unmountMiniature() {
      if (!mini) return; const { kids, vis } = mini; mini = null;
      for (const k of kids) scene.add(k); for (let i = vis.length - 1; i >= 0; i--) vis[i][0].visible = vis[i][1];
    },
    isMiniatureMounted: () => !!mini,
    /**
     * v1.132: 縮小した My Room を、ゲームの描画器で、2回目の描画として、重ねて描く(部屋の中身を、ゲームの scene へ移さない)。
     *   v1.130〜v1.131 の方式(mountMiniature)は、毎コマ、部屋の中身を、ゲームの scene へ移して、同じ1回の描画で描いていたため、
     *   ・ゲームの太陽・月の光と、影(1024px で 50m を覆う。部屋は、約 1.3m に縮むので、影の1マスが、家具より大きい)が、ミニチュアに掛かり、
     *     プレイヤーが動く・昼夜が変わるたびに、明るさ・影が、ちらついた。
     *   ・ドールハウスの中の明かりと、My Room 自身の光が、二重に当たっていた(部屋の光は、ゲーム側へ移していなかった)。
     *   ・部屋の床が、ドールハウスの床と、同じ高さで重なり、奥行きの奪い合い(Zファイティング)が起きていた。
     *   今は、部屋の scene を、そのまま(親子関係は、一切変えずに)、本来の光(部屋自身の光だけ)で描く。カメラだけを、「家の位置・縮尺」に合わせた、部屋の座標のカメラにする
     *   (位置=家の逆変換、向き=家の向きの逆、near/far=縮尺の逆数。画面上の位置・奥行きは、ゲームの描画と、完全に同じなので、扉・壁・木との前後も、正しく隠れる)。
     *   ワイプ(別の描画器)と、同じ部屋の物・同じ光を使うので、見た目は、ワイプと同じ。見える・見えないの切り替え(南の壁・天井・外の街)だけ、描く間だけ行い、すぐ戻す。
     */
    renderMiniature(gameRenderer, gameCamera, holder) {
      if (!gameRenderer || !gameCamera || !holder || editMode || mini) return false;
      const c = miniCache(), vis = [];
      const hide = (o) => { if (o && o.visible) { vis.push(o); o.visible = false; } };
      for (const o of c.south) hide(o); for (const o of c.shell.ceiling) hide(o); for (const o of c.shell.S) hide(o); for (const o of cityObjs) hide(o); hide(patch);
      holder.updateWorldMatrix(true, false); holder.matrixWorld.decompose(_mqP, _mqQ, _mqS); const s = _mqS.x || 1;
      _mqQi.copy(_mqQ).invert();
      gameCamera.updateWorldMatrix(true, false); gameCamera.matrixWorld.decompose(_mqCp, _mqCq, _mqCs);
      miniCam.position.copy(_mqCp).sub(_mqP).applyQuaternion(_mqQi).divideScalar(s); miniCam.quaternion.copy(_mqQi).multiply(_mqCq);
      miniCam.fov = gameCamera.fov; miniCam.aspect = gameCamera.aspect; miniCam.near = gameCamera.near / s; miniCam.far = gameCamera.far / s; miniCam.zoom = gameCamera.zoom || 1;
      miniCam.view = gameCamera.view ? { ...gameCamera.view } : null; // v1.169: 縦録画の区画(view offset)を、引き継ぐ
      miniCam.updateProjectionMatrix(); miniCam.updateMatrixWorld(true);
      const prevAuto = gameRenderer.autoClear, prevBg = scene.background, prevFog = scene.fog;
      const prevReset = gameRenderer.info.autoReset; gameRenderer.autoClear = false; gameRenderer.info.autoReset = false; scene.background = null; scene.fog = null; // 色・深度は、消さない(ゲームの描画の上に、重ねる)。背景・霧は、部屋のものを、使わない
      try { gameRenderer.render(scene, miniCam); } finally { gameRenderer.autoClear = prevAuto; gameRenderer.info.autoReset = prevReset; scene.background = prevBg; scene.fog = prevFog; for (const o of vis) o.visible = true; }
      return true;
    },
    setSize(w, h) { size = { w: Math.max(2, w | 0), h: Math.max(2, h | 0) }; renderer.setSize(size.w, size.h, false); camera.aspect = size.w / size.h; applyCamera(); },
    keyEvent(e, down) { onKey(e, down); },
    clearKeys() { keysDown.clear(); },
    setAudioMode(m) { if (audio) audio.setMode(m); }, // 'room'(全画面)=通常の音量 / 'wipe'=小さく
    setInteractive(v) { interactive = !!v; if (!interactive) { endAllPinches(); drag = null; pinch = null; ptrs.clear(); keysDown.clear(); if (opts.onHover) opts.onHover(null, 0, 0); } canvas.style.cursor = interactive ? 'grab' : 'pointer'; },
    /** クリックされたもの { type:'book'|'keyboard'|'monitor'|'sofa'|'snowman', shelf? } に応じて、雪だるまを動かす。 */
    act(p) {
      if (!p) return;
      autoIdle = 0; autoWait = 10 + rand() * 8; // クリックされたら、自動行動の待ち時間は、数え直し
      if (p.type === 'snowman' && nap.k > 0.6) return; // v1.166: 寝ている時は、起こさずに、ふにゅっと
    if (p.type === 'snowman') { if (!curStep && !queue.length) { joyT = 1.6; snow.triggerActionSwing(); } return; }
      if (curStep && curStep.t === 'do' && curStep.what === 'pc' && !(me.activity === 'pcgame')) return; // ゲームのサイトへ行く最中は、ほかの操作を受けない(数秒)
      let action = p;
      if (p.type === 'sofa') { if (me.seat === 'sofa' && !curStep && !queue.length) { napTimer.sleepNow(); return; } action = { type: 'sofa' }; } // 座っている時にソファをクリックすると、横になる
      nap.want = p.type === 'sofa'; // ソファをクリックして座らせたら、そのまま昼寝
      if (curStep && ATOMIC.has(curStep.t)) { pending = action; queue = []; return; } // 立つ・座る・取る・置く の途中は、終わってから
      const steps = planAction(action, stateNow(), rand, layout);
      if (!steps.length) { if (action.type === 'repair') notice('repairNone'); return; }
      if (action.type === 'radio' && !isBroken(layout, 'radio')) radioAudio.prepare(); // 音源の読み込みは、クリックの時に始めておく(スイッチを押す頃には、準備ができている)
      if (curStep && curStep.t === 'do' && curStep.what !== 'pc') me.activity = 'idle';
      cam.locked = false; setQueue(steps); pending = null;
    },
    /** ゲームの画面(160×90 の縮小コピー)を、パソコンの画面に映す。 */
    setGameFrame(c) { screenState.gameFrame = c; },
    /** 置いてある家具のレイアウトを、あとから変える(ドールハウスで編集したあと)。雪だるまは、いまの行動をやめて、ソファでくつろぐ(ソファが無ければ、パソコンの前)。持ち物は、元の場所へ戻る。 */
    setLayout(L) { applyLayout(L || DEFAULT_LAYOUT); },
    /** v1.187: 本棚(ドアの左右)の上に、建築の小さな写しを飾る。 */
    setDisplays(map) {
      const sig = JSON.stringify(map); if (sig === displaySig) return; displaySig = sig;
      for (const g of displays.splice(0)) g.parent.remove(g);
      for (const [slot, x] of SHELF_SLOTS) {
        const cells = decodeBuild(map[slot]); const shelf = shelfGroups.get(slot.split(':')[0]);
        if (!cells || !shelf) continue;
        const top = FURNITURE_BY_ID['shelf' + slot.split(':')[0]].foot.h;
        const span = (k) => [Math.min(...cells.map((c) => c[k])), Math.max(...cells.map((c) => c[k] + BUILD_PARTS[c.t].size['xyz'.indexOf(k)]))];
        const [x0, x1] = span('x'), [z0, z1] = span('z'), [, y1] = span('y');
        const S = Math.min(0.04, 0.42 / (x1 - x0), 0.32 / (z1 - z0), 0.55 / y1); // 棚に収まる大きさ
        const g = new THREE.Group(); g.position.set(x, top, 0);
        const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); g.add(m); return m; };
        add(displayGeo.stand, displayMat[2], 0, 0.008, 0);
        const glass = glassMaterial(); g.userData.slot = slot; g.userData.glass = glass;
        for (const c of cells) {
          const d = BUILD_PARTS[c.t], m = partMesh(c.t, S, displayMat[(c.x + c.y + c.z) % 2], glass);
          m.position.set((c.x + d.size[0] / 2 - (x0 + x1) / 2) * S, 0.016 + (c.y + d.size[1] / 2) * S, (c.z + d.size[2] / 2 - (z0 + z1) / 2) * S); g.add(m);
        }
        if (litSlots.has(slot)) glass.emissive.setHex(0xffb347), glass.opacity = 0.95;
        shelf.add(g); displays.push(g);
      }
    },
    getLayout: () => layout,
    hasShelf: (key) => { const g = shelfGroups.get(key); return !!g && g.visible; }, // v1.192
    // v1.127: ドールハウスの編集画面
    setEditMode, isEditing: () => editMode, setEditCamera, rayFromClient, previewLayout, commitLayout, setEditBusy, snowmanHit, grabSnowman, moveGrabbed, liftGrabbed, releaseSnowman, isGrabbed: () => grab.active,
    /** 編集中: 家具を置いた音(位置には、よらない。大きさ・材質は、呼ぶ側が決める)。 */
    placeSound(kind, weight) { sfx('place', null, { kind, weight }); },
    /** 安全網の記録(中断した回数と、最後の理由)。 */
    safety: () => ({ ...safety }),
    /** いまのレイアウトで、選べる行動の種類。 */
    availableActions: () => availableActions(layout),
    /** ゲームを遊んでいる状態にする(部屋の演出を、とばして始める時)。雪だるまは、椅子に座って、ゲームを遊んでいる。 */
    startAtPc() {
      launched = true; screenState.mode = 'game'; Object.assign(me, { seat: 'chair', x: SPOTS.chair.seat.x, z: SPOTS.chair.seat.z, y: SPOTS.chair.seatY, yaw: SPOTS.chair.yaw, sitK: 1, activity: 'pcgame', carry: null, walking: false });
      putLocal(headset.group, snow.headGroup, new V3(), Q0.clone(), ONE.clone()); world.headset = 'head';
      queue = []; curStep = null; setView(deskView(WIPE_VIEWS.monitor)); cam.locked = false;
    },
    /** ワイプになる時(instant=true なら、動きなしで)・全画面の部屋へ戻る時に、呼ぶ。 */
    /** v1.127.4: 編集を終えて、ワイプへ戻る時: ワイプの画角(机に付く標準の画角・自分で決めた画角)に、雪だるまが映っていなければ、見える位置へカメラを動かす(すぐに)。 */
    reframeWipe() { if (!inWipe || editMode) return; const base = wipeView ? currentWipeView() : deskView(WIPE_VIEWS.monitor), r = ensureVisible(base, camera.aspect || 16 / 9, { x: me.x, z: me.z, y: me.y, seat: me.seat, yaw: me.yaw }, layout); setView(r.view); cam.tween = null; return r.moved; },
    enterWipe(instant) { if (inWipe) return; inWipe = true; freeSnap = camSnapshot(); cam.locked = false; if (wipeView) { const v = currentWipeView(); if (instant) setView(v); else tweenTo(v, 1.0); } },
    leaveWipe() { if (!inWipe) return; inWipe = false; if (freeSnap) tweenToSnap(reframeSnap(freeSnap), 1.0); },
    /** ワイプの画角を決める(設定)。ワイプの間なら、すぐ、そちらへ動く。 */
    setWipeCamera(v, instant) { wipeView = v ? clampView(cloneView(v)) : null; wipeDeskRel = !!v && [WIPE_VIEWS.monitor, WIPE_VIEWS.face].some((q) => sameView(v, q)); if (inWipe && wipeView && !editMode) { const w = currentWipeView(); if (instant) setView(w); else tweenTo(w, 0.8); } },
    getWipeCameraView() { return wipeView ? cloneView(currentWipeView()) : getCameraView(); },
    isInWipe: () => inWipe,
    isLaunched: () => launched,
    getActivity: () => me.activity,
    isBusy: () => !!curStep || queue.length > 0,
    /** カメラが、いま、決まった画角に固定されているか(モニターの場面)。 */
    /**
     * v1.150: 家具の部品を、複製して返す(地形に落ちている家具の見た目に使う)。部屋と同じ形・同じ大きさ(1:1)。
     * 返す group は、底面の中心が原点・上が +y。置いてあっても、置いてなくても、使える。
     * 戻り値: { group, height, radius } か、部品が無ければ null。
     */
    cloneFurniture(id, o = {}) {
      const f = FURNITURE_BY_ID[id], pt = PARTS[id]; if (!f || !pt || !pt.objs || !pt.objs.length) return null;
      if (o.world && id === 'floorRug') return createRolledRug({ toon, keep }); // v1.152: 地形に落ちている敷物は、巻いてある
      if (o.world && (id === 'booksF1' || id === 'booksF2')) return createBookBundle({ toon, keep, count: id === 'booksF1' ? 40 : 30, seed: id === 'booksF1' ? 3 : 7 }); // v1.153: 束ねた本
      const pl0 = (layout.byId[id] && layout.byId[id].place) || f.place;
      const pl = pl0.wall ? { ...wallPoint(pl0.wall, pl0.u), ry: WALL_YAW[pl0.wall] } : pl0, ry = pl.ry || 0; // 壁に付く物(振り子時計など)は、壁の点と向きに直す
      const inv = new THREE.Matrix4().makeRotationY(-ry).multiply(new THREE.Matrix4().makeTranslation(-pl.x, 0, -pl.z));
      const hide = []; if (o.world && (id === 'shelfF1' || id === 'shelfF2')) { const bk = shelfGroups.get(id === 'shelfF1' ? 'F1' : 'F2').userData.books; if (bk && bk.visible) { hide.push(bk); bk.visible = false; } } // v1.153: 地形に落ちている本棚は、空(本は、別の束)
      if (id === 'tvStand') { for (const o of [tvStand.con, padA, padB]) if (o && o.visible) { hide.push(o); o.visible = false; } } // テレビデオだけの見た目(ゲーム機は、別の家具)
      if (o.world) for (const d of displays) if (d.visible) { hide.push(d); d.visible = false; }
      scene.updateMatrixWorld(true);
      const g = new THREE.Group(); const m = new THREE.Matrix4();
      for (const o of pt.objs) { if (!o || o.isLine || o.isLight) continue; const c = o.clone(true); m.multiplyMatrices(inv, o.matrixWorld).decompose(c.position, c.quaternion, c.scale); c.visible = true; g.add(c); }
      for (const o of hide) o.visible = true;
      { const lights = []; g.traverse((o) => { if (o.isLight) lights.push(o); }); for (const l of lights) if (l.parent) l.parent.remove(l); } // 光源は、複製しない(世界の負荷になる)
      g.updateMatrixWorld(true); const bb = new THREE.Box3(), tmp = new THREE.Box3();
      g.traverseVisible((o) => { if (o.isMesh && o.geometry && o.material && o.material.visible !== false && !(o.isInstancedMesh && o.count === 0)) { tmp.setFromObject(o); if (!tmp.isEmpty()) bb.union(tmp); } });
      if (bb.isEmpty()) return null;
      const w = new THREE.Group(); w.add(g); g.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2); // 底面の中心を、原点へ
      const res = { group: w, height: bb.max.y - bb.min.y, radius: 0.5 * Math.hypot(bb.max.x - bb.min.x, bb.max.z - bb.min.z) };
      if (o.world) { // v1.152: 地形に落ちている状態の、見た目
        if (id === 'tvStand') { // 壊れているテレビデオ: 画面は、砂嵐(部屋の画面とは、別の画面。部屋で直しても、落ちている物は、砂嵐のまま)
          const ws = createTvScreen(); ws.setMode('static'); ws.update(0, 0.016); let swapped = false;
          g.traverse((m) => { if (m.isMesh && m.material && m.material.map === tvScreen.texture) { m.material = new THREE.MeshBasicMaterial({ map: ws.texture, toneMapped: false }); swapped = true; } });
          if (swapped) res.tick = (t, dt) => ws.update(t, dt);
        }
        if (id === 'floorLampR') { // スタンドライト: 消灯(傘は、光っていない色。部屋に置くと、点灯する)
          g.traverse((m) => { if (m.isMesh && m.material && m.material.isMeshBasicMaterial && m.material.color && m.material.color.getHex() === 0xffdca0) m.material = new THREE.MeshBasicMaterial({ color: 0x7d7466, side: THREE.DoubleSide }); });
        }
      }
      return res;
    },
    isCameraLocked: () => cam.locked,
    debug: { get rig() { return rig; }, get iron() { return { obj: kit.iron, held: ironHeld, aim: ironAim, glow: tipGlow.material.opacity }; }, get shell() { return collectShell(); }, get miniCache() { return miniCache(); }, get cam() { return cam; }, get parts() { return PARTS; }, get deskSet() { return deskSet; }, get armTgt() { return armTgt; }, get deskXf() { return deskXfNow; }, get layout() { return layout; }, get screenState() { return screenState; }, get feed() { return feedSt; }, get chat() { return chatSt; }, get lastEmote() { return lastEmote; }, get pcActive() { return pcActive; }, get autoCount() { return autoCount; }, get lastAuto() { return lastAuto; }, get gazeYaw() { return gazeYaw; }, get head() { return snow.headGroup; }, get pickRoots() { return pickRoots; }, get parts() { return PARTS; }, tvScreen, tvStand, padA, padB, kettle, tape, vhsPile, sofa2, OBJ, get wipeView() { return wipeView; }, getCameraView, get player() { return player; }, handNote, audio, world, ikErr, pcOp, pcDrink, synthHome, headsetRest, pickAt, setView, city, clock, bookObj, sideTable, bigSynth, lamp, lampLightPt, midi, headset, mixer, cup, nowFn, kbObj, book, kbHome, screenState, get launchedFlag() { return launched; }, get stepInfo() { return curStep && { t: curStep.t, what: curStep.what, at: curStep.at, from: curStep.from }; }, get queue() { return queue.map((s) => s.t); }, get step() { return curStep && curStep.t; }, cam, SHELVES, pathLength },
    dispose() {
      if (player) { player.stop(); player = null; }
      try { scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); for (const x of owned) if (x && x.dispose) x.dispose(); renderer.dispose(); renderer.forceContextLoss(); } catch (e) { /* もう、捨てられている */ }
    },
  };
  applyLayout(opts.layout || DEFAULT_LAYOUT); // 置いてある家具だけを見せる
  setView(DEFAULT_VIEW); api.setSize(size.w, size.h);
  if (opts.startAtPc) api.startAtPc();
  return api;
}
