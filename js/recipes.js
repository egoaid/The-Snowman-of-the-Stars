// recipes.js
// クラフトのレシピ(データ + 実行)。あまり作業ゲームにはしたくないので、レシピは少なく、
// 入力は1種類・出力は1種類という素直な形に絞っている。クラフトの画面(インベントリ内のクラフト)は
// まだ無い。ここではレシピと、全か無かで実行する関数だけを用意する。
//
// 流れ:  倒木(丸太) →[インベントリのクラフト]→ 木材×10 →[クラフト]→ 作業台 / チェスト
//        流れ星の「星」 →[クラフト]→ 星のかけら×10
//        (おもちゃ作りなどは、今後 作業台で。星のかけらが必要)
// 倒木は、丸太に変えずにそのまま置いて使うこともできる(橋・立てかけ。物理フェーズ)。
//
// 注意: 作業台・チェストに必要な木材の数は、ユーザー指定がまだ無いため暫定値(TENTATIVE)。

import { isKnownItem } from './items.js';
import { t } from './i18n.js';

export const LOG_TO_WOOD = 10;        // 倒木(丸太)1個 → 木材10個(ユーザー指定)
export const STAR_TO_SHARDS = 10;     // 星1個 → 星のかけら10個(ユーザー指定)
export const MOON_TO_SHARDS = 10;     // 月の石1個 → 月のかけら10個(v1.69。個数のユーザー指定はまだ無いので、星と同じ暫定値)
export const TENTATIVE = { batteryCoals: 2, batteryCopper: 1, rechargeShards: 1, craftingTableLogs: 1, chestWood: 8, chestShards: 2, campfireLogs: 1, campfireStones: 6, campfireCoals: 2, iglooSnowballs: 100 }; // 暫定値(v1.81: 作業台は丸太から直接作る)

