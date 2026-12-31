// held-items.js
// 右手(itemSocket)に持たせる、ホットバーで選んだ物の見た目。v1.43で全アイテム分に拡張。
// 手の割り当ては視点によらず固定: 右手=選択中のホットバーの物、左手=松明(snowman.js側のtorchSocket)。
//
// 新しいアイテムを追加するときは、items.jsに定義を足し、ここにビルダーを1つ足すだけでよい
// (ビルダーが無いアイテムは、手には何も持たない)。軽量なプリミティブだけで作る。

import * as THREE from 'three';
import { createStarGeometry } from './snowman.js';
import { FALLING_STAR } from '../config.js';
import { getItemDef } from '../items.js';
import { REMNANT_BUILDERS } from './remnants-visual.js';
import { createJackOLanternMesh } from './lantern.js';
import { createHeldStarTorch } from './star-torch.js'; // v1.74
import { createTentBundleMesh } from './tent-bundle.js'; // v1.92
import { createDollhouse } from './dollhouse-box.js'; // v1.128
import { ITEM_SHAPES } from './stone-items.js'; // v1.196
import { miniHouse } from './build-house.js'; // v1.194
import { createBuildTableMesh } from './build-mode.js'; // v1.188.1
import { createMidiKeyboard } from './midi-keyboard.js'; // v1.99
import { createCopperOreMesh } from './copper-ore.js'; // v1.99

const toon = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra });
const STAR_HOLD_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xffd700, fog: false });
const MATERIALS = {
  stone: toon(0x8b8d8f),
  coal: toon(0x26231f, { roughness: 0.6 }),
  iron: toon(0x9aa3ad, { roughness: 0.55, metalness: 0.35 }),
  diamond: toon(0xb8f0ff, { roughness: 0.15, metalness: 0.1, emissive: 0x2a6f80, emissiveIntensity: 0.35 }),
  log: toon(0x6b4a2b),
  logEnd: toon(0xc9a36b),
  wood: toon(0xb98a52),
  tableTop: toon(0x8a5a2b),
  chestBody: toon(0x8a5a2b),
  chestBand: toon(0x3d3d3d),
  snow: toon(0xf4f8fc, { roughness: 0.95 }),
};

function lump(geo, mat, lift) { const m = new THREE.Mesh(geo, mat); m.position.y = lift; m.castShadow = true; return m; }

/** 人の痕跡の見た目を、手に持てる大きさへ拡大して使う(同じ作り方。手の中で見えるよう、実物より大きく)。 */
function heldFromRemnant(defId, scale, lift = 0.09, tilt = 0.3) {
  const { group } = REMNANT_BUILDERS[defId]();
  group.scale.setScalar(scale);
  group.position.y = lift; group.rotation.z = tilt;
  const holder = new THREE.Group(); holder.add(group);
  return holder;
}

