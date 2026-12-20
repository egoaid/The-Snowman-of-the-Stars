// dollhouse-box.js (v1.130) — 地形に落ちている・置けるドールハウス。ヨーロッパ製のアンティーク・ドールハウス風。
//   ・前面は、左右一対の観音開きの扉(蝶番で、手前・外側へ回って開く。スライドしない)。閉じている間は、中は見えない。
//   ・開いた扉の奥には、縮小した本物の My Room(立体)が入る。部屋は、`holder`(縮尺と位置を持つ入れ物)に、描く瞬間だけ、移される(intro-room.js の mountMiniature)。
//   ・屋根は、カーソルが重なると、蝶番を軸に、ほんの少し持ち上がる(クリックできる合図)。クリックで、屋根が開いて、模様替えの画面。
//   ・屋根の下の空洞は、屋根裏の床と、左右の切妻の壁で埋めてある。置くと、窓が暖かく光り、まわりを、ほんの少し照らす(夜は、少し強く)。
//   原点は、土台の底の中心。正面(扉のある側)は +z。部屋(7.5m×9.3m×3.3m)が、そのまま、縮尺 MINI_SCALE で、中に収まる大きさ。
import * as THREE from 'three';
import { getToonGradientMap } from './shading.js';
import { ROOM } from '../room-layout.js';

const MINI_LIFT = 0.006; // v1.132: 部屋の床を、ドールハウスの床より、6mm 上げる(同じ高さだと、奥行きの奪い合い(Zファイティング)で、床が、ちらつく)
export const MINI_SCALE = 0.175; // 部屋の縮尺(部屋の幅 7.5m → 約1.31m)
export const DOLLHOUSE = { width: 1.5, depth: 1.85, wallH: 0.72, baseH: 0.14, floorH: 0.03 };
const SLOPE = 0.45, FRONT_OPEN = 1.75, ROOF_OPEN = 1.05, HOVER_LIFT = 0.075, AUTO_CLOSE_ROOF = 2.4, AUTO_CLOSE_FRONT = 120;

