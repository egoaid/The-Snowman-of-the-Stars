import { decodeBuild, buildSvg, getBuildName } from './builds.js';
// items.js
// v1.43: アイテム定義を1か所に集約する。UI(ホットバー・インベントリ)・手に持つ見た目・
// スタック上限は、すべてここの定義だけを見る。新しい種類を足す時は、ITEM_DEFS に
// 1件追加すれば、インベントリ・ホットバーに出せる(手に持つ見た目は held-items.js に
// ビルダーを足す。無ければ何も持たない)。
//
// hand: そのアイテムを手に持つ時の手。'right' は「ホットバーで選んだ物」の手、
// 'left' は松明専用(左手は常に松明。カメラの視点によって手の割り当ては変えない)。

import { t, getLang } from './i18n.js';
import { furnitureName } from './room-names.js'; // v1.154: 地形に落ちている家具の名前

// v1.89: 木炭の絵(絵文字に石炭に合うものがないので、黒い角ばった塊を描く)。表示側は、iconSvg があればそれを使う。
export const COAL_ICON_SVG = '<svg viewBox="0 0 24 24" width="1em" height="1em" style="vertical-align:-0.14em" aria-hidden="true"><polygon points="3,16 7,9 13,8 15,14 11,19 5,19" fill="#2a2623"/><polygon points="7,9 13,8 12,12 8,13" fill="#4b443d"/><polygon points="12,13 17,7 22,11 21,18 15,20 13,17" fill="#34302b"/><polygon points="17,7 22,11 19,11" fill="#5e564d"/><polygon points="9,13 12,13 13,17 11,19 5,19 5,16 8,14" fill="#1d1a18"/><polygon points="14,14 21,18 15,20" fill="#1d1a18"/><polyline points="7,9 13,8" stroke="#8a8075" stroke-width="0.7" fill="none"/></svg>';

// v1.94: 雪玉の絵(白い球に、うすい青い影とハイライト)
export const SNOWBALL_ICON_SVG = '<svg viewBox="0 0 24 24" width="1em" height="1em" style="vertical-align:-0.14em" aria-hidden="true"><circle cx="12" cy="12.5" r="8.6" fill="#dfeaf6"/><path d="M12 21.1a8.6 8.6 0 0 0 8.2-11.4c-1.5 4.6-5.3 8.4-9.9 9.9a8.5 8.5 0 0 0 1.7 1.5z" fill="#b9cde3"/><ellipse cx="9" cy="8.8" rx="3.1" ry="2.1" fill="#ffffff" transform="rotate(-30 9 8.8)"/><circle cx="15.6" cy="15.2" r="0.9" fill="#ffffff"/></svg>';

// v1.99: 銅鉱石(暗い灰色の岩に、青緑の鉱脈)の絵
export const COPPER_ICON_SVG = '<svg viewBox="0 0 24 24" width="1em" height="1em" style="vertical-align:-0.14em" aria-hidden="true"><polygon points="3,16 6,9 12,7 16,10 15,17 8,19" fill="#4b4e53"/><polygon points="3,16 6,9 8,12 6,17" fill="#3a3d41"/><path d="M7 14 L11 10 L13 11 L9 16 Z" fill="#2fc3a8"/><path d="M12 15 L15 12 L16 13 L13 17 Z" fill="#35d4b8"/></svg>';

