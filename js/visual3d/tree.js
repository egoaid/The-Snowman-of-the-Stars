// tree.js
// 低ポリの針葉樹(モミ/マツ)を作る。幹はCylinder、葉は複数のConeを
// 重ねて階層状にする。トゥーンシェーディングで陰影を段階的にする。

import * as THREE from 'three';
import { getToonGradientMap } from './shading.js';
import { buildBroadleafGeometry } from '../broadleaf-geometry.js'; // v1.145: 広葉樹の形
import { buildConiferGeometry, CONIFER_VARIANTS } from '../conifer-geometry.js'; // v1.143: 閉じた立体の枝葉と、別立体の雪

const TRUNK_MATERIAL = new THREE.MeshToonMaterial({ color: 0x5a3a22, gradientMap: getToonGradientMap() });
const LEAF_MATERIAL = new THREE.MeshToonMaterial({ color: 0x3d6a34, gradientMap: getToonGradientMap(), vertexColors: true }); // v1.143: 面ごとの明暗は、頂点色(季節・時間の色は、material.color が、掛かる)

// 2026-09(季節システム): 全ての針葉樹がこの1つのMaterialを共有しているため、
// ここの色を変えるだけで、シーン中の全ての木の葉色を一括で変更できる
// (木ごとに個別のMaterialを持たせる必要がない)。季節に応じた葉色は
// scene3d.js側でseason.jsの色を毎フレームなめらかに補間してここへ渡す。
const _leafColorScratch = new THREE.Color();
export function setLeafTint(color) {
  _leafColorScratch.set(color);
  LEAF_MATERIAL.color.copy(_leafColorScratch);
}
/** 全ての針葉樹と共有している葉のMaterial(季節の色・積雪が一括で効く)。倒木の葉も同じものを使う。 */
export function getLeafMaterial() { return LEAF_MATERIAL; }
export function getLeafColor(outColor) {
  return outColor.copy(LEAF_MATERIAL.color);
}

// v1.143: 針葉樹の雪は、葉とは別の立体(各段の上の面に沿って積もる、厚みのあるキャップ)。
//   これまでは、葉の色を白へ寄せ、法線方向へ一律に膨らませていた(木全体が白い円錐の集まりになり、緑も見えなかった)。
//   雪の量(0〜1)は、全部の木で共通の uniform(uConiferSnow)。頂点ごとの aOff(厚み)と aShrink(雪が少ない時の、頂上へのずれ)を、GPUで、切り替える。
//   雪が0の間は、材質ごと、非表示(雪の無い季節に、余計な描画を、しない)。
function makeConiferSnowMaterial(uniform, cacheKey) {
  const m = new THREE.MeshToonMaterial({ color: 0xf4f8ff, gradientMap: getToonGradientMap() });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uConiferSnow = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aOff;\nattribute vec3 aShrink;\nuniform float uConiferSnow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += aOff * uConiferSnow + aShrink * (1.0 - uConiferSnow);');
  };
  m.customProgramCacheKey = () => cacheKey;
  m.visible = false;
  return m;
}
const coniferSnowUniform = { value: 0 };
const SNOW_MATERIAL = makeConiferSnowMaterial(coniferSnowUniform, 'conifer-snow-v1.143');
// v1.160: 飾り付けをした木は、あとから降る雪が、ほかの木より、少ししか積もらない(飾りが見えるように)。飾った木だけ、この材質へ替える。
export const DECORATED_SNOW_FACTOR = 0.22;
const decoratedSnowUniform = { value: 0 };
const DECORATED_SNOW_MATERIAL = makeConiferSnowMaterial(decoratedSnowUniform, 'conifer-snow-decorated-v1.160');
/** 針葉樹に積もる雪の量(0〜1)。0〜0.03 は、雪のメッシュごと、非表示。飾った木は、DECORATED_SNOW_FACTOR 倍。 */
export function setConiferSnow(amount) {
  const a = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
  coniferSnowUniform.value = a;
  SNOW_MATERIAL.visible = a > 0.03;
  decoratedSnowUniform.value = a * DECORATED_SNOW_FACTOR;
  DECORATED_SNOW_MATERIAL.visible = a > 0.03;
}
export function getConiferSnowMaterial() { return SNOW_MATERIAL; }
export function getDecoratedSnowMaterial() { return DECORATED_SNOW_MATERIAL; }
/** 旧: 葉の法線方向への一律な膨張(v1.143で廃止。呼ばれても、何もしない)。 */
export function setLeafSnowBulk() { /* 廃止: setConiferSnow を使う */ }