export function createDollhouse() {
  const { width: W, depth: D, wallH: H, baseH: B, floorH: FH } = DOLLHOUSE;
  const flat = (c) => new THREE.MeshBasicMaterial({ color: c });
  const toon = (c, extra = {}) => new THREE.MeshToonMaterial({ color: c, gradientMap: getToonGradientMap(), ...extra });
  const M = { // 材質は、1つ1つの家ごとに作る(落ちている物と、置いた物で、光り方が、別々に)
    plinth: toon(0x5c3d24), plinth2: toon(0x7a5230), wall: toon(0xf1dfbd), trim: toon(0xfff6e2), door: toon(0x3f6b5a), doorDark: toon(0x2f5446),
    glass: toon(0xbfe1ff, { emissive: 0x2c4a66 }), roof: toon(0x4a5568, { emissive: 0x000000 }), roofDark: toon(0x343b49), brick: toon(0x9a4b3a), brickCap: toon(0x6f6a64), gold: toon(0xd8b24a, { emissive: 0x3a2c08 }),
    // v1.134: 中(壁紙・床・屋根裏の床)は、光に左右されない材質(MeshBasic)にした。外から当てる明かり・太陽で、部屋の中に、黄色い光だまりが、出なくなる(My Room の光だけが、部屋を照らす)。色は、陰になった時の、落ち着いた色。
    paper: flat(0x944c57), paper2: flat(0xa86b75), floor: flat(0xa88259), attic: flat(0x9a7549), step: toon(0xcfc6b4),
  };
  const group = new THREE.Group(), roof = new THREE.Group(), doorL = new THREE.Group(), doorR = new THREE.Group();
  const add = (parent, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  const box = (parent, w, h, d, mat, x, y, z) => add(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  const top = B + H, floorY = B + FH;

  // ---- 土台(段のある、台座)・階段 ----
  box(group, W + 0.18, 0.7, D + 0.18, M.plinth, 0, -0.35 + 0.001, 0); // v1.134: 土台の下の基礎。斜面で、高い側に合わせて置いても、低い側が、浮いて見えない(地面に埋まる)
  box(group, W + 0.2, 0.07, D + 0.2, M.plinth, 0, 0.035, 0); box(group, W + 0.1, 0.07, D + 0.1, M.plinth2, 0, 0.105, 0);
  for (let i = 0; i < 3; i++) box(group, 0.5 - i * 0.06, 0.045, 0.1, M.step, 0, 0.0225 + i * 0.045, D / 2 + 0.17 - i * 0.045); // 玄関の階段(手前が低い)
  // ---- 床・壁(左右・うしろ)・壁紙・屋根裏の床 ----
  // v1.132: 中(床・壁紙・屋根裏の床)は、ゲームの太陽の影を、受けない。影の1マスが約5cm(1024px で 50m)あり、ドールハウスの中では、粗い四角い影が、プレイヤーが動くたびに、這うように動いて、ちらついた。中は、自分の明かり(下の light)だけで、安定して照らす。
  const inner = (m) => { m.receiveShadow = false; return m; };
  inner(box(group, W - 0.1, FH, D - 0.1, M.floor, 0, B + FH / 2, 0));
  box(group, W, H, 0.06, M.wall, 0, B + H / 2, -D / 2 + 0.03); inner(box(group, W - 0.12, H - 0.04, 0.012, M.paper, 0, B + H / 2, -D / 2 + 0.066));   // うしろの壁と、壁紙
  for (const s of [-1, 1]) { box(group, 0.06, H, D, M.wall, s * (W / 2 - 0.03), B + H / 2, 0); inner(box(group, 0.012, H - 0.04, D - 0.1, M.paper2, s * (W / 2 - 0.066), B + H / 2, 0)); } // 左右の壁と、壁紙
  inner(box(group, W, 0.04, D, M.attic, 0, top, 0));                                                                                              // 屋根裏の床(屋根の下の空洞を、ふさぐ)
  // ---- 軒の帯(まわり)・左右の切妻の壁(三角)・屋根裏の丸窓 ----
  box(group, W + 0.12, 0.05, 0.07, M.trim, 0, top + 0.045, D / 2 + 0.03); box(group, W + 0.12, 0.05, 0.07, M.trim, 0, top + 0.045, -D / 2 - 0.03);
  for (const s of [-1, 1]) box(group, 0.07, 0.05, D + 0.12, M.trim, s * (W / 2 + 0.03), top + 0.045, 0);
  const rise2 = (D / 2 + 0.06) * Math.tan(SLOPE) * 0.98, tri = new THREE.Shape(); tri.moveTo(-(D / 2 + 0.05), 0); tri.lineTo(D / 2 + 0.05, 0); tri.lineTo(0, rise2); tri.closePath();
  for (const s of [-1, 1]) { const g = new THREE.ExtrudeGeometry(tri, { depth: 0.06, bevelEnabled: false }); g.rotateY(Math.PI / 2); g.translate(s * (W / 2 - 0.03) - 0.03, top + 0.07, 0); const m = new THREE.Mesh(g, M.wall); m.castShadow = true; m.receiveShadow = true; group.add(m); }
  for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.CircleGeometry(0.085, 14), M.glass); w.rotation.y = s * Math.PI / 2; w.position.set(s * (W / 2 + 0.005), top + 0.2, 0); group.add(w); }

  // ---- 前面: 左右一対の観音開きの扉。左右それぞれに蝶番(外側の縁)があり、手前・外側へ回って開く ----
  // v1.131: 扉の板は、蝶番(外側の縁)を原点とする入れ物 `inner` に作る。v1.130 までは、板の位置が、家の中心を基準に書かれたまま、蝶番の位置(外側の縁)へ足されていたため、
  //   閉じていても、板が、家の外(左右)へ、W/2 ずれていた(正面が開いたように見え、中が丸見え・開いても扉が、ただ横にあるだけだった)。`inner.position.x = -s*W/2` で、閉じた時に、正面の壁をちょうど埋める。
  const buildLeaf = (leaf, s) => {
    leaf.position.set(s * (W / 2), B, D / 2 - 0.03); group.add(leaf); const cx = s * (W / 4);
    const inner = new THREE.Group(); inner.position.x = -s * (W / 2); leaf.add(inner); leaf.userData.inner = inner;
    const box = (p, w, h, d, mat, x, y, z) => add(p, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
    box(inner, W / 2 - 0.004, H, 0.05, M.wall, cx, H / 2, 0);                                                    // 扉の板
    box(inner, 0.06, H, 0.07, M.trim, s * 0.03, H / 2, 0.01); box(inner, 0.06, H, 0.07, M.trim, s * (W / 2 - 0.03), H / 2, 0.01); // 柱(付け柱)
    for (const wx of [0.36, 0.58]) {                                                                              // 窓(2つ)
      box(inner, 0.17, 0.3, 0.03, M.trim, s * wx, 0.42, 0.03); box(inner, 0.125, 0.24, 0.02, M.glass, s * wx, 0.42, 0.048);
      box(inner, 0.125, 0.014, 0.025, M.trim, s * wx, 0.42, 0.056); box(inner, 0.014, 0.24, 0.025, M.trim, s * wx, 0.42, 0.056);
      box(inner, 0.21, 0.032, 0.06, M.trim, s * wx, 0.59, 0.04); box(inner, 0.2, 0.028, 0.07, M.trim, s * wx, 0.26, 0.05);
    }
    box(inner, 0.17, 0.5, 0.03, M.door, s * 0.115, 0.27, 0.035); box(inner, 0.12, 0.19, 0.02, M.doorDark, s * 0.115, 0.38, 0.055); box(inner, 0.12, 0.17, 0.02, M.doorDark, s * 0.115, 0.15, 0.055); // 玄関の扉(半分)と、板の飾り
    box(inner, 0.17, 0.07, 0.025, M.glass, s * 0.115, 0.56, 0.04);                                                // 玄関の上の明かり窓
    add(inner, new THREE.SphereGeometry(0.016, 8, 6), M.gold, s * 0.03, 0.27, 0.06);                              // ノブ
    // v1.131: 扉の裏側(開くと、手前・内側に向く面)。完成イメージのとおり、深緑の板に、枠と金のノブ。開いた扉が、左右に、はっきり見える
    box(inner, W / 2 - 0.03, H - 0.03, 0.02, M.door, cx, H / 2, -0.034);
    for (const [py, ph] of [[0.5, 0.26], [0.2, 0.26]]) { box(inner, 0.28, ph, 0.012, M.doorDark, cx - s * 0.1, py, -0.046); box(inner, 0.28, ph, 0.012, M.doorDark, cx + s * 0.2, py, -0.046); }
    add(inner, new THREE.SphereGeometry(0.016, 8, 6), M.gold, s * 0.04, 0.34, -0.052);                            // 裏のノブ
    for (const hy of [0.12, 0.36, 0.6]) { const hinge = add(inner, new THREE.CylinderGeometry(0.014, 0.014, 0.07, 8), M.gold, s * (W / 2 - 0.005), hy, 0.045); hinge.castShadow = false; } // 蝶番(外側の縁)
  };
  buildLeaf(doorL, -1); buildLeaf(doorR, 1);

  // ---- 屋根: うしろの軒を軸に、ふたのように持ち上がる。スレート調・ドーマー窓・煙突・棟の飾り ----
  roof.position.set(0, top + 0.07, -D / 2 - 0.06); group.add(roof);
  const span = D + 0.12, half = span / 2, rise = half * Math.tan(SLOPE), len = half / Math.cos(SLOPE), rw = W + 0.16;
  for (const side of [-1, 1]) { // -1: うしろの面 / +1: 前の面
    const cz = side < 0 ? half / 2 : half + half / 2, p = box(roof, rw, 0.045, len, M.roof, 0, rise / 2, cz); p.rotation.x = side < 0 ? -SLOPE : SLOPE;
    for (let k = 1; k < 9; k++) { const t = k / 9, zz = side < 0 ? t * half : half + t * half, yy = side < 0 ? t * rise : rise - t * rise; const row = box(roof, rw + 0.01, 0.012, 0.02, M.roofDark, 0, yy + 0.02, zz); row.rotation.x = side < 0 ? -SLOPE : SLOPE; } // スレートの段
  }
  box(roof, rw + 0.02, 0.05, 0.06, M.trim, 0, rise + 0.02, half);                                                  // 棟
  for (let i = -6; i <= 6; i++) add(roof, new THREE.SphereGeometry(0.016, 8, 6), M.gold, i * 0.115, rise + 0.065, half); // 棟の飾り(金の玉)
  for (const x of [-0.42, 0.42]) { // ドーマー窓(前の面)
    const zz = half + half * 0.55, yy = rise * (1 - 0.55), g = new THREE.Group(); g.position.set(x, yy, zz); roof.add(g);
    box(g, 0.2, 0.2, 0.17, M.wall, 0, 0.08, -0.02); box(g, 0.14, 0.14, 0.02, M.glass, 0, 0.09, 0.07); box(g, 0.16, 0.025, 0.04, M.trim, 0, 0.17, 0.07);
    for (const sd of [-1, 1]) { const rp = box(g, 0.15, 0.02, 0.2, M.roof, sd * 0.07, 0.2, -0.02); rp.rotation.z = -sd * 0.7; }
  }
  for (const x of [-0.58, 0.58]) { box(roof, 0.13, 0.34, 0.13, M.brick, x, rise - 0.02, half + 0.02); box(roof, 0.17, 0.04, 0.17, M.brickCap, x, rise + 0.17, half + 0.02); } // 煙突(左右)

  // ---- 中の部屋(縮小した本物の My Room)を入れる場所。部屋の中心(床の上)が、家の中心に来る。部屋は、描く瞬間だけ、ここへ移る ----
  const roomCx = (ROOM.x0 + ROOM.x1) / 2, roomCz = (ROOM.z0 + ROOM.z1) / 2;
  const holder = new THREE.Group(); holder.scale.setScalar(MINI_SCALE); holder.position.set(-roomCx * MINI_SCALE, floorY + MINI_LIFT, -roomCz * MINI_SCALE); group.add(holder);

  // ---- 光: 窓が、暖かく光り、まわりを、ほんの少し照らす ----
  // v1.134: 明かりは、家の「外・正面・やや上」に置く。これまでは、家の中(壁の裏側)にあり、(1) 外壁の表は、光の裏側になり、夜は、真っ黒・昼は、暗い緑に見えた。(2) 光が、部屋の床に、強い黄色い光だまりを作っていた。外へ出すと、正面の壁と、足もとが、自然に、暖かく照らされる(中の部屋は、My Room の光だけ)。
  const light = new THREE.PointLight(0xffc880, 0, 5.0, 1.8); light.position.set(0, B + H * 1.15, D / 2 + 1.5); group.add(light);
  let glow = 0, glowT = 0, night = 0, nightT = 0;

  let roofT = 0, roofA = 0, roofClose = 0, frontT = 0, frontA = 0, frontClose = 0, pending = null, hoverT = 0, hoverA = 0, hooks = { onOpen: null, onClose: null };
  const zones = { front: { x: 0, y: B + H * 0.5, z: D / 2 + 0.05 }, roof: { x: 0, y: top + 0.42, z: 0.05 } }; // クリックできる所(原点からの位置)
  const self = {
    group, roof, holder, zones, miniScale: MINI_SCALE, doorL, doorR,
    /** 屋根を開く(約 2.4 秒後に、自動で閉じる)。 */
    open() { if (roofT === 0 && hooks.onOpen) hooks.onOpen(); roofT = 1; roofClose = AUTO_CLOSE_ROOF; hoverT = 0; },
    close() { if (roofT === 1 && hooks.onClose) hooks.onClose(); roofT = 0; roofClose = 0; },
    isOpen: () => roofT === 1,
    /** 前面の扉(観音開き)を、開ける・閉める。開閉の途中のクリックは、いまの向きから、逆へ。開けたままでも、約2分で、自動で閉まる。 */
    openFront() { if (pending || roofT === 1) return; if (frontT === 0 && hooks.onOpen) hooks.onOpen(); frontT = 1; frontClose = AUTO_CLOSE_FRONT; }, // 編集へ進む途中(屋根が開いている間)は、開けない
    closeFront() { if (frontT === 1 && hooks.onClose) hooks.onClose(); frontT = 0; frontClose = 0; },
    toggleFront() { if (pending || roofT === 1) return; if (frontT) self.closeFront(); else self.openFront(); },
    isFrontOpen: () => frontT === 1,
    /** 扉が(少しでも)開いていて、中の部屋が見える(部屋を、中に、描く必要が、ある)か。 */
    wantsInterior: () => frontA > 0.05,
    /** 模様替えの画面へ。扉が開いていれば、先に閉じてから、屋根を開き、開いた瞬間に cb を呼ぶ(扉と屋根が、同時には、開かない)。 */
    requestEdit(cb) { if (pending) return; if (frontT || frontA > 0.02) { self.closeFront(); pending = cb || (() => {}); } else { self.open(); if (cb) cb(); } },
    /** カーソルが屋根に重なった。屋根が、蝶番を軸に、ほんの少し、持ち上がる(クリックできる合図)。屋根が開いている間・扉の操作の途中は、動かさない。 */
    setHover(on) { hoverT = on && roofT === 0 && !pending ? 1 : 0; },
    /** 置いた物は、窓が光り、まわりを、少し照らす(落ちている物は、光らない)。 */
    setGlow(on) { glowT = on ? 1 : 0; },
    setNight(n) { nightT = n ? 1 : 0; },
    setSoundHooks(h) { hooks = { onOpen: (h && h.onOpen) || null, onClose: (h && h.onClose) || null }; },
    settled: () => Math.abs(roofA - roofT) < 0.01 && Math.abs(frontA - frontT) < 0.01,
    hoverAmount: () => hoverA,
    /** 毎コマ。屋根・扉の角度を、目標へ、なめらかに。光を、なめらかに。 */
    update(dt) {
      if (roofClose > 0) { roofClose -= dt; if (roofClose <= 0) self.close(); }
      if (frontClose > 0) { frontClose -= dt; if (frontClose <= 0) self.closeFront(); }
      roofA += (roofT - roofA) * Math.min(1, dt * (roofT ? 7 : 5)); if (Math.abs(roofA - roofT) < 0.0005) roofA = roofT;
      hoverA += (hoverT - hoverA) * Math.min(1, dt * (hoverT ? 9 : 6)); if (Math.abs(hoverA - hoverT) < 0.0005) hoverA = hoverT;
      roof.rotation.x = -(ROOF_OPEN * roofA + HOVER_LIFT * hoverA * (1 - roofA)); M.roof.emissive.setHex(0x1b2436); M.roof.emissiveIntensity = Math.max(hoverA, 0.5 * glow * (0.35 + 0.65 * night)); // ほんの少し持ち上がり、少し明るくなる
      frontA += (frontT - frontA) * Math.min(1, dt * (frontT ? 4.5 : 5)); if (Math.abs(frontA - frontT) < 0.0005) frontA = frontT; doorL.rotation.y = -FRONT_OPEN * frontA; doorR.rotation.y = FRONT_OPEN * frontA;
      if (pending && frontA < 0.02) { const cb = pending; pending = null; self.open(); cb(); } // 扉が閉まりきってから、屋根を開く
      glow += (glowT - glow) * Math.min(1, dt * 3); night += (nightT - night) * Math.min(1, dt * 1.5);
      light.intensity = 2.0 * glow * (0.5 + 0.5 * night) * (1 + 1.3 * night); // 夜に強く。扉を開けても、変えない(中に、別の明かりを足さない)
      // v1.134: 光の当たらない面(側面・うしろ・屋根)も、真っ黒にならないよう、自分の、ごく弱い自己照明(夜ほど強め)。外観の色・形は、そのまま。
      const fill = glow * (0.35 + 0.65 * night); M.wall.emissive.setHex(0x3a2d1c); M.wall.emissiveIntensity = 0.55 * fill; M.trim.emissive.setHex(0x3a2d1c); M.trim.emissiveIntensity = 0.55 * fill; M.roofDark.emissive.setHex(0x1a2030); M.roofDark.emissiveIntensity = 0.5 * fill;
      M.glass.emissive.setHex(glow > 0.02 ? 0xffc27a : 0x2c4a66); M.glass.emissiveIntensity = glow > 0.02 ? 0.5 + 0.9 * glow * (0.6 + 0.4 * night) : 1;
    },
    dispose() { group.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); }); for (const k of Object.keys(M)) M[k].dispose(); },
  };
  return self;
}
