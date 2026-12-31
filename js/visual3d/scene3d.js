// scene3d.js
// Three.jsによる3Dシーンを統合する。
//
// 構成:
// - 地形(terrain.js): 高さ場を持ち、木・テント・焚き火はその高さを
//   実際にサンプリングして配置する(「木が川に立つ」等の矛盾が起きない)
// - 山脈(mountains3d.js): 360度を囲む円筒状の背景。ズーム・回転しても
//   「何も作っていない空間」が見えないようにする
// - 草・落ち葉(ground-detail.js): InstancedMeshで大量描画
// - 歩行モード(walk-controls.js): クリックでポインタロックし、WASDで移動

import { createSanta } from './santa.js';
import * as THREE from 'three';
import { OrbitControls } from '../../vendor/OrbitControls.js'; // v1.57: CDNをやめて同梱(three.js r160のもの)
import { buildTerrainMesh, terrainHeightAt, naturalHeightAt, TERRAIN_SIZE, configureFlattening } from './terrain.js';
import { ambientHeightAt, configureAmbientSeed } from './terrain-noise.js';
import { getWaterSurfaceAt } from './river.js';
import { createCameraGroundGuard, createDomeOcclusionGuard } from './camera-ground.js';
import { applyDefaultShadowFlags } from './shadow-flags.js';
import { snapShadowCenter } from './shadow-snap.js';
import { stepHeading, WANDER_MAX_TURN_RATE, resolveCircleCollisions, computeAvoidSteer as computeAvoidSteerFor, pushOutOfObstacles, buildIglooPostObstacles, isMakingProgress, planWallDetour } from './wander-nav.js';
import { buildRiverMesh, buildRiverbedMesh, getRiver, distanceToRiver, nearestRiverPoint, getWaterEdgeDistance, getWaterEdgeDistanceOnTerrain, RIVER_VISIBLE_RADIUS, setRiverVisibleRadius, setRiverControlPoints, generateRiverControlPoints, resetDefaultRiver, configureRiverWidthSeed } from './river.js';
import { createFish } from './fish.js';
import { computeSkyState, createCelestialBodies } from './daynight.js';
import { createStarfield } from './starfield.js';
import { createWeatherSystem, SNOW_DEPTH_MAX } from './weather.js';
import { createSeasonSystem, getSeasonLabel } from './season.js';
import { createPineTree, createFallenTree, placeOnTerrain, setLeafTint, setConiferSnow, createBroadleafTree, setBroadleafTint, setBroadleafSnow, applyBroadleafDefoliation, setBroadleafShapeParams } from './tree.js';
import { createLeafFallSystem, getSheddingIntensity } from './leaf-fall.js';
import { createRockCluster, placeRockOnTerrain } from './rocks.js';
import { createTent } from './tent.js';
import { createTentBundleMesh, TENT_BUNDLE } from './tent-bundle.js';
import { FEATURES } from './../feature-flags.js'; // v1.146: テント・レコードプレーヤーのオン/オフ
import { createIgloo, WALL_THICKNESS as IGLOO_WALL_THICKNESS } from './igloo.js';
import { createCampfire } from './campfire.js';
import { buildMountainScenery, buildHorizonFill, setMountainBrightness } from './mountains3d.js';
import { createGrassField, createFallenLeaves } from './ground-detail.js';
import { createPoppyField } from './flowers.js';
import { createPollinatorField, createBeehive, shouldPollinatorsBeActive } from './pollinators.js';
import { getToonGradientMap } from './shading.js';
import { createCameraDirector } from './camera-director.js';
import { createWalkControls, EYE_HEIGHT } from './walk-controls.js';
import { createSnowmanCharacter, createFirstPersonHands, createTorch } from './snowman.js';
import { createEmoteBrain } from './emote-brain.js'; // v1.73: 座る・寝るエモートの状態機械
import { makeRng, randRange, deriveSeed } from './rng.js';
import { createFallenWood, placeFallenWood, WOOD_PLAN_EXTRA, woodPhysicalProperties, woodMaterial, collisionDims } from './fallen-wood.js';
import { createLogObstacleManager, isWalkOver } from './log-obstacles.js';
import { createTraversal, createVerticalState, createClimbController, createTraversalFailureMemory, ACTION, climbDurationFor } from './traversal.js';
import { createStagnationWatchdog, createRepeatDetector, blockerSignature, findRescueSpot, hopPoint } from './wander-watchdog.js';
import { createFallingStarSystem, pickStarLandingSpot } from './falling-star.js';
import { houseDef, houseColliders, houseSurface, blocksAt, doorsOf, baseSpots, keepOnDeck } from './build-house.js';
import { pickPlots, PLOT } from './plots.js';
import { pryRock } from './stone-items.js';
import { routeFor, createPlay, clearPath, filmSpot } from './athletic.js';
import { createBuildMode, createBuildTableMesh } from './build-mode.js';
import { createBuildStore } from '../build-store.js';
import { decodeBuild, stoneFor } from '../builds.js';
import { ITEM_DEFS } from '../items.js';
import { getRecipe, recipeInputs, RECIPES, pebblesFromRock, ROCK_COLLECT_MAX_SCALE, TENTATIVE } from '../recipes.js'; // v1.69 / v1.74(recipeInputs)
import { createStarTorchMesh, tickStarTorch, setStarTorchFar, setStarTorchTilt, setStarTorchFlicker, STAR_TORCH } from './star-torch.js';
import { createButterflyVisit } from './butterfly-visit.js'; // v1.78: 寝ている雪だるまの鼻に蝶がとまる
import { createActivityLog } from './activity-log.js'; // v1.80: 活動ログ(歩いた経路と出来事を記録して、あとで解析する) // v1.74: 星の松明
import { createDebugLog } from './debug-log.js'; // v1.69: 動作確認用のログ(JSONで書き出せる)
import { createGlueTool } from './glue-tool.js'; // v1.71: 接着モード(位置と角度を決めて接着・再編集)
import { createShardSystem } from './shard-system.js'; // v1.69: 星のかけら・月のかけら(倒木を接着する・浮かせる)
import { createCrescentGeometry } from './moon-stone.js'; // v1.69: 月の石の形(三日月)
import { createMoonCollectFx } from './moon-collect-fx.js'; // v1.160: 月の石を回収した時の演出
import { createTreeDecorations, computeTreeTop, isDecorKind } from './tree-decor.js';
import { renderPortrait } from '../portrait-render.js'; // v1.167: 縦の録画
import { decemberStarBoost, decemberMoonBoost, moonBuriedCount } from '../december.js'; // v1.160: 12月の夜は、星がたくさん降る
import { createInteractionSystem } from './interaction.js';
import { buildHeldItem } from './held-items.js';
import { buildHandModel } from './item-icon-models.js'; // v1.164
import { createInventory } from '../inventory.js';
import { LOG_TO_WOOD, getItemDef, isKnownItem } from '../items.js';
import { createPhysics } from '../physics.js';
import { createFallenLogSystem, levelQuaternion, logBuryHeight, logMinClearance } from './fallen-log-system.js';
import { createCollectibleRegistry, COLLECTIBLE_KINDS } from '../collectibles.js';
import { createPouch } from '../pouch.js';
import { createDollhouse, DOLLHOUSE } from './dollhouse-box.js'; // v1.128: ドールハウス(地形に落ちている・置ける)
import { createBaseChest } from './chest.js'; // 置いたチェストの見た目と中身(v1.84: 世界に最初からあるチェストは廃止)
import { findFreePlacement, evaluatePlacement } from '../placement.js';
import { createPlacementGuide } from './placement-guide.js';
import { t as tr, getLang } from '../i18n.js';
import { planFurnitureDrops } from '../furniture-drops.js'; // v1.150: 地形に落ちている家具
import { createFurnitureField } from './furniture-drops-visual.js';
import { furnitureName } from '../room-names.js';
import { furnitureItemId, furnitureIdOfItem, FURNITURE_ITEM_PREFIX } from '../items.js'; // v1.154: 家具アイテム
import { createPressField } from './press-field.js';
import { createCoalField } from './coal-field.js';
import { pickClearings, CLEARING } from './clearings.js';
import { computeBufferSize } from './buffer-size.js';
import { iglooMeltStep, iglooScale, iglooIsSolid } from '../igloo-rules.js';
import { SNOWBALL, canGather, nextMelt, throwVelocity, stepSnowball } from '../snowball.js';
import { fireAction, fireStrength } from '../fire-rules.js';
import { GAME_DAY_REAL_SEC, SNOW_FRONT_DEPTH, SNOW_FRONT_FEATHER, SNOW_MIN_THICKNESS, snowFrontCutoff, snowMeltField } from '../snow-melt.js'; // v1.144
import { findHit, hitSway, stepSway, newSway, torchFlickerMul, fireDipMul } from '../snowball-targets.js';
import { createListenerRelative } from './listener-rel.js'; // v1.102
import { occlusionAmount, classifyEnvironment } from './audio-fx.js'; // v1.105: 遮蔽・環境の残響
import { pickNatureSource, keyToMidi } from '../music/notes.js';
import { createBattery, degradation, planInsert, PLAY_GRACE_SEC } from '../music/battery.js';
import { createMusicMemory } from '../music/memory.js';
import { createPerformer, createRainWatcher, createSongPlayer } from '../music/performer.js';
import { createBuilder, missingFor, gatherKindsFor } from '../builder.js';
import { TORCH_STAGES, isFireTorch, nextStage, stageScale, lifeOfStage, stageFromLife, createTorchBurn, TORCH_TOTAL_SEC } from '../torch.js';
import { canCraft, craft } from '../recipes.js';
import { createMidiKeyboard } from './midi-keyboard.js';
import { createMidiCable } from './midi-cable.js';
import { createCopperOreField } from './copper-ore.js';
import { STORM, isUnderCanopy, shelterSpot, createRainOnset, rollShelter, pickShelterStay, createStrikePlanner, shockPhase, shockPose, SHOCK_TOTAL } from '../storm-events.js';
import { createCraftingTableMesh, CRAFTING_TABLE } from './crafting-table.js';
import { createEquipment, EQUIP_SLOTS } from '../equipment.js';
import { createJackOLanternMesh, createLanternLightPool } from './lantern.js';
import { REMNANT_DEFS, planRemnants } from '../remnants.js';
import { createRemnantField } from './remnants-visual.js';
import { createEditMode } from './edit-mode.js';
import { applySessionMode, currentSessionMode } from '../session-mode.js';
import { APP, DECORATION, FALLING_STAR, MOON_STONE, SNOWMAN_STAR, SNOWMAN_COLLECT, INTERACTION, HOTBAR, INVENTORY, DROPS, readStarTestMode } from '../config.js';
import { createDropField } from './drop-field.js'; // v1.79: 落とし物
import { pickDropSpot } from '../drops.js';

export const BUFFER_WIDTH = 480;
export const BUFFER_HEIGHT = 270;

// --- Phase 2(2026-09): Playable Area / Boundary Zoneの正式な階層 ---
// Terrain Edge  : 地形メッシュそのものの外周(半径)。これは絶対に変えない基準。
// Boundary Zone : Playable AreaからTerrain Edgeまでの「森の壁」の帯。
//                 ここに木を密集させ、視界と歩みを自然に阻むことで、
//                 「見えない壁」ではなく「自然に奥へ行けなくなっている」
//                 感覚を作る。
// Playable Area : プレイヤーが自由に歩き回れる範囲。
// (以前は forestHalfSize という1つの値がこの3つの役割を兼ねていたが、
//  今回それぞれの役割ごとに明確な定数へ分離する)
export const TERRAIN_EDGE = TERRAIN_SIZE / 2;        // 80
export const PLAYABLE_RADIUS = TERRAIN_SIZE * 0.36;  // 57.6
export const BOUNDARY_OUTER = TERRAIN_EDGE - 3;      // 77(地形の際の少し内側まで木を生やす)

/**
 * 2026-09(地形自動生成フェーズ): 自動生成された川に対して、キャンプ
 * (大木・テント・焚き火・雪だるまのホーム)一式を安全に置ける場所を探す。
 * 「ユーザーは自然を直接モデリングするのではなく、自然に対する意図を
 * 入力する」という方針にならい、キャンプ同士の相対レイアウト(大木からの
 * オフセット)は既定のものをそのまま使い、「どこに置くか」だけを
 * 川からの距離・地形の傾斜をもとに自動選定する。
 * @param {number} seed
 * @param {{x:number,z:number,width:number}[]} riverSamples
 * @param {number} playableRadius
 * @returns {{x:number,z:number}}
 */
function pickCampAnchor(seed, riverSamples, playableRadius) {
  const rng = makeRng((seed ^ 0x9e3779b9) >>> 0 || 1);
  // 大木を原点とした時の、テント・焚き火・雪だるまホームの相対オフセット
  // (下のinitScene内の既定レイアウトと同じ値。ここでは安全確認用)
  const relativeOffsets = [
    { x: 0, z: 0 }, // 大木自身
    { x: 3.2, z: -1.6 }, // テント(camp)
    { x: 4.7, z: -7.1 }, // 焚き火(fire)
    { x: 7.2, z: 1.4 }, // 雪だるまホーム
  ];
  const MIN_RIVER_CLEARANCE = 6.5; // 各構造物の位置で、川岸からこれだけは離す
  const MAX_SLOPE = 0.9; // 2m進んだ時の高さ変化がこれを超えたら急すぎると判断

  let best = null;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < 60; attempt++) {
    const angle = rng() * Math.PI * 2;
    const dist = randRange(rng, playableRadius * 0.15, playableRadius * 0.55);
    const ax = Math.cos(angle) * dist;
    const az = Math.sin(angle) * dist;

    let minClearance = Infinity;
    let ok = true;
    for (const off of relativeOffsets) {
      const px = ax + off.x, pz = az + off.z;
      const { distance, width } = distanceToRiver(px, pz, riverSamples);
      const clearance = distance - width / 2;
      minClearance = Math.min(minClearance, clearance);
      if (clearance < MIN_RIVER_CLEARANCE) { ok = false; break; }
    }
    if (!ok) continue;

    const h0 = ambientHeightAt(ax, az);
    const hx = ambientHeightAt(ax + 2, az);
    const hz = ambientHeightAt(ax, az + 2);
    const slope = Math.max(Math.abs(hx - h0), Math.abs(hz - h0));
    if (slope > MAX_SLOPE) continue;

    const score = minClearance - slope * 6;
    if (score > bestScore) { bestScore = score; best = { x: ax, z: az }; }
  }
  // 60回試しても条件を満たす場所が見つからなければ、一番マシだった場所
  // (もしくは見つからなければ原点付近)を使う。完全に理想的でなくても
  // 「毎回同じ座標に固定で失敗する」よりはまし、という考え方。
  return best || { x: 0, z: 0 };
}


// 虫・鳥のアンビエンス配分を決めるための大まかな時間帯区分
// (見た目の空の色・明るさは daynight.js の連続的な補間を使う)
export function getTimeOfDay(hour) {
  if (hour >= 5 && hour < 8) return 'morning';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 19) return 'evening';
  return 'night';
}

export function initScene(mountEl, options = {}) {
  const scene = new THREE.Scene();
  // 2026-09: near=0.1のままだと遠景の深度精度がやや不足しがちなので0.15へ。
  // farは、太陽・月の見た目上の距離(RADIUS=280、実際の最大距離は約280.3m)
  // より余裕を持たせて320に設定している。
  const camera = new THREE.PerspectiveCamera(45, BUFFER_WIDTH / BUFFER_HEIGHT, 0.15, 320);

  // 2026-09: 太陽・月が山脈の手前に浮いて見える不具合の原因調査で、
  // 一時的に対数深度バッファ(logarithmicDepthBuffer)を試したが、この
  // プロジェクトは川の水面・草・ヒナゲシ・虹などカスタムShaderMaterialを
  // 複数使っており、対数深度バッファ対応のシェーダーチャンクを individually
  // 書き足さない限りそれらの深度計算が壊れて「見えなくなる」重大な副作用が
  // 出ることが判明したため(実際に花・川の水面が非表示になる不具合が発生)、
  // 対数深度バッファは使わない。実際の原因は深度精度ではなく幾何学的な
  // ものだったため、daynight.js側でRADIUSを見直して解決した。
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(BUFFER_WIDTH, BUFFER_HEIGHT, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.imageRendering = 'pixelated';
  renderer.domElement.style.display = 'block';
  mountEl.appendChild(renderer.domElement);

  // --- 地形自動生成モード(2026-09、オプション) ---
  // options.worldGen = { enabled: true, seed: <number> } が渡された場合のみ、
  // 地形の起伏・川の形をシードから生成し直す。渡されなければ、今までと
  // 完全に同じ固定の地形・川になる(デフォルトは一切変更なし)。
  // 2026-09(v1.33、オプション): 広葉樹の段数・枝分かれの本数・葉の塊の
  // 大きさを設定パネルから調整できるようにするための入り口。木を作る前
  // (この後のbigTreeBuilt/spawnForestTreeより前)に反映しておく必要がある。
  // 渡されなければtree.js側の既定値のまま(今までと同じ)。
  if (options.broadleafShape) {
    if (options.broadleafShape.full) setBroadleafShapeParams('full', options.broadleafShape.full);
    if (options.broadleafShape.simple) setBroadleafShapeParams('simple', options.broadleafShape.simple);
  }

  const worldGen = options.worldGen && options.worldGen.enabled ? options.worldGen : null;
  if (worldGen) {
    const seed = worldGen.seed >>> 0;
    configureAmbientSeed(seed);
    configureRiverWidthSeed(seed);
    // v1.63: 川の両端は、歩行境界の外側でS字に曲げて丘の陰に隠す(river-ends.js)。水を円で切る処理は不要になる。
    setRiverControlPoints(generateRiverControlPoints(seed, TERRAIN_EDGE), { shapeEnds: { seed, playableRadius: PLAYABLE_RADIUS, terrainHalf: TERRAIN_EDGE } });
    setRiverVisibleRadius(TERRAIN_EDGE - 1);
    resetDefaultRiver(); // 上の変更を反映させるため、川のHydrologyキャッシュを作り直させる
  }

  // --- 大木・キャンプ(テント・焚き火)の座標を先に決める ---
  // (地形の平坦化は、この座標を「構造物のfootprint」として使う。
  //  座標自体は地形の高さに依存しないので、地形を作る前に確定できる)
  // 2026-09: 以前の座標(-9, 9)は、160m化で川の制御点を相似拡大した結果、
  // テントが川岸からわずか数mの位置になってしまっていた(危険・不自然)。
  // 川から十分離れた安全な位置(テントが川の中心線から約12.7m=水際から
  // 約10m以上)へ、大木ごとキャンプ全体を移動する。
  // 2026-09(地形自動生成フェーズ): 自動生成モードの時だけ、この既定座標の
  // 代わりに pickCampAnchor() で選んだ場所を使う。大木からテント・焚き火・
  // 雪だるまホームへの相対オフセットは、自動生成でもそのまま維持する
  // (「相対レイアウトは保ち、置く場所だけ自動選定する」という方針)。
  let bigTreeX = -14.6, bigTreeZ = 6.8;
  if (worldGen) {
    const anchor = pickCampAnchor(worldGen.seed, getRiver().centerline, PLAYABLE_RADIUS);
    bigTreeX = anchor.x;
    bigTreeZ = anchor.z;
  }
  // 2026-09(改訂4): 「かまくらが木々と重なる」との指摘に対応し、テント・
  // 焚き火を置くこの段階で、冬に設置する(壁厚込みで大きい)かまくらの
  // 大きさを最初から考慮する。かまくらの内径・壁厚はigloo.js側の値と
  // 必ず一致させる(値がずれるとまた重なりが再発するため、ここで一度
  // だけ計算して以降すべての配置判断で使い回す)。
  const IGLOO_SCALE = 1.6; // createIgloo()呼び出し側ともここで揃える
  const iglooOuterRadiusPlanned = 2.1 * IGLOO_SCALE + IGLOO_WALL_THICKNESS;
  // 大木とキャンプの距離が、これまで(約3.6m)は「壁の厚みを増したかまくら」
  // の外側の面(約3.76m)より近く、かまくらが大木に食い込んでしまって
  // いた。方向はそのまま(大木から見て同じ向き)に、距離だけを、かまくら
  // 外周+余裕(1.5m)を確実に上回る値へ広げる。
  const campFromTreeDir = { x: 4.9, z: -2.5 }; // 元の(3.2,-1.6)と同じ向きを維持しつつ拡大
  const campX = bigTreeX + campFromTreeDir.x, campZ = bigTreeZ + campFromTreeDir.z;
  // 焚き火は以前 campX+2.6, campZ-2.0 に置いていたが、その座標がちょうど
  // 川のカーブのすぐそば(川岸からわずか1m弱)に来てしまっており、
  // 川の谷の斜面の上に乗って低く見える不具合があった。
  // 川から十分離れた、大木・テントに近い側へ位置を変更する。
  // 2026-09: 以前は焚き火がテントから3.0m、大木からわずか1.6mしか離れて
  // おらず(テントと大木の間に挟まる位置)、延焼の危険があった。
  // テント・大木のどちらからも十分な距離(焚き火→テント約5.7m、
  // 焚き火→大木約8.5m)を取れる位置へ移動する。
  // 2026-09(改訂4): 「かまくら設置時に焚き火の位置が変わるのは変。冬に
  // かまくらを設置することを考慮して、最初から焚き火の位置を決めて」
  // との指摘に対応。以前は夏(テント)と冬(かまくら)で焚き火が別の
  // 場所へ移動していたが(冬はかまくらの壁から離すため)、そもそも
  // 最初からかまくら(壁厚込みの外側の面)を基準に、年間を通して
  // 動かない1つの位置に決めることで、この不自然な移動自体を無くす。
  // 方向は上と同じ(川から離れた安全な向き)を保ったまま、距離だけを
  // かまくらの外周+2.6mぶん確保できるよう伸ばす。
  const fireDirFromCampUnnormalized = { x: 1.5, z: -5.5 }; // 元の向き(川安全確認済み)をそのまま使う
  const fireDirMag = Math.hypot(fireDirFromCampUnnormalized.x, fireDirFromCampUnnormalized.z);
  const fireDist = iglooOuterRadiusPlanned + 2.6;
  const fireX = campX + (fireDirFromCampUnnormalized.x / fireDirMag) * fireDist;
  const fireZ = campZ + (fireDirFromCampUnnormalized.z / fireDirMag) * fireDist;
  // かまくらの入口(ドア)は、年間を通して動かないこの焚き火の方へ
  // 向けておく(焚き火が「入口の前」にある自然な配置になる)。
  const campDoorAngle = Math.atan2(fireX - campX, fireZ - campZ);

  // 各構造物の足元だけを平らにする(以前のような「キャンプ全体を覆う
  // 巨大な固定半径」ではないので、川の谷まで平坦化が及ばない。
  // 万一近くにあっても terrain.js 側で川の水路は保護される)。
  // 2026-09(改訂4): 「かまくらの底面が雪の地形から少し浮いている」との
  // 指摘に対応し、テント側の平坦化半径を、かまくら(壁厚込みの外側の面
  // 約3.76m)を確実に覆う大きさへ広げた(以前は2.8mしか無く、かまくらの
  // 縁が平坦化のfeather区間=まだ自然な起伏が残る範囲に掛かっていた)。
  // v1.91: 地形生成で、テント・かまくら・焚き火・チェスト・作業台を置ける「ひらけた場所」を作る。
  //   もともと穏やかな所を数か所選び、完全には平らにせず(strength<1)、緩やかな起伏を残す。川の谷・世界の端・大木・キャンプからは離す。
  //   キャンプの足元も、同じ強さに揃える(固定の焚き火は廃止したので、その足元の平坦化もなくした)。
  const clearingRiver = getRiver();
  // v1.195: 建築用の広い空き地(川の両側に1つずつ)。先に決めて、小さな空き地はよける
  const riverDist = (x, z) => { const { distance, width } = distanceToRiver(x, z, clearingRiver.centerline); return distance - width / 2; };
  const plots = pickPlots({ line: clearingRiver.centerline, riverEdgeDistanceAt: riverDist, playableRadius: PLAYABLE_RADIUS,
    avoid: [{ x: campX, z: campZ, radius: 6 }, { x: bigTreeX, z: bigTreeZ, radius: 6 }],
    riseAt: (x, z, r) => { const h = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([a, b]) => naturalHeightAt(x + a, z + b)); return Math.max(...h) - Math.min(...h); } });
  const clearings = pickClearings({
    rng: makeRng(worldGen ? deriveSeed(worldGen.seed, 'clearings') : 5151),
    count: 5, range: PLAYABLE_RADIUS * 0.85, naturalHeightAt,
    riverEdgeDistanceAt: (x, z) => { const { distance, width } = distanceToRiver(x, z, clearingRiver.centerline); return distance - width / 2; },
    isBlocked: (x, z) => Math.hypot(x - bigTreeX, z - bigTreeZ) < 12 || plots.some((p) => Math.hypot(x - p.x, z - p.z) < p.radius + 6),
    existing: [{ x: campX, z: campZ }],
  });
  configureFlattening([
    { x: campX, z: campZ, radius: iglooOuterRadiusPlanned + 0.3, feather: 2.0, strength: CLEARING.strength }, // キャンプの足元
    ...clearings.map((c) => ({ x: c.x, z: c.z, radius: CLEARING.radius, feather: CLEARING.feather, strength: CLEARING.strength })), // ひらけた場所
    ...plots.map((p) => ({ x: p.x, z: p.z, radius: p.radius, feather: PLOT.feather, strength: 1 })), // v1.195: 建築用(平ら)
  ]);


  // --- 地形・川 ---
  const terrain = buildTerrainMesh();
  scene.add(terrain);

  // --- 積雪の本格実装(2026-09): 「色を変えるだけではダメ。積雪を表現
  //     すべき」との指摘への対応。terrain.jsのジオメトリをそのまま複製し、
  //     真っ白なトゥーンマテリアルを与えた「雪面メッシュ」を用意する。
  //     積雪の深さ(weather.getSnowDepth()、メートル単位)ぶんだけ、この
  //     メッシュ全体を垂直に持ち上げるだけの簡易な実装だが(=雪が場所に
  //     よって偏って積もる表現はしない、常に一律の深さという簡略化)、
  //     地形の起伏そのものは保ったまま持ち上がるため「地形に沿って
  //     積もった雪」に見える。木・岩・小川は、この不透明な雪面の下に
  //     沈めることで、Z-bufferによる自然な「埋没して見えなくなる」効果を
  //     安価に実現する(詳細はupdateSnowAccumulation()を参照)。
  const snowCapGeo = terrain.geometry.clone();
  const snowCapMaterial = new THREE.MeshToonMaterial({
    color: 0xfbfdff, // 「灰色ではなく綺麗な白で」との指摘に対応した明るい白
    gradientMap: getToonGradientMap(),
  });
  // 2026-09(春の融雪): 「春になっても雪が溶けにくいのは変。春の初めの
  // 方は完全に溶けてなくて雪が残っている箇所もある」との指摘に対応。
  // 積雪の深さ自体は場所によらない一律の値(簡略化)だが、雪面が薄く
  // なってきた時だけワールド座標ベースの簡易ノイズでまだらに欠けさせる
  // ことで、「一様に消える」のではなく「まだらに溶け残る」ように見せる。
  // v1.144: 雪面の、溶け方。穴あけ(ノイズの discard)は、やめた。雪の厚み = 積雪深 × 在る度合い(presence)。
  //   在る度合いは、場所ごとの「雪の残りやすさ」(aMeltField: 高い所ほど大・広い範囲でゆるやかに変わる)と、積雪深から決まる(snow-melt.js と同じ式)。
  //   積雪深が SNOW_FRONT_DEPTH 未満になると、雪線が、残りにくい場所から、少しずつ後退する。縁は、なだらかに薄くなり、板状に残らない。
  //   雪面は、地形の頂点を、厚みの分だけ、持ち上げる(地形に沿う)。厚みが SNOW_MIN_THICKNESS 未満の所は、描かない。
  const snowFrontUniforms = { uSnowDepth: { value: 0 }, uFrontCut: { value: 1 } };
  {
    const pos = snowCapGeo.attributes.position, n = pos.count, ys = [];
    for (let i = 0; i < n; i += 7) ys.push(pos.getY(i));
    ys.sort((x, y) => x - y);
    const lo = ys[Math.floor(ys.length * 0.05)] ?? 0, hi = ys[Math.floor(ys.length * 0.95)] ?? 1, span = Math.max(1e-3, hi - lo);
    const fieldArr = new Float32Array(n);
    for (let i = 0; i < n; i++) fieldArr[i] = snowMeltField(pos.getX(i), pos.getZ(i), (pos.getY(i) - lo) / span);
    snowCapGeo.setAttribute('aMeltField', new THREE.BufferAttribute(fieldArr, 1));
  }
  // v1.94: 雪玉を集めた所の雪面のへこみ(最大12か所)。(x, z, 半径, へこみ具合0〜1)。5秒かけて元に戻る。
  const SNOW_DENT_MAX = 12;
  const snowDentUniform = { value: Array.from({ length: SNOW_DENT_MAX }, () => new THREE.Vector4(0, 0, 1, 0)) };
  const snowDentCountUniform = { value: 0 };
  snowCapMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uSnowDepth = snowFrontUniforms.uSnowDepth;
    shader.uniforms.uFrontCut = snowFrontUniforms.uFrontCut;
    shader.uniforms.uSnowDent = snowDentUniform;
    shader.uniforms.uSnowDentCount = snowDentCountUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMeltField;\nuniform float uSnowDepth;\nuniform float uFrontCut;\nvarying vec2 vMeltWorldXZ;\nvarying float vSnowDent;\nvarying float vSnowThick;\nuniform vec4 uSnowDent[12];\nuniform int uSnowDentCount;')
      .replace('#include <begin_vertex>', [
        '#include <begin_vertex>',
        'vMeltWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;',
        'float frontCp = uFrontCut * (1.0 + ' + SNOW_FRONT_FEATHER.toFixed(3) + ') - ' + SNOW_FRONT_FEATHER.toFixed(3) + ';',
        'float frontPresence = smoothstep(frontCp, frontCp + ' + SNOW_FRONT_FEATHER.toFixed(3) + ', aMeltField);',
        'vSnowThick = uSnowDepth * frontPresence;',
        'transformed.y += vSnowThick;',
        'vSnowDent = 0.0;',
        'for (int i = 0; i < 12; i++) {',
        '  if (i >= uSnowDentCount) break;',
        '  vec4 dn = uSnowDent[i];',
        '  float f = (1.0 - smoothstep(0.0, dn.z, distance(vMeltWorldXZ, dn.xy))) * smoothstep(0.0, 1.0, dn.w);',
        '  transformed.y -= f * ' + SNOWBALL.dentDepth.toFixed(3) + ';',
        '  vSnowDent = max(vSnowDent, f);',
        '}',
      ].join('\n'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMeltWorldXZ;\nvarying float vSnowDent;\nvarying float vSnowThick;')
      .replace('#include <dithering_fragment>', [
        // v1.144: 薄い所(雪線の縁)は、描かない。その手前は、少し青みがかった、濡れた雪の色へ、なだらかに(縁が、白い板に、見えない)
        'if (vSnowThick < ' + SNOW_MIN_THICKNESS.toFixed(4) + ') discard;',
        'float snowWet = 1.0 - smoothstep(' + SNOW_MIN_THICKNESS.toFixed(4) + ', 0.07, vSnowThick);',
        'gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.80, 0.88, 0.97), snowWet * 0.55);',
        // v1.94: 雪玉を転がした跡(へこみ)は、少し青みがかった色にする(深さに応じて)
        'gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.70, 0.80, 0.92), vSnowDent * 0.85);',
        '#include <dithering_fragment>',
      ].join('\n'));
  };
  const snowCapMesh = new THREE.Mesh(snowCapGeo, snowCapMaterial);
  snowCapMesh.receiveShadow = true;
  snowCapMesh.visible = false;
  scene.add(snowCapMesh);

  // 焚き火の熱で周りの雪だけが少し溶けてくぼむ表現(2026-09修正: 「くぼみの
  // 底に焚き火を置く設計自体は正しいが、その15cm分の雪が実際には溶けて
  // 無くなっていないため、焚き火が雪に埋もれて見える」との指摘に対応)。
  // 雪面メッシュ(snowCapGeo)自体の、焚き火の位置を中心にした半径内の
  // 頂点を実際にへこませることで、見た目上も本当に雪が溶けてくぼんだ
  // 「すり鉢状の穴」を作る。焚き火の設置位置(fireGroup.position.y)が
  // このくぼみの底の高さと一致するようにしてあるので、雪に埋もれず
  // くぼみの中に自然に収まって見える。
  function smoothstep01(edge0, edge1, x) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }
  function carveSnowMeltCrater(geo, cx, cz, depth, innerRadius, outerRadius) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const d = Math.hypot(vx - cx, vz - cz);
      if (d >= outerRadius) continue;
      const dip = d <= innerRadius ? depth : depth * (1 - smoothstep01(innerRadius, outerRadius, d));
      pos.setY(i, pos.getY(i) - dip);
    }
  }
  // v1.89: 固定の焚き火は廃止した。雪の窪みも、もう彫らない。(carveSnowMeltCrater は、今は使っていない)
  // 2026-09(改訂4): 焚き火の位置が年間を通して1箇所固定になったため、
  // 彫り込みも1回だけでよい(以前はテント用/かまくら用の2箇所に彫って
  // いた)。彫り終わったら法線を再計算する。
  snowCapGeo.attributes.position.needsUpdate = true;
  snowCapGeo.computeVertexNormals();

  // 2026-09(v1.27): 水面の品質(off/standard/high)。初期値はoptions.waterQuality。
  const { mesh: river, update: updateRiver, setEnvironment: setRiverEnvironment, setStarReflection: setRiverStarReflection, spawnRipple: spawnWaterRipple, setQuality: setRiverQuality, getQuality: getRiverQuality } = buildRiverMesh(terrainHeightAt, { quality: options.waterQuality });
  const riverbed = buildRiverbedMesh(terrainHeightAt);
  scene.add(riverbed);
  const { group: fishGroup, update: updateFish } = createFish(terrainHeightAt, {
    count: 9,
    maxRadius: PLAYABLE_RADIUS, // 歩ける範囲(Playable Area)に合わせる
  });
  scene.add(fishGroup);
  scene.add(river);
  const riverSamplesForAvoid = getRiver().centerline;

  // --- 山脈(360度を囲む背景。遠景・近景2層+奥行きのノイズで厚みを出す) ---
  // Phase 3(2026-09): 160m→226m化で地形の端が80m→113mへ広がった(+33m)ため、
  // 「地形の端から山までの緩衝距離」が変わらないよう、山の半径も同じ+33m
  // だけ遠くへずらす(140→173, 220→253)。
  const mountains = buildMountainScenery({ nearRadius: 173, farRadius: 253 });
  scene.add(mountains);

  // --- 地形の端と山脈の間の「何もない空間」を埋める、なだらかな地面の延長 ---
  // Phase 2: Boundary Zone(森の壁)がBOUNDARY_OUTER(77m)まで木で覆うため、
  // horizonFillはそこからバトンタッチする形で始める。
  let edgeHeightSum = 0;
  const edgeSampleCount = 16;
  for (let i = 0; i < edgeSampleCount; i++) {
    const a = (i / edgeSampleCount) * Math.PI * 2;
    const ex = Math.cos(a) * BOUNDARY_OUTER;
    const ez = Math.sin(a) * BOUNDARY_OUTER;
    edgeHeightSum += terrainHeightAt(ex, ez);
  }
  const edgeGroundY = edgeHeightSum / edgeSampleCount - 0.4; // わずかに下げて地形の下に潜り込ませ、段差を隠す
  // Phase 3: 外径も山の近景半径(173)にほぼ届くまで延長。
  const horizonFill = buildHorizonFill(BOUNDARY_OUTER - 2, 171, edgeGroundY);
  scene.add(horizonFill);

  // --- 霧(地平線を馴染ませ、遠景の切れ目を目立たなくする) ---
  // Phase 3: 山を+33m遠くへずらしたのに合わせ、霧が山の近景付近で
  // ちょうど馴染むよう far も+33mずらす(215→248)。
  scene.fog = new THREE.Fog(0xdfe8dc, 40, 248);

  // --- 衝突判定用の障害物リスト(木・岩・テント・焚き火を通り抜けない
  //     ようにする)。配置の間引き用のavoidZonesとは別に持たせる
  //     (avoidZonesの半径は樹冠同士がぶつからないための間隔なので、
  //     衝突判定にそのまま使うと広すぎて不自然に手前で止まってしまう)。
  const collisionObstacles = []; // { x, z, radius } — 通り抜けられない
  // v1.53 E2: 見守りの回避ステアリング専用の円(歩いて上がれない丸太の目印)。物理的な押し出しには使わない(上に乗れるため)。
  const avoidLogCircles = [];
  const aiObstacles = () => (avoidLogCircles.length ? collisionObstacles.concat(avoidLogCircles) : collisionObstacles);
  // v1.49 Phase B: 物理(丸太の落下・積み重ね)用の静的コライダーの一覧。歩行用のcollisionObstacles
  // (x-z平面の円)とは別の、見た目より単純な立体(円柱・角柱)。物理が作られた時に一括登録する。
  const worldColliders = [];
  const climbableBumps = []; // { x, z, radius, height } — 小さな岩: 登れる
  const burialCandidates = []; // { mesh, baseY, heightM, log? } — 積雪で埋もれる木・岩・倒木
  const snowFollowers = []; // v1.56-H4: 雪の深さが変わるたびに呼ぶ関数(雪面に乗る物の高さ更新)。初期化の順序に依存しないよう、後から登録する
  const ROCK_CLIMB_SCALE_THRESHOLD = 0.5; // これ未満のscaleの岩は「小さな岩」として登れるようにする

  function resolveCollisions(x, z, playerRadius) {
    return resolveCircleCollisions(x, z, playerRadius, collisionObstacles);
  }

  /** 小さな岩の上に乗った時、足元の高さをなだらかに底上げする(「登れる」演出)。 */
  const HOUSE_STONE = 64; // v1.196: 建築1棟の土台に使う石材
  const playUi = (name) => { const u = window.SoundEngine && window.SoundEngine.UiSounds; if (u && u.play) u.play(name); };
  const doorNear = (it) => { // 雪だるまの3m以内のドア
    if (!houses.has(it)) return null;
    const p = playerSnowman.group.position;
    return doorsOf(SOLID_PLACED[it.itemId].house, it.x, it.z, it.mesh.rotation.y).find((d) => Math.hypot(d.x - p.x, d.z - p.z) < 3 && Math.abs(it.mesh.position.y + d.y - 1 - p.y) < 1.4) || null;
  };
  const placeAhead = (id) => { const d = SOLID_PLACED[id]; return d && d.house && stoneFor(d.house) < 64 ? d.depth / 2 - 1 : 1.1; };
  let play = null, playHouse = null, playWait = 20, playFilm = false; // v1.205
  const houses = new Set(); // v1.194: 地形に建てた建築
  const houseGroundAt = (h, x, z) => houseSurface(SOLID_PLACED[h.itemId].house, h.x, h.z, h.mesh.rotation.y, h.mesh.position.y, terrainHeightAt(x, z), x, z, playerSnowman && playerSnowman.group ? playerSnowman.group.position.y : undefined);
  function getClimbBump(x, z) {
    let maxBump = 0;
    for (const h of houses) {
      if (!h.mesh.parent) { houses.delete(h); continue; }
      maxBump = Math.max(maxBump, houseGroundAt(h, x, z) - terrainHeightAt(x, z));
    }
    for (const rock of climbableBumps) {
      const dx = x - rock.x, dz = z - rock.z;
      const dist = Math.hypot(dx, dz);
      if (dist < rock.radius) {
        const tt = 1 - dist / rock.radius;
        const bump = rock.height * (tt * tt * (3 - 2 * tt)); // smoothstep
        if (bump > maxBump) maxBump = bump;
      }
    }
    return maxBump;
  }

  /**
   * フェーズD: 三人称カメラの障害物めり込み回避。
   * アンカー(anchorX, anchorZ)から水平方向(dirX, dirZ。正規化済み)へ
   * desiredDistanceだけ離れた位置にカメラを置きたい時、途中に木・岩・
   * テント・焚き火(collisionObstacles、x-z平面上の円として近似)が
   * あれば、その手前までdesiredDistanceを短縮する。
   * 高さ(y)は考慮しない簡易な2D判定だが、「カメラが幹の中にめり込んで
   * 画面が真っ暗になる」という最も気になる不具合には十分対応できる。
   */
  function clampCameraDistanceForObstacles(anchorX, anchorZ, dirX, dirZ, desiredDistance) {
    const CAMERA_CLEARANCE = 0.4; // 障害物の表面からさらに手前に置く余白
    let maxDist = desiredDistance;
    for (const obs of collisionObstacles) {
      if (obs.low) continue; // v1.51: 倒木などの低い障害物は、カメラの高さでは視界を遮らない
      const ax = obs.x - anchorX, az = obs.z - anchorZ;
      const anchorDist = Math.hypot(ax, az);
      if (anchorDist < obs.radius) continue; // アンカー自体が障害物の内側(大木の根元にいる時など)
      const t = ax * dirX + az * dirZ; // アンカーから見た障害物中心の視線方向への射影距離
      if (t <= 0 || t >= maxDist) continue; // 背後か、現在の制限距離より遠ければ無関係
      const closestX = anchorX + dirX * t, closestZ = anchorZ + dirZ * t;
      const perpDist = Math.hypot(obs.x - closestX, obs.z - closestZ);
      const effectiveRadius = obs.radius + CAMERA_CLEARANCE;
      if (perpDist < effectiveRadius) {
        const back = Math.sqrt(Math.max(0, effectiveRadius * effectiveRadius - perpDist * perpDist));
        const hitDist = t - back;
        if (hitDist > 0.5 && hitDist < maxDist) maxDist = hitDist;
      }
    }
    return maxDist;
  }

  // --- 大木の配置 ---
  // 2026-09(v1.30): 「紅葉を表現したい」との要望で、キャンプの目印である
  // この大木を広葉樹(createBroadleafTree)に変更した。プレイヤーが最も
  // 近くで長く見る木なので、紅葉の効果が最大化される。背景の針葉樹林は
  // そのまま(実際の針葉樹は秋でも大きくは色づかないため、この使い分けは
  // 現実の混交林の見え方とも合っている)。
  const bigTreeY = terrainHeightAt(bigTreeX, bigTreeZ);

  // v1.146: 大木を、1.5倍にした(2.2 → 3.3。高さ約8m → 約12m・葉の広がりの半径約5.5m → 約8m)。形は、そのまま、全体が、同じ比率で大きくなる。
  //   当たり判定・埋没・雨宿り・落雷・松明の位置は、この値(BIG_TREE_SCALE)から決まる。
  const BIG_TREE_SCALE = 3.3;
  const bigTreeBuilt = createBroadleafTree(BIG_TREE_SCALE, 1, null, 'full'); // 大木は最も近くで見るので、二段の枝分かれ('full')を使う
  const bigTree = bigTreeBuilt.group;
  placeOnTerrain(bigTree, bigTreeX, bigTreeZ, terrainHeightAt, 0.3 * BIG_TREE_SCALE); // 根張りが広がったぶん、足元の地形を、広めに見る
  scene.add(bigTree);
  collisionObstacles.push({ x: bigTreeX, z: bigTreeZ, radius: BIG_TREE_SCALE * 0.28 });
  worldColliders.push({ id: 'tree-big', kind: 'cylinder', x: bigTreeX, z: bigTreeZ, y: terrainHeightAt(bigTreeX, bigTreeZ) + 1.6 * BIG_TREE_SCALE / 2, radius: BIG_TREE_SCALE * 0.2, height: 1.6 * BIG_TREE_SCALE });
  burialCandidates.push({ mesh: bigTree, baseY: bigTree.position.y, heightM: BIG_TREE_SCALE * 3.7 });
  const broadleafCanopyBlobs = [...bigTreeBuilt.canopyBlobs];
  // v1.146: 枯れ葉の発生源は、木全体ではなく、葉の塊(ドーム)ごと。塊の下の縁から散る(落葉して消えた塊からは、散らない)。
  //   以前は、「樹冠の頂上の高さ・半径」の範囲に、ランダムに発生させていた。新しい木は、塊が、いろいろな高さに散らばるので、
  //   実際の葉の無い空中や、塊の内側で発生して、見えなかった。
  bigTree.updateMatrixWorld(true);
  const broadleafLeafSources = bigTreeBuilt.canopyBlobs.map((blob) => ({
    tree: 0, blob,
    x: bigTree.position.x + blob.position.x, z: bigTree.position.z + blob.position.z,
    top: bigTree.position.y + blob.position.y - blob.userData.domeRadius * 0.2,
    radius: blob.userData.domeRadius * 0.85,
  }));
  let broadleafTreeCount = 1; // 枯れ葉の量は、塊の数ではなく、木の本数で決める(森に広葉樹を混ぜた時も、同じ)
  // 大木のまわりは、針葉樹を置かない(画面の構図のため)。葉の広がり + 余白。草・岩・花は、この範囲にも、これまでどおり、置く。
  const bigTreeKeepOut = { x: bigTreeX, z: bigTreeZ, radius: bigTreeBuilt.canopyRadius + 2.5 };
  const inBigTreeKeepOut = (x, z) => Math.hypot(x - bigTreeKeepOut.x, z - bigTreeKeepOut.z) < bigTreeKeepOut.radius;

  // --- キャンプ(テント・焚き火。大木の根元、川からは離れた場所) ---
  const campY = terrainHeightAt(campX, campZ);

  // v1.92: 固定のテントは廃止した。テントは、たたんだ状態で地形に落ちていて、拾って、ゆるやかな所に置いて使う。
  // 2026-09(改訂2): 「かまくらの中に雪だるまが歩いて入れない」バグの
  // 根本原因への対応。以前はここで衝突判定の円(半径2.0)を一度だけ
  // 登録し、テント・かまくらの両方でそのまま使い回していた。テントは
  // 中に入れない構造物なので全周を塞ぐ円で正しいが、かまくらは入口から
  // 中に入れる構造物なので、同じ円のままでは(見た目のドームに実際の
  // 開口部を作っても)衝突判定だけが全周を塞ぎ続けて入れないままだった。
  // → テント時は従来通りの全周の円、かまくら時は入口の方向だけ隙間を
  // 空けた「柱の輪」に、状態が切り替わるたびに動的に差し替える。
  let campCollisionEntries = [];
  function setCampCollisionMode(isIgloo) {
    for (const e of campCollisionEntries) {
      const idx = collisionObstacles.indexOf(e);
      if (idx !== -1) collisionObstacles.splice(idx, 1);
    }
    campCollisionEntries = [];
    if (!isIgloo) {
      // v1.92: 固定のテントがなくなったので、全周をふさぐ円はもう要らない
    } else {
      // ドームの入口方向(igloo.jsのDOORWAY_HALF_ANGLE_RADと同じ隙間)を
      // 避けて、外壁に沿って柱状の衝突判定を並べる。隣同士が重なる
      // 半径にすることで、柱の間からすり抜けられないようにする。
      // (計算はwander-nav.jsのbuildIglooPostObstacles。ヘッドレス検証と共通)
      for (const e of buildIglooPostObstacles(campX, campZ, iglooOuterRadius, doorwayWorldDir, doorwayHalfAngle)) {
        campCollisionEntries.push(e);
      }
    }
    for (const e of campCollisionEntries) collisionObstacles.push(e);
    if (onCampPhysicsModeChange) onCampPhysicsModeChange(isIgloo); // v1.49: 物理のコライダーもテント↔かまくらで差し替える
  }
  let onCampPhysicsModeChange = null;
  let campCollisionIsIgloo = false;
  setCampCollisionMode(campCollisionIsIgloo);

  // v1.89: 固定の焚き火(見た目・当たり判定)は廃止した。焚き火は、作業台で作って置いたものだけ。

  // --- v1.84: テントのそばの元のチェストは廃止した(作業台で作るチェストだけにした)。 ---
  // 古い保存データに中身があれば、その場所に「置いたチェスト」として引き継ぐ(中身が消えないように)。そのための昔の位置だけ残す。
  const legacyChestAngle = campDoorAngle + SNOWMAN_COLLECT.chestAngleFromDoor;
  const legacyChestDist = Math.max(SNOWMAN_COLLECT.chestDistance, iglooOuterRadiusPlanned + 0.9);
  const legacyChestX = campX + Math.sin(legacyChestAngle) * legacyChestDist, legacyChestZ = campZ + Math.cos(legacyChestAngle) * legacyChestDist;
  let uiChest = null;                  // 持ち物の画面で開いている、置いたチェスト
  const placedChests = [];             // 置いたチェスト(ふたのアニメーション用)
  const placedDollhouses = [];         // v1.128: 置いたドールハウス(屋根のアニメーション用)
  let dollhouseMiniTarget = null; // v1.130: この瞬間、中に部屋を置いて描く、ドールハウス(無ければ null)
  const dollhouseSphere = new THREE.Sphere(), dollhouseFrustum = new THREE.Frustum(), dollhouseProj = new THREE.Matrix4();
  const placedFires = [];              // v1.87: 置いた焚き火(炎のゆらぎ用)

  // --- かまくら(積雪5m到達時、テントの代わりに表示) ---
  // 2026-09: 新規追加。「積雪が5mに達するとテントの代わりに雪の
  // "かまくら"を作り、焚き火は入口の前に置く(中には置かない)」との
  // 指定に対応。かまくらはテントと全く同じ場所・向きに配置しておき、
  // 見た目だけを切り替える(衝突判定は上のsetCampCollisionMode()で切替)。
  // 2026-09(改訂2): 「サイズが小さい」との指摘に対応し、1.15→1.6へ拡大
  // (半径約2.4m→約3.4m。雪だるまが余裕を持って歩いて入れる大きさ)。
  // 2026-09(改訂4): scaleは上で定義したIGLOO_SCALE(木の避け方・焚き火
  // 距離の計画にも使った値)と必ず一致させる。
  const { group: iglooGroup, radius: iglooRadius, outerRadius: iglooOuterRadius, doorwayLocalOffset, doorwayHalfAngle, updateFlame: updateIglooFlame } = createIgloo(IGLOO_SCALE);
  placeOnTerrain(iglooGroup, campX, campZ, terrainHeightAt);
  // 2026-09(改訂4): 「焚き火の位置が変わるのは変」との指摘に対応し、
  // かまくらの入口は年間を通して動かない焚き火の方(campDoorAngle)へ
  // 向ける(テント自体の見た目の向きtent.rotation.yとは切り離した)。
  iglooGroup.rotation.y = campDoorAngle;
  iglooGroup.visible = false;
  scene.add(iglooGroup);
  // 衝突判定側(setCampCollisionMode)で、柱の輪の入口方向を求めるのに使う。
  const doorwayWorldDir = doorwayLocalOffset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), iglooGroup.rotation.y).normalize();


  // 焚き火の周りの、熱で少し溶けて窪んだ雪。2026-09(修正): 「土が見える
  // のは変。焚き火の周りは雪が熱で溶けてくぼんでいる(=設置面が雪面より
  // 少し下がっている)」との指摘に対応し、土色ではなく圧雪のような
  // 少し青みがかった白に変更。円盤自体も、雪面よりやや低い位置(くぼみの
  // 底)に置く(下の更新処理を参照)。

  // --- 雪だるまキャラクター(Snowman 3D Character) ---
  // この世界の雪だるまは常に1体だけ、という設定にしている。
  // プレイヤーが操作していない間は「見守りモード」で自律的に
  // 歩き回らせることができる(setWander()で切り替え)。
  // 実際のCollision判定(木・岩との衝突)はまだ実装していない
  // (Snowman 3D Character.md 21〜22節の通り、将来のフェーズで対応)。
  const playerSnowman = createSnowmanCharacter(1);
  const activityLog = createActivityLog({ version: APP.version }); // v1.80: 活動ログ(管理者が JSON / CSV で書き出して、解析する)
  let simOnly = false; // v1.80: 描画なしの早送り(解析用)の間だけ true
  const emoteBrain = createEmoteBrain(); // v1.73: 座る・寝る(見守りでは、ときどき勝手に。歩行ではBキーのホイールから)
  const snowmanHomeX = campX + 4.0, snowmanHomeZ = campZ + 3.0; // 川・大木・テント・焚き火から十分離れた安全な位置(検証済み)
  placeOnTerrain(playerSnowman.group, snowmanHomeX, snowmanHomeZ, terrainHeightAt);
  scene.add(playerSnowman.group);

  // --- 見守りモード(自律的なランダムウォーク) ---
  // 2026-09: 「行動範囲を広げてほしい」「焚き火の前でくつろいだり、
  // 川を渡って冒険したりしてほしい」との要望を受け、ホーム周辺を
  // ぶらつくだけでなく、焚き火のそばで長めに休んだり、川を渡った
  // 対岸まで足を延ばしたりする3種類の行動を確率で選ぶようにした。
  // 2026-09(続き1): 「もっと自由に動くように」との要望を受けてさらに拡張。
  // - 行動範囲(WANDER_RADIUS)をPlayable Area(約81m)に対してかなり広げた
  // - 遠出する時は一直線ではなく、途中に横ズレした経由点を挟んで
  //   ゆるく曲がりながら歩くようにした(buildWanderPath)
  // - 立ち止まっている間もその場で完全に静止させず、ゆっくり
  //   首(向き)を振って周囲を見回すようにした
  // 2026-09(続き2): 「テントや木に挟まって前へ進めないような動きをする」
  // という不具合報告を受けて、以下を修正・追加。
  // - 焚き火・テントの「くつろぐ場所」は固定の1点ではなく、その時いる
  //   位置から見て対象の手前側(近い側)を毎回計算するようにし、
  //   目的地への直線移動が障害物の footprint を横切らないようにした
  // - それでも何かに阻まれて足止めされた場合(進んでいるのに位置が
  //   ほとんど変わらない状態が続いた場合)は、その場でその場で向きを
  //   変えて別の目的地を選び直す「スタック検知」を追加した
  // - 花畑に立ち寄って花を手に取って遊ぶ、という行動を追加した
  const WANDER_RADIUS = 60.0; // ホームからどのくらいの範囲を冒険するか(38→60にさらに拡大)
  const WANDER_SPEED = 2.0; // プレイヤーの歩行速度(7.0m/s)よりゆっくり
  const AI_JUMP_FORWARD_BOOST = 1.9; // 見守りが丸太へ跳び乗る時の、空中での前進の倍率
  const STUCK_CHECK_INTERVAL = 1.2; // 何秒おきに「進めているか」を確認するか
  const STUCK_MIN_PROGRESS = 0.35; // その間に最低限これだけ移動していないと「詰まっている」と判定
  // 2026-09(v1.25): 「動いてはいるが目的地に近づけていない」(障害物の縁を
  // 円を描いてすべっている)状態の検知。1回の確認間隔で目的地までの距離が
  // これだけ縮まなければ「近づけていない」とみなし、連続して
  // STUCK_MAX_NO_APPROACH_CHECKS回続いたらスタック扱いにする(障害物を
  // 大回りする正常な迂回で一時的に距離が縮まらないことがあるため、
  // 1回では判定しない)。
  const STUCK_MIN_APPROACH = 0.25;
  const STUCK_MAX_NO_APPROACH_CHECKS = 3;
  // 目的地・経由点を障害物の衝突円の外へ押し出す時の余白。雪だるまの
  // 衝突半径 + 到着判定(目的地から0.3m以内)より大きい値にする。
  const riverGuard = { t: 0 }; // 川に近づけなくて、止められ続けた時間
  const RIVER_MARGIN = 1.6, RIVER_SAFE = 3.2; // v1.103: 水際からの、近づかない距離 / 救出先の距離
  const WANDER_ARRIVE_CLEARANCE = playerSnowman.collision.collisionRadius + 0.35;
  function sanitizeWaypoint(x, z) {
    return pushOutOfObstacles(x, z, aiObstacles(), WANDER_ARRIVE_CLEARANCE);
  }
  const wander = {
    pos: new THREE.Vector2(snowmanHomeX, snowmanHomeZ),
    target: new THREE.Vector2(snowmanHomeX, snowmanHomeZ),
    legs: [], // 現在の目的地までの残り経由点(曲がりながら歩くための経路)
    heading: 0,
    baseHeading: 0, // 待機中に見回す動きの基準となる向き
    holdHeading: null, // v1.78: 寝る場所で向きを固定する(null=見回す)
    waiting: true,
    waitTimer: 1.5,
    waitElapsed: 0,
    walking: false,
    nextRestMin: 2,
    nextRestMax: 6,
    activity: 'idle', // 'idle' | 'walk' | 'flower' (花を手に取って遊ぶ演出用)
    routePlan: null, // v1.53 E2: 丸太を伝って川を渡っている最中の経路
    jumpAssist: false, // 丸太へ跳び乗っている最中(空中の前進を速くする)
    collectTask: null, // v1.54: 拾い物の動作 {cand, phase:'goto'|'investigate'|'around'}
    buildTask: null, // v1.103: 雪だるまの設置作業 {phase:'goto'|'work', goal, x, z, itemId, yaw}
  musicTask: null, // v1.101: 雪だるまの演奏のための移動 {phase:'goto'|'face'|'open'|'take'|'close'|'goto2', plan, spot, chestIt}
  baseTask: null, // v1.54: チェストへしまう動作 {phase:'goto'|'face'|'open'|'store'|'close'|'pause'}
    // --- スタック検知用 ---
    stuckCheckTimer: STUCK_CHECK_INTERVAL,
    stuckCheckPos: new THREE.Vector2(snowmanHomeX, snowmanHomeZ),
    stuckCheckDist: 0, // 前回の確認時点での、目的地までの距離
    noApproachStrikes: 0, // 「目的地に近づけていない」確認が連続した回数
    detouring: 0, // v1.51: >0の間は、倒木の端を回り込む経由点へ向かっている(残りの数)
    turningAway: 0, // >0の間は目的地を無視してその場で回転しながら少し進む(方向転換)
    turnHeadingTarget: 0,
  };

  // --- v1.96: 雨宿り・感電(見守りモードだけ)。きまりは storm-events.js。 ---
  const treeCanopy = { x: bigTreeX, z: bigTreeZ, radius: bigTreeBuilt.canopyRadius };
  const shelterInterest = { active: false, timer: -1 }; // timer>=0: 動き出すまでの秒数
  const fleeNow = { pending: false };
  const shockState = { active: false, age: 0, fled: false };
  const leafCover = () => 1 - (season.getBroadleafDefoliation ? season.getBroadleafDefoliation() : 0); // 木の葉が茂っている割合(秋〜冬は少ない)
  const snowmanUnderTree = () => isUnderCanopy(wander.pos.x, wander.pos.y, { x: treeCanopy.x, z: treeCanopy.z, radius: treeCanopy.radius * leafCover() });

  /**
   * 「対象の近くでくつろぐ/佇む」場所を、固定座標ではなくその都度、
   * 現在地から見た対象の手前側(近い側)に計算する。
   * こうすることで、直線移動の経路が対象の footprint(衝突判定の円)を
   * 横切らずに済み、テントや焚き火にめり込んで詰まる動きを防げる。
   */
  function pickRelaxSpotNear(targetX, targetZ, backOff) {
    const dx = wander.pos.x - targetX, dz = wander.pos.y - targetZ;
    const d = Math.hypot(dx, dz) || 1;
    return { x: targetX + (dx / d) * backOff, z: targetZ + (dz / d) * backOff };
  }

  /**
   * フェーズC: 見守りモードの簡易障害物回避ステアリング。
   * 目的地方向(seekDirX, seekDirZ。正規化済み)へ進もうとした時、進行方向
   * のすぐ先(AVOID_LOOKAHEAD以内)に木・岩・テント・焚き火があれば、
   * それを避けるよう進行方向を少しだけ左右に振る「回避ベクトル」を返す。
   * 経路探索(A*等)ではなく、その場のごく短い先読みだけで判断する簡易な
   * ステアリングだが、これまでの「ぶつかってから初めて気づき、その場で
   * 反転する」(スタック検知)よりも自然に見えることを狙う。
   * スタック検知自体は、行き詰まった時の最終手段として引き続き残す。
   */
  const AVOID_LOOKAHEAD = 3.5; // この距離以内に障害物の中心があれば回避を検討する
  const AVOID_MARGIN = 0.6; // 雪だるまの半径相当として見込む余白
  function computeAvoidSteer(px, pz, seekDirX, seekDirZ) {
    return computeAvoidSteerFor(px, pz, seekDirX, seekDirZ, aiObstacles(), AVOID_LOOKAHEAD, AVOID_MARGIN);
  }

  function pickWanderTarget() {
    // ホームから半径WANDER_RADIUS以内で、川からもPlayable Areaの外周
    // (境界ゾーン)からも十分離れた点を選ぶ(見つからない場合は最大8回まで
    // 探し、それでも駄目ならホームへ戻す)。
    // sqrt分布にすることで、中心付近に偏らずWANDER_RADIUS全体へ
    // まんべんなく(むしろ遠出寄りに)出かけるようにする。
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * WANDER_RADIUS;
      const tx = snowmanHomeX + Math.cos(angle) * dist;
      const tz = snowmanHomeZ + Math.sin(angle) * dist;
      if (Math.hypot(tx, tz) > PLAYABLE_RADIUS - 6) continue; // 森の境界ゾーンには踏み込ませない
      const { distance, width } = distanceToRiver(tx, tz, riverSamplesForAvoid);
      if (distance > getWaterEdgeDistance(width) + 2.0) return { x: tx, z: tz };
    }
    return { x: snowmanHomeX, z: snowmanHomeZ };
  }

  /**
   * v1.53 E1: 川は入れない境界になったので、「川を渡る」のではなく「今いる側の川岸まで行って水辺で佇む」地点を選ぶ。
   * (対岸へ渡る行動は、E2で橋になる倒木を探して使う形で戻す。橋が無ければ渡らない。)
   */
  function pickRiverCrossingTarget() {
    const near = nearestRiverPoint(wander.pos.x, wander.pos.y, riverSamplesForAvoid);
    const dx = wander.pos.x - near.x, dz = wander.pos.y - near.z;
    const d = Math.hypot(dx, dz) || 1;
    const bank = getWaterEdgeDistance(near.width) + 2.6 + Math.random() * 1.4; // 水際より手前(今いる側)。v1.78: ギリギリまで寄らない(以前は+1.6〜2.8)
    return { x: near.x + (dx / d) * bank, z: near.z + (dz / d) * bank };
  }

  /** 花畑のどれか1つの近くを選ぶ(「花を手に取って遊ぶ」用)。花畑が無ければnull。 */
  function pickFlowerPatchTarget() {
    if (!poppyField || !poppyField.patchCenters || poppyField.patchCenters.length === 0) return null;
    const patch = poppyField.patchCenters[Math.floor(Math.random() * poppyField.patchCenters.length)];
    // 花畑の中心そのものではなく、少し縁寄り(半径の6割くらい)へ向かわせる
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * 5;
    return { x: patch.x + Math.cos(angle) * dist, z: patch.z + Math.sin(angle) * dist };
  }

  /** 次の行動(ぶらつく/焚き火でくつろぐ/川を渡る/テントで佇む/花畑で遊ぶ/
   *  かまくらの中でくつろぐ)を確率で選ぶ。
   *  2026-09(改訂3): 「見守りモードの時、かまくらの中に雪だるまが入って
   *  くつろぐイベントも入れてほしい」との指摘に対応し、かまくらが実際に
   *  設置されている(iglooActiveState)時だけ選ばれる新しい行動を追加した。
   */
  // 川に丸太がかかった時の「渡ってみたい」気持ち(初めての丸太は強く、渡ったことのある丸太は習性として時々)
  const CROSS_CURIOSITY_NOVEL = 0.9;
  const CROSS_HABIT = 0.15; // v1.78: 渡った橋を、また渡りに行く確率(以前は0.4。川辺に来すぎるため減らした)
  const CROSS_COOLDOWN_SEC = 25; // 渡ったあと、しばらくは別の行動をする
  const crossedLogs = new Set();
  let lastCrossSec = -1e9;
  const logIdOfRouteKey = (key) => key.replace(/:[01]$/, '');
  let debugForceCrossing = false; // 開発・検証用: 次の行動を「川を渡る」に固定する
  // v1.78: 寝る前に、平らな場所へ歩いて行く。updateEmote が目的地を決めて、ここへ入れる(次の行動として最優先)。
  let forcedRestActivity = null;
  /** v1.80: 行き先の種類(解析用の印)。 */
  function classifyActivity(a) {
    if (a.restSpot) return 'restspot';
    if (a.toChest) return 'chest';
    if (a.crossing) return 'cross';
    if (a.collect) return 'collect';
    if (a.activity === 'igloo') return 'igloo';
    if (a.activity === 'flower') return 'flower';
    { const nf = nearestLitFire(a.target ? a.target.x : 0, a.target ? a.target.z : 0); if (a.target && nf && nf.d < 4) return 'fire'; }
    if (a.target && Math.hypot(a.target.x - campX, a.target.z - campZ) < 7) return 'camp';
    return 'wander';
  }
  /** v1.80: ログに添える、地図の情報(解析で、川・キャンプ・冒険の範囲を重ねるため)。 */
  function activityLogMeta() {
    const river = riverSamplesForAvoid.map((q) => [+q.x.toFixed(1), +q.z.toFixed(1), +(q.width || 0).toFixed(1)]);
    return { camp: [campX, campZ], fire: [fireX, fireZ], home: [snowmanHomeX, snowmanHomeZ], playableRadius: PLAYABLE_RADIUS, wanderRadius: WANDER_RADIUS, river, edgeOf: 'distance to the water edge (m, negative = inside the water)' };
  }
  function pickNextWanderActivity() {
    let a = pickNextWanderActivityRaw();
    // v1.80: 散歩・花畑・焚き火・テントなどの行き先が、川の向こう側で、渡れる橋が無い時は、選び直す(川辺まで行って、はまるのを防ぐ)
    if (!a.crossing && !a.collect && !a.restSpot && !a.toChest && a.target && !bridgeAvailable()) {
      for (let tries = 0; tries < 6 && acrossRiver(wander.pos.x, wander.pos.y, a.target.x, a.target.z); tries++) { activityLog.event('activity.reroll', { x: wander.pos.x, z: wander.pos.y, tx: +a.target.x.toFixed(1), tz: +a.target.z.toFixed(1) }); a = pickNextWanderActivityRaw(); }
    }
    try {
      a.tag = a.tag || classifyActivity(a); wander.actTag = a.tag;
      const tx = a.target ? a.target.x : NaN, tz = a.target ? a.target.z : NaN;
      activityLog.event('activity', { tag: a.tag, across: a.target ? acrossRiver(wander.pos.x, wander.pos.y, a.target.x, a.target.z) : false, x: wander.pos.x, z: wander.pos.y, tx: +tx.toFixed(1), tz: +tz.toFixed(1), dist: +Math.hypot(tx - wander.pos.x, tz - wander.pos.y).toFixed(1), edgeTarget: +edgeAt(tx, tz).toFixed(1), item: a.collect ? a.collect.kind : undefined });
    } catch (e) { /* ログの失敗は握りつぶす */ }
    return a;
  }
  /** v1.80: (x,z)が、川のどちら側か(+1 / -1)。最寄りの中心線の点で、向きとの外積の符号を見る。 */
  function riverSide(x, z) {
    const c = riverSamplesForAvoid;
    let bi = 0, bd = Infinity;
    for (let i = 0; i < c.length; i++) { const d = (c[i].x - x) ** 2 + (c[i].z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    const a = c[Math.max(0, bi - 1)], b = c[Math.min(c.length - 1, bi + 1)];
    return ((b.x - a.x) * (z - c[bi].z) - (b.z - a.z) * (x - c[bi].x)) > 0 ? 1 : -1;
  }
  const acrossRiver = (ax, az, bx, bz) => riverSide(ax, az) !== riverSide(bx, bz);
  /** 渡れる丸太の橋が、いま使えるか(川の向こう側の物を、拾いに行ってよいか)。 */
  function bridgeAvailable() {
    try { return !!traversal.planLogCrossing(wander.pos.x, wander.pos.y, { isFailed: (k) => traversalFailures.isFailed(k), maxEntryDistance: 70 }); } catch (e) { return false; }
  }
  /** v1.80: 拾いに行ってよい物か。川の向こう側にある物は、渡れる橋がある時だけ(以前は、渡れないのに向かって、川辺ではまっていた)。 */
  function reachableCandidate(c, bridge) { return bridge || !acrossRiver(wander.pos.x, wander.pos.y, c.x, c.z); }
  /** (x,z)の、水際までの距離(m。水際の内側なら負)。 */
  function edgeAt(x, z) { const rv = distanceToRiver(x, z, riverSamplesForAvoid); return rv.distance - getWaterEdgeDistance(rv.width); }
  /** v1.89: ついている「置いた焚き火」のうち、(x,z)にいちばん近いもの。なければ null。 */
  function nearestLitFire(x, z) {
    let best = null, bd = Infinity;
    for (const it of placedItems) {
      if (!it.fire || !it.fire.isLit()) continue;
      const d = Math.hypot(it.x - x, it.z - z);
      if (d < bd) { bd = d; best = it; }
    }
    return best ? { it: best, d: bd } : null;
  }
  /** v1.89: 見守りの雪だるまがくつろぐ場所の中心: ついている焚き火のそば。なければ、キャンプ(テント)のそば。 */
  function restHub() {
    const f = nearestLitFire(wander.pos.x, wander.pos.y);
    return f ? { x: f.it.x, z: f.it.z } : { x: campX, z: campZ };
  }
  /** v1.84: しまいに行くチェスト: 置いたチェストのうち、空きがあって、いまプレイヤーが開いていない、いちばん近いもの。 */
  function pickStorageChest() {
    let best = null, bd = 80;
    for (const it of placedItems) {
      if (!it.chest || it.chest === uiChest || it.chest.storage.isFull()) continue;
      const d = Math.hypot(it.x - wander.pos.x, it.z - wander.pos.y);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  const chestStandOf = (it) => ({ x: it.x + Math.sin(it.mesh.rotation.y) * 1.15, z: it.z + Math.cos(it.mesh.rotation.y) * 1.15 }); // しまう時に立つ場所(正面)
  function pickNextWanderActivityRaw() {
    if (forcedRestActivity) { const a = forcedRestActivity; forcedRestActivity = null; return a; }
    // v1.101: 気まぐれに、記憶した曲を弾きに行く(キーボードがチェストの中なら、取り出してから)
    try { const mp = planPerformance(); if (mp) return mp; } catch (e) { /* シーンの準備中(まだ演奏の部品がない)は、弾かない */ }
    try { const bp = planBuilding(); if (bp) return bp; const dp = planDecorating(); if (dp) return dp; } catch (e) { /* シーンの準備中は、作らない */ } // v1.103: 収納・作成・設置
    // v1.96: 感電のあと: 木から離れて、遠くへ逃げる(いちばん遠い候補へ)
    if (fleeNow.pending) {
      fleeNow.pending = false;
      let best = null, bd = -1;
      for (let i = 0; i < 7; i++) { const c = pickWanderTarget(); const d = Math.hypot(c.x - treeCanopy.x, c.z - treeCanopy.z); if (d > bd) { bd = d; best = c; } }
      if (best) return { target: { x: best.x, z: best.z }, restMin: 2, restMax: 5, activity: 'idle' };
    }
    // v1.96: 雨宿り: 大きな木の樹冠の下へ行って、しばらく過ごす(雨の中でも、そのあとは、ふつうに動く)
    if (shelterInterest.active) {
      shelterInterest.active = false;
      if (leafCover() > 0.5 && !snowmanUnderTree()) {
        const sp = shelterSpot(treeCanopy, { x: wander.pos.x, z: wander.pos.y });
        const stay = pickShelterStay();
        return { target: { x: sp.x, z: sp.z }, restMin: stay, restMax: stay + 12, activity: 'idle' };
      }
    }
    // v1.38: 落ちてきた星が気になっている時は、そちらへ向かう(星が先に消えていたら忘れる)
    // v1.54: ポーチが満杯なら、探索をやめてテントのチェストへ帰る(チェストが満杯なら、そのまま持ち歩く)
    if (pouch.isFull() && !pouch.isEmpty()) { // v1.84: いちばん近い、空きのある「置いたチェスト」へしまいに行く(無ければ、そのまま持ち歩く)
      const tc = pickStorageChest();
      if (tc) { const st = chestStandOf(tc); return { target: { x: st.x, z: st.z }, restMin: 2, restMax: 4, activity: 'idle', toChest: true, chestIt: tc }; }
    }
    // 落ちてきた星が気になっている時(気づいた上で向かうと決めた時)は、そちらへ向かう
    if (starInterest.active) {
      starInterest.active = false;
      const br = bridgeAvailable();
      const cands = collectRegistry.sense(wander.pos.x, wander.pos.y, { only: ['star'], now: clock.elapsedTime, pouchFull: pouch.isFull() }).filter((q) => reachableCandidate(q, br));
      const c = cands.length ? collectRegistry.choose(cands) : null;
      if (c) return collectActivity(c);
    }
    // v1.79: 落ちた音に気づいた落とし物・月の石(気づいた上で向かうと決めた時)は、そちらへ向かう
    if (dropInterest.active) {
      const di = { ...dropInterest }; dropInterest.active = false;
      const c0 = !pouch.isFull() ? dropCandidate(di.kind, di.id) : null;
      const c = c0 && reachableCandidate(c0, bridgeAvailable()) ? c0 : null;
      if (c) return collectActivity({ ...c, dist: Math.hypot(c.x - wander.pos.x, c.z - wander.pos.y) });
    }
    // v1.54: 周りの拾えそうな物(星・小枝)に気づいたら、優先度の重みつきのくじで1つ選んで向かう(最寄りを順番に、ではない)
    if (!pouch.isFull()) {
      const br2 = bridgeAvailable();
      const cands = collectRegistry.sense(wander.pos.x, wander.pos.y, { now: clock.elapsedTime }).filter((q) => reachableCandidate(q, br2));
      if (cands.length) {
        const p = cands.some((c) => c.kind === 'star') ? SNOWMAN_COLLECT.attemptProbabilityStar : SNOWMAN_COLLECT.attemptProbability;
        if (Math.random() < p) { const c = collectRegistry.choose(cands); if (c) return collectActivity(c); }
      }
    }
    if (debugForceCrossing) { debugForceCrossing = false; return { target: pickRiverCrossingTarget(), restMin: 2, restMax: 3, activity: 'idle', crossing: true }; }
    // v1.53 E2: 川に渡れる丸太がかかっていたら、渡ってみたくなる(好奇心)。いちど渡った丸太でも、向こう岸へ行く習性で時々また渡る。
    // 渡れるかどうかは、丸太に「橋」の印があるかではなく、面の高さ・位置から物理的に届くかで決まる(ジャンプが必要でも、届くなら跳んで渡る)。
    const nowSec = clock.elapsedTime;
    if (nowSec - lastCrossSec > CROSS_COOLDOWN_SEC) {
      const plan = traversal.planLogCrossing(wander.pos.x, wander.pos.y, { isFailed: (k) => traversalFailures.isFailed(k), maxEntryDistance: 70 });
      if (plan) {
        const novel = !crossedLogs.has(logIdOfRouteKey(plan.key));
        if (Math.random() < (novel ? CROSS_CURIOSITY_NOVEL : CROSS_HABIT)) {
          return { target: pickRiverCrossingTarget(), restMin: 3, restMax: 8, activity: 'idle', crossing: true };
        }
      }
    }
    const r = Math.random();
    if (iglooActiveState && r < 0.14) {
      return { target: pickIglooRelaxTarget(), restMin: 12, restMax: 22, activity: 'igloo' };
    }
    const rOffset = iglooActiveState ? 0.14 : 0; // 上のかまくら行動が選ばれなかった分、他の確率帯はそのまま維持する
    // v1.78: 川辺へ行く(旧16%)を約6%に減らし、減った分を焚き火・テント・花畑・散歩へ回した
    if (r < 0.20 + rOffset) { const hub = restHub(); return { target: pickRelaxSpotNear(hub.x, hub.z, 1.7), restMin: 8, restMax: 16, activity: 'idle' }; }
    if (r < 0.26 + rOffset) return { target: pickRiverCrossingTarget(), restMin: 4, restMax: 10, activity: 'idle', crossing: true };
    if (r < 0.40 + rOffset) return { target: pickRelaxSpotNear(campX, campZ, 3.2), restMin: 5, restMax: 11, activity: 'idle' };
    const flowerTarget = r < 0.64 + rOffset ? pickFlowerPatchTarget() : null;
    if (flowerTarget) return { target: flowerTarget, restMin: 6, restMax: 12, activity: 'flower' };
    return { target: pickWanderTarget(), restMin: 2, restMax: 7, activity: 'idle' };
  }

  /**
   * かまくらの中の、蝋燭のそばのくつろぎ場所を選ぶ(入口からまっすぐ
   * 奥へ入った、中心よりやや入口寄りの位置)。かまくらが設置されて
   * いない時はnullを返す。
   */
  function pickIglooRelaxTarget() {
    if (!iglooActiveState) return null;
    const dist = iglooRadius * (0.25 + Math.random() * 0.15);
    return { x: campX + doorwayWorldDir.x * dist, z: campZ + doorwayWorldDir.z * dist };
  }

  /**
   * かまくらの入口の少し外側にある、経路の中継点(ここを経由させることで
   * ドームの壁にぶつからず必ず入口を通って出入りするようにする)。
   */
  function pickIglooApproachPoint() {
    const dist = iglooOuterRadius + 2;
    // 2026-09(v1.25): 入口の正面には焚き火(外周+2.6m)があり、素の位置
    // (外周+2.0m)は焚き火の衝突円の内側だった。この経由点に着けず、雪だるまが
    // 焚き火の縁で押し戻され続けて高速回転して見える不具合の原因になっていた。
    // 障害物の衝突円の外へ押し出した位置を返す(焚き火が動いても追従する)。
    return sanitizeWaypoint(campX + doorwayWorldDir.x * dist, campZ + doorwayWorldDir.z * dist);
  }

  /**
   * 目的地までの経路(legs)を組み立てる。通常はbuildWanderPath()で直線的な
   * 経路を作るだけでよいが、かまくらへ入る/かまくらの中から出る場合だけは
   * 必ず入口を経由させる(そうしないとドームの壁に沿って詰まってしまう)。
   */
  function computeWanderLegs(next) {
    wander.routePlan = null;
    wander.collectTask = next.collect ? { cand: next.collect, phase: 'goto' } : null; // v1.54
    wander.baseTask = next.toChest ? { phase: 'goto', it: next.chestIt } : null;
    wander.musicTask = next.music ? { phase: 'goto', ...next.music } : null; // v1.101
    wander.buildTask = next.build ? { phase: 'goto', ...next.build } : null; // v1.103
    // v1.53 E2: 川を渡りたい時は、丸太の表面を伝って向こう岸へ届く経路があるかを、物理的な到達可能性から調べる
    // (丸太に「橋」の印は無い。入口で乗れるか・上を歩けるか・向こうに地面があるかを面の高さと位置から確かめる)。
    // 無ければ、川岸まで行って佇む。失敗した足がかりは一定時間覚えて、同じ不可能な試みを繰り返さない。
    if (next.crossing) {
      const plan = traversal.planLogCrossing(wander.pos.x, wander.pos.y, { isFailed: (k) => traversalFailures.isFailed(k), maxEntryDistance: 70 });
      if (plan) {
        wander.routePlan = plan;
        const topAt = (x, z) => { let m = NaN; for (const h of traversal.surfaceHits(x, z, 0)) if (!(m >= h.topAbs)) m = h.topAbs; return m; }; // 重なった丸太なら、いちばん高い面
        const legs = [{ x: plan.approach.x, z: plan.approach.z, raw: true, act: 'approach' },
          { x: plan.mount.x, z: plan.mount.z, raw: true, act: 'mount', action: plan.mount.action, rise: plan.mount.rise, topY: topAt(plan.mount.x, plan.mount.z), tries: 0 }];
        for (const a of plan.along) legs.push({ x: a.x, z: a.z, raw: true, act: 'along' });
        legs.push({ x: plan.exit.x, z: plan.exit.z, raw: true, act: 'exit' });
        return legs;
      }
    }
    // どの行き先でも、目的地・経由点が障害物の衝突円の内側にならないよう
    // 押し出してから使う(木・岩・焚き火の縁に着けず回り続けるのを防ぐ)。
    return computeWanderLegsRaw(next).map((leg) => sanitizeWaypoint(leg.x, leg.z));
  }
  // 渡る試みに失敗した丸太は、失敗のたびに覚える時間を倍にする(150秒→300→600→…最大1時間)。同じ丸太に1時間以上挑み続けない。
  const routeFails = new Map(); // 丸太のid -> 失敗した回数
  function markRouteFailed(plan) {
    if (!plan) return;
    const id = logIdOfRouteKey(plan.key);
    const n = (routeFails.get(id) || 0) + 1;
    routeFails.set(id, n);
    const sec = Math.min(3600, 150 * Math.pow(2, n - 1));
    traversalFailures.mark(`${id}:0`, sec); traversalFailures.mark(`${id}:1`, sec); // 入口の両端とも
  }
  /** 渡る試みに失敗した: 足がかり(丸太)を覚え、引き返す。 */
  function failRoute() {
    markRouteFailed(wander.routePlan);
    wander.routePlan = null;
    aiClimb.cancel(); nonWalkVertical.climbing = false;
    startTurnAround();
  }
  function computeWanderLegsRaw(next) {
    const insideIgloo = iglooActiveState
      && Math.hypot(wander.pos.x - campX, wander.pos.y - campZ) < iglooRadius * 0.95;
    const enteringIgloo = next.activity === 'igloo';
    if (insideIgloo || enteringIgloo) {
      const approach = pickIglooApproachPoint();
      if (insideIgloo && enteringIgloo) return [approach, next.target]; // 通常は起こらないが念のため
      if (insideIgloo) return [approach, ...buildWanderPath(approach.x, approach.z, next.target.x, next.target.z)];
      return [approach, next.target]; // 外から中へ
    }
    return buildWanderPath(wander.pos.x, wander.pos.y, next.target.x, next.target.z);
  }

  /**
   * from→toへ、一直線ではなく途中に横ズレした経由点を挟んだ経路を作る
   * (距離が長いほど、より大きく・複数回曲がりながら歩くようにする)。
   */
  function buildWanderPath(fromX, fromZ, toX, toZ) {
    const dx = toX - fromX, dz = toZ - fromZ;
    const dist = Math.hypot(dx, dz);
    const path = [];
    if (dist > 9) {
      const legs = dist > 26 ? 2 : 1;
      const dirX = dx / dist, dirZ = dz / dist;
      const perpX = -dirZ, perpZ = dirX; // 進行方向に対して垂直な向き
      for (let i = 1; i <= legs; i++) {
        const t = i / (legs + 1);
        const baseX = fromX + dx * t;
        const baseZ = fromZ + dz * t;
        const lateral = (Math.random() - 0.5) * dist * 0.32;
        path.push({ x: baseX + perpX * lateral, z: baseZ + perpZ * lateral });
      }
    }
    path.push({ x: toX, z: toZ });
    return path;
  }

  // ================================================================
  // v1.53 E2c: 閉じ込められた時の脱出(行ったり来たりを繰り返して、抜け出せなくなる状態の安全網)
  // ================================================================
  // 既存のスタック検知(1.2秒ごとの進み具合)は、壁際でごく小さく左右に揺れ続ける状態を「動いている/近づいている」と
  // 見誤る。そこで、もっと長い時間(ESCAPE_WINDOW_SEC)の「居た範囲」で見る: 歩いているつもりなのにその範囲が
  // ESCAPE_MAX_SPAN未満なら、閉じ込められているとみなして、物理的に通れる向きを探して抜け出す。
  //   1回目: 通れる向きへ、少し遠くまで歩く(回避の円は無視して、物理的な障害だけを避ける)
  //   続けて起きたら: 距離を伸ばし、その行き先は一定時間えらばない(同じ場所へ向かい直さない)
  //   どの向きにも通れない(完全に囲まれている): 無理に動かず休み、あとでまた調べる
  const ESCAPE_WINDOW_SEC = 12;       // この秒数の間、同じ狭い範囲にいたら閉じ込められていると判定
  const ESCAPE_WINDOW_BANK_SEC = 4;   // v1.78: 川辺の袋小路(川3.5m以内+岩2m以内)では、この秒数で判定
  const ESCAPE_MAX_SPAN = 2.0;        // その間に居た範囲(外接する四角の対角線)がこれ未満なら
  const ESCAPE_DISTANCES = [9, 13, 17]; // 脱出で歩く距離(連続して起きるたびに長くなる)
  const ESCAPE_ESCALATE_WITHIN_SEC = 90; // 前回の脱出からこの時間内にまた起きたら、段階を上げる
  const BLOCKED_GOAL_SEC = 180;       // 行き詰まった行き先を、この時間は選ばない
  const BLOCKED_GOAL_RADIUS = 7;      // 行き詰まった行き先の、この範囲内も選ばない
  const escapeState = { samples: [], timer: 0, level: 0, lastEscapeSec: -1e9, blockedGoals: [], total: 0 };
  function resetEscapeWatch() { escapeState.samples.length = 0; escapeState.timer = 0; }
  /** 行き詰まった行き先の近くを選んでしまったら、数回まで選び直す。 */
  function pickActivityAvoidingBlocked() {
    const now = clock.elapsedTime;
    escapeState.blockedGoals = escapeState.blockedGoals.filter((g) => g.until > now);
    let next = pickNextWanderActivity();
    for (let i = 0; i < 6 && escapeState.blockedGoals.length && next.target; i++) {
      const t = next.target;
      if (!escapeState.blockedGoals.some((g) => Math.hypot(g.x - t.x, g.z - t.z) < BLOCKED_GOAL_RADIUS)) break;
      next = pickNextWanderActivity();
    }
    return next;
  }
  /** (x,z)へ歩いて行けるか(物理的に通れない所・水・回避の円の中へ入り込む所は不可)。出発点が円の中でも、外へ出る向きは通す。 */
  function escapeBlockedAt(x, z, sx, sz, obs) {
    if (Math.hypot(x - snowmanHomeX, z - snowmanHomeZ) > WANDER_RADIUS) return true;
    if (traversal.isWaterBlocked(x, z, null)) return true;
    const rr = playerSnowman.collision.collisionRadius;
    for (const o of obs) {
      const lim = o.radius + rr * 0.6;
      const d = Math.hypot(x - o.x, z - o.z);
      if (d < lim && d < Math.hypot(sx - o.x, sz - o.z) - 0.05) return true; // 円の中へ、さらに深く入る向きは不可
    }
    return false;
  }
  /** v1.78: 川のすぐそば(水際から3.5m以内)で、岩などが2m以内にある「川辺の袋小路」にいるか。 */
  function isBankPocket(x, z) {
    const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid);
    if (distance - getWaterEdgeDistance(width) > 3.5) return false;
    for (const o of aiObstacles()) if (Math.hypot(x - o.x, z - o.z) < o.radius + 2.0) return true;
    return false;
  }
  /** いまの位置から、通れる向きを探す。{x,z,clear}(clear=その向きに歩ける距離)か、無ければnull。
   *  v1.78: 川の近く(6m以内)では、川から遠ざかり、高いほう(上り)へ向かう向きを優先する(川辺の袋小路から、上へ上がって抜ける)。 */
  function findEscapeDirection(maxDist) {
    const sx = wander.pos.x, sz = wander.pos.y;
    const obs = aiObstacles();
    const rv = distanceToRiver(sx, sz, riverSamplesForAvoid);
    const nearRiver = rv.distance - getWaterEdgeDistance(rv.width) < 6;
    let riverAwayX = 0, riverAwayZ = 0;
    if (nearRiver) {
      const np = nearestRiverPoint(sx, sz, riverSamplesForAvoid);
      const rdx = sx - np.x, rdz = sz - np.z, rl = Math.hypot(rdx, rdz) || 1;
      riverAwayX = rdx / rl; riverAwayZ = rdz / rl;
    }
    const h0 = terrainHeightAt(sx, sz);
    // 近くの障害物の中心から離れる向きを、少し優先する(壁から離れる)
    let awayX = 0, awayZ = 0;
    for (const o of obs) {
      const d = Math.hypot(sx - o.x, sz - o.z);
      if (d < o.radius + 4) { const w = 1 / Math.max(0.5, d); awayX += (sx - o.x) * w; awayZ += (sz - o.z) * w; }
    }
    const aLen = Math.hypot(awayX, awayZ) || 1; awayX /= aLen; awayZ /= aLen;
    const N = 24, cands = [];
    const phase = Math.random() * Math.PI * 2;
    for (let i = 0; i < N; i++) {
      const a = phase + (i / N) * Math.PI * 2;
      const dx = Math.cos(a), dz = Math.sin(a);
      let clear = 0;
      for (let d = 0.5; d <= maxDist + 1e-6; d += 0.5) {
        if (escapeBlockedAt(sx + dx * d, sz + dz * d, sx, sz, obs)) break;
        clear = d;
      }
      if (clear >= (nearRiver ? 2.5 : 4)) {
        let score = Math.min(clear, maxDist) + (dx * awayX + dz * awayZ) * 3 + Math.random() * 2;
        if (nearRiver) { // 川から遠ざかる向き+上り坂を優先
          const len = Math.min(clear, maxDist);
          const up = (terrainHeightAt(sx + dx * len, sz + dz * len) - h0) / Math.max(len, 1);
          score += (dx * riverAwayX + dz * riverAwayZ) * 6 + Math.max(-0.5, Math.min(0.8, up)) * 8;
        }
        cands.push({ dx, dz, clear, score });
      }
    }
    if (!cands.length) return null;
    cands.sort((p, q) => q.score - p.score);
    const c = cands[0];
    const len = Math.min(c.clear, maxDist);
    return { x: sx + c.dx * len, z: sz + c.dz * len, clear: c.clear };
  }
  /** 閉じ込められた: 通れる向きへ抜け出す。 */
  function triggerEscape() {
    const now = clock.elapsedTime;
    escapeState.level = (now - escapeState.lastEscapeSec < ESCAPE_ESCALATE_WITHIN_SEC) ? Math.min(ESCAPE_DISTANCES.length, escapeState.level + 1) : 1;
    escapeState.lastEscapeSec = now;
    escapeState.total++;
    resetEscapeWatch();
    // 向かっていた行き先は、しばらく選ばない
    const goal = wander.legs.length ? wander.legs[wander.legs.length - 1] : { x: wander.target.x, z: wander.target.y };
    escapeState.blockedGoals.push({ x: goal.x, z: goal.z, until: now + BLOCKED_GOAL_SEC });
    if (wander.routePlan) { markRouteFailed(wander.routePlan); wander.routePlan = null; }
    aiClimb.cancel(); nonWalkVertical.climbing = false;
    wander.detouring = 0; wander.turningAway = 0; wander.jumpAssist = false;
    const escBase = ESCAPE_DISTANCES[escapeState.level - 1];
    const bankPocket = isBankPocket(wander.pos.x, wander.pos.y);
    const dir = findEscapeDirection(bankPocket ? Math.max(12, escBase) : escBase);
    activityLog.event('escape', { level: escapeState.level, bank: bankPocket, found: !!dir, x: wander.pos.x, z: wander.pos.y, edge: +edgeAt(wander.pos.x, wander.pos.y).toFixed(1) }); // v1.78: 川辺の袋小路では、最初から遠く(12m以上)へ
    if (!dir) {
      // どの向きにも通れない(完全に囲まれている): 無理に動かず、しばらく休んでからまた調べる
      wander.legs = []; wander.waiting = true; wander.waitTimer = 15 + Math.random() * 10; wander.waitElapsed = 0;
      wander.baseHeading = wander.heading; wander.walking = false; wander.nextRestMin = 8; wander.nextRestMax = 14; wander.activity = 'idle';
      return;
    }
    wander.legs = [{ x: dir.x, z: dir.z, raw: true, act: 'escape' }];
    wander.target.set(dir.x, dir.z);
    wander.activity = 'walk'; wander.nextRestMin = 2; wander.nextRestMax = 5;
    resetStuckCheck();
  }
  /** 歩いている間、居た範囲を見張る。閉じ込められていれば脱出を始めてtrueを返す。 */
  function updateEscapeWatch(delta) {
    const leg0 = wander.legs[0];
    // 丸太を渡る・跳ぶ・引き上げる最中や、脱出の最中は見張らない(それぞれの失敗処理がある/脱出自体が抜け出す動き)
    if (aiClimb.active || !nonWalkVertical.grounded || (leg0 && leg0.raw && leg0.act !== 'approach')) { resetEscapeWatch(); return false; }
    escapeState.timer += delta;
    if (escapeState.timer < 1.0) return false;
    escapeState.timer = 0;
    escapeState.samples.push(wander.pos.x, wander.pos.y);
    const maxN = isBankPocket(wander.pos.x, wander.pos.y) ? ESCAPE_WINDOW_BANK_SEC : ESCAPE_WINDOW_SEC; // v1.78: 川辺の袋小路では、4秒で脱出を始める
    while (escapeState.samples.length > maxN * 2) escapeState.samples.splice(0, 2);
    if (escapeState.samples.length < maxN * 2) return false;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (let i = 0; i < escapeState.samples.length; i += 2) {
      const x = escapeState.samples[i], z = escapeState.samples[i + 1];
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    if (Math.hypot(maxX - minX, maxZ - minZ) >= ESCAPE_MAX_SPAN) return false;
    triggerEscape();
    return true;
  }

  // ================================================================
  // v1.56-H5: 行き来のループの根本対策(長時間の進捗監視・同じ動きの繰り返し検出・乗り越え・最後の保証)
  // ================================================================
  // 既存の閉じ込め検知(上のE2c)は「12秒・2m以内」だけが条件で、行き来の幅が広い場合や、ジャンプ・引き上げを試して戻る
  // ループ(見張りが毎回リセット)では反応せず、同じ動きが何時間も続くことがあった。ここでは歩き方ではなく「進捗」で見る
  // (wander-watchdog.js)。段階: 1=脱出 → 2=丸太を乗り越える(無ければ強い脱出) → 3=大きなジャンプで安全な地面へ(必ず終わる)。
  const stagnation = createStagnationWatchdog();
  const repeats = createRepeatDetector({ limit: 3, windowSec: 300 });
  wander.hurdle = null; // { phase:'approach'|'up'|'down', plan, timer, goal }
  wander.hop = null;    // { t, dur, from, to, apex }
  const watchdogStats = { stagnations: 0, hurdles: 0, hops: 0, repeats: 0, lastLevel: 0, lastReason: '' };
  const isNonLogObstacleAt = (x, z, pad) => { for (const o of collisionObstacles) if (!o.low && Math.hypot(x - o.x, z - o.z) < o.radius + pad) return true; return false; };
  function currentGoal() { return wander.legs.length ? wander.legs[wander.legs.length - 1] : { x: wander.target.x, z: wander.target.y }; }

  /** 進路をふさぐ丸太を、よじ登って乗り越える。計画できたらtrue(丸太の手前まで歩いて、よじ登り、向こう側へよじ降りる)。 */
  function startHurdleToward(gx, gz) {
    const plan = traversal.planHurdle(wander.pos.x, wander.pos.y, gx, gz, {
      isFailed: (k) => traversalFailures.isFailed(k), isBlocked: (x, z) => isNonLogObstacleAt(x, z, 0.7),
    });
    if (!plan) return false;
    wander.hurdle = { phase: 'approach', plan, timer: 0, goal: { x: gx, z: gz } };
    wander.legs = []; wander.detouring = 0; wander.turningAway = 0; wander.waiting = false; wander.routePlan = null;
    wander.collectTask = null; wander.baseTask = null; wander.activity = 'walk';
    watchdogStats.hurdles++;
    return true;
  }
  function failHurdle() {
    const h = wander.hurdle; wander.hurdle = null;
    aiClimb.cancel(); nonWalkVertical.climbing = false;
    if (h) traversalFailures.mark(h.plan.key, 600); // この丸太の乗り越えは、しばらく試さない
    startTurnAround();
  }
  function updateHurdle(delta) {
    const h = wander.hurdle; if (!h) return false;
    if (h.phase !== 'approach') return false; // よじ登り・よじ降りの最中は、aiClimbが動かす
    h.timer += delta;
    const a = h.plan.approach, dx = a.x - wander.pos.x, dz = a.z - wander.pos.y, d = Math.hypot(dx, dz);
    if (h.timer > 14) { failHurdle(); return true; }
    if (d < 0.3) {
      const c = h.plan.crest;
      aiClimb.start(wander.pos.x, wander.pos.y, nonWalkVertical.y, c.x, c.z, c.y, climbDurationFor(h.plan.rise));
      nonWalkVertical.climbing = true; wander.walking = false; h.phase = 'up';
      return true;
    }
    const step = Math.min(d, WANDER_SPEED * delta);
    wander.pos.x += (dx / d) * step; wander.pos.y += (dz / d) * step; // 手前までは、障害物の回避を無視してまっすぐ(他の障害物は計画の時点で避けてある)
    wander.heading = stepHeading(wander.heading, Math.atan2(dx, dz), WANDER_MAX_TURN_RATE, delta);
    wander.walking = true;
    return true;
  }
  function onHurdleClimbDone() {
    const h = wander.hurdle; if (!h) return;
    if (h.phase === 'up') { // てっぺんに乗った: 向こう側へよじ降りる
      const c = h.plan.crest, e = h.plan.exit;
      aiClimb.start(c.x, c.z, c.y, e.x, e.z, e.y, climbDurationFor(h.plan.drop));
      nonWalkVertical.climbing = true; h.phase = 'down';
      return;
    }
    // 向こう側に降りた: 元の行き先へ歩き出す。進捗とする
    wander.hurdle = null;
    wander.legs = [{ x: h.goal.x, z: h.goal.z }];
    wander.target.set(h.goal.x, h.goal.z);
    wander.activity = 'walk'; wander.nextRestMin = 3; wander.nextRestMax = 7;
    stagnation.markProgress(); resetEscapeWatch(); resetStuckCheck();
  }

  /** 最後の保証: 大きなジャンプ(放物線)で、近くの安全な地面へ。丸太・木・岩・水から離れた所を選ぶ。 */
  function startRescueHop() {
    const rr = playerSnowman.collision.collisionRadius;
    const valid = (x, z) => {
      if (Math.hypot(x - snowmanHomeX, z - snowmanHomeZ) > WANDER_RADIUS * 0.95) return false;
      if (traversal.isWaterBlocked(x, z, null)) return false;
      for (const o of collisionObstacles) if (Math.hypot(x - o.x, z - o.z) < o.radius + rr + 1.2) return false;
      return true;
    };
    valid.room = (x, z) => { let m = 1e9; for (const o of collisionObstacles) m = Math.min(m, Math.hypot(x - o.x, z - o.z) - o.radius); return Math.min(m, 6); };
    let spot = findRescueSpot({ x: wander.pos.x, z: wander.pos.y, isValid: valid, minDist: 9, maxDist: 50 });
    if (!spot) { const hub = restHub(); const t = pickRelaxSpotNear(hub.x, hub.z, 1.7); spot = { x: t.x, z: t.z }; } // 見つからなければ、ついている焚き火(なければキャンプ)のそば
    aiClimb.cancel();
    wander.hurdle = null; wander.legs = []; wander.detouring = 0; wander.turningAway = 0; wander.waiting = false; wander.routePlan = null;
    wander.collectTask = null; wander.baseTask = null; wander.jumpAssist = false;
    wander.hop = { t: 0, dur: 1.7, from: { x: wander.pos.x, z: wander.pos.y, y: nonWalkVertical.y }, to: { x: spot.x, z: spot.z, y: snowGroundAt(spot.x, spot.z) }, apex: 3.2 };
    nonWalkVertical.climbing = true; wander.walking = false;
    watchdogStats.hops++;
  }
  function updateHop(delta) {
    const h = wander.hop; if (!h) return false;
    h.t += delta / h.dur;
    const p = hopPoint(h.from, h.to, h.apex, h.t);
    wander.pos.set(p.x, p.z); nonWalkVertical.forceY(p.y);
    wander.heading = stepHeading(wander.heading, Math.atan2(h.to.x - h.from.x, h.to.z - h.from.z), 6, delta);
    wander.walking = false;
    if (h.t >= 1) {
      wander.hop = null; nonWalkVertical.climbing = false;
      wander.waiting = true; wander.waitTimer = 3 + Math.random() * 3; wander.waitElapsed = 0; wander.baseHeading = wander.heading;
      wander.activity = 'idle'; wander.nextRestMin = 5; wander.nextRestMax = 10;
      stagnation.markProgress(); resetEscapeWatch(); resetStuckCheck();
    }
    return true;
  }

  /** 行き詰まりの段階に応じた手を打つ。1=脱出 2=乗り越え(無ければ強い脱出) 3=大きなジャンプ。 */
  function handleStagnation(level) {
    watchdogStats.stagnations++; watchdogStats.lastLevel = level;
    const g = currentGoal();
    if (level >= 3) { watchdogStats.lastReason = 'hop'; startRescueHop(); return; }
    if (level === 2) {
      watchdogStats.lastReason = 'hurdle';
      if (startHurdleToward(g.x, g.z) || startHurdleToward(snowmanHomeX, snowmanHomeZ)) return;
    } else watchdogStats.lastReason = 'escape';
    triggerEscape();
  }

  /** いま進んでいる向きの先にある、いちばん近い障害物の「場所×向き」の署名。無ければnull。 */
  function blockerAhead() {
    const hx = Math.sin(wander.heading), hz = Math.cos(wander.heading);
    let best = null, bd = 1e9;
    for (const o of collisionObstacles) {
      const dx = o.x - wander.pos.x, dz = o.z - wander.pos.y, len = Math.hypot(dx, dz) || 1e-6, d = len - o.radius;
      if (d < 3 && (dx * hx + dz * hz) / len > 0.2 && d < bd) { bd = d; best = o; }
    }
    return best ? { o: best, hx, hz } : null;
  }
  /** 同じ場所・同じ向きの行き詰まりが、5分に3回起きたら、別の手に切り替える。切り替えたらtrue。 */
  function onRepeatedBlock() {
    watchdogStats.repeats++; watchdogStats.lastReason = 'repeat';
    const g = currentGoal();
    escapeState.blockedGoals.push({ x: g.x, z: g.z, until: clock.elapsedTime + BLOCKED_GOAL_SEC * 2 }); // この行き先は、しばらく選ばない
    if (startHurdleToward(g.x, g.z)) return true;
    triggerEscape();
    return true;
  }
  function noteBlockedHere() {
    const b = blockerAhead(); if (!b) return false;
    const sig = blockerSignature(b.o.x, b.o.z, b.hx, b.hz);
    if (repeats.record(sig, clock.elapsedTime) < repeats.limit) return false;
    repeats.clear(sig);
    return onRepeatedBlock();
  }
  function noteWallDetour(wall) {
    const mx = (wall.x1 + wall.x2) / 2, mz = (wall.z1 + wall.z2) / 2;
    const sig = 'wall|' + blockerSignature(mx, mz, Math.sin(wander.heading), Math.cos(wander.heading), 6);
    if (repeats.record(sig, clock.elapsedTime) < repeats.limit) return false;
    repeats.clear(sig);
    return onRepeatedBlock();
  }

  /** 現在の目的地をあきらめ、その場で向きを変えてから別の場所へ歩き出す。 */
  function startTurnAround() {
    if (noteBlockedHere()) return; // v1.56-H5: 同じ場所・同じ向きで3回行き詰まったら、別の手(乗り越え/強い脱出)に切り替える
    wander.collectTask = null; wander.baseTask = null; // v1.54: 着く前に行き詰まったら、拾い物・チェストの動作もあきらめる
    if (wander.routePlan) { markRouteFailed(wander.routePlan); wander.routePlan = null; } // 途中で行き詰まった足がかりは覚えておく
    wander.legs = [];
    wander.detouring = 0;
    wander.turningAway = 0.7 + Math.random() * 0.4; // この秒数はその場で回転を優先する
    wander.turnHeadingTarget = wander.heading + (Math.random() < 0.5 ? 1 : -1) * (Math.PI * 0.5 + Math.random() * Math.PI * 0.4);
    wander.walking = true; // 回転中も「歩いている」扱いにして足踏みアニメを出す
  }

  /** スタック検知の基準(位置・目的地までの距離・連続回数)を現在の状態へ取り直す。目的地を設定した直後に呼ぶ。 */
  function resetStuckCheck() {
    wander.stuckCheckTimer = STUCK_CHECK_INTERVAL;
    wander.stuckCheckPos.copy(wander.pos);
    wander.stuckCheckDist = Math.hypot(wander.target.x - wander.pos.x, wander.target.y - wander.pos.y);
    wander.noApproachStrikes = 0;
  }

  // ================================================================
  // v1.54 E3/E4: 拾い物の動作(眺める→拾う/拾わない→見回す)と、チェストへ帰ってしまう動作
  // ================================================================
  // どちらも、歩いて行く部分は既存の行き先(legs)の仕組みをそのまま使い、着いたあとの「その場の動作」だけを
  // 状態機械として持つ。着く前に行き詰まったら(startTurnAround)、動作ごとあきらめる。
  function collectActivity(cand) {
    return { target: { x: cand.x, z: cand.z }, restMin: 3, restMax: 7, activity: 'idle', collect: cand };
  }
  const TASK_FACE_RATE = WANDER_MAX_TURN_RATE * 1.3;
  /** (x,z)の方を向く。向きの差(rad)を返す。 */
  function faceToward(x, z, delta) {
    const want = Math.atan2(x - wander.pos.x, z - wander.pos.y);
    wander.heading = stepHeading(wander.heading, want, TASK_FACE_RATE, delta);
    let d = want - wander.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    return Math.abs(d);
  }
  const rand2 = (r) => r[0] + Math.random() * (r[1] - r[0]);
  function endTasks() {
    wander.collectTask = null; wander.baseTask = null; wander.musicTask = null; wander.buildTask = null;
    wander.waiting = true; wander.waitTimer = 0.4 + Math.random() * 0.8; wander.waitElapsed = 0;
    wander.baseHeading = wander.heading; wander.walking = false; wander.activity = 'idle';
    wander.nextRestMin = 3; wander.nextRestMax = 8;
  }
  /** 着いた: 眺め始める。物がもう無い/遠すぎる時はfalse(通常の休みへ)。 */
  function beginCollectTask() {
    const ct = wander.collectTask;
    if (!ct) return false;
    const c = ct.cand;
    if (!collectRegistry.exists(c) || Math.hypot(c.x - wander.pos.x, c.z - wander.pos.y) > 3.6) { wander.collectTask = null; return false; }
    const kind = collectRegistry.kindOf(c.kind);
    ct.phase = 'investigate'; ct.timer = rand2(kind.investigateSec);
    return true;
  }
  function runCollectTask(ct, delta) {
    wander.walking = false; resetEscapeWatch(); resetStuckCheck();
    const c = ct.cand;
    if (ct.phase === 'investigate') {
      faceToward(c.x, c.z, delta);
      ct.timer -= delta;
      if (ct.timer > 0) return true;
      const kind = collectRegistry.kindOf(c.kind);
      let took = false;
      // 拾うと決めた時だけ。大きな物は、拾わずに眺めるだけ(データのsizeで決まる)。ポーチに入らなければ拾わない。
      const forced = builderWants(kind.itemId); // v1.103: 作る材料は、ポーチがいっぱいでも・気まぐれでも、必ず拾う
      if (collectRegistry.exists(c) && (forced || collectRegistry.decideCollect(c)) && (pouch.canTake(kind.itemId) || (forced && inventory.canAdd(kind.itemId, 1)))) {
        const canPouch = pouch.canTake(kind.itemId), itemId = collectRegistry.take(c);
        if (itemId) { if (canPouch) took = pouch.take(itemId); else if (inventory.canAdd(itemId, 1)) { inventory.add(itemId, 1); took = true; } }
      }
      if (!took && collectRegistry.exists(c)) collectRegistry.ignore(c, clock.elapsedTime + SNOWMAN_COLLECT.ignoreAfterDeclineSec); // 拾わなかった物は、しばらく気にしない
      activityLog.event('collect', { ck: c.kind, x: c.x, z: c.z, took, item: kind.itemId, edge: +edgeAt(c.x, c.z).toFixed(1) });
      ct.phase = 'around'; ct.timer = rand2(SNOWMAN_COLLECT.lookAroundSec); ct.t0 = ct.timer; ct.took = took;
      return true;
    }
    if (ct.phase === 'around') {
      ct.timer -= delta;
      wander.heading += Math.sin((ct.t0 - ct.timer) * 2.4) * 0.6 * delta; // きょろきょろ見回す
      if (ct.timer <= 0) endTasks();
      return true;
    }
    return false;
  }
  /** 気まぐれ: しまいに来たチェスト(ch)にジャック・オー・ランタンがあれば、頭にかぶってみる。かぶっていれば、また脱いでしまうこともある。 */
  function aiLanternWhim(ch) {
    if (!ch) return;
    const head = equipment.get('head');
    if (!head && ch.storage.count('jack_o_lantern') > 0 && Math.random() < 0.4) {
      if (ch.storage.take('jack_o_lantern', 1) > 0) equipment.set('head', 'jack_o_lantern');
    } else if (head === 'jack_o_lantern' && Math.random() < 0.3) {
      if (ch.storage.store('jack_o_lantern', 1) > 0) equipment.set('head', null);
    }
  }
  function beginChestTask() {
    const it = wander.baseTask ? wander.baseTask.it : null;
    wander.baseTask = { phase: 'face', timer: 1.6, stored: 0, it };
    wander.legs = [];
  }
  function runBaseTask(bt, delta) {
    wander.walking = false; resetEscapeWatch(); resetStuckCheck();
    const COL = SNOWMAN_COLLECT;
    const it = bt.it, chest = it && it.chest; // v1.84: しまう先は、置いたチェスト。途中で拾われたら、やめる
    if (!chest || !placedItems.includes(it)) { endTasks(); return true; }
    if (bt.phase === 'face') { // チェストの方を向く(向き終えるか、1.6秒たつまで)
      const err = faceToward(it.x, it.z, delta);
      bt.timer -= delta;
      if (err < 0.15 || bt.timer <= 0) { bt.phase = 'open'; bt.timer = COL.chestOpenSec; chest.open(); }
      return true;
    }
    faceToward(it.x, it.z, delta);
    if (bt.phase === 'open') {
      bt.timer -= delta;
      if (bt.timer <= 0 && chest.settled()) { bt.phase = 'store'; bt.timer = 0.2; }
      return true;
    }
    if (bt.phase === 'store') { // 1個ずつしまう
      bt.timer -= delta;
      if (bt.timer > 0) return true;
      bt.timer = COL.chestStoreEachSec;
      if (pouch.isEmpty()) { bt.phase = 'close'; bt.timer = COL.chestCloseSec; chest.close(); return true; }
      const id = pouch.giveOne();
      if (id) {
        if (chest.storage.store(id, 1) > 0) bt.stored++;
        else { inventory.add(id, 1); bt.phase = 'close'; bt.timer = COL.chestCloseSec; chest.close(); } // チェストが満杯: 持ち帰って閉じる
      } else { bt.phase = 'close'; bt.timer = COL.chestCloseSec; chest.close(); } // 手元から先に無くなっていた分は、数えから外した
      return true;
    }
    if (bt.phase === 'close') {
      bt.timer -= delta;
      if (bt.timer <= 0 && chest.settled()) { bt.phase = 'pause'; bt.timer = rand2(COL.chestPauseSec); aiLanternWhim(chest); }
      return true;
    }
    if (bt.phase === 'pause') {
      bt.timer -= delta;
      if (bt.timer <= 0) endTasks();
      return true;
    }
    return false;
  }
  /** 着いたあとの動作が進行中なら進める(trueを返したら、その間は歩かない)。 */
  function updateWanderTasks(delta) {
    const ct = wander.collectTask, bt = wander.baseTask;
    if (ct && ct.phase !== 'goto') return runCollectTask(ct, delta);
    if (bt && bt.phase !== 'goto') return runBaseTask(bt, delta);
    const mt = wander.musicTask; // v1.101
    if (mt && mt.phase !== 'goto' && mt.phase !== 'goto2') return runMusicTask(mt, delta);
    const bk = wander.buildTask; // v1.103
    if (bk && bk.phase !== 'goto') return runBuildTask(bk, delta);
    return false;
  }

  function updateWanderAI(delta) {
    if (wander.hop && updateHop(delta)) return; // v1.56-H5: 最後の保証の大きなジャンプの最中
    // v1.53 E2: 手で縁をつかんで引き上げている最中は、その動きだけを進める(歩行モードと同じ引き上げ)
    if (aiClimb.active) {
      const c = aiClimb.update(delta);
      if (c) {
        wander.pos.set(c.x, c.z); nonWalkVertical.forceY(c.y); wander.walking = false;
        if (c.done) { nonWalkVertical.climbing = false; resetStuckCheck(); if (wander.hurdle) onHurdleClimbDone(); }
      }
      return;
    }
    if (wander.hurdle && updateHurdle(delta)) return; // v1.56-H5: 丸太を乗り越えている最中(手前まで歩く)
    if (updateWanderTasks(delta)) return; // v1.54: 拾い物・チェストの動作の最中
    if (wander.waiting) {
      resetEscapeWatch(); // 休んでいる間は、動かなくて当たり前
      wander.waitTimer -= delta;
      wander.waitElapsed += delta;
      wander.walking = false;
      // 完全に静止させず、ゆっくり首を振って周囲を見回しているように見せる
      if (wander.holdHeading != null) wander.heading = stepHeading(wander.heading, wander.holdHeading, 2.2, delta); // v1.78: 寝る場所では、決めた向き(体を伸ばせる向き)へ向く
      else wander.heading = wander.baseHeading + Math.sin(wander.waitElapsed * 0.45) * 0.5;
      if (wander.waitTimer <= 0 && wander.holdHeading == null) {
        wander.waiting = false;
        const next = pickActivityAvoidingBlocked();
        wander.legs = computeWanderLegs(next);
        wander.detouring = 0;
        const firstLeg = wander.legs[0];
        wander.target.set(firstLeg.x, firstLeg.z);
        wander.nextRestMin = next.restMin;
        wander.nextRestMax = next.restMax;
        wander.activity = next.activity;
        resetStuckCheck();
      }
      return;
    }

    // --- その場で方向転換している最中 ---
    if (wander.turningAway > 0) {
      wander.turningAway -= delta;
      const turnRate = 2.2; // rad/sec
      let diff = wander.turnHeadingTarget - wander.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff)); // -PI〜PIに正規化
      const step = Math.max(-turnRate * delta, Math.min(turnRate * delta, diff));
      wander.heading += step;
      if (wander.turningAway <= 0 || Math.abs(diff) < 0.05) {
        wander.turningAway = 0;
        // 向きを変え終わったら、新しい行き先を選び直して歩き出す
        const next = pickActivityAvoidingBlocked();
        wander.legs = computeWanderLegs(next);
        wander.detouring = 0;
        const firstLeg = wander.legs[0];
        wander.target.set(firstLeg.x, firstLeg.z);
        wander.nextRestMin = next.restMin;
        wander.nextRestMax = next.restMax;
        wander.activity = next.activity;
        resetStuckCheck();
      }
      return;
    }

    // v1.56-H5: 進捗の見張り(狭い範囲から出ない/歩き続けて1度も着かない状態が長く続いたら、段階的に強い手を打つ)
    const stagLevel = stagnation.tick(delta, { x: wander.pos.x, z: wander.pos.y, walking: true });
    if (stagLevel) { handleStagnation(stagLevel); return; }
    // v1.53 E2c: 長い時間、同じ狭い範囲から出られていなければ、閉じ込められているとみなして抜け出す
    if (updateEscapeWatch(delta)) return;

    // --- スタック検知: 歩いているつもりで一定時間ほとんど進めていない、または
    //     (2026-09 v1.25) 動いてはいるが目的地に近づけていない状態が続けば、
    //     何か(テント・木・岩など)に阻まれているとみなして方向転換する ---
    wander.stuckCheckTimer -= delta;
    if (wander.stuckCheckTimer <= 0) {
      const moved = wander.pos.distanceTo(wander.stuckCheckPos);
      const distNow = Math.hypot(wander.target.x - wander.pos.x, wander.target.y - wander.pos.y);
      const prog = isMakingProgress(moved, wander.stuckCheckDist, distNow, STUCK_MIN_PROGRESS, STUCK_MIN_APPROACH);
      if (!prog.moved) {
        startTurnAround();
        return;
      }
      wander.noApproachStrikes = prog.approaching ? 0 : wander.noApproachStrikes + 1;
      if (wander.noApproachStrikes >= STUCK_MAX_NO_APPROACH_CHECKS) {
        startTurnAround();
        return;
      }
      wander.stuckCheckTimer = STUCK_CHECK_INTERVAL;
      wander.stuckCheckPos.copy(wander.pos);
      wander.stuckCheckDist = distNow;
    }

    const dx = wander.target.x - wander.pos.x;
    const dz = wander.target.y - wander.pos.y;
    const dist = Math.hypot(dx, dz);
    const leg0 = wander.legs[0];
    const onRoute = !!(leg0 && leg0.raw);
    // v1.53 E2: 丸太の入口で、必要な動作(ジャンプ/引き上げ)をする。歩いて乗れる高さなら何もしない。
    if (onRoute && leg0.act === 'mount' && nonWalkVertical.grounded && !aiClimb.active && dist > 0.3) {
      // 丸太の端の手前で、物理的に止められる位置(足元の円が幹に触れる所≒端から0.6〜0.8m)に着くより前に動作を始める。
      // 1回目はプランどおり(歩けない高さで届くならジャンプ、高ければ引き上げ)。ジャンプで乗れなかったら、
      // 2回目からは確実な引き上げに切り替える(手が届く高さなら、必ず乗れる)。3回失敗したらあきらめる。
      const wantClimb = leg0.action === ACTION.CLIMB || (leg0.action === ACTION.JUMP && leg0.tries >= 1);
      const trig = leg0.action === ACTION.WALK ? 0 : wantClimb ? 1.9 : 1.75;
      if (trig > 0 && dist < trig) {
        if (++leg0.tries > 3) { failRoute(); return; } // 何度やっても乗れない: あきらめる
        if (!wantClimb) { if (nonWalkVertical.jump()) wander.jumpAssist = true; }
        else if (Number.isFinite(leg0.topY)) {
          aiClimb.start(wander.pos.x, wander.pos.y, nonWalkVertical.y, leg0.x, leg0.z, leg0.topY, climbDurationFor(leg0.rise || 0)); // v1.56-H5: 高い丸太ほどゆっくり、よいしょと
          nonWalkVertical.climbing = true; wander.walking = false; return;
        }
      }
    }
    if (dist < 0.3) {
      // 丸太の上へ乗れたか/歩いている途中で落ちていないかを確かめる(乗れていなければ、その足がかりはあきらめる)
      if (onRoute && (leg0.act === 'mount' || leg0.act === 'along')
        && !traversal.isSupportedBySurface(wander.pos.x, wander.pos.y, nonWalkVertical.y)) { failRoute(); return; }
      const arrivedLeg = wander.legs[0];
      wander.legs.shift();
      if (wander.legs.length === 0 && !(arrivedLeg && arrivedLeg.act === 'escape')) stagnation.markProgress(); // v1.56-H5: 最終の目的地に着いた=進捗(脱出の行き先に着いただけでは進捗にしない)
      if (wander.detouring) wander.detouring--; // 回り込みの経由点に着いた
      if (wander.legs.length > 0) {
        // まだ経由点が残っている: 休まず次の区間へ歩き続ける(曲がりながら進む)
        const nextLeg = wander.legs[0];
        wander.target.set(nextLeg.x, nextLeg.z);
        resetStuckCheck();
        return;
      }
      if (wander.routePlan) { routeFails.delete(logIdOfRouteKey(wander.routePlan.key)); crossedLogs.add(logIdOfRouteKey(wander.routePlan.key)); lastCrossSec = clock.elapsedTime; } // 渡り終えた: その丸太は「渡ったことがある」
      wander.routePlan = null; // 渡り終えた/目的地に着いた
      // v1.54: 拾い物・チェストの目的地に着いたら、その場の動作を始める(休みに入る代わりに)
      if (wander.collectTask && beginCollectTask()) { wander.walking = false; return; }
      if (wander.musicTask) { beginMusicTask(); wander.walking = false; return; } // v1.101: 演奏の場所・チェストに着いた
      if (wander.buildTask) { beginBuildTask(); wander.walking = false; return; } // v1.103: 設置の場所に着いた
      if (wander.baseTask) { beginChestTask(); wander.walking = false; return; }
      wander.waiting = true;
      wander.waitTimer = wander.nextRestMin + Math.random() * (wander.nextRestMax - wander.nextRestMin);
      wander.waitElapsed = 0;
      wander.baseHeading = wander.heading;
      wander.walking = false;
      return;
    }
    // 丸太へ跳び乗る時は、空中で勢いよく前へ出る(歩く速さのままだと、跳び上がっても幹の手前に降りてしまう)
    if (nonWalkVertical.grounded) wander.jumpAssist = false;
    const step = Math.min(dist, WANDER_SPEED * (wander.speedMul || 1) * (wander.jumpAssist ? AI_JUMP_FORWARD_BOOST : 1) * delta); // v1.96: 感電のあとは、速く逃げる(speedMul)
    let seekX = dx / dist, seekZ = dz / dist;
    // フェーズC: 進行方向のすぐ先に障害物があれば、目的地方向とブレンド
    // して少し避ける。避けきれない(左右どちらも塞がっている等)場合は
    // 従来通りスタック検知が最終手段としてその場での方向転換を行う。
    // 丸太の上を渡っている間は、丸太を避けない(その丸太こそ足場なので)
    // (入口へ向かう間は、木などは避けるが、渡る丸太そのものは避けない)
    const avoid = onRoute && leg0.act !== 'approach' && leg0.act !== 'escape' ? { blocked: false, x: 0, z: 0 }
      : onRoute ? computeAvoidSteerFor(wander.pos.x, wander.pos.y, seekX, seekZ, collisionObstacles, AVOID_LOOKAHEAD, AVOID_MARGIN)
      : computeAvoidSteer(wander.pos.x, wander.pos.y, seekX, seekZ);
    // v1.51: 長い倒木(壁)に塞がれたら、近い方の端を回り込む経由点を2つ、目的地の前に挟む
    // (円ごとの回避だけでは、壁に真正面から向かった時に立ち往生するため)。回り込み中は重ねて作らない。
    if (avoid.blocked && avoid.wall && !wander.detouring) {
      if (noteWallDetour(avoid.wall)) return; // v1.56-H5: 同じ壁の前で同じ回り込みを繰り返していたら、別の手に切り替える
      const wps = planWallDetour(wander.pos.x, wander.pos.y, avoid.wall, playerSnowman.collision.collisionRadius);
      const safe = wps.map((w) => sanitizeWaypoint(w.x, w.z));
      wander.legs.unshift(...safe);
      wander.detouring = 2; // 残りの回り込み経由点の数
      wander.target.set(safe[0].x, safe[0].z);
      resetStuckCheck();
      return;
    }
    if (avoid.blocked) {
      let steerX = seekX + avoid.x, steerZ = seekZ + avoid.z;
      const steerLen = Math.hypot(steerX, steerZ);
      if (steerLen > 1e-6) { seekX = steerX / steerLen; seekZ = steerZ / steerLen; }
    }
    wander.pos.x += seekX * step;
    wander.pos.y += seekZ * step;
    // 2026-09(v1.25): 向きは進行方向へ即座に切り替えず、回転速度に上限を
    // 設けて追従させる。押し戻し・回避で進行方向が細かく変わっても、
    // 「その場で高速回転している」ようには見えない。
    wander.heading = stepHeading(wander.heading, Math.atan2(seekX, seekZ), WANDER_MAX_TURN_RATE, delta);
    wander.walking = true;
  }

  // --- 背景・中景の木々をランダムに散らす(川・大木・キャンプは避ける) ---
  // 2026-09(v1.29): 「シードで地形を自動生成しても、木・岩の並びだけは
  // 毎回同じ」との指摘に対応。ワールドのシード(worldGen.seed)から派生
  // させ、シードごとに木・岩の並びも変わるようにした。自動生成が無効な
  // 通常時は、従来通りの固定シード(2024)のまま(=既定の景観は変えない)。
  const treeRng = makeRng(worldGen ? deriveSeed(worldGen.seed, 'trees') : 2024);

  // 木の高さの目安(実際の自然の分布を参考にした3段階):
  //   低木〜若木     : 5m未満   → scale 0.75〜1.3(基本の見た目)
  //   中高木・小高木 : 5〜20m   → scale 1.4〜4.0
  //   高木           : 20m以上 → scale 5.5〜7.5
  // (createPineTreeは概ね「高さ ≈ scale × 3.7m」になる形状のため)
  // Phase 3(2026-09): 「小さな木が多すぎる」との指摘を受け、低木の比率を
  // 82%→70%→40%へ段階的に下げ、中高木・小高木の比率を14%→25%→55%へ
  // 増やした(高木の比率5%は据え置き。本数自体も別途削減している。
  // 詳しくは各配置ループを参照)。
  function pickTreeScale(rng, baseMin, baseMax) {
    const r = rng();
    if (r < 0.05) return randRange(rng, 5.5, 7.5); // 高木(20m以上)
    if (r < 0.60) return randRange(rng, 1.4, 4.0); // 中高木・小高木(5〜20m)
    return randRange(rng, baseMin, baseMax); // 低木サイズ
  }
  const livingTreePositions = [{ x: bigTreeX, z: bigTreeZ, scale: BIG_TREE_SCALE }];
  const coniferTrees = []; // v1.38: 針葉樹だけの一覧({x,z,scale,mesh,decorations})
  const fallenLogs = []; // v1.39: 倒木の一覧({x,z,scale,mesh})
  const rockClusters = []; // v1.39: 岩の一覧({x,z,scale,mesh})
  const avoidZones = [
    // 2026-09(改訂4): 「かまくらが木々と重なる」との指摘に対応し、壁厚
    // 込みのかまくら外周(iglooOuterRadiusPlanned)を確実に上回る半径に。
    { x: campX, z: campZ, radius: iglooOuterRadiusPlanned + 1.3 },
    { x: bigTreeX, z: bigTreeZ, radius: 3 },
    // v1.91: ひらけた場所には、木や岩を置かない(置き場所として空けておく)。草は生える。
    ...clearings.map((c) => ({ x: c.x, z: c.z, radius: CLEARING.radius - 0.5, clearing: true })),
    ...plots.map((p) => ({ x: p.x, z: p.z, radius: p.radius + 0.5, clearing: true })), // v1.195: 木や岩を置かない
  ];

  /**
   * 2026-09: 「川の斜面に木が生えるのは珍しい」という指摘を受けて追加。
   * 水際からある程度の範囲(riverBankZone)を「川岸の斜面」とみなし、
   * その中では木が生える確率を大きく下げる(riverBankTreeChance)。
   * 運よく(?)生えることになった場合は、根元付近の傾斜を調べ、
   * ある程度の傾斜があれば「根元は斜面に垂直に生え始め、途中から
   * 上向きに曲がる」leanOptionsを作って渡す。
   * @returns {{ reject: boolean, leanOptions: object|null }}
   */
  const RIVER_BANK_ZONE_WIDTH = 6; // 水際からこの距離までを「斜面」とみなす
  const RIVER_BANK_TREE_CHANCE = 0; // 2026-09: 「川岸に木が生える確率を0%に」との要望で0に変更
  function checkRiverBankPlacement(x, z, riverDistance, riverWidth) {
    const edgeDist = getWaterEdgeDistance(riverWidth);
    if (riverDistance < edgeDist + 1.2) return { reject: true, leanOptions: null }; // 水面そのものには生やさない
    if (riverDistance >= edgeDist + 1.2 + RIVER_BANK_ZONE_WIDTH) {
      return { reject: false, leanOptions: null }; // 斜面ゾーンの外: 通常通り
    }
    // 斜面ゾーン内: 低確率でのみ生やす
    if (treeRng() > RIVER_BANK_TREE_CHANCE) return { reject: true, leanOptions: null };
    // 生える場合、根元付近の傾斜を調べて曲がった生え方にする
    const h0 = terrainHeightAt(x, z);
    const dHdx = terrainHeightAt(x + 1, z) - h0;
    const dHdz = terrainHeightAt(x, z + 1) - h0;
    const gradMag = Math.hypot(dHdx, dHdz);
    const slopeAngle = Math.atan(gradMag);
    if (slopeAngle < 0.1) return { reject: false, leanOptions: null }; // ほぼ平坦ならまっすぐでよい
    const dirX = gradMag > 1e-6 ? dHdx / gradMag : 0;
    const dirZ = gradMag > 1e-6 ? dHdz / gradMag : 1;
    return { reject: false, leanOptions: { angle: Math.min(slopeAngle, 0.6), dirX, dirZ } };
  }

  // Phase 1(2026-09): 面積は70m版の約5.2倍になったが、木の本数はそのまま
  // 比例させず(90×5.2≈470本は密林になりすぎる)、線形(半径比≈2.3倍)より
  // やや多い程度に抑えている。密度感は実装後にスクリーンショットで確認する。
  // 2026-09(v1.30): 混交林(広葉樹の比率)。地形自動生成が有効な時は、
  // ワールドシードから世界ごとに異なる比率を作る(針葉樹と広葉樹の
  // 気候境界=移行帯が、世界によって違う場所にある、という見立て)。
  // 無効時(既定)は固定の比率にする。北海道の針広混交林のように、
  // 針葉樹の方が多いが広葉樹も点在する、という配分を基準にしている。
  // 2026-09(v1.34): 大木('full')の分岐を大幅に複雑化した(段数・本数・
  // 分岐点の球を増やし、幹の断面バグも修正)ことに伴い、背景の森の広葉樹
  // ('simple')側も少し豊かにした(1段5本→1段6本+葉2枚/枝先)ため、
  // 1本あたりのメッシュ数がv1.33よりやや増えている。全体の負荷を相殺する
  // ため、既定比率をさらに下げた(0.08→0.05、MIN/MAXも同じ比率で縮小)。
  // ユーザーが設定パネルの本数スライダーで直接調整できるようにもしてある
  // (options.broadleafRatioOverride、下記)。
  // v1.145: 広葉樹は、基本的に、スポーン地点(キャンプのそば)の1本だけ。背景の森には、生やさない。
  //   設定パネルの本数スライダー(options.broadleafRatioOverride)で上げれば、これまでどおり、森にも混ざる。
  const BROADLEAF_RATIO_DEFAULT = 0;
  const BROADLEAF_RATIO_MIN = 0;
  const BROADLEAF_RATIO_MAX = 0;
  const broadleafRatio = Number.isFinite(options.broadleafRatioOverride)
    ? options.broadleafRatioOverride
    : worldGen
    ? BROADLEAF_RATIO_MIN + (deriveSeed(worldGen.seed, 'forestMix') / 0xffffffff) * (BROADLEAF_RATIO_MAX - BROADLEAF_RATIO_MIN)
    : BROADLEAF_RATIO_DEFAULT;
  /** 針葉樹/広葉樹のどちらかを作り、シーンへ追加し、関連リストへ登録する共通処理。 */
  function spawnForestTree(x, z, scale, seed, leanOptions, avoidRadius) {
    let tree;
    if (treeRng() < broadleafRatio) {
      const built = createBroadleafTree(scale, seed, leanOptions, 'simple'); // 背景の森は本数が多いので、軽量な一段構成にする
      tree = built.group;
      broadleafCanopyBlobs.push(...built.canopyBlobs);
      broadleafLeafSources.push({ x, z, top: terrainHeightAt(x, z) + built.canopyTop, radius: built.canopyRadius, tree: broadleafTreeCount });
      broadleafTreeCount++;
    } else {
      tree = createPineTree(scale, seed, leanOptions);
      // v1.38: 星を飾れる針葉樹の一覧(tree-decor.jsが使う)
      coniferTrees.push({ x, z, scale, mesh: tree, decorations: [] });
    }
    placeOnTerrain(tree, x, z, terrainHeightAt, 0.35 * scale);
    scene.add(tree);
    livingTreePositions.push({ x, z, scale });
    avoidZones.push({ x, z, radius: avoidRadius });
    collisionObstacles.push({ x, z, radius: scale * 0.28 });
    worldColliders.push({ id: 'tree-' + worldColliders.length, kind: 'cylinder', x, z, y: terrainHeightAt(x, z) + 1.6 * scale / 2, radius: Math.max(0.12, scale * 0.2), height: 1.6 * scale });
    burialCandidates.push({ mesh: tree, baseY: tree.position.y, heightM: scale * 3.7 });
  }

  let placedTrees = 0;
  let attempts = 0;
  // Phase 3(2026-09): 「小さな木が多すぎる」との指摘を受け、本数自体を
  // 大きく減らす(200→130)。Playable Areaが面積で約2倍になった分と合わせ、
  // 密度は実質的に以前の半分以下になる。
  // v1.146: 「針葉樹が多すぎる」との指摘に対応: 130本 → 100本(約2割減)。減らすのは、小さな木(scale 1.4未満)を中心に。
  //   小さな木は、6割ほど、置かずに、選び直す(130本のうち約52本あった小さな木が、約23本に。中・高木は、ほぼ、そのまま)。
  const MAIN_FOREST_TREES = 100;
  const SMALL_TREE_REJECT = 0.55; // 小さな木を、置かずに、選び直す確率
  while (placedTrees < MAIN_FOREST_TREES && attempts < 3000) {
    attempts++;
    const x = randRange(treeRng, -PLAYABLE_RADIUS, PLAYABLE_RADIUS);
    const z = randRange(treeRng, -PLAYABLE_RADIUS, PLAYABLE_RADIUS);
    // Phase 2: Playable Areaの円の外(正方形のコーナー部分)は除外する。
    // これにより地形の実際の端(Terrain Edge)をはみ出す配置も併せて防げる。
    if (Math.hypot(x, z) > PLAYABLE_RADIUS) continue;

    const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid);
    const bankCheck = checkRiverBankPlacement(x, z, distance, width);
    if (bankCheck.reject) continue;

    let blocked = false;
    for (const zone of avoidZones) {
      if (Math.hypot(x - zone.x, z - zone.z) < zone.radius) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    if (inBigTreeKeepOut(x, z)) continue; // v1.146: 大木(広葉樹)のまわりには、針葉樹を置かない

    const scale = pickTreeScale(treeRng, 0.75, 1.3);
    if (scale < 1.4 && treeRng() < SMALL_TREE_REJECT) continue; // v1.146: 小さな木を、多めに減らす
    const seed = Math.floor(treeRng() * 10000);
    spawnForestTree(x, z, scale, seed, bankCheck.leanOptions, scale * 0.8);
    placedTrees++;
  }

  // --- 境界の「森の壁」(Boundary Zone): Playable Areaの外側〜Terrain Edge
  //     手前まで木を密集させ、その先(地形の延長・山脈への継ぎ目)を
  //     視界から自然に隠す ---
  const wallRingInner = PLAYABLE_RADIUS;
  const wallRingOuter = BOUNDARY_OUTER;
  // Phase 3: 森の壁の輪の半径が広がった分(円周は半径にほぼ比例)を反映しつつ、
  // 全体の「木が多すぎる」印象を抑えるため、線形フル増量はせず控えめにする。
  let placedWallTrees = 0;
  attempts = 0;
  while (placedWallTrees < 150 && attempts < 3800) {
    attempts++;
    const angle = treeRng() * Math.PI * 2;
    // 面積が均等になるよう、半径は二乗のルートで分布させる
    const r = Math.sqrt(randRange(treeRng, wallRingInner * wallRingInner, wallRingOuter * wallRingOuter));
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;

    const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid);
    const bankCheck = checkRiverBankPlacement(x, z, distance, width);
    if (bankCheck.reject) continue;

    let blocked = false;
    for (const zone of avoidZones) {
      if (Math.hypot(x - zone.x, z - zone.z) < zone.radius) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const scale = pickTreeScale(treeRng, 0.8, 1.4);
    const seed = Math.floor(treeRng() * 10000);
    spawnForestTree(x, z, scale, seed, bankCheck.leanOptions, scale * 0.7);
    placedWallTrees++;
  }

  // --- v1.61: 川の両端(上流端・下流端)を、木の茂みで隠す ---
  // 川は世界の端のすぐ手前(±約90m)で終わるため、川の先が途切れて見えていた(設計書の「川の終端を見せない」に反する)。
  // 対策: ①端の水が消えかけるところに、太い木を並べて「栓」をする(川沿いからの視線をさえぎる)
  //       ②端の手前16m〜先18mの帯にも、背の高い針葉樹を、枝が重なる間隔(約5m)で敷き詰め、端の先を隠す。
  //       水の端は、水面シェーダー側でも少しずつ透明にしてあるので、断面が見えない。
  //       木は、水と土手の斜面(水際+3.2m)には生やさない。乱数は専用(riverEndScreens)で、他の木の配置は変わらない。
  const riverEndScreenTrees = [];
  // v1.63: 川の端をS字+丘で隠す世界(getRiver().shape がある)では、水の上に木を並べる栓は使わない。
  if (!getRiver().shape) {
    const screenRng = makeRng(worldGen ? deriveSeed(worldGen.seed, 'riverEndScreens') : 6161);
    const cl = riverSamplesForAvoid;
    const n = cl.length;
    // v1.61b: 見える川(半径 RIVER_VISIBLE_RADIUS の円の内側)の、上流側・下流側の切れ目を、端として扱う。
    //         生成ワールドの川は、地形の端よりさらに外へ伸びているので、中心線の最初と最後ではなく、円と交わる所を使う。
    let i0 = 0;
    while (i0 < n - 1 && Math.hypot(cl[i0].x, cl[i0].z) > RIVER_VISIBLE_RADIUS) i0++;
    let i1 = n - 1;
    while (i1 > 0 && Math.hypot(cl[i1].x, cl[i1].z) > RIVER_VISIBLE_RADIUS) i1--;
    const visibleCl = cl.slice(i0, i1 + 1); // 水が見える区間(これ以外は、乾いた谷が続くだけ)
    const ends = [
      { p: cl[i0], q: cl[Math.min(n - 1, i0 + 4)] },    // 上流端(流れの始まり)
      { p: cl[i1], q: cl[Math.max(0, i1 - 4)] },        // 下流端(流れの終わり)
    ];
    const SPACING = 5.2, A_MIN = -16, A_MAX = 18, L_HALF = 13;
    const spawnScreenTree = (x, z, scale) => {
      const tree = createPineTree(scale, Math.floor(screenRng() * 10000), null);
      placeOnTerrain(tree, x, z, terrainHeightAt, 0.35 * scale);
      scene.add(tree);
      coniferTrees.push({ x, z, scale, mesh: tree, decorations: [] });
      livingTreePositions.push({ x, z, scale });
      avoidZones.push({ x, z, radius: scale * 0.7 });
      collisionObstacles.push({ x, z, radius: scale * 0.28 });
      worldColliders.push({ id: 'tree-' + worldColliders.length, kind: 'cylinder', x, z, y: terrainHeightAt(x, z) + 1.6 * scale / 2, radius: Math.max(0.12, scale * 0.2), height: 1.6 * scale });
      burialCandidates.push({ mesh: tree, baseY: tree.position.y, heightM: scale * 3.7 });
      riverEndScreenTrees.push({ x, z, scale });
    };
    for (const { p, q } of ends) {
      let ax = p.x - q.x, az = p.z - q.z;
      const al = Math.hypot(ax, az) || 1;
      ax /= al; az /= al;                // 川の外(端の先)へ向かう向き
      const lx = -az, lz = ax;           // 川に垂直な向き
      // 栓: 水が透明になっていく最後の数m(水面シェーダーが端の約4%=8mで消す)に、太い木を2列×3本並べる。
      //     川沿いから端を見た視線は、この木にさえぎられ、水の終わりが見えない(木は水に立つのではなく、消えかけの水の端に立つ)。
      {
        const spread = Math.max(2.2, (p.width || 2) * 0.45 + 1.6);
        for (const a of [-2.6, 1.4]) {
          for (const l of [-spread, 0, spread]) {
            const x = p.x + ax * (a + randRange(screenRng, -0.5, 0.5)) + lx * (l + randRange(screenRng, -0.5, 0.5));
            const z = p.z + az * (a + randRange(screenRng, -0.5, 0.5)) + lz * (l + randRange(screenRng, -0.5, 0.5));
            if (Math.hypot(x, z) > BOUNDARY_OUTER - 1) continue;
            spawnScreenTree(x, z, randRange(screenRng, 3.0, 4.0));
          }
        }
      }
      for (let a = A_MIN; a <= A_MAX; a += SPACING) {
        for (let l = -L_HALF; l <= L_HALF; l += SPACING) {
          const x = p.x + ax * (a + randRange(screenRng, -1.4, 1.4)) + lx * (l + randRange(screenRng, -1.4, 1.4));
          const z = p.z + az * (a + randRange(screenRng, -1.4, 1.4)) + lz * (l + randRange(screenRng, -1.4, 1.4));
          if (Math.hypot(x, z) > BOUNDARY_OUTER - 1) continue; // 地形の端の内側だけ
          const { distance, width } = distanceToRiver(x, z, visibleCl);
          if (distance < getWaterEdgeDistance(width) + 3.2) continue; // 水と土手の斜面には生やさない(見える川の区間だけを避ける)
          if (a < -4 && screenRng() > 0.8) continue;           // 川沿いの部分は、わずかに間引いて自然に
          let blocked = false;
          for (const zone of avoidZones) {
            if (Math.hypot(x - zone.x, z - zone.z) < zone.radius) { blocked = true; break; }
          }
          if (blocked) continue;
          spawnScreenTree(x, z, randRange(screenRng, 2.4, 3.8));
        }
      }
    }
  }

  // --- 倒木(台風などで倒れた木) ---
  // --- 岩(河原に集中的に、それ以外の地面にもまばらに) ---
  const rockRng = makeRng(worldGen ? deriveSeed(worldGen.seed, 'rocks') : 7777);
  // v1.49: 岩のコライダー = 岩クラスタの外接ボックスから作る円柱(丸太は縁で止まり、上に載り、滑り落ちる)。
  function registerRockCollider(cluster, index) {
    cluster.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cluster);
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(0.15, 0.45 * (size.x + size.z) * 0.5 * 0.9);
    const height = Math.max(0.2, size.y * 0.9);
    worldColliders.push({ id: 'rock-' + index, kind: 'cylinder', x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2, y: box.min.y + height / 2, radius, height });
  }
  const riverRockClusters = []; // { x, z, radius } — 魚が岩陰を認識するために使う

  // 河原の岩: 川に沿って、水中に半分浸かる岩(魚の隠れ場所)と、
  // 岸のすぐ外側に乗る岩の両方をまばらに点在させる。
  // (以前は間引きが強すぎて、川沿いの区間によっては1つも
  // 生成されないことがあった。density を上げて、どの区間を見ても
  // 岩が目に入るようにする)
  for (let i = 2; i < riverSamplesForAvoid.length - 2; i += 2) {
    if (rockRng() > 0.6) continue;
    const s = riverSamplesForAvoid[i];
    const prev = riverSamplesForAvoid[i - 1];
    const next = riverSamplesForAvoid[i + 1];
    const tx = next.x - prev.x, tz = next.z - prev.z;
    const tLen = Math.hypot(tx, tz) || 1;
    const nx = -tz / tLen, nz = tx / tLen; // 川の流れに垂直な向き
    const side = rockRng() < 0.5 ? 1 : -1;
    const halfW = getWaterEdgeDistanceOnTerrain(s.x, s.z, { x: nx, y: nz }, s.width, terrainHeightAt); // 本当の水際

    // 3割程度は「水中に半分浸かる岩」(魚が岩陰に隠れられる場所)、
    // それ以外は「岸のすぐ外側に乗る岩」にする
    const inStream = rockRng() < 0.3;
    const offset = inStream
      ? halfW * randRange(rockRng, 0.25, 0.75) // 水路の内側(浅瀬)
      : halfW + randRange(rockRng, 0.15, 0.9); // 岸のすぐ外側(水際のすぐ先)

    const x = s.x + nx * offset * side;
    const z = s.z + nz * offset * side;

    let blocked = false;
    for (const zone of avoidZones) {
      if (Math.hypot(x - zone.x, z - zone.z) < zone.radius) { blocked = true; break; }
    }
    if (blocked) continue;

    const scale = randRange(rockRng, 0.3, 0.7);
    const seed = Math.floor(rockRng() * 10000);
    const cluster = createRockCluster(scale, seed, true);
    placeRockOnTerrain(cluster, x, z, terrainHeightAt);
    scene.add(cluster);
    avoidZones.push({ x, z, radius: scale * 1.1 });
    riverRockClusters.push({ x, z, radius: scale * 1.1 });
    rockClusters.push({ x, z, scale, mesh: cluster }); // v1.39
    registerRockCollider(cluster, rockClusters.length - 1);
    burialCandidates.push({ mesh: cluster, baseY: cluster.position.y, heightM: scale * 1.4 });
    if (scale >= ROCK_CLIMB_SCALE_THRESHOLD) {
      collisionObstacles.push({ x, z, radius: scale * 1.1 });
    } else {
      climbableBumps.push({ x, z, radius: scale * 1.1, height: scale * 0.65 });
    }
  }

  // 野原の岩: 森の中や開けた場所にまばらに配置
  let placedRocks = 0;
  attempts = 0;
  while (placedRocks < 45 && attempts < 1100) {
    attempts++;
    const x = randRange(rockRng, -PLAYABLE_RADIUS, PLAYABLE_RADIUS);
    const z = randRange(rockRng, -PLAYABLE_RADIUS, PLAYABLE_RADIUS);
    if (Math.hypot(x, z) > PLAYABLE_RADIUS) continue;
    const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid);
    if (distance < getWaterEdgeDistance(width) + 1) continue;
    let blocked = false;
    for (const zone of avoidZones) {
      if (Math.hypot(x - zone.x, z - zone.z) < zone.radius) { blocked = true; break; }
    }
    if (blocked) continue;
    const scale = randRange(rockRng, 0.25, 0.65);
    const seed = Math.floor(rockRng() * 10000);
    const cluster = createRockCluster(scale, seed, false);
    placeRockOnTerrain(cluster, x, z, terrainHeightAt);
    scene.add(cluster);
    avoidZones.push({ x, z, radius: scale * 1.1 });
    rockClusters.push({ x, z, scale, mesh: cluster }); // v1.39
    registerRockCollider(cluster, rockClusters.length - 1);
    burialCandidates.push({ mesh: cluster, baseY: cluster.position.y, heightM: scale * 1.4 });
    if (scale >= ROCK_CLIMB_SCALE_THRESHOLD) {
      collisionObstacles.push({ x, z, radius: scale * 1.1 });
    } else {
      climbableBumps.push({ x, z, radius: scale * 1.1, height: scale * 0.65 });
    }
    placedRocks++;
  }

  // v1.48 Phase A: 倒木・大枝・小枝・小枝先を種類ごとに作り分けて、計28個を森の地面に置く。
  // 乱数は専用の列(木・岩とは独立)なので、この変更で木・岩の配置は変わらない。
  // v1.49: 岩・木の幹・テントとも重ならないように、岩を置いた『あと』で置く(岩は木の乱数と無関係なので配置は不変)。
  const fallenRng = makeRng(worldGen ? deriveSeed(worldGen.seed, 'fallenwood') : 3131);
  const woodPlaceOpts = {
    groundHeightAt: terrainHeightAt,
    range: PLAYABLE_RADIUS,
    treeAnchors: livingTreePositions.slice(1).map((t) => ({ x: t.x, z: t.z, radius: Math.max(1.2, t.scale * 0.9) })), // 先頭は大木。それ以外=森の木の近く
    isBlocked: (x, z, r) => {
      if (Math.hypot(x, z) > PLAYABLE_RADIUS) return true;
      const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid);
      if (distance < getWaterEdgeDistance(width) + 1.0 + r) return true;
      // キャンプ(かまくらの外周)と大木は広く避ける
      for (let i = 0; i < 2; i++) {
        const zone = avoidZones[i];
        if (Math.hypot(x - zone.x, z - zone.z) < zone.radius + 1.5 + r) return true;
      }
      // 森の木: 幹とその周り(樹冠の下には入れる。倒木は木の近くにあるのが自然)
      for (const t of livingTreePositions) {
        if (Math.hypot(x - t.x, z - t.z) < t.scale * 0.35 + 0.35 + r) return true;
      }
      // 岩: 外周+余白(岩クラスタの大きさ scale*1.1 に余裕を足す)
      for (const rk of rockClusters) {
        if (Math.hypot(x - rk.x, z - rk.z) < rk.scale * 1.3 + 0.3 + r) return true;
      }
      return false;
    },
  };
  const placedWoodBase = placeFallenWood({ ...woodPlaceOpts, rng: fallenRng });
  // v1.70: 追加の倒木(30本)。最初の30本のあとに、別の乱数で置く(最初の30本の位置・番号は変わらない)。
  const fallenRng2 = makeRng(worldGen ? deriveSeed(worldGen.seed, 'fallenwood2') : 3132);
  const placedWoodExtra = placeFallenWood({ ...woodPlaceOpts, rng: fallenRng2, plan: WOOD_PLAN_EXTRA, existing: placedWoodBase });
  const placedWood = placedWoodBase.concat(placedWoodExtra);
  for (const w of placedWood) {
    const wood = createFallenWood(w.spec);
    wood.position.copy(w.pose.base);
    wood.quaternion.copy(w.pose.quaternion);
    scene.add(wood);
    burialCandidates.push({ mesh: wood, baseY: wood.position.y, heightM: w.spec.radius * 3.3 + 0.12 });
    fallenLogs.push({
      x: w.pose.center.x, z: w.pose.center.z, scale: w.spec.length / 1.6, mesh: wood,
      type: w.spec.type, spec: w.spec, dims: w.dims, pickable: w.spec.pickable,
      physicalProperties: woodPhysicalProperties(w.spec), // v1.52: 体積×密度の質量など(将来の月・星の力はこれを変える)
      material: woodMaterial(w.spec), // v1.52: 将来の火が読む材質(燃えやすさ・湿り気・燃料の量…)。まだ挙動には使わない
    });
  }

  // --- 落ち葉(木の根元に散らす) ---
  const leaves = createFallenLeaves(livingTreePositions, terrainHeightAt);

  // 2026-09(v1.30): 枯れ葉が舞い落ちて積もる表現。既存の静的な落ち葉(leaves、
  // 上記)は「秋の間、木の根元に元々ある落ち葉」の役割のまま残し、その上に
  // 今回のleafFallが「実際に舞い落ちて積もっていく葉」を重ねる。表示/非表示は
  // 既存のleavesと同じタイミング(season.isAutumnLike())で揃えるため、
  // 積雪(冬)と同時に見えることはない。
  const leafFall = createLeafFallSystem(terrainHeightAt, { seed: worldGen ? deriveSeed(worldGen.seed, 'leafFall') : 1 });
  scene.add(leafFall.group);
  if (leaves) scene.add(leaves);

  // --- 草(風で揺れる。川・キャンプ・木の幹は避ける) ---
  const grassAvoid = avoidZones.filter((z) => !z.clearing).map((z) => ({ x: z.x, z: z.z, radius: z.radius + 0.5 })); // v1.91: ひらけた場所にも草は生える
  // Phase 3(2026-09): 面積比(約2倍)ほどは増やさず、控えめに増量する
  // (InstancedMeshなのでGPU負荷は小さいが、配置時の川・avoidゾーンとの
  // 距離判定コストがあるため青天井には増やさない。全体の密度としては
  // 以前よりやや下がる=「木が多すぎる」印象の緩和にもつながる)。
  const { mesh: grassMesh, update: updateGrass, setLightMul: setGrassLightMul, setSeasonColors: setGrassSeasonColors, setSnowMix: setGrassSnowMix, setPressZones: setGrassPressZones, setHideRects: setGrassHideRects } = createGrassField(terrainHeightAt, {
    count: 12000,
    halfSize: PLAYABLE_RADIUS, // Phase 2: Playable Areaの円内に収める(円形範囲として扱われる)
    avoid: grassAvoid,
    seed: 555,
  });
  scene.add(grassMesh);
  const pressField = createPressField(); // v1.81: 作業台・チェストの下で草が潰れる領域(拾うと10秒かけて立ち上がる)

  // --- Coquelicot(ヒナゲシ)の花畑パッチ ---
  // マルセイユなど南フランスの野原をイメージした、鮮やかな赤い野生の
  // ポピー。地形全体ではなく、数か所に「花畑」として部分的に咲かせる。
  const poppyField = createPoppyField(terrainHeightAt, {
    patchCount: 3,
    perPatch: 220,
    patchRadius: 9,
    halfSize: PLAYABLE_RADIUS,
    avoid: grassAvoid,
    seed: 4242,
  });
  if (poppyField) scene.add(poppyField.group);

  // --- 蝶・蜂・蜂の巣 ---
  // 2026-09: 新規追加。晴れた日の午前中だけ、花畑の周りに蝶と蜂を飛ばす。
  // 蜂の巣は花畑の1つ目のパッチに最も近い木の幹に取り付ける。
  let pollinators = null;
  let beehiveWorldPos = null;
  let isPollinatorActiveNow = false; // updateGameAudio()側で羽音の近接判定に使う
  let pollinatorsBuriedUnderSnow = false; // 積雪で埋まっているか(applySeasonAndSnow()が更新。表示自体はpollinators側が管理する)
  if (poppyField && poppyField.patchCenters.length > 0) {
    const homePatch = poppyField.patchCenters[0];
    let nearestTree = null, nearestDist = Infinity;
    for (const t of livingTreePositions) {
      const d = Math.hypot(t.x - homePatch.x, t.z - homePatch.z);
      if (d < nearestDist) { nearestDist = d; nearestTree = t; }
    }
    if (nearestTree) {
      const hive = createBeehive(nearestTree.scale * 0.9);
      const trunkY = terrainHeightAt(nearestTree.x, nearestTree.z);
      // 2026-09: 以前は幹の高さの75%(=1.6*scale*0.75)に取り付けていたが、
      // 針葉樹の葉(canopy)は幹の高さの55%あたりから始まるため、そこは
      // 葉の茂みの中に完全に埋もれてしまい、外から見えなくなっていた
      // (「蜂の巣がない」不具合の原因)。葉が無い、幹がむき出しの区間
      // (0〜55%)の中ほど(40%)に付け直し、必ず外から見えるようにする。
      const attachHeight = 1.6 * nearestTree.scale * 0.4;
      const trunkRadius = 0.18 * nearestTree.scale;
      // 花畑の方を向く向きへ、幹から少し外側にオフセットして取り付ける
      const dx = homePatch.x - nearestTree.x, dz = homePatch.z - nearestTree.z;
      const dAngle = Math.atan2(dx, dz);
      hive.position.set(
        nearestTree.x + Math.sin(dAngle) * (trunkRadius + 0.05),
        trunkY + attachHeight,
        nearestTree.z + Math.cos(dAngle) * (trunkRadius + 0.05)
      );
      hive.rotation.y = dAngle;
      hive.rotation.x = Math.PI * 0.06; // ほんの少し下向きに傾けて、垂れ下がる巣らしくする
      scene.add(hive);
      beehiveWorldPos = hive.position.clone();
    }
    pollinators = createPollinatorField(terrainHeightAt, {
      flowerPatches: poppyField.patchCenters,
      patchRadius: 9,
      hivePos: beehiveWorldPos,
      butterflyCount: 6,
      beeCount: beehiveWorldPos ? 5 : 0,
    });
    if (pollinators) scene.add(pollinators.group);
  }

  // --- ライト ---
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(campX - 10, campY + 14, campZ + 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  // 影を落とす範囲(shadow.cameraのフラスタム)は、以前は「テントの周り
  // ±25m」に固定されていた(=celestialCenterがテントの座標に固定されて
  // いたため)。160m世界でプレイヤーがテントから離れると、木や地形の影が
  // 全く出ない範囲がほとんどになってしまう不具合があった。
  // 対策として、フラスタム自体は同じ大きさ(±25m=軽量)のまま、
  // 「常にプレイヤー(カメラ)の足元を中心にする」ように毎フレーム
  // 位置を追従させる(下のrenderFrame内、celestialCenterの更新を参照)。
  // これにより「視界に入っている周辺だけ影を計算する」形になり、
  // 160mの世界全体を一度に影計算するより大幅に軽い。
  sun.shadow.camera.left = -25;
  sun.shadow.camera.right = 25;
  sun.shadow.camera.top = 25;
  sun.shadow.camera.bottom = -25;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 60;
  // 2026-09(v1.25): 「かまくらの表面に、視点の距離や角度でシワ/モアレが出る」
  // 不具合(シャドウアクネ=曲面が自分自身の影を細かく受ける現象)への対応。
  // それまでbias/normalBiasが未設定だった。影マップ1枚のテクセルは
  // 約5cm(50m/1024)なので、normalBiasをそれと同程度にする。ごく小さい
  // 値なので、木・テントなど他の影が浮いて見える(peter-panning)ことは無い。
  sun.shadow.normalBias = 0.04;
  sun.shadow.bias = -0.0003;
  sun.target.position.set(campX, campY, campZ);
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xdfe8dc, 0x4d6b3c, 0.65);
  scene.add(hemi);

  // --- 太陽・月(見た目のスプライト)。影を落とす平行光源(sun)の向きは
  //     これらのうち地平線より高いほうに毎フレーム追従させる ---
  const celestial = createCelestialBodies();
  scene.add(celestial.group);
  // v1.64: 晴れた夜の星空(星・天の川・流れ星)。ワールドのシードごとに星の並びが変わる。
  const starfield = createStarfield({ seed: worldGen ? worldGen.seed : 20261017 });
  scene.add(starfield.group);
  let waterReflectionEnabled = options.waterReflection !== false; // v1.66: 星と月の映り込み(設定でオン/オフ。初期値はオン)
  // celestialCenterは「太陽/月の見た目の中心」であり同時に「影を計算する
  // フラスタムの中心」でもある。以前はテントの座標に固定していたため、
  // 160m世界でプレイヤーがテントから離れると影が出ない不具合があった。
  // 今はrenderFrame()の中で毎フレーム、プレイヤー(カメラ)の足元へ
  // 追従させている(下記参照)。初期値はテント付近にしておく。
  const celestialCenter = new THREE.Vector3(campX, campY, campZ);
  const shadowCenterScratch = new THREE.Vector3();
  const LIGHT_DISTANCE = 24; // 影用のDirectionalLightは近くに置く(shadow.cameraのfar=60に収める)

  // --- 天候(雨・雷雨のビジュアル)。音との連動はSoundEngine初期化後に配線する ---
  // 雨粒が川に落ちたら、その位置を水面シェーダーの波紋(Ripple Source)として登録する
  // (2026-09 v1.27: 以前のリング画像の板(Sprite的な2D)方式を廃止)。
  const weather = createWeatherSystem(scene, { seed: 9001, onWaterImpact: spawnWaterRipple });
  // ================================================================
  // v1.56-H4: 雪面の高さ。積雪の深さはこの世界では場所によらず一律(snowCapMeshは地形を深さぶん持ち上げた面)。
  // ================================================================
  const SNOW_MIN = SNOW_MIN_THICKNESS; // v1.144: 雪面の描画と、同じ値(以前は 0.03。3cm の段差が、あった)
  function snowNow() { const d = weather.getSnowDepth(); return d > SNOW_MIN ? d : 0; }
  /** 雪面を含む地面の高さ(雪が無ければ地形の高さ)。物理・編集モード・置く物の地面。 */
  function snowGroundAt(x, z) { return terrainHeightAt(x, z) + snowNow(); }
  /**
   * 歩く・置く・物理の「水面」。雪が水面の高さまで積もった所は、雪が川を覆っているので、水ではなく地面として扱う
   * (雪だるまは川の上を歩けて、物も置ける)。それ以外は川の水面(river.jsの既存関数)。水が無ければ -Infinity。
   */
  function dryWaterSurfaceAt(x, z) {
    const s = getWaterSurfaceAt(x, z, terrainHeightAt);
    if (!Number.isFinite(s)) return s;
    return snowGroundAt(x, z) >= s - 0.02 ? -Infinity : s;
  }
  weather.setWaterRipplesEnabled(getRiverQuality() !== 'off');
  const season = createSeasonSystem();

  // 季節・積雪による色の変化は瞬時に切り替えると不自然なので、
  // 目標色へ毎フレームなめらかに補間する(他の明暗処理と同じ作法)。
  const terrainColorTarget = new THREE.Color();
  const leafColorTarget = new THREE.Color();
  const leafColorCurrent = new THREE.Color(0x3d6a34);
  const grassLowTarget = new THREE.Color();
  const grassHighTarget = new THREE.Color();
  const grassLowCurrent = new THREE.Color(0.20, 0.33, 0.15);
  const grassHighCurrent = new THREE.Color(0.42, 0.58, 0.28);
  let currentAutumnLeavesVisible = null; // 前回設定した表示状態(変化した時だけ再設定する)
  weather.setWeatherWeights(season.getWeatherWeights());


  // --- 影を落とす/受け取る設定(まず全体に適用し、あとで例外を上書きする) ---
  // 2026-09(v1.26): 個別に影の設定を決めているメッシュ(かまくらの壁など。
  // userData.keepShadowFlags)は上書きしない。以前はここで全メッシュを
  // 一律に上書きしていたため、かまくらのシャドウアクネ対策が無効になっていた。
  applyDefaultShadowFlags(scene);
  // 例外: 地形自身は影を落とす必要がない/山脈・草・落ち葉・水面は
  // 影を落とさなくてよい(見た目への影響が小さい割に負荷が上がるため)
  terrain.castShadow = false;
  mountains.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });
  horizonFill.castShadow = false;
  horizonFill.receiveShadow = false;
  grassMesh.receiveShadow = false;
  river.castShadow = false;
  riverbed.castShadow = false;
  fishGroup.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });
  if (leaves) {
    leaves.traverse((obj) => {
      if (obj.isMesh) obj.castShadow = false;
    });
  }

  // --- カメラは「実際の地形の高さ」を基準に向きを決める ---
  camera.position.set(campX - 9.8, campY + 6.2, campZ + 11.5);
  const lookTarget = new THREE.Vector3(campX, campY + 0.8, campZ);
  camera.lookAt(lookTarget);

  // --- マウスドラッグでの回転・ズーム(OrbitControls) ---
  const orbitControls = new OrbitControls(camera, renderer.domElement);
  orbitControls.target.copy(lookTarget);
  orbitControls.enableDamping = true;
  orbitControls.dampingFactor = 0.08;
  orbitControls.minDistance = 3;
  orbitControls.maxDistance = TERRAIN_SIZE * 0.34;
  orbitControls.maxPolarAngle = Math.PI / 2 - 0.03;
  orbitControls.minPolarAngle = 0.15;
  orbitControls.update();

  // --- 歩行モード(クリックでロック、WASDで移動、Escで戻る) ---
  // Phase 2(2026-09): Playable Area(PLAYABLE_RADIUS=57.6m)を超えると、
  // walk-controls.js側で徐々に移動速度を落とす「ソフトな境界」にした。
  // ちょうどこの半径から森の壁(Boundary Zone)が始まるため、
  // 「見えない壁」ではなく「茂みに阻まれて自然に進みづらくなる」
  // 体感になる。
  // --- 歩行モード(クリックでロック、WASDで移動、Escで戻る) ---
  // Phase 2(2026-09): Playable Area(PLAYABLE_RADIUS)を超えると、
  // 境界線上で位置を止める(ハードリミット)。ちょうどこの半径から
  // 森の壁(Boundary Zone)が始まるため、「見えない壁」ではなく
  // 「茂みに阻まれて自然に進みづらくなる」体感になる。
  //
  // 2026-09: 三人称視点(前方/後方)・「見守りモード」(自律的に歩き回る)
  // を追加。この世界の雪だるまは常に1体だけという設定にするため、
  // 以前あったデモ用NPCとは別枠にせず、この1体(playerSnowman)を
  // 「プレイヤーが操作する」か「自律的に歩き回らせる(見守りモード)」
  // かのどちらかで動かす、という構成にしている。
  let mode = 'orbit'; // 'orbit'(自由カメラ・未操作) | 'walk'(プレイヤー操作)
  // 歩行モードの初期視点は「三人称(後ろ姿)」(2026-09 v1.28: 指定により。以前は一人称)。
  // 'first' | 'third-back' | 'third-front' (mode==='walk'の時のみ意味を持つ)
  const DEFAULT_WALK_VIEW = 'first'; // v1.103: 歩行モードの初期値は、一人称視点
  let cameraView = DEFAULT_WALK_VIEW;
  let wanderActive = false; // 見守りモード(自律移動)。mode==='walk'とは排他
  let cinemaMode = false; // 見守りモード中だけ有効な自動シネマティックカメラ
  // 2026-09: 自動カメラの候補位置が木の葉(canopy)の中に入り込み、
  // 「画面いっぱいに木の葉だけになるカット」になってしまう不具合への対応。
  // 木の位置ごとに、だいたいの葉の高さ範囲(地面からtrunkHeight*0.55
  // 〜 +canopyTotalHeight)と水平距離(scale*1.2以内)を大まかにチェックし、
  // その範囲に入っていたら「ブロックされている」とみなす(近似判定でよい。
  // 完全に正確な当たり判定は不要で、明らかな埋没だけ避けられれば十分)。
  function isCameraPositionInFoliage(pos) {
    for (const t of livingTreePositions) {
      const dx = pos.x - t.x, dz = pos.z - t.z;
      if (Math.hypot(dx, dz) > t.scale * 1.2) continue;
      const groundY = terrainHeightAt(t.x, t.z);
      const canopyBottom = groundY + 1.6 * t.scale * 0.5;
      const canopyTop = groundY + 1.6 * t.scale * 0.55 + 3.2 * t.scale;
      if (pos.y > canopyBottom && pos.y < canopyTop) return true;
    }
    return false;
  }

  // --- カメラの地面/水面めり込み防止(2026-09 v1.25) ---
  // 「自動カメラで地形の裏側(雪で埋まっているはずの川の中や地面の中)が
  // 見える」不具合への対応。計算はcamera-ground.js(ヘッドレス検証と共通)。
  const cameraGround = createCameraGroundGuard({
    terrainHeightFn: terrainHeightAt,
    waterSurfaceFn: (x, z) => getWaterSurfaceAt(x, z, terrainHeightAt),
    snowOffsetFn: () => (snowCapMesh.visible ? weather.getSnowDepth() : 0),
  });
  const constrainCameraPosition = cameraGround.constrainCameraPosition;
  /** 自動カメラの候補位置を採用してよいか(trueなら却下して選び直す)。 */
  // かまくら(冬の積雪5m時のみ存在)のドームが視線を遮る/カメラがドームの中に入る位置も却下する。
  const domeGuard = createDomeOcclusionGuard({
    getDome: () => (iglooActiveState ? { x: campX, y: terrainHeightAt(campX, campZ), z: campZ } : null),
    radius: iglooOuterRadiusPlanned,
  });
  // v1.104: 自動カメラが、木の幹・岩・かまくら・置いた物・倒木などの、3Dポリゴンの内側に入って、中を撮ってしまう不具合の対策。
  //   カメラの位置が、固体の中(か、ぎりぎり近く)なら、その固体の外へ押し出す。ショットを選ぶ時にも、固体の中の位置は選ばない。
  let cameraSolidsAt = -1;
  function refreshCameraSolids() { if (clock.elapsedTime - cameraSolidsAt > 1.0) { cameraSolidsAt = clock.elapsedTime; rebuildSnowballShapes(); } } // 1秒ごとに、固体の一覧を作り直す
  const CAMERA_SOLID_PAD = 0.6; // カメラの手前の面(ニアクリップ)が、固体にめり込まない距離
  function pushCameraOutOfSolids(pos) {
    refreshCameraSolids();
    for (let pass = 0; pass < 2; pass++) {
      for (const s of snowShapes) {
        if (s.shape === 'cyl') {
          if (pos.y < s.y0 - 0.35 || pos.y > s.y1 + 0.35) continue;
          const dx = pos.x - s.x, dz = pos.z - s.z, d = Math.hypot(dx, dz), R = s.r + CAMERA_SOLID_PAD;
          if (d < R) { if (d > 1e-4) { pos.x = s.x + (dx / d) * R; pos.z = s.z + (dz / d) * R; } else pos.x = s.x + R; }
        } else if (s.shape === 'sphere') {
          const dx = pos.x - s.x, dy = pos.y - s.cy, dz = pos.z - s.z, d = Math.hypot(dx, dy, dz), R = s.r + 0.4;
          if (d < R) { if (d > 1e-4) pos.set(s.x + (dx / d) * R, s.cy + (dy / d) * R, s.z + (dz / d) * R); else pos.y = s.cy + R; }
        } else if (s.shape === 'dome') {
          const dx = pos.x - s.x, dy = pos.y - s.baseY, dz = pos.z - s.z, d = Math.hypot(dx, dy, dz), R = s.r + 0.5;
          if (pos.y > s.baseY - 0.35 && d < R) { if (d > 1e-4) pos.set(s.x + (dx / d) * R, Math.max(pos.y, s.baseY + (dy / d) * R), s.z + (dz / d) * R); else pos.y = s.baseY + R; }
        }
      }
      for (const o of collisionObstacles) { // 倒木・テントなど、形のない低い障害物
        if (pos.y > terrainHeightAt(o.x, o.z) + 1.8) continue;
        const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz), R = o.radius + CAMERA_SOLID_PAD;
        if (d < R) { if (d > 1e-4) { pos.x = o.x + (dx / d) * R; pos.z = o.z + (dz / d) * R; } else pos.x = o.x + R; }
      }
    }
    cameraGround.constrainCameraPosition(pos); // 押し出したあとも、地面・水面の中には入らない
  }
  const _camSolidProbe = new THREE.Vector3();
  function isCameraInsideSolid(pos) { _camSolidProbe.copy(pos); pushCameraOutOfSolids(_camSolidProbe); return _camSolidProbe.distanceToSquared(pos) > 1e-4; }
  function constrainCameraWithSolids(pos) { constrainCameraPosition(pos); pushCameraOutOfSolids(pos); }
  function isCameraShotBlocked(pos, target) {
    return isCameraPositionInFoliage(pos) || cameraGround.isShotBlockedByGround(pos, target) || domeGuard.isShotBlockedByDome(pos, target) || isCameraInsideSolid(pos);
  }
  const cameraDirector = createCameraDirector({
    isBlocked: isCameraShotBlocked,
    constrainPosition: constrainCameraWithSolids,
  });

  // 2026-09: 「三人称視点の時に全身が見えるようにしてほしい」との要望を
  // 受け、距離・高さを広げ、常にキャラクターの胴体中央あたりを
  // lookAt()で見るように変更した(以前はカメラの向きをマウス視点と
  // 完全に一致させていたため、見上げる/見下ろす角度によっては
  // 頭や足が画面外に出てしまうことがあった)。
  // 2026-09b: 「上下に視点を動かせない」「歩きながらマウスを上下に動かすと
  // 視点が横からになる」バグ修正。以前はヨー(水平)成分だけを取り出して
  // 使っており、真上/真下付近を見た時に水平成分がほぼゼロになって
  // 一時的な決め打ちの向き(0,0,1)へ切り替わっていたのが原因。
  // マウスの向き(ヨー・ピッチ)をそのままカメラの軌道方向として使い、
  // 常にアンカー点(胴体よりやや上)をlookAt()で見るようにすることで、
  // ピッチ操作がそのまま「見上げる/見下ろす」になり、かつ不連続な
  // 切り替わりも起きないようにした。
  const THIRD_PERSON_ANCHOR_HEIGHT = 1.2; // 地面からアンカー点(胴体やや上)までの高さ
  const THIRD_PERSON_BACK_DISTANCE = 4.6;
  const THIRD_PERSON_FRONT_DISTANCE = 4.6;

  const cameraForwardScratch = new THREE.Vector3();
  const walkLookDirScratch = new THREE.Vector3();
  const bodyCenterScratch = new THREE.Vector3();
  const interactForwardScratch = new THREE.Vector3(); // v1.39: 視線中心の狙い判定用
  const torchUprightQuatScratch = new THREE.Quaternion();

  /**
   * 松明を、持っている腕/手の傾きに関わらず常に世界座標で直立させる。
   * (枝と同じ角度で傾いていると「枝の一部が伸びているだけ」に見えて
   * しまうため、松明本体だけ独立して縦向きに補正する)
   */
  function keepTorchUpright(torch, socket) {
    socket.updateWorldMatrix(true, false);
    socket.getWorldQuaternion(torchUprightQuatScratch);
    torch.group.quaternion.copy(torchUprightQuatScratch.invert());
  }
  // Escで歩行モードを抜けた時・画面の✕ボタン(スマホ)で抜けた時の共通処理。
  // 今いる位置・向きからOrbitControlsを再開する。
  // v1.134: 歩行(特に一人称)を抜けると、カメラは、雪だるまの目の位置に、残ったまま、雪だるま本体が見えるようになり、カメラが、モデルの内部に入り込んで見えた(設定画面など)。
  //   カメラが、雪だるまの体の中にあれば、雪だるまの後ろへ、引く(今向いている向きのまま、約4.6m。木・岩へのめり込みと、地面の下は、避ける)。注視点は、雪だるま。
  const snowGuardAnchor = new THREE.Vector3(), snowGuardFwd = new THREE.Vector3();
  function cameraInsideSnowman(radius = 1.15) {
    const p = playerSnowman.group.position, dx = camera.position.x - p.x, dz = camera.position.z - p.z, dy = camera.position.y - (p.y + 0.9);
    return dx * dx + dz * dz + dy * dy * 0.6 < radius * radius;
  }
  function pushCameraOutOfSnowman() {
    const p = playerSnowman.group.position; snowGuardAnchor.set(p.x, p.y + THIRD_PERSON_ANCHOR_HEIGHT, p.z);
    camera.getWorldDirection(snowGuardFwd); snowGuardFwd.y = Math.max(-0.35, Math.min(0.35, snowGuardFwd.y)); // 真上・真下を向いていても、横から見る
    if (Math.hypot(snowGuardFwd.x, snowGuardFwd.z) < 1e-3) snowGuardFwd.set(Math.sin(playerSnowman.group.rotation.y), 0, Math.cos(playerSnowman.group.rotation.y));
    snowGuardFwd.normalize();
    const dirX = -snowGuardFwd.x, dirZ = -snowGuardFwd.z, horizLen = Math.hypot(dirX, dirZ) || 1e-6, desired = THIRD_PERSON_BACK_DISTANCE * horizLen;
    const clamped = clampCameraDistanceForObstacles(snowGuardAnchor.x, snowGuardAnchor.z, dirX / horizLen, dirZ / horizLen, desired);
    const dist = Math.max(2.2, clamped < desired ? THIRD_PERSON_BACK_DISTANCE * (clamped / desired) : THIRD_PERSON_BACK_DISTANCE);
    camera.position.copy(snowGuardAnchor).addScaledVector(snowGuardFwd, -dist);
    constrainCameraPosition(camera.position); camera.lookAt(snowGuardAnchor);
    orbitControls.target.copy(snowGuardAnchor); orbitControls.update();
  }
  function leaveWalkMode() {
    if (mode !== 'walk') return; // 二重に呼ばれても一度だけ処理する
    mode = 'orbit';
    const wasInside = cameraInsideSnowman();
    inventoryOpen = false; // 歩行を抜けたらインベントリも閉じる
    emoteState.wheelOpen = false; // v1.73: エモートのホイールも閉じる
    walk.setFrozen(false);
    walk.endUiRelease(false);
    interaction.hide(); // v1.39: 歩行を抜けたら、狙いのハイライトも消す
    orbitControls.target.copy(camera.position).addScaledVector(cameraForwardScratch.set(0, 0, -1).applyQuaternion(camera.quaternion), 5);
    orbitControls.enabled = true;
    orbitControls.update();
    if (wasInside) pushCameraOutOfSnowman();
    firstPersonHands.group.visible = false;
    if (options.onModeChange) options.onModeChange(mode);
  }
  const walk = createWalkControls(renderer.domElement, () => leaveWalkMode(), PLAYABLE_RADIUS);

  // --- 一人称視点用の手(Snowman 3D Character.md 15〜16節) ---
  // カメラの子として画面下部にだけ見える簡易な手を用意する。
  // 一人称視点(cameraView==='first')の時だけ表示する。
  const firstPersonHands = createFirstPersonHands(1);
  firstPersonHands.group.visible = false;
  camera.add(firstPersonHands.group);
  scene.add(camera); // camera.add()の子を描画するにはcamera自体もシーングラフに入れる必要がある

  // --- 松明(夜間に雪だるまへ持たせる) ---
  // 本体側(三人称で見える右腕の先)と、一人称視点の手側の両方に
  // 用意しておき、視点モードに関わらず夜は光源として機能するようにする。
  const torchOnBody = createTorch(0.85);
  playerSnowman.torchSocket.add(torchOnBody.group);
  const torchOnHands = createTorch(0.55);
  firstPersonHands.torchSocket.add(torchOnHands.group);

  function enterWalkMode(viewMode = DEFAULT_WALK_VIEW) {
    editMode.disable(); // 編集モードと歩行モードは両立しない
    mode = 'walk';
    cameraView = viewMode;
    wanderActive = false;
    cinemaMode = false;
    orbitControls.enabled = false;
    // 現在のカメラの位置・向きから引き継ぐ(急に視点が飛ばないように)
    walk.playerPos.set(playerSnowman.group.position.x, 0, playerSnowman.group.position.z);
    walk.lookRig.quaternion.copy(camera.quaternion);
    walk.syncBodyYaw(); // v1.58: 歩行モードに入るたび、体の向きを今のカメラの向きにそろえる
    walk.lock();
    if (options.onModeChange) options.onModeChange(mode);
  }

  /**
   * 歩行モードを終了する(スマホの✕ボタン、見守りモードへの切替などから)。
   * ポインターロック中なら解除も行う。Escでの解除('unlock'イベント)と同じ
   * leaveWalkMode()を通るので、結果は同じになる。
   */
  function exitWalkMode() {
    if (mode !== 'walk') return;
    leaveWalkMode();
    if (walk.isLocked) walk.controls.unlock();
  }

  /** 歩行モード中に一人称/三人称-後方/三人称-前方を順番に切り替える。 */
  function cycleCameraView() {
    if (mode !== 'walk') return;
    const order = ['first', 'third-back', 'third-front'];
    cameraView = order[(order.indexOf(cameraView) + 1) % order.length];
  }

  /**
   * 見守りモード(自律的に歩き回る)の切り替え。
   * この世界の雪だるまは1体だけなので、プレイヤー操作(mode==='walk')
   * とは同時に成立しない。有効化する時、歩行モード中であれば
   * 一旦ポインターロックを解除してプレイヤー操作を終了させる。
   */
  function setWander(active) {
    if (active && mode === 'walk') {
      exitWalkMode(); // v1.38: タッチ操作(ポインターロック無し)でも確実にorbitへ戻す
    }
    const wasWander = wanderActive;
    wanderActive = !!active;
    if (wanderActive && !wasWander) { // v1.104: 歩行モードと見守りモードの雪だるまの位置は、いつも同じ。切り替えた場所から、そのまま始める
      const gp = playerSnowman.group.position;
      wander.pos.set(gp.x, gp.z); wander.target.set(gp.x, gp.z); wander.heading = playerSnowman.group.rotation.y; wander.baseHeading = wander.heading;
      wander.legs = []; wander.walking = false; wander.holdHeading = null; wander.waiting = true; wander.waitTimer = 1.0; wander.waitElapsed = 0;
      prevSnowX = null; nonWalkVertical.forceY(gp.y);
    }
    if (wanderActive) emoteBrain.adoptAuto(); // v1.73
    wander.collectTask = null; wander.baseTask = null; // v1.54: モードの切り替えで、途中の動作は終える
    if (!wanderActive) { cinemaMode = false; for (const pc of placedChests) if (pc !== uiChest) pc.close(); } // 見守りモードを切ったら自動カメラも切る
    if (wanderActive && fallingStars.isLanded()) rollSnowmanStarReaction(); // すでに落ちている星にも気づくことがある
  }

  /** 見守りモード中の自動シネマティックカメラのON/OFF。 */
  function setCinemaMode(active) {
    cinemaMode = !!active && wanderActive;
    if (cinemaMode) cameraDirector.reset(); // ONにした瞬間に新しいショットから始める
  }

  function applyTimeOfDay(hour) {
    const tod = getTimeOfDay(hour);
    const { sunIntensity, hemiIntensity } = computeSkyState(
      hour, skyBaseScratch, sunColorScratch, hemiSkyScratch, hemiGroundScratch
    );

    // --- 天候(曇り/雷雨)による減光・グレー化をここで重ねる ---
    const skyMod = weather.getSkyModifier();
    skyBaseScratch.lerp(GRAY_TINT, skyMod.colorTint).multiplyScalar(skyMod.brightnessMul);
    sunColorScratch.lerp(GRAY_TINT, skyMod.colorTint * 0.6).multiplyScalar(skyMod.brightnessMul);
    hemiSkyScratch.lerp(GRAY_TINT, skyMod.colorTint).multiplyScalar(skyMod.brightnessMul);
    hemiGroundScratch.multiplyScalar(Math.max(0.45, skyMod.brightnessMul));

    let sunIntensityFinal = sunIntensity * skyMod.brightnessMul;
    let hemiIntensityFinal = hemiIntensity * Math.max(0.4, skyMod.brightnessMul);

    // --- 稲妻フラッシュ(一瞬だけ全体を明るくブーストする) ---
    if (skyMod.flashBoost > 0.001) {
      skyBaseScratch.lerp(FLASH_COLOR, skyMod.flashBoost * 0.85);
      sunIntensityFinal += skyMod.flashBoost * 3.2;
      hemiIntensityFinal += skyMod.flashBoost * 2.4;
    }

    scene.background.copy(skyBaseScratch);
    scene.fog.color.copy(scene.background);
    scene.fog.near = THREE.MathUtils.lerp(40, 22, skyMod.fogAmount);
    scene.fog.far = THREE.MathUtils.lerp(248, 75, skyMod.fogAmount);

    sun.color.copy(sunColorScratch);
    sun.intensity = sunIntensityFinal;
    hemi.color.copy(hemiSkyScratch);
    hemi.groundColor.copy(hemiGroundScratch);
    hemi.intensity = hemiIntensityFinal;

    const { lightDir, sunPos: celSunPos, moonPos: celMoonPos } = celestial.update(hour, celestialCenter);
    // v1.64: 星空。夜の度合い(空の明るさ・太陽の高さ)と晴れ具合(雲・雨・雪・霧)で見え方を決める。
    // 空の明るさは、天候で暗くした後の背景色の輝度(リニア→見た目の明るさ)。
    const skyLumLinear = 0.2126 * skyBaseScratch.r + 0.7152 * skyBaseScratch.g + 0.0722 * skyBaseScratch.b;
    starfield.update({
      hour, center: celestialCenter, sunPos: celSunPos, moonPos: celMoonPos,
      skyLum: Math.pow(Math.max(0, skyLumLinear), 1 / 2.2), clarity: 1 - skyMod.fogAmount,
    });
    // 影の範囲の中心は、影マップの1マス単位に揃える(2026-09 v1.28。カメラが動くたびに
    // 影マップの格子が世界に対してずれて、雪だるまなどの表面に影のちらつき・ムラが
    // 出ていた。詳細はshadow-snap.js)。太陽・月の見た目の中心(celestialCenter)は
    // そのまま滑らかに追従させる。
    snapShadowCenter(celestialCenter, lightDir, sun.shadow.camera.right - sun.shadow.camera.left, sun.shadow.mapSize.x, shadowCenterScratch);
    sun.position.copy(shadowCenterScratch).addScaledVector(lightDir, LIGHT_DISTANCE);
    weather.setSunDirection(lightDir); // 虹を反太陽点へ向けるための基準
    sun.target.position.copy(shadowCenterScratch);
    // 月のシャープさ(晴れ=クレーターまで見える、曇り/雨=ボヤける)を天候に連動させる
    celestial.setMoonClarity(1 - skyMod.fogAmount);

    // 草・山脈はどちらもライトの影響を受けない(unlitな)描画方式のため、
    // 昼夜・天候による明暗変化を手動で反映させる必要がある。
    // 基準値は daynight.js の最小/最大の目安値(sun 0.16〜1.7、hemi 0.3〜0.65)。
    const brightnessRaw = THREE.MathUtils.clamp(
      (sunIntensityFinal * 0.6 + hemiIntensityFinal * 0.8) / 1.54, 0, 1
    );
    if (typeof setRiverEnvironment === 'function') {
      setRiverEnvironment(scene.background, lightDir, brightnessRaw); // v1.56-H6: 川も昼夜・天候の明るさに合わせる(夜は暗く)
      if (typeof setRiverStarReflection === 'function') { // v1.65: 星空の映り込み / v1.66: 月の映り込み。設定でオフにできる
        const sr = starfield.getReflection();
        const on = waterReflectionEnabled ? 1 : 0;
        setRiverStarReflection(sr.texture, sr.size, sr.strength * on, sr.moonDir, sr.moonStrength * on);
      }
    }
    // 山は「夜景のシルエット」として見えてほしいので、草より下限を低く(暗く)している
    const mountainFactor = THREE.MathUtils.lerp(0.08, 1, Math.pow(brightnessRaw, 1.2));
    setMountainBrightness(mountains, mountainFactor);

    if (typeof setGrassLightMul === 'function') {
      const lightMul = THREE.MathUtils.lerp(0.14, 1, brightnessRaw);
      setGrassLightMul(lightMul);
      if (poppyField) poppyField.setLightMul(lightMul);
    }
    return tod;
  }

  let lastSeasonKey = null;

  /**
   * 季節(season.js)と積雪量(weather.jsのgetSnowCoverage())を反映して、
   * 地形・草・木の葉の色をなめらかに更新する。
   * また、季節が変わった瞬間だけ、天候自動サイクルの重みと落ち葉の
   * 表示状態を更新する(毎フレーム再計算する必要はないため)。
   */
  function applySeasonAndSnow(delta) {
    const seasonKey = season.update();
    if (seasonKey !== lastSeasonKey) {
      lastSeasonKey = seasonKey;
      weather.setWeatherWeights(season.getWeatherWeights());
      const wantLeavesVisible = season.isAutumnLike();
      if (wantLeavesVisible !== currentAutumnLeavesVisible) {
        currentAutumnLeavesVisible = wantLeavesVisible;
        if (leaves) leaves.setVisible(wantLeavesVisible);
        // 積もった枯れ葉(動的な方)も、既存の静的な落ち葉と同じタイミングで
        // 表示/非表示を切り替える(=積雪の季節には一緒に隠れるため、
        // 積雪と枯れ葉の山が同時に見えることはない)。
        leafFall.setPileVisible(wantLeavesVisible);
      }
    }

    terrainColorTarget.set(season.getTerrainColor());
    leafColorTarget.set(season.getLeafColor());
    // 2026-09(v1.30): 広葉樹(紅葉)。針葉樹(leafColorTarget、上記)とは別に、
    // getBroadleafLeafColor()の連続的な色(緑→黄→橙→赤茶)を毎フレーム
    // そのまま反映する(針葉樹のような遅いブレンドは行わない。紅葉の色は
    // すでにgetAutumnProgress()で日単位のゆっくりした変化になっているため)。
    setBroadleafTint(season.getBroadleafLeafColor());
    applyBroadleafDefoliation(broadleafCanopyBlobs, season.getBroadleafDefoliation());
    const grassColors = season.getGrassColors();
    grassLowTarget.setRGB(grassColors.low[0], grassColors.low[1], grassColors.low[2]);
    grassHighTarget.setRGB(grassColors.high[0], grassColors.high[1], grassColors.high[2]);

    const blend = Math.min(1, delta * 0.15); // 季節切り替え時、数秒かけてなめらかに移行する
    terrainColorCurrent.lerp(terrainColorTarget, blend);
    leafColorCurrent.lerp(leafColorTarget, blend);
    grassLowCurrent.lerp(grassLowTarget, blend);
    grassHighCurrent.lerp(grassHighTarget, blend);

    // --- 積雪(色の変化。降っている間ゆっくり白さが増す) ---
    const snowCoverage = weather.getSnowCoverage();
    const snowDepth = weather.getSnowDepth();
    copperField.setSnowDepth(snowDepth); // v1.99
    if (!kbPickup.taken) placeKbPickup(snowDepth); // v1.99
    coalField.setSnowDepth(snowDepth); // v1.85: 雪が積もっている間、木炭は埋まって見えない
    if (!tentBundle.taken) placeTentBundle(snowDepth); // v1.92
    if (!dollhouseLying.taken) placeDollhouseLying(snowDepth); // v1.128
    furnitureField.tick(clock.elapsedTime); furnitureField.updateSnow(snowDepth); furnitureField.update(clock.elapsedTime); // v1.150: 地形に落ちている家具(部屋の部品が複製できるまで、試す・雪に乗る・光がゆっくり脈打つ)
    const rime = weather.getRimeIntensity();
    terrain.material.color.copy(terrainColorCurrent).lerp(SNOW_WHITE, snowCoverage * 0.8);
    // 樹氷(2〜3m付近)の時は、通常の積雪による色混ざりより強く白くする
    // v1.143: 針葉樹の雪は、別立体(各段の上に積もる)。葉の色を白へ寄せるのは、霧氷(葉の表面の霜)だけ。積雪では、緑を残す
    const leafSnowAmount = rime * 0.9;
    const leafWithSnow = leafColorScratch.copy(leafColorCurrent).lerp(SNOW_WHITE, leafSnowAmount);
    setLeafTint(leafWithSnow);
    // 2026-09: 「木の葉の上にも雪が積もり、単純な色変化ではなく厚みが
    // 増して丸くなるように」との指摘に対応。積雪量(すぐ飽和する
    // snowCoverage)と積雪の深さ(3mまで)の両方から、葉のふくらみ量を
    // 決める(深さ3m以上は、どのみち埋没が進むのでこれ以上は増やさない)。
    setBroadleafSnow(Math.max(snowCoverage, rime * 0.35)); // v1.145: 広葉樹(枝・葉の塊)の上面に積もる雪。針葉樹と同じ量
    setConiferSnow(Math.max(snowCoverage, rime * 0.35)); // v1.143: 針葉樹に積もる雪の量(0〜1)。雪が少ない間は、頂上側だけ・薄く。増えるほど、縁まで・厚く
    // 春の融雪でまだらに欠けていく表現(上のsnowCapMaterial.onBeforeCompile参照)。
    // 2026-09(改訂3修正): 「雪が降り始めた時に地形がチェッカーボード状に
    // なる」バグの本当の原因はここだった。以前は単純に「積雪が薄い=まだら」
    // という式だったため、積雪がまさに"積もり始めた"瞬間(まだ薄い)にも
    // このまだら演出が誤って発動し、格子状のノイズで大量に欠けて見えて
    // いた(前回の地形非表示化の修正は、この欠けた隙間から地形が透けて
    // 見えていたのを隠しただけで、欠け自体は直っておらず、隙間の先が
    // 何も無くなった分むしろ目立って悪化していた)。まだら演出は「雪が
    // 降り止んだ後、時間をかけて溶けて薄くなっていく」場面だけのための
    // ものなので、実際に降雪中(weather.getWeather()==='snow')は常に
    // まだら化させない(積もり始めはどんな深さでも不透明な雪面のまま)よう
    // 修正した。
    // v1.144: 雪面は、積雪深から、連続的に決まる(降雪の開始・終了で、見た目が、切り替わらない)。穴あけは、しない。
    snowFrontUniforms.uSnowDepth.value = snowDepth;
    snowFrontUniforms.uFrontCut.value = snowFrontCutoff(snowDepth);
    if (typeof setGrassSeasonColors === 'function') {
      setGrassSeasonColors(
        [grassLowCurrent.r, grassLowCurrent.g, grassLowCurrent.b],
        [grassHighCurrent.r, grassHighCurrent.g, grassHighCurrent.b]
      );
    }
    if (typeof setGrassSnowMix === 'function') setGrassSnowMix(snowCoverage);

    // --- 実際に積もる雪(色だけでなく、実体のある積雪) ---
    // 2026-09: 新規実装。「色を変えるだけではダメ。積雪を表現すべき」との
    // 指摘への対応。雪面メッシュ(地形と同じ形をした白いメッシュ)を積雪の
    // 深さぶんだけ垂直に持ち上げ、木・岩はその深さぶんだけ沈める。
    // (このプロジェクトでは積雪の深さを場所によらず一律の値として扱う
    // 簡略化をしている。吹き溜まり等の偏りは表現しない)
    snowCapMesh.visible = snowDepth > SNOW_MIN_THICKNESS; // 厚みは、頂点シェーダーが、地形に沿って、持ち上げる(メッシュ全体を、浮かせない)
    // 2026-09(修正): 「雪が降り始めた時に地形がチェッカーボード状にちらつく」
    // バグへの対応。snowCapMeshは地形メッシュを複製して少し持ち上げた
    // だけのものなので、積もり始め(snowDepthがごく小さい)は両者がほぼ
    // 同じ高さで重なり、Zファイティング(奥行きの奪い合い)でちらつく
    // 市松模様が出ていた。雪面メッシュが見えている間は元の地形メッシュを
    // 完全に隠す(雪面メッシュが地形と同じ形なので見た目上の変化は無い)
    // ことで、そもそも2枚の面が重ならないようにする。
    // v1.133: 融けて、雪面に穴(まだら)が空いている間は、下の地形を、見せる(これまでは、雪面が見えている間は、地形を、必ず隠していたため、穴の先に、何も無く、
    //   空の色が、透けて見えた = 「雪面が、格子状に、一部、透明になる」)。穴が無い間(降雪中・十分に積もっている間)は、これまでどおり、地形を隠す(奥行きの奪い合いを、避ける)。
    //   穴がある間は、雪面が、積雪の深さぶん、必ず浮いているが、遠くで、薄い雪(3cm)と、地形が、重ならないよう、地形を、わずかに奥へ寄せる(polygonOffset)。
    const meltHoles = snowCapMesh.visible && snowDepth < SNOW_FRONT_DEPTH; // 雪線が、後退している間は、雪の無い所に、地形が見える
    terrain.visible = !snowCapMesh.visible || meltHoles;
    if (terrain.material.polygonOffset !== meltHoles) { terrain.material.polygonOffset = meltHoles; terrain.material.polygonOffsetFactor = 1; terrain.material.polygonOffsetUnits = 1; }

    // 2026-09(訂正): 積雪で沈める(position.yを下げる)と、雪面自体も
    // 同じ深さだけ持ち上がっているため、見える高さが「実際の2倍」の
    // 速さで減ってしまう不具合があった(木を沈めた上に、雪面もかぶさる
    // ため)。正しくは、木や岩は元の位置に固定したまま、雪面という
    // 不透明な面が下から迫り上がることで自然にZバッファ遮蔽され、
    // 「埋もれて見えなくなる」はず。よってここでは位置を動かさず、
    // 完全に埋没しきった(=雪面より低い)ものだけdraw callの節約として
    // 非表示にする(見た目上はどのみち隠れているので変化はない)。
    for (const c of burialCandidates) {
      // v1.56-H4: 動いている/つかんでいる丸太は、雪の中でも見える(掘り出した直後に消えない)。
      // 丸太は「雪の深さ > 丸太の上面の高さ(河床からの高さ)」の時だけ隠れる。川にかけた丸太は高い位置にあるので、すぐには消えない。
      const moving = c.log && c.log.physics && c.log.physics.physicsState !== 'static';
      c.mesh.visible = moving || snowDepth < c.heightM;
    }
    for (const f of snowFollowers) f(snowDepth > SNOW_MIN ? snowDepth : 0);

    // 草・花畑・蝶蜂: 積もり始めたら地面ごと埋もれるので非表示にする
    // (「花も蝶も蜂も非表示です」との指定通り)
    // v1.144: 草・花は、深さで、順に、隠れる。雪が薄い間は、雪面(不透明)が、根元を隠し、穂先が、雪から出る。雪線の後退で、現れた地面にも、草が、見える。
    //   (これまでは、0.03m を超えた瞬間に、全部が、消え、0.03m を割った瞬間に、全部が、現れた)
    const buriedUnderSnow = snowDepth > 0.2; // 蝶・ハチは、少し積もれば、飛ばない
    grassMesh.visible = snowDepth < 0.4; // 草の高さ(0.34m)を、超えたら、完全に、雪の下
    if (poppyField) poppyField.group.visible = snowDepth < 0.7;
    // 蝶・蜂の表示/非表示は、pollinators側(setActive+フェード)だけが管理する。
    // ここでgroup.visibleを直接いじると、非アクティブ(雨・夜・霧)でも表示に戻して
    // しまい、見えたまま空中で固まる不具合になる(v1.28で修正)。
    pollinatorsBuriedUnderSnow = buriedUnderSnow;

    // --- 深い積雪(5m): 小川が完全に埋もれる ---
    // ヒステリシス(4.5m未満で復活、4.9m以上で埋没)を設けて、閾値付近での
    // ちらつきを防ぐ。
    if (!riverBuriedState && snowDepth >= 4.9) riverBuriedState = true;
    else if (riverBuriedState && snowDepth < 4.5) riverBuriedState = false;
    river.visible = !riverBuriedState;
    riverbed.visible = !riverBuriedState;
    if (riverSound) riverSound.setSize(riverBuriedState ? 0 : RIVER_SIZE);

    // --- 深い積雪(5m): テントの代わりに「かまくら」、焚き火は入口の外へ ---
    // 2026-09(修正): 複数の不具合を修正。
    // (1) かまくらが雪に埋まって見えなくなっていたバグ: かまくらの位置を
    //     配置時の一度きりの高さに固定していたため、雪面が積もって
    //     持ち上がると、かまくら自体は元の(低い)高さのままになり、
    //     雪面の下に埋もれて見えなくなっていた。→ 毎フレーム、雪面の
    //     高さ(terrainHeightAt+snowDepth)に合わせて位置を更新し、常に
    //     雪の上に乗っているようにした。
    // (2) 焚き火が雪に埋まって見えなくなっていたバグ: 以前は
    //     iglooActiveState(5m到達)の時だけ雪面の高さに合わせていたため、
    //     それ以前(0〜5m)の間は焚き火が雪の中に埋もれてしまっていた。
    //     → 常に(段階に関係なく)雪面の高さに合わせるようにし、焚き火が
    //     埋もれることが無いようにした。
    // 2026-09(改訂): 「かまくらの設置タイミングが遅すぎる。テントが
    // 積雪で埋もれて見えなくなった時点で設置して」との指摘に対応。
    // 以前は5m(埋没の最終段階)まで待っていたが、正しくはテントの高さ
    // (TENT_HEIGHT)で判定する。
    // v1.92: 「テントが雪に埋まったら、かまくらが自動で建つ」仕組みは廃止した。かまくらは、次の段階で、雪玉から作る置けるアイテムにする。
    iglooGroup.visible = iglooActiveState; // (いまは、常に false)
    if (iglooActiveState) {
      // かまくら自体は常に雪面の上に位置させる(積雪が続いても埋まらない)
      iglooGroup.position.y = terrainHeightAt(campX, campZ) + snowDepth;
      // 2026-09(改訂3): 「蝋燭の炎を少し揺らして」との指摘に対応。
      iglooFlameClock += delta;
      updateIglooFlame(iglooFlameClock);
    }

    // v1.56-H4: かまくらが建った段階で、チェストはかまくらの隣の雪面の上に現れる(それまでは雪に埋もれて見えない)。

    updateFootprints(delta);

    // --- 雪だるまの「喜び」(雪が降っている間だけ) ---
    playerSnowman.setJoyful(weather.getWeather() === 'snow');
    playerSnowman.setJoyHopOnlyWalking(true); // v1.135: 見守りモードで、雪の日の、喜びのぴょんぴょんは、歩く時だけ(座っている時・寝ている時は、跳ねない)
  }

  let riverBuriedState = false;
  let iglooActiveState = false;
  let iglooFlameClock = 0; // 2026-09(改訂3): 蝋燭の炎のゆらめき用の経過時間
  const leafColorScratch = new THREE.Color();
  const SNOW_WHITE = new THREE.Color(0xfbfdff); // 2026-09: 「灰色ではなく綺麗な白で」との指摘を受け、より明るい白に変更
  const terrainColorCurrent = terrain.material.color.clone();

  scene.background = new THREE.Color(0x000000);
  const skyBaseScratch = new THREE.Color();
  const sunColorScratch = new THREE.Color();
  const hemiSkyScratch = new THREE.Color();
  const hemiGroundScratch = new THREE.Color();
  const GRAY_TINT = new THREE.Color(0x8d97a0);
  const FLASH_COLOR = new THREE.Color(0xf3f6ff);

  // ゲーム内時計: マインクラフトと同じ体感速度(ゲーム内1時間 ≈ 現実50秒、
  // つまりゲーム内1日 ≈ 現実20分)で進む。起動時は現実の現在時刻に同期する。
  let gameHour = options.hourOverride ?? (new Date().getHours() + new Date().getMinutes() / 60);
  const GAME_HOURS_PER_REAL_SECOND = 24 / GAME_DAY_REAL_SEC; // v1.96: 昼夜1周=現実1200秒(雪解けの「1日」と同じ長さ。snow-melt.js)
  let lastCreatureBucket = null;

  applyTimeOfDay(gameHour);
  const santaSleigh = createSanta(scene, Math.random, (x, y, z) => listenerRelative(x, y, z), () => renderer.domElement.height); // listenerRelative は下で作るので、呼ぶ時に参照する // v1.175・v1.176: 鈴の音

  // ================================================================
  // 環境音(バイノーラル立体音響)の統合
  // ================================================================
  // 焚き火の実座標(炎の中心あたり)

  let audioOn = false;

  // --- 足音(草/川の中。雪は季節システム実装後に使用予定) ---
  // 2026-09: 新規追加。歩いた距離を積算し、一定距離ごとに1歩分の音を鳴らす
  // (アニメーションの正確な足の接地フレームには同期させず、シンプルな
  // 距離ベースのトリガーにしている)。プレイヤー・見守りモードの雪だるま
  // 両方の移動でこの同じ仕組みを使う。
  const FOOTSTEP_STRIDE = 1.05; // 1歩あたりの距離(m)の目安
  let footstepPrevX = snowmanHomeX;
  let footstepPrevZ = snowmanHomeZ;
  let footstepAccum = 0;

  // --- 足跡(雪面にだけ付く。2.5秒ほどで自然に消える=雪が積もり直す) ---
  // 2026-09: 新規追加。「雪だるまが歩くと少しだけ凹んで足跡がつくが、
  // 2〜3秒で雪が積もって消える」という指摘への対応。実際に地面を凹ませる
  // (ジオメトリ変形)のではなく、雪面の上に薄く暗い楕円のデカールを
  // 置き、時間とともに透明度を下げて消す簡易的な表現。
  const FOOTPRINT_LIFE = 2.5; // 秒
  const footprintPool = [];
  {
    const footprintGeo = new THREE.CircleGeometry(0.1, 10);
    for (let i = 0; i < 26; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xcfd9e0, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(footprintGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.scale.set(0.75, 1.3, 1); // 少し縦長にして足跡らしい形に
      mesh.visible = false;
      scene.add(mesh);
      footprintPool.push({ mesh, life: 0, active: false });
    }
  }
  let footprintCursor = 0;
  let footprintFootSign = 1;
  function spawnFootprint(x, z, prevX, prevZ) {
    const depth = weather.getSnowDepth();
    if (depth < 0.04) return; // 雪が積もっていない地面には付けない
    const entry = footprintPool[footprintCursor];
    footprintCursor = (footprintCursor + 1) % footprintPool.length;
    const dirX = x - prevX, dirZ = z - prevZ;
    const len = Math.hypot(dirX, dirZ) || 1;
    const sideX = -dirZ / len, sideZ = dirX / len;
    footprintFootSign *= -1; // 左右交互に少しずらして、両足の足跡らしくする
    const sideOffset = 0.13 * footprintFootSign;
    let groundY = terrainHeightAt(x, z) + depth;
    for (const h of houses) if (h.mesh.parent) groundY = Math.max(groundY, houseGroundAt(h, x, z) + Math.min(0.14, depth * 0.5) * 0.7); // v1.198: 建築の上の雪にも足跡
    entry.mesh.position.set(x + sideX * sideOffset, groundY + 0.006, z + sideZ * sideOffset);
    if (len > 1e-4) entry.mesh.rotation.z = Math.atan2(dirX, dirZ);
    entry.mesh.material.opacity = 0.5;
    entry.mesh.visible = true;
    entry.life = FOOTPRINT_LIFE;
    entry.active = true;
  }
  function updateFootprints(delta) {
    for (const entry of footprintPool) {
      if (!entry.active) continue;
      entry.life -= delta;
      if (entry.life <= 0) {
        entry.active = false;
        entry.mesh.visible = false;
        continue;
      }
      entry.mesh.material.opacity = 0.5 * (entry.life / FOOTPRINT_LIFE);
    }
  }

  /** 足元の高さが丸太の上面とほぼ同じなら、その丸太の面(いちばん高いもの)。無ければnull。 */
  function logUnderFoot(x, z) {
    const feetY = playerSnowman.group.position.y;
    let best = null;
    for (const h of traversal.surfaceHits(x, z, 0.05)) {
      if (h.kind !== 'log' || !h.log) continue;
      if (Math.abs(feetY - h.topAbs) > 0.22) continue;
      if (!best || h.topAbs > best.topAbs) best = h;
    }
    return best;
  }
  function updateFootsteps(x, z, walking) {
    if (!walking) {
      footstepPrevX = x; footstepPrevZ = z;
      footstepAccum = 0;
      return;
    }
    const prevX = footstepPrevX, prevZ = footstepPrevZ;
    footstepAccum += Math.hypot(x - prevX, z - prevZ);
    footstepPrevX = x; footstepPrevZ = z;
    if (footstepAccum < FOOTSTEP_STRIDE) return;
    footstepAccum = 0;
    spawnFootprint(x, z, prevX, prevZ);
    if (!audioOn || !window.SoundEngine || !window.SoundEngine.Footsteps) return;
    // v1.56-H3: 丸太の上を歩いている(足元の高さが丸太の上面と同じ)なら、雪の足音ではなく木の「コッ」。丸太が大きいほど低い。
    const onLog = logUnderFoot(x, z);
    if (onLog) {
      const size = window.SoundEngine.Sfx ? window.SoundEngine.Sfx.logSize(onLog.log.length, onLog.log.radius) : 0.5;
      window.SoundEngine.Footsteps.step('wood', 1, { size, rel: sfxRelative(x, terrainHeightAt(x, z) + 0.05, z) }); // v1.102: 足もとの位置から
      return;
    }
    const feet = playerSnowman.group.position.y;
    if ([...houses].some((h) => { const y = houseGroundAt(h, x, z); return y > terrainHeightAt(x, z) + 0.15 && Math.abs(y - feet) < 0.9; })) { window.SoundEngine.Footsteps.step('wood', 1, { size: 0.55, rel: sfxRelative(x, feet + 0.05, z) }); return; } // v1.206: 建築の上は、木の足音
    const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid);
    const surface = distance < getWaterEdgeDistance(width) ? 'water' : weather.getSnowDepth() > 0.04 ? 'snow' : 'grass';
    window.SoundEngine.Footsteps.step(surface, 1, { rel: sfxRelative(x, terrainHeightAt(x, z) + 0.05, z) }); // v1.102: 足もとの位置から
  }
  let fireSound = null;
  let fireSoundLevel = 0, fireSoundApplied = 0, fireAudioT = 0; // v1.89: 焚き火の音の大きさ(ついている火があれば1、なければ0へ、なめらかに)
  let riverSound = null;
  let windSound = null;
  let insectsSound = null;
  let birdsSound = null;
  let rainSound = null;
  let thunderSound = null;
  const BASE_WIND_INTENSITY = 0.15;
  // riverSound.setSize(0.4) がstart()内で設定する基準値と合わせてある
  // (天候による上乗せ分を計算するための基準として使う)
  const RIVER_SIZE = 0.4;
  const RIVER_BASE_BUBBLE_RATE = 0.3 + RIVER_SIZE * 0.6;
  const RIVER_BASE_SPLASH_AMOUNT = 0.3 + RIVER_SIZE * 0.5;

  // 稲妻の「見た目」が光ったのと同じタイミングで雷鳴を鳴らす
  // (Thunder側の自動スケジューラは使わず、視覚と完全に同期させる)
  weather.onLightning((power) => {
    if (audioOn && thunderSound) thunderSound.strike(power);
  });

  function seasonFromDate() {
    const m = new Date().getMonth() + 1; // 1-12
    if (m >= 3 && m <= 5) return 'spring';
    if (m >= 6 && m <= 8) return 'summer';
    if (m >= 9 && m <= 11) return 'autumn';
    return 'winter';
  }

  function applyCreatureAmbience(hour) {
    if (!insectsSound || !birdsSound) return;
    const tod = getTimeOfDay(hour);
    const nowSeason = season && season.getSeason ? season.getSeason() : seasonFromDate(); // v1.180: ゲーム内の季節(手動も)に合わせる
    insectsSound.setSeason(nowSeason);
    birdsSound.setSeason(nowSeason);
    // 時間帯によって「そもそも鳴く種類が変わる」(フクロウは夜だけ、
    // セミは昼だけ、等)をここで反映する。density側は「その時間帯に
    // 鳴いている種類の、全体としての賑やかさ」の調整として引き続き使う。
    insectsSound.setTimeOfDay(tod);
    birdsSound.setTimeOfDay(tod);
    if (tod === 'day' || tod === 'morning') {
      birdsSound.setDensity(0.55);
      insectsSound.setDensity(0.12);
    } else if (tod === 'evening') {
      birdsSound.setDensity(0.25);
      insectsSound.setDensity(0.4);
    } else {
      birdsSound.setDensity(0.05);
      insectsSound.setDensity(0.6);
    }
  }

  async function startAudio() {
    if (audioOn) return;
    if (!window.SoundEngine) {
      console.warn('SoundEngine が読み込まれていません(js/audio/*.js のscriptタグを確認してください)');
      return;
    }
    await window.SoundEngine.resume();

    fireSound = new window.SoundEngine.Fire();
    riverSound = new window.SoundEngine.River();
    windSound = new window.SoundEngine.Wind();
    insectsSound = new window.SoundEngine.Insects();
    birdsSound = new window.SoundEngine.Birds();
    if (window.SoundEngine.Rain) rainSound = new window.SoundEngine.Rain();
    if (window.SoundEngine.Thunder) thunderSound = new window.SoundEngine.Thunder();

    fireSound.start();
    fireSound.setRoar(0);      // v1.89: 固定の焚き火がなくなったので、ついている火があるときだけ鳴らす
    fireSound.setCrackle(0);

    riverSound.start();
    riverSound.setSize(0.4);

    windSound.start();
    windSound.setIntensity(0.15);
    windSound.setLeaves(true);
    windSound.setLeavesAmount(0.15);
    windSound.setPanWanderAmount(0.4);

    insectsSound.start();
    birdsSound.start();
    applyCreatureAmbience(options.hourOverride ?? gameHour);

    // Thunderは常時startしておき、strike()を稲妻の発生に合わせて手動で呼ぶ
    // (autoIntensityは0のままにして、Thunder自身の自動雷はオフにしておく)
    if (thunderSound) thunderSound.start();

    audioOn = true;
  }

  /**
   * 天候(雨・雷雨)の見た目の状態を、雨音・風音に反映する。
   * 稲妻の音自体は weather.onLightning() のコールバックで別途鳴らす。
   */
  function updateWeatherAudio() {
    if (!audioOn) return;
    const w = weather.getWeather();
    const intensity = weather.getRainIntensity();

    if (rainSound) {
      if (intensity > 0.02) {
        if (!rainSound.running) rainSound.start();
        rainSound.setIntensity(intensity);
        rainSound.setSurfaceDrops(true);
        rainSound.setSurfaceDropAmount(Math.min(1, intensity * 1.1));
        rainSound.setAttackDrops(w === 'storm');
        rainSound.setAttackDropAmount(0.6);
        rainSound.setCanopyDrips(true);
        rainSound.setCanopyDripAmount(Math.min(1, intensity * 1.15));
      } else if (rainSound.running) {
        rainSound.stop();
      }
    }

    if (windSound) {
      const gust = w === 'storm' ? 0.4 : w === 'rain' ? 0.22 : w === 'drizzle' ? 0.14 : BASE_WIND_INTENSITY;
      windSound.setIntensity(gust);
    }

    if (riverSound) {
      // 雨・雷雨で川の水量/乱流が増した想定で、泡・飛沫の量を底上げする
      // (既存のriverSound.setSize(0.4)による基準値に対する加算)
      const flowBoost = w === 'storm' ? 0.35 : w === 'rain' ? 0.15 : w === 'drizzle' ? 0.06 : 0;
      riverSound.setBubbleRate(Math.min(1, RIVER_BASE_BUBBLE_RATE + flowBoost));
      riverSound.setSplashAmount(Math.min(1, RIVER_BASE_SPLASH_AMOUNT + flowBoost));
      // 晴れの時は川全体の音量を少し控えめにする
      const weatherVol = w === 'storm' ? 1.0 : w === 'rain' ? 1.0 : w === 'drizzle' ? 0.85 : 0.7;
      riverSound.setWeatherVolume(weatherVol);
    }
  }

  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  /**
   * プレイヤー(カメラ)の位置・向きから、焚き火・川それぞれの
   * 「リスナー(プレイヤー)から見た相対位置」を毎フレーム計算し、音声エンジンへ渡す。
   * これにより、歩いて近づけば大きくなり、右にあれば右から聞こえる、が実現する。
   */
  function updateGameAudio() {
    if (!audioOn) return;

    camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, -1);
    _fwd.normalize();
    _right.crossVectors(_fwd, _up).normalize();

    const px = camera.position.x, py = camera.position.y, pz = camera.position.z;

    // --- 焚き火: 置いた「ついている焚き火」のうち、いちばん近いものが点音源。ついている火がなければ、無音 ---
    {
      let near = null, best = Infinity;
      for (const it of placedItems) {
        if (!it.fire || !it.fire.isLit()) continue;
        const d = Math.hypot(it.x - px, it.mesh.position.y + 0.2 - py, it.z - pz);
        if (d < best) { best = d; near = it; }
      }
      const tNow = clock.elapsedTime, dt = Math.min(0.25, Math.max(0, tNow - fireAudioT)); fireAudioT = tNow;
      fireSoundLevel += ((near ? 1 : 0) - fireSoundLevel) * Math.min(1, dt * 2.0); // つく/消えるで、音もなめらかに出入りする
      if (Math.abs(fireSoundLevel - fireSoundApplied) > 0.01 || (fireSoundLevel < 0.01 && fireSoundApplied !== 0)) {
        if (fireSoundLevel < 0.01) fireSoundLevel = 0;
        fireSoundApplied = fireSoundLevel;
        fireSound.setRoar(0.5 * fireSoundLevel);
        fireSound.setCrackle(0.55 * fireSoundLevel);
      }
      if (near) {
        audioWorld.fire = { x: near.x, y: near.mesh.position.y + 0.2, z: near.z, at: clock.elapsedTime };
        const r = listenerRelative(near.x, near.mesh.position.y + 0.2, near.z); // v1.102: カメラの上下の傾きも含めた、聞き手から見た位置
        fireSound.setListenerRelativePosition(r.x, r.y, r.z);
      }
    }

    // --- 川: 中心線上の最寄り点を疑似音源とする ---
    {
      const nearest = nearestRiverPoint(px, pz, riverSamplesForAvoid);
      const riverY = terrainHeightAt(nearest.x, nearest.z) + 0.1;
      audioWorld.river = { x: nearest.x, y: riverY, z: nearest.z, at: clock.elapsedTime };
      const r = listenerRelative(nearest.x, riverY, nearest.z); // v1.102
      riverSound.setListenerRelativePosition(r.x, r.y, r.z);
    }

    // --- 蜂の巣: 近づくと羽音が聞こえる固定の点音源(HRTF立体音響) ---
    // 2026-09: 以前はcamera.position.distanceTo()による距離だけで音量を
    // 決め、方向感のないGainノードを直接鳴らしていたため、自動カメラが
    // 花畑ショット(巣に近い)でハードカットした瞬間、方向感のない
    // ブーン音が急に大きく聞こえるという不具合があった。焚き火・川と
    // 同じ「カメラから見た相対位置」をHRTFパンナーへ渡す方式に統一する。
    if (window.SoundEngine && window.SoundEngine.Bees && beehiveWorldPos) {
      const dx = beehiveWorldPos.x - px;
      const dy = beehiveWorldPos.y - py;
      const dz = beehiveWorldPos.z - pz;
      const dist = Math.hypot(dx, dy, dz);
      audioWorld.bees = { x: beehiveWorldPos.x, y: beehiveWorldPos.y, z: beehiveWorldPos.z, at: clock.elapsedTime };
      const r = listenerRelative(beehiveWorldPos.x, beehiveWorldPos.y, beehiveWorldPos.z); // v1.102
      window.SoundEngine.Bees.setListenerRelativePosition(r.x, r.y, r.z);
      // 3.5m以内から聞こえ始め、1m以内でほぼ最大になる程度の近接感
      const proximity = isPollinatorActiveNow ? Math.max(0, Math.min(1, (3.5 - dist) / 2.5)) : 0;
      window.SoundEngine.Bees.setProximity(proximity);
    }

    // --- 落ちてくる星: 空を降りてくる間も、地上に落ちてからも、世界の中の点音源 ---
    // (星のいる場所そのものをリスナー相対座標にしてHRTFへ渡す。左右のパンではない)
    const star = window.SoundEngine && window.SoundEngine.StarBells && fallingStars.getActive();
    if (star) {
      const dx = star.x - px, dy = star.y - py, dz = star.z - pz;
      audioWorld.star = { x: star.x, y: star.y, z: star.z, at: clock.elapsedTime };
      const r = listenerRelative(star.x, star.y, star.z); // v1.102
      window.SoundEngine.StarBells.setListenerRelativePosition(r.x, r.y, r.z);
    }
  }

  // ================================================================
  // v1.38: 落ちてくる星・ポーチ・木への飾り付け
  // ================================================================
  // v1.43: インベントリ(メイン27+ホットバー9)は1つ。ホットバーはその一部。
  const inventory = createInventory({ mainSlots: INVENTORY.mainSlots, hotbarSlots: INVENTORY.hotbarSlots });
  // v1.160: 針葉樹の飾り(星・星のかけら・月の石・月のかけら)。飾ると雪が落ち、木を揺らすと、飾りが落ちて持ち物へ戻る。
  const treeDecor = createTreeDecorations({
    conifers: coniferTrees, scene,
    groundYAt: (x, z) => snowGroundAt(x, z),
    getSnow: () => Math.min(1, weather.getSnowDepth() / 0.35),
    onShed: (x, y, z) => spawnSnowPuff(x, y, z, 7, 1.1),
    canCollect: (kind) => inventory.canAdd(kind, 1),
    collect: (kind, pos) => {
      inventory.add(kind, 1);
      const b = starBells(); if (b) { if (pos) { const rel = sfxRelative(pos.x, pos.y, pos.z); b.setListenerRelativePosition(rel.x, rel.y, rel.z); } b.playCollect(); }
    },
  });
  let decemberBoost = decemberStarBoost(), decemberBoostAt = 0; // 12月かどうかは、30秒ごとに調べ直す
  // URLに ?starTest を付けると、星が短い間隔で落ちる(開発・確認用。通常のUIには出さない)
  const starTest = options.starTest !== undefined ? options.starTest : readStarTestMode();
  const starBells = () => (audioOn && window.SoundEngine && window.SoundEngine.StarBells) || null;

  // ================================================================
  // v1.56-H3: 世界の中の効果音(チェスト・置く/拾う・丸太・水しぶき)。音を有効にするまでは何もしない。
  // 位置は「いまのカメラから見た相対位置」(右・上・前=-Z)にして、HRTFで定位させる。
  // ================================================================
  const listenerRelative = createListenerRelative(camera);
  const afterRenderHooks = []; // v1.106: 描画のあとに呼ぶ関数(動画の録画が、画面を取り込む)
  let recordingFixed = false;  // v1.106: 録画中は、内部の描画を、16:9(480×270)に固定する
  const audioWorld = { fire: null, river: null, bees: null, star: null }; // v1.105: 長く鳴る音源の、世界の位置(遮蔽の判定に使う)
  const _sfxF = new THREE.Vector3(), _sfxR = new THREE.Vector3();
  function sfx() { return (audioOn && window.SoundEngine && window.SoundEngine.Sfx) || null; }
  function sfxRelative(x, y, z) { return listenerRelative(x, y, z); } // v1.102: カメラの向きすべて(上下の傾きも)を使う

  // 見守り中の雪だるまが星へ示す反応(気づく→向かう、を確率で)
  const starNotice = { pending: false, timer: 0, approach: false };
  const starInterest = { active: false };
  function rollSnowmanStarReaction() {
    if (!wanderActive || starNotice.pending || starInterest.active) return;
    if (Math.random() >= SNOWMAN_STAR.noticeProbability) return; // 気づかず、ただ過ごす
    starNotice.pending = true;
    starNotice.timer = SNOWMAN_STAR.noticeDelaySec[0]
      + Math.random() * (SNOWMAN_STAR.noticeDelaySec[1] - SNOWMAN_STAR.noticeDelaySec[0]);
    starNotice.approach = Math.random() < SNOWMAN_STAR.approachProbability; // 気づいても向かわないことも多い
  }
  function updateSnowmanStarReaction(delta) {
    if (!starNotice.pending) return;
    if (!wanderActive || !fallingStars.isLanded()) { starNotice.pending = false; return; }
    starNotice.timer -= delta;
    if (starNotice.timer > 0) return;
    starNotice.pending = false;
    if (!starNotice.approach) return;
    starInterest.active = true;
    // 待機中なら、気づいた様子でほどなく歩き出す(すぐには動かない)
    if (wander.waiting) wander.waitTimer = Math.min(wander.waitTimer, 0.8 + Math.random() * 1.8);
  }

  const fallingStars = createFallingStarSystem({
    scene,
    terrainHeightAt,
    snowDepth: snowNow, // v1.56-H4: 雪が積もっている間、星は雪面の上に落ちて、少し埋まった高さに浮かぶ
    testMode: starTest,
    pickLandingSpot: (px, pz) => pickStarLandingSpot({
      rng: Math.random,
      playableRadius: PLAYABLE_RADIUS,
      player: { x: px, z: pz },
      obstacles: collisionObstacles, // 木・岩・テント・焚き火・かまくら(既存の衝突円をそのまま使う)
      riverInfo: (x, z) => distanceToRiver(x, z, riverSamplesForAvoid),
      waterEdge: getWaterEdgeDistance,
      heightAt: terrainHeightAt,
      climbBump: getClimbBump,
      extraReject: (x, z) => Math.hypot(x - campX, z - campZ) < iglooOuterRadiusPlanned + 4,
    }),
    hooks: {
      onFallStart() {
        const b = starBells();
        if (b) b.playFall(FALLING_STAR.fallDurationSec);
      },
      onLanded() {
        const b = starBells();
        if (b) b.playLand();
        rollSnowmanStarReaction();
      },
      onRing() {
        const b = starBells();
        if (b) b.playRing();
      },
      onCollected() {
        inventory.add('star', 1); // ホットバー優先で、空いている枠へ入る
        starNotice.pending = false;
        starInterest.active = false;
        const b = starBells();
        if (b) b.playCollect();
      },
      onTaken() { // 見守りの雪だるまが拾った(ポーチへ入れるのは、拾う側)
        const b = starBells();
        if (b) b.playCollect();
      },
      onExpired() {
        starNotice.pending = false;
        starInterest.active = false;
      },
    },
  });

  // ================================================================
  // v1.69: 月の石。星と同じ仕組み(falling-star.js)で、ずっと珍しく降ってくる。三日月の形で、淡い青白く光る。
  //   星が「重力」を与えるのに対し、月の石は「反重力」。月のかけら(月の石から作る)を組んだ物に貼ると、その物が少し宙に浮く。
  //   地形に埋まっている月の石もある(シードで場所が決まり、拾われるまで残る)。
  //   拾うのは歩行中の自分だけ(見守りの雪だるまは、まだ拾わない)。
  // ================================================================
  const moonFx = createMoonCollectFx({ scene, createCrescentGeometry }); // v1.160: 回収の演出(光の輪・柱・粒・三日月)
  const moonStones = createFallingStarSystem({
    scene,
    terrainHeightAt,
    snowDepth: snowNow,
    testMode: starTest,
    config: { ...MOON_STONE, buriedCount: moonBuriedCount(MOON_STONE.buriedCount) }, // v1.161: 12月は、地形の月の石が、多い
    kit: { createGeometry: createCrescentGeometry, colors: MOON_STONE.colors, glowStops: MOON_STONE.glowStops },
    pickLandingSpot: (px, pz) => pickStarLandingSpot({
      rng: Math.random, playableRadius: PLAYABLE_RADIUS, player: { x: px, z: pz },
      obstacles: collisionObstacles, riverInfo: (x, z) => distanceToRiver(x, z, riverSamplesForAvoid), waterEdge: getWaterEdgeDistance,
      heightAt: terrainHeightAt, climbBump: getClimbBump,
      extraReject: (x, z) => Math.hypot(x - campX, z - campZ) < iglooOuterRadiusPlanned + 4,
    }),
    hooks: {
      onCollected(info) { // ホットバー優先で、空いている枠へ入る
        inventory.add('moon_stone', 1); debugLog.log('moon.collected', { id: info && info.id });
        // v1.160: 回収の演出(光・音)。地形に埋まっていた石は、掘り起こした感じに、強め。演出の失敗で、回収が止まらないようにする
        try {
          if (info && Number.isFinite(info.x) && Number.isFinite(info.z)) {
            const gy = Math.max(terrainHeightAt(info.x, info.z), 0) + (snowNow() || 0), strong = !!info.buried;
            moonFx.burst(info.x, gy, info.z, { strong });
            const bl = starBells();
            if (bl) { const rel = sfxRelative(info.x, gy + 0.4, info.z); bl.setListenerRelativePosition(rel.x, rel.y, rel.z); bl.playMoonCollect(strong); }
          }
        } catch (e) { console.warn('[moon fx]', e); }
      },
      onFallStart(info) { debugLog.log('moon.fall', { id: info && info.id }); },
      onLanded(info) { debugLog.log('moon.landed', { id: info && info.id }); rollMoonStoneNotice(info); }, // v1.79: 雪だるまが、落ちた音に気づくことがある
      onTaken(info) { debugLog.log('moon.taken', { id: info && info.id }); }, // v1.79: 見守りの雪だるまが拾った(ポーチへ入れるのは、拾う側)
      onExpired(info) { debugLog.log('moon.expired', { id: info && info.id }); },
    },
  });
  // 地形に埋まっている月の石(ワールドのシードで場所が決まる)
  const moonBuried = [];
  {
    const mrng = makeRng(((worldGen ? deriveSeed(worldGen.seed, 'moonstones') : 31337) ^ 0x4d6f6f6e) >>> 0 || 1);
    for (let k = 0; k < moonBuriedCount(MOON_STONE.buriedCount); k++) { // v1.161: 12月は、多い
      const spot = pickStarLandingSpot({
        rng: mrng, playableRadius: PLAYABLE_RADIUS, player: { x: campX, z: campZ },
        obstacles: collisionObstacles, riverInfo: (x, z) => distanceToRiver(x, z, riverSamplesForAvoid), waterEdge: getWaterEdgeDistance,
        heightAt: terrainHeightAt, climbBump: getClimbBump,
        extraReject: (x, z) => Math.hypot(x - campX, z - campZ) < iglooOuterRadiusPlanned + 4 || moonBuried.some((m) => Math.hypot(m.x - x, m.z - z) < 14),
      });
      if (spot) moonBuried.push({ x: spot.x, z: spot.z, id: moonStones.plantBuried(spot.x, spot.z) });
    }
  }


  // ================================================================
  // v1.54 E3: 見守りの雪だるまが拾える物(汎用の登録簿)とポーチ
  // ================================================================
  // 世界の物を種類ごとの特別なAIで扱わず、collectibles.js のデータと提供元で扱う。
  // 新しい物(カセット・缶など)は、COLLECTIBLE_KINDS に1件と、ここに提供元を足すだけで拾えるようになる。
  function removeLogFromWorld(l) {
    l.collected = true; l.mesh.visible = false;
    logObstacles.remove(l); logAvoidObstacles.remove(l); logSystem.remove(l);
    const i = fallenLogs.indexOf(l); if (i >= 0) fallenLogs.splice(i, 1);
    scene.remove(l.mesh);
  }
  const collectRegistry = createCollectibleRegistry({ kinds: COLLECTIBLE_KINDS });
  const pouch = createPouch({ inventory, capacity: SNOWMAN_COLLECT.pouchCapacity }); // 持ち物の入れ物は既存のインベントリ。ここは拾った数の帳簿
  collectRegistry.registerProvider('star', {
    list: (x, z, r) => fallingStars.getLanded().filter((st) => Math.hypot(st.spotX - x, st.spotZ - z) <= r).map((st) => ({ id: st.id, x: st.spotX, z: st.spotZ, y: st.y })),
    take: (cand) => fallingStars.take(cand.id),
  });
  collectRegistry.registerProvider('twig', {
    list: (x, z, r) => {
      const out = []; const types = COLLECTIBLE_KINDS.twig.woodTypes;
      for (let i = 0; i < fallenLogs.length; i++) {
        const l = fallenLogs[i];
        if (l.collected || !types.includes(l.type) || !(l.physics && l.physics.physicsState === 'static') || shardSystem.isLocked(l)) continue; // v1.69: 据え付けた倒木は拾わない
        const lx = l.mesh.position.x, lz = l.mesh.position.z;
        if (Math.hypot(lx - x, lz - z) <= r) out.push({ id: l.mesh.uuid, x: lx, z: lz, ref: l });
      }
      return out;
    },
    take: (cand) => { const l = cand.ref; if (!l || l.collected) return false; removeLogFromWorld(l); return true; },
  });

  // ================================================================
  // v1.79: 落とし物。地形のあちこちに、小枝・おもちゃ・拾えるサイズの丸太が、ときどき落ちてくる(間隔・数は config.js の DROPS)。
  //   見守りの雪だるまは、落ちた音に気づいて向かう(45m以内・2〜8秒後・50%)か、近くを通りかかって見つけて、拾いに行く。
  //   月の石も、拾うようになった(星と同じく遠くまで気づく)。歩行中の自分も、近づいて拾える。保存はしない。
  // ================================================================
  const dropNotice = { pending: false, timer: 0, kind: null, id: null };
  const dropInterest = { active: false, kind: null, id: null };
  function rollDropNotice(kind, id, x, z) { // 落ちた音に気づく(気づいても、向かわないことがある=確率)
    const L = DROPS.landNotice;
    if (!wanderActive || emoteBrain.isBusy() || dropNotice.pending || dropInterest.active || starNotice.pending || starInterest.active) return;
    const g = playerSnowman.group.position;
    if (Math.hypot(x - g.x, z - g.z) > L.range || Math.random() >= L.probability) return;
    if (!reachableCandidate({ x, z }, bridgeAvailable())) { activityLog.event('drop.unreachable', { ck: kind, x, z }); return; } // 川の向こう側で、渡れない: 気にしない
    Object.assign(dropNotice, { pending: true, timer: L.delaySec[0] + Math.random() * (L.delaySec[1] - L.delaySec[0]), kind, id });
    activityLog.event('drop.notice', { ck: kind, x, z, dist: +Math.hypot(x - g.x, z - g.z).toFixed(1) });
  }
  function rollMoonStoneNotice(info) {
    const st = info && moonStones.getLanded().find((m) => m.id === info.id);
    if (st) rollDropNotice('moon_stone', st.id, st.spotX, st.spotZ);
  }
  /** 気づいた落とし物を、拾う候補にする(もう無ければ null)。 */
  function dropCandidate(kind, id) {
    if (kind === 'moon_stone') { const m = moonStones.getLanded().find((q) => q.id === id); return m ? { kind, id, x: m.spotX, z: m.spotZ, y: m.y } : null; }
    const it = dropField.get(id);
    return it && it.state === 'landed' ? { kind: it.collectKind, id: it.id, x: it.x, z: it.z, y: it.baseY } : null;
  }
  function updateDropNotice(delta) {
    if (!dropNotice.pending) return;
    if (!wanderActive) { dropNotice.pending = false; return; }
    dropNotice.timer -= delta;
    if (dropNotice.timer > 0) return;
    dropNotice.pending = false;
    if (emoteBrain.isBusy() || pouch.isFull() || !dropCandidate(dropNotice.kind, dropNotice.id)) { // 寝ている・満杯・もう無い: 気づかなかったことに
      activityLog.event('drop.ignored', { ck: dropNotice.kind, reason: emoteBrain.isBusy() ? 'busy' : pouch.isFull() ? 'pouch-full' : 'gone' });
      return;
    }
    activityLog.event('drop.interest', { ck: dropNotice.kind });
    Object.assign(dropInterest, { active: true, kind: dropNotice.kind, id: dropNotice.id });
    if (wander.waiting) wander.waitTimer = Math.min(wander.waitTimer, 0.8 + Math.random() * 1.8); // 気づいた様子で、ほどなく歩き出す
  }
  const dropField = createDropField({
    scene, terrainHeightAt, snowDepth: snowNow,
    pickSpot: (key, others) => {
      const g = playerSnowman.group.position;
      const homeSide = riverSide(snowmanHomeX, snowmanHomeZ), allowAcross = Math.random() < DROPS.acrossRiverProb; // 基本は、雪だるまが渡れる側(ホーム側)に
      return pickDropSpot({
        accept: (x, z) => (allowAcross || riverSide(x, z) === homeSide) && ![...houses].some((h) => Math.hypot(x - h.x, z - h.z) < placeRadiusOf(h.itemId) + 2.5), // v1.200: 建築の上や中には落とさない
        rng: Math.random, playableRadius: PLAYABLE_RADIUS, home: { x: snowmanHomeX, z: snowmanHomeZ }, camp: { x: campX, z: campZ },
        player: { x: g.x, z: g.z }, others, obstacles: collisionObstacles,
        riverInfo: (x, z) => distanceToRiver(x, z, riverSamplesForAvoid), waterEdge: getWaterEdgeDistance,
        heightAt: terrainHeightAt, climbBump: getClimbBump,
      });
    },
    hooks: {
      baseCount: (k) => (k === 'big_rock' ? rockClusters.filter((r) => !r.taken && r.scale >= ROCK_COLLECT_MAX_SCALE).length : 0), // v1.196: 地形の大きな岩と合わせて12個
      onSpawn(it) { // 歩行中の自分が、近づいて拾える
        it.iid = interaction.register({
          kind: 'remnant',
          getPosition: () => ({ x: it.x, y: it.baseY + Math.max(0.1, it.height * 0.6), z: it.z }),
          radius: Math.max(0.4, it.height * 1.4),
          canInteract: () => it.state === 'landed' && inventory.canAdd(it.itemId, 1),
          ...(it.key === 'big_rock' ? { holdSec: 0.8, onHold: () => {
            if (inventory.getSelected() !== 'wood_lever') { showPlaceNotice(tr('notice.needLever')); return; }
            pryRock(scene, it.mesh, it.x, it.baseY, it.z, () => { if (inventory.canAdd('big_rock', 1) && dropField.take(it.id)) inventory.add('big_rock', 1); });
          } } : {}),
          onInteract: () => {
            if (it.key === 'big_rock') { showPlaceNotice(tr('notice.needLever')); return; }
            if (it.state !== 'landed' || !inventory.canAdd(it.itemId, 1)) return;
            const ref = { x: it.x, y: it.baseY, z: it.z };
            if (dropField.take(it.id)) { inventory.add(it.itemId, 1); const s = sfx(); if (s) s.itemPickup(it.itemId, sfxRelative(ref.x, ref.y + 0.2, ref.z)); }
          },
        });
        debugLog.log('drop.spawn', { id: it.id, x: +it.x.toFixed(1), z: +it.z.toFixed(1) });
        activityLog.event('drop.spawn', { key: it.key, x: it.x, z: it.z, edge: +edgeAt(it.x, it.z).toFixed(1) });
      },
      onLanded(it) {
        const s = sfx(); if (s) s.itemPlace(it.itemId, sfxRelative(it.x, it.baseY + 0.1, it.z)); // ぽとん(材質ごとの音)
        activityLog.event('drop.landed', { key: it.key, x: it.x, z: it.z });
        if (it.key !== 'big_rock') rollDropNotice(it.collectKind, it.id, it.x, it.z);
      },
      onTaken(it) { debugLog.log('drop.taken', { id: it.id }); },
      onRemoved(it, reason) { if (it.iid != null) interaction.unregister(it.iid); activityLog.event('drop.removed', { key: it.key, reason, x: it.x, z: it.z }); },
    },
  });
  for (const key of Object.keys(DROPS.kinds)) {
    if (DROPS.kinds[key].needsTool) continue; // v1.196: 道具が要る物は、雪だるまは自分では拾わない
    const ck = DROPS.kinds[key].collectKind;
    collectRegistry.registerProvider(ck, {
      list: (x, z, r) => dropField.list(ck, x, z, r),
      take: (cand) => dropField.take(cand.id),
    });
  }
  collectRegistry.registerProvider('moon_stone', { // v1.79: 月の石も、拾うようになった
    // 降ってきた月の石だけ(地形に埋まっている石は、歩行中の自分が見つけて拾う楽しみとして、雪だるまは拾わない)
    list: (x, z, r) => moonStones.getLanded().filter((st) => !st.buried && Math.hypot(st.spotX - x, st.spotZ - z) <= r).map((st) => ({ id: st.id, x: st.spotX, z: st.spotZ, y: st.y })),
    take: (cand) => moonStones.take(cand.id),
  });

  // ================================================================
  // v1.55 E5: 人の痕跡(カセット・空き缶・色鉛筆・小さなおもちゃ・大きな機械)。説明はしない。
  // 世界のシードから置き場所を決める(同じ世界なら同じ場所)。土や雪に半分埋まり、傾いて、色あせている。
  // ================================================================
  const remnantSeed = (worldGen ? worldGen.seed : 12345) >>> 0;
  const campClear = Math.max(9, (typeof iglooOuterRadiusPlanned === 'number' ? iglooOuterRadiusPlanned : 4) + 5); // キャンプの近くには置かない
  const remnantPlans = planRemnants({
    seed: remnantSeed,
    forceSeason: !!options.forceHalloween, // 確認用: 期間外でもジャック・オー・ランタンを地表に出す(?halloween=1)
    radius: PLAYABLE_RADIUS * 0.92,
    trees: coniferTrees,
    riverDistance: (x, z) => { const n = nearestRiverPoint(x, z, riverSamplesForAvoid); return Math.hypot(x - n.x, z - n.z) - getWaterEdgeDistance(n.width); },
    isFree: (x, z) => {
      if (Number.isFinite(getWaterSurfaceAt(x, z, terrainHeightAt))) return false;
      if (Math.hypot(x - campX, z - campZ) < campClear) return false;
      const h = terrainHeightAt(x, z);
      if (Math.abs(terrainHeightAt(x + 1.2, z) - h) > 0.7 || Math.abs(terrainHeightAt(x, z + 1.2) - h) > 0.7) return false; // 急な斜面には置かない
      for (const o of collisionObstacles) if (Math.hypot(x - o.x, z - o.z) < o.radius + 1.2) return false;
      return true;
    },
  });
  const remnantField = createRemnantField({ scene, plans: remnantPlans, terrainHeightAt, defs: REMNANT_DEFS });
  for (const defId of Object.keys(REMNANT_DEFS)) {
    const kindId = REMNANT_DEFS[defId].kind;
    collectRegistry.registerProvider(kindId, {
      list: (x, z, r) => remnantField.list(kindId, x, z, r),
      take: (cand) => remnantField.take(cand.id),
    });
  }
  // ================================================================
  // v1.39 フェーズ1: 視線中心の「狙う」仕組み(常時表示のクロスヘアは出さない)
  // ================================================================
  const interaction = createInteractionSystem({ THREE, reach: INTERACTION.reach });
  scene.add(interaction.highlightObject);

  for (const t of coniferTrees) {
    // 木は動かないので、てっぺんの高さは登録時に1度だけ計算しておく(毎フレーム計算しない)。
    const topY = computeTreeTop(t.mesh).y;
    const midY = (topY + terrainHeightAt(t.x, t.z)) / 2;
    interaction.register({
      kind: 'conifer',
      getPosition: () => ({ x: t.x, y: midY, z: t.z }),
      radius: t.scale * 1.3,
      // v1.160: 飾れる物(星・星のかけら・月の石・月のかけら)を手に持っていて、近い時は「飾れる」。何も持たずにいて、飾りが付いた木に近い時は「揺らせる」。
      canInteract: () => {
        const sel = inventory.getSelected(), px = playerSnowman.group.position.x, pz = playerSnowman.group.position.z;
        if (isDecorKind(sel)) return inventory.count(sel) >= 1 && treeDecor.findTarget(px, pz, sel) === t;
        if (!sel) return treeDecor.findShakeTarget(px, pz) === t;
        return false;
      },
      onInteract: () => {
        const sel = inventory.getSelected();
        if (isDecorKind(sel)) { placeStarOnNearbyTree(sel); return; }
        if (!sel) { const px = playerSnowman.group.position.x, pz = playerSnowman.group.position.z, tr2 = treeDecor.findShakeTarget(px, pz); if (tr2 && treeDecor.shake(tr2)) { const b = starBells(); if (b) b.playRing(); } }
      },
    });
  }
  // --- v1.46: 軽量物理(cannon-es)と編集(観察)モード ---
  // 世界は基本的に静的。編集モードで持ち上げて離した倒木だけが、局所的に動的になり、
  // 落ちて転がって止まったら静的に戻る。何も起きていない時は物理のコストはゼロ。
  const physics = createPhysics({ groundHeightAt: snowGroundAt }); // v1.56-H4: 雪が積もっている間、丸太は雪面に落ちる
  // v1.49: 世界の静的コライダー(木・岩・テント・焚き火)を登録。登録しただけでは物理世界に入らず、
  // 動的な丸太の近くにある間だけ入る(何も動いていない時のコストはゼロのまま)。
  for (const c of worldColliders) physics.addStaticCollider(c);
  const igloo = { id: 'igloo', kind: 'cylinder', x: campX, z: campZ, y: campY + iglooOuterRadius * 0.45, radius: iglooOuterRadius * 0.9, height: iglooOuterRadius * 0.9 };
  onCampPhysicsModeChange = (isIgloo) => {
    if (isIgloo) { physics.removeStaticCollider('tent'); physics.addStaticCollider(igloo); }
    else { physics.removeStaticCollider('igloo'); }
  };
  if (campCollisionIsIgloo) onCampPhysicsModeChange(true);
  const logSystem = createFallenLogSystem({ fallenLogs, physics, burialCandidates, groundAt: snowGroundAt, onSettled: (log) => onLogSettled(log) });
  // v1.69: 星のかけら(倒木をくっつける)・月のかけら(組んだ物を浮かせる)。貼れるのは、編集モードでつかんでいる倒木だけ。
  let shardPanelDirty = true;
  // v1.69: デバッグログ。かけら・接着・浮遊・月の石の出来事を記録して、設定画面かパネルのボタンから、JSONで書き出せる。
  const debugLog = createDebugLog({ version: APP.version });
  const shardSystem = createShardSystem({ fallenLogs, physics, logSystem, groundAt: snowGroundAt, log: debugLog.log, onChange: () => { shardPanelDirty = true; } });
  // 塊(接着した丸太)が動き出した/止まった時
  physics.on('woke', (r) => { if (r.group) debugLog.log('phys.group.woke', { leader: r.id, members: r.group.ids.length }); });
  physics.on('settled', (r) => { if (r.group && r.id === r.group.leaderId) debugLog.log('phys.group.settled', { leader: r.id, members: r.group.ids.length, y: +r.position.y.toFixed(3), reason: r.settleReason || '' }); });
  // ================================================================
  // v1.56-H4: 倒木と積雪。
  //  ・隠れる条件: 雪の深さが「丸太の上面の、その場所の地面からの高さ」を超えた時(川にかけた丸太は河床から高い所にあるので、
  //    その位置のまま計算する=雪が深くならないと消えない)
  //  ・雪に埋もれた丸太も、編集モードで選べる(青い輪郭が見える)。つかむと雪面の上へ掘り出される
  //  ・雪の上に置いた丸太は、雪が溶けると、その分だけ一緒に下がって地面に着く(雪が増えても持ち上がらない)
  // ================================================================
  function burialOf(log) { return burialCandidates.find((b) => b.mesh === log.mesh) || null; }
  function refreshLogBury(log) {
    const c = burialOf(log); if (!c || !log.physics) return;
    c.log = log;
    const r = log.physics;
    c.heightM = logBuryHeight(r.position, r.quaternion, log.length, log.radius, terrainHeightAt);
  }
  function onLogSettled(log) {
    shardSystem.tryWeld(log); // v1.69: 星のかけらを持つ倒木どうしが触れて止まったら、くっつく(v1.71: 既定ではOFF。接着は接着モードで)
    refreshLogBury(log);
    const r = log.physics, sn = snowNow();
    // 雪に支えられて止まった(一番低い所が雪面にほぼ着いている)なら、雪の深さを覚える。他の丸太や岩の上に乗っている場合は覚えない
    if (sn > 0 && logMinClearance(r.position, r.quaternion, log.length, log.radius, snowGroundAt) <= 0.12) log.snowRest = sn;
    else log.snowRest = 0;
  }
  for (const log of fallenLogs) refreshLogBury(log);
  snowFollowers.push((sn) => {
    for (const log of fallenLogs) {
      if (log.collected || !log.snowRest || !log.physics || log.physics.physicsState !== 'static') continue;
      if (shardSystem.isLocked(log)) continue; // v1.69: 接着した塊・浮いている物は、雪が溶けても、位置を変えない(剛体の相対姿勢を保つ)
      if (sn >= log.snowRest - 0.003) continue; // 雪が増えた/変わらない: 丸太は動かない(増えたら埋もれる)
      log.physics.position.y -= log.snowRest - sn; // 雪が溶けた分だけ、一緒に下がる
      log.snowRest = sn;
      logSystem.syncPose(log);
      refreshLogBury(log);
    }
  });
  // ================================================================
  // v1.56-H3: 丸太の音。物理の衝突通知(相手・強さ・位置)を、sfx.jsの音に変える。
  //  ・相手: 地面/丸太/岩・焚き火/立ち木の幹/テント・かまくら/チェスト で音色が変わる
  //  ・丸太の大きさ(長さと太さ)で、音の高さと響きの長さが変わる(大きい=低く長い、小さい=高く短い)
  //  ・離したのに衝突の通知が無かった時(ごく低い所から置いた時など)は、そっと置いた音を補う
  //  ・川に落ちた時(水面を下へ越えた瞬間)は、ドボン+しぶき+泡。水中の川底への当たりは鳴らさない
  // ================================================================
  const logById = (id) => fallenLogs.find((l) => l.physicsId === id) || null;
  function colliderSurface(cid) {
    const id = String(cid || '');
    if (id.startsWith('tree')) return 'tree';
    if (id.startsWith('chest')) return 'chest';
    if (id === 'igloo' || String(id).startsWith('tent')) return 'tent';
    return 'rock'; // 岩・焚き火の石
  }
  const pendingLogPlace = new Map(); // physicsId -> 離した時刻
  const logWasInWater = new Map();   // physicsId -> 水に入っているか(前フレーム)
  physics.on('released', (rec) => { pendingLogPlace.set(rec.id, clock.elapsedTime); });
  physics.on('held', (rec) => { pendingLogPlace.delete(rec.id); logWasInWater.delete(rec.id); });
  physics.on('impact', (ev) => {
    pendingLogPlace.delete(ev.id);
    const s = sfx(); if (!s) return;
    const log = logById(ev.id); if (!log) return;
    if (Number.isFinite(dryWaterSurfaceAt(ev.position.x, ev.position.z))) return; // 水の中の川底への当たり(着水の音で足りる)
    const surface = ev.surface === 'collider' ? colliderSurface(ev.colliderId) : ev.surface;
    const other = ev.otherId ? logById(ev.otherId) : null;
    s.logImpact({
      surface, speed: ev.speed, length: log.length, radius: log.radius,
      otherLength: other ? other.length : undefined, otherRadius: other ? other.radius : undefined,
    }, sfxRelative(ev.position.x, ev.position.y, ev.position.z));
  });
  function updateLogSounds() {
    const s = sfx();
    if (physics.isIdle() && !pendingLogPlace.size) { if (logWasInWater.size) logWasInWater.clear(); return; }
    for (const rec of physics.all()) {
      if (rec.physicsState !== 'dynamic') { logWasInWater.delete(rec.id); continue; }
      const log = logById(rec.id); if (!log) continue;
      const surfY = dryWaterSurfaceAt(rec.position.x, rec.position.z);
      const nowIn = Number.isFinite(surfY) && (rec.position.y - (log.radius || 0.15)) <= surfY;
      const prev = logWasInWater.get(rec.id);
      logWasInWater.set(rec.id, nowIn);
      if (prev === false && nowIn && s) { // 水面を下へ越えた瞬間 = 着水
        const v = physics.velocityOf(rec.id);
        const speed = v ? Math.hypot(v.x, v.y, v.z) : 1;
        s.logSplash({ speed, length: log.length, radius: log.radius }, sfxRelative(rec.position.x, surfY, rec.position.z));
      }
    }
    for (const [id, t0] of [...pendingLogPlace]) {
      if (clock.elapsedTime - t0 < 0.4) continue;
      const v = physics.velocityOf(id);
      if (v && Math.hypot(v.x, v.y, v.z) > 1.2) continue; // まだ落下中(高い所から落とした)。着地の衝突を待つ
      pendingLogPlace.delete(id);
      const log = logById(id); const rec = physics.get(id);
      if (!s || !log || !rec || Number.isFinite(dryWaterSurfaceAt(rec.position.x, rec.position.z))) continue;
      s.logPlace({ length: log.length, radius: log.radius }, sfxRelative(rec.position.x, rec.position.y - (log.radius || 0.15), rec.position.z));
    }
  }
  // v1.51: 倒木を雪だるまの障害物にする(幹に沿った円の列)。静止した丸太だけ。小枝は上を歩ける。
  // v1.53 Phase E2: 通行(Traversal)の層。「その面に物理的に届くか」だけで、歩く/ジャンプ/引き上げ/届かないを決める。
  // 丸太に「橋」などの属性は無い。川の上でも、足元を丸太の表面が支えていれば歩ける(支えが無ければ水に入れない)。
  const traversal = createTraversal({
    baseGroundAt: (x, z) => { // v1.195: 建築の土台・床も足場
      let y = terrainHeightAt(x, z) + weather.getSnowDepth();
      for (const h of houses) if (h.mesh.parent) y = Math.max(y, houseGroundAt(h, x, z) + Math.min(0.14, weather.getSnowDepth() * 0.5) * 0.6);
      return y;
    },
    getLogs: () => fallenLogs.filter((l) => !l.collected && l.physics && l.physics.physicsState === 'static'),
    bumps: climbableBumps, // 小さな岩の盛り上がりも、同じ面の問い合わせで扱う
    waterSurfaceAt: dryWaterSurfaceAt, // river.jsの既存関数を再利用(二つ目の境界は作らない)。v1.56-H4: 雪が水面まで積もって川を覆った所は水ではなく地面として歩ける
    walkOverFn: isWalkOver,
    deckAt: (x, z, feetY) => { for (const h of houses) { const y = houseGroundAt(h, x, z); if (y > terrainHeightAt(x, z) + 0.05 && feetY - y > -0.8 && feetY - y < 2.5) return true; } return false; }, // v1.205: ジャンプ中も橋の上
    collision: playerSnowman.collision,
  });
  walk.setTraversalHooks({
    supportAt: (x, z, feetY, airborne) => traversal.supportAt(x, z, feetY, airborne),
    findClimb: (x, z, feetY, dx, dz) => traversal.findClimb(x, z, feetY, dx, dz),
    describeAhead: (x, z, feetY, dx, dz, maxDist) => traversal.describeAhead(x, z, feetY, dx, dz, maxDist), // v1.54: 自動の跳ぶ/よじ登る補助
  });
  const nonWalkVertical = createVerticalState(); // 見守り・未操作時の足元の乗り降り(ジャンプ・落下・引き上げも使う)
  const aiClimb = createClimbController();
  const traversalFailures = createTraversalFailureMemory(); // 失敗した足がかりを一定時間覚えて、同じ不可能な試みを繰り返さない
  let prevSnowX = null, prevSnowZ = null; // 水の境界のため、前フレームの安全な位置
  // 物理的な押し出し(collisionObstacles)に入れるのは、ほぼ立っている丸太だけ(面として扱えないため)。
  const logObstacles = createLogObstacleManager(collisionObstacles, (log) => traversal.isSteepLog(log));
  const logAvoidObstacles = createLogObstacleManager(avoidLogCircles, (log) => !traversal.isSteepLog(log) && traversal.needsAction(log));
  function syncLogObstacles() { for (const log of fallenLogs) { logObstacles.sync(log); logAvoidObstacles.sync(log); } }
  syncLogObstacles();
  // ================================================================
  // v1.69: かけらの持ち物。編集モードでは、持ち物(ホットバー・リュック)とチェストの中身を、まとめて使える。
  //   数は両方の合計。使う時は、持ち物から先に、足りなければチェストから取る。
  // ================================================================
  const poolCount = (id) => inventory.count(id); // v1.84: 元のチェストの廃止で、持ち物だけ(置いたチェストの中身は数えない)
  function poolTake(id, n = 1) {
    if (poolCount(id) < n) return false;
    let left = n;
    const fromInv = Math.min(left, inventory.count(id));
    if (fromInv > 0 && inventory.remove(id, fromInv)) left -= fromInv;
    return left === 0;
  }
  /** v1.71: 1つ、入れ物(持ち物→チェスト)へ戻す。入りきらなければ false。 */
  function poolGive(id) {
    if (inventory.canAdd(id, 1)) { inventory.add(id, 1); return true; }
    return false;
  }
  /** 星→星のかけら、月の石→月のかけら。入れ物(持ち物→チェスト)に入りきらなければ、元に戻す。 */
  function craftShardsFromPool(kind) {
    const recipe = getRecipe(kind === 'moon' ? 'moon_to_shards' : 'star_to_shards');
    if (!recipe || !poolTake(recipe.input.id, recipe.input.count)) { debugLog.log('craft', { kind, ok: false, reason: 'no-material' }); return false; }
    let left = recipe.output.count;
    while (left > 0 && inventory.canAdd(recipe.output.id, 1)) { inventory.add(recipe.output.id, 1); left -= 1; }
    if (left > 0) { // 入りきらない: できたぶんを戻して、材料も戻す(何も起きなかったことにする)
      debugLog.log('craft', { kind, ok: false, reason: 'storage-full' });
      const made = recipe.output.count - left;
      poolTake(recipe.output.id, made);
      inventory.add(recipe.input.id, recipe.input.count);
      return false;
    }
    shardPanelDirty = true;
    debugLog.log('craft', { kind, ok: true, pool: { star: poolCount('star'), starShard: poolCount('star_shard'), moonStone: poolCount('moon_stone'), moonShard: poolCount('moon_shard') } });
    return true;
  }
  /** v1.74: 星の松明を作る(枝1+星のかけら1。持ち物→チェストの順に取る)。できなければ、何も変えずに false。 */
  function craftStarTorchFromPool(recipeId = 'star_torch') {
    const recipe = getRecipe(recipeId);
    const inputs = recipe ? recipeInputs(recipe) : [];
    if (!recipe || !inputs.every((i) => poolCount(i.id) >= i.count)) { debugLog.log('craft', { kind: recipeId, ok: false, reason: 'no-material' }); return false; }
    for (const i of inputs) poolTake(i.id, i.count);
    const giveBack = () => { for (const i of inputs) for (let n = 0; n < i.count; n++) poolGive(i.id); };
    let made = 0;
    for (let n = 0; n < recipe.output.count; n++) { if (poolGive(recipe.output.id)) made++; else break; }
    if (made < recipe.output.count) { // 入りきらない: できたぶんを戻して、材料も戻す
      if (made > 0) poolTake(recipe.output.id, made);
      giveBack();
      debugLog.log('craft', { kind: recipeId, ok: false, reason: 'storage-full' });
      return false;
    }
    shardPanelDirty = true;
    debugLog.log('craft', { kind: recipeId, ok: true, pool: { twig: poolCount('twig'), starShard: poolCount('star_shard'), starTorch: poolCount('star_torch') } });
    return true;
  }
  const builderApi = () => ({ // v1.186: 建築(持ち物→チェストの順に出し入れする)
 // v1.186: 建築の画面(持ち物→チェストの順に出し入れする)
      count: (id) => poolCount(id), // v1.189: 建築台の中で材料を作る
      craft: (id) => { const sig = () => ['beam', 'board', 'wood_cube'].map(poolCount).join(); const before = sig(); craftRecipeFromPool(id); return sig() !== before; },
      owned: () => Object.keys(ITEM_DEFS).filter((id) => decodeBuild(id) && poolCount(id) > 0).map((id) => ({ id, count: poolCount(id) })),
  });
  let buildModeRef = null;
  /** v1.190: from の物を、to の物に入れ替える({ id: 数 })。全部入らなければ元に戻す。 */
  function swapBuild(from, to) {
    const src = Object.entries(from);
    if (!Object.keys(to).every((id) => isKnownItem(id)) || src.some(([id, n]) => poolCount(id) < n)) return false;
    for (const [id, n] of src) poolTake(id, n);
    const made = [];
    for (const [id, n] of Object.entries(to)) for (let i = 0; i < n; i++) {
      if (!poolGive(id)) { for (const m of made) poolTake(m, 1); for (const [back, k] of src) for (let j = 0; j < k; j++) poolGive(back); return false; }
      made.push(id);
    }
    shardPanelDirty = true;
    return true;
  }
  /** v1.81: 作業台・持ち物の画面のクラフト(レシピ id で指定)。持ち物→チェストの順に材料を取り、入りきらなければ元に戻す。 */
  const craftRecipeFromPool = (recipeId) => craftStarTorchFromPool(recipeId);
  /** v1.81: 作業台で作れる物の一覧(画面に出す用)。v1.164: station で、持ち物の画面の分も同じ形で返す。 */
  function getTableCrafts(station = 'table') {
    return RECIPES.filter((r) => r.station === station).map((r) => ({
      id: r.id, name: r.name, output: { ...r.output },
      inputs: recipeInputs(r).map((i) => ({ id: i.id, count: i.count, have: poolCount(i.id) })),
      canCraft: recipeInputs(r).every((i) => poolCount(i.id) >= i.count),
    }));
  }
  const heldLog = () => { const h = editMode._internals && editMode._internals.getHeld ? editMode._internals.getHeld() : null; return h || null; };
  function attachShardToHeld(kind) {
    const res = attachShardToHeldInner(kind);
    if (!res.ok) debugLog.log('shard.attach.denied', { kind, reason: res.reason });
    return res;
  }
  function attachShardToHeldInner(kind) {
    const log = heldLog();
    if (!log) return { ok: false, reason: 'not-held' };
    if (kind === 'moon') {
      if (!shardSystem.canAttachMoon(log)) return { ok: false, reason: 'structure-has-moon' };
      if (!poolTake('moon_shard', 1)) return { ok: false, reason: 'no-shard' };
      shardSystem.attachMoon(log); return { ok: true };
    }
    if (!shardSystem.canAttachStar(log)) return { ok: false, reason: 'already-has-star' };
    if (!poolTake('star_shard', 1)) return { ok: false, reason: 'no-shard' };
    shardSystem.attachStar(log); return { ok: true };
  }
  /** v1.71: つかんでいる丸太(や塊)から、星のかけら/月のかけらを外して、持ち物へ戻す。 */
  function detachShardFromHeld(kind) {
    const log = heldLog();
    if (!log) return { ok: false, reason: 'not-held' };
    if (glueTool.isActive()) return { ok: false, reason: 'glue-active' };
    const id = kind === 'moon' ? 'moon_shard' : 'star_shard';
    if (kind === 'moon' ? !shardSystem.info(log).structureHasMoon : !log.starShard) return { ok: false, reason: kind === 'moon' ? 'no-moon' : 'no-star' };
    if (!poolGive(id)) return { ok: false, reason: 'storage-full' };
    const res = kind === 'moon' ? shardSystem.removeMoon(log) : shardSystem.removeStar(log);
    if (!res.ok) { poolTake(id, 1); return res; } // 外せなかった: 戻したぶんを取り消す
    if (res.droppedHeld) editMode.forgetHeld(); // 塊をほどいたので、つかんでいる状態は終わる(物理は、外した部分を落として止める)
    debugLog.log('shard.detach.done', { kind, ...res });
    return res;
  }
  function shardPanelState() {
    const log = heldLog(), info = log ? shardSystem.info(log) : null;
    const glueState = glueTool.getState();
    return {
      glue: glueState,
      canDetachStar: !!log && !!(info && info.hasStar) && !glueState.active,
      canDetachMoon: !!log && !!(info && info.structureHasMoon) && !glueState.active,
      editing: editMode.isEnabled(),
      star: poolCount('star'), starShard: poolCount('star_shard'), moonStone: poolCount('moon_stone'), moonShard: poolCount('moon_shard'),
      twig: poolCount('twig'), starTorch: poolCount('star_torch'), canCraftStarTorch: poolCount('twig') >= 1 && poolCount('star_shard') >= 1, // v1.74
      log: poolCount('log'), canCraftStarTorchLog: poolCount('log') >= 1 && poolCount('star_shard') >= 1, // v1.75: 丸太から
      held: !!log, heldHasStar: !!(info && info.hasStar), heldGroupSize: info ? info.groupSize : 0,
      structureHasMoon: !!(info && info.structureHasMoon),
      canAttachStar: !!log && shardSystem.canAttachStar(log) && poolCount('star_shard') > 0,
      canAttachMoon: !!log && shardSystem.canAttachMoon(log) && poolCount('moon_shard') > 0,
    };
  }
  // デバッグログの「その時点の状態」。書き出す時に1回だけ作る(毎フレームの負荷なし)。
  debugLog.setSnapshot(() => {
    const groups = [], seen = new Set();
    for (const l of fallenLogs) {
      const ids = physics.groupOf(l.physicsId);
      if (!ids || seen.has(ids[0])) continue;
      ids.forEach((id) => seen.add(id));
      groups.push({ members: ids.map((id) => { const r = physics.get(id); return { id, state: r.physicsState, y: +r.position.y.toFixed(3), len: +r.length.toFixed(2), star: !!(logSystem.logOfPhysicsId(id) || {}).starShard, moon: !!(logSystem.logOfPhysicsId(id) || {}).moonShard }; }), floating: shardSystem.floating(l) });
    }
    return {
      seed: worldGen ? worldGen.seed : null,
      editing: editMode.isEnabled(),
      panel: shardPanelState(),
      pool: { star: poolCount('star'), starShard: poolCount('star_shard'), moonStone: poolCount('moon_stone'), moonShard: poolCount('moon_shard') },
      shardCounts: shardSystem.count(),
      shardsSaved: shardSystem.serialize(),
      joints: shardSystem.joints(),
      groups,
      physics: physics.stats(),
      moon: { buried: moonBuried.map((m) => ({ id: m.id, x: +m.x.toFixed(1), z: +m.z.toFixed(1), present: moonStones.getLanded().some((s) => s.id === m.id) })), landedNow: moonStones.getLanded().length, config: { intervalSec: MOON_STONE.intervalSec, buriedCount: MOON_STONE.buriedCount } },
      hour: gameHour, weather: weather.getWeather ? weather.getWeather() : undefined,
    };
  });
  // キー: 編集モードで丸太をつかんでいる間に、F=星のかけらを貼る / M=月のかけらを貼る
  window.addEventListener('keydown', (e) => {
    if (!editMode.isEnabled() || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyF') attachShardToHeld('star');
    else if (e.code === 'KeyM') attachShardToHeld('moon');
  });

  const editMode = createEditMode({
    camera, domElement: renderer.domElement, orbitControls, scene, logSystem, terrainHeightAt: snowGroundAt, // v1.56-H4: 雪の上に置ける
    bounds: TERRAIN_SIZE / 2, // 編集者は地形の端まで見て回れる(丸太を置けるのもこの範囲)
    clampXZ: (x, z) => { const d = Math.hypot(x, z); return d > PLAYABLE_RADIUS ? { x: x * PLAYABLE_RADIUS / d, z: z * PLAYABLE_RADIUS / d } : { x, z }; },
    getFocus: () => ({ x: playerSnowman.group.position.x, y: playerSnowman.group.position.y + 0.8, z: playerSnowman.group.position.z }),
    onChange: (st) => { if (options.onEditModeChange) options.onEditModeChange(st); },
  });
  // v1.71: 接着モード。編集モードでつかんだ丸太を、位置と角度を決めて、ほかの丸太へ接着する。接着点(金色の輪)から、再編集・外すができる。
  const glueTool = createGlueTool({
    scene, domElement: renderer.domElement, editMode, logSystem, physics, shardSystem, groundAt: snowGroundAt,
    onChange: () => { shardPanelDirty = true; }, log: debugLog.log,
  });
  // v1.56-H4: 雪に埋もれて見えなくなった倒木は、編集モードの間だけ青い輪郭(雪を透かして見える)で場所を示す。
  // 狙って選べば、つかんだ瞬間に雪面の上へ掘り出される(fallen-log-system.grab)。
  const buriedGhostMat = new THREE.MeshBasicMaterial({ color: 0x9bd0ff, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false });
  const buriedGhosts = new Map();
  function updateBuriedLogGhosts() {
    const on = editMode.isEnabled();
    if (!on && buriedGhosts.size === 0) return;
    for (const log of fallenLogs) {
      const hidden = on && !log.collected && !log.mesh.visible;
      let g = buriedGhosts.get(log);
      if (!hidden) { if (g && g.visible) g.visible = false; continue; }
      if (!g) {
        g = log.mesh.clone(true);
        g.traverse((o) => { if (o.isMesh) { o.material = buriedGhostMat; o.castShadow = false; o.receiveShadow = false; } o.visible = true; o.renderOrder = 996; });
        scene.add(g); buriedGhosts.set(log, g);
      }
      g.visible = true;
      g.position.copy(log.mesh.position); g.quaternion.copy(log.mesh.quaternion); g.scale.copy(log.mesh.scale);
    }
  }
  // v1.162: 拾えそうな大きさの物は、拾える。丸太(中・短・細い)は「丸太」1つ。枝は「小枝」(小枝・小さな枝=1、中くらいの枝=2、大きな枝=3)。大きな幹・倒木は、これまでどおり、拾えない。
  const BRANCH_TWIGS = { twig: 1, small_branch: 1, medium_branch: 2, large_branch: 3 };
  for (const log of fallenLogs) {
    const give = log.pickable ? { id: 'log', n: 1 } : (BRANCH_TWIGS[log.type] ? { id: 'twig', n: BRANCH_TWIGS[log.type] } : null);
    if (!give) continue;
    // v1.41 フェーズ4: 倒木を拾えるようにする(枝としてポーチへ)。
    // 拾ったあとは、その倒木のオブジェクト自体をシーンから取り除く(二重に拾えないように
    // interaction登録もこの時点で外す)。
    const logId = interaction.register({
      kind: 'log',
      getPosition: () => ({ x: log.x, y: Math.max(terrainHeightAt(log.x, log.z), log.mesh && log.mesh.position ? log.mesh.position.y : 0) + Math.max(0.15, log.radius * 1.5), z: log.z }),
      radius: Math.max(0.5, Math.min(1.8, log.length * 0.45)),
      canInteract: () => !log.collected && !shardSystem.isLocked(log) && inventory.canAdd(give.id, give.n), // 持ち物が一杯なら拾えない(倒木は残る)。v1.69: かけらを持つ/接着した倒木は、世界に据え付けられた物なので拾えない
      onInteract: () => {
        if (log.collected || shardSystem.isLocked(log) || !inventory.canAdd(give.id, give.n)) return;
        log.collected = true;
        scene.remove(log.mesh);
        interaction.unregister(logId);
        logSystem.remove(log); // 物理からも外す
        logObstacles.remove(log); logAvoidObstacles.remove(log); // v1.51: 障害物からも外す
        inventory.add(give.id, give.n); // v1.43: 倒木1本 → 丸太×1。v1.162: 枝は、小枝
        const gs = window.SoundEngine && window.SoundEngine.GatherSounds;
        if (audioOn && gs) {
          const px = playerSnowman.group.position.x, pz = playerSnowman.group.position.z;
          const r = listenerRelative(log.x, camera.position.y, log.z); // v1.102(高さは、聞き手と同じ)
          gs.setListenerRelativePosition(r.x, r.y, r.z);
          gs.playPickupBranch();
        }
      },
    });
  }
  // v1.86: 小さな岩は、長押し(0.8秒)で回収できる。岩は丸ごと消えて、小石が1〜3個出る。大きな岩は、これまでどおり狙えるだけ。
  //   岩が消えたら、見た目・登れる盛り上がり・物理の当たり判定・雪に埋もれる対象から、すべて外す(岩の番号は変えない=保存・復元のため)。
  function removeRock(idx) {
    const rock = rockClusters[idx];
    if (!rock || rock.taken) return false;
    rock.taken = true;
    scene.remove(rock.mesh);
    interaction.unregister(rock.iid);
    physics.removeStaticCollider('rock-' + idx);
    const bi = climbableBumps.findIndex((b) => b.x === rock.x && b.z === rock.z); if (bi >= 0) climbableBumps.splice(bi, 1);
    const ui = burialCandidates.findIndex((b) => b.mesh === rock.mesh); if (ui >= 0) burialCandidates.splice(ui, 1);
    const ri = riverRockClusters.findIndex((b) => b.x === rock.x && b.z === rock.z); if (ri >= 0) riverRockClusters.splice(ri, 1);
    return true;
  }
  function collectRock(idx) {
    const rock = rockClusters[idx];
    if (!rock || rock.taken) return;
    const n = pebblesFromRock(rock.scale);
    if (!inventory.canAdd('stone', n)) { showPlaceNotice(tr('notice.bagFull')); return; }
    const s = sfx(); if (s) s.itemPickup('stone', sfxRelative(rock.x, terrainHeightAt(rock.x, rock.z) + 0.2, rock.z));
    removeRock(idx);
    for (let k = 0; k < n; k++) inventory.add('stone', 1);
    debugLog.log('rock.collected', { index: idx, pebbles: n });
  }
  rockClusters.forEach((rock, idx) => {
    const small = rock.scale < ROCK_COLLECT_MAX_SCALE;
    rock.iid = interaction.register({
      kind: 'rock',
      getPosition: () => ({ x: rock.x, y: terrainHeightAt(rock.x, rock.z) + rock.scale * 0.5, z: rock.z }),
      radius: rock.scale * 1.1,
      canInteract: () => !rock.taken && rock.mesh.visible, // 雪に埋もれて見えない岩は、回収できない
      ...(small ? { onHold: () => collectRock(idx), holdSec: 0.8 } : { holdSec: 0.8, onHold: () => { // v1.196: テコ棒で起こす
        if (inventory.getSelected() !== 'wood_lever') { showPlaceNotice(tr('notice.needLever')); return; }
        if (!inventory.canAdd('big_rock', 1)) { showPlaceNotice(tr('notice.bagFull')); return; }
        rock.prying = true;
        pryRock(scene, rock.mesh, rock.x, terrainHeightAt(rock.x, rock.z) + weather.getSnowDepth(), rock.z, () => { rock.prying = false; if (inventory.canAdd('big_rock', 1) && removeRock(idx)) inventory.add('big_rock', 1); });
      } }),
    });
  });
  // 歩行モード: 小さな物は、狙って拾える(大きな物は、狙えるだけで拾えない)
  function registerRemnantInteraction(it) {
    const kind = COLLECTIBLE_KINDS[it.kind];
    const isSmall = kind && kind.itemId; // v1.103: レコードプレーヤー(大きなもの)も、プレイヤーは拾える。雪だるまは、小さなものだけ集める(isCollectible)
    const iid = interaction.register({
      kind: 'remnant',
      getPosition: () => ({ x: it.x, y: (it.followSnow ? it.root.position.y : terrainHeightAt(it.x, it.z)) + Math.max(0.1, it.height * 0.6), z: it.z }),
      radius: Math.max(0.35, it.height * 1.3),
      canInteract: () => !it.collected && !!isSmall && inventory.canAdd(kind.itemId, 1),
      onInteract: () => {
        if (it.collected || !isSmall || !inventory.canAdd(kind.itemId, 1)) return;
        if (remnantField.take(it.id)) { inventory.add(kind.itemId, 1); interaction.unregister(iid); if (it.kind === 'jack_o_lantern' && options.onFurnitureCollected) { try { options.onFurnitureCollected('lampPumpkin'); } catch (e) { /* 続ける */ } } } // v1.150: ジャック・オー・ランタンは、家具リストにも入る
      },
    });
  }
  for (const it of remnantField.items) registerRemnantInteraction(it);
  snowFollowers.push((sn) => remnantField.updateSnow(sn)); // v1.56-H4: ジャック・オー・ランタンは雪面に乗る
  let debugRemnantSeq = 0;
  /** 確認用: ジャック・オー・ランタンを、雪だるまの近くの地面に落とす(拾える・見守りも拾う)。 */
  function debugDropLanterns(n = 3) {
    const cx = playerSnowman.group.position.x, cz = playerSnowman.group.position.z, yaw = playerSnowman.group.rotation.y;
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = yaw + (i - (n - 1) / 2) * 0.7, r = 2.2 + (i % 2) * 0.8;
      const x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
      if (Number.isFinite(getWaterSurfaceAt(x, z, terrainHeightAt))) continue;
      const it = remnantField.add({ id: `remnant-jack_o_lantern-dbg${++debugRemnantSeq}`, defId: 'jack_o_lantern', kind: 'jack_o_lantern', x, z, buried: 0.05, tilt: 0.1, yaw: Math.random() * 6.28, seed: 1 });
      if (it) { registerRemnantInteraction(it); out.push(it.id); }
    }
    return out;
  }

  // ================================================================
  // v1.56: 装備スロット(頭・胴・手・足)・ジャック・オー・ランタンの光・地面に置く
  // ================================================================
  const equipment = createEquipment();
  equipment.attachTo(inventory); // 持ち物の画面の左上に出る。持ち物と同じ操作で出し入れできる
  const LANTERN_LIGHT_SLOTS = 8; // 同時に本物の光を出せる数(ランタン・星の松明の共通。多いと重くなるので、重い端末では減らす)
  const lanternLights = createLanternLightPool(scene, LANTERN_LIGHT_SLOTS); // PointLightは最大 LANTERN_LIGHT_SLOTS 個(カメラに近い順。v1.74: 3→4、v1.75: 4→8)
  const LANTERN_PLACED = { intensity: 5.4, distance: 15, color: 0xffa640 }; // 焚き火(強さ3.4・範囲10)より明るい
  const LANTERN_WORN = { intensity: 4.4, distance: 12, color: 0xffa640 }; // v1.74: 光の枠は色を持ち越すので、どの光にも色を指定する
  const placedItems = []; // 地面に置かれた物 {id,itemId,x,z,mesh,iid}。見守りの雪だるまは拾わない(登録簿の提供元に入れない)
  let placedSeq = 0;
  /** 置いた物の高さ: 雪が無ければ地面の上、積もっていれば雪面の上(少し埋まる)。雪が増減すれば、雪面に追従する。 */
  function placedItemY(it) {
    const base = terrainHeightAt(it.x, it.z), sn = snowNow();
    return sn > 0 ? base + sn - it.snowSink + it.restLift : base + it.restLift;
  }
  snowFollowers.push(() => { for (const it of placedItems) it.mesh.position.y = placedItemY(it); });
  // --- v1.56-H3: 置く物どうし・置く物と世界の物が、重ならない ---
  // 通り抜けられない物の円(木・岩・テント・かまくら・焚き火・立っている倒木)に、チェストは四角い箱なので角まで含む外接円を足す。
  // すでに地面にある物(置かれた物・人の痕跡)も避ける。水の中と、遊べる範囲の外にも置かない。
  // 重なる位置を狙った時は、いちばん近い空き位置へ自動でずらす(上限内に空きが無ければ置けない=null)。
  const ITEM_PLACE_RADIUS = 0.28;
  // v1.56-H6: 地面に置いた/落ちているジャック・オー・ランタンは、雪だるまの頭と同じ大きさ(頭の半径=本体0.5×0.72=0.36m)。
  //   以前は半径0.2m(置いた物)・約0.21m(落ちている物)で、頭に被る大きさと比べて小さかった。
  const LANTERN_GROUND_RADIUS = 0.36;
  const LANTERN_REST_LIFT = LANTERN_GROUND_RADIUS * 0.86;   // 中心の高さ(平たい形なので半径の0.86倍。底が地面に着く)
  const LANTERN_SNOW_SINK = LANTERN_REST_LIFT - 0.09;        // 雪面に置いた時は、中心が雪面の+0.09m(底の約7割が雪に埋まる)
  // v1.81: 置くと草を潰し、歩いて通り抜けられない大きな物(作業台。チェストは次の段階で足す)
  const SOLID_PLACED = {
    build_table: { footprint: 0.9, press: 0.9, build: createBuildTableMesh, width: 1.9, depth: 1.0, slope: 'max', maxRise: 0.6, lookY: 0.7, grab: 0.9 }, // v1.188
    crafting_table: { footprint: CRAFTING_TABLE.footprint, press: CRAFTING_TABLE.pressRadius, build: createCraftingTableMesh, width: CRAFTING_TABLE.width, depth: CRAFTING_TABLE.depth, slope: 'max', maxRise: 0.6, lookY: 0.5, grab: 0.7 },
    // v1.83: 置けるチェスト(基地のチェストと同じ見た目・27スロット)。斜面では、いちばん低い角に合わせて、高い側は地面に少し埋める。
    // v1.87: 置ける焚き火(組んだ薪と石の輪。火は、まだ消えている)。石の輪は、斜面で高い側を地面に埋める。
    // v1.92: 置けるテント。ゆるやかな斜面でも置ける(高い側を地面に埋める)。物理(丸太が屋根に載る)の当たり判定つき。
    // v1.95: 置ける雪のかまくら(入口つきのドーム。入口の隙間から中に入れる)。雪のない時期は、約1分で溶けて消える。
    igloo: { footprint: 3.9, press: 3.5, isIgloo: true, noCircle: true, width: 6.0, depth: 6.0, slope: 'min', maxRise: 1.0, lookY: 0.9, grab: 3.2 },
    tent: { footprint: 2.4, press: 2.5, build: () => createTent(1.5), width: 3.3, depth: 3.45, slope: 'min', maxRise: 0.9, lookY: 0.7, grab: 1.9, collider: true },
    campfire: { footprint: 0.7, press: 0.78, isFire: true, width: 1.0, depth: 1.0, slope: 'min', maxRise: 0.6, lookY: 0.25, grab: 0.8 },
    chest: { footprint: 0.58, press: 0.68, isChest: true, width: 0.95, depth: 0.6, slope: 'min', maxRise: 0.6, lookY: 0.3, grab: 0.75 },
    dollhouse: { footprint: 1.2, press: 1.25, isDollhouse: true, width: DOLLHOUSE.width + 0.2, depth: DOLLHOUSE.depth + 0.45, slope: 'max', maxRise: 0.6, lookY: 0.6, grab: 1.4 }, // v1.128/129: ドールハウス(前面=扉の開け閉め・屋根=模様替えの画面・長押し=拾う)
  };
  Object.setPrototypeOf(SOLID_PLACED, new Proxy({}, { get: (_, id) => (typeof id === 'string' ? houseDef(id) : undefined) })); // v1.194
  // v1.81: 長押しの進みを、画面の中心に小さな輪で見せる(拾うまでの約0.6秒)
  let holdRingEl = null;
  function updateHoldRing(p) {
    if (typeof document === 'undefined') return;
    if (p <= 0) { if (holdRingEl) holdRingEl.style.display = 'none'; return; }
    if (!holdRingEl) {
      holdRingEl = document.createElement('div');
      holdRingEl.style.cssText = 'position:fixed;left:50%;top:50%;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;z-index:60;pointer-events:none;-webkit-mask:radial-gradient(circle,transparent 15px,#000 16px);mask:radial-gradient(circle,transparent 15px,#000 16px)';
      document.body.appendChild(holdRingEl);
    }
    holdRingEl.style.display = 'block';
    holdRingEl.style.background = `conic-gradient(rgba(255,243,196,.92) ${Math.round(p * 360)}deg, rgba(255,255,255,.18) 0)`;
  }
  let placeNoticeEl = null, placeNoticeTimer = 0;
  function showPlaceNotice(text) {
    if (typeof document === 'undefined') return;
    if (!placeNoticeEl) {
      placeNoticeEl = document.createElement('div');
      placeNoticeEl.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);padding:8px 16px;border-radius:10px;background:rgba(20,24,34,.78);color:#fff;font-size:14px;z-index:60;pointer-events:none;transition:opacity .3s';
      document.body.appendChild(placeNoticeEl);
    }
    placeNoticeEl.textContent = text; placeNoticeEl.style.opacity = '1';
    clearTimeout(placeNoticeTimer);
    placeNoticeTimer = setTimeout(() => { placeNoticeEl.style.opacity = '0'; }, 2400);
  }
  const placeRadiusOf = (itemId) => (itemId === 'jack_o_lantern' ? LANTERN_GROUND_RADIUS + 0.06 : itemId === 'star_torch' ? STAR_TORCH.footprint : SOLID_PLACED[itemId] ? SOLID_PLACED[itemId].footprint : ITEM_PLACE_RADIUS); // 重なり判定の円の大きさ
  function placementObstacles() { return collisionObstacles; }
  function placedFootprints() {
    const out = placedItems.map((it) => ({ x: it.x, z: it.z, radius: placeRadiusOf(it.itemId) }));
    for (const it of remnantField.items) if (!it.collected) out.push({ x: it.x, z: it.z, radius: it.kind === 'jack_o_lantern' ? placeRadiusOf('jack_o_lantern') : 0.25 });
    return out;
  }
  function resolvePlacement(x, z, radius = ITEM_PLACE_RADIUS) {
    return findFreePlacement({
      x, z, radius,
      obstacles: placementObstacles(), placed: placedFootprints(),
      isBlocked: (px, pz) => Number.isFinite(dryWaterSurfaceAt(px, pz)) || Math.hypot(px, pz) > PLAYABLE_RADIUS, // v1.56-H4: 雪が川を覆っていれば、その上にも置ける
    });
  }
  function addPlacedItem(itemId, x, z, yaw = 0, opts = {}) {
    if (!opts.exact) { const spot = resolvePlacement(x, z, placeRadiusOf(itemId)); if (!spot) return null; x = spot.x; z = spot.z; }
    let mesh;
    // v1.56-H4: restLift=地面に置いた時の高さ、snowSink=雪面に置いた時に雪へ埋まる量。雪が積もっていれば雪面の上に乗る(少し埋まる)
    const isLantern = itemId === 'jack_o_lantern';
    let slopeLift = 0, placedChest = null, placedFire = null, placedIgloo = null, placedDollhouse = null;
    const restLift0 = isLantern ? LANTERN_REST_LIFT : 0.01, snowSink0 = isLantern ? LANTERN_SNOW_SINK : 0.07;
    if (isLantern) { mesh = createJackOLanternMesh(LANTERN_GROUND_RADIUS); mesh.position.set(x, terrainHeightAt(x, z) + LANTERN_REST_LIFT, z); mesh.rotation.y = yaw; }
    else if (SOLID_PLACED[itemId]) { // v1.81/83: 作業台・チェスト。四隅の高さに合わせて置く(作業台は脚が地面の下まで伸びる。チェストは高い側を埋める)
      const sd = SOLID_PLACED[itemId];
      if (sd.isChest) {
        placedChest = createBaseChest({ scale: 1.0 });
        placedChest.setSoundHooks({
          onOpen: () => { const s2 = sfx(); if (s2) s2.chestOpen(sfxRelative(x, terrainHeightAt(x, z) + 0.4, z)); },
          onClose: () => { const s2 = sfx(); if (s2) s2.chestClose(sfxRelative(x, terrainHeightAt(x, z) + 0.4, z)); },
        });
        mesh = placedChest.group;
      } else if (sd.isIgloo) {
        placedIgloo = createIgloo(IGLOO_SCALE);
        const lights = []; placedIgloo.group.traverse((o) => { if (o.isPointLight) lights.push(o); });
        for (const l of lights) l.parent.remove(l); // 蝋燭の光は、光の枠(lanternEmitters)で分け合う
        mesh = placedIgloo.group;
      } else if (sd.isDollhouse) { // v1.128: ドールハウス。屋根の開け閉めで、チェストと同じ音
        placedDollhouse = createDollhouse();
        placedDollhouse.setSoundHooks({
          onOpen: () => { const s2 = sfx(); if (s2) s2.chestOpen(sfxRelative(x, terrainHeightAt(x, z) + 0.8, z)); },
          onClose: () => { const s2 = sfx(); if (s2) s2.chestClose(sfxRelative(x, terrainHeightAt(x, z) + 0.8, z)); },
        });
        placedDollhouse.setGlow(true); // v1.129: 置くと、窓が光り、まわりを、少し照らす
        mesh = placedDollhouse.group;
      } else if (sd.isFire) {
        placedFire = createCampfire(1.0, { lit: false, withLight: false });
        mesh = placedFire.group;
      } else mesh = sd.build();
      mesh.rotation.y = yaw;
      const cx = Math.cos(yaw), sx = Math.sin(yaw), hw = sd.width / 2, hd = sd.depth / 2;
      const hc = terrainHeightAt(x, z);
      let hPick = hc;
      // v1.134: ドールハウスは、足もとの、いちばん高い所に合わせる(雪面は、地形に沿って積もるので、低い所に合わせると、高い側の雪面が、家の床より上に出て、My Room の中に、雪が入ってしまった)。低い側は、土台の基礎で、埋める。四隅だけでなく、5×5 の格子で見る(間の盛り上がりも)
      const footPts = [[hw, hd], [-hw, hd], [hw, -hd], [-hw, -hd]];
      if (sd.isDollhouse) for (let gi = -2; gi <= 2; gi++) for (let gj = -2; gj <= 2; gj++) if (Math.abs(gi) < 2 || Math.abs(gj) < 2) footPts.push([hw * gi / 2, hd * gj / 2]);
      for (const [lx, lz] of footPts) {
        const hh = terrainHeightAt(x + lx * cx + lz * sx, z - lx * sx + lz * cx);
        hPick = sd.slope === 'min' ? Math.min(hPick, hh) : Math.max(hPick, hh);
      }
      slopeLift = hPick - hc;
      mesh.position.set(x, hPick + 0.01, z);
    }
    else if (itemId === 'star_torch') { mesh = createStarTorchMesh(); mesh.position.set(x, terrainHeightAt(x, z) + 0.01, z); mesh.rotation.y = yaw; } // v1.74: 地面に真っすぐ立てる
    else {
      const held = buildHeldItem(itemId); if (!held) return null;
      mesh = new THREE.Group(); held.scale.setScalar(1.6); mesh.add(held); mesh.position.set(x, terrainHeightAt(x, z) + 0.01, z); mesh.rotation.y = yaw;
    }
    scene.add(mesh);
    const restLift = restLift0 + slopeLift, snowSink = snowSink0; // v1.83: 雪の中でも、斜面のぶんの持ち上げ(slopeLift)が消えないよう、snowSinkには足さない
    const it = { id: `placed-${++placedSeq}`, itemId, x, z, mesh, iid: null, restLift, snowSink, pressId: 0, obstacle: null };
    const solid = SOLID_PLACED[itemId];
    if (placedIgloo) { // v1.95: 溶け具合と、入口の隙間つきの当たり判定(柱の輪)
      it.igloo = placedIgloo; it.melt = Math.max(0, Math.min(1, (opts && opts.melt) || 0));
      const dir = new THREE.Vector3(Math.sin(mesh.rotation.y), 0, Math.cos(mesh.rotation.y));
      it.obstacles = buildIglooPostObstacles(x, z, placedIgloo.outerRadius, dir, placedIgloo.doorwayHalfAngle);
      for (const o of it.obstacles) collisionObstacles.push(o);
      it.colliderId = 'placed-' + it.id;
      physics.addStaticCollider({ id: it.colliderId, kind: 'cylinder', x, z, y: mesh.position.y + placedIgloo.outerRadius * 0.45, radius: placedIgloo.outerRadius * 0.9, height: placedIgloo.outerRadius * 0.9 });
      mesh.scale.setScalar(iglooScale(it.melt));
      if (!iglooIsSolid(it.melt)) dropIglooCollision(it);
    }
    if (placedFire) { it.fire = placedFire; placedFires.push(placedFire); if (opts && opts.lit) placedFire.setLit(true); } // v1.87/88: 保存した火の状態を戻す
    if (opts && opts.stone) it.stone = opts.stone; // v1.196
    if (itemId === 'build_table') it.work = (opts && opts.work) || {}; // v1.191: 建築台の収納
    if (placedChest) { // v1.83: 置いたチェストの中身(保存したものがあれば戻す)
      it.chest = placedChest; placedChests.push(placedChest);
      if (opts && opts.chest) placedChest.restore(opts.chest);
    }
    if (placedDollhouse) { it.dollhouse = placedDollhouse; placedDollhouses.push(placedDollhouse); } // v1.128
    if (solid && solid.house) { // v1.194: 壁は通れない・土台の上は歩ける
      const feet = baseSpots(solid.house, x, z, mesh.rotation.y); if (feet.length) mesh.position.y = Math.max(...feet.map((b) => terrainHeightAt(b.x, b.z))) + 0.02; // v1.203: 高さは土台の地面に合わせる
      it.obstacles = houseColliders(solid.house, x, z, mesh.rotation.y);
      for (const o of it.obstacles) { o.y0 += mesh.position.y; o.y1 += mesh.position.y; }
      for (const o of it.obstacles) collisionObstacles.push(o);
      houses.add(it);
    }
    if (solid && solid.collider) { // v1.92: テントの物理コライダー(断面五角形の角柱。屋根の傾斜に丸太が載る/滑り落ちる)
      it.colliderId = 'placed-' + it.id;
      physics.addStaticCollider({ id: it.colliderId, kind: 'prism', x, z, y: mesh.position.y, halfWidth: 1.1 * 1.5, wallH: 1.35 * 1.5 * 0.34, apexH: 1.35 * 1.5, halfLength: 2.3 * 1.5 / 2, yaw: mesh.rotation.y });
    }
    if (solid) {
      it.pressId = solid.house ? null : pressField.add(x, z, solid.press); // v1.198: 建築は、草を倒さず隠す                 // 下の草がペシャンコになる
      if (!solid.noCircle) { // かまくらは、入口の隙間つきの柱の輪(上で登録)
        it.obstacle = { x, z, radius: solid.footprint * 0.9 };           // 歩いて通り抜けられない
        collisionObstacles.push(it.obstacle);
      }
    }
    mesh.position.y = placedItemY(it);
    const pickUp = () => {
      if (it.chest && it.chest.storage.total() > 0) { showPlaceNotice(tr('notice.chestNotEmpty')); return; } // 中身があるチェストは、拾えない(中身が消えないように)
      if (it.work && (it.work.draft || (it.work.works || []).length || Object.values(it.work.stock || {}).some((n) => n > 0))) { showPlaceNotice(tr('notice.tableNotEmpty')); return; }
      if (!inventory.canAdd(it.itemId, 1)) { if (solid) showPlaceNotice(tr('notice.bagFull')); return; }
      const s = sfx(); if (s) s.itemPickup(it.itemId, sfxRelative(it.x, terrainHeightAt(it.x, it.z) + 0.2, it.z));
      if (it.stone && !inventory.canAdd('stone_block', it.stone)) { showPlaceNotice(tr('notice.bagFull')); return; }
      removePlacedItem(it); inventory.add(it.itemId, 1); if (it.stone) inventory.add('stone_block', it.stone);
    };
    // v1.81/83: 作業台・チェストは、タップ=画面を開く / 長押し(0.6秒)=拾う。画面が使えない時は、従来どおりタップで拾う。
    const tableUi = !!(solid && it.itemId === 'crafting_table' && options.onTableUi);
    const chestUi = !!(it.chest && options.onChestUi);
    const buildUi = it.itemId === 'build_table' && !!options.onBuildUi; // v1.188
    const fireItem = !!it.fire; // v1.87/88: 焚き火は、タップで着火・消火、長押しで拾う
    const tentItem = it.itemId === 'tent' || it.itemId === 'igloo' || (!!it.dollhouse && !options.onDollhouseUi); // v1.92/95: テント・かまくらは、長押しで、たたんで拾う(タップでは、何も起きない)。ドールハウスも、画面が使えない時は、同じ
    const dollUi = !!(it.dollhouse && options.onDollhouseUi); // v1.128: ドールハウスは、タップ=屋根が開いて、模様替えの画面 / 長押し(0.6秒)=拾う
    if (dollUi) {
      // v1.129: ドールハウスは、クリックできる所が2つ。前面(扉の開け閉め。開くと、中の My Room が見える)と、屋根(模様替えの画面。扉が開いていれば、閉まってから、屋根が開く)。長押しは、どちらも、拾う。
      const zonePos = (zone) => () => { const l = it.dollhouse.zones[zone], yaw = it.mesh.rotation.y, c = Math.cos(yaw), sn = Math.sin(yaw); return { x: it.mesh.position.x + l.x * c + l.z * sn, y: it.mesh.position.y + l.y, z: it.mesh.position.z - l.x * sn + l.z * c }; };
      const armedAt = performance.now() + 700, armed = () => performance.now() >= armedAt; // 置いたクリックで、扉が、開いたり、屋根が、開いたりしないように、置いた直後は、反応しない
      it.iid = interaction.register({ kind: 'placed', zone: 'front', owner: it.dollhouse, getPosition: zonePos('front'), radius: 0.6, canInteract: () => armed(), onInteract: () => { if (armed()) it.dollhouse.toggleFront(); }, onHold: pickUp, holdSec: 0.6 });
      it.iid2 = interaction.register({ kind: 'placed', zone: 'roof', owner: it.dollhouse, getPosition: zonePos('roof'), radius: 0.55, canInteract: () => armed(), onInteract: () => { if (!armed()) return; it.dollhouse.requestEdit(() => { if (options.onDollhouseUi() === false) showPlaceNotice(tr('notice.dollhouseUnavailable')); }); }, onHold: pickUp, holdSec: 0.6 });
    } else it.iid = interaction.register({
      kind: 'placed',
      getPosition: () => { const d = doorNear(it); return d ? { x: d.x, y: it.mesh.position.y + d.y, z: d.z } : (() => ({ x: it.x, y: it.mesh.position.y + (it.itemId === 'star_torch' ? 0.6 : solid ? solid.lookY : 0.2), z: it.z }))(); }, // v1.202: ドアのそばでは、ドアを狙う
      get radius() { return doorNear(it) ? 1.5 : solid ? solid.grab : 0.45; },
      noHighlight: !!(SOLID_PLACED[it.itemId] && SOLID_PLACED[it.itemId].house), canInteract: () => ((buildUi || tableUi || chestUi || fireItem || tentItem) ? true : inventory.canAdd(it.itemId, 1)),
      onInteract: () => { if (houses.has(it)) { // ドアの近くだけ開閉。回収は長押し
        if (doorNear(it)) { it.doorOpen = !it.doorOpen; it.mesh.userData.setDoors(it.doorOpen); playUi(it.doorOpen ? 'door' : 'doorClose'); }
        return;
      } if (buildUi) options.onBuildUi({ x: it.x, y: it.mesh.position.y, z: it.z, work: it.work }); else if (tableUi) options.onTableUi(); else if (chestUi) { uiChest = it.chest; options.onChestUi(); } else if (fireItem) useFire(it); else if (!tentItem) pickUp(); },
      ...((buildUi || tableUi || chestUi || fireItem || tentItem || (SOLID_PLACED[it.itemId] && SOLID_PLACED[it.itemId].house)) ? { onHold: pickUp, holdSec: 0.6 } : {}),
    });
    placedItems.push(it);
    if (!opts.silent) { const s = sfx(); if (s) s.itemPlace(itemId, sfxRelative(x, terrainHeightAt(x, z) + 0.1, z)); }
    return it;
  }
  function removePlacedItem(it) {
    const i = placedItems.indexOf(it); if (i >= 0) placedItems.splice(i, 1);
    interaction.unregister(it.iid); if (it.iid2 != null) interaction.unregister(it.iid2); scene.remove(it.mesh); // v1.129: ドールハウスは、クリックできる所が2つ
    if (it.colliderId) physics.removeStaticCollider(it.colliderId); // v1.92
    if (it.obstacles) { for (const o of it.obstacles) { const k4 = collisionObstacles.indexOf(o); if (k4 >= 0) collisionObstacles.splice(k4, 1); } it.obstacles = null; } // v1.95
    if (it.fire) { const k3 = placedFires.indexOf(it.fire); if (k3 >= 0) placedFires.splice(k3, 1); } // v1.87
    if (it.chest) { const k2 = placedChests.indexOf(it.chest); if (k2 >= 0) placedChests.splice(k2, 1); it.chest.dispose(); } // v1.83
    if (it.dollhouse) { const k5 = placedDollhouses.indexOf(it.dollhouse); if (k5 >= 0) placedDollhouses.splice(k5, 1); it.dollhouse.dispose(); } // v1.128
    if (it.pressId) pressField.release(it.pressId, clock.elapsedTime); // v1.81: 拾うと、草は10秒かけて立ち上がる
    if (it.obstacle) { const k = collisionObstacles.indexOf(it.obstacle); if (k >= 0) collisionObstacles.splice(k, 1); }
  }
  /** 手に持っている物を1個、足元の前に置く。置けたら置いた物の情報、置けなければnull。 */
  const _aimDir = new THREE.Vector3();
  /** 画面の中心(視線)の先で、最初に地面にぶつかる点。届く範囲(雪だるまから5m以内)になければnull。 */
  function aimGroundPoint() {
    camera.getWorldDirection(_aimDir);
    const o = camera.position;
    for (let t = 0.4; t <= 14; t += 0.1) {
      const x = o.x + _aimDir.x * t, y = o.y + _aimDir.y * t, z = o.z + _aimDir.z * t;
      if (y <= terrainHeightAt(x, z) + weather.getSnowDepth()) {
        const d = Math.hypot(x - playerSnowman.group.position.x, z - playerSnowman.group.position.z);
        return d <= 5 && d >= 0.6 ? { x, z } : null;
      }
    }
    return null;
  }
  /** aim=true(右クリック)なら、狙った地面に置く(マイクラのように)。狙えなければ、足元の前に置く。 */
  /** v1.91: いま手に持っている物を、置けるか(スマホの「置く」ボタンを出すかどうか)。 */
  function canPlaceHeld() {
    if (mode !== 'walk' || emoteBrain.isBusy() || emoteState.wheelOpen) return false;
    const id = inventory.getSelected();
    if (id === 'snowball') return false; // v1.94: 雪玉は、置かずに投げる
    const def = id && getItemDef(id);
    return !!(def && !(def.category === 'placeable' && !SOLID_PLACED[id]) && buildHeldItem(id));
  }
  function placeHeldItem(aim = false) {
    if (mode === 'walk' && !emoteBrain.isBusy() && !emoteState.wheelOpen && isFireTorch(inventory.getSelected())) { placeHeldFireTorch(); return null; } // v1.104: 炎の松明を、地面に置く
    if (mode === 'walk' && !emoteBrain.isBusy() && !emoteState.wheelOpen && inventory.getSelected() === 'midi_keyboard') { placeMusicStation(); return null; } // v1.104: MIDIキーボードは、3Dの楽器として設置する
    if (mode === 'walk' && !emoteBrain.isBusy() && !emoteState.wheelOpen && inventory.getSelected() === 'snowball') { throwSnowball(); return null; } // v1.94: Q・右クリックでも、雪玉は投げる
    if (!canPlaceHeld()) return null; // v1.73/v1.91
    const id = inventory.getSelected();
    const yaw = playerSnowman.group.rotation.y;
    const target = aim ? aimGroundPoint() : null;
    const reach = placeAhead(inventory.getSelected()); // v1.203: 橋は、手前の端が足元に来るように
    const px = target ? target.x : playerSnowman.group.position.x + Math.sin(yaw) * reach;
    const pz = target ? target.z : playerSnowman.group.position.z + Math.cos(yaw) * reach;
    const solidDef = SOLID_PLACED[id];
    const yawPlace = solidDef ? yaw + Math.PI : yaw; // 作業台の正面は、置いた人のほうを向く
    // v1.90: 枠(設置面の表示)と同じ判定。置く場所を勝手にずらさず、枠が緑の所にだけ置く(赤い所では置けない)
    const ev = evaluateHeld(id, px, pz);
    if (!ev.ok) { showPlaceNotice(tr('notice.place.' + ev.reason)); return null; }
    const need = solidDef && solidDef.house ? stoneFor(solidDef.house) : 0; // v1.196: 建築の土台の石材
    if (need && inventory.count('stone_block') < need) { showPlaceNotice(tr('notice.needStone', { n: inventory.count('stone_block'), need })); return null; }
    if (!inventory.remove(id, 1)) return null;
    if (need) { inventory.remove('stone_block', need); playUi('build'); } // v1.202: 建てる音
    return addPlacedItem(id, px, pz, yawPlace, { exact: true, stone: need });
  }
  /** v1.90: 手に持った物を、(x,z)に置けるか(水・世界の外・重なり・お花畑・傾き)。枠の色と、置く操作の、両方で使う。 */
  function evaluateHeld(id, x, z) {
    const solid = SOLID_PLACED[id];
    if (solid && solid.house && Math.hypot(x, z) + placeRadiusOf(id) > PLAYABLE_RADIUS) return { ok: false, reason: 'blocked', rise: 0 }; // v1.195: 歩ける範囲からはみ出さない
    if (solid && solid.house && solid.house.some((p) => stoneFor([p]) === 1)) { // v1.203: 土台のマスだけが、乾いた地面にあればよい(橋は川をまたげる)
      const bad = baseSpots(solid.house, x, z, playerSnowman.group.rotation.y + Math.PI).some((b) => Math.hypot(b.x, b.z) > PLAYABLE_RADIUS || traversal.isWaterBlocked(b.x, b.z, null) || collisionObstacles.some((o) => Math.hypot(o.x - b.x, o.z - b.z) < o.radius + 0.9));
      return { ok: !bad, reason: bad ? 'blocked' : '', rise: 0 };
    }
    return evaluatePlacement({
      x, z, radius: placeRadiusOf(id),
      obstacles: placementObstacles(), placed: placedFootprints(),
      isBlocked: (px, pz) => Number.isFinite(dryWaterSurfaceAt(px, pz)) || Math.hypot(px, pz) > PLAYABLE_RADIUS, // 雪が川を覆っていれば、その上にも置ける
      onFlowers: solid && poppyField && poppyField.group.visible ? (px, pz, r) => poppyField.isOnFlowers(px, pz, r) : null, // 雪で花が埋まっている間は、置ける
      heightAt: terrainHeightAt, maxRise: solid && solid.maxRise ? solid.maxRise : Infinity,
    });
  }
  // --- v1.90: 設置面の表示。置ける物を持っている間、置く場所に「必要な範囲」の枠を出す(緑=置ける / 赤=置けない) ---
  const placementGuide = createPlacementGuide(scene);
  function guideItemId() {
    const id = inventory.getSelected();
    const def = id && getItemDef(id);
    if (!def) return null;
    if (!(SOLID_PLACED[id] || id === 'star_torch' || id === 'jack_o_lantern' || def.category === 'placeable')) return null; // 小さな素材には出さない
    return buildHeldItem(id) ? id : null;
  }
  function updatePlacementGuide() {
    const id = (mode === 'walk' && !inventoryOpen && !emoteState.wheelOpen && !emoteBrain.isBusy()) ? guideItemId() : null;
    if (!id) { placementGuide.hide(); return; }
    const yaw = playerSnowman.group.rotation.y;
    const target = aimGroundPoint();
    const reach = placeAhead(inventory.getSelected()); // v1.203: 橋は、手前の端が足元に来るように
    const px = target ? target.x : playerSnowman.group.position.x + Math.sin(yaw) * reach;
    const pz = target ? target.z : playerSnowman.group.position.z + Math.cos(yaw) * reach;
    const ev = evaluateHeld(id, px, pz);
    const snow = weather.getSnowDepth();
    placementGuide.show(px, pz, placeRadiusOf(id), ev.ok, (x, z) => terrainHeightAt(x, z) + snow);
  }
  // --- v1.88: 置いた焚き火の着火・消火 ---
  //   着火: 星の松明を持って、消えている焚き火をクリック(松明は減らない)。雨の中では、つかない。
  //   消火: 手に何も持たずに、ついている焚き火をクリック。雨・雷雨・台風が続くと、ひとりでに消える。拾うと、消えた状態で持ち物に戻る。
  function setFireLit(it, on, how) {
    if (!it.fire || it.fire.isLit() === !!on) return;
    it.fire.setLit(on); it.wet = 0; it.wetLimit = 0;
    const s = sfx(); const rel = sfxRelative(it.x, it.mesh.position.y + 0.3, it.z);
    if (s) { if (on && s.fireIgnite) s.fireIgnite(rel); else if (!on && s.fireExtinguish) s.fireExtinguish(rel); }
    debugLog.log('fire.' + (on ? 'lit' : 'out'), { x: +it.x.toFixed(1), z: +it.z.toFixed(1), how });
  }
  function useFire(it) {
    const act = fireAction({ lit: it.fire.isLit(), selected: inventory.getSelected(), rain: weather.getRainIntensity() });
    if (act === 'extinguish') setFireLit(it, false, 'hand');
    else if (act === 'ignite') setFireLit(it, true, 'torch');
    else if (act === 'need-empty-hand') showPlaceNotice(tr('notice.fireEmptyHand'));
    else if (act === 'need-torch') showPlaceNotice(tr('notice.fireNeedTorch'));
    else if (act === 'rain') showPlaceNotice(tr('notice.fireRain'));
  }
  /** v1.95: 柱の輪の当たり判定と物理を外す(もう小さく溶けたかまくら) */
  function dropIglooCollision(it) {
    if (it.obstacles) { for (const o of it.obstacles) { const k = collisionObstacles.indexOf(o); if (k >= 0) collisionObstacles.splice(k, 1); } it.obstacles = null; }
    if (it.colliderId) { physics.removeStaticCollider(it.colliderId); it.colliderId = null; }
  }
  let iglooFlameT = 0;
  /** v1.95: 置いたかまくらの溶け(雪のない時期だけ)・見た目の縮小・蝋燭の炎・消える時 */
  function updatePlacedIgloos(delta) {
    const depth = weather.getSnowDepth(), snowing = weather.getWeather() === 'snow';
    iglooFlameT += delta;
    for (const it of placedItems.slice()) {
      if (!it.igloo) continue;
      const before = it.melt;
      it.melt = iglooMeltStep({ melt: it.melt, delta, depth, snowing });
      if (it.melt !== before) it.mesh.scale.setScalar(iglooScale(it.melt));
      if (it.igloo.updateFlame && it.melt < 0.9) it.igloo.updateFlame(iglooFlameT);
      if (it.obstacles && !iglooIsSolid(it.melt)) dropIglooCollision(it);
      if (it.melt >= 1) { // 溶けて消えた(アイテムも、なくなる)
        spawnSnowPuff(it.x, it.mesh.position.y + 0.3, it.z, 24, 2.4);
        removePlacedItem(it);
        showPlaceNotice(tr('notice.iglooMelted')); debugLog.log('igloo.melted', { x: +it.x.toFixed(1), z: +it.z.toFixed(1) });
      }
    }
  }
  function updatePlacedFires(delta) {
    // v1.96: 雨では、焚き火は消えない。雨の間は勢いと光が少し弱まり、止むと元に戻る。雪玉が当たると、一瞬消えかかって、すぐ戻る。
    const target = fireStrength(weather.getRainIntensity());
    for (const it of placedItems) {
      if (!it.fire) continue;
      it.rainK = (it.rainK === undefined ? target : it.rainK) + (target - (it.rainK === undefined ? target : it.rainK)) * Math.min(1, delta * 0.6);
      it.fireHitAge = (it.fireHitAge === undefined ? 99 : it.fireHitAge) + delta;
      it.fireK = it.rainK * fireDipMul(it.fireHitAge);
      it.fire.setStrength(it.fireK);
    }
  }
  const lanternEmitters = [];
  function updateLanterns(delta) {
    // 頭の装備を雪だるまの見た目へ
    const head = equipment.get('head');
    playerSnowman.setHeadCover(head === 'jack_o_lantern' ? 'jack_o_lantern' : null);
    lanternEmitters.length = 0;
    for (const it of remnantField.items) if (!it.collected && it.kind === 'jack_o_lantern') lanternEmitters.push({ x: it.x, y: it.root.position.y + it.height * 0.75, z: it.z, ...LANTERN_PLACED });
    for (const it of placedItems) if (it.itemId === 'jack_o_lantern') lanternEmitters.push({ x: it.x, y: it.mesh.position.y + LANTERN_GROUND_RADIUS * 1.15, z: it.z, ...LANTERN_PLACED });
    // v1.74: 星の松明(焚き火と同じくらいの光)。置いた数が多い時は、カメラに近い順に光の枠(4つ)を使う。光の玉・星くずの見た目は、全部に出る
    for (const it of placedItems) {
      if (it.itemId !== 'star_torch') continue;
      tickStarTorch(it.mesh, clock.elapsedTime);
      let fl = 1; // v1.96: 雪玉が当たると、軸がしなって「ぶるん」と戻り、光が少し点滅する
      if (it.sway) {
        stepSway(it.sway, delta); setStarTorchTilt(it.mesh, it.sway.ax, it.sway.az);
        it.torchAge = (it.torchAge === undefined ? 99 : it.torchAge) + delta; fl = torchFlickerMul(it.torchAge); setStarTorchFlicker(it.mesh, fl);
        if (it.torchAge > 3 && it.sway.ax === 0 && it.sway.az === 0) { it.sway = null; setStarTorchTilt(it.mesh, 0, 0); setStarTorchFlicker(it.mesh, 1); }
      }
      lanternEmitters.push({ x: it.x, y: it.mesh.position.y + STAR_TORCH.height + 0.1, z: it.z, intensity: STAR_TORCH.intensity * fl, distance: STAR_TORCH.distance, color: STAR_TORCH.color, torch: it });
    }
    // v1.95: 置いたかまくらの蝋燭も、光の枠を分け合う(溶けて小さくなるほど、弱くなる)
    for (const it of placedItems) if (it.igloo && it.melt < 0.85) lanternEmitters.push({ x: it.x + Math.sin(it.mesh.rotation.y) * 0.6, y: it.mesh.position.y + 0.7, z: it.z + Math.cos(it.mesh.rotation.y) * 0.6, intensity: 1.8 * (1 - it.melt), distance: 13, color: 0xffb066 });
    // v1.88: ついている焚き火も、光の枠を分け合う(カメラに近い順)
    for (const it of placedItems) if (it.fire && it.fire.isLit()) lanternEmitters.push({ x: it.x, y: it.mesh.position.y + 0.55, z: it.z, intensity: 3.2 * (it.fireK === undefined ? 1 : it.fireK), distance: 10 * (0.85 + 0.15 * (it.fireK === undefined ? 1 : it.fireK)), color: 0xff9a4a }); // v1.96: 雨・雪玉で弱まる
    if (head === 'jack_o_lantern') { playerSnowman.headGroup.getWorldPosition(_lanternHeadPos); lanternEmitters.push({ x: _lanternHeadPos.x, y: _lanternHeadPos.y, z: _lanternHeadPos.z, ...LANTERN_WORN }); }
    for (const f of firePlaced) lanternEmitters.push({ x: f.x, y: f.mesh.group.position.y + 0.55, z: f.z, intensity: 2.0 * (0.86 + Math.sin(clock.elapsedTime * 11 + f.x) * 0.1) * Math.min(1, f.life / 45), distance: 8, color: 0xff9a4a }); // v1.104: 置いた炎の松明(消える前に、弱まる)
    lanternLights.update(lanternEmitters, camera.position.x, camera.position.y, camera.position.z, clock.elapsedTime);
    // v1.75: 光の枠から外れた(遠い)松明にも、見た目だけの光のにじみを出す。枠をもらえた松明は、本物の光が周りを照らす
    for (const e of lanternEmitters) if (e.torch) setStarTorchFar(e.torch.mesh, !e.lit);
  }
  const _lanternHeadPos = new THREE.Vector3();
  // チェストの画面(歩行モード): 持ち物の画面に、置いたチェストのスロットを足して開く。閉じるとふたも閉じる。
  function openChestUi() { if (!uiChest) return; uiChest.open(); inventory.attachArea('chest', uiChest.storage.slots); }
  function closeChestUi() { if (inventory.hasArea('chest')) { inventory.detachArea('chest'); if (uiChest) uiChest.close(); } uiChest = null; }
  // --- v1.85: 木炭。太古の山火事でできた炭が、急な斜面のふちや川岸の地層から顔を出している。長押しで回収する。 ---
  const coalField = createCoalField({
    scene, terrainHeightAt, range: PLAYABLE_RADIUS,
    rng: makeRng(worldGen ? deriveSeed(worldGen.seed, 'coal') : 4141),
    bankDistanceAt: (x, z) => { const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid); return distance - getWaterEdgeDistance(width); },
    isBlocked: (x, z) => {
      if (Math.hypot(x, z) > PLAYABLE_RADIUS) return true;
      const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid);
      if (distance < getWaterEdgeDistance(width) + 0.25) return true; // 水の中・水際ぎりぎりは避ける(川岸は、すこし離れた所から)
      for (let i = 0; i < 2; i++) { const zone = avoidZones[i]; if (Math.hypot(x - zone.x, z - zone.z) < zone.radius + 1.5) return true; } // キャンプと大木
      for (const t of livingTreePositions) if (Math.hypot(x - t.x, z - t.z) < t.scale * 0.35 + 0.6) return true;
      for (const rk of rockClusters) if (Math.hypot(x - rk.x, z - rk.z) < rk.scale * 1.3 + 0.5) return true;
      return false;
    },
  });
  for (const cp of coalField.pieces) {
    const coalReg = {
      kind: 'coal',
      getPosition: () => ({ x: cp.x, y: cp.y + 0.12, z: cp.z }),
      radius: 0.5,
      canInteract: () => !cp.taken && !coalField.isHidden(), // 雪の下では、拾えない
      onHold: () => { // 長押しで、1個回収
        if (cp.taken) return;
        if (!inventory.canAdd('coal', 1)) { showPlaceNotice(tr('notice.bagFull')); return; }
        const s = sfx(); if (s) s.itemPickup('coal', sfxRelative(cp.x, cp.y + 0.1, cp.z));
        coalField.take(cp.index); interaction.unregister(cp.iid); inventory.add('coal', 1);
        debugLog.log('coal.collected', { index: cp.index });
      },
    };
    coalReg.onInteract = coalReg.onHold; // v1.162: 長押しだけでなく、クリックでも、拾える
    cp.iid = interaction.register(coalReg);
  }

  // --- v1.99: 銅鉱石。岩場・斜面・川辺の岩のそばに、ごく少なく落ちている。拾うだけ(木炭と一緒に、電池の材料) ---
  const copperField = createCopperOreField({
    scene, terrainHeightAt, range: PLAYABLE_RADIUS, rocks: rockClusters,
    rng: makeRng(worldGen ? deriveSeed(worldGen.seed, 'copper') : 5151),
    bankDistanceAt: (x, z) => { const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid); return distance - getWaterEdgeDistance(width); },
    isBlocked: (x, z) => {
      if (Math.hypot(x, z) > PLAYABLE_RADIUS) return true;
      const { distance, width } = distanceToRiver(x, z, riverSamplesForAvoid);
      if (distance < getWaterEdgeDistance(width) + 0.25) return true;
      for (let i = 0; i < 2; i++) { const zone = avoidZones[i]; if (Math.hypot(x - zone.x, z - zone.z) < zone.radius + 1.5) return true; }
      for (const t of livingTreePositions) if (Math.hypot(x - t.x, z - t.z) < t.scale * 0.35 + 0.6) return true;
      for (const rk of rockClusters) if (Math.hypot(x - rk.x, z - rk.z) < rk.scale * 0.9) return true; // 岩の上には置かない(そばには置く)
      for (const c of coalField.pieces) if (Math.hypot(x - c.x, z - c.z) < 1.2) return true;
      return false;
    },
  });
  for (const cp of copperField.pieces) {
    const copReg = {
      kind: 'copperOre',
      getPosition: () => ({ x: cp.x, y: cp.y + 0.12, z: cp.z }),
      radius: 0.5,
      canInteract: () => !cp.taken && !copperField.isHidden(),
      onHold: () => {
        if (cp.taken) return;
        if (!inventory.canAdd('copper_ore', 1)) { showPlaceNotice(tr('notice.bagFull')); return; }
        const s = sfx(); if (s) s.itemPickup('stone', sfxRelative(cp.x, cp.y + 0.1, cp.z));
        copperField.take(cp.index); interaction.unregister(cp.iid); inventory.add('copper_ore', 1);
        debugLog.log('copper.collected', { index: cp.index });
      },
    };
    copReg.onInteract = copReg.onHold; // v1.162: 長押しだけでなく、クリックでも、拾える
    cp.iid = interaction.register(copReg);
  }

  // v1.103: 木炭・銅鉱石・小さな石を、雪だるまが拾えるようにする(見守りモードで、チェストへ収納する。材料にもなる)
  collectRegistry.registerProvider('coal', {
    list: (x, z, r) => coalField.isHidden() ? [] : coalField.pieces.filter((p) => !p.taken && Math.hypot(p.x - x, p.z - z) <= r).map((p) => ({ id: p.index, x: p.x, z: p.z, y: p.y })),
    take: (cand) => { const cp = coalField.pieces[cand.id]; if (!cp || cp.taken) return false; coalField.take(cp.index); interaction.unregister(cp.iid); return true; },
  });
  collectRegistry.registerProvider('copper_ore', {
    list: (x, z, r) => copperField.isHidden() ? [] : copperField.pieces.filter((p) => !p.taken && Math.hypot(p.x - x, p.z - z) <= r).map((p) => ({ id: p.index, x: p.x, z: p.z, y: p.y })),
    take: (cand) => { const cp = copperField.pieces[cand.id]; if (!cp || cp.taken) return false; copperField.take(cp.index); interaction.unregister(cp.iid); return true; },
  });
  collectRegistry.registerProvider('pebble', { // 小さな岩(拾える大きさのもの)。1個で石が1〜3個
    list: (x, z, r) => { const out = []; rockClusters.forEach((rk, idx) => { if (!rk.taken && rk.scale < ROCK_COLLECT_MAX_SCALE && rk.mesh.visible && Math.hypot(rk.x - x, rk.z - z) <= r) out.push({ id: idx, x: rk.x, z: rk.z, y: terrainHeightAt(rk.x, rk.z) }); }); return out; },
    take: (cand) => { const rk = rockClusters[cand.id]; if (!rk || rk.taken) return false; const n = pebblesFromRock(rk.scale); removeRock(cand.id); for (let k = 1; k < n; k++) inventory.add('stone', 1); return true; }, // 1個は、拾う側が足す
  });

  // ================================================================
  // v1.104: 炎の松明(きまりは torch.js)
  //   松明の木(小枝・丸太から作る)を手に持って、燃えている焚き火を叩くと着火して、炎の松明になる。
  //   炎の松明は、手に持つ(左手)・地面に置ける。消耗品で、燃えている間に4段階で短くなり、最後は炎が消えて、アイテムも消える。
  //   見守りモードの雪だるまは、夜になると、ホームの広葉樹で炎の松明を作って、夜の散歩をする。夜になっても、松明は自動では持たない。朝になっても、自動では消えない。
  //   星の松明のない暗い所で寝る時は、炎の松明を持ったまま寝ず、近くに置いてから寝る。起きて動く時は、また持つ。
  // ================================================================
  const torchBurn = createTorchBurn();
  const aiTorch = { held: false, placedRef: null, stowed: false, wasSleeping: false };
  const firePlaced = []; // 地面に置いた炎の松明 { x, z, life, mesh, iid }
  const torchBaseScale = torchOnBody.group.scale.x, torchHandsBaseScale = torchOnHands.group.scale.x;
  const hasAnyFireTorch = () => TORCH_STAGES.some((id) => inventory.count(id) > 0);
  const isNightNow = () => getTimeOfDay(gameHour) === 'night';
  /** いま手に持っている炎の松明(段階のアイテム)。持っていなければ null。見守りモードでは、雪だるまが持っているかどうか。 */
  function torchHeldId() {
    if (!wanderActive) { const sel = inventory.getSelected(); return isFireTorch(sel) ? sel : null; }
    if (!aiTorch.held) return null;
    for (let i = TORCH_STAGES.length - 1; i >= 0; i--) if (inventory.count(TORCH_STAGES[i]) > 0) return TORCH_STAGES[i]; // 短い松明から、使う
    return null;
  }
  function advanceTorch(id) { // 1段階、短くなる。最後は、燃え尽きて、消える
    const nx = nextStage(id);
    if (nx) inventory.convert(id, 1, nx, 1); else { inventory.remove(id, 1, { silent: true }); showPlaceNotice(tr('torch.burnedOut')); }
    if (!hasAnyFireTorch()) aiTorch.held = false;
  }
  const groundYAt = (x, z) => terrainHeightAt(x, z) + Math.max(0, weather.getSnowDepth() - 0.05);
  function addFirePlaced(x, z, life) {
    const mesh = createTorch(1.0); const lt = mesh.group.children.find((c) => c.isLight); if (lt) mesh.group.remove(lt); // 光は、ランタンの光(lanternEmitters)で出す(光の数を増やさない)
    mesh.group.position.set(x, groundYAt(x, z), z); mesh.setLit(true); scene.add(mesh.group);
    const f = { x, z, life, mesh, iid: null };
    f.iid = interaction.register({ kind: 'fireTorch', getPosition: () => ({ x: f.x, y: f.mesh.group.position.y + 0.5, z: f.z }), radius: 0.8, canInteract: () => true, onHold: () => pickUpFireTorch(f) });
    firePlaced.push(f); return f;
  }
  function removeFirePlaced(f) {
    const i = firePlaced.indexOf(f); if (i < 0) return;
    firePlaced.splice(i, 1); scene.remove(f.mesh.group); interaction.unregister(f.iid); if (aiTorch.placedRef === f) aiTorch.placedRef = null;
  }
  function pickUpFireTorch(f) { // 長押しで拾う(残りの時間に合った、段階の松明に戻る)
    const id = stageFromLife(f.life); if (!id) { removeFirePlaced(f); return; }
    if (!inventory.canAdd(id, 1)) { showPlaceNotice(tr('notice.bagFull')); return; }
    removeFirePlaced(f); inventory.add(id, 1);
    const sf = sfx(); if (sf) sf.itemPickup('wood', sfxRelative(f.x, f.mesh.group.position.y + 0.3, f.z));
  }
  function placeHeldFireTorch() { // 右クリック: 目の前の地面に置く
    const id = inventory.getSelected(); if (!isFireTorch(id) || mode !== 'walk') return null;
    const d = new THREE.Vector3(); camera.getWorldDirection(d); d.y = 0; if (d.lengthSq() < 1e-4) d.set(0, 0, -1); d.normalize();
    const p = playerSnowman.group.position; let spot = null, reason = 'blocked';
    for (const dist of [1.3, 0.9]) { const x = p.x + d.x * dist, z = p.z + d.z * dist, ev = evaluateHeld('star_torch', x, z); if (ev.ok) { spot = { x, z }; break; } else reason = ev.reason; }
    if (!spot) { showPlaceNotice(tr('notice.place.' + reason)); return null; }
    const life = lifeOfStage(id); if (!inventory.remove(id, 1, { silent: true })) return null;
    addFirePlaced(spot.x, spot.z, life);
    const sf = sfx(); if (sf) sf.itemPickup('wood', sfxRelative(spot.x, groundYAt(spot.x, spot.z) + 0.3, spot.z));
    return true;
  }
  /** 松明の木を手に持って、燃えている焚き火を叩くと、着火して、炎の松明になる。叩けた時だけ true。 */
  function tryLightTorch() {
    if (mode !== 'walk' || inventory.getSelected() !== 'torch_wood') return false;
    const p = playerSnowman.group.position;
    const fire = placedItems.find((it) => it.fire && it.fire.isLit() && Math.hypot(it.x - p.x, it.z - p.z) < 2.8);
    if (!fire) return false; // 近くに、燃えている焚き火がなければ、ふつうの操作へ
    if (!inventory.convert('torch_wood', 1, 'torch', 1)) return false;
    fire.fireHitAge = 0; // 叩かれて、焚き火が少し揺れる
    const sf = sfx(); if (sf) sf.itemPickup('wood', sfxRelative(fire.x, fire.mesh.position.y + 0.5, fire.z));
    showPlaceNotice(tr('torch.lit'));
    return true;
  }
  function aiNearLight(x, z) { // 星の松明・燃えている焚き火・置いた炎の松明の、明かりが、近くにあるか
    for (const it of placedItems) { if (it.itemId === 'star_torch' && Math.hypot(it.x - x, it.z - z) < 14) return true; if (it.fire && it.fire.isLit() && Math.hypot(it.x - x, it.z - z) < 10) return true; }
    return firePlaced.some((f) => Math.hypot(f.x - x, f.z - z) < 8);
  }
  function updateTorches(delta) {
    const now = clock.elapsedTime, th = torchHeldId();
    if (th) { // 手に持っている間だけ、燃えて、短くなる(見た目も、短くなる)
      const k = stageScale(th); torchOnBody.group.scale.setScalar(torchBaseScale * k); torchOnHands.group.scale.setScalar(torchHandsBaseScale * k);
      if ((mode === 'walk' || wanderActive) && torchBurn.tick(delta)) advanceTorch(th);
    }
    if (wanderActive && isNightNow() && !aiTorch.held && !aiTorch.stowed && !aiTorch.placedRef && hasAnyFireTorch()) aiTorch.held = true; // 夜に、炎の松明を持っていれば、持って歩く
    for (let i = firePlaced.length - 1; i >= 0; i--) { // 置いた炎の松明: 燃えて、短くなり、最後は、消えてなくなる
      const f = firePlaced[i]; f.life -= delta; f.mesh.update(now, delta);
      if (f.life <= 0) { removeFirePlaced(f); continue; }
      f.mesh.group.scale.setScalar(Math.max(0.55, Math.min(1, 0.55 + 0.45 * (f.life / TORCH_TOTAL_SEC)))); f.mesh.group.position.y = groundYAt(f.x, f.z);
    }
    // 寝る・起きる(見守りモード)
    const sleeping = wanderActive && emoteBrain.isSleeping(), p = playerSnowman.group.position;
    if (sleeping && !aiTorch.wasSleeping && aiTorch.held) {
      const id = torchHeldId();
      if (id && isNightNow() && !aiNearLight(p.x, p.z)) { // 明かりのない、暗い場所: 近くに炎の松明を置いてから、寝る
        for (const a of [0.8, 2.4, 4.0, 5.5]) {
          const x = p.x + Math.cos(a) * 1.4, z = p.z + Math.sin(a) * 1.4;
          if (evaluateHeld('star_torch', x, z).ok && inventory.remove(id, 1, { silent: true })) { aiTorch.placedRef = addFirePlaced(x, z, lifeOfStage(id)); aiTorch.held = false; break; }
        }
      } else { aiTorch.held = false; aiTorch.stowed = true; } // 明るい所・昼: 手に持ったまま寝ない。しまう
    }
    if (!sleeping && aiTorch.wasSleeping) { // 起きた: 置いた炎の松明を拾って、また持つ
      if (aiTorch.placedRef && firePlaced.includes(aiTorch.placedRef)) { const f = aiTorch.placedRef, id = stageFromLife(f.life); if (id && inventory.canAdd(id, 1)) { removeFirePlaced(f); inventory.add(id, 1); aiTorch.held = true; } }
      else if (aiTorch.stowed && hasAnyFireTorch()) aiTorch.held = true;
      aiTorch.stowed = false; aiTorch.placedRef = null;
    }
    aiTorch.wasSleeping = sleeping;
    if (!wanderActive && aiTorch.held && !isFireTorch(inventory.getSelected())) { /* 歩行モード: 手に持つのは、ホットバーで選んだ物 */ }
  }

  // ================================================================
  // v1.103: 雪だるまのものづくり(見守りモード)。きまりは builder.js。
  //   回収した物は、チェストへ収納する。空きがなければ(または、なければ)、チェストを作る。材料がなければ、地形で集める。作ったら、地形に設置する。
  //   作業台・焚き火も、気まぐれに、集めて・作って・設置する(すでに設置されていれば、作らない)。
  // ================================================================
  const builderCtl = createBuilder();
  const BUILD_ITEM = { table: 'crafting_table', chest: 'chest', campfire: 'campfire', torch: 'torch' };
  const countPlaced = (id) => placedItems.filter((q) => q.itemId === id).length;
  const builderCounts = () => { const c = {}; for (const id of ['log', 'wood', 'star', 'star_shard', 'stone', 'coal', 'twig', 'torch_wood']) c[id] = inventory.count(id); return c; };
  /** いま作っている目標に、足りない材料か(足りなければ、拾う時に、必ず拾う)。 */
  function builderWants(itemId) {
    const g = builderCtl.current(); if (!g) return false;
    const goal = (g === 'chest' || g === 'campfire') && countPlaced('crafting_table') === 0 ? 'table' : g;
    return (goal === 'torch' ? !hasAnyFireTorch() : inventory.count(BUILD_ITEM[goal]) < 1) && itemId in missingFor(goal, builderCounts());
  }
  function pickBuildSpot(goal) { // 設置する場所(キャンプのまわりの、置ける所)と、そこへ立つ位置
    if (goal === 'torch') { // 炎の松明は、ホームの広葉樹(大きな木)のそばで作る
      const L = Math.hypot(wander.pos.x - treeCanopy.x, wander.pos.y - treeCanopy.z) || 1, r = STORM.trunkRadius + 1.3;
      const stand = sanitizeWaypoint(treeCanopy.x + ((wander.pos.x - treeCanopy.x) / L) * r, treeCanopy.z + ((wander.pos.y - treeCanopy.z) / L) * r);
      return stand ? { x: treeCanopy.x, z: treeCanopy.z, itemId: 'torch', stand: { x: stand.x, z: stand.z }, yaw: 0 } : null;
    }
    const itemId = BUILD_ITEM[goal], hub = restHub();
    for (let k = 0; k < 16; k++) {
      const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 5, x = hub.x + Math.cos(a) * r, z = hub.z + Math.sin(a) * r;
      if (Math.hypot(x, z) > PLAYABLE_RADIUS - 6 || riverClearance(x, z) < RIVER_SAFE) continue;
      const spot = resolvePlacement(x, z, placeRadiusOf(itemId)); if (!spot || riverClearance(spot.x, spot.z) < RIVER_SAFE) continue;
      const L = Math.hypot(wander.pos.x - spot.x, wander.pos.y - spot.z) || 1;
      const stand = sanitizeWaypoint(spot.x + ((wander.pos.x - spot.x) / L) * 1.7, spot.z + ((wander.pos.y - spot.z) / L) * 1.7); if (!stand) continue;
      return { x: spot.x, z: spot.z, itemId, stand: { x: stand.x, z: stand.z }, yaw: Math.random() * Math.PI * 2 };
    }
    return null;
  }
  function planBuilding() {
    if (!wanderActive || perf.active || shockState.active || musicState.panelOpen || editMode.isEnabled()) return null;
    const now = clock.elapsedTime;
    const needChest = !pouch.isEmpty() && !pickStorageChest(); // 回収した物があるのに、収納できるチェストがない
    const needTorch = isNightNow() && !aiTorch.held && !aiTorch.placedRef && !hasAnyFireTorch(); // 夜なのに、炎の松明がない
    const goal = builderCtl.goal({ now, needChest, needTorch, tableCount: countPlaced('crafting_table'), campfireCount: countPlaced('campfire') });
    if (!goal) { try { return planDecorating(); } catch (e) { return null; } } // v1.161: ものづくりの目標が無い時は、気まぐれに、かけらを作ったり、木に飾ったりする
    const have = goal === 'torch' ? hasAnyFireTorch() : inventory.count(BUILD_ITEM[goal]) > 0; // もう作ってあるのに、置けていない時は、置きに行く
    const missing = have ? {} : missingFor(goal, builderCounts());
    if (Object.keys(missing).length) { // 材料を、地形で探して集める
      const br = bridgeAvailable();
      const cands = collectRegistry.sense(wander.pos.x, wander.pos.y, { only: gatherKindsFor(missing), now, pouchFull: false }).filter((q) => reachableCandidate(q, br));
      if (cands.length && Math.random() < 0.85) { const c = collectRegistry.choose(cands); if (c) return collectActivity(c); }
      return null; // 見つからなければ、ふつうに過ごす(目標は、残る)
    }
    const spot = pickBuildSpot(goal);
    if (!spot) { builderCtl.failed(now); return null; }
    return { target: spot.stand, restMin: 1, restMax: 2, activity: 'idle', build: { goal, ...spot } };
  }
  // ---- v1.161: 雪だるまの、気まぐれな飾り付け(見守りモード) ----
  //   拾い集めた星・月の石を、作業台で、星のかけら・月のかけらにすることがある。星・星のかけら・月の石・月のかけらを、針葉樹に飾ることがある。
  //   1回で、2〜6個。ときどき、続けて、別の木にも飾る。持っている物だけを使う(無ければ、何もしない)。
  const decorAI = { nextAt: 0, lastTree: null, chain: false };
  const decorPoolTotal = () => DECORATION.kinds.reduce((n, k) => n + poolCount(k), 0);
  function planDecorating() {
    const now = clock.elapsedTime; if (now < decorAI.nextAt) return null;
    const chained = decorAI.chain; decorAI.chain = false;
    decorAI.nextAt = now + 20 + Math.random() * 50; // 次の機会まで(気まぐれ)
    if (weather.getSnowDepth() >= SNOWBALL.minDepth && (decorAI.snowChain || Math.random() < 0.55)) { const sp = planSnowPlay(now); if (sp) return sp; } // v1.166: 雪がある時は、雪遊びも
    if (!chained && Math.random() > 0.5) return null;
    const tables = placedItems.filter((q) => q.itemId === 'crafting_table');
    const raw = poolCount('moon_stone') > 0 && (poolCount('star') === 0 || Math.random() < 0.5) ? 'moon' : (poolCount('star') > 0 ? 'star' : null);
    if (tables.length && raw && !chained && Math.random() < 0.5) { // 作業台で、かけらを作る
      const tb = tables[Math.floor(Math.random() * tables.length)], L = Math.hypot(wander.pos.x - tb.x, wander.pos.y - tb.z) || 1;
      const stand = sanitizeWaypoint(tb.x + ((wander.pos.x - tb.x) / L) * 1.7, tb.z + ((wander.pos.y - tb.z) / L) * 1.7);
      if (stand) { decorAI.chain = Math.random() < 0.6; decorAI.nextAt = now + 4; return { target: stand, restMin: 1, restMax: 2, activity: 'idle', build: { goal: 'shards', raw, x: tb.x, z: tb.z, itemId: null, stand: { x: stand.x, z: stand.z }, yaw: 0 } }; }
    }
    if (decorPoolTotal() < 1) return null;
    let cands = coniferTrees.filter((t) => t.scale <= DECORATION.maxTreeScale && !treeDecor.isFull(t) && Math.hypot(t.x - wander.pos.x, t.z - wander.pos.y) < 50 && riverClearance(t.x, t.z) >= RIVER_SAFE);
    if (cands.length > 1) cands = cands.filter((t) => t !== decorAI.lastTree);
    if (!cands.length) return null;
    const tree = cands[Math.floor(Math.random() * cands.length)], L = Math.hypot(wander.pos.x - tree.x, wander.pos.y - tree.z) || 1, r = Math.min(3.4, (DECORATION.reachBase + tree.scale * DECORATION.reachPerScale) * 0.7);
    const stand = sanitizeWaypoint(tree.x + ((wander.pos.x - tree.x) / L) * r, tree.z + ((wander.pos.y - tree.z) / L) * r); if (!stand) return null;
    decorAI.lastTree = tree; return { target: stand, restMin: 1, restMax: 2, activity: 'idle', build: { goal: 'decorate', tree, x: tree.x, z: tree.z, itemId: null, stand: { x: stand.x, z: stand.z }, yaw: 0 } };
  }
  // ---- v1.166: 雪だるまの雪遊び(見守りモード) ----
  //   雪がある時、気まぐれに、雪玉を集める(1回に10〜16個)・投げて遊ぶ。100個たまって、作業台があれば、かまくらを作って、置く(かまくらは、同時に1つ)。
  const snowPlayStats = { gathered: 0, thrown: 0, igloos: 0 };
  function planSnowPlay(now) {
    decorAI.snowChain = false;
    const have = inventory.count('snowball'), tables = placedItems.filter((q) => q.itemId === 'crafting_table'), noIgloo = !placedItems.some((q) => q.itemId === 'igloo');
    const wx = wander.pos.x, wz = wander.pos.y;
    const task = (stand, build) => ({ target: stand, restMin: 1, restMax: 2, activity: 'idle', build: { ...build, itemId: null, stand: { x: stand.x, z: stand.z }, yaw: 0 } });
    const around = (cx, cz, r) => { const a = Math.random() * Math.PI * 2; return sanitizeWaypoint(cx + Math.cos(a) * r, cz + Math.sin(a) * r); };
    if (have >= TENTATIVE.iglooSnowballs && tables.length && noIgloo) { // かまくら: 作業台のそばの、置ける場所を探す
      const tb = tables[Math.floor(Math.random() * tables.length)];
      for (let i = 0; i < 12; i++) { const p = around(tb.x, tb.z, 4 + Math.random() * 6); if (!p || !evaluateHeld('igloo', p.x, p.z).ok) continue; const st = around(p.x, p.z, 3.2); if (st) return task(st, { goal: 'snow_igloo', x: p.x, z: p.z }); }
    }
    const st = around(wx, wz, 2 + Math.random() * 4); if (!st || riverClearance(st.x, st.z) < RIVER_SAFE) return null;
    if (have >= 3 && Math.random() < (have >= TENTATIVE.iglooSnowballs ? 0.9 : 0.35)) { const a = Math.random() * Math.PI * 2; return task(st, { goal: 'snow_throw', x: st.x + Math.cos(a) * 6, z: st.z + Math.sin(a) * 6, left: 2 + Math.floor(Math.random() * 3), throwWait: 0.6 }); }
    if (!inventory.canAdd('snowball', 1)) return null;
    const a = Math.random() * Math.PI * 2; return task(st, { goal: 'snow_gather', x: st.x + Math.cos(a) * 0.9, z: st.z + Math.sin(a) * 0.9 });
  }
  function aiThrowSnowball(bk) { // 雪だるまの位置から、目標の向きへ、ふんわり投げる
    if (snowballs.length >= SNOWBALL.maxActive || !inventory.remove('snowball', 1)) return false;
    const sx = wander.pos.x, sz = wander.pos.y, sy = snowGround(sx, sz) + 1.1;
    const dir = new THREE.Vector3(bk.x - sx + (Math.random() - 0.5) * 2, 0, bk.z - sz + (Math.random() - 0.5) * 2).normalize(); dir.y = 0.25 + Math.random() * 0.25; dir.normalize();
    const v = throwVelocity(dir); const mesh = new THREE.Mesh(snowballGeo, snowballMat); mesh.castShadow = true;
    const b = { mesh, x: sx + dir.x * 0.7, y: sy, z: sz + dir.z * 0.7, ...v, age: 0 };
    mesh.position.set(b.x, b.y, b.z); scene.add(mesh); snowballs.push(b); snowPlayStats.thrown++;
    const s = sfx(); if (s && s.snowThrow) s.snowThrow(sfxRelative(b.x, b.y, b.z));
    return true;
  }
  function executeSnowTask(bk) {
    if (bk.goal === 'snow_throw') return true; // 投げるのは、作業の間に済んでいる
    if (bk.goal === 'snow_gather') {
      let got = 0; const n = 10 + Math.floor(Math.random() * 7);
      while (got < n && inventory.canAdd('snowball', 1)) { inventory.add('snowball', 1); got++; }
      if (!got) return false;
      const id = snowDents.add(bk.x, bk.z, SNOWBALL.dentRadius); snowDents.release(id, clock.elapsedTime); snowPlayStats.gathered += got;
      const s = sfx(); if (s && s.snowGather) s.snowGather(sfxRelative(bk.x, snowGround(bk.x, bk.z), bk.z));
      decorAI.nextAt = clock.elapsedTime + 4; decorAI.snowChain = Math.random() < 0.65; // 続けて、集めたり投げたりする
      activityLog.event('snow', { gathered: got }); return true;
    }
    if (!evaluateHeld('igloo', bk.x, bk.z).ok || !craftRecipeFromPool('igloo')) return false;
    if (!inventory.remove('igloo', 1) ) return false;
    if (!addPlacedItem('igloo', bk.x, bk.z, Math.atan2(wander.pos.x - bk.x, wander.pos.y - bk.z), { exact: true })) { inventory.add('igloo', 1); return false; }
    snowPlayStats.igloos++; activityLog.event('build', { goal: 'igloo', x: +bk.x.toFixed(1), z: +bk.z.toFixed(1) }); return true;
  }
  const isSnowGoal = (g) => typeof g === 'string' && g.startsWith('snow_');
  function executeDecorTask(bk) { // 作って(かけら)・飾る。何かできたら true
    if (bk.goal === 'shards') { const ok = craftShardsFromPool(bk.raw); if (ok) activityLog.event('craft', { goal: bk.raw + '_shards' }); return ok; }
    const tree = bk.tree; let n = 2 + Math.floor(Math.random() * 5), placed = 0; if (!tree) return false;
    while (n-- > 0 && !treeDecor.isFull(tree)) {
      let kind;
      if (!tree.topStar && poolCount('star') > 0) kind = 'star'; // まず、てっぺんの星
      else { const have = DECORATION.kinds.filter((k) => poolCount(k) > 0); if (!have.length) break; kind = have[Math.floor(Math.random() * have.length)]; }
      if (!poolTake(kind, 1)) break;
      if (!treeDecor.place(tree, kind)) { inventory.add(kind, 1); break; }
      placed++;
    }
    if (placed > 0) { const b = starBells(); if (b) { const rel = sfxRelative(tree.x, terrainHeightAt(tree.x, tree.z) + tree.scale * 1.5, tree.z); b.setListenerRelativePosition(rel.x, rel.y, rel.z); b.playRing(); } activityLog.event('decorate', { n: placed, x: +tree.x.toFixed(1), z: +tree.z.toFixed(1) }); }
    return placed > 0;
  }
  function beginBuildTask() { const bk = wander.buildTask; if (!bk) return; bk.phase = 'work'; bk.timer = 3.4; bk.tick = 0; wander.legs = []; }
  function executeBuild(bk) { // 作って、設置する。できたら true
    if (isSnowGoal(bk.goal)) return executeSnowTask(bk); // v1.166
    if (bk.goal === 'shards' || bk.goal === 'decorate') return executeDecorTask(bk); // v1.161
    const inv = inventory;
    if (bk.goal === 'torch') { // 炎の松明を作って、持つ(松明の木 → 火をつける)
      if (inv.count('torch_wood') < 1) { if (canCraft(inv, 'torch_wood_log')) craft(inv, 'torch_wood_log'); else if (canCraft(inv, 'torch_wood_twig')) craft(inv, 'torch_wood_twig'); else return false; }
      if (!inv.convert('torch_wood', 1, 'torch', 1)) return false;
      aiTorch.held = true; aiTorch.stowed = false;
      activityLog.event('build', { goal: 'torch' }); const sf = sfx(); if (sf) sf.itemPickup('wood', sfxRelative(bk.x, groundYAt(bk.x, bk.z) + 0.3, bk.z)); showPlaceNotice(tr('torch.lit'));
      return true;
    }
    if (inv.count(bk.itemId) < 1) {
      const tableOk = countPlaced('crafting_table') > 0;
      const craftIf = (id) => canCraft(inv, id) && craft(inv, id);
      if (bk.goal === 'table') { if (!craftIf('crafting_table')) return false; }
      else {
        if (!tableOk) return false; // チェスト・焚き火は、作業台で作る
        if (bk.goal === 'chest') {
          let g = 0; while (inv.count('wood') < TENTATIVE.chestWood && g++ < 4 && craftIf('log_to_wood'));
          g = 0; while (inv.count('star_shard') < TENTATIVE.chestShards && g++ < 4 && craftIf('star_to_shards'));
          if (!craftIf('chest')) return false;
        } else if (!craftIf('campfire')) return false;
      }
    }
    const yaw = SOLID_PLACED[bk.itemId] ? bk.yaw + Math.PI : bk.yaw;
    if (!evaluateHeld(bk.itemId, bk.x, bk.z).ok) return false; // 置けない場所だった(作ったものは、持ち物に残る。次に、別の場所を選ぶ)
    if (!inv.remove(bk.itemId, 1, { silent: true })) return false;
    const placed = addPlacedItem(bk.itemId, bk.x, bk.z, yaw, { exact: true });
    if (!placed) { inv.add(bk.itemId, 1); return false; }
    activityLog.event('build', { goal: bk.goal, x: +bk.x.toFixed(1), z: +bk.z.toFixed(1) });
    return true;
  }
  function runBuildTask(bk, delta) { // 設置の場所の前で、少し作業して、置く
    wander.walking = false; resetEscapeWatch(); resetStuckCheck();
    faceToward(bk.x, bk.z, delta);
    bk.timer -= delta; bk.tick -= delta;
    if (bk.goal === 'snow_throw' && bk.left > 0) { bk.throwWait -= delta; if (bk.throwWait <= 0) { bk.throwWait = 0.75; bk.left--; aiThrowSnowball(bk); } } // v1.166
    if (bk.tick <= 0) { bk.tick = 0.55; const s = sfx(); if (s) s.itemPickup('wood', sfxRelative(bk.x, terrainHeightAt(bk.x, bk.z) + 0.3, bk.z)); } // とんとん、と作業する音
    if (bk.timer <= 0) {
      const now = clock.elapsedTime, ok = executeBuild(bk), own = bk.goal === 'shards' || bk.goal === 'decorate' || isSnowGoal(bk.goal); // own: v1.161 の、飾り付けの作業(ものづくりの目標の記録は、触らない)
      if (ok) { if (!own) builderCtl.done(now); spawnSnowPuff(bk.x, terrainHeightAt(bk.x, bk.z) + 0.4, bk.z, own ? 4 : 10, own ? 1.2 : 2.0); if (bk.goal === 'decorate' && Math.random() < 0.45) { decorAI.nextAt = now + 3; decorAI.chain = true; } } else if (!own) builderCtl.failed(now);
      endTasks();
    }
    return true;
  }

  // ================================================================
  // v1.99: MIDIキーボード(世界に1つ。大木の根もとにある)・電池・MIDIケーブル
  //   キーボードは内蔵音源を持たない。電池を入れると本体が光り、近くの自然物とMIDIケーブルでつないで、その音を奏でる。
  //   電池は、弾いている現実の時間で約2時間。少なくなると光が点滅し、音が小さく・歪んで・途切れる。なくなると光らず、鳴らない。
  // ================================================================
  const KB_SCALE = 1.5;
  const kbBattery = createBattery();
  const kbPickup = { x: 0, z: 0, yaw: 0, taken: false, kb: createMidiKeyboard(), iid: null };
  { const a = Math.atan2(campFromTreeDir.z, campFromTreeDir.x) + 2.4, r = STORM.trunkRadius + 0.8; kbPickup.x = bigTreeX + Math.cos(a) * r; kbPickup.z = bigTreeZ + Math.sin(a) * r; kbPickup.yaw = a + 1.1; }
  kbPickup.kb.group.scale.setScalar(KB_SCALE); kbPickup.kb.group.rotation.y = kbPickup.yaw; scene.add(kbPickup.kb.group);
  function placeKbPickup(snowDepth) { kbPickup.kb.group.position.set(kbPickup.x, terrainHeightAt(kbPickup.x, kbPickup.z) + Math.max(0, snowDepth - 0.05) + 0.02, kbPickup.z); }
  placeKbPickup(0);
  function takeKbPickup() { if (kbPickup.taken) return false; kbPickup.taken = true; scene.remove(kbPickup.kb.group); interaction.unregister(kbPickup.iid); return true; }
  kbPickup.iid = interaction.register({
    kind: 'midiKeyboard',
    getPosition: () => ({ x: kbPickup.x, y: kbPickup.kb.group.position.y + 0.2, z: kbPickup.z }),
    radius: 1.0,
    canInteract: () => !kbPickup.taken,
    onHold: () => {
      if (kbPickup.taken) return;
      if (!inventory.canAdd('midi_keyboard', 1)) { showPlaceNotice(tr('notice.bagFull')); return; }
      const s = sfx(); if (s) s.itemPickup('tent', sfxRelative(kbPickup.x, kbPickup.kb.group.position.y + 0.1, kbPickup.z));
      takeKbPickup(); inventory.add('midi_keyboard', 1); if (options.onFurnitureCollected) { try { options.onFurnitureCollected('kb'); } catch (e) { /* 家具リストに入れられなくても、続ける */ } } // v1.150: MIDIキーボードは、家具リストにも入る
      debugLog.log('midiKeyboard.collected', {});
    },
  });

  // 演奏中: キーボードを、前の地面に置く。鍵盤が沈み、本体が光り、近くの自然物とケーブルでつながる。
  const playKb = createMidiKeyboard(); playKb.group.scale.setScalar(KB_SCALE); playKb.group.visible = false; scene.add(playKb.group);
  const kbCable = createMidiCable({ scene, groundAt: terrainHeightAt });
  // v1.100: 音楽の記憶。弾いた音を、音符の情報として覚える(録音ではない)。最後の音から5秒で1曲。場所(=自然音源)ごとに、10,000音符まで。
  const musicMemory = createMusicMemory();
  const musicRt = { lastNoteAt: -99, held: new Set(), source: 'insect', condKey: '', targetAt: -1, anchor: new THREE.Vector3() };
  const musicInstrument = () => (window.SoundEngine && window.SoundEngine.NatureInstrument) || null;
  const musicPower = () => ({ state: kbBattery.state(), fraction: kbBattery.fraction() });
  /** 置く前の確認: 電池が入っている(なければ、持っている電池を入れる)時だけ、置ける。 */
  function prepareStation() {
    const plan = planInsert({ batteryCount: inventory.count('battery'), state: kbBattery.state() });
    if (plan.action === 'need') { showPlaceNotice(tr('music.needBattery')); return false; }
    if (plan.action === 'insert') {
      inventory.remove('battery', 1, { silent: true }); kbBattery.insert();
      const s = sfx(); if (s) s.itemPickup('tent'); // 電池を入れた、小さな「カチッ」
      showPlaceNotice(tr('music.batteryInserted'));
      debugLog.log('music.batteryInserted', {});
    }
    return true;
  }
  // v1.104: MIDIキーボードは、ホットバーで選んで、対象物の近くで右クリックすると、対象物の前に、3Dの楽器として設置される(演奏可能な状態)。
  //   歩行モードでは、3Dの鍵盤をクリックするか、PCキーボードで弾く(視線を、キーボードに合わせている間。歩かない)。外部のMIDIキーボードも、同じように弾ける。
  //   本体を長押しすると、拾える。(2Dの演奏パネルは、廃止した)
  const station = { active: false, x: 0, z: 0, yaw: 0, source: 'insect', target: null, octave: 0, held: new Map(), pointerNote: null, hit: null, iid: null };
  const stationListeners = [];
  const _stRay = new THREE.Raycaster(); _stRay.far = 7;
  const stationGroundY = (x, z) => terrainHeightAt(x, z) + Math.max(0, weather.getSnowDepth() - 0.05) + 0.02;
  function applyStationPose() {
    playKb.group.position.set(station.x, stationGroundY(station.x, station.z), station.z);
    playKb.group.rotation.y = station.yaw; playKb.group.visible = station.active; playKb.setBase(48 + station.octave * 12); playKb.group.updateMatrixWorld(true);
  }
  function placeMusicStation() {
    if (mode !== 'walk' || inventory.count('midi_keyboard') < 1) return null;
    if (station.active) { showPlaceNotice(tr('music.stationAlready')); return null; }
    if (!prepareStation()) return null;
    const d = new THREE.Vector3(); camera.getWorldDirection(d); d.y = 0; if (d.lengthSq() < 1e-4) d.set(0, 0, -1); d.normalize();
    const p = playerSnowman.group.position; let spot = null, reason = 'blocked';
    for (const dist of [1.9, 1.4, 1.0]) { // 目の前の、置ける場所(水の中・ほかの物の上は、避ける)
      const x = p.x + d.x * dist, z = p.z + d.z * dist, ev = evaluateHeld('chest', x, z);
      if (ev.ok) { spot = { x, z }; break; } else reason = ev.reason;
    }
    if (!spot) { showPlaceNotice(tr('notice.place.' + reason)); return null; }
    station.source = getMusicSource(); // 近くにある自然物(川・木・花・星の灯り・石、なければ虫・雪)
    station.x = spot.x; station.z = spot.z; station.yaw = Math.atan2(-d.x, -d.z); // 鍵盤の手前が、こちらを向く
    station.target = musicTargetFor(station.source, station.x, station.z, { x: d.x, z: d.z }); // ケーブルのつなぎ先
    if (!inventory.remove('midi_keyboard', 1)) return null;
    station.active = true; station.octave = 0; musicRt.targetAt = -1; applyStationPose();
    const s = sfx(); if (s) s.itemPickup('tent', sfxRelative(station.x, playKb.group.position.y + 0.1, station.z));
    debugLog.log('music.stationPlaced', { source: station.source });
    for (const fn of stationListeners) { try { fn(); } catch (e) { /* 通知先の失敗は、設置を止めない */ } } // 外部MIDIキーボードへの、自動接続など
    return true;
  }
  function pickUpStation() { // 本体を長押しで、拾う(電池は、中に入ったまま)
    if (!station.active) return;
    if (!inventory.canAdd('midi_keyboard', 1)) { showPlaceNotice(tr('notice.bagFull')); return; }
    const ni = musicInstrument(); if (ni) ni.allOff();
    for (const m of musicRt.held) musicMemory.noteOff(clock.elapsedTime, m);
    musicRt.held.clear(); station.held.clear(); station.pointerNote = null; playKb.releaseAll();
    station.active = false; playKb.group.visible = false; kbCable.hide(); musicState.panelOpen = false;
    inventory.add('midi_keyboard', 1);
    const s = sfx(); if (s) s.itemPickup('tent', sfxRelative(station.x, playKb.group.position.y + 0.1, station.z));
  }
  station.iid = interaction.register({
    kind: 'midiStation',
    getPosition: () => ({ x: station.x, y: playKb.group.position.y + 0.15, z: station.z }),
    radius: 1.0,
    canInteract: () => station.active,
    onHold: () => pickUpStation(),
  });
  // --- 鳴らす・離す(クリック・PCキー・外部MIDIキーボードの、どれでも、ここを通る) ---
  function stationNoteOn(m, vel) {
    if (!station.active) return;
    const ni = musicInstrument(), played = ni ? ni.noteOn(station.source, m, vel) : false;
    musicRt.held.add(m); musicRt.lastNoteAt = clock.elapsedTime; playKb.setKeyDown(m, true);
    if (played) { const p = playerSnowman.group.position; musicMemory.noteOn(clock.elapsedTime, m, vel, station.source, { x: p.x, z: p.z }); } // 鳴った音だけ、覚える
  }
  function stationNoteOff(m) {
    const ni = musicInstrument(); if (ni) ni.noteOff(m);
    musicRt.held.delete(m); playKb.setKeyDown(m, false); musicMemory.noteOff(clock.elapsedTime, m);
  }
  function shiftStationOctave(d) {
    const next = Math.max(-2, Math.min(2, station.octave + d)); if (next === station.octave) return;
    for (const m of station.held.values()) stationNoteOff(m); station.held.clear();
    station.octave = next; applyStationPose();
  }
  /** 視線(画面の中心)が、3Dキーボードに合っているか。合っている間は、歩かず、PCキーで弾ける。 */
  function updateStationAim() {
    let aimed = false, hit = null;
    if (station.active && mode === 'walk' && !wanderActive && !inventoryOpen && !emoteState.wheelOpen && !uiBusyForStation()) {
      _stRay.setFromCamera({ x: 0, y: 0 }, camera); hit = playKb.pick(_stRay); aimed = !!hit && hit.distance < 6;
    }
    musicState.panelOpen = aimed; // (名前は古いが、「演奏の照準が合っている」ことを表す。歩行の停止などが、これを見る)
    station.hit = aimed ? hit : null;
  }
  const uiBusyForStation = () => !!(window.__uiBusyForStation && window.__uiBusyForStation());
  const stationApi = {
    isStationActive: () => station.active, isStationAimed: () => musicState.panelOpen,
    onStationPlaced: (fn) => { stationListeners.push(fn); },
    /** マウス: 3Dの鍵盤を押す(down=true)/離す(false)。鍵盤を押せた時だけ true(本体は、長押しで拾えるように、受け取らない)。 */
    stationPointer(down) {
      if (!down) { if (station.pointerNote !== null) { stationNoteOff(station.pointerNote); station.pointerNote = null; return true; } return false; }
      if (!station.hit || station.hit.key === null) return false;
      station.pointerNote = station.hit.key; stationNoteOn(station.hit.key, 0.8); return true;
    },
    /** PCキー(視線がキーボードに合っている間だけ。離した時は、いつでも)。受け取ったら true。 */
    stationKey(code, down, repeat) {
      if (!down) { if (station.held.has(code)) { stationNoteOff(station.held.get(code)); station.held.delete(code); return true; } return false; }
      if (!musicState.panelOpen) return false;
      if (code === 'ArrowLeft' || code === 'ArrowRight') { if (!repeat) shiftStationOctave(code === 'ArrowLeft' ? -1 : 1); return true; }
      const m = keyToMidi(code, station.octave); if (m === null) return false;
      if (!repeat && !station.held.has(code)) { station.held.set(code, m); stationNoteOn(m, 0.8); }
      return true;
    },
    /** 外部のMIDIキーボード。 */
    stationMidi(note, velocity, on) { if (!station.active) return; if (on) stationNoteOn(note, velocity); else stationNoteOff(note); },
  };

  /**
   * 演奏している自然物の、ケーブルをつなぐ場所。(fx,fz)=演奏している人の位置、dir=その人の向き。
   *   川=川の中(先が水に入る) / 木・石=幹・岩の根もと / 星の灯り=松明の根もと / 花=花の軸の部分 / 虫=地面 / 雪=雪面
   */
  function musicTargetFor(source, fx, fz, dir) {
    const ground = (x, z, up = 0.1) => ({ x, y: terrainHeightAt(x, z) + up, z });
    if (source === 'river') {
      try {
        const nr = nearestRiverPoint(fx, fz, riverSamplesForAvoid), L = Math.hypot(fx - nr.x, fz - nr.z) || 1, sh = Math.min(1.0, L * 0.35);
        const x = nr.x + ((fx - nr.x) / L) * sh, z = nr.z + ((fz - nr.z) / L) * sh, w = dryWaterSurfaceAt(x, z);
        return { x, y: (Number.isFinite(w) ? w : terrainHeightAt(x, z)) - 0.16, z }; // 水面より少し下: ケーブルの先が、川の中に入る
      } catch (e) { return null; }
    }
    if (source === 'tree' || source === 'stone') {
      let best = null, bd = 1e9;
      for (const c of worldColliders) { if ((source === 'stone') !== c.id.startsWith('rock')) continue; const d = Math.hypot(fx - c.x, fz - c.z); if (d < bd) { bd = d; best = c; } }
      if (!best) return null;
      const dx = fx - best.x, dz = fz - best.z, L = Math.hypot(dx, dz) || 1; return ground(best.x + (dx / L) * best.radius, best.z + (dz / L) * best.radius, 0.3);
    }
    if (source === 'star') { let best = null, bd = 1e9; for (const it of placedItems) if (it.itemId === 'star_torch') { const d = Math.hypot(fx - it.x, fz - it.z); if (d < bd) { bd = d; best = it; } } return best ? { x: best.x, y: best.mesh.position.y + 0.3, z: best.z } : null; }
    if (source === 'flower' && poppyField) { let best = null, bd = 1e9; for (const c of poppyField.patchCenters) { const d = Math.hypot(fx - c.x, fz - c.z); if (d < bd) { bd = d; best = c; } } return best ? ground(best.x, best.z, 0.32) : null; } // 花の軸の部分
    const side = source === 'snow' ? -1 : 1, x = fx + dir.x * 3.0 - dir.z * side * 1.0, z = fz + dir.z * 3.0 + dir.x * side * 1.0;
    if (source === 'snow') return { x, y: terrainHeightAt(x, z) + weather.getSnowDepth() - 0.02, z }; // 雪面へ
    return ground(x, z, 0.0); // 虫: 地面へ
  }
  // ================================================================
  // v1.101: 雪だるまの自律演奏(見守りモードだけ)。きまりは music/performer.js。
  //   気まぐれに、プレイヤーが以前に弾いた曲を、その場所で思い出して弾く。地面にキーボードを置いて、座って、足をパタパタさせ、頭を優しく振って楽しむ。
  //   キーボードがチェストの中なら、自分でチェストを開けて取り出す。小雨の中では弾き続け、雨が強くなると中断する。
  //   雪だるまの演奏は、電池を減らさない。
  // ================================================================
  const performer = createPerformer();
  const rainWatch = createRainWatcher();
  const npcKb = createMidiKeyboard(); npcKb.group.scale.setScalar(KB_SCALE); npcKb.group.visible = false; scene.add(npcKb.group);
  const perf = { active: false, phase: 'none', timer: 0, song: null, place: null, player: null, target: null, placed: false, amp: 0 };
  const foldKey = (m) => 48 + ((((m - 48) % 36) + 36) % 36); // 3Dキーボードの37鍵に収める(オクターブをたたむ)
  const nearestOf = (list, fx, fz, maxD) => { let best = null, bd = maxD; for (const c of list) { const d = Math.hypot(fx - c.x, fz - c.z); if (d < bd) { bd = d; best = c; } } return best; };
  /** その場所で弾く時に、立つ(座る)場所。行けなければ null。 */
  function performSpotFor(place) {
    const fx = wander.pos.x, fz = wander.pos.y, MAXD = 55;
    const BANK = RIVER_MARGIN + 0.3; // v1.103: 川の演奏の場所は、水際に近い岸(v1.105.1: 川辺で弾く姿が自然になるよう、少し近づけた)
    const away = (cx, cz, d) => { const L = Math.hypot(fx - cx, fz - cz) || 1; return { x: cx + ((fx - cx) / L) * d, z: cz + ((fz - cz) / L) * d }; };
    const ok = (p) => { const q = sanitizeWaypoint(p.x, p.z); return q && !traversal.isWaterBlocked(q.x, q.z, null) ? { x: q.x, z: q.z } : null; };
    if (place === 'river') {
      try {
        const nr = nearestRiverPoint(fx, fz, riverSamplesForAvoid); if (Math.hypot(fx - nr.x, fz - nr.z) > MAXD) return null;
        return ok(away(nr.x, nr.z, getWaterEdgeDistance(distanceToRiver(fx, fz, riverSamplesForAvoid).width) + BANK)); // 川岸(水際から、近づきすぎない)
      } catch (e) { return null; }
    }
    if (place === 'tree' || place === 'stone') { const c = nearestOf(worldColliders.filter((q) => (place === 'stone') === q.id.startsWith('rock')), fx, fz, MAXD); return c ? ok(away(c.x, c.z, c.radius + 1.6)) : null; }
    if (place === 'star') { const c = nearestOf(placedItems.filter((q) => q.itemId === 'star_torch'), fx, fz, MAXD); return c ? ok(away(c.x, c.z, 1.8)) : null; }
    if (place === 'flower') { const c = poppyField ? nearestOf(poppyField.patchCenters, fx, fz, MAXD + 10) : null; return c ? ok(away(c.x, c.z, 1.7)) : null; }
    if (place === 'insect') return ok({ x: fx, z: fz });
    if (place === 'snow') return weather.getSnowDepth() > 0.3 ? ok({ x: fx, z: fz }) : null;
    return null;
  }
  function findChestWith(id) { let best = null, bd = 1e9; for (const it of placedItems) { if (!it.chest || it.chest.storage.count(id) < 1) continue; const d = Math.hypot(it.x - wander.pos.x, it.z - wander.pos.y); if (d < bd) { bd = d; best = it; } } return best; }
  /** 活動を選ぶ時に、気まぐれで「弾きに行く」と決める。決めたら、歩く先と、その後の計画を返す。 */
  function planPerformance() {
    if (!wanderActive || shockState.active || musicState.panelOpen || perf.active || editMode.isEnabled()) return null;
    const songsByPlace = {}, feasible = {};
    // v1.106: 川の音色は廃止(昔、川で弾いた曲は、記憶に残るが、再生しない)
    for (const p of ['tree', 'flower', 'insect', 'snow', 'star', 'stone']) { songsByPlace[p] = musicMemory.songs(p); feasible[p] = songsByPlace[p].length > 0 && !!performSpotFor(p); }
    const inBag = inventory.count('midi_keyboard') > 0, chestIt = inBag ? null : findChestWith('midi_keyboard'), st = kbBattery.state();
    const plan = performer.plan({
      now: clock.elapsedTime, songsByPlace, feasible, keyboard: inBag ? 'bag' : chestIt ? 'chest' : null,
      hasBattery: st === 'ok' || st === 'low' || inventory.count('battery') > 0 || !!(chestIt && chestIt.chest.storage.count('battery') > 0),
      rain: weather.getRainIntensity(), busy: emoteBrain.isBusy() || !!wander.collectTask || !!wander.baseTask,
    });
    if (!plan) return null;
    const spot = performSpotFor(plan.place); if (!spot) return null;
    const goal = plan.fetch ? chestStandOf(chestIt) : spot;
    return { target: { x: goal.x, z: goal.z }, restMin: 1, restMax: 2, activity: 'idle', music: { plan, spot, chestIt } };
  }
  function beginMusicTask() { // 歩いて着いた: チェストなら、開けて取り出す。演奏の場所なら、座る準備
    const mt = wander.musicTask; if (!mt) return;
    if (mt.phase === 'goto' && mt.chestIt) {
      if (!placedItems.includes(mt.chestIt)) { endTasks(); return; }
      mt.phase = 'face'; mt.timer = 1.6; wander.legs = []; return;
    }
    startPerformance(mt);
  }
  function runMusicTask(mt, delta) { // チェストの前: 向く → 開ける → キーボード(と電池)を取り出す → 閉める → 演奏の場所へ
    wander.walking = false; resetEscapeWatch(); resetStuckCheck();
    const it = mt.chestIt, chest = it && it.chest;
    if (!chest || !placedItems.includes(it)) { endTasks(); return true; }
    const COL = SNOWMAN_COLLECT; mt.timer -= delta;
    if (mt.phase === 'face') {
      const err = faceToward(it.x, it.z, delta);
      if (err < 0.15 || mt.timer <= 0) { mt.phase = 'open'; mt.timer = COL.chestOpenSec; chest.open(); }
    } else if (mt.phase === 'open') {
      faceToward(it.x, it.z, delta);
      if (mt.timer <= 0 && chest.settled()) { mt.phase = 'take'; mt.timer = 0.35; }
    } else if (mt.phase === 'take') {
      faceToward(it.x, it.z, delta);
      if (mt.timer <= 0) {
        if (inventory.canAdd('midi_keyboard', 1) && chest.storage.take('midi_keyboard', 1) > 0) {
          inventory.add('midi_keyboard', 1);
          const bs = kbBattery.state();
          if ((bs === 'none' || bs === 'dead') && inventory.count('battery') < 1 && inventory.canAdd('battery', 1) && chest.storage.take('battery', 1) > 0) inventory.add('battery', 1);
          debugLog.log('music.keyboardTakenFromChest', {});
        } else mt.failed = true; // 持ち物がいっぱい・もう無い: あきらめる
        mt.phase = 'close'; mt.timer = COL.chestCloseSec; chest.close();
      }
    } else if (mt.phase === 'close') {
      if (mt.timer <= 0 && chest.settled()) {
        if (mt.failed) { endTasks(); return true; }
        mt.phase = 'goto2'; // 演奏の場所へ歩く
        wander.waiting = false; wander.turningAway = 0; wander.legs = [{ x: mt.spot.x, z: mt.spot.z }]; wander.detouring = 0; wander.target.set(mt.spot.x, mt.spot.z);
        wander.activity = 'walk'; wander.nextRestMin = 1; wander.nextRestMax = 2; resetStuckCheck();
      }
    }
    return true;
  }
  function startPerformance(mt) {
    const st = kbBattery.state();
    if (st === 'none' || st === 'dead') { // 電池を入れる
      if (inventory.count('battery') > 0) { inventory.remove('battery', 1, { silent: true }); kbBattery.insert(); } else { endTasks(); return; }
    }
    const h = wander.heading;
    Object.assign(perf, { active: true, phase: 'sit', timer: 0, song: mt.plan.song, place: mt.plan.place, player: createSongPlayer(mt.plan.song), placed: false, amp: 0 });
    perf.target = musicTargetFor(perf.place, wander.pos.x, wander.pos.y, { x: Math.sin(h), z: Math.cos(h) });
    if (!perf.target) { perf.active = false; endTasks(); return; }
    wander.musicTask = null; wander.legs = []; wander.walking = false; wander.waiting = true; wander.waitTimer = 9999; wander.waitElapsed = 0; wander.holdHeading = h;
    rainWatch.reset();
    debugLog.log('music.perform.start', { place: perf.place, song: perf.song.id, notes: perf.song.notes.length });
  }
  const _perfV = new THREE.Vector3();
  function placeNpcKeyboard() { // 座る前に、目の前の地面へキーボードを置く。ケーブルを、演奏する自然物へつなぐ
    const h = wander.heading, p = playerSnowman.group.position, x = p.x + Math.sin(h) * 0.95, z = p.z + Math.cos(h) * 0.95;
    npcKb.group.position.set(x, terrainHeightAt(x, z) + Math.max(0, weather.getSnowDepth() - 0.05) + 0.02, z);
    npcKb.group.rotation.y = h + Math.PI; // 鍵盤の手前が、雪だるまのほうを向く
    npcKb.setBase(48); npcKb.releaseAll(); npcKb.group.visible = true; npcKb.group.updateMatrixWorld(true);
    npcKb.cableAnchor.getWorldPosition(_perfV); kbCable.set(_perfV, perf.target);
    const sfxs = sfx(); if (sfxs) sfxs.itemPickup('tent', sfxRelative(x, p.y + 0.1, z)); // キーボードを置く、小さな音
  }
  function stopPerformance(interrupted) {
    const ni = musicInstrument(); if (ni) ni.allOff();
    npcKb.releaseAll(); emoteBrain.request('stand');
    perf.phase = 'stop'; perf.timer = 0; perf.interrupted = !!interrupted;
    if (interrupted) debugLog.log('music.perform.interrupted', { place: perf.place });
  }
  function finishPerformance() {
    npcKb.group.visible = false; kbCable.hide();
    if (perf.interrupted) performer.interrupted(clock.elapsedTime); else performer.finished(clock.elapsedTime);
    perf.active = false; perf.phase = 'none';
    wander.holdHeading = null; wander.waiting = true; wander.waitTimer = 1.5 + Math.random() * 2; wander.waitElapsed = 0; wander.baseHeading = wander.heading;
    debugLog.log('music.perform.end', { place: perf.place, interrupted: !!perf.interrupted });
  }
  function updatePerformance(delta) {
    const now = clock.elapsedTime;
    if (!perf.active) { // 弾き終わったあと、手足の動きを、ゆっくり戻す
      if (perf.amp > 0) { perf.amp = Math.max(0, perf.amp - delta * 3); playerSnowman.setPerform(perf.amp > 0 ? { pat: perf.amp, sway: perf.amp, arms: perf.amp, t: now } : null); }
      return;
    }
    perf.timer += delta;
    if (perf.phase !== 'stop' && (!wanderActive || shockState.active || musicState.panelOpen)) stopPerformance(true); // モードが変わった・感電・プレイヤーが演奏を始めた
    if (perf.phase === 'sit') {
      const want = Math.atan2(perf.target.x - wander.pos.x, perf.target.z - wander.pos.y);
      wander.holdHeading = want; // 演奏する自然物のほうを向く
      let d = want - wander.heading; d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
      if (!perf.placed && (d < 0.25 || perf.timer > 2.5)) { placeNpcKeyboard(); emoteBrain.request('sit'); perf.placed = true; perf.timer = 0; }
      else if (perf.placed) { npcKb.tick(kbBattery.state(), now); if ((emoteBrain.isSitting() && perf.timer > 0.6) || perf.timer > 4.5) { perf.phase = 'play'; perf.timer = 0; } }
    } else if (perf.phase === 'play') {
      emoteBrain.keepSitting(); npcKb.tick(kbBattery.state(), now);
      if (rainWatch.update(delta, weather.getRainIntensity())) { stopPerformance(true); return; } // 雨: 小雨は弾き続ける。雨は数秒〜10秒、強い雨は1〜3秒で中断
      const ni = musicInstrument(), p = playerSnowman.group.position, ev = perf.player.advance(delta);
      if (ni) { ni.setRemotePosition(sfxRelative(p.x, p.y + 0.5, p.z)); }
      for (const e of ev) {
        const n = e.note;
        if (e.type === 'on') { if (ni) ni.noteOn(n.s || perf.place, n.n, n.v, { remote: true }); npcKb.setKeyDown(foldKey(n.n), true); }
        else { if (ni) ni.noteOff(n.n); npcKb.setKeyDown(foldKey(n.n), false); }
      }
      perf.amp += (1 - perf.amp) * Math.min(1, delta * 2.5); // 足をパタパタ・頭を優しく振って、楽しそうに
      playerSnowman.setPerform({ pat: perf.amp, sway: perf.amp, arms: perf.amp, t: now });
      if (perf.player.isDone()) stopPerformance(false);
    } else if (perf.phase === 'stop') {
      perf.amp = Math.max(0, perf.amp - delta * 3); playerSnowman.setPerform(perf.amp > 0 ? { pat: perf.amp, sway: perf.amp, arms: perf.amp, t: now } : null);
      if (!emoteBrain.isBusy() || perf.timer > 3.5) finishPerformance();
    }
  }

  // ================================================================
  // v1.105: 立体音響 第3段階。きまりは audio-fx.js。
  //   遮蔽: 聞き手(カメラ)と音源のあいだに、丘・木の幹・葉の茂みがあると、少し小さく・こもらせる(完全には消さない)。
  //   環境: 聞き手のいる所(森・川辺・雪原・開けた所)に合わせて、残響の量と明るさを変える。
  // ================================================================
  const fxState = { occAt: 0, envAt: 0, env: '' };
  const _fxCam = new THREE.Vector3();
  function updateAudioFx(delta) {
    if (!audioOn || !window.SoundEngine || !window.SoundEngine.setProfileOcclusion) return;
    const now = clock.elapsedTime, SE = window.SoundEngine;
    if (now - fxState.occAt > 0.25) { // 遮蔽: 0.25秒ごと
      fxState.occAt = now; camera.getWorldPosition(_fxCam); refreshCameraSolids();
      const cyls = [], spheres = []; for (const sh of snowShapes) { if (sh.shape === 'cyl' && (sh.kind === 'trunk' || sh.kind === 'rock')) cyls.push(sh); else if (sh.shape === 'sphere') spheres.push(sh); }
      const opts = { heightAt: terrainHeightAt, cyls, spheres }, occ = (p) => (p && now - p.at < 0.6 ? occlusionAmount(_fxCam, p, opts) : 0);
      SE.setProfileOcclusion('fire', occ(audioWorld.fire)); SE.setProfileOcclusion('river', occ(audioWorld.river)); SE.setProfileOcclusion('bees', occ(audioWorld.bees)); SE.setProfileOcclusion('star', occ(audioWorld.star));
      const ni = musicInstrument();
      if (ni && ni.setRemoteOcclusion) { // 演奏している場所(置いたキーボード・雪だるま)
        const src = perf.active && perf.phase === 'play' ? playerSnowman.group.position : station.active ? playKb.group.position : null;
        ni.setRemoteOcclusion(src ? occlusionAmount(_fxCam, { x: src.x, y: src.y + 0.5, z: src.z }, opts) : 0);
      }
    }
    if (now - fxState.envAt > 1.0) { // 環境: 1秒ごと
      fxState.envAt = now; camera.getWorldPosition(_fxCam);
      let trees = 0; for (const t of livingTreePositions) if (Math.hypot(t.x - _fxCam.x, t.z - _fxCam.z) < 14) trees++;
      const env = classifyEnvironment({ trees, riverClearance: riverClearance(_fxCam.x, _fxCam.z), snowDepth: weather.getSnowDepth() });
      if (env.name !== fxState.env) { fxState.env = env.name; SE.setEnvironment(env); const ni = musicInstrument(); if (ni && ni.setEnvironment) ni.setEnvironment(env); debugLog.log('audio.environment', { env: env.name, trees }); }
    }
  }
  function updateMusic(delta) {
    const open = station.active, now = clock.elapsedTime;
    updateStationAim(); // 視線が3Dキーボードに合っていれば、歩かず、PCキーで弾ける
    // 電池: 弾いている間(最後の音から10秒まで)だけ、現実の時間で減る
    const playing = open && (musicRt.held.size > 0 || now - musicRt.lastNoteAt < PLAY_GRACE_SEC);
    { const ni0 = musicInstrument(); if (ni0 && !musicRt.remoteSet && ni0.setRemoteDefault) { ni0.setRemoteDefault(true); musicRt.remoteSet = true; } } // v1.103: キーボードの音は、いつも、キーボードのある場所から聞こえる(遠い・近いの、音響の原理に従う)
    updatePerformance(delta); // v1.101: 雪だるまの演奏
    const saved = musicMemory.tick(now); // 最後の音から5秒たったら、自動で1曲として保存される(パネルを閉じたあとも)
    if (saved) debugLog.log('music.songSaved', { place: saved.song.place, notes: saved.song.notes.length, evicted: saved.evicted });
    const ev = kbBattery.tick(delta, playing);
    if (ev === 'low') showPlaceNotice(tr('music.batteryLow'));
    else if (ev === 'dead') { // なくなった電池は、使い終わった電池として持ち物へ戻る
      kbBattery.eject(); if (inventory.canAdd('battery_spent', 1)) inventory.add('battery_spent', 1);
      showPlaceNotice(tr('music.batteryDead')); const ni = musicInstrument(); if (ni) ni.allOff();
      debugLog.log('music.batteryDead', {});
    }
    const st = kbBattery.state(), fr = kbBattery.fraction(), key = st + ':' + Math.round(fr * 50);
    if (key !== musicRt.condKey) { musicRt.condKey = key; const ni = musicInstrument(); if (ni && ni.setCondition) ni.setCondition(degradation(fr, st)); } // 音量・歪み・途切れ
    if (!open) return;
    { const ni1 = musicInstrument(), g = playKb.group.position; if (ni1 && ni1.setRemotePosition) ni1.setRemotePosition(sfxRelative(g.x, g.y + 0.1, g.z)); } // v1.103: 演奏中のキーボードの位置
    playKb.tick(st, now); // 光る(電池が入っている間)/点滅(少ない)/光らない(なくなった)
    if (now - musicRt.targetAt > 0.25) { // ケーブル: キーボードと、演奏している自然物をつなぐ(雪が積もる・溶けるのに合わせて、置く高さも直す)
      musicRt.targetAt = now; playKb.group.position.y = stationGroundY(station.x, station.z); playKb.group.updateMatrixWorld(true);
      const tg = station.target; playKb.cableAnchor.getWorldPosition(musicRt.anchor);
      if (tg && Math.hypot(tg.x - musicRt.anchor.x, tg.z - musicRt.anchor.z) < 18) kbCable.set(musicRt.anchor, tg); else kbCable.hide();
    }
  }

  // --- v1.92: 地形に落ちている「たたんだテント」。キャンプの跡地(最初のひらけた場所)に1つ。長押しで拾う。拾ったら、ゆるやかな所に置ける。 ---
  // v1.146: 機能スイッチ(js/feature-flags.js の tentBundle)でオフにしてある。オフの間は、世界に出さず、拾えない。コードは、そのまま。
  //   セーブの「拾った」記録は、オフの間も、そのまま持ち越す(あとで、オンに戻した時に、拾った人のテントが、また出ないように)。
  const tentBundle = { x: campX + 1.7, z: campZ - 1.1, yaw: 0.55, taken: false, enabled: FEATURES.tentBundle, savedTaken: false, mesh: FEATURES.tentBundle ? createTentBundleMesh() : new THREE.Group(), iid: null };
  tentBundle.mesh.rotation.y = tentBundle.yaw;
  if (tentBundle.enabled) scene.add(tentBundle.mesh);
  function placeTentBundle(snowDepth) { // 雪が積もっても、雪面の上に乗っている
    if (!tentBundle.enabled) return;
    tentBundle.mesh.position.set(tentBundle.x, terrainHeightAt(tentBundle.x, tentBundle.z) + Math.max(0, snowDepth - 0.05), tentBundle.z);
  }
  placeTentBundle(0);
  function takeTentBundle() {
    if (!tentBundle.enabled) return false;
    if (tentBundle.taken) return false;
    tentBundle.taken = true; scene.remove(tentBundle.mesh); interaction.unregister(tentBundle.iid);
    return true;
  }
  if (tentBundle.enabled) tentBundle.iid = interaction.register({
    kind: 'tentBundle',
    getPosition: () => ({ x: tentBundle.x, y: tentBundle.mesh.position.y + TENT_BUNDLE.radius, z: tentBundle.z }),
    radius: 0.9,
    canInteract: () => !tentBundle.taken,
    onHold: () => {
      if (tentBundle.taken) return;
      if (!inventory.canAdd('tent', 1)) { showPlaceNotice(tr('notice.bagFull')); return; }
      const s = sfx(); if (s) s.itemPickup('tent', sfxRelative(tentBundle.x, tentBundle.mesh.position.y + 0.2, tentBundle.z));
      takeTentBundle(); inventory.add('tent', 1);
      debugLog.log('tent.collected', {});
    },
  });

  // --- v1.128: 地形に落ちている「ドールハウス」。キャンプの跡地(最初のひらけた場所)に1つ。長押しで拾う。拾ったら、好きな所(ゆるやかな所)に置ける。置いてクリックすると、屋根が開いて、部屋の模様替えの画面。 ---
  const dollhouseLying = { x: campX - 1.2, z: campZ - 2.2, yaw: 0.35, taken: false, d: createDollhouse(), iid: null };
  dollhouseLying.d.group.rotation.order = 'YXZ'; dollhouseLying.d.group.rotation.set(0.11, dollhouseLying.yaw, -0.2); // v1.129: 落ちている間は、少し斜めに傾き、地面に、半分ほど、埋まっている
  scene.add(dollhouseLying.d.group);
  function placeDollhouseLying(snowDepth) { // 四隅の、いちばん低い高さに合わせる(斜面では、高い側を埋める)。雪が積もっても、雪面の上に乗っている
    const o = dollhouseLying, cx = Math.cos(o.yaw), sx = Math.sin(o.yaw), hw = (DOLLHOUSE.width + 0.2) / 2, hd = (DOLLHOUSE.depth + 0.2) / 2; let h = terrainHeightAt(o.x, o.z);
    for (const [lx, lz] of [[hw, hd], [-hw, hd], [hw, -hd], [-hw, -hd]]) h = Math.min(h, terrainHeightAt(o.x + lx * cx + lz * sx, o.z - lx * sx + lz * cx));
    o.d.group.position.set(o.x, h - 0.32 + Math.max(0, snowDepth - 0.05), o.z); // 土台から、約0.3m、埋まっている
  }
  placeDollhouseLying(0);
  function takeDollhouseLying() {
    if (dollhouseLying.taken) return false;
    dollhouseLying.taken = true; scene.remove(dollhouseLying.d.group); interaction.unregister(dollhouseLying.iid); dollhouseLying.d.dispose();
    return true;
  }
  dollhouseLying.iid = interaction.register({
    kind: 'dollhouseLying',
    getPosition: () => ({ x: dollhouseLying.x, y: dollhouseLying.d.group.position.y + 0.95, z: dollhouseLying.z }),
    radius: 1.3,
    canInteract: () => !dollhouseLying.taken,
    onHold: () => {
      if (dollhouseLying.taken) return;
      if (!inventory.canAdd('dollhouse', 1)) { showPlaceNotice(tr('notice.bagFull')); return; }
      const s = sfx(); if (s) s.itemPickup('dollhouse', sfxRelative(dollhouseLying.x, dollhouseLying.d.group.position.y + 0.3, dollhouseLying.z));
      takeDollhouseLying(); inventory.add('dollhouse', 1);
      debugLog.log('dollhouse.collected', {});
    },
  });

  // --- v1.150: 地形に落ちている家具。初期セット以外の家具は、川の両岸に、少し埋まって落ちている(部屋の部品の複製。部屋と同じ大きさ)。周りが、少し光る。長押しで拾うと、「しまってある家具」に入る。 ---
  //   MIDIキーボードは、スポーン地点のそばの、既存の拾えるキーボード。ドールハウスも、既存。ここの17点は、それ以外。
  const furnitureAvoid = [{ x: campX, z: campZ, r: campClear + 6 }, { x: kbPickup.x, z: kbPickup.z, r: 8 }, ...remnantPlans.map((r) => ({ x: r.x, z: r.z, r: 5 }))];
  const furniturePlans = planFurnitureDrops({
    seed: remnantSeed, radius: PLAYABLE_RADIUS * 0.9, avoid: furnitureAvoid,
    isFree: (x, z) => {
      if (Number.isFinite(getWaterSurfaceAt(x, z, terrainHeightAt))) return false;
      const h = terrainHeightAt(x, z);
      if (Math.abs(terrainHeightAt(x + 1.4, z) - h) > 0.6 || Math.abs(terrainHeightAt(x, z + 1.4) - h) > 0.6) return false; // 急な斜面には置かない
      for (const o of collisionObstacles) if (Math.hypot(x - o.x, z - o.z) < o.radius + 1.6) return false;
      return true;
    },
    riverInfo: (x, z) => { const n = nearestRiverPoint(x, z, riverSamplesForAvoid); return { distance: Math.hypot(x - n.x, z - n.z) - getWaterEdgeDistance(n.width), side: n.tangentX * (z - n.z) - n.tangentZ * (x - n.x) >= 0 ? 1 : -1 }; },
  });
  const furnitureField = createFurnitureField({ scene, plans: furniturePlans, terrainHeightAt, cloneFurniture: (id) => (options.cloneFurniture ? options.cloneFurniture(id, { world: true }) : null) });
  /** v1.154: インベントリ・チェストの中に有る、家具アイテムの、家具 id(家具リストへ、つき合わせる用)。 */
  function furnitureIdsInStorage() {
    const out = new Set(); const scan = (arr) => { for (const s of arr || []) { const f = s && furnitureIdOfItem(s.id); if (f) out.add(f); } };
    const snap = inventory.snapshot ? inventory.snapshot() : null; if (snap) { scan(snap.main); scan(snap.hotbar); if (snap.cursor) scan([snap.cursor]); }
    for (const pc of placedChests) { try { scan(pc.storage.contents()); } catch (e) { /* 読めなければ、飛ばす */ } }
    return [...out];
  }
  furnitureField.setOnItem((it) => {
    const furnReg = {
      kind: 'furniture',
      getPosition: () => ({ x: it.x, y: it.root.position.y + Math.max(0.15, it.height * 0.55), z: it.z }),
      radius: Math.max(0.8, it.radius * 1.1),
      canInteract: () => !it.taken,
      onHold: () => {
        if (it.taken) return;
        const itemId = furnitureItemId(it.id);
        if (!inventory.canAdd(itemId, 1)) { showPlaceNotice(tr('notice.bagFull')); return; } // v1.154: 持ち物がいっぱいなら、拾えない
        const s = sfx(); if (s) s.itemPickup('tent', sfxRelative(it.x, it.root.position.y + 0.2, it.z));
        if (furnitureField.take(it.id)) {
          inventory.add(itemId, 1); // v1.154: 家具アイテムになって、インベントリに入る(チェストにも入れられる)
          interaction.unregister(it.iid);
          showPlaceNotice(tr('notice.furnitureGot', { n: furnitureName(it.id, getLang()) })); // 「しまってある家具」に入った
          debugLog.log('furniture.collected', { id: it.id });
          if (options.onFurnitureCollected) { try { options.onFurnitureCollected(it.id); } catch (e) { /* 家具リストに入れられなくても、続ける */ } }
        }
      },
    };
    furnReg.onInteract = furnReg.onHold; // v1.162: 長押しだけでなく、クリックでも、拾える
    it.iid = interaction.register(furnReg);
  });

  // --- v1.94: 雪玉。雪が積もると、どこの雪面からでも、何も持たずに長押しで集められる(押し続ければ、続けて集まる)。 ---
  //   集めた所の雪面は少しへこみ、5秒で元に戻る。雪玉は、手に持ってクリックで投げられる。持ち物の中の雪玉は、雪のない暖かい時期に溶ける(チェストの中は溶けない)。
  const snowDents = createPressField({ max: SNOW_DENT_MAX, restoreSec: SNOWBALL.dentSec });
  const SNOW_PUFF_MAX = 48;
  const puffGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
  const puffMat = new THREE.MeshBasicMaterial({ color: 0xf6faff });
  const puffs = Array.from({ length: SNOW_PUFF_MAX }, () => { const m = new THREE.Mesh(puffGeo, puffMat); m.visible = false; scene.add(m); return { mesh: m, vx: 0, vy: 0, vz: 0, life: 0 }; });
  let puffNext = 0;
  /** 雪のしぶき(小さな白い粒が、ぱっと散って落ちる) */
  function spawnSnowPuff(x, y, z, n, spread) {
    for (let i = 0; i < n; i++) {
      const p = puffs[puffNext]; puffNext = (puffNext + 1) % SNOW_PUFF_MAX;
      const a = Math.random() * Math.PI * 2, sp = (0.3 + Math.random() * 0.7) * spread;
      p.vx = Math.cos(a) * sp; p.vz = Math.sin(a) * sp; p.vy = 1.2 + Math.random() * 1.6; p.life = 0.45 + Math.random() * 0.25;
      p.mesh.position.set(x, y, z); p.mesh.scale.setScalar(0.7 + Math.random() * 0.8); p.mesh.visible = true;
    }
  }
  const snowGround = (x, z) => terrainHeightAt(x, z) + weather.getSnowDepth();
  const snowballs = [];
  const snowballGeo = new THREE.SphereGeometry(SNOWBALL.radius, 8, 6);
  const snowballMat = new THREE.MeshToonMaterial({ color: 0xf6faff, gradientMap: getToonGradientMap() });
  const _throwDir = new THREE.Vector3();
  function throwSnowball() {
    if (snowballs.length >= SNOWBALL.maxActive || !inventory.remove('snowball', 1)) return false;
    camera.getWorldDirection(_throwDir);
    const v = throwVelocity(_throwDir);
    const mesh = new THREE.Mesh(snowballGeo, snowballMat); mesh.castShadow = true;
    const b = { mesh, x: camera.position.x + _throwDir.x * 0.6, y: camera.position.y + _throwDir.y * 0.6 - 0.15, z: camera.position.z + _throwDir.z * 0.6, ...v, age: 0 };
    mesh.position.set(b.x, b.y, b.z); scene.add(mesh); snowballs.push(b);
    const s = sfx(); if (s && s.snowThrow) s.snowThrow(sfxRelative(b.x, b.y, b.z));
    return true;
  }
  // --- v1.96: 雪玉の当たり判定と、当たった物ごとの反応 ---
  //   当たる物: 木の幹と葉・岩・かまくら(入口は通り抜けられる)・置いた物ぜんぶ・焚き火・星の松明・たたんだテント。かまくらは傷つかない。
  //   反応: 川=チャポン+水飛沫+波紋 / 草・花=少し倒れて約3秒で戻る / 焚き火=一瞬消えかかって戻る / 星の松明=しなって「ぶるん」+光の点滅+鐘(音程ランダム) / 蝶・蜂=必ずよける
  const snowShapes = [];
  const snowTapGrass = createPressField({ max: 14, restoreSec: 3 });
  const snowTapFlowers = createPressField({ max: 8, restoreSec: 3 });
  const bigLeaf = { rPer: bigTreeBuilt.canopyRadius / BIG_TREE_SCALE, topPer: bigTreeBuilt.canopyTop / BIG_TREE_SCALE }; // 木の葉の茂みの大きさ(スケール1あたり)
  function rebuildSnowballShapes() {
    snowShapes.length = 0;
    for (const c of worldColliders) snowShapes.push({ shape: 'cyl', kind: c.id.startsWith('rock') ? 'rock' : 'trunk', x: c.x, z: c.z, y0: c.y - c.height / 2, y1: c.y + c.height / 2, r: c.radius });
    if (leafCover() > 0.3) { // 葉が茂っている間は、木の葉の茂みにも当たる
      for (const tr of livingTreePositions) {
        const r = bigLeaf.rPer * tr.scale * 0.8, g = terrainHeightAt(tr.x, tr.z);
        snowShapes.push({ shape: 'sphere', kind: 'leaves', x: tr.x, z: tr.z, cy: g + bigLeaf.topPer * tr.scale - r, r });
      }
    }
    for (const it of placedItems) {
      const y0 = it.mesh.position.y;
      if (it.igloo) { // かまくら: 殻に当たる。入口からは入れる。溶けて固体でなくなったら当たらない
        if (iglooIsSolid(it.melt)) { const R = it.igloo.outerRadius * iglooScale(it.melt); snowShapes.push({ shape: 'dome', kind: 'igloo', x: it.x, z: it.z, baseY: y0, r: R, innerR: R * 0.8, doorYaw: it.mesh.rotation.y, doorHalf: it.igloo.doorwayHalfAngle, doorH: R * 0.6, ref: it }); }
        continue;
      }
      if (it.fire) { snowShapes.push({ shape: 'cyl', kind: it.fire.isLit() ? 'fire' : 'solid', x: it.x, z: it.z, y0, y1: y0 + 0.95, r: 0.5, ref: it }); continue; }
      if (it.itemId === 'star_torch') { snowShapes.push({ shape: 'cyl', kind: 'torch', x: it.x, z: it.z, y0, y1: y0 + 1.35, r: 0.17, ref: it }); continue; }
      const solid = SOLID_PLACED[it.itemId];
      const h = it.itemId === 'tent' ? 1.9 : it.chest ? 0.85 : it.itemId === 'crafting_table' ? 1.0 : 0.5;
      snowShapes.push({ shape: 'cyl', kind: 'solid', x: it.x, z: it.z, y0, y1: y0 + h, r: solid ? solid.footprint * 0.9 : 0.3, ref: it });
    }
    if (tentBundle.enabled && !tentBundle.taken) snowShapes.push({ shape: 'cyl', kind: 'solid', x: tentBundle.x, z: tentBundle.z, y0: tentBundle.mesh.position.y, y1: tentBundle.mesh.position.y + 0.5, r: 0.6 });
    if (!dollhouseLying.taken) snowShapes.push({ shape: 'cyl', kind: 'solid', x: dollhouseLying.x, z: dollhouseLying.z, y0: dollhouseLying.d.group.position.y, y1: dollhouseLying.d.group.position.y + 1.2, r: 1.0 }); // v1.128
  }
  const snowballEnv = {
    groundAt: snowGround,
    hitAt: (x, y, z) => findHit(snowShapes, x, y, z, SNOWBALL.radius),
    obstacleAt: (x, y, z) => { if (y > terrainHeightAt(x, z) + 2.2) return false; for (const o of collisionObstacles) if (Math.hypot(x - o.x, z - o.z) < o.radius + SNOWBALL.radius) return true; return false; }, // 形のない置いた物・倒木などの、低い所の予備の判定
    waterAt: (x, z) => dryWaterSurfaceAt(x, z),
  };
  // 水飛沫(川に落ちた時の、青白い粒)
  const SPLASH_MAX = 40;
  const splashGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
  const splashMat = new THREE.MeshBasicMaterial({ color: 0xd6ecff });
  const splashDrops = Array.from({ length: SPLASH_MAX }, () => { const m = new THREE.Mesh(splashGeo, splashMat); m.visible = false; scene.add(m); return { mesh: m, vx: 0, vy: 0, vz: 0, life: 0 }; });
  let splashNext = 0;
  function spawnWaterSplash(x, y, z, n) {
    for (let i = 0; i < n; i++) {
      const p = splashDrops[splashNext]; splashNext = (splashNext + 1) % SPLASH_MAX;
      const a = Math.random() * Math.PI * 2, sp = 0.3 + Math.random() * 1.1;
      p.vx = Math.cos(a) * sp; p.vz = Math.sin(a) * sp; p.vy = 2.4 + Math.random() * 2.6; p.life = 0.55 + Math.random() * 0.35;
      p.mesh.position.set(x, y, z); p.mesh.scale.setScalar(0.7 + Math.random() * 0.9); p.mesh.visible = true;
    }
  }
  function snowballHitKind(b, hit) { return hit === 'water' ? 'water' : hit === 'ground' ? 'ground' : (b.hit && b.hit.kind) || 'solid'; }
  /** 当たった物ごとの反応 */
  function onSnowballHit(b, hit) {
    const kind = snowballHitKind(b, hit), x = b.x, z = b.z, s = sfx();
    const rel = sfxRelative(b.x, b.y, b.z);
    if (kind === 'water') { // 川: チャポン・水飛沫・波紋
      const wy = Number.isFinite(snowballEnv.waterAt(x, z)) ? snowballEnv.waterAt(x, z) : b.y;
      spawnWaterSplash(x, wy + 0.05, z, 16);
      let tx = 0, tz = 0; try { const nr = nearestRiverPoint(x, z, riverSamplesForAvoid); tx = nr.tangentX || 0; tz = nr.tangentZ || 0; } catch (e) { /* 向きがなくても波紋は出る */ }
      spawnWaterRipple(x, z, tx, tz); spawnWaterRipple(x + (Math.random() - 0.5) * 0.25, z + (Math.random() - 0.5) * 0.25, tx, tz);
      if (s && s.waterPlop) s.waterPlop(rel);
      return;
    }
    spawnSnowPuff(x, Math.max(b.y, snowGround(x, z)), z, 12, kind === 'ground' ? 2.0 : 2.0);
    if (s && s.snowHit) s.snowHit(rel);
    if (kind === 'ground') { // 草・花: 当たった所が少し倒れて、約3秒で元に戻る
      const sd = weather.getSnowDepth();
      if (sd < 0.5) {
        const id = snowTapGrass.add(x, z, 0.9); snowTapGrass.release(id, clock.elapsedTime);
        const fid = snowTapFlowers.add(x, z, 1.1); snowTapFlowers.release(fid, clock.elapsedTime);
      }
      return;
    }
    const ref = b.hit && b.hit.ref;
    if (kind === 'fire' && ref) { ref.fireHitAge = 0; return; } // 焚き火: 一瞬消えかかる(すぐ戻る)
    if (kind === 'torch' && ref) { // 星の松明: しなって「ぶるん」。光が点滅。鐘が鳴る(音程はランダム)
      const sp = Math.hypot(b.vx, b.vz) || 1, wx = b.vx / sp, wz = b.vz / sp, yaw = ref.mesh.rotation.y;
      ref.sway = ref.sway || newSway();
      hitSway(ref.sway, Math.cos(yaw) * wx - Math.sin(yaw) * wz, Math.sin(yaw) * wx + Math.cos(yaw) * wz);
      ref.torchAge = 0;
      const bells = starBells(); if (bells) { bells.setListenerRelativePosition(rel.x, rel.y, rel.z); bells.playHit(); }
    }
    // かまくら・木・岩・置いた物: 傷つかず、雪玉が砕けて散るだけ
  }
  function updateSnowballs(delta) {
    if (snowballs.length) rebuildSnowballShapes();
    for (let i = snowballs.length - 1; i >= 0; i--) {
      const b = snowballs[i];
      b.hit = null;
      const hit = stepSnowball(b, delta, snowballEnv);
      b.mesh.position.set(b.x, b.y, b.z);
      if (!hit) continue;
      if (hit !== 'timeout') onSnowballHit(b, hit);
      scene.remove(b.mesh); snowballs.splice(i, 1);
    }
    // 蝶・蜂は、飛んでくる雪玉を、必ずよける
    if (pollinators && pollinators.setThreats) pollinators.setThreats(snowballs.map((b) => ({ x: b.x, y: b.y, z: b.z, v: { x: b.vx, y: b.vy, z: b.vz } })));
    for (const p of puffs) {
      if (!p.mesh.visible) continue;
      p.life -= delta;
      if (p.life <= 0) { p.mesh.visible = false; continue; }
      p.vy -= 9.0 * delta; p.mesh.position.x += p.vx * delta; p.mesh.position.y += p.vy * delta; p.mesh.position.z += p.vz * delta;
    }
    for (const p of splashDrops) {
      if (!p.mesh.visible) continue;
      p.life -= delta;
      if (p.life <= 0) { p.mesh.visible = false; continue; }
      p.vy -= 9.8 * delta; p.mesh.position.x += p.vx * delta; p.mesh.position.y += p.vy * delta; p.mesh.position.z += p.vz * delta;
    }
  }
  // 雪面を集める(長押し)
  const gather = { active: false, start: 0, x: 0, z: 0 };
  function gatherTarget() { // 狙った雪面(届く範囲・水の上でない所)。なければ null
    if (weather.getSnowDepth() < SNOWBALL.minDepth || !snowCapMesh.visible) return null;
    const t = aimGroundPoint();
    if (!t || Math.hypot(t.x - playerSnowman.group.position.x, t.z - playerSnowman.group.position.z) > SNOWBALL.reach) return null;
    if (Number.isFinite(dryWaterSurfaceAt(t.x, t.z))) return null;
    return t;
  }
  function startGather() {
    const sel = inventory.getSelected();
    if (sel === 'snowball') return throwSnowball(); // 雪玉を持っている時は、投げる
    if (interaction.getFocusedKind()) return false; // 狙っている物があれば、そちらを優先
    if (weather.getSnowDepth() < SNOWBALL.minDepth || !snowCapMesh.visible) return false;
    const t = gatherTarget(); if (!t) return false;
    if (!canGather({ depth: weather.getSnowDepth(), selected: sel })) { showPlaceNotice(tr('notice.snowNeedEmptyHand')); return false; }
    gather.active = true; gather.start = performance.now(); gather.x = t.x; gather.z = t.z;
    return true;
  }
  function stopGather() { gather.active = false; }
  function collectSnow(x, z) {
    if (!inventory.canAdd('snowball', 1)) { showPlaceNotice(tr('notice.bagFull')); stopGather(); return; }
    inventory.add('snowball', 1);
    const id = snowDents.add(x, z, SNOWBALL.dentRadius); snowDents.release(id, clock.elapsedTime); // へこませて、すぐ埋まり始める
    spawnSnowPuff(x, snowGround(x, z) + 0.05, z, 8, 1.2);
    const s = sfx(); if (s && s.snowGather) s.snowGather(sfxRelative(x, snowGround(x, z), z));
    debugLog.log('snowball.gathered', { x: +x.toFixed(1), z: +z.toFixed(1) });
  }
  let gatherProgress = 0;
  function updateGather() {
    gatherProgress = 0;
    if (!gather.active) return;
    const t = gatherTarget();
    if (!t || inventory.getSelected() || mode !== 'walk') { stopGather(); return; } // 目を離す・手に物を持つ・雪が消えたら、やめる
    if (Math.hypot(t.x - gather.x, t.z - gather.z) > 1.0) { gather.x = t.x; gather.z = t.z; gather.start = performance.now(); } // 別の所を狙ったら、数え直す
    const p = (performance.now() - gather.start) / (SNOWBALL.gatherSec * 1000);
    if (p >= 1) { collectSnow(gather.x, gather.z); gather.start = performance.now(); gather.x = t.x; gather.z = t.z; gatherProgress = 0; } // 押し続ければ、続けて集まる
    else gatherProgress = p;
  }
  // 持ち物の雪玉の溶け具合(雪のない暖かい時期だけ)
  let snowballMeltTimer = 0;
  function updateSnowballMelt(delta) {
    const r = nextMelt({ timer: snowballMeltTimer, delta, depth: weather.getSnowDepth(), snowing: weather.getWeather() === 'snow', count: inventory.count('snowball') });
    snowballMeltTimer = r.timer;
    if (r.melted && inventory.remove('snowball', 1)) { showPlaceNotice(tr('notice.snowballMelted')); debugLog.log('snowball.melted', {}); }
  }
  // ================================================================
  // v1.103: 川の安全。見守りモードの雪だるまが、川岸から川(の穴)に降りて、出られなくなる事故への対策。
  //   予防: 水際から RIVER_MARGIN(2.2m)より近くへは、近づかない(位置の更新で止める)。弾き語りの場所も、岸から離れた所を選ぶ。
  //   救出: 水際(水の中・岸の穴)に、一定時間いたままなら、近くの安全な地面へ、ぽんっと移す(必ず抜け出せる最後の手段)。
  // ================================================================
  function riverClearance(x, z) { const r = distanceToRiver(x, z, riverSamplesForAvoid); return r.distance - getWaterEdgeDistance(r.width); }
  const riverRescue = { t: 0, still: 0, lastX: 0, lastZ: 0, total: 0, glide: null };
  /** 川の穴(岸が囲んで、周りより低い所)にいるか。 */
  function inRiverPit(x, z) {
    const h = terrainHeightAt(x, z); let higher = 0;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; if (terrainHeightAt(x + Math.cos(a) * 3, z + Math.sin(a) * 3) - h > 0.9) higher++; }
    return higher >= 3;
  }
  function findSafeLandNear(x, z) { // 水際から3.2m以上離れた、いちばん近い安全な地面
    let best = null, bd = 1e9;
    for (let r = 3; r <= 34; r += 1.5) {
      for (let k = 0; k < 20; k++) {
        const a = (k / 20) * Math.PI * 2 + r * 0.37, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (Math.hypot(px, pz) > PLAYABLE_RADIUS - 2 || riverClearance(px, pz) < RIVER_SAFE || traversal.isWaterBlocked(px, pz, null) || inRiverPit(px, pz)) continue;
        const q = sanitizeWaypoint(px, pz); if (!q || riverClearance(q.x, q.z) < RIVER_SAFE) continue;
        const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; best = q; }
      }
      if (best) return best;
    }
    return null;
  }
  const GLIDE_SPEED = 3.2; // 抜け出す時の、歩く速さ(m/秒)
  function updateRiverSafety(delta) {
    const gl = riverRescue.glide;
    if (gl) { // 抜け出し中: 岸の上の地面へ、歩いて(よじ登って)上がる。瞬間移動はしない
      if (!wanderActive || shockState.active) { riverRescue.glide = null; return; }
      const px = wander.pos.x, pz = wander.pos.y, dx = gl.x - px, dz = gl.z - pz, d = Math.hypot(dx, dz);
      gl.t += delta;
      if (d < 0.5 || gl.t > 12) { riverRescue.glide = null; wander.holdHeading = null; wander.waiting = true; wander.waitTimer = 0.8; wander.waitElapsed = 0; wander.walking = false; return; }
      const step = Math.min(d, GLIDE_SPEED * delta); wander.pos.set(px + (dx / d) * step, pz + (dz / d) * step);
      wander.heading = stepHeading(wander.heading, Math.atan2(dx, dz), 8, delta); wander.walking = true; // 歩く動きのまま
      return;
    }
    if (!wanderActive || shockState.active || perf.active) { riverRescue.t = 0; riverRescue.still = 0; return; }
    riverRescue.t += delta; if (riverRescue.t < 1) return; const dt = riverRescue.t; riverRescue.t = 0;
    const x = wander.pos.x, z = wander.pos.y, c = riverClearance(x, z);
    const moved = Math.hypot(x - riverRescue.lastX, z - riverRescue.lastZ); riverRescue.lastX = x; riverRescue.lastZ = z;
    const inWater = c < 0.1; // 水の中にいる(雪だるまは、自分では、入らない)
    const resting = emoteBrain.isBusy() || wander.waiting || !wander.walking; // 休んでいる・座っている・待っている・演奏の支度中は、岸辺で過ごしているだけ(自然な姿)。助けない
    const stuck = !resting && moved < 0.45 && c < RIVER_MARGIN + 1.2 && inRiverPit(x, z); // 歩こうとしているのに、岸の穴から、進めない
    if (!inWater && !stuck) { riverRescue.still = 0; return; }
    riverRescue.still += dt; if (riverRescue.still < (inWater ? 3 : 8)) return; // 水の中は、3秒。穴で進めない時は、8秒
    const dest = findSafeLandNear(x, z); riverRescue.still = 0;
    if (!dest) return;
    riverRescue.total++; riverRescue.glide = { x: dest.x, z: dest.z, t: 0 };
    wander.legs = []; endTasks(); resetEscapeWatch(); resetStuckCheck();
    wander.waiting = true; wander.waitTimer = 9999; wander.holdHeading = null; // 抜け出すまで、ほかの行き先を選ばない
    activityLog.event('riverRescue', { from: { x: +x.toFixed(1), z: +z.toFixed(1) }, to: { x: +dest.x.toFixed(1), z: +dest.z.toFixed(1) }, total: riverRescue.total, inWater });
  }

  // ================================================================
  // v1.96: 雨宿り・落雷・感電(見守りモードだけ)。きまりは storm-events.js。
  //   雨が降りはじめると、時々、大きな木の下で雨宿りする(樹冠の下は雨が降らない)。
  //   雷雨の夜に、約25%の確率で、その夜に1回だけ、一番大きな木へ落ちる。その木の下にいたら感電する。
  // ================================================================
  const rainOnset = createRainOnset();
  const strikePlanner = createStrikePlanner();
  const umbrella = { bottomY: null, cover: -1 };
  function updateRainUmbrella() {
    if (umbrella.bottomY === null) { // 大木の樹冠の底(ここより下には、雨が降らない)
      bigTree.updateMatrixWorld(true);
      const bb = new THREE.Box3(); for (const m of bigTreeBuilt.canopyBlobs) bb.expandByObject(m);
      umbrella.bottomY = bb.min.y + (bb.max.y - bb.min.y) * 0.35;
    }
    const cover = Math.round(leafCover() * 20) / 20;
    if (cover !== umbrella.cover) { // 葉が減る(秋〜冬)ほど、傘は小さくなる
      umbrella.cover = cover;
      weather.setRainShelters(cover > 0.3 ? [{ x: treeCanopy.x, z: treeCanopy.z, radius: treeCanopy.radius * STORM.underFactor * cover, bottomY: umbrella.bottomY }] : []);
    }
  }
  const shockFrozen = () => shockState.active && !shockPose(shockState.age).walkable;
  function startShock() {
    if (shockState.active) return;
    shockState.active = true; shockState.age = 0; shockState.fled = false;
    if (emoteBrain.isBusy()) emoteBrain.request('stand');
    wander.walking = false;
    const g = playerSnowman.group.position, s = sfx(); if (s && s.zap) s.zap(sfxRelative(g.x, g.y + 0.8, g.z));
    debugLog.log('storm.shock', { x: +wander.pos.x.toFixed(1), z: +wander.pos.y.toFixed(1) });
  }
  function doStrike() { // 一番大きな木へ落雷。その下にいる雪だるまだけが感電する
    const topY = bigTree.position.y + bigTreeBuilt.canopyTop;
    weather.strikeAt(treeCanopy.x, topY, treeCanopy.z, 1);
    debugLog.log('storm.strike', {});
    if (wanderActive && snowmanUnderTree()) { startShock(); strikePlanner.notifyShock(clock.elapsedTime); }
  }
  let shelterDebugForce = false;
  function updateStormEvents(delta) {
    updateRainUmbrella();
    const night = getTimeOfDay(gameHour) === 'night';
    // --- 雨宿り ---
    const rain = weather.getRainIntensity();
    const onset = rainOnset.update(rain);
    if (!wanderActive) shelterInterest.timer = -1;
    else if ((onset || shelterDebugForce) && shelterInterest.timer < 0 && leafCover() > 0.5 && !shockState.active) {
      const delay = shelterDebugForce ? 0.5 : rollShelter({ asleep: emoteBrain.isSleeping() });
      shelterDebugForce = false;
      if (delay !== null) shelterInterest.timer = delay;
    }
    if (shelterInterest.timer >= 0) {
      shelterInterest.timer -= delta;
      if (shelterInterest.timer < 0) {
        shelterInterest.timer = -1;
        if (wanderActive && rain >= STORM.rainOff && !snowmanUnderTree()) {
          shelterInterest.active = true;
          if (wander.waiting && wander.holdHeading == null) wander.waitTimer = Math.min(wander.waitTimer, 0.8 + Math.random() * 1.8); // 待機中なら、気づいてほどなく歩き出す
        }
      }
    }
    // --- 落雷 ---
    if (strikePlanner.update({ now: clock.elapsedTime, storm: weather.getWeather() === 'storm', night, watching: wanderActive })) doStrike();
    // --- 感電の流れ ---
    if (shockState.active) {
      shockState.age += delta;
      const pose = shockPose(shockState.age);
      playerSnowman.setShock(pose);
      if (pose.phase === 'flee') {
        if (!shockState.fled) { // 起き上がったら、元気に逃げ出す
          shockState.fled = true; fleeNow.pending = true;
          wander.collectTask = null; wander.baseTask = null; wander.holdHeading = null; clearRestSpot();
          wander.waiting = true; wander.waitTimer = 0;
        }
        wander.speedMul = pose.fleeSpeedMul || 1;
      }
      if (shockState.age >= SHOCK_TOTAL || !wanderActive) { shockState.active = false; wander.speedMul = 1; playerSnowman.setShock(null); }
    }
  }

  function updateSnowStuff(delta) {
    updateSnowballs(delta);
    updateGather();
    updateSnowballMelt(delta);
    const t = clock.elapsedTime;
    if (snowDents.update(t)) { // へこみを、雪面のシェーダーへ渡す
      const list = snowDents.list(t), arr = snowDentUniform.value;
      for (let i = 0; i < list.length && i < SNOW_DENT_MAX; i++) arr[i].set(list[i].x, list[i].z, SNOWBALL.dentRadius, list[i].amount);
      snowDentCountUniform.value = Math.min(list.length, SNOW_DENT_MAX);
    }
  }

  interaction.register({
    kind: 'star',
    enabled: () => fallingStars.isLanded(),
    getPosition: () => {
      const st = fallingStars.getActive();
      return st ? { x: st.spotX, y: st.y, z: st.spotZ } : { x: 0, y: -9999, z: 0 };
    },
    radius: FALLING_STAR.groundRadius * 1.4,
    canInteract: () => false, // 今はまだ近づくだけで自動回収する(フェーズ4で手に取る動作に変える)
  });

  // --- v1.39: ホットバーで選んだ物を(空いている方の)手に持たせる ---
  let heldType = null;
  let heldMeshBody = null, heldMeshHands = null;
  function syncHeldItem() {
    const sel = inventory.getSelected(); // 右手 = 選択中のホットバーの中身(視点によらず固定)
    if (sel === heldType) return;
    heldType = sel;
    if (heldMeshBody) { playerSnowman.itemSocket.remove(heldMeshBody); heldMeshBody = null; }
    if (heldMeshHands) { firstPersonHands.itemSocket.remove(heldMeshHands); heldMeshHands = null; }
    if (sel) {
      const make = () => buildHeldItem(sel) || (isFireTorch(sel) ? null : buildHandModel(sel)); // v1.164: 手持ちのモデルが無い物も、手に持つ(炎の松明は、松明の仕組みが持たせる)
      heldMeshBody = make();
      heldMeshHands = make();
      if (heldMeshBody) playerSnowman.itemSocket.add(heldMeshBody);
      if (heldMeshHands) firstPersonHands.itemSocket.add(heldMeshHands);
    }
  }
  inventory.onChange(syncHeldItem);
  syncHeldItem();

  /** 手に持った飾り(星・星のかけら・月の石・月のかけら。既定は星)を、いま近くにある針葉樹へ飾る。結果 {ok, reason} を返す。 */
  function placeStarOnNearbyTree(kind = 'star') {
    if (!isDecorKind(kind)) return { ok: false, reason: 'kind' };
    if (inventory.count(kind) < 1) return { ok: false, reason: 'empty' };
    const x = playerSnowman.group.position.x, z = playerSnowman.group.position.z;
    const tree = treeDecor.findTarget(x, z, kind);
    if (!tree) return { ok: false, reason: 'no-tree' };
    if (!treeDecor.place(tree, kind)) return { ok: false, reason: 'failed' };
    inventory.remove(kind, 1);
    const b = starBells(); if (b) { const rel = sfxRelative(tree.x, terrainHeightAt(tree.x, tree.z) + tree.scale * 1.5, tree.z); b.setListenerRelativePosition(rel.x, rel.y, rel.z); b.playRing(); }
    return { ok: true };
  }
  function canPlaceStarHere() {
    if (inventory.count('star') < 1) return false;
    return !!treeDecor.findTarget(playerSnowman.group.position.x, playerSnowman.group.position.z, 'star');
  }
  function setInventoryOpen(open) {
    inventoryOpen = !!open && mode === 'walk';
    walk.setFrozen(inventoryOpen);
    if (inventoryOpen) walk.releasePointerForUi(); // マウスでスロットを操作できるようにする(歩行モードは抜けない)
    else { inventory.returnCursor(); walk.endUiRelease(mode === 'walk'); } // 閉じる時、持ち上げ中のスタックを戻し、視点操作を取り戻す
    return inventoryOpen;
  }
  let inventoryOpen = false;

  const clock = new THREE.Clock();
  let running = true;

  // --- FPS/デバッグ計測 ---
  // 「歩行速度が遅くなった気がする」という申告に対して数値で確認できる
  // ように、FPS・フレーム時間・描画統計・カメラ座標などを一定間隔で
  // options.onDebugUpdate へ渡す(毎フレームDOM更新すると逆に重くなる
  // ため、約4回/秒に間引く)。歩行速度自体はdelta(実時間)に基づいて
  // 計算しているのでFPSの変化とは本来独立のはずだが、その確認のために
  // deltaの実測値(frameMs)も一緒に出す。
  let debugFrameCount = 0;
  let debugAccumTime = 0;
  let debugFps = 0;
  let debugFrameMs = 0;
  const DEBUG_UPDATE_INTERVAL = 0.25; // 秒

  // ================================================================
  // v1.73: 座る・寝る(エモート)
  //   見守りモード: 立っている時間が長く続いたあと、ときどき勝手に座る → ぼーっと → あくび → 仰向けで寝る(寝返り) → 起きて座る → 立つ。
  //   歩行モード: Bキーのホイールから「座る/寝る/立つ」。座っている間は歩けず、歩こうとすると(寝ていたら座ってから)立つ。
  //   状態の流れは emote-brain.js、見た目は snowman.js の setEmote()。ここは、場所の確認・移動の止め方・カメラの高さをつなぐ。
  // ================================================================
  const emoteState = { wheelOpen: false, spotT: 99, spotOk: true, canLie: true, spotLive: false };
  /** 座る/仰向けになるための場所が空いているか。前(足を投げ出す)と、寝る時は後ろ(体と頭)に、水・木・岩・倒木・急な段差が無いこと。 */
  function emoteSpotFree(px, pz, heading, needBack) {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    const probes = needBack ? [[0.95, 0.4], [-0.9, 0.45], [-1.55, 0.45], [-2.2, 0.45]] : [[0.95, 0.4]];
    const h0 = terrainHeightAt(px, pz);
    for (const [d, r] of probes) {
      const x = px + fx * d, z = pz + fz * d;
      if (Math.hypot(x, z) > PLAYABLE_RADIUS + 2) return false;
      if (traversal.isWaterBlocked(x, z, null)) return false;
      const rc = resolveCollisions(x, z, r);
      if (Math.hypot(rc.x - x, rc.z - z) > 0.04) return false;
      if (Math.abs(terrainHeightAt(x, z) - h0) > 0.7) return false;
      if (getClimbBump(x, z) > 0.12) return false;
    }
    return true;
  }
  // ----------------------------------------------------------------
  // v1.78: 寝る前に、平らな場所を探して歩いて行く(寝る予定の時だけ。座るだけの休憩は、その場で)
  //   平らさ = 体を伸ばす向き(約3.1m×1m)の地面の高さの差。水際から4m以上離れ、前後に水・木・岩などが無い場所。
  //   昼の昼寝は、4割の確率で、花畑の近く(蝶が来られる場所)の平らな場所を選ぶ。
  // ----------------------------------------------------------------
  const REST_SPOT = { flatRange: 0.10, acceptRange: 0.20, searchMin: 2, searchMax: 18, flowerSearchMax: 30, samples: 64, waterMargin: 4, flowerProb: 0.4, giveUpSec: 90, headings: 8 };
  let activityLogPrevEmote = 'stand';
  const restSpot = { phase: 'none', x: 0, z: 0, heading: 0, startedAt: 0 }; // phase: none | going | arrived | fallback
  /** (x,z)から向きhへ体を伸ばした時の、地面の高さの差(小さいほど平ら)。 */
  function footprintRange(x, z, h) {
    const fx = Math.sin(h), fz = Math.cos(h), lx = Math.cos(h), lz = -Math.sin(h);
    let lo = 1e9, hi = -1e9;
    for (const d of [-2.2, -1.65, -1.1, -0.55, 0, 0.5, 0.95]) for (const l of [-0.5, 0, 0.5]) {
      const y = terrainHeightAt(x + fx * d + lx * l, z + fz * d + lz * l);
      if (y < lo) lo = y; if (y > hi) hi = y;
    }
    return hi - lo;
  }
  /** (x,z)で、体を伸ばせる向き(8方向)のうち、一番平らな向き。{heading, range}か、無ければnull。 */
  function bestRestHeading(x, z) {
    let best = null;
    for (let i = 0; i < REST_SPOT.headings; i++) {
      const h = (i / REST_SPOT.headings) * Math.PI * 2;
      if (!emoteSpotFree(x, z, h, true)) continue;
      const r = footprintRange(x, z, h);
      if (!best || r < best.range) best = { heading: h, range: r };
    }
    return best;
  }
  const nearestFlowerPatch = (x, z) => {
    if (!poppyField || !poppyField.patchCenters || !poppyField.patchCenters.length) return null;
    let best = null, bd = 1e9;
    for (const c of poppyField.patchCenters) { const d = Math.hypot(c.x - x, c.z - z); if (d < bd) { bd = d; best = c; } }
    return best ? { x: best.x, z: best.z, dist: bd } : null;
  };
  /** 寝る場所を決める。{mode:'stay'|'go'|'none', x, z, heading}。 */
  function planRestSpot(px, pz, preferFlowers) {
    const curBase = bestRestHeading(px, pz);
    const cur = curBase && edgeAt(px, pz) >= REST_SPOT.waterMargin ? curBase : null; // v1.80: いまの場所も、水際から4m以上離れていること(以前は、平らなら水際でも、その場で寝た)
    if (cur && cur.range <= REST_SPOT.flatRange && !preferFlowers) return { mode: 'stay', x: px, z: pz, heading: cur.heading };
    const patch = preferFlowers ? nearestFlowerPatch(px, pz) : null;
    const maxFromHere = patch ? REST_SPOT.flowerSearchMax : REST_SPOT.searchMax;
    let best = null;
    for (let i = 0; i < REST_SPOT.samples; i++) {
      const ang = Math.random() * Math.PI * 2;
      let tx, tz;
      if (patch) { const d = 3 + Math.random() * 6; tx = patch.x + Math.cos(ang) * d; tz = patch.z + Math.sin(ang) * d; }
      else { const d = REST_SPOT.searchMin + Math.sqrt(Math.random()) * (REST_SPOT.searchMax - REST_SPOT.searchMin); tx = px + Math.cos(ang) * d; tz = pz + Math.sin(ang) * d; }
      const dist = Math.hypot(tx - px, tz - pz);
      if (dist > maxFromHere + 1 || dist < 1) continue;
      if (Math.hypot(tx - snowmanHomeX, tz - snowmanHomeZ) > WANDER_RADIUS || Math.hypot(tx, tz) > PLAYABLE_RADIUS - 6) continue;
      const rv = distanceToRiver(tx, tz, riverSamplesForAvoid);
      if (rv.distance < getWaterEdgeDistance(rv.width) + REST_SPOT.waterMargin) continue;
      // まず、まわり(半径1.4m)が平らかを、安く確かめる
      const y0 = terrainHeightAt(tx, tz); let lo = y0, hi = y0;
      for (let k = 0; k < 8; k++) { const y = terrainHeightAt(tx + Math.cos(k * 0.785) * 1.4, tz + Math.sin(k * 0.785) * 1.4); if (y < lo) lo = y; if (y > hi) hi = y; }
      if (hi - lo > 0.14) continue;
      const bh = bestRestHeading(tx, tz);
      if (!bh || bh.range > REST_SPOT.acceptRange) continue;
      const score = bh.range * 10 + dist * 0.02;
      if (!best || score < best.score) best = { x: tx, z: tz, heading: bh.heading, range: bh.range, score };
    }
    // いまの場所より、はっきり平らな場所が見つかれば、そこへ。無ければ、いまの場所(体を伸ばせる向きで)
    if (best && (!cur || best.range < cur.range - 0.02 || preferFlowers)) return { mode: 'go', x: best.x, z: best.z, heading: best.heading };
    if (cur) return { mode: 'stay', x: px, z: pz, heading: cur.heading };
    return { mode: 'none' };
  }
  const angleDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  function clearRestSpot() { restSpot.phase = 'none'; wander.holdHeading = null; forcedRestActivity = null; }

  // ----------------------------------------------------------------
  // v1.78: 蝶のイベント。晴れた昼(8〜16時)、花畑の中心から10m以内で、仰向けに寝た時、70%で蝶が飛んできて鼻先にとまる。
  //        寝返りを打つ(または起きる)と飛び立って、花畑へ飛んで消える。とまっている間は、寝返りを最低10秒遅らせる。
  // ----------------------------------------------------------------
  const BUTTERFLY_EVENT = { prob: 0.7, hourFrom: 8, hourTo: 16, maxPatchDist: 10, minStaySec: 10 };
  const butterflyVisit = createButterflyVisit(scene);
  const butterflyState = { prev: 'stand', patch: null };
  const noseScratch = new THREE.Vector3();
  function updateButterfly(delta, t) {
    const st = emoteBrain.state;
    if (st === 'sleep' && butterflyState.prev === 'lying-down' && !butterflyVisit.isActive()) { // 寝はじめ(仰向け)
      const g = playerSnowman.group;
      const patch = nearestFlowerPatch(g.position.x, g.position.z);
      const sunny = shouldPollinatorsBeActive({ hour: gameHour, rainIntensity: weather.getRainIntensity(), fogAmount: weather.getSkyModifier().fogAmount, buriedUnderSnow: pollinatorsBuriedUnderSnow });
      if (patch && patch.dist <= BUTTERFLY_EVENT.maxPatchDist && sunny && gameHour >= BUTTERFLY_EVENT.hourFrom && gameHour < BUTTERFLY_EVENT.hourTo && Math.random() < BUTTERFLY_EVENT.prob) {
        playerSnowman.getNoseTipWorld(noseScratch);
        const from = { x: patch.x, y: terrainHeightAt(patch.x, patch.z) + 0.9, z: patch.z };
        const T = butterflyVisit.approachSeconds(from, noseScratch);
        butterflyState.patch = from;
        butterflyVisit.start(from, noseScratch);
        activityLog.event('butterfly.start', { x: g.position.x, z: g.position.z, patchDist: +patch.dist.toFixed(1) });
        emoteBrain.holdSleepFor(T + BUTTERFLY_EVENT.minStaySec); // 飛んでくる時間+とまっている時間ぶん、寝返り・目覚めを遅らせる
      }
    }
    butterflyState.prev = st;
    if (butterflyVisit.isActive()) {
      if (st !== 'sleep' && (butterflyVisit.phase === 'approach' || butterflyVisit.phase === 'landed')) {
        const f = butterflyState.patch || { x: 0, y: 1, z: 0 };
        butterflyVisit.leave({ x: f.x, y: f.y, z: f.z }); // 寝返り・目覚め: 飛び立って、花畑のほうへ
        activityLog.event('butterfly.leave', { state: st });
      }
      playerSnowman.getNoseTipWorld(noseScratch);
      butterflyVisit.update(delta, t, noseScratch);
    }
  }

  function updateEmote(delta) {
    const g = playerSnowman.group;
    const px = g.position.x, pz = g.position.z, hd = g.rotation.y;
    const autoAllowed = wanderActive && !editMode.isEnabled() && !shockState.active; // v1.96: 感電の最中は、座る・寝るの自動開始をしない
    const night = getTimeOfDay(gameHour) === 'night';
    // 場所の確認: 座っている間と、座りたくなって落ち着いて待っている間だけ、0.4秒ごとに。
    // v1.77: 確認を始める時は、すぐ確かめる(前の場所の古い結果を使わない。以前は、一度「だめ」になると、その結果が残って、二度と座らなかった)
    const calmBase = autoAllowed && wander.waiting && !wander.collectTask && !wander.baseTask && !wander.hop && !wander.hurdle
      && !aiClimb.active && nonWalkVertical.grounded && !wander.turningAway;

    // --- v1.78: 寝る予定なら、平らな場所を探して、そこへ歩いて行ってから座る ---
    if (!autoAllowed || emoteBrain.isBusy()) {
      if (restSpot.phase !== 'none') clearRestSpot(); // 見守りでなくなった / 座り始めた: 寝る場所探しは終わり(向きの固定も外す)
    } else if (restSpot.phase === 'none' && calmBase && emoteBrain.wantsAutoRest() && emoteBrain.plansSleep(night)) {
      const flowersOk = !night && !!nearestFlowerPatch(px, pz) && shouldPollinatorsBeActive({ hour: gameHour, rainIntensity: weather.getRainIntensity(), fogAmount: weather.getSkyModifier().fogAmount, buriedUnderSnow: pollinatorsBuriedUnderSnow });
      const plan = planRestSpot(px, pz, flowersOk && Math.random() < REST_SPOT.flowerProb);
      restSpot.startedAt = clock.elapsedTime;
      activityLog.event('restspot.plan', { mode: plan.mode, flowers: !!flowersOk, x: px, z: pz, tx: plan.x, tz: plan.z, dist: plan.x === undefined ? null : +Math.hypot(plan.x - px, plan.z - pz).toFixed(1), night });
      if (plan.mode === 'go') {
        Object.assign(restSpot, { phase: 'going', x: plan.x, z: plan.z, heading: plan.heading });
        forcedRestActivity = { target: { x: plan.x, z: plan.z }, restMin: 2, restMax: 3, activity: 'idle', restSpot: true };
        wander.holdHeading = null; wander.waitTimer = 0; // 待つのをやめて、平らな場所へ出発
      } else if (plan.mode === 'stay') {
        Object.assign(restSpot, { phase: 'arrived', x: px, z: pz, heading: plan.heading, arrivedAt: clock.elapsedTime });
        wander.holdHeading = plan.heading; // いまの場所で、体を伸ばせる向きへ向く
      } else restSpot.phase = 'fallback'; // 見つからない: いまの場所で(従来どおり)
    } else if (restSpot.phase === 'going') {
      if (wander.waiting && Math.hypot(wander.pos.x - restSpot.x, wander.pos.y - restSpot.z) < 1.6) { restSpot.phase = 'arrived'; restSpot.arrivedAt = clock.elapsedTime; wander.holdHeading = restSpot.heading; }
      else if (clock.elapsedTime - restSpot.startedAt > REST_SPOT.giveUpSec) { forcedRestActivity = null; restSpot.phase = 'fallback'; } // 着けない: いまの場所で
    } else if (restSpot.phase === 'arrived' && clock.elapsedTime - restSpot.arrivedAt > 12) {
      wander.holdHeading = null; restSpot.phase = 'fallback'; // 向きを固定したまま、いつまでも座れない場合の保険: 固定を外して、従来どおり
    }
    // 座り始めてよい瞬間: 平らな場所を探している間は、着いて、決めた向きに向き終えてから
    let calm = calmBase;
    if (restSpot.phase === 'going') calm = false;
    else if (restSpot.phase === 'arrived') calm = calmBase && wander.holdHeading != null && angleDiff(wander.heading, wander.holdHeading) < 0.12;

    emoteState.spotT += delta;
    const needSpot = emoteBrain.isBusy() || (calm && emoteBrain.wantsAutoRest());
    if (needSpot) {
      if (!emoteState.spotLive || emoteState.spotT > 0.4) {
        emoteState.spotT = 0; emoteState.spotLive = true;
        emoteState.spotOk = emoteSpotFree(px, pz, hd, false);
        emoteState.canLie = emoteSpotFree(px, pz, hd, true);
      }
    } else emoteState.spotLive = false;
    if (emoteBrain.state !== activityLogPrevEmote) { // 座る・寝る・起きる、の変わり目
      activityLog.event('emote', { state: emoteBrain.state, from: activityLogPrevEmote, x: px, z: pz, edge: +edgeAt(px, pz).toFixed(1), range: +footprintRange(px, pz, hd).toFixed(3), night });
      activityLogPrevEmote = emoteBrain.state;
    }
    emoteBrain.update(delta, {
      autoAllowed, calm, spotOk: emoteState.spotOk,
      isNight: night,
      canLie: emoteState.canLie,
      interrupt: autoAllowed && (starInterest.active || shelterInterest.active), // 星に向かうと決めたら・雨が気になったら、起きて出かける
    });
    if (mode === 'walk') {
      // 歩行モード: 座っている間・ホイールを開いている間は、歩けない。歩こうとしたら立つ(寝ていたら、起きて座ってから)
      walk.setFrozen(inventoryOpen || emoteState.wheelOpen || musicState.panelOpen || emoteBrain.isBusy()); // v1.97: 演奏パネルを開いている間も、歩かない
      if (emoteBrain.isBusy() && !emoteState.wheelOpen && !inventoryOpen && !musicState.panelOpen && walk.hasMoveInput()) emoteBrain.request('stand');
    }
  }
  // --- v1.97: 演奏パネル(Pキー/🎹)。開いている間は歩かない。音は、近くの自然物に合わせる(music/notes.js の pickNatureSource) ---
  const musicState = { panelOpen: false }; // 演奏の照準が合っているか(updateStationAim)

  /** いま立っている場所の近くにある自然物 → 演奏する音('river' 'tree' 'flower' 'insect' 'snow' 'star' 'stone') */
  function getMusicSource() {
    const p = playerSnowman.group.position, x = p.x, z = p.z;
    let riverDist = Infinity, treeDist = Infinity, rockDist = Infinity, torchDist = Infinity;
    try { riverDist = Math.max(0, nearestRiverPoint(x, z, riverSamplesForAvoid).distance); } catch (e) { /* 川がなければ無限遠 */ }
    for (const c of worldColliders) {
      const d = Math.hypot(x - c.x, z - c.z) - c.radius;
      if (c.id.startsWith('rock')) { if (d < rockDist) rockDist = d; } else if (d < treeDist) treeDist = d;
    }
    for (const it of placedItems) if (it.itemId === 'star_torch') torchDist = Math.min(torchDist, Math.hypot(x - it.x, z - it.z));
    return pickNatureSource({
      riverDist, treeDist, rockDist, torchDist,
      onFlowers: !!(poppyField && poppyField.isOnFlowers(x, z, 1.5)),
      snowDepth: weather.getSnowDepth(), winter: season.getSeason ? season.getSeason() === 'winter' : false,
    });
  }
  function setEmoteWheelOpen(open) {
    const want = !!open && mode === 'walk' && !inventoryOpen && !musicState.panelOpen;
    if (want === emoteState.wheelOpen) return emoteState.wheelOpen;
    emoteState.wheelOpen = want;
    if (want) walk.releasePointerForUi(); // マウスでえらべるように(歩行モードは抜けない)
    else walk.endUiRelease(mode === 'walk'); // 閉じる時、視点操作を取り戻す
    return want;
  }

  const MAX_FRAME_DELTA = 0.1;
  function renderFrame() {
    // v1.106.1: 1コマの時間の上限(0.1秒)。別のタブを見ている間は、ブラウザが描画を止めるので、戻った時の最初の1コマが、何分にもなり、
    //   世界(歩行・物理・時間)が一度に進んで、雪だるまが見たことのないジャンプをしていた。上限を設けて、戻っても、そのまま続きから動く。
    //   (描画なしの早送り(解析用)の間は、上限を設けない)
    const rawDelta = clock.getDelta();
    const delta = debugManual || simOnly ? rawDelta : Math.min(rawDelta, MAX_FRAME_DELTA);
    const t = clock.getElapsedTime();

    // --- プレイヤー/雪だるまの移動とカメラ配置 ---
    // (river音・天候・影の追従などcamera.positionに依存する処理より前に
    //  済ませておく必要があるため、renderFrame()の最初に行う)
    updateEmote(delta); // v1.73: 座る・寝る(歩行・見守りの移動の前に、いまの状態を決める)
    if (mode === 'walk') {
      walk.update(delta);
    }
    if (wanderActive) {
      if (emoteBrain.isBusy() || shockFrozen()) wander.walking = false; // v1.73: 座っている・寝ている間は、見守りの移動を止める(動作・目的地はそのまま残す)。v1.96: 感電で固まる・倒れている間も止める
      else updateWanderAI(delta);
    }

    let snowX, snowZ, snowHeading, snowWalking;
    if (wanderActive) {
      snowX = wander.pos.x; snowZ = wander.pos.y;
      snowHeading = wander.heading; snowWalking = wander.walking;
    } else if (mode === 'walk') {
      snowX = walk.playerPos.x; snowZ = walk.playerPos.z;
      snowHeading = walk.getHeading(); // v1.58: パッド操作中は体の向き(カメラとは別)
      snowWalking = walk.isMoving();
    } else {
      // 未操作(orbit)かつ見守りモードでもない: 雪だるまはその場で待機
      snowX = playerSnowman.group.position.x; snowZ = playerSnowman.group.position.z;
      snowHeading = playerSnowman.group.rotation.y;
      snowWalking = false;
    }
    if (!play) updateFootsteps(snowX, snowZ, snowWalking); // v1.206: 遊んでいる間は、遊びの側で鳴らす

    // --- 衝突判定: 木・岩・テント・焚き火を通り抜けないようにする ---
    // (小さな岩はcollisionObstaclesに含めておらず、climbableBumpsとして
    //  足元の高さを底上げすることで「登れる」ようにしている)
    const resolved = resolveCollisions(snowX, snowZ, playerSnowman.collision.collisionRadius);
    snowX = resolved.x;
    snowZ = resolved.z;
    // v1.53 E1: 通行できる倒木は高さを考えて押し出す(乗り越えられる高さなら通す)
    const baseHere = terrainHeightAt(snowX, snowZ) + weather.getSnowDepth();
    const vState = mode === 'walk' && !wanderActive ? null : nonWalkVertical;
    const feetNow = vState ? (vState.inited ? vState.y : baseHere) : (Number.isFinite(walk.getFeetY()) ? walk.getFeetY() : baseHere);
    const feetGrounded = vState ? vState.grounded : walk.isGrounded();
    const climbingNow = vState ? aiClimb.active : walk.isClimbing();
    if (!climbingNow) {
      const logRes = traversal.resolveLogCollisions(snowX, snowZ, playerSnowman.collision.collisionRadius, feetNow, feetGrounded);
      snowX = logRes.x;
      snowZ = logRes.z;
      // ジャンプの着地: 幹の縁のすぐ外なら、そっと幹の上へ寄せる(中心線へ正確に降りなくても乗れる)
      if (!feetGrounded) {
        const vy = vState ? vState.vy : walk.getVerticalVelocity();
        const al = traversal.assistLanding(snowX, snowZ, feetNow, vy, delta);
        snowX = al.x; snowZ = al.z;
      }
    }
    // v1.53 E1: 川は硬い境界。歩行・見守り・未操作のどれでも、水に入る位置へは行かせない(ジャンプでも着水しない)
    if (prevSnowX !== null && Math.hypot(snowX - prevSnowX, snowZ - prevSnowZ) < 6) {
      // 足元の高さを渡す: 丸太などの面に支えられていれば、下が水でも歩ける(支えが無ければ入れない)
      const wg = traversal.guardWater(prevSnowX, prevSnowZ, snowX, snowZ, climbingNow ? null : feetNow);
      snowX = wg.x; snowZ = wg.z;
      for (const h of houses) if (h.mesh.parent) { const k = keepOnDeck(SOLID_PLACED[h.itemId].house, h.x, h.z, h.mesh.rotation.y, h.mesh.position.y, prevSnowX, prevSnowZ, snowX, snowZ, feetNow); snowX = k.x; snowZ = k.z; } // v1.205: 橋の脇から落ちない
      if (wanderActive) { // v1.103: 川に降りて出られなくなる事故を防ぐため、水際から RIVER_MARGIN より近くへは、近づかない(離れる動きは、いつでもできる)
        const cPrev = riverClearance(prevSnowX, prevSnowZ);
        let acted = false;
        if (cPrev >= 0) {
          const cNext = riverClearance(snowX, snowZ);
          if (cNext < RIVER_MARGIN && cNext < cPrev - 1e-4) {
            acted = true; // 川へ向かう成分だけを取り除いて、岸にそって滑る(止めてしまうと、行き先へ進もうとする動きとぶつかって、震える)
            const e = 0.35, gx = riverClearance(prevSnowX + e, prevSnowZ) - riverClearance(prevSnowX - e, prevSnowZ), gz = riverClearance(prevSnowX, prevSnowZ + e) - riverClearance(prevSnowX, prevSnowZ - e), gl = Math.hypot(gx, gz);
            if (gl > 1e-5) {
              const nx = gx / gl, nz = gz / gl; let mx = snowX - prevSnowX, mz = snowZ - prevSnowZ; const dot = mx * nx + mz * nz;
              if (dot < 0) { mx -= nx * dot; mz -= nz * dot; }
              snowX = prevSnowX + mx; snowZ = prevSnowZ + mz;
              if (riverClearance(snowX, snowZ) < Math.min(cPrev, RIVER_MARGIN) - 1e-3) { snowX = prevSnowX; snowZ = prevSnowZ; }
            } else { snowX = prevSnowX; snowZ = prevSnowZ; }
          }
        }
        riverGuard.t = acted ? riverGuard.t + delta : Math.max(0, riverGuard.t - delta);
        if (riverGuard.t > 0.7) { riverGuard.t = 0; wander.legs = []; endTasks(); } // 川に向かう行き先をあきらめて、別の行き先を選び直す
      }
    }
    prevSnowX = snowX; prevSnowZ = snowZ;
    // 補正後の位置を、次フレームの移動計算の基準にも反映しておく
    // (反映しないと、壁に押し付け続けている間、毎フレーム同じ量だけ
    //  めり込み→押し戻しを繰り返してガタつく)
    if (wanderActive) {
      wander.pos.set(snowX, snowZ);
    } else if (mode === 'walk') {
      walk.playerPos.x = snowX;
      walk.playerPos.z = snowZ;
    }

    // v1.53 E1: 足元の高さ = 平らな地面 + 縦方向の状態(小さな岩・倒木の表面への乗り降り+ジャンプ)。
    // 歩行モードはwalk内のジャンプと合わせて、それ以外は乗り降りだけを滑らかに追従させる。
    if (vState) {
      if (Math.hypot(snowX - (vState.lastX ?? snowX), snowZ - (vState.lastZ ?? snowZ)) > 3) vState.snap(); // テレポートでは落ちない
      vState.lastX = snowX; vState.lastZ = snowZ;
      if (!aiClimb.active) {
        const sup = traversal.supportAt(snowX, snowZ, vState.inited ? vState.y : -Infinity, !vState.grounded);
        vState.update(delta, sup);
      }
    }
    const walkFeet = vState ? NaN : walk.getFeetY();
    const snowGroundY = vState ? vState.y : (Number.isFinite(walkFeet) ? walkFeet : baseHere);
    playerSnowman.group.position.set(snowX, snowGroundY, snowZ);
    playerSnowman.group.rotation.y = snowHeading;
    const emotePose = emoteBrain.getPose(); // v1.73
    playerSnowman.setEmote(emotePose);
    if (emotePose.lie > 0.02) {
      // 寝転ぶと、頭のほう(後ろ)へ体が伸びる。後ろの地面のほうが高ければ(斜面)、その分だけ持ち上げて、めり込まないようにする
      let top = snowGroundY;
      const snowTop = weather.getSnowDepth();
      for (const d of [0.6, 1.2, 1.8, 2.2]) top = Math.max(top, terrainHeightAt(snowX - Math.sin(snowHeading) * d, snowZ - Math.cos(snowHeading) * d) + snowTop);
      playerSnowman.group.position.y += (top - snowGroundY) * emotePose.lie;
    }
    playerSnowman.setWalking(snowWalking && !emoteBrain.isBusy());
    playerSnowman.setJumpHeight(vState ? Math.max(vState.airHeight(), aiClimb.pose) : Math.max(walk.getAirHeight(), walk.getClimbPose())); // 引き上げ中も、伸び縮みで「うんしょ」と見せる // v1.44: ジャンプの伸び縮み・帽子等の慣性の入力
    playerSnowman.update(delta, t);

    // --- v1.38: 落ちてくる星(タイマー・落下・回収)と、見守り中の雪だるまの反応 ---
    // 回収できるのは、歩行モードのプレイヤーか、見守りモードで歩いている雪だるま。
    logSystem.update(delta); // v1.46: 動いている倒木がある時だけ物理を進める(普段はコストゼロ)
    updateBuriedLogGhosts(); // v1.56-H4: 雪に埋もれた倒木の輪郭(編集モードの間だけ)
    updateLogSounds(); // v1.56-H3: 着水の検出と、そっと置いた音の補い(動いている丸太が無ければ何もしない)
    syncLogObstacles(); // v1.51: つかんだ/動いている丸太は障害物から外し、静止したら新しい位置で登録する(状態が変わった時だけ作り直す)
    editMode.update(delta);
    santaSleigh.update(delta, camera, { night: getTimeOfDay(gameHour) === 'night' }); // v1.175
    moonStones.update(delta, { playerX: snowX, playerZ: snowZ, canCollect: mode === 'walk' && !wanderActive, isNight: getTimeOfDay(gameHour) === 'night', ...decemberMoonBoost() }); // v1.69(v1.161: 12月は、降る月の石も、増える)
    moonFx.update(delta); // v1.160: 月の石の回収の演出
    treeDecor.update(delta); // v1.160: 飾りの落下・木の揺れ・雪のパラパラ
    shardSystem.update(delta); // v1.69: 月のかけらを貼った物が、浮く高さで落ち着いたら静止させる
    glueTool.update(delta); // v1.71: 接着点の輪の表示・接着モードの見張り
    fallingStars.update(delta, {
      playerX: snowX, playerZ: snowZ,
      canCollect: mode === 'walk' && !wanderActive, // v1.54: 見守りの雪だるまは、近づくだけで拾わず、眺めて自分で決める(collectTask)
      isNight: getTimeOfDay(gameHour) === 'night', // 新しい星までの数えは夜のあいだだけ進む
      rateMul: decemberBoost.rateMul, maxMul: decemberBoost.maxMul, // v1.160: 12月の夜は、星がたくさん降る
    });
    if (clock.elapsedTime - decemberBoostAt > 30) { decemberBoost = decemberStarBoost(); decemberBoostAt = clock.elapsedTime; }
    for (const pf of placedFires) pf.update(clock.elapsedTime); // v1.87
    for (const pc of placedChests) pc.update(delta, { night: getTimeOfDay(gameHour) === 'night', t: clock.elapsedTime }); // v1.83
    if (options.radioWorld) { // v1.148: ラジオの音(my room でスイッチを入れた分)が、置いてあるドールハウス(いちばん近い1つ)から、漏れて聞こえる。カメラの位置・向きで、方向と距離が変わる
      let bestD = null, bestDist = Infinity; for (const pd of placedDollhouses) { const dd = camera.position.distanceTo(pd.group.position); if (dd < bestDist) { bestDist = dd; bestD = pd; } }
      try { options.radioWorld.setWorld(bestD ? listenerRelative(bestD.group.position.x, bestD.group.position.y + 0.7, bestD.group.position.z) : null, bestD ? bestD.isFrontOpen() : false); } catch (e) { /* 音が出せなくても、続ける */ }
    }
    if (placedDollhouses.length) { // v1.128〜130: ドールハウスの、屋根(ホバー)・扉・光。扉が開いて、見えていて、近い時だけ、中に、縮小した本物の My Room を置く
      const night = getTimeOfDay(gameHour) === 'night', fcs = interaction.getFocused(); dollhouseMiniTarget = null;
      for (const pd of placedDollhouses) {
        pd.setNight(night); pd.setHover(!!(fcs && fcs.zone === 'roof' && fcs.owner === pd)); pd.update(delta); // 視線が、屋根に重なると、屋根が、ほんの少し持ち上がる
        if (pd.wantsInterior() && !dollhouseMiniTarget) { // 歩行モードのまま、離れた所からも、眺められる(カメラの視野に入って、60m 以内の時だけ、描く)
          dollhouseSphere.center.set(pd.group.position.x, pd.group.position.y + 0.8, pd.group.position.z); dollhouseSphere.radius = 1.7;
          dollhouseProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); dollhouseFrustum.setFromProjectionMatrix(dollhouseProj);
          if (camera.position.distanceTo(dollhouseSphere.center) < 60 && dollhouseFrustum.intersectsSphere(dollhouseSphere)) dollhouseMiniTarget = pd;
        }
      }
    }
    updatePlacedFires(delta); // v1.88
    updatePlacedIgloos(delta); // v1.95
    updatePlacementGuide();   // v1.90
    updateSnowStuff(delta);   // v1.94
    updateStormEvents(delta); // v1.96: 雨宿り・落雷・感電
    updateMusic(delta);       // v1.99: 電池・光・MIDIケーブル
    updateTorches(delta);     // v1.104: 炎の松明(燃える・置く・夜の散歩)
    updateAudioFx(delta);     // v1.105: 遮蔽・環境の残響
    updateRiverSafety(delta); // v1.103: 川に降りて出られなくなった時の、救出
    updateLanterns(delta);
    updateButterfly(delta, t); // v1.78: 鼻にとまる蝶
    updateSnowmanStarReaction(delta);
    updateDropNotice(delta); // v1.79
    activityLog.tick(delta, () => { // v1.80: 軌跡(1秒ごと)
      const g = playerSnowman.group.position;
      const act = mode === 'walk' && !wanderActive ? 'player' : emoteBrain.isBusy() ? 'emote:' + emoteBrain.state
        : wander.collectTask ? 'collect:' + wander.collectTask.phase : (wander.waiting ? 'wait:' : 'walk:') + (wander.actTag || '');
      return { x: g.x, z: g.z, edge: edgeAt(g.x, g.z), night: getTimeOfDay(gameHour) === 'night', weather: weather.getWeather(), act };
    });
    for (const h of houses) for (const o of h.obstacles || []) o.radius = !(o.door && h.doorOpen) && blocksAt(o, playerSnowman.group.position.y) ? 0.27 : -10; // v1.200: 今の高さの壁と屋根だけ当たる
    const rockSnow = weather.getSnowDepth();
    for (const rock of rockClusters) { // v1.200: 大きな岩は、雪の上に頭を出す(冬でも回収できる)
      if (rock.taken || rock.prying || rock.scale < ROCK_COLLECT_MAX_SCALE) continue;
      if (rock.baseY === undefined) rock.baseY = rock.mesh.position.y;
      rock.mesh.position.y = rock.baseY + rockSnow * 0.95;
      if (rockSnow > 0.05) rock.mesh.visible = true;
    }
    for (const h of houses) if (h.mesh.userData.update) h.mesh.userData.update(weather.getSnowDepth(), season.getSeason ? season.getSeason() : 'summer', getTimeOfDay(gameHour) === 'night'); // v1.197: 雪と季節
    setGrassHideRects([...houses].filter((h) => h.mesh.parent).map((h) => ({ x: h.x, z: h.z, hw: SOLID_PLACED[h.itemId].width / 2 + 0.35, hd: SOLID_PLACED[h.itemId].depth / 2 + 0.35, yaw: h.mesh.rotation.y })));
    // v1.206: 見守りの雪だるまは、ときどき建築で遊ぶ・橋を渡る。起きて立っている時だけ
    const pose = emoteBrain.getPose(), awake = pose.sit < 0.05 && pose.lie < 0.05, me = playerSnowman.group.position;
    if (!wanderActive || !awake) { play = null; playWait = Math.max(playWait, 10); }
    else if (play) {
      const q = play.step(delta), spec = SOLID_PLACED[playHouse.itemId];
      me.set(q.x, q.y, q.z); playerSnowman.group.rotation.y = q.yaw;
      const open = !!doorNear(playHouse) || !!playHouse.doorOpen;
      if (open !== !!playHouse.playDoor && spec.house.some((p) => p.t === 21)) { playHouse.playDoor = open; playHouse.mesh.userData.setDoors(open); playUi(open ? 'door' : 'doorClose'); }
      if (q.walking) updateFootsteps(q.x, q.z, true);
      if (q.done || !playHouse.mesh.parent) { play = null; playWait = 30 + Math.random() * 90; }
    } else {
      for (const h of houses) { // 建築の中では、足元が床より下にならない(姿が隠れない)
        if (!h.mesh.parent) continue;
        const floor = houseGroundAt(h, me.x, me.z); if (me.y < floor - 0.05 && floor - me.y < 1.5) me.y = floor;
      }
      if ((playWait -= delta) <= 0) {
        playWait = 10;
        const blocked = (x, z) => traversal.isWaterBlocked(x, z, null) || collisionObstacles.some((o) => o.radius > 0 && Math.hypot(o.x - x, o.z - z) < o.radius + 0.2);
        for (const h of [...houses].sort(() => Math.random() - 0.5)) {
          let route = h.mesh.parent && routeFor(SOLID_PLACED[h.itemId].house, h.x, h.z, h.mesh.rotation.y);
          if (!route) continue;
          const near = (p) => Math.hypot(p.x - me.x, p.z - me.z), last = route[route.length - 1];
          if (route.some((p) => p.wait) && near(last) < near(route[0])) route = [...route].reverse(); // 橋は、近い端から
          if (!clearPath(me, route[0], blocked)) continue;
          playHouse = h; h.playDoor = !!h.doorOpen; playFilm = Math.random() < 0.85;
          play = createPlay(route, me, (x, z, y) => Math.max(terrainHeightAt(x, z) + weather.getSnowDepth(), houseSurface(SOLID_PLACED[h.itemId].house, h.x, h.z, h.mesh.rotation.y, h.mesh.position.y, terrainHeightAt(x, z), x, z, y)));
          break;
        }
      }
    }
    dropField.update(delta, getTimeOfDay(gameHour) === 'night'); // v1.79: 落とし物を落とす・進める

    // --- v1.39: 視線中心の「狙う」判定(歩行モード中のみ。一人称・三人称どちらも対象) ---
    if (mode === 'walk') {
      camera.getWorldDirection(interactForwardScratch);
      interaction.update(camera.position, interactForwardScratch);
      updateHoldRing(Math.max(interaction.holdProgress(), gatherProgress)); // v1.81/v1.94: 長押しの輪(拾う・雪を集める)
    }
    syncHeldItem();

    // --- 自動シネマティックカメラ(見守りモード中のみ) ---
    if (cinemaMode && wanderActive) {
      const flowerP = poppyField && poppyField.patchCenters.length > 0 ? poppyField.patchCenters[0] : null;
      cameraDirector.update(delta, {
      performing: perf.active && perf.phase === 'play', // v1.105: 雪だるまの演奏中は、遠くから撮る
        snowman: { x: snowX, y: snowGroundY, z: snowZ },
        camp: { x: campX, y: terrainHeightAt(campX, campZ), z: campZ },
        fire: (() => { const f = nearestLitFire(snowX, snowZ); return f ? { x: f.it.x, y: terrainHeightAt(f.it.x, f.it.z), z: f.it.z } : null; })(), // v1.89: ついている焚き火があれば、それを撮る
        flower: flowerP ? { x: flowerP.x, y: terrainHeightAt(flowerP.x, flowerP.z), z: flowerP.z } : null,
        // v1.76: 眠りの流れ(座る→あくび→寝る)を、自動カメラへ伝える
        emote: { phase: emoteBrain.cameraPhase(), sit: emotePose.sit, lie: emotePose.lie, heading: snowHeading },
      }, camera);
    }

    if (mode === 'walk') {
      // v1.73: 座ると目線が下がり、寝転ぶと、頭のあたり(体の後ろ側)の低い位置になる
      const emPose = emoteBrain.getPose();
      const eyeH = EYE_HEIGHT * (1 - 0.5 * emPose.sit) * (1 - 0.45 * emPose.lie);
      const eyeBack = 1.0 * emPose.lie;
      const eyeX = snowX - Math.sin(snowHeading) * eyeBack, eyeY = snowGroundY + eyeH, eyeZ = snowZ - Math.cos(snowHeading) * eyeBack;
      walk.lookRig.getWorldDirection(walkLookDirScratch);
      if (cameraView === 'first') {
        camera.position.set(eyeX, eyeY, eyeZ);
        camera.quaternion.copy(walk.lookRig.quaternion);
        playerSnowman.group.visible = false;
        firstPersonHands.group.visible = emPose.sit < 0.15; // v1.73: 座ったら、手は見えない
      } else {
        // 三人称(前方・後方共通): マウスの向き(ヨー・ピッチ)にそのまま
        // 追従してカメラを軌道上に配置し、常にアンカー点(胴体よりやや上)
        // をlookAt()で見る。ピッチも含めて追従させることで、マウスの
        // 上下移動がそのまま「見上げる/見下ろす」になる。
        // v1.73: 座ると注目点が下がり、寝転ぶと、体の真ん中あたり(原点より少し後ろ)を見る
        const anchorH = THIRD_PERSON_ANCHOR_HEIGHT * (1 - 0.5 * emPose.sit) * (1 - 0.25 * emPose.lie);
        const anchorBack = 0.35 * emPose.lie;
        const orbitAnchor = bodyCenterScratch.set(snowX - Math.sin(snowHeading) * anchorBack, snowGroundY + anchorH, snowZ - Math.cos(snowHeading) * anchorBack);
        const camSign = cameraView === 'third-back' ? -1 : 1;
        const desiredDistance = cameraView === 'third-back' ? THIRD_PERSON_BACK_DISTANCE : THIRD_PERSON_FRONT_DISTANCE;
        // フェーズD: 木・岩・テント・焚き火へのめり込み回避。水平方向の
        // 単位ベクトルで判定し、めり込みが検知された分だけカメラ距離
        // (ピッチも含めた3D方向のスケール)を短縮する。
        const dirX = camSign * walkLookDirScratch.x, dirZ = camSign * walkLookDirScratch.z;
        const horizLen = Math.hypot(dirX, dirZ) || 1e-6;
        const desiredHorizDist = desiredDistance * horizLen;
        const clampedHorizDist = clampCameraDistanceForObstacles(
          orbitAnchor.x, orbitAnchor.z, dirX / horizLen, dirZ / horizLen, desiredHorizDist
        );
        const actualDistance = clampedHorizDist < desiredHorizDist
          ? desiredDistance * (clampedHorizDist / desiredHorizDist)
          : desiredDistance;
        camera.position.copy(orbitAnchor).addScaledVector(walkLookDirScratch, camSign * actualDistance);
        // 2026-09(v1.25): 以前は真下の1点の高さ(+0.3m)しか見ておらず、斜面や
        // 水面の下には対応できていなかった。共通の補正(周囲の数点+水面)を使う。
        constrainCameraPosition(camera.position);
        camera.lookAt(orbitAnchor);
        playerSnowman.group.visible = true;
        firstPersonHands.group.visible = false;
      }
      // 三人称視点でキャラクターが境界ぎりぎりにいる時、カメラだけが
      // 森の外へ飛び出さないようにする簡単な安全策。
      const camDist = Math.hypot(camera.position.x, camera.position.z);
      if (camDist > PLAYABLE_RADIUS + 6) {
        const s = (PLAYABLE_RADIUS + 6) / camDist;
        camera.position.x *= s;
        camera.position.z *= s;
      }
    } else {
      firstPersonHands.group.visible = false;
      playerSnowman.group.visible = true;
      if (!(cinemaMode && wanderActive) && cameraInsideSnowman(1.0)) pushCameraOutOfSnowman(); // v1.134: 見守り・軌道カメラでも、雪だるまの体の中には、入らない
    }

    { // v1.81 + v1.96: 置いた物の下の草に、雪玉が当たって倒れた所(約3秒で戻る)を足す。雪玉のほうを先に入れて、数の上限で切れないようにする
      const pfCh = pressField.update(t), tapCh = snowTapGrass.update(t);
      if (pfCh || tapCh) setGrassPressZones(snowTapGrass.list(t).map((z) => ({ ...z, amount: z.amount * 0.55 })).concat(pressField.list(t)));
    }
    if (poppyField && snowTapFlowers.update(t)) poppyField.setTaps(snowTapFlowers.list(t).map((z) => ({ ...z, amount: z.amount * 0.8 }))); // v1.96
    updateGrass(t, snowX, snowZ); // v1.34: 雪だるまの位置を渡し、近くの草が踏まれて揺れるようにする
    if (poppyField) poppyField.update(t);
    if (pollinators) {
      // 「晴れた日の午前中」だけ蝶・蜂を飛ばす。
      // 2026-09: 以前は6時〜11時とかなり狭い時間帯だったため、実際に開いた
      // 時の現実時刻(デフォルトはリアルタイム同期)によっては一度も
      // 見られないことが多かった。日中の活動時間帯として6時〜18時へ広げる
      // (2026-09改訂2: 「蜂が見当たらない」との指摘を受け、6〜15時から
      // さらに広げた)。
      const isClearMorning = shouldPollinatorsBeActive({
        hour: gameHour,
        rainIntensity: weather.getRainIntensity(),
        fogAmount: weather.getSkyModifier().fogAmount,
        buriedUnderSnow: pollinatorsBuriedUnderSnow,
      });
      pollinators.setActive(isClearMorning);
      pollinators.update(t, delta);
      // 羽音の近接判定・立体音響位置の更新はupdateGameAudio()側
      // (焚き火・川と同じ、カメラの向きを考慮した相対位置計算)にまとめて
      // 行う。ここではその判定に使うフラグだけ更新する。
      isPollinatorActiveNow = isClearMorning;
    }
    updateRiver(t, camera.position); // 川面のさざ波・きらめきを更新
    updateFish(t); // 魚の遊泳を更新
    firstPersonHands.setWalking(mode === 'walk' && cameraView === 'first' && walk.isMoving());
    firstPersonHands.update(delta, t);
    // 松明: 夜間だけ灯す(Snowman 3D Character.md 17節/
    // ambient-soundscape-concept-summary.md 20〜21節で構想していたもの)。
    // v1.104: 夜になっても、自動で松明を持たない。炎の松明を手に持っている時だけ、左手に炎が出る(updateTorches)。
    const torchLitNow = torchHeldId() !== null;
    torchOnBody.setLit(torchLitNow);
    torchOnHands.setLit(torchLitNow);
    firstPersonHands.setLeftHandVisible(torchLitNow); // v1.44: 一人称は普段は右手だけ。左手は夜に松明を持つ時だけ見せる
    keepTorchUpright(torchOnBody, playerSnowman.torchSocket);
    keepTorchUpright(torchOnHands, firstPersonHands.torchSocket);
    torchOnBody.update(t, delta);
    torchOnHands.update(t, delta);
    weather.setHour(gameHour); // v1.144: 夜は、融雪を抑える
    weather.setSeason(season.getSeason(), season.isManual()); // 春の融雪を速めるため、季節を渡しておく(v1.160: 手動の季節かも渡す。手動の春・夏は、2倍の速さで溶ける)
    weather.update(delta, t, camera.position); // 雨粒・雲・稲妻を更新(applyTimeOfDayより先に)
    applySeasonAndSnow(delta); // 季節・積雪を反映(地形/草/葉の色、雪だるまの喜び)
    // 2026-09(v1.30): 枯れ葉の発生・落下・積もりを更新。既存のwindStrength的な
    // 状態は無いため、現在の天候(嵐ほど風が強いとみなす)を簡易な「風の強さ」の
    // 代わりに使う。発生の強さ(intensity)はseason.getAutumnProgress()から。
    {
      const w = weather.getWeather();
      const windFactor = w === 'storm' ? 1.0 : w === 'rain' ? 0.45 : w === 'drizzle' ? 0.25 : 0.15;
      const autumnProgress = season.getAutumnProgress();
      leafFall.update(delta, {
        shedding: season.isAutumnLike(),
        intensity: getSheddingIntensity(autumnProgress),
        windFactor,
        sources: broadleafLeafSources,
        treeCount: broadleafTreeCount,
      });
    }
    updateGameAudio();
    updateWeatherAudio();

    // ゲーム内時計を進める(現実50秒 ≈ ゲーム内1時間、マインクラフト相当)
    gameHour = (gameHour + delta * GAME_HOURS_PER_REAL_SECOND) % 24;
    // 影のフラスタム(=celestialCenter)を、常にプレイヤーの足元へ追従させる。
    // これにより「視界に入っている周辺だけ影を計算する」形になり、
    // 160m世界全体を一度に影計算するより大幅に軽く、かつどこを歩いても
    // 木・地形の影がちゃんと出るようになる。
    celestialCenter.set(camera.position.x, terrainHeightAt(camera.position.x, camera.position.z), camera.position.z);
    applyTimeOfDay(gameHour);
    const bucket = getTimeOfDay(gameHour);
    if (bucket !== lastCreatureBucket) {
      lastCreatureBucket = bucket;
      applyCreatureAmbience(gameHour);
    }
    if (options.onTimeChange) options.onTimeChange(gameHour);

    if (mode !== 'walk' && !(cinemaMode && wanderActive)) {
      orbitControls.update();
      // 自由カメラでも、地面/水面の下に潜って地形の裏側が見えないようにする
      if (constrainCameraPosition(camera.position)) camera.lookAt(orbitControls.target);
    }

    // v1.68: 川面に映す星空(天地を反転して、画面と同じ解像度で描く)。見えない時・オフの時は描かない。
    if (waterReflectionEnabled && getRiverQuality() !== 'off') starfield.renderReflection(renderer, camera);
    if (buildModeRef) buildModeRef.apply(); // v1.188
    else if (cinemaMode && play && playFilm && playHouse.mesh.parent) { // v1.206: 建築と関わる場面を撮る
      const s = playerSnowman.group.position, c = filmSpot(SOLID_PLACED[playHouse.itemId].house, playHouse.x, playHouse.z, playHouse.mesh.rotation.y, playHouse.mesh.position.y, s);
      camera.position.set(c.x, c.y, c.z); camera.lookAt(s.x, s.y + 0.8, s.z); camera.updateMatrixWorld();
    }
    if (!simOnly) {
      renderer.render(scene, camera);
      // v1.132: ドールハウスの中の、縮小した My Room は、ゲームの描画のあとに、部屋自身の光だけで、重ねて描く(部屋の中身を、ゲームの scene へ、移さない)。
      //   ゲームの太陽・月・影・動的な光が、ミニチュアに掛からない(ちらつかない)。奥行きは、ゲームの描画と、同じなので、扉・壁・木との、前後も、正しい。
      if (dollhouseMiniTarget && options.renderRoomMini) { try { camera.updateMatrixWorld(); dollhouseMiniTarget.holder.updateWorldMatrix(true, false); options.renderRoomMini(renderer, camera, dollhouseMiniTarget.holder); } catch (e) { /* 描けなくても、ゲームは、続ける */ } }
      for (const fn of afterRenderHooks) fn(renderer.domElement);
    } // v1.80: 描画なしの早送り(解析用)の間は描かない。v1.106: 描画のあとに、録画が画面を取り込む

    // --- デバッグ統計を間引いて通知 ---
    debugFrameCount++;
    debugAccumTime += delta;
    if (debugAccumTime >= DEBUG_UPDATE_INTERVAL) {
      debugFps = debugFrameCount / debugAccumTime;
      debugFrameMs = (debugAccumTime / debugFrameCount) * 1000;
      debugFrameCount = 0;
      debugAccumTime = 0;
      if (options.onDebugUpdate) {
        const info = renderer.info;
        options.onDebugUpdate({
          fps: debugFps,
          frameMs: debugFrameMs,
          mode,
          cameraView: mode === 'walk' ? cameraView : undefined,
          wander: wanderActive,
          gameHour,
          weather: weather.getWeather(),
          weatherAuto: weather.isAutoMode(),
          season: season.getSeason(),
          camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
          drawCalls: info.render.calls,
          triangles: info.render.triangles,
          geometries: info.memory.geometries,
          textures: info.memory.textures,
          terrainSize: TERRAIN_SIZE,
          waterQuality: getRiverQuality(),
          // 2026-09(v1.32): 落ち葉が「実際に動いているか」を数字で確認できるように。
          // 舞っている枚数・積もった枚数が0のままなら発生ロジック側、数はあるのに
          // 見えないなら見た目(位置・大きさ・向き)側の問題と切り分けられる。
          leafFalling: leafFall.countFalling(),
          leafPiled: leafFall.countPiled(),
          autumnProgress: season.getAutumnProgress(),
          walkSpeed: walk.getSpeed ? walk.getSpeed() : undefined,
        });
      }
    }
  }

  const debugLogs = new Map(); let debugLogSeq = 0; // 開発・検証用: placeLogで置いた丸太の控え
  let debugManual = false; // 開発・検証用: trueの間は自動で進めず、debugTraversal.advance()で1コマずつ進める
  function animate() {
    if (!running) return;
    if (!debugManual) renderFrame();
    requestAnimationFrame(animate);
  }
  animate();

  // v1.93: ウィンドウの大きさ・縦横比がどんなでも、黒縁なしで画面いっぱいに表示する(PC・スマホ・全画面とも)。
  //   描画バッファの幅・高さを、表示領域の縦横比に合わせて変え、ピクセル1つは整数ピクセルに拡大する(ピクセルの粗さは保つ)。
  //   ふつうの16:9なら、これまでどおり(例: 1920×1080 → 480×270を4倍)。縦長・横長の窓では、見える範囲が縦や横に広がる。
  let bufW = BUFFER_WIDTH, bufH = BUFFER_HEIGHT;
  let portraitCanvas = null; // v1.167
  function resize() {
    const cw = mountEl.clientWidth, ch = mountEl.clientHeight;
    if (!(cw > 0 && ch > 0)) return;
    // v1.106: 録画中は、16:9(480×270)に固定する(動画の拡大を、整数倍にして、ゆがめないため)。画面には、収まる最大の大きさで、出す
    const recW = BUFFER_WIDTH, recH = BUFFER_HEIGHT;
    const rs = Math.min(cw / recW, ch / recH);
    const { bufW: bw, bufH: bh, cssW, cssH } = recordingFixed ? { bufW: recW, bufH: recH, cssW: Math.floor(recW * rs), cssH: Math.floor(recH * rs) } : computeBufferSize(cw, ch);
    if (bw !== bufW || bh !== bufH) {
      bufW = bw; bufH = bh;
      renderer.setSize(bw, bh, false);
      camera.aspect = bw / bh;
      camera.updateProjectionMatrix();
    }
    const st = renderer.domElement.style;
    st.width = `${cssW}px`; st.height = `${cssH}px`; st.flex = 'none';
  }
  window.addEventListener('resize', resize);
  resize();

  // ================================================================
  // v1.57 / E7: ワールドの保存と復元(js/save/save-store.js が、ユーザー・ワールドごとに保存する)
  //  保存する物: 置いた物 / 動かした・拾った倒木 / 拾った痕跡 / チェストの中身 / 持ち物・装備・ポーチ / 天候・積雪 / 雪だるまの位置
  //  保存しない物(毎回きまる物): 時刻・季節(実際の時計と日付) / 落ちてくる星のタイマー / 花や貝などの小さな拾い物(今は保存の対象外)
  //  地形・木・岩・川・最初の倒木は、ワールドのシードから毎回同じに作られるので、保存しない(差分だけを保存する)。
  // ================================================================
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const logHome = new Map(); // 倒木の最初の姿勢。ここから動いたものだけを保存する
  for (const l of fallenLogs) if (l.physics) logHome.set(l, { p: [l.physics.position.x, l.physics.position.y, l.physics.position.z], q: [l.physics.quaternion.x, l.physics.quaternion.y, l.physics.quaternion.z, l.physics.quaternion.w] });
  function captureWorldState() {
    const logs = [];
    fallenLogs.forEach((l, i) => {
      const home = logHome.get(l); if (!home || !l.physics) return;
      const p = l.physics.position, q = l.physics.quaternion;
      const moved = Math.hypot(p.x - home.p[0], p.y - home.p[1], p.z - home.p[2]) > 0.01 || Math.abs(q.x - home.q[0]) + Math.abs(q.y - home.q[1]) + Math.abs(q.z - home.q[2]) + Math.abs(q.w - home.q[3]) > 1e-3;
      if (!moved && !l.collected && !l.snowRest) return;
      logs.push({ i, len: r3(l.length), rad: r3(l.radius), c: l.collected ? 1 : 0, p: [r3(p.x), r3(p.y), r3(p.z)], q: [r3(q.x), r3(q.y), r3(q.z), r3(q.w)], sr: r3(l.snowRest || 0) });
    });
    return {
      inventory: inventory.serialize(), equipment: equipment.serialize(), pouch: pouch.serialize(),
      placed: placedItems.slice(0, 400).map((it) => ({ id: it.itemId, x: r3(it.x), z: r3(it.z), yaw: r3(it.mesh.rotation.y), ...(it.chest ? { chest: it.chest.storage.serialize() } : {}), ...(it.work ? { work: it.work } : {}), ...(it.stone ? { stone: it.stone } : {}), ...(it.fire && it.fire.isLit() ? { lit: true } : {}), ...(it.igloo && it.melt > 0 ? { melt: +it.melt.toFixed(3) } : {}) })),
      logs: logs.slice(0, 300),
      shards: shardSystem.serialize(), // v1.69: 星のかけら・月のかけらを貼った倒木と、接着した塊(倒木の番号で)
      tentBundleTaken: tentBundle.enabled ? tentBundle.taken : tentBundle.savedTaken, // v1.92(v1.146: オフの間は、読み込んだ記録を、そのまま持ち越す)
      dollhouseTaken: dollhouseLying.taken, // v1.128
      furnitureTaken: furnitureField.serialize(), // v1.150: 拾った、地形の家具
      treeDecor: treeDecor.serialize(), // v1.160: 針葉樹の飾り
      torches: { placed: firePlaced.map((f) => ({ x: +f.x.toFixed(2), z: +f.z.toFixed(2), life: Math.round(f.life) })), aiHeld: aiTorch.held }, // v1.104: 置いた炎の松明・雪だるまが持っているか
      music: { kbTaken: kbPickup.taken, battery: kbBattery.serialize(), copperTaken: copperField.pieces.filter((q) => q.taken).map((q) => q.index), memory: musicMemory.serialize(), station: station.active ? { x: +station.x.toFixed(2), z: +station.z.toFixed(2), yaw: +station.yaw.toFixed(3), source: station.source, octave: station.octave, target: station.target } : null }, // v1.99 / v1.100: 音楽の記憶 / v1.104: 設置したキーボード: 落ちているテントを拾ったか
      rockTaken: rockClusters.map((r, i) => (r.taken ? i : -1)).filter((i) => i >= 0), // v1.86: 回収した岩
      coalTaken: coalField.pieces.filter((q) => q.taken).map((q) => q.index), // v1.85: 回収した木炭
      moonTaken: moonBuried.map((m, i) => (moonStones.getLanded().some((s) => s.id === m.id) ? -1 : i)).filter((i) => i >= 0), // v1.69: 拾われた、埋まっていた月の石
      remnants: remnantField.items.filter((it) => it.collected).map((it) => it.id).slice(0, 400),
      weather: { name: weather.getWeather(), auto: weather.isAutoMode(), snow: r3(weather.getSnowDepth()) },
      snowman: { x: r3(playerSnowman.group.position.x), z: r3(playerSnowman.group.position.z), heading: r3(playerSnowman.group.rotation.y) },
    };
  }
  /** 保存した状態を、いまのシーンに戻す。壊れた部分・知らない物は飛ばして、できる所だけ戻す。戻せなかった数を返す。 */
  function restoreWorldState(st) {
    let skipped = 0;
    if (!st || typeof st !== 'object') return { skipped: 0 };
    const num = (v) => typeof v === 'number' && Number.isFinite(v);
    const guard = (fn) => { try { fn(); } catch (e) { skipped++; console.warn('[save] 復元できなかった部分があります', e); } };
    guard(() => { if (st.pouch) pouch.restore(st.pouch); });
    guard(() => { // v1.84: 古い保存データ(元のチェスト)に中身があれば、昔の場所に置いたチェストとして引き継ぐ
      const old = st.chest; if (!old) return;
      const has = Array.isArray(old.slots) ? old.slots.some((q) => q && q.count > 0) : !!(old.items && Object.values(old.items).some((v) => v > 0));
      if (has) addPlacedItem('chest', legacyChestX, legacyChestZ, legacyChestAngle, { exact: true, silent: true, chest: old });
    });
    guard(() => { if (st.equipment) equipment.restore(st.equipment); });
    guard(() => { if (st.inventory) inventory.load(st.inventory); }); // 最後に読むと、変更の通知で画面・装備の見た目も更新される
    guard(() => { const n = inventory.count('tent'); if (n > 0) inventory.remove('tent', n); }); // v1.161: テントは、アイテムから廃止した(古い保存に入っていても、取り除く)
    // 倒木: 番号(生成順)・長さ・太さが一致するものだけ戻す(生成のしかたが変わっていたら、ずれた物は戻さない)
    guard(() => {
      for (const e of Array.isArray(st.logs) ? st.logs : []) {
        const l = fallenLogs[e.i];
        if (!l || !l.physics || !Array.isArray(e.p) || !Array.isArray(e.q) || e.p.length !== 3 || e.q.length !== 4 || !e.p.concat(e.q).every(num)) { skipped++; continue; }
        if (Math.abs(l.length - e.len) > 0.01 || Math.abs(l.radius - e.rad) > 0.01) { skipped++; continue; }
        if (e.c) { if (!l.collected) { l.collected = true; l.mesh.visible = false; logObstacles.remove(l); logAvoidObstacles.remove(l); logSystem.remove(l); } continue; }
        l.physics.position.x = e.p[0]; l.physics.position.y = e.p[1]; l.physics.position.z = e.p[2];
        l.physics.quaternion.x = e.q[0]; l.physics.quaternion.y = e.q[1]; l.physics.quaternion.z = e.q[2]; l.physics.quaternion.w = e.q[3];
        l.snowRest = num(e.sr) ? e.sr : 0;
        logSystem.syncPose(l); refreshLogBury(l);
      }
      syncLogObstacles();
    });
    guard(() => { if (st.shards) shardSystem.restore(st.shards); }); // v1.69: 倒木の位置を戻したあとに、かけらと接着を戻す
    guard(() => { if (st.tentBundleTaken) { tentBundle.savedTaken = true; takeTentBundle(); } }); // v1.92
    guard(() => { if (st.dollhouseTaken) takeDollhouseLying(); }); // v1.128
    guard(() => { if (st.treeDecor) { const r = treeDecor.restore(st.treeDecor); skipped += r.skipped; } }); // v1.160: 針葉樹の飾り
    guard(() => { // v1.104: 炎の松明
      const tt = st.torches; if (!tt || typeof tt !== 'object') return;
      for (const q of Array.isArray(tt.placed) ? tt.placed : []) if (Number.isFinite(q.x) && Number.isFinite(q.z) && q.life > 0) addFirePlaced(q.x, q.z, q.life);
      aiTorch.held = !!tt.aiHeld && hasAnyFireTorch();
    });
    guard(() => { // v1.99: キーボード・電池・銅鉱石
      const m = st.music; if (!m || typeof m !== 'object') return;
      if (m.kbTaken) takeKbPickup();
      kbBattery.restore(m.battery);
      if (inventory.count('music_button') > 0) inventory.remove('music_button', inventory.count('music_button'), { silent: true }); // v1.103の、演奏ボタン(アイテム)は、廃止した
      const st0 = m.station; // v1.104: 設置してあったキーボードを、同じ場所へ
      if (st0 && Number.isFinite(st0.x) && Number.isFinite(st0.z) && !station.active) { station.active = true; station.x = st0.x; station.z = st0.z; station.yaw = +st0.yaw || 0; station.source = typeof st0.source === 'string' ? st0.source : 'insect'; station.octave = Math.max(-2, Math.min(2, st0.octave | 0)); station.target = st0.target && Number.isFinite(st0.target.x) ? st0.target : null; musicRt.targetAt = -1; applyStationPose(); for (const fn of stationListeners) { try { fn(); } catch (e) { /* 通知先の失敗は、読み込みを止めない */ } } }
      if (m.memory) musicMemory.restore(m.memory); // v1.100
      for (const i of Array.isArray(m.copperTaken) ? m.copperTaken : []) { if (copperField.take(i)) interaction.unregister(copperField.pieces[i].iid); }
    });
    guard(() => { for (const i of Array.isArray(st.rockTaken) ? st.rockTaken : []) removeRock(i); }); // v1.86
    guard(() => { for (const i of Array.isArray(st.coalTaken) ? st.coalTaken : []) { if (coalField.take(i)) interaction.unregister(coalField.pieces[i].iid); } }); // v1.85
    guard(() => { for (const i of Array.isArray(st.moonTaken) ? st.moonTaken : []) { const m = moonBuried[i]; if (m) moonStones.take(m.id); } }); // v1.69
    guard(() => { for (const id of Array.isArray(st.remnants) ? st.remnants : []) remnantField.take(id); });
    guard(() => furnitureField.restore(st.furnitureTaken)); // v1.150
    guard(() => { // v1.151: 世界で、実際に拾った物を、家具リスト(持ち物)へ、つき合わせる(v1.154: インベントリ・チェストの中の家具アイテムも)(古い保存で、持ち物から外れた分の、戻し)
      if (!options.onFurnitureSync) return;
      const ids = [...furnitureField.serialize(), ...furnitureIdsInStorage()]; if (kbPickup.taken) ids.push('kb'); if (remnantField.items.some((it) => it.collected && it.kind === 'jack_o_lantern')) ids.push('lampPumpkin');
      options.onFurnitureSync(ids);
    });
    guard(() => {
      for (const e of Array.isArray(st.placed) ? st.placed : []) {
        if (e && e.id === 'tent') continue; // v1.161: 置いてあったテントは、廃止した(読み込まない)
        if (!e || typeof e.id !== 'string' || !isKnownItem(e.id) || !num(e.x) || !num(e.z)) { skipped++; continue; }
        if (Math.hypot(e.x, e.z) > PLAYABLE_RADIUS * 1.5) { skipped++; continue; }
        addPlacedItem(e.id, e.x, e.z, num(e.yaw) ? e.yaw : 0, { exact: true, silent: true, chest: e.chest, lit: e.lit, melt: e.melt, work: e.work, stone: e.stone });
      }
    });
    guard(() => {
      const w = st.weather; if (!w) return;
      if (num(w.snow)) weather.debugSetSnowDepth(Math.max(0, Math.min(SNOW_DEPTH_MAX, w.snow)));
      weather.setAutoMode(!!w.auto);
      if (!w.auto && typeof w.name === 'string') weather.setWeather(w.name);
    });
    guard(() => {
      const s = st.snowman; if (!s || !num(s.x) || !num(s.z)) return;
      if (Math.hypot(s.x - snowmanHomeX, s.z - snowmanHomeZ) > WANDER_RADIUS * 1.2) return;
      const h = num(s.heading) ? s.heading : 0;
      wander.pos.set(s.x, s.z); wander.target.set(s.x, s.z); wander.legs = []; wander.waiting = true; wander.waitTimer = 2; wander.waitElapsed = 0; wander.heading = h; wander.baseHeading = h;
      playerSnowman.group.position.set(s.x, snowGroundAt(s.x, s.z), s.z); playerSnowman.group.rotation.y = h;
    });
    return { skipped };
  }


  return {
    debugSanta: () => santaSleigh.launch(camera),
    canvas: renderer.domElement,
    setHour: (hour) => {
      // 指定した時刻へジャンプする(その後は自動でまた時間が進み続ける)
      gameHour = hour;
      const tod = applyTimeOfDay(gameHour);
      lastCreatureBucket = tod;
      applyCreatureAmbience(gameHour);
      return tod;
    },
    getHour: () => gameHour,
    enterWalkMode,
    /** v1.130: 歩行モードのまま、マウスだけ解放して、操作を止める(ドールハウスの編集へ進む時。歩行モードを抜けると、雪だるまの頭の中の視点が、一瞬、映るため)。歩行モードでなければ false。 */
    suspendWalk() { if (mode !== 'walk') return false; walk.setFrozen(true); walk.releasePointerForUi(); return true; },
    /** 編集を終えて、歩行へ戻す(マウスを、取り直す。ユーザー操作の中で呼ぶ)。 */
    resumeWalk() { if (mode !== 'walk') return false; walk.setFrozen(false); walk.endUiRelease(true); return true; },
    cycleCameraView,
    getCameraView: () => cameraView,
    getDefaultWalkView: () => DEFAULT_WALK_VIEW,
    setWander,
    isWandering: () => wanderActive,
    // v1.96(検証用): 雨宿り・落雷・感電・雪玉の当たり判定
    debugStorm: {
      strike: () => doStrike(), shock: () => startShock(), shelter: () => { shelterDebugForce = true; },
      state: () => ({ shock: shockState.active ? { ...shockState, phase: shockPose(shockState.age).phase } : null, shelter: { ...shelterInterest }, underTree: snowmanUnderTree(), leafCover: leafCover(), planner: strikePlanner.state(), speedMul: wander.speedMul || 1 }),
      moveSnowmanTo: (x, z) => { wander.pos.set(x, z); },
    },
    debugSnowball: {
      shapes: () => { rebuildSnowballShapes(); const out = {}; for (const sh of snowShapes) out[sh.kind] = (out[sh.kind] || 0) + 1; return out; },
      throwDir: (dx, dy, dz, from) => { // 指定の向き(と、あれば始点)へ雪玉を1個飛ばす。持ち物は減らさない
        const dir = new THREE.Vector3(dx, dy, dz).normalize(), v = throwVelocity(dir), o = from || { x: camera.position.x, y: camera.position.y, z: camera.position.z };
        const mesh = new THREE.Mesh(snowballGeo, snowballMat); const bb = { mesh, x: o.x, y: o.y, z: o.z, ...v, age: 0 }; mesh.position.set(bb.x, bb.y, bb.z); scene.add(mesh); snowballs.push(bb); return true;
      },
      fireStrength: () => placedItems.filter((i) => i.fire).map((i) => +(i.fireK === undefined ? 1 : i.fireK).toFixed(2)),
    },
    setCinemaMode,
    isCinemaMode: () => cinemaMode,
    getMode: () => mode,
    // v1.73: 座る・寝るエモート。kind は 'sit' | 'sleep' | 'stand'。歩行モードの時だけ受ける(見守りは、自分で決める)。
    emote: (kind) => { if (mode !== 'walk' && !(kind === 'stand')) return false; emoteBrain.request(kind); return true; },
    getEmoteState: () => emoteBrain.state,
    /** 検証用(管理者): 状態の確認と、モードに関わらずエモートを要求する・休憩の待ち時間を飛ばす。 */
    debugEmote: () => ({ restSpot: { ...restSpot }, butterfly: butterflyVisit.phase, state: emoteBrain.state, pose: emoteBrain.getPose(), nextRestIn: emoteBrain._s.nextRestIn, spotOk: emoteState.spotOk, canLie: emoteState.canLie, wheelOpen: emoteState.wheelOpen }),
    debugEmoteRequest: (kind) => emoteBrain.request(kind),
    debugRestInfo: () => ({ range: +footprintRange(playerSnowman.group.position.x, playerSnowman.group.position.z, playerSnowman.group.rotation.y).toFixed(3), x: playerSnowman.group.position.x, z: playerSnowman.group.position.z, patch: nearestFlowerPatch(playerSnowman.group.position.x, playerSnowman.group.position.z), restSpot: { ...restSpot } }),
    debugInteract: () => { const d = new THREE.Vector3(); camera.getWorldDirection(d); const g = playerSnowman.group.position; return { kind: interaction.getFocusedKind(), eye: [+camera.position.x.toFixed(2), +camera.position.y.toFixed(2), +camera.position.z.toFixed(2)], dir: [+d.x.toFixed(2), +d.y.toFixed(2), +d.z.toFixed(2)], snowman: [+g.x.toFixed(2), +g.z.toFixed(2)], mode }; },
    debugSetLook: (yaw, pitch) => { walk.lookRig.rotation.order = 'YXZ'; walk.lookRig.rotation.set(pitch, yaw, 0); }, // 検証用: 一人称の視線(ヨー・ピッチ。ラジアン。ピッチが負=下)
    debugDrops: { spawn: (key) => { const it = dropField.spawn(key); return it ? { id: it.id, x: it.x, z: it.z } : null; }, list: () => dropField.getItems().map((i) => ({ id: i.id, key: i.key, state: i.state, x: +i.x.toFixed(1), z: +i.z.toFixed(1) })), counts: () => dropField.counts(), interest: () => ({ ...dropInterest }), notice: () => ({ ...dropNotice }) },
    debugEmoteDue: () => { emoteBrain._s.nextRestIn = 0; },
    debugButterflyInfo: () => { playerSnowman.getNoseTipWorld(noseScratch); const c = butterflyVisit.position; return { phase: butterflyVisit.phase, dist: +Math.hypot(c.x - noseScratch.x, c.y - noseScratch.y, c.z - noseScratch.z).toFixed(3) }; },
    debugButterflyConfig: (patch) => Object.assign(BUTTERFLY_EVENT, patch || {}), // 検証用: 確率・時間帯などを変える
    debugEmoteConfig: (patch) => Object.assign(emoteBrain.config, patch || {}), // 検証用: 待ち時間などを短くする
    setEmoteWheelOpen,
    getMusicSource, // v1.97: 近くの自然物(キーボードを置く時に使う)
    tryLightTorch, // v1.104: 松明の木で、焚き火を叩く
    addAfterRender: (fn) => { afterRenderHooks.push(fn); }, getRenderCanvas: () => renderer.domElement, // v1.106: 動画の録画
    setRecordingMode: (on) => { recordingFixed = !!on; resize(); },
    capturePortrait: () => (portraitCanvas = renderPortrait({ renderer, scene, camera, out: portraitCanvas, after: () => { if (dollhouseMiniTarget && options.renderRoomMini) options.renderRoomMini(renderer, camera, dollhouseMiniTarget.holder); }, restore: () => renderer.render(scene, camera) })),
    getMusicPower: musicPower, ...stationApi, // v1.104: 3Dキーボードの設置・演奏
    debugMusic: { // 検証用
      stationState: () => ({ active: station.active, x: +station.x.toFixed(1), z: +station.z.toFixed(1), source: station.source, aimed: musicState.panelOpen }), placeStation: () => placeMusicStation(),
      giveKit: () => { inventory.add('midi_keyboard', 1); inventory.add('battery', 2); inventory.add('coal', 4); inventory.add('copper_ore', 2); return true; },
      state: () => ({ ...musicPower(), pickupTaken: kbPickup.taken, pickup: { x: +kbPickup.x.toFixed(2), z: +kbPickup.z.toFixed(2) }, copper: copperField.pieces.map((p) => ({ x: +p.x.toFixed(1), z: +p.z.toFixed(1), taken: p.taken })), cable: kbCable.isVisible() }),
      setCharge: (f) => kbBattery.restore({ inserted: true, charge: f }),
      perform: () => ({ active: perf.active, phase: perf.phase, place: perf.place, cooldownUntil: +performer.cooldownUntil().toFixed(0), now: +clock.elapsedTime.toFixed(0), taskPhase: wander.musicTask ? wander.musicTask.phase : null }), // v1.101
      forcePerform: (place) => { performer.finished(-1e9); const sp = performSpotFor(place); const songs = musicMemory.songs(place); if (!sp || !songs.length) return false; wander.musicTask = null; wander.legs = [{ x: sp.x, z: sp.z }]; wander.waiting = false; wander.target.set(sp.x, sp.z); wander.musicTask = { phase: 'goto', plan: { place, song: songs[0], fetch: false }, spot: sp, chestIt: null }; return true; },
      memory: () => Object.fromEntries(['tree', 'river', 'flower', 'insect', 'snow', 'star', 'stone'].map((k) => [k, { songs: musicMemory.songCount(k), notes: musicMemory.noteCount(k) }])), // v1.100
      songs: (place) => musicMemory.songs(place).map((q) => ({ id: q.id, x: q.x, z: q.z, notes: q.notes.length })),
    },
    isEmoteWheelOpen: () => emoteState.wheelOpen,
    // v1.46: 編集(観察)モード。歩行モード中は入れない。
    toggleEditMode: () => { if (mode === 'walk') return false; return editMode.toggle(); },
    isEditMode: () => editMode.isEnabled(),
    // v1.50: 起動画面などで選ぶ3モード(歩行/見守り/編集)。既定値は session-mode.js。
    setSessionMode: (id) => applySessionMode(id, {
      isWalking: () => mode === 'walk', exitWalk: exitWalkMode, enterWalk: () => enterWalkMode(),
      setWander, setAutoCamera: setCinemaMode,
      isEditing: () => editMode.isEnabled(), editEnable: () => editMode.enable(), editDisable: () => editMode.disable(),
    }),
    getSessionMode: () => currentSessionMode({ walking: mode === 'walk', editing: editMode.isEnabled(), wandering: wanderActive }),
    isHoldingLog: () => editMode.isHolding(),
    debugPhysicsStats: () => physics.stats(),
    /** 開発・検証用の操作口(通常のUIには出さない)。ブラウザ実機での通行の確認に使う。 */
    debugTraversal: {
      setManual: (on) => { debugManual = !!on; },
      /** 固定の刻み幅で、n コマ進める(実時間に依らず再現できる)。 */
      // v1.80: 描画なしの早送り(解析用)。seconds 秒ぶん、描画を省いて、ロジックだけを dt 刻みで進める。ログの件数を返す。
      fastForward: (seconds, dt = 0.1) => {
        const orig = clock.getDelta; const n = Math.round(seconds / dt);
        clock.getDelta = () => { clock.elapsedTime += dt; return dt; };
        simOnly = true;
        try { for (let i = 0; i < n; i++) renderFrame(); } finally { clock.getDelta = orig; simOnly = false; }
        return activityLog.sizes();
      },
      advance: (n, dt = 1 / 30) => {
        const orig = clock.getDelta;
        clock.getDelta = () => { clock.elapsedTime += dt; return dt; };
        try { for (let i = 0; i < n; i++) renderFrame(); } finally { clock.getDelta = orig; }
      },
      state: () => ({
        mode, x: playerSnowman.group.position.x, y: playerSnowman.group.position.y, z: playerSnowman.group.position.z,
        ground: terrainHeightAt(playerSnowman.group.position.x, playerSnowman.group.position.z) + weather.getSnowDepth(),
        heading: playerSnowman.group.rotation.y,
        grounded: mode === 'walk' && !wanderActive ? walk.isGrounded() : nonWalkVertical.grounded,
        climbing: mode === 'walk' && !wanderActive ? walk.isClimbing() : aiClimb.active,
        inWater: Number.isFinite(getWaterSurfaceAt(playerSnowman.group.position.x, playerSnowman.group.position.z, terrainHeightAt)),
        supported: traversal.isSupportedBySurface(playerSnowman.group.position.x, playerSnowman.group.position.z, playerSnowman.group.position.y),
        wandering: wanderActive, legs: wander.legs.map((l) => ({ x: l.x, z: l.z, act: l.act || null })), routeKey: wander.routePlan ? wander.routePlan.key : null,
        failures: traversalFailures.size(),
      }),
      teleport: (x, z, heading) => {
        if (mode === 'walk') { walk.playerPos.set(x, 0, z); if (Number.isFinite(heading)) walk.setHeading(heading); }
        wander.pos.set(x, z); prevSnowX = null; nonWalkVertical.snap();
        playerSnowman.group.position.set(x, terrainHeightAt(x, z), z);
        if (Number.isFinite(heading)) playerSnowman.group.rotation.y = heading;
      },
      setHeading: (h) => { walk.setHeading(h); },
      groundAt: (x, z) => terrainHeightAt(x, z) + weather.getSnowDepth(),
      waterAt: (x, z) => Number.isFinite(getWaterSurfaceAt(x, z, terrainHeightAt)),
      walkWaterAt: (x, z) => Number.isFinite(dryWaterSurfaceAt(x, z)),
      /** 川をまたぐのに向いた地点: 長さlenの丸太の両端が、水ではない同じくらいの高さの地面に載る場所を探す。 */
      findCrossing: (len = 16) => {
        const cl = getRiver().centerline; let best = null;
        const endD = len / 2 - 1.0; // 丸太の端が岸に1mだけ載る
        for (let i = 6; i < cl.length - 6; i += 2) {
          const a = cl[i - 3], b = cl[i + 3], c = cl[i];
          let tx = b.x - a.x, tz = b.z - a.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          const nx = -tz, nz = tx;
          const pA = { x: c.x + nx * endD, z: c.z + nz * endD }, pB = { x: c.x - nx * endD, z: c.z - nz * endD };
          if (Math.hypot(pA.x, pA.z) > PLAYABLE_RADIUS - 8 || Math.hypot(pB.x, pB.z) > PLAYABLE_RADIUS - 8) continue;
          if (getWaterSurfaceAt(pA.x, pA.z, terrainHeightAt) > -Infinity || getWaterSurfaceAt(pB.x, pB.z, terrainHeightAt) > -Infinity) continue;
          // 丸太の下に水がある(川をまたぐ)ことと、両端の外側(進入路・出口)が水ではないこと
          const outA = { x: c.x + nx * (endD + 2.5), z: c.z + nz * (endD + 2.5) }, outB = { x: c.x - nx * (endD + 2.5), z: c.z - nz * (endD + 2.5) };
          if (getWaterSurfaceAt(outA.x, outA.z, terrainHeightAt) > -Infinity || getWaterSurfaceAt(outB.x, outB.z, terrainHeightAt) > -Infinity) continue;
          if (!(getWaterSurfaceAt(c.x, c.z, terrainHeightAt) > -Infinity)) continue;
          const hA = terrainHeightAt(pA.x, pA.z), hB = terrainHeightAt(pB.x, pB.z), hOA = terrainHeightAt(outA.x, outA.z), hOB = terrainHeightAt(outB.x, outB.z);
          const score = Math.abs(hA - hB) * 2 + Math.abs(hOA - hA) + Math.abs(hOB - hB);
          if (!best || score < best.score) best = { score, x: c.x, z: c.z, nx, nz, half: endD, hA, hB, width: c.width };
        }
        return best;
      },
      /** 指定した寸法の丸太を、水平な姿勢(根元(x,z)・軸の高さaxisY・向きyaw)で静止状態として置く。 */
      placeLog: ({ type = 'long_trunk', length, radius, x, z, yaw, axisY, tilt = 0 }) => {
        const spec = { type, seed: 7, length, radius, radiusTop: radius * 0.9, taper: 0.9, bend: 0, age: 'seasoned', foliage: 0, pickable: false };
        const wood = createFallenWood(spec);
        wood.position.set(x, axisY, z);
        wood.quaternion.copy(levelQuaternion(yaw));
        scene.add(wood);
        const log = { x, z, scale: length / 1.6, mesh: wood, type, spec, dims: collisionDims(spec), pickable: false,
          physicalProperties: woodPhysicalProperties(spec), material: woodMaterial(spec) };
        fallenLogs.push(log); logSystem.attach(log); syncLogObstacles();
        burialCandidates.push({ mesh: wood, baseY: wood.position.y, heightM: 0 }); refreshLogBury(log); // v1.56-H4: 本物の倒木と同じく、積雪で隠れる対象にする
        const handle = ++debugLogSeq; debugLogs.set(handle, log); // 配列の位置は変わりうるので、参照で覚える
        return handle;
      },
      removeLog: (handle) => { const l = debugLogs.get(handle); if (!l) return; debugLogs.delete(handle); l.collected = true; l.mesh.visible = false; logObstacles.remove(l); logAvoidObstacles.remove(l); logSystem.remove(l); const i = fallenLogs.indexOf(l); if (i >= 0) fallenLogs.splice(i, 1); scene.remove(l.mesh); },
      clearFailures: () => traversalFailures.clear(),
      /** 開発・検証用: 拾い物・ポーチ・チェストの状態と、星の設置。 */
      collect: {
        plantStar: (x, z) => fallingStars.debugPlant(x, z),
        setCapacity: (n) => pouch.setCapacity(n),
        igloos: () => placedItems.filter((q) => q.igloo).map((q) => ({ x: +q.x.toFixed(1), z: +q.z.toFixed(1), melt: +q.melt.toFixed(3) })),
        snow: { dents: () => snowDents.count(), balls: () => snowballs.length, gatherNow: (x, z) => collectSnow(x, z), throwNow: () => throwSnowball(), melt: () => snowballMeltTimer },
        tentBundle: () => ({ x: +tentBundle.x.toFixed(2), z: +tentBundle.z.toFixed(2), taken: tentBundle.taken }),
        furnitureDrops: () => ({ built: furnitureField.built, items: furnitureField.items.map((i) => ({ id: i.id, x: +i.x.toFixed(2), z: +i.z.toFixed(2), side: i.plan.side, taken: i.taken, height: +i.height.toFixed(2) })), plans: furnitureField.plans.length }), // v1.150
        dollhouseLying: () => ({ x: +dollhouseLying.x.toFixed(2), z: +dollhouseLying.z.toFixed(2), taken: dollhouseLying.taken }), // v1.128
        rocks: () => rockClusters.map((r, i) => ({ i, x: +r.x.toFixed(2), z: +r.z.toFixed(2), scale: +r.scale.toFixed(2), taken: !!r.taken })),
        clearings: () => clearings.map((c) => ({ x: +c.x.toFixed(1), z: +c.z.toFixed(1), rise: +c.rise.toFixed(2) })),
        coalPieces: () => coalField.pieces.map((q) => ({ i: q.index, x: +q.x.toFixed(2), z: +q.z.toFixed(2), taken: q.taken })),
        chestPos: () => { const it = placedItems.find((q) => q.chest); if (!it) return null; const st = chestStandOf(it); return { x: it.x, z: it.z, standX: st.x, standZ: st.z }; },
        info: () => ({
          carried: Object.fromEntries(pouch.carried()), total: pouch.total(), full: pouch.isFull(), cap: pouch.capacity,
          chests: placedChests.map((c) => c.storage.contents()), chestOpen: placedChests.some((c) => c.isOpen()),
          invStar: inventory.count('star'), invTwig: inventory.count('twig'), stars: fallingStars.getLanded().length,
          collectPhase: wander.collectTask ? wander.collectTask.phase : null, basePhase: wander.baseTask ? wander.baseTask.phase : null,
          logs: fallenLogs.filter((l) => !l.collected && ['twig', 'small_branch'].includes(l.type)).length,
        }),
        senseAll: (x, z) => collectRegistry.sense(x, z, { now: clock.elapsedTime }).map((c) => ({ kind: c.kind, d: +c.dist.toFixed(1) })),
        renderInfo: () => ({ programs: renderer.info.programs ? renderer.info.programs.length : -1, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, texs: renderer.info.memory.textures }),
        registry: collectRegistry, pouch, fallingStars, inventory,
        remnants: remnantField, remnantPlans, equipment, lanternLights, placedItems, addPlacedItem,
      },
      /** 開発・検証用: 見守りの雪だるまの次の行き先を指定する(待機を打ち切って、その地点へ歩かせる)。 */
      goTo: (x, z) => { wander.waiting = false; wander.turningAway = 0; wander.legs = [{ x, z }]; wander.detouring = 0; wander.target.set(x, z); wander.activity = 'walk'; wander.nextRestMin = 2; wander.nextRestMax = 4; resetStuckCheck(); },
      wanderInfo: () => ({ target: [wander.target.x, wander.target.y], pos: [wander.pos.x, wander.pos.y], heading: wander.heading, legsList: wander.legs.map((l) => [+l.x.toFixed(1), +l.z.toFixed(1)]), strikes: wander.noApproachStrikes, legs: wander.legs.length, waiting: wander.waiting, turning: wander.turningAway > 0, detouring: wander.detouring, escape: escapeState.level, escapes: escapeState.total, blockedGoals: escapeState.blockedGoals.length }),
      forceCrossing: () => { debugForceCrossing = true; wander.waiting = true; wander.waitTimer = 0; wander.turningAway = 0; },
      planCrossing: (x, z) => { const p = traversal.planLogCrossing(x, z, { isFailed: (k) => traversalFailures.isFailed(k) }); return p ? { key: p.key, action: p.mount.action, rise: p.mount.rise, span: p.span } : null; },
      tv: traversal,
      // v1.56-H5(検証用): 行き詰まり対策(進捗の見張り・乗り越え・最後のジャンプ)
      watchdogInfo: () => ({ ...stagnation.info(), stats: { ...watchdogStats }, hurdle: wander.hurdle ? wander.hurdle.phase : null, hop: !!wander.hop, escapes: escapeState.total, y: nonWalkVertical.y }),
      forceStagnation: (level) => handleStagnation(level),
      planHurdle: (fx, fz, tx, tz) => { const p = traversal.planHurdle(fx, fz, tx, tz, { isBlocked: (x, z) => isNonLogObstacleAt(x, z, 0.7) }); return p ? { approach: p.approach, crest: p.crest, exit: p.exit, rise: p.rise, drop: p.drop } : null; },
      setWanderPos: (x, z) => { wander.pos.set(x, z); nonWalkVertical.snap(); },
      resetWatchdog: () => { stagnation.markProgress(); repeats.clear(); },
      setWatchdogConfig: (c) => Object.assign(stagnation.cfg, c), // 検証用: 見張りの秒数を短くして、速く確かめる
    },
    _editMode: editMode, _logSystem: logSystem, _physics: physics,
    exitWalkMode,
    // --- v1.43: プレイヤーインベントリ(メイン27+ホットバー9。ホットバーもその一部) ---
    captureWorldState, restoreWorldState, // v1.57 / E7
    getInventory: () => inventory.snapshot(),
    onInventoryChange: (fn) => inventory.onChange(fn),
    setInventoryOpen,
    isInventoryOpen: () => inventoryOpen,
    clickInventorySlot: (area, i, button, opts) => inventory.clickSlot(area, i, button, opts),
    inventoryHotkeySwap: (area, i, hotbarIndex) => inventory.hotkeySwap(area, i, hotbarIndex),
    convertLogToWood: () => inventory.convert('log', 1, 'wood', LOG_TO_WOOD),
    canPlaceStarHere,
    placeStarOnNearbyTree,
    selectHotbar: (i) => inventory.select(i),
    hotbarNext: () => inventory.next(),
    hotbarPrev: () => inventory.prev(),
    /** 今狙っている対象へアクションする(左クリック/スマホの専用ボタン)。歩行モード以外では何もしない。
     * v1.41: 対象の有無やアクションの成否に関わらず、右腕を伸ばす動作を再生する
     * (「押せば手が動く」という身体的な手応えを、当たり外れより先に返すため)。 */
    triggerInteract: () => {
      if (mode !== 'walk' || emoteBrain.isBusy() || emoteState.wheelOpen) return false; // v1.73: 座っている間・ホイールを開いている間は、何もしない
      playerSnowman.triggerActionSwing();
      firstPersonHands.triggerActionSwing();
      return interaction.trigger();
    },
    /** v1.81: ボタンを押した/離した(長押しのある対象用)。押した時の腕の動きは triggerInteract と同じ。 */
    interactPress: () => {
      if (mode !== 'walk' || emoteBrain.isBusy() || emoteState.wheelOpen) return false;
      playerSnowman.triggerActionSwing();
      firstPersonHands.triggerActionSwing();
      if (startGather()) return true; // v1.94: 雪玉を投げる / 雪面を集める
      return interaction.press();
    },
    interactRelease: () => { stopGather(); return interaction.release(); },
    canPlaceHeld, // v1.91
    getFocusedKind: () => interaction.getFocusedKind(),
    /** 開発用(コンソールから): 今すぐ星を落とす。通常のUIには出さない。 */
    /**
     * デバッグイベント: ポーチをいっぱいにして(星と小枝を交互に)、見守りの雪だるまにチェストへしまいに行かせる。
     * 見守りで動いていなければ、動きが見えるように見守りの動きを始める。戻り値: 入れた数。
     */
    /** 持ち物の画面を開く側(index.html)が、チェストの画面を開閉する。 */
    closeChestUi: () => closeChestUi(),
    openChestUi: () => openChestUi(),
    /** 手に持っている物を1個、前に置く(Qキー)。 */
    placeHeldItem: (aim) => placeHeldItem(!!aim),
    getEquipment: () => equipment,
    /** デバッグイベント: ジャック・オー・ランタンを、雪だるまの近くの地面に3つ落とす。 */
    debugDropLanterns: (n) => debugDropLanterns(n),
    /** デバッグイベント: ジャック・オー・ランタンを、持ち物に3個入れる。 */
    debugGiveLanterns: (n = 3) => { let k = 0; for (let i = 0; i < n; i++) if (inventory.add('jack_o_lantern', 1)) k++; return k; },
    debugFillPouchToChest: () => {
      let n = 0;
      while (!pouch.isFull() && n < 64) { if (!pouch.take(n % 2 === 0 ? 'star' : 'twig')) break; n++; }
      if (!wanderActive) setWander(true);
      wander.collectTask = null; wander.baseTask = null; wander.legs = []; wander.turningAway = 0; wander.detouring = 0;
      wander.waiting = true; wander.waitTimer = 0; wander.waitElapsed = 0; // 次の行動の選び直し → ポーチが満杯なので、チェストへ帰る
      return { filled: n, total: pouch.total() };
    },
    debugTriggerStar: () => fallingStars.trigger({ x: playerSnowman.group.position.x, z: playerSnowman.group.position.z }),
    debugGetStarState: () => ({ phase: fallingStars.getPhase(), countdown: fallingStars.getCountdown(), star: fallingStars.getActive(), placed: treeDecor.getPlaced(), pouch: inventory.snapshot() }),
    // --- v1.37: スマホの画面上コントローラ(ジョイスティック+A/Bボタン)用API ---
    // enableTouchControls()を呼ぶと、ポインターロック無しでも
    // setVirtualMove/setVirtualRun/triggerJumpでの操作が有効になる
    // (呼び出し側のindex.htmlが、タッチデバイスを検出した時に一度だけ呼ぶ想定)。
    enableTouchControls: () => walk.enableVirtualControls(),
    isTouchControlsEnabled: () => walk.isVirtualControlsEnabled(),
    setVirtualMove: (x, z) => walk.setVirtualMove(x, z),
    setVirtualRun: (running) => walk.setVirtualRun(running),
    triggerJump: () => walk.triggerJump(),
    /** v1.58: 画面のドラッグで視点を回す(dx,dyはラジアン)。歩行モード以外では何もしない。 */
    addTouchLook: (dx, dy) => { if (mode === 'walk') walk.addLook(dx, dy); },
    /** v1.58: 編集モード(スマホ): 移動/回転の切り替えと、つかんでいる丸太を離す。 */
    setEditGizmoMode: (m) => editMode.setMode(m),
    releaseEditHeld: () => editMode.release(),
    startAudio,
    isAudioOn: () => audioOn,
    // 水面の品質('off' | 'standard' | 'high')。offは水面処理を最軽量にし、波紋も出さない。
    setWaterQuality: (q) => {
      setRiverQuality(q);
      weather.setWaterRipplesEnabled(getRiverQuality() !== 'off');
    },
    getWaterQuality: () => getRiverQuality(),
    // v1.66: 川面への星と月の映り込みのオン/オフ(押した瞬間に反映される)
    setWaterReflection: (on) => { waterReflectionEnabled = !!on; },
    getWaterReflection: () => waterReflectionEnabled,
    setWeather: (name) => weather.setWeather(name),
    // v1.64(検証用): 星空の状態の確認と、流れ星をすぐ1つ出す
    // ---- v1.69: 星のかけら・月のかけら(編集モードのパネルから使う) ----
    getShardPanel: () => shardPanelState(),
    getDebugLog: () => debugLog.toObject(),          // v1.69: ログ(出来事 + その時点の状態)をオブジェクトで返す
    downloadDebugLog: () => debugLog.download(),
    // v1.80: 活動ログ(歩いた経路・出来事)。管理者が書き出して解析する。
    getActivityLog: () => activityLog.toObject({ meta: activityLogMeta() }),
    downloadActivityLog: (format = 'json') => activityLog.download(format, { meta: activityLogMeta() }),
    clearActivityLog: () => activityLog.clear(),
    setActivityLogEnabled: (v) => activityLog.setEnabled(v),
    getActivityLogSizes: () => activityLog.sizes(),     // v1.69: JSONファイルとして書き出す(ファイル名を返す)
    debugLogEvent: (kind, data) => debugLog.log(kind, data),
    craftShards: (kind) => craftShardsFromPool(kind),
    craftRecipe: (id) => craftRecipeFromPool(id), // v1.81
    openBuildMode: (at, changed, onClose) => (buildModeRef || (buildModeRef = createBuildMode({ scene, camera, canvas: renderer.domElement }))).open(at, { ...builderApi(), ...createBuildStore(at.work, { count: poolCount, take: poolTake, give: (id) => isKnownItem(id) && poolGive(id), builds: builderApi().owned }), changed: () => { shardPanelDirty = true; changed(); } }, onClose), // v1.188
    builderApi,
    /** v1.192: 本棚に飾れる建築(持ち物・チェスト・建築台の全部)。 */
    shelfBuilds: () => {
      const n = {}, add = (id, c) => { if (decodeBuild(id) && isKnownItem(id)) n[id] = (n[id] || 0) + c; };
      for (const id of Object.keys(ITEM_DEFS)) if (decodeBuild(id) && inventory.count(id) > 0) add(id, inventory.count(id));
      for (const it of placedItems) {
        if (it.chest) for (const s of it.chest.storage.slots) if (s) add(s.id, s.count);
        if (it.work) for (const id of it.work.works || []) add(id, 1);
      }
      return Object.entries(n).map(([id, count]) => ({ id, count }));
    },
    getTableCrafts, // v1.81
    getHandCrafts: () => getTableCrafts('inventory'), // v1.164
    // v1.74: 星の松明を作る。持ち物の画面(歩行)・かけらパネル(編集)から。数は、持ち物とチェストの合計。
    craftStarTorch: (from) => craftStarTorchFromPool(from === 'log' ? 'log_to_star_torch' : 'star_torch'), // from: 'twig'(既定) | 'log'(v1.75)
    getInventoryCraft: () => ({ twig: poolCount('twig'), starShard: poolCount('star_shard'), starTorch: poolCount('star_torch'), canCraftStarTorch: poolCount('twig') >= 1 && poolCount('star_shard') >= 1, log: poolCount('log'), canCraftStarTorchLog: poolCount('log') >= 1 && poolCount('star_shard') >= 1, canCraftTable: poolCount('log') >= 1 }),
    attachShard: (kind) => attachShardToHeld(kind),
    detachShard: (kind) => detachShardFromHeld(kind), // v1.71
    // v1.71: 接着モード
    glueBegin: () => glueTool.begin(), glueCancel: () => glueTool.cancel(), glueConfirm: () => glueTool.confirm(),
    glueSetParam: (name, v) => glueTool.setParam(name, v), glueSetParams: (o) => glueTool.setParams(o), glueSetSnap: (on) => glueTool.setSnap(on), gluePreset: (n) => glueTool.preset(n),
    glueBeginEdit: () => glueTool.beginEdit(), glueDetach: () => glueTool.detachSelected(), glueClearSelection: () => glueTool.clearSelection(),
    getGlueState: () => glueTool.getState(), _glueTool: glueTool, _editMode: editMode, // _ で始まる物は、確認用(管理者のデバッグ画面から使う)
    debugShards: () => ({ pool: { star: poolCount('star'), starShard: poolCount('star_shard'), moonStone: poolCount('moon_stone'), moonShard: poolCount('moon_shard') }, counts: shardSystem.count(), groups: physics.stats().groups, moon: moonStones.getLanded().length }),
    getStarfieldInfo: () => starfield.getInfo(),
    debugTriggerMeteor: () => starfield.triggerMeteor(),
    debugSetSnowDepth: (d) => weather.debugSetSnowDepth(d), // v1.56-H4: 検証用
    getWeather: () => weather.getWeather(),
    setWeatherAuto: (enabled) => weather.setAutoMode(enabled),
    isWeatherAuto: () => weather.isAutoMode(),
    setSeason: (name) => {
      season.setManualSeason(name);
      lastSeasonKey = null; // 次フレームで確実に重み・落ち葉表示を再適用させる
    },
    getSeason: () => season.getSeason(),
    // 2026-09(v1.31): 紅葉・落ち葉のデバッグ用。実際の日付を待たずに、
    // 秋の進み具合(色・落葉・落ち葉の発生量すべてに連動)を強制したり、
    // 今すぐ大量の葉を舞わせて動きを確認したりできる。
    setAutumnDebugProgress: (v) => season.setDebugAutumnProgress(v),
    // 2026-09(v1.32): 「ボタンを押しても何も起こらない」への対応。実際の
    // 広葉樹の位置(遠く・画面外かもしれない)ではなく、必ずカメラの目の前
    // (少し上・少し先)に葉を発生させることで、木を探さなくても確実に
    // 見えるようにした。
    burstLeafFall: (n) => {
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      const cx = camera.position.x + fwd.x * 2.5;
      const cz = camera.position.z + fwd.z * 2.5;
      const debugSource = [{ x: cx, z: cz, top: camera.position.y + 2.0, radius: 1.5 }];
      return leafFall.burst(n, debugSource);
    },
    getSeasonLabel: () => getSeasonLabel(season.getSeason()),
    isSeasonManual: () => season.isManual(),
    getWorldGenInfo: () => (worldGen ? { enabled: true, seed: worldGen.seed } : { enabled: false }),
    getWeatherDebug: () => ({ rainIntensity: weather.getRainIntensity(), sky: weather.getSkyModifier() }),
    resize,
    stop: () => {
      running = false;
      orbitControls.dispose();
      walk.dispose();
      glueTool.dispose();
    },
  };
}