// ============================================================================
// 2026-09(v1.30): 広葉樹(混交林・紅葉用)
// ============================================================================
// 針葉樹(円錐を重ねたモミ/マツ)とは別に、丸みのある「塊」を組み合わせた
// 広葉樹を用意する。針葉樹は季節でほとんど色が変わらないのに対し、こちらは
// 秋に黄→橙→赤へ鮮やかに色づき、冬には落葉する(season.jsの
// getBroadleafLeafColor/getBroadleafDefoliationと連動させる)。
//
// 色は、針葉樹と同じ「共有マテリアルの色を書き換える」方式だが、木ごとの
// 見た目に変化を持たせるため、少しずつ色相・彩度をずらした複数
// (BROADLEAF_PALETTE_SIZE個)のマテリアルを用意し、各木の樹冠の塊(ブロブ)
// ごとにどれを使うかを木の種(seed)で決める。setBroadleafTint()を呼ぶと、
// 全パレットが「その基準色を中心に散らした色」へ一括で更新されるため、
// 季節が進んでも(全ての広葉樹の色が個別にばらつきながら)まとまって
// 変化していくように見える。
const BROADLEAF_PALETTE_SIZE = 4;
// 各パレット要素の、基準色からの相対オフセット(色相は加算、彩度・明度は乗算)。
const BROADLEAF_PALETTE_OFFSETS = [
  { h: -0.025, s: 1.05, l: 1.08 },
  { h: 0.02, s: 0.92, l: 0.94 },
  { h: 0.055, s: 1.08, l: 0.86 },
  { h: -0.01, s: 0.82, l: 1.15 },
];
const BROADLEAF_LEAF_MATERIALS = Array.from({ length: BROADLEAF_PALETTE_SIZE }, () =>
  new THREE.MeshToonMaterial({ color: 0x2f6b2a, gradientMap: getToonGradientMap() })
);
const _broadleafBase = new THREE.Color();
const _broadleafHsl = { h: 0, s: 0, l: 0 };
export function setBroadleafTint(color) {
  _broadleafBase.set(color);
  _broadleafBase.getHSL(_broadleafHsl);
  BROADLEAF_LEAF_MATERIALS.forEach((mat, i) => {
    const off = BROADLEAF_PALETTE_OFFSETS[i % BROADLEAF_PALETTE_OFFSETS.length];
    const h = ((_broadleafHsl.h + off.h) % 1 + 1) % 1;
    const s = Math.min(1, Math.max(0, _broadleafHsl.s * off.s));
    const l = Math.min(1, Math.max(0, _broadleafHsl.l * off.l * 1.15)); // v1.145: 面ごとの明暗(頂点色)で、全体が少し暗くなる分を補う
    mat.color.setHSL(h, s, l);
  });
}
export function getBroadleafPaletteSize() {
  return BROADLEAF_PALETTE_SIZE;
}

// 2026-09(v1.34改訂): 広葉樹の枝分かれ構造(段数・本数・葉の数・大きさ)を
// 設定パネルから調整できるようにするためのパラメータ。'full'=大木(1本だけ、
// キャンプの目印。思い切り複雑にする)、'simple'=背景の森の広葉樹(本数が
// 多いので既定は控えめ)。tiersが増えるほど、branchCountsの各要素の掛け算
// 分だけメッシュ数が増えていく点に注意(例: [3,3,3]なら3+9+27=39本の枝)。
const BROADLEAF_SHAPE_PARAMS = {
  full: { tiers: 3, branchCounts: [3, 3, 3, 3], leavesPerTwig: 2, leafSizeScale: 1.1 },
  simple: { tiers: 1, branchCounts: [6, 3, 3, 3], leavesPerTwig: 2, leafSizeScale: 1.0 },
};