// v1.185: 角材(丸太1本から4本)と、角材12本で組んだ立方体の枠
export const BEAM_ICON_SVG = '<svg viewBox="0 0 24 24" width="1em" height="1em" style="vertical-align:-0.14em" aria-hidden="true"><polygon points="3,16 17,4 20,6 6,18" fill="#e0b27a"/><polygon points="6,18 20,6 20,10 6,22" fill="#b98550"/><polygon points="3,16 6,18 6,22 3,20" fill="#8c5f36"/></svg>';
export const WOOD_CUBE_ICON_SVG = '<svg viewBox="0 0 24 24" width="1em" height="1em" style="vertical-align:-0.14em" aria-hidden="true"><path d="M12 2.5 21 7.5V17L12 22 3 17V7.5ZM3 7.5 12 12.5 21 7.5M12 12.5V22M12 2.5V12M3 17 12 12M21 17 12 12" fill="none" stroke="#d3a06a" stroke-width="2" stroke-linejoin="round"/></svg>';
export const ITEM_DEFS = {
  wood_lever:  { id: 'wood_lever',  icon: '🪵', maxStack: 1,  category: 'tool',     hand: 'right' }, // v1.196
  big_rock:    { id: 'big_rock',    icon: '🪨', maxStack: 16, category: 'resource', hand: 'right' },
  glass:       { id: 'glass',       icon: '🪟', maxStack: 64, category: 'resource', hand: 'right' }, // v1.199
  roof_tile:   { id: 'roof_tile',   icon: '🧱', maxStack: 64, category: 'resource', hand: 'right' }, // v1.201
  stone_block: { id: 'stone_block', icon: '🧱', maxStack: 64, category: 'resource', hand: 'right' },
  board:     { id: 'board',     icon: '🟫', maxStack: 64, category: 'resource', hand: 'right' }, // v1.190: 板
  beam:      { id: 'beam',      icon: '🪵', iconSvg: BEAM_ICON_SVG,      maxStack: 64, category: 'resource', hand: 'right' },
  wood_cube: { id: 'wood_cube', icon: '🧊', iconSvg: WOOD_CUBE_ICON_SVG, maxStack: 16, category: 'resource', hand: 'right' },
  // 星: 流れ星が落ちたら拾える大きな星。木のてっぺんに飾ると、その木のどこにでもおもちゃを貼り付けられる。
  star:    { id: 'star',    icon: '★',  maxStack: 64, category: 'collectible', hand: 'right' },
  // 星のかけら: 星から作る(星1個 → 10個)。星より小さい。物と物を貼り付ける力があり、
  // おもちゃを木に飾る・木でおもちゃを作る・川に橋をかける時に使う。
  star_shard: { id: 'star_shard', icon: '✦', maxStack: 64, category: 'material', hand: 'right' },
  // v1.69: 月の石 / 月のかけら。月の石は、星のように時々空から降ってくる三日月の形の光る石で、地面に埋まっていることもある。
  //   (月面のクレーターができる時に生まれ、隕石として地球に落ちた物。今も降ってくるのは、この世界の謎の1つ。)
  //   星が「重力を与える」のに対し、月の石は「反重力」を持つ。月のかけらを丸太の組んだ物に貼ると、その物が少し宙に浮く。
  moon_stone: { id: 'moon_stone', icon: '🌙', maxStack: 64, category: 'collectible', hand: 'right' },
  moon_shard: { id: 'moon_shard', icon: '☾', maxStack: 64, category: 'material', hand: 'right' },
  // v1.104: 炎の松明。手に持つ(左手)・地面に置ける。消耗品で、短くなる4つの段階(torch → torch_2 → torch_3 → torch_4)で表し、最後は消える
  torch:   { id: 'torch',   icon: '🔥', maxStack: 1, category: 'utility',     hand: 'left' },
  torch_2: { id: 'torch_2', icon: '🔥', maxStack: 1, category: 'utility',     hand: 'left' },
  torch_3: { id: 'torch_3', icon: '🔥', maxStack: 1, category: 'utility',     hand: 'left' },
  torch_4: { id: 'torch_4', icon: '🔥', maxStack: 1, category: 'utility',     hand: 'left' },
  torch_wood: { id: 'torch_wood', icon: '🪵', maxStack: 16, category: 'material', hand: 'right' }, // 松明の木(手に持って、焚き火を叩くと着火)
  // v1.74: 星の松明。細い棒の先に星のかけらがついた松明(枝1+星のかけら1で作る)。Qキーで地面に立てて置ける。焚き火と同じくらい周りを照らす。
  star_torch: { id: 'star_torch', icon: '🌟', maxStack: 16, category: 'utility', hand: 'right' },
  log:     { id: 'log',     icon: '🪵', maxStack: 64, category: 'resource',    hand: 'right' },
  wood:    { id: 'wood',    icon: '🟫', maxStack: 64, category: 'resource',    hand: 'right' },
  stone:   { id: 'stone',   icon: '🪨', maxStack: 64, category: 'resource',    hand: 'right' },
  coal:    { id: 'coal',    icon: '⚫', iconSvg: COAL_ICON_SVG, maxStack: 64, category: 'resource',    hand: 'right' },
  iron:    { id: 'iron',    icon: '⛓️', maxStack: 64, category: 'resource',    hand: 'right' },
  diamond: { id: 'diamond', icon: '💎', maxStack: 64, category: 'resource',    hand: 'right' },
  // 置いて使う道具(まだ置く機能は無い。アイテムとしてだけ先に定義する)
  build_table: { id: 'build_table', icon: '🏗️', maxStack: 16, category: 'placeable', hand: 'right' },
  crafting_table: { id: 'crafting_table', icon: '🛠️', maxStack: 16, category: 'placeable', hand: 'right' },
  igloo: { id: 'igloo', icon: '🛖', maxStack: 4, category: 'placeable', hand: 'right' }, // v1.95: 雪玉100個から作る。置くと、雪が溶ける時期は約1分で消える
  tent: { id: 'tent', icon: '⛺', maxStack: 4, category: 'placeable', hand: 'right' }, // v1.92: たたんだテント。地形に落ちている
  snowball: { id: 'snowball', icon: '⚪', iconSvg: SNOWBALL_ICON_SVG, maxStack: 64, category: 'resource', hand: 'right' }, // v1.94: 雪が積もると、雪面から集められる。投げて遊べる
  campfire: { id: 'campfire', icon: '🔥', maxStack: 8, category: 'placeable', hand: 'right' }, // v1.87: 作業台で、丸太・小石・木炭から作る
  // v1.56: ハロウィンのジャック・オー・ランタン。手に持てて、置くと光り、頭の装備スロットに入れると雪だるまの頭になる。
  jack_o_lantern:  { id: 'jack_o_lantern',  icon: '🎃', maxStack: 16, category: 'wearable', equip: 'head', hand: 'right' },
  // v1.55 E5: 人の痕跡(説明はしない。拾えるが、何なのかは語らない)
  cassette_tape:   { id: 'cassette_tape',   icon: '📼', maxStack: 16, category: 'material', hand: 'right' },
  empty_can:       { id: 'empty_can',       icon: '🥫', maxStack: 32, category: 'material', hand: 'right' },
  colored_pencils: { id: 'colored_pencils', icon: '✏️', maxStack: 16, category: 'material', hand: 'right' },
  small_toy:       { id: 'small_toy',       icon: '🧸', maxStack: 16, category: 'material', hand: 'right' },
  twig:    { id: 'twig',    icon: '🌿', maxStack: 64, category: 'material', hand: 'right' },
  // v1.99: MIDIキーボード(内蔵音源なし。世界の自然物の音を奏でるための入力装置)と、その電池・材料
  record_player: { id: 'record_player', icon: '📻', maxStack: 1, category: 'material', hand: 'right' }, // v1.103: 回収できる(古いレコードプレーヤー)
  music_button:  { id: 'music_button',  icon: '🎹', maxStack: 1, category: 'utility' }, // v1.103: 演奏ボタン(MIDIキーボードを持っていると、ホットバーに自動で置かれる。選ぶと、キーボードが出る)
  midi_keyboard: { id: 'midi_keyboard', icon: '🎹', maxStack: 1, category: 'utility', hand: 'right' },
  battery:       { id: 'battery',       icon: '🔋', maxStack: 16, category: 'material', hand: 'right' }, // 単3乾電池6本ぶんのセット
  battery_spent: { id: 'battery_spent', icon: '🪫', maxStack: 16, category: 'material', hand: 'right' }, // 使い終わった電池(月のかけらで再充電)
  copper_ore:    { id: 'copper_ore',    icon: '🪨', iconSvg: COPPER_ICON_SVG, maxStack: 64, category: 'resource', hand: 'right' },
  chest:   { id: 'chest',   icon: '🧰', maxStack: 16, category: 'placeable', hand: 'right' },
  dollhouse: { id: 'dollhouse', icon: '🏠', maxStack: 1, category: 'placeable', hand: 'right' }, // v1.128: ドールハウス。地形に落ちている。置いてクリックすると、部屋の模様替えの画面が開く
};