export const RECIPES = [
  { id: 'moon_to_shards',  station: 'table', input: { id: 'moon_stone', count: 1 }, output: { id: 'moon_shard', count: MOON_TO_SHARDS }, tentative: true },
  { id: 'log_to_wood',      station: 'table', input: { id: 'log', count: 1 },   output: { id: 'wood', count: LOG_TO_WOOD } },
  // v1.185: 角材と立方体。解体すると、角材がそのまま戻る。
  { id: 'build_table',      station: 'table', inputs: [{ id: 'wood', count: 8 }, { id: 'star_shard', count: 1 }], output: { id: 'build_table', count: 1 } }, // v1.188
  { id: 'wood_lever',       station: 'table', input: { id: 'log', count: 1 },      output: { id: 'wood_lever', count: 1 } }, // v1.196
  { id: 'rock_to_stone',    station: 'table', input: { id: 'big_rock', count: 1 }, output: { id: 'stone_block', count: 8 } },
  { id: 'stone_to_glass',   station: 'table', input: { id: 'stone_block', count: 1 }, output: { id: 'glass', count: 4 } }, // v1.199
  { id: 'stone_to_tile',    station: 'table', input: { id: 'stone_block', count: 1 }, output: { id: 'roof_tile', count: 4 } }, // v1.201
  { id: 'log_to_beam',      station: 'table', input: { id: 'log', count: 1 },       output: { id: 'beam', count: 16 } },
  { id: 'log_to_board',     station: 'table', input: { id: 'log', count: 1 },       output: { id: 'board', count: 16 } }, // v1.190
  { id: 'wood_cube',        station: 'table', input: { id: 'beam', count: 12 },     output: { id: 'wood_cube', count: 1 } },
  { id: 'wood_cube_apart',  station: 'table', input: { id: 'wood_cube', count: 1 }, output: { id: 'beam', count: 12 } },
  { id: 'star_to_shards',   station: 'table', input: { id: 'star', count: 1 },  output: { id: 'star_shard', count: STAR_TO_SHARDS } },
  // v1.81: 作業台は、歩行モードの持ち物の画面で、丸太から直接作る。木材・かけら・チェストは、置いた作業台で作る(station: 'table')。
  { id: 'crafting_table',   station: 'inventory', input: { id: 'log', count: TENTATIVE.craftingTableLogs }, output: { id: 'crafting_table', count: 1 }, tentative: true },
  // v1.83: チェストは、置いた作業台で、木材と星のかけらから作る。
  // v1.95: 雪のかまくらは、置いた作業台で、雪玉100個から作る。
  { id: 'igloo',            station: 'table', input: { id: 'snowball', count: TENTATIVE.iglooSnowballs }, output: { id: 'igloo', count: 1 }, tentative: true },
  // v1.87: 焚き火は、置いた作業台で、丸太・小石・木炭から作る。
  { id: 'campfire',         station: 'table', inputs: [{ id: 'log', count: TENTATIVE.campfireLogs }, { id: 'stone', count: TENTATIVE.campfireStones }, { id: 'coal', count: TENTATIVE.campfireCoals }], output: { id: 'campfire', count: 1 }, tentative: true },
  { id: 'chest',            station: 'table', inputs: [{ id: 'wood', count: TENTATIVE.chestWood }, { id: 'star_shard', count: TENTATIVE.chestShards }], output: { id: 'chest', count: 1 }, tentative: true },
  // v1.99: 電池(単3乾電池6本ぶん)。木炭+銅鉱石で作る。なくなった電池は、月のかけらで再充電できる。
  { id: 'battery',          station: 'table', inputs: [{ id: 'coal', count: TENTATIVE.batteryCoals }, { id: 'copper_ore', count: TENTATIVE.batteryCopper }], output: { id: 'battery', count: 1 }, tentative: true },
  { id: 'battery_recharge', station: 'table', inputs: [{ id: 'battery_spent', count: 1 }, { id: 'moon_shard', count: TENTATIVE.rechargeShards }], output: { id: 'battery', count: 1 }, tentative: true },
  // v1.74: 星の松明(材料が2種類のレシピ。inputs)。端材(カット機能は保留中)ができたら、枝の代わりに使えるようにする。
  // v1.104: 松明の木(小枝3本 / 丸太1本で4本)。手に持って、燃えている焚き火を叩くと着火して、炎の松明になる。
  { id: 'torch_wood_twig',   station: 'inventory', input: { id: 'twig', count: 3 }, output: { id: 'torch_wood', count: 1 } },
  { id: 'torch_wood_log',    station: 'inventory', input: { id: 'log', count: 1 },  output: { id: 'torch_wood', count: 4 } },
  { id: 'star_torch',       station: 'inventory', inputs: [{ id: 'twig', count: 1 }, { id: 'star_shard', count: 1 }], output: { id: 'star_torch', count: 1 } },
  // v1.75: 丸太からも作れる。丸太は小枝より大きいので、1個から4本できる。
  { id: 'log_to_star_torch', station: 'inventory', inputs: [{ id: 'log', count: 1 }, { id: 'star_shard', count: 1 }], output: { id: 'star_torch', count: 4 } },
];
/** レシピの材料の一覧(1種類のレシピは input、複数は inputs)。 */
export function recipeInputs(r) { return r.inputs || [r.input]; }
// v1.72: レシピ名は、言語に合わせて辞書(recipe.<id>)から引く
for (const r of RECIPES) Object.defineProperty(r, 'name', { get: () => t(`recipe.${r.id}`), enumerable: true, configurable: true });

export function getRecipe(id) { return RECIPES.find((r) => r.id === id) || null; }

/** そのレシピを、いまのインベントリで作れるか(材料があり、出力が入る)。実際には作らない。 */
export function canCraft(inventory, recipeId) {
  const r = getRecipe(recipeId);
  if (!r) return false;
  return recipeInputs(r).every((i) => inventory.count(i.id) >= i.count);
}

/** レシピを実行する。全か無か(材料が足りない/出力が入らなければ何も変えずfalse)。 */
export function craft(inventory, recipeId) {
  const r = getRecipe(recipeId);
  if (!r || !isKnownItem(r.output.id) || !recipeInputs(r).every((i) => isKnownItem(i.id))) return false;
  if (r.inputs) return inventory.convertMany(r.inputs, r.output.id, r.output.count);
  return inventory.convert(r.input.id, r.input.count, r.output.id, r.output.count);
}

/** v1.86: 小さな岩(scale<0.5)を長押しで回収した時に出る小石の数。小さい岩ほど少なく、1〜3個。 */
export function pebblesFromRock(scale) { return scale < 0.33 ? 1 : scale < 0.42 ? 2 : 3; }
/** v1.86: 回収できる岩の大きさ(「登れる小さな岩」だけ。大きな岩は、川岸や世界の端の景色を作るので回収できない)。 */
export const ROCK_COLLECT_MAX_SCALE = 0.5;