/**
 * 広葉樹の枝分かれパラメータを変更する。既に生成済みのツリーには影響しない
 * (ジオメトリを都度組み替えるコストが高いため、地形自動生成と同様に
 * 「設定→ページ再読み込みで反映」という運用を想定している)。
 * @param {'full'|'simple'} detail
 * @param {{tiers?:number, branchCounts?:number[], leavesPerTwig?:number, leafSizeScale?:number}} params
 */
export function setBroadleafShapeParams(detail, params) {
  const target = BROADLEAF_SHAPE_PARAMS[detail];
  if (!target || !params) return;
  if (Number.isFinite(params.tiers)) {
    target.tiers = Math.max(1, Math.min(4, Math.round(params.tiers)));
  }
  if (Array.isArray(params.branchCounts)) {
    target.branchCounts = target.branchCounts.map((existing, i) => {
      const v = params.branchCounts[i];
      return Number.isFinite(v) ? Math.max(1, Math.min(8, Math.round(v))) : existing;
    });
  }
  if (Number.isFinite(params.leavesPerTwig)) {
    target.leavesPerTwig = Math.max(1, Math.min(3, Math.round(params.leavesPerTwig)));
  }
  if (Number.isFinite(params.leafSizeScale)) {
    target.leafSizeScale = Math.max(0.5, Math.min(1.8, params.leafSizeScale));
  }
}

/**
 * 現在の広葉樹の枝分かれパラメータを取得する(設定パネルの初期値表示用)。
 * @param {'full'|'simple'} detail
 */
export function getBroadleafShapeParams(detail) {
  const target = BROADLEAF_SHAPE_PARAMS[detail];
  if (!target) return null;
  return { ...target, branchCounts: [...target.branchCounts] };
}