// v1.72: 名前と説明は、言語に合わせて、読むたびに辞書(i18n/ja.js・en.js の item.<id>.name / .desc)から引く。
for (const id of Object.keys(ITEM_DEFS)) {
  Object.defineProperty(ITEM_DEFS[id], 'name', { get: () => t(`item.${id}.name`), enumerable: true, configurable: true });
  Object.defineProperty(ITEM_DEFS[id], 'description', { get: () => t(`item.${id}.desc`), enumerable: true, configurable: true });
}

/** 丸太1個から取れる木材の数。レシピの定義は recipes.js(互換のためここからも参照できる)。 */
export { LOG_TO_WOOD } from './recipes.js';

// ---- v1.154: 地形に落ちている家具は、拾うと、アイテム(家具アイテム)になって、インベントリに入る(チェストにも入れられる)。同時に、Dollhouse の「しまってある家具」に入る。
//   アイテムの id は 'furn_' + 家具の id。名前は、家具の名前(room-names.js)。1個ずつ(スタックしない)。
export const FURNITURE_ITEM_ICONS = { floorRug: '📜', shelfF1: '🗄️', shelfF2: '🗄️', sofa2: '🛋️', armchair: '💺', vhsPile: '📼', kettle: '🏋️', tvCushion: '⭕', floorLampR: '🪔', clock: '🕰️', plantCorner: '🪴', lampPumpkin: '🎃', tvStand: '📺', console: '🎮', synth: '🎹', radio: '📻', solderKit: '🔧', booksF1: '📚', booksF2: '📚' };
export const FURNITURE_ITEM_PREFIX = 'furn_';
export const furnitureItemId = (furnitureId) => FURNITURE_ITEM_PREFIX + furnitureId;
/** 家具アイテムの id から、家具の id へ(家具アイテムでなければ null)。 */
export const furnitureIdOfItem = (itemId) => (typeof itemId === 'string' && itemId.startsWith(FURNITURE_ITEM_PREFIX) && FURNITURE_ITEM_ICONS[itemId.slice(FURNITURE_ITEM_PREFIX.length)] ? itemId.slice(FURNITURE_ITEM_PREFIX.length) : null);
for (const fid of Object.keys(FURNITURE_ITEM_ICONS)) {
  const id = furnitureItemId(fid), def = { id, icon: FURNITURE_ITEM_ICONS[fid], maxStack: 1, category: 'furniture', hand: 'right', furnitureId: fid };
  Object.defineProperty(def, 'name', { get: () => furnitureName(fid, getLang()), enumerable: true, configurable: true });
  def.description = ''; // v1.159: 家具アイテムに、説明は、付けない(使い方は、設定画面の「マニュアル」にまとめた)
  ITEM_DEFS[id] = def;
}

export function getItemDef(id) { return ITEM_DEFS[id] || null; }
// v1.186: 建築は形ごとに別のアイテム。初めて現れた時(保存の読み込みも含む)に定義する
function registerBuild(id) {
  if (ITEM_DEFS[id]) return;
  const cells = decodeBuild(id); if (!cells) return;
  ITEM_DEFS[id] = { id, icon: '🏠', iconSvg: buildSvg(cells), maxStack: 16, category: 'placeable', hand: 'right' };
  Object.defineProperty(ITEM_DEFS[id], 'name', { get: () => getBuildName(id) || t('item.build.name', { n: cells.length }), enumerable: true });
  Object.defineProperty(ITEM_DEFS[id], 'description', { get: () => t('item.build.desc'), enumerable: true });
}
export function isKnownItem(id) { registerBuild(id); return Object.prototype.hasOwnProperty.call(ITEM_DEFS, id); }
export function maxStackOf(id) { const d = ITEM_DEFS[id]; return d ? d.maxStack : 0; }