const HELD_ITEM_BUILDERS = {
  // v1.56: 小枝・人の痕跡・ジャック・オー・ランタンも、右手に持った時に見える
  twig: () => {
    const holder = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.3, 6), MATERIALS.log);
    stick.position.y = 0.1; stick.rotation.z = 0.35; stick.castShadow = true; holder.add(stick);
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.12, 5), MATERIALS.log);
    fork.position.set(0.05, 0.18, 0); fork.rotation.z = -0.5; holder.add(fork);
    return holder;
  },
  cassette_tape: () => heldFromRemnant('cassette_tape', 2.0, 0.05, 0.5),
  empty_can: () => heldFromRemnant('empty_can', 1.5, 0.0, 0.2),
  colored_pencils: () => heldFromRemnant('colored_pencils', 1.3, 0.0, 0.3),
  torch_wood: () => { // v1.104: 松明の木(先が、少し焦げた、まっすぐな木)
    const g = new THREE.Group(); const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.9 }), char = new THREE.MeshStandardMaterial({ color: 0x2b2018, roughness: 1 });
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.34, 8), wood); const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.024, 0.07, 8), char); tip.position.y = 0.2;
    g.add(stick, tip); g.position.y = 0.17; g.rotation.z = 0.5; const holder = new THREE.Group(); holder.add(g); return holder;
  },
  record_player: () => heldFromRemnant('record_player', 0.32, 0.0, 0.12), // v1.103
  jack_o_lantern: () => { const holder = new THREE.Group(); const j = createJackOLanternMesh(0.11); j.position.y = 0.11; holder.add(j); return holder; },
  star_torch: () => createHeldStarTorch(), // v1.74: 星の松明(手に持つと小さな松明が見える。周りは照らさない)
  star: () => new THREE.Mesh(createStarGeometry(FALLING_STAR.hatRadius * 1.3), STAR_HOLD_MATERIAL),
  // 星のかけら: 星より小さい(約55%)
  star_shard: () => new THREE.Mesh(createStarGeometry(FALLING_STAR.hatRadius * 0.7), STAR_HOLD_MATERIAL),
  build_table: () => { // v1.188.1: これが無いと、手に持てず、置けない
    const g = createBuildTableMesh(); g.scale.setScalar(0.11); g.position.y = 0.06;
    const holder = new THREE.Group(); holder.add(g); return holder;
  },
  crafting_table: () => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.16), MATERIALS.wood);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.18), MATERIALS.tableTop);
    top.position.y = 0.065;
    g.add(base, top); g.position.y = 0.08;
    const holder = new THREE.Group(); holder.add(g); return holder;
  },
  snowball: () => { const m = lump(new THREE.SphereGeometry(0.075, 10, 8), MATERIALS.snow, 0.07); return m; }, // v1.94
  igloo: () => { // v1.95: 手に持つ、小さな雪のドーム(入口つき)
    const g = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), MATERIALS.snow); g.add(dome);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.03), MATERIALS.coal); door.position.set(0, 0.02, 0.082); g.add(door);
    g.position.y = 0.03; const holder = new THREE.Group(); holder.add(g); return holder;
  },
  tent: () => { // v1.92: 手に持つ、たたんだテント
    const g = createTentBundleMesh(); g.scale.setScalar(0.2); g.rotation.y = Math.PI / 2; g.position.set(0, 0.0, 0.0);
    const holder = new THREE.Group(); holder.add(g); return holder;
  },
  dollhouse: () => { // v1.128: 手に持つ、小さなドールハウス
    const d = createDollhouse(), g = d.group; g.scale.setScalar(0.1); g.rotation.y = Math.PI / 2; g.position.set(0, 0.0, 0.0);
    const holder = new THREE.Group(); holder.add(g); return holder;
  },
  campfire: () => { // 手に持つ焚き火: 組んだ薪の小さな束と、石が2つ
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.15, 6), MATERIALS.wood);
      l.rotation.z = Math.PI / 2 - 0.5; l.rotation.y = (i / 3) * Math.PI * 2; l.position.set(Math.cos(i * 2.09) * 0.03, 0.05, Math.sin(i * 2.09) * 0.03); g.add(l);
    }
    for (let i = 0; i < 2; i++) { const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.03, 0), MATERIALS.stone); st.position.set(i ? 0.07 : -0.07, 0.025, i ? -0.03 : 0.035); g.add(st); }
    g.position.y = 0.05;
    const holder = new THREE.Group(); holder.add(g); return holder;
  },
  chest: () => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.14), MATERIALS.chestBody);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.205, 0.025, 0.145), MATERIALS.chestBand);
    band.position.y = 0.02;
    g.add(body, band); g.position.y = 0.08;
    const holder = new THREE.Group(); holder.add(g); return holder;
  },
  // v1.99: MIDIキーボード・電池・銅鉱石
  midi_keyboard: () => { const kb = createMidiKeyboard(); const g = kb.group; g.scale.setScalar(0.34); g.rotation.set(0.25, 0.5, 0); g.position.y = 0.1; const holder = new THREE.Group(); holder.add(g); return holder; },
  battery: () => {
    const g = new THREE.Group(); const m = new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.5 }), cap = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, roughness: 0.3, metalness: 0.6 });
    for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.1, 10), m); b.position.set((i - 1) * 0.046, 0, 0); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 8), cap); c.position.set((i - 1) * 0.046, 0.055, 0); g.add(b, c); }
    g.position.y = 0.08; g.rotation.z = 0.4; const holder = new THREE.Group(); holder.add(g); return holder;
  },
  battery_spent: () => {
    const g = new THREE.Group(); const m = new THREE.MeshStandardMaterial({ color: 0x6d6a66, roughness: 0.7 }), cap = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.5, metalness: 0.4 });
    for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.1, 10), m); b.position.set((i - 1) * 0.046, 0, 0); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 8), cap); c.position.set((i - 1) * 0.046, 0.055, 0); g.add(b, c); }
    g.position.y = 0.08; g.rotation.z = 0.4; const holder = new THREE.Group(); holder.add(g); return holder;
  },
  copper_ore: () => { const m = createCopperOreMesh(0.075, 3); m.position.y = 0.055; const holder = new THREE.Group(); holder.add(m); return holder; },
  stone: () => { const m = lump(new THREE.DodecahedronGeometry(0.085, 0), MATERIALS.stone, 0.06); m.scale.set(1, 0.85, 0.95); return m; },
  coal: () => { const m = lump(new THREE.DodecahedronGeometry(0.075, 0), MATERIALS.coal, 0.055); m.scale.set(1, 0.9, 1.05); return m; },
  iron: () => { const m = lump(new THREE.DodecahedronGeometry(0.078, 0), MATERIALS.iron, 0.055); m.scale.set(1.05, 0.85, 0.95); return m; },
  diamond: () => lump(new THREE.OctahedronGeometry(0.085, 0), MATERIALS.diamond, 0.07),
  log: () => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.24, 8), MATERIALS.log);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 8), MATERIALS.logEnd);
    cap.position.y = 0.122;
    g.add(body, cap);
    g.position.y = 0.09; g.rotation.z = 0.5;
    const holder = new THREE.Group(); holder.add(g);
    return holder;
  },
  wood: () => {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.035), MATERIALS.wood);
    plank.position.y = 0.09; plank.rotation.z = 0.4; plank.castShadow = true;
    const holder = new THREE.Group(); holder.add(plank);
    return holder;
  },
};

/** 指定の種類を右手に持たせるObject3Dを新しく作る。左手用(松明)・未知の種類・ビルダー無しはnull。 */
export function buildHeldItem(type) {
  if (ITEM_SHAPES[type]) return ITEM_SHAPES[type]();
  if (/^build[2345]?_/.test(type)) return miniHouse(type);
  const def = getItemDef(type);
  if (!def || def.hand !== 'right') return null;
  const build = HELD_ITEM_BUILDERS[type];
  return build ? build() : null;
}