// ============================================================================
// v1.145: 広葉樹の作り直し(参考画像 hardwood-1〜3)
//   形の生成は js/broadleaf-geometry.js(three.js に依存しない)。ここでは、その形を、メッシュにするだけ。
//   ・枝は、ぜんぶ1つの「つながったメッシュ」(bark)。幹→大枝→中枝→小枝と、先ほど細くなる。
//   ・葉は、枝先の、平たいドーム状の塊(canopyBlobs)。季節の色・落葉は、これまでどおり、塊ごとに効く。
//   ・冬の雪: 樹皮と葉の材質に、共通の uniform(uBlSnow)。「上を向いた面」が、雪の量に応じて、白くなる
//     (雪が少ない間は、いちばん上向きの面だけ。増えるほど、斜めの面まで)。メッシュは、増えない。
// ============================================================================
const BLSNOW_COLOR = 'vec3(0.96, 0.98, 1.0)';
const broadleafSnowUniform = { value: 0 };
/** 広葉樹(枝・葉)に積もる雪の量(0〜1)。全部の広葉樹で共通。 */
export function setBroadleafSnow(amount) {
  broadleafSnowUniform.value = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
}
/** 材質に「上向きの面が白くなる」雪を足す。lowTh=雪が最大のとき、白くなる面の、下限の上向き度(0〜1)。 */
function patchBroadleafSnow(material, lowTh, key) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBlSnow = broadleafSnowUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBlSnow;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 blWorldN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
        float blK = clamp(uBlSnow * 6.0, 0.0, 1.0);
        float blTh = mix(0.92, ${lowTh.toFixed(2)}, clamp(uBlSnow, 0.0, 1.0));
        float blS = smoothstep(blTh, blTh + 0.06, blWorldN.y) * blK;
        diffuseColor.rgb = mix(diffuseColor.rgb, ${BLSNOW_COLOR}, blS);
      }`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}
// 樹皮の色は、材質の色 × 面ごとの明暗(頂点色)
const BROADLEAF_BARK_MATERIAL = patchBroadleafSnow(
  new THREE.MeshToonMaterial({ color: 0x7a4e2c, gradientMap: getToonGradientMap(), vertexColors: true }), 0.5, 'broadleaf-bark-snow-v1.145');

for (const m of BROADLEAF_LEAF_MATERIALS) { // 葉の塊: 面ごとの明暗は頂点色。雪は、上面が白くなる(参考画像の冬)
  m.vertexColors = true;
  patchBroadleafSnow(m, 0.3, 'broadleaf-leaf-snow-v1.145');
  m.needsUpdate = true;
}

/**
 * 広葉樹のGroupを作る。原点は木の根元(接地面)。針葉樹(createPineTree)と
 * 同じ引数・座標系にしてあるので、配置ループの中でそのまま差し替えられる。
 *
 * @param {number} scale
 * @param {number} seed
 * @param {{angle:number,dirX:number,dirZ:number}|null} [leanOptions] - createPineTreeと同じ(川岸の斜面用)
 * @param {'full'|'simple'} [detail] - 'full'=大木用(枝の階層が豊か)、'simple'=背景の森用(軽量)
 * @returns {{ group: THREE.Group, canopyBlobs: THREE.Mesh[], canopyTop: number, canopyRadius: number }}
 */
export function createBroadleafTree(scale = 1, seed = 0, leanOptions = null, detail = 'full') {
  const group = new THREE.Group();
  const shapeParams = BROADLEAF_SHAPE_PARAMS[detail] || BROADLEAF_SHAPE_PARAMS.full;
  const g = buildBroadleafGeometry(scale, seed, leanOptions, detail, shapeParams);

  // 枝(幹から小枝まで、1つのメッシュ)
  const barkGeo = new THREE.BufferGeometry();
  barkGeo.setAttribute('position', new THREE.BufferAttribute(g.bark.position, 3));
  barkGeo.setAttribute('normal', new THREE.BufferAttribute(g.bark.normal, 3));
  barkGeo.setAttribute('color', new THREE.BufferAttribute(g.bark.color, 3));
  barkGeo.computeBoundingSphere();
  const bark = new THREE.Mesh(barkGeo, BROADLEAF_BARK_MATERIAL);
  bark.castShadow = true;
  bark.receiveShadow = true;
  bark.userData.isBroadleafBranch = true; // 検証用の印
  group.add(bark);

  // 葉の塊。落葉の順番は、塊ごとに、ばらばら(枝ごとではなく、木のあちこちから、少しずつ)
  const rng = makeLocalRng(seed * 31 + 7);
  const canopyBlobs = [];
  const n = g.domes.length;
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  g.domes.forEach((d, i) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(d.color, 3));
    geo.computeBoundingSphere();
    const mat = BROADLEAF_LEAF_MATERIALS[Math.floor(rng() * BROADLEAF_PALETTE_SIZE)];
    const blob = new THREE.Mesh(geo, mat);
    blob.position.set(d.center[0], d.center[1], d.center[2]);
    blob.userData.domeRadius = d.R; // v1.146: 枯れ葉の発生範囲(塊ごと)に使う
    blob.castShadow = true;
    blob.receiveShadow = true;
    blob.userData.defoliationThreshold = (order[i] + rng() * 0.6) / (n - 0.4 + rng() * 0.6);
    group.add(blob);
    canopyBlobs.push(blob);
  });

  return {
    group,
    canopyBlobs,
    canopyTop: g.top,
    canopyRadius: g.radius,
  };
}

function makeLocalRng(seed) {
  let s = (seed >>> 0) || 1;
  return function () {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 広葉樹の樹冠の塊(createBroadleafTreeが返すcanopyBlobsの配列を束ねたもの)
 * に、落葉の進み具合(0=満開、1=完全に落葉)を適用する。
 * @param {THREE.Mesh[]} allCanopyBlobs 複数の木のcanopyBlobsを連結した配列
 * @param {number} fraction
 */
export function applyBroadleafDefoliation(allCanopyBlobs, fraction) {
  for (const blob of allCanopyBlobs) {
    blob.visible = fraction < blob.userData.defoliationThreshold;
  }
}

// v1.143: 形(変形ごとに、1度だけ作って、全部の木で、使い回す)。木ごとの違いは、変形の番号・向き・横幅・大きさ。
const CONIFER_GEO_CACHE = new Array(CONIFER_VARIANTS).fill(null);
function getConiferGeo(variant) {
  let e = CONIFER_GEO_CACHE[variant];
  if (e) return e;
  const g = buildConiferGeometry(variant);
  const leaf = new THREE.BufferGeometry();
  leaf.setAttribute('position', new THREE.BufferAttribute(g.leaf.position, 3));
  leaf.setAttribute('normal', new THREE.BufferAttribute(g.leaf.normal, 3));
  leaf.setAttribute('color', new THREE.BufferAttribute(g.leaf.color, 3));
  leaf.computeBoundingSphere();
  const snow = new THREE.BufferGeometry();
  snow.setAttribute('position', new THREE.BufferAttribute(g.snow.position, 3));
  snow.setAttribute('normal', new THREE.BufferAttribute(g.snow.normal, 3));
  snow.setAttribute('aOff', new THREE.BufferAttribute(g.snow.aOff, 3));
  snow.setAttribute('aShrink', new THREE.BufferAttribute(g.snow.aShrink, 3));
  snow.computeBoundingSphere();
  if (snow.boundingSphere) snow.boundingSphere.radius += 0.2; // 雪の厚みの分(描画時に、頂点が、ずれる)
  e = { leaf, snow, meta: g.meta };
  CONIFER_GEO_CACHE[variant] = e;
  return e;
}

/**
 * 針葉樹(v1.143で作り直し)。5段の枝葉(閉じた立体・縁は枝先と枝の間が交互・段の下はくぼむ)と、幹(中心を通る)と、
 * 各段の上に積もる雪(別立体。量は setConiferSnow)。構造: 幹 + 枝葉(1メッシュ)+ 雪(1メッシュ)。
 */
export function createPineTree(scale = 1, seed = 0, leanOptions = null) {
  const group = new THREE.Group();

  const trunkHeight = 1.6 * scale;
  const trunkRadius = 0.18 * scale;
  const variant = (((Math.floor(seed) % CONIFER_VARIANTS) + CONIFER_VARIANTS) % CONIFER_VARIANTS);
  const geo = getConiferGeo(variant);
  const canopyTop = geo.meta.topY * scale; // 枝葉の下端から、頂上までの高さ
  let canopyBaseY;
  let canopyX = 0, canopyZ = 0;

  if (leanOptions) {
    // --- 傾いた木: 下の幹は傾き、上の幹は、まっすぐ上へ(頂上近くまで) ---
    const { angle, dirX, dirZ } = leanOptions;
    const lowerLen = trunkHeight * 0.38;
    const upperLen0 = trunkHeight * 0.72;

    const lowerGeo = new THREE.CylinderGeometry(trunkRadius * 0.85, trunkRadius * 1.05, lowerLen, 7);
    lowerGeo.translate(0, lowerLen / 2, 0);
    const lowerTrunk = new THREE.Mesh(lowerGeo, TRUNK_MATERIAL);
    lowerTrunk.rotation.x = dirZ * angle;
    lowerTrunk.rotation.z = -dirX * angle;
    lowerTrunk.castShadow = true;
    lowerTrunk.receiveShadow = true;
    group.add(lowerTrunk);

    const pivot = new THREE.Vector3(0, lowerLen, 0);
    pivot.applyEuler(new THREE.Euler(dirZ * angle, 0, -dirX * angle));

    canopyBaseY = pivot.y + upperLen0 * 0.55;
    const upperLen = canopyBaseY + canopyTop * 0.93 - pivot.y; // 幹は、枝葉の中心を通り、頂上近くまで
    const upperGeo = new THREE.CylinderGeometry(trunkRadius * 0.2, trunkRadius * 0.9, upperLen, 7);
    const upperTrunk = new THREE.Mesh(upperGeo, TRUNK_MATERIAL);
    upperTrunk.position.set(pivot.x, pivot.y + upperLen / 2, pivot.z);
    upperTrunk.castShadow = true;
    upperTrunk.receiveShadow = true;
    group.add(upperTrunk);
    canopyX = pivot.x; canopyZ = pivot.z; // 枝葉も、上の幹の真上に
  } else {
    // --- 通常: 根元から頂上近くまでの、1本の幹(上ほど細い) ---
    canopyBaseY = trunkHeight * 0.55;
    const h = canopyBaseY + canopyTop * 0.93;
    const trunkGeo = new THREE.CylinderGeometry(trunkRadius * 0.2, trunkRadius, h, 7);
    const trunk = new THREE.Mesh(trunkGeo, TRUNK_MATERIAL);
    trunk.position.y = h / 2;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    group.add(trunk);
  }

  // 枝葉と雪は、同じ位置・向き・大きさ(雪は、葉の表面に、ぴったり貼りつく形)
  const sx = 0.94 + ((Math.abs(seed) * 0.6180339) % 1) * 0.12; // 横幅の、わずかな違い
  const rotY = (Math.abs(seed) * 0.9173) % (Math.PI * 2);
  const canopy = new THREE.Mesh(geo.leaf, LEAF_MATERIAL);
  const snow = new THREE.Mesh(geo.snow, SNOW_MATERIAL);
  for (const m of [canopy, snow]) {
    m.position.set(canopyX, canopyBaseY, canopyZ);
    m.scale.set(scale * sx, scale, scale * sx);
    m.rotation.y = rotY;
    m.receiveShadow = true;
  }
  canopy.castShadow = true;
  snow.castShadow = false; // 雪の影は、枝葉の影に含まれる(描画を、増やさない)
  group.add(canopy);
  group.add(snow);

  return group;
}

/**
 * 地形の上に正しく配置する(接地点の高さをサンプリングする)。
 * 2026-09: 以前は中心点(x,z)1点だけの高さを使っていたため、地形に
 * うねり(細かい起伏)がある場所では、木の根元の footprint(トランクの
 * 太さ分の範囲)の中で最も低い側が地面から浮いて見える不具合があった。
 * footprintRadius を指定すると、その半径上の数点もサンプリングし、
 * 一番低い高さに合わせて設置することで、footprint 内のどの方向でも
 * 地面に埋まる側にはなっても、浮くことは無いようにする
 * (見えない程度にわずかに埋まるのは問題にならないが、浮くと目立つため)。
 * @param {THREE.Object3D} obj
 * @param {number} x
 * @param {number} z
 * @param {(x:number,z:number)=>number} terrainHeightFn
 * @param {number} [footprintRadius] - 根元のおおよその半径(0なら中心点のみ)
 */
export function placeOnTerrain(obj, x, z, terrainHeightFn, footprintRadius = 0.3) {
  let y = terrainHeightFn(x, z);
  if (footprintRadius > 0) {
    const samples = 6;
    for (let i = 0; i < samples; i++) {
      const a = (i / samples) * Math.PI * 2;
      const sy = terrainHeightFn(x + Math.cos(a) * footprintRadius, z + Math.sin(a) * footprintRadius);
      if (sy < y) y = sy;
    }
  }
  obj.position.set(x, y, z);
}

/**
 * 倒木を作る(台風などで倒れた木)。通常の針葉樹を横に倒しただけの
 * 簡易版だが、根元を接地点として扱えるので配置は同じ関数で行える。
 * @param {number} scale
 * @param {number} seed
 */
export function createFallenTree(scale = 1, seed = 0) {
  const tree = createPineTree(scale, seed);
  const fallDir = seed % 2 === 0 ? 1 : -1;
  tree.rotation.z = (Math.PI / 2) * fallDir;
  tree.rotation.y = (seed * 0.9) % (Math.PI * 2);
  return tree;
}
