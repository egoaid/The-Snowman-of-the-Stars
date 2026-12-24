// tree-decor.js
// 針葉樹への飾り付け。
//   v1.40: 木の外形(だいたいの円錐)に沿って、飾りを重ならずに置く。飾りは木のGroupの子として付ける(木と一緒に動く)。
//   v1.160: ・飾れる物は、星・星のかけら・月の石・月のかけらの4種類。1本に、てっぺんの星を含めて、約40個(DECORATION.maxPerTree)。
//           ・位置は、木の外形のあらゆる場所から、自動でランダムに選ぶ(飾りどうしが近すぎない所を選ぶ)。
//           ・星は、最初の1個が、てっぺんに付き、大きく見える(DECORATION.topStarScale)。
//           ・雪の積もった木に飾ると、雪がパラパラ落ちる。飾った木は、あとから降る雪が、少ししか積もらない(tree.js の飾った木用の雪の材質)。
//           ・木を揺らす(何も持たずにクリック)と、飾りが、いっせいに地面へ落ちて、持ち物へ戻る。
//           ・飾りは、ワールドの保存に入る(serialize / restore。木は、保存の中で、一覧の番号で区別する)。

import * as THREE from 'three';
import { createStarGeometry } from './snowman.js';
import { DECORATION, FALLING_STAR } from '../config.js';
import { createCrescentGeometry } from './moon-stone.js';
import { getConiferSnowMaterial, getDecoratedSnowMaterial } from './tree.js';

const _childBox = new THREE.Box3();
const _center = new THREE.Vector3();
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // 約137.5°。均等に見える配置になる角度

/** 木のてっぺん(いちばん高い枝葉のかたまりの頂点)の世界座標を求める。 */
export function computeTreeTop(treeGroup, out = new THREE.Vector3()) {
  treeGroup.updateMatrixWorld(true);
  let bestTop = -Infinity;
  for (const child of treeGroup.children) {
    _childBox.setFromObject(child);
    if (_childBox.isEmpty()) continue;
    if (_childBox.max.y > bestTop) {
      bestTop = _childBox.max.y;
      _childBox.getCenter(_center);
    }
  }
  if (!isFinite(bestTop)) { const b = new THREE.Box3().setFromObject(treeGroup); bestTop = b.max.y; treeGroup.getWorldPosition(_center); }
  return out.set(_center.x, bestTop, _center.z);
}

/** 木のだいたいの外形(円錐として近似した、上端・下端・中心・最大半径)を求める。 */
export function computeTreeEnvelope(treeGroup) {
  treeGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(treeGroup);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  return { top: box.max.y, bottom: box.min.y, centerX: center.x, centerZ: center.z, maxRadius: Math.max(size.x, size.z) / 2 };
}

/**
 * index番目(0始まり)の飾りを置く、木のワールド座標上のアンカー点を求める。
 * 下の方(裾野)は広く、上にいくほど狭くなる円錐に沿って、黄金角で少しずつ
 * 回転させながら並べる(クリスマスツリーの飾りのような見え方を狙っている)。
 */
export function computeAnchorPosition(envelope, index, maxPerTree) {
  const t = maxPerTree <= 1 ? 0.7 : 0.35 + 0.55 * (index / (maxPerTree - 1)); // 0=裾野寄り, 1=てっぺん寄り
  const y = envelope.bottom + t * (envelope.top - envelope.bottom);
  const radius = envelope.maxRadius * (0.12 + (1 - t) * 0.78); // 上にいくほど半径が小さくなる(裾広がり)
  const angle = index * GOLDEN_ANGLE;
  return new THREE.Vector3(
    envelope.centerX + Math.cos(angle) * radius,
    y,
    envelope.centerZ + Math.sin(angle) * radius
  );
}


// ---------- 飾りの種類(形と色は、全部の飾りで共有) ----------
export const KIND_CODE = { star: 0, star_shard: 1, moon_stone: 2, moon_shard: 3 };
const KIND_BY_CODE = Object.keys(KIND_CODE);
export const isDecorKind = (id) => Object.prototype.hasOwnProperty.call(KIND_CODE, id);
let _shared = null;
function shared() {
  if (_shared) return _shared;
  const octa = new THREE.OctahedronGeometry(0.1); octa.scale(0.75, 1.35, 0.75);
  _shared = {
    star: { geo: createStarGeometry(FALLING_STAR.hatRadius * 1.2), mat: new THREE.MeshBasicMaterial({ color: 0xffd700, fog: false }) },
    star_shard: { geo: octa, mat: new THREE.MeshBasicMaterial({ color: 0xfff0b0, fog: false }) },
    moon_stone: { geo: createCrescentGeometry(0.21), mat: new THREE.MeshBasicMaterial({ color: 0xdcecff, fog: false, side: THREE.DoubleSide }) },
    moon_shard: { geo: createCrescentGeometry(0.12), mat: new THREE.MeshBasicMaterial({ color: 0xb8d4ff, fog: false, side: THREE.DoubleSide }) },
  };
  return _shared;
}
// v1.164: 昔のクリスマスの豆電球(ペッパー球)のような、ゆっくりした点滅。3組が、時間をずらして、ふわっと暗くなり、また明るくなる。
//   光のにじみは付けず、飾り本体の明るさだけを変える。てっぺんの星は、点滅しない。材質は、種類×組で共有(毎コマ、12個の色を変えるだけ)。
export const BLINK = { period: 3.2, groups: 3, min: 0.35 };
export function blinkLevel(t, group) { const w = 0.5 + 0.5 * Math.sin((t / BLINK.period + group / BLINK.groups) * Math.PI * 2); const e = w * w * (3 - 2 * w); return BLINK.min + (1 - BLINK.min) * e; }
let _blink = null;
function blinkMats() {
  if (!_blink) { _blink = {}; for (const [k, v] of Object.entries(shared())) _blink[k] = Array.from({ length: BLINK.groups }, () => v.mat.clone()); }
  return _blink;
}
// v1.167: 飾りは、風で、少し揺れる(てっぺんの星は、揺れない)。位置の基準(base)は、覚えておき、保存には、基準を使う
export const SWAY = { dist: 0.035, tilt: 0.24 };
export function swayAt(t, phase) { const gust = 0.65 + 0.35 * Math.sin(t * 0.37 + phase * 0.3); return { x: Math.sin(t * 1.7 + phase) * SWAY.dist * gust, z: Math.sin(t * 1.3 + phase * 1.7) * SWAY.dist * 0.6 * gust, tilt: Math.sin(t * 1.7 + phase - 0.5) * SWAY.tilt * gust }; }
function setBlink(t) { for (const [k, list] of Object.entries(blinkMats())) list.forEach((m, g) => m.color.copy(shared()[k].mat.color).multiplyScalar(blinkLevel(t, g))); }
function buildOrnament(kind, rng) {
  const d = shared()[kind]; const m = new THREE.Mesh(d.geo, blinkMats()[kind][Math.floor(rng() * BLINK.groups) % BLINK.groups]);
  m.rotation.y = rng() * Math.PI * 2; if (kind.startsWith('moon')) m.rotation.z = (rng() - 0.5) * 0.8;
  return m;
}

/** 木の外形のどこかに、ランダムに、飾りの位置(ワールド座標)を1つ選ぶ。existing(ワールド座標の配列)から minGap 以上離れた所を、何回か試す。 */
export function pickAnchor(envelope, existing, rng = Math.random, minGap = DECORATION.minGap, tries = 14) {
  let best = null, bestGap = -1;
  for (let k = 0; k < tries; k++) {
    const t = 0.16 + rng() * 0.76; // 0=裾野寄り, 1=てっぺん寄り
    const y = envelope.bottom + t * (envelope.top - envelope.bottom);
    const radius = envelope.maxRadius * (0.12 + (1 - t) * 0.78) * (0.8 + rng() * 0.22);
    const a = rng() * Math.PI * 2;
    const p = new THREE.Vector3(envelope.centerX + Math.cos(a) * radius, y, envelope.centerZ + Math.sin(a) * radius);
    let gap = Infinity; for (const q of existing) gap = Math.min(gap, p.distanceTo(q));
    if (gap >= minGap) return p;
    if (gap > bestGap) { bestGap = gap; best = p; }
  }
  return best;
}

/**
 * @param {object} o
 * @param {{x:number,z:number,scale:number,mesh:THREE.Object3D,decorations:string[]}[]} o.conifers
 * @param {THREE.Scene} [o.scene] 落ちていく飾りを置く先
 * @param {() => number} [o.rng]
 * @param {(x:number,z:number)=>number} [o.groundYAt] 地面(雪面)の高さ
 * @param {() => number} [o.getSnow] いまの、針葉樹の雪の量(0〜1)。雪がある時だけ、飾ると雪が落ちる
 * @param {(x:number,y:number,z:number,n:number)=>void} [o.onShed] 雪が落ちる所(パラパラ)
 * @param {(kind:string)=>boolean} [o.canCollect] 落ちた飾りを、持ち物へ戻せるか
 * @param {(kind:string, pos:{x,y,z})=>void} [o.collect] 持ち物へ戻す(音・演出もここで)
 */
export function createTreeDecorations(o) {
  const conifers = o.conifers, rng = o.rng || Math.random, scene = o.scene || null;
  const groundYAt = o.groundYAt || (() => 0);
  const shedQueue = [], shakes = [], falling = [];
  for (const t of conifers) { if (!t.decorObjs) t.decorObjs = []; }

  let blinkTime = 0;
  function reachOf(t) { return DECORATION.reachBase + t.scale * DECORATION.reachPerScale; }
  const bigness = (t) => Math.max(1, (t.scale || 1) / 3.5); // v1.175: 大きな木は、飾れる数と、飾りの大きさを増やす
  const maxFor = (t) => Math.round(DECORATION.maxPerTree * Math.min(2, bigness(t)));
  function isFull(t) { return t.decorations.length >= maxFor(t); }
  function nearestTree(x, z, ok) {
    let best = null, bestD = Infinity;
    for (const t of conifers) { if (t.scale > DECORATION.maxTreeScale || !ok(t)) continue; const d = Math.hypot(t.x - x, t.z - z); if (d <= reachOf(t) && d < bestD) { best = t; bestD = d; } }
    return best;
  }
  /** (x,z)にいる雪だるまが今すぐ飾れる、いちばん近い(まだ空きのある)針葉樹。無ければnull。 */
  function findTarget(x, z, kind = 'star') { return isDecorKind(kind) ? nearestTree(x, z, (t) => !isFull(t) && !shakes.some((s) => s.tree === t)) : null; }
  /** 揺らせる(飾りが付いている)、いちばん近い針葉樹。 */
  function findShakeTarget(x, z) { return nearestTree(x, z, (t) => t.decorations.length > 0 && !shakes.some((s) => s.tree === t)); }

  function ensureEnv(tree) { if (!tree._decorEnv) tree._decorEnv = computeTreeEnvelope(tree.mesh); return tree._decorEnv; }
  function snowMeshesOf(tree) {
    if (!tree._snowMeshes) { tree._snowMeshes = []; const base = getConiferSnowMaterial(); tree.mesh.traverse((m) => { if (m.isMesh && (m.material === base || m.material === getDecoratedSnowMaterial())) tree._snowMeshes.push(m); }); }
    return tree._snowMeshes;
  }
  function syncSnowMaterial(tree) { const mat = tree.decorObjs.length ? getDecoratedSnowMaterial() : getConiferSnowMaterial(); for (const m of snowMeshesOf(tree)) m.material = mat; }
  function queueShed(tree, count) {
    if (!o.onShed || !(o.getSnow && o.getSnow() > 0.05)) return;
    const env = ensureEnv(tree);
    for (let i = 0; i < count; i++) {
      const f = 0.25 + rng() * 0.65, r = env.maxRadius * (0.1 + (1 - f) * 0.75) * rng(), a = rng() * Math.PI * 2;
      shedQueue.push({ wait: i * 0.18 + rng() * 0.2, x: env.centerX + Math.cos(a) * r, y: env.bottom + f * (env.top - env.bottom), z: env.centerZ + Math.sin(a) * r });
    }
  }
  function attach(tree, kind, localPos, big) {
    const obj = buildOrnament(kind, rng); obj.position.copy(localPos);
    if (big) { obj.material = shared()[kind].mat; obj.scale.setScalar(DECORATION.topStarScale); obj.rotation.set(0, 0, 0); tree.topStar = obj; }
    obj.scale.multiplyScalar(Math.min(1.7, bigness(tree)));
    obj.userData.base = { p: obj.position.clone(), rz: obj.rotation.z, phase: rng() * Math.PI * 2, still: !!big };
    tree.mesh.add(obj); tree.decorations.push(kind); tree.decorObjs.push({ kind, object: obj, big: !!big });
    return obj;
  }
  function worldPositions(tree) { return tree.decorObjs.map((d) => tree.mesh.localToWorld(d.object.position.clone())); }

  /** 飾る。成功したらtrue。持ち物の個数の増減は呼び出し側が行う。 */
  function place(tree, kind = 'star') {
    if (!isDecorKind(kind) || !tree || isFull(tree)) return false;
    const env = ensureEnv(tree); const first = tree.decorObjs.length === 0;
    let local, big = false;
    if (kind === 'star' && !tree.topStar) { // 最初の星は、てっぺんへ(大きく)
      const top = computeTreeTop(tree.mesh); top.y += FALLING_STAR.hatRadius * DECORATION.topStarScale * 0.5;
      local = tree.mesh.worldToLocal(top); big = true;
    } else {
      const w = pickAnchor(env, worldPositions(tree), rng); local = tree.mesh.worldToLocal(w);
    }
    attach(tree, kind, local, big);
    syncSnowMaterial(tree);
    queueShed(tree, first ? 6 : 2); // 雪が積もっていれば、パラパラ落ちる(最初の1個は、多めに)
    return true;
  }

  /** 木を揺らして、飾りを、いっせいに地面へ落とす。落ちた飾りは、持ち物へ戻る。始められたらtrue。 */
  function shake(tree) {
    if (!tree || !tree.decorObjs.length || shakes.some((s) => s.tree === tree)) return false;
    const items = tree.decorObjs.slice(); tree.decorObjs = []; tree.decorations = []; tree.topStar = null;
    syncSnowMaterial(tree); queueShed(tree, 7);
    shakes.push({ tree, t: 0, rx: tree.mesh.rotation.x, rz: tree.mesh.rotation.z });
    for (const it of items) falling.push({ obj: it.object, kind: it.kind, wait: 0.15 + rng() * (DECORATION.shakeSec * 0.7), state: 'hold', vy: 0, vx: 0, vz: 0, t: 0, tree });
    return true;
  }

  function release(f) {
    const mesh = f.obj; mesh.updateMatrixWorld(true);
    if (scene) scene.attach(mesh); // いまのワールド座標のまま、木から外す
    const dx = mesh.position.x - f.tree.x, dz = mesh.position.z - f.tree.z, L = Math.hypot(dx, dz) || 1;
    f.vx = (dx / L) * (0.3 + rng() * 0.8) + (rng() - 0.5) * 0.4; f.vz = (dz / L) * (0.3 + rng() * 0.8) + (rng() - 0.5) * 0.4; f.vy = 0.5 + rng() * 0.8; f.state = 'fall';
  }

  function update(dt) {
    dt = Math.min(Math.max(dt, 0), 0.1);
    blinkTime += dt; setBlink(blinkTime);
    for (const tr of conifers) for (const it of tr.decorObjs) { const b = it.object.userData.base; if (!b || b.still) continue; const w = swayAt(blinkTime, b.phase); it.object.position.set(b.p.x + w.x, b.p.y, b.p.z + w.z); it.object.rotation.z = b.rz + w.tilt; }
    for (let i = shedQueue.length - 1; i >= 0; i--) { const e = shedQueue[i]; e.wait -= dt; if (e.wait <= 0) { shedQueue.splice(i, 1); if (o.onShed) o.onShed(e.x, e.y, e.z, 1); } }
    for (let i = shakes.length - 1; i >= 0; i--) {
      const s = shakes[i]; s.t += dt; const u = s.t / DECORATION.shakeSec;
      if (u >= 1) { s.tree.mesh.rotation.x = s.rx; s.tree.mesh.rotation.z = s.rz; shakes.splice(i, 1); continue; }
      const amp = 0.07 * Math.exp(-2.4 * u) * Math.min(1, s.t / 0.12);
      s.tree.mesh.rotation.x = s.rx + amp * Math.sin(s.t * 24); s.tree.mesh.rotation.z = s.rz + amp * Math.cos(s.t * 21 + 0.7);
    }
    for (let i = falling.length - 1; i >= 0; i--) {
      const f = falling[i], m = f.obj;
      if (f.state === 'hold') { f.wait -= dt; if (f.wait <= 0) release(f); continue; }
      if (f.state === 'fall') {
        f.vy -= 9.8 * dt; m.position.x += f.vx * dt; m.position.y += f.vy * dt; m.position.z += f.vz * dt; m.rotation.y += dt * 6; m.rotation.x += dt * 3;
        const g = groundYAt(m.position.x, m.position.z) + 0.08;
        if (m.position.y <= g) { m.position.y = g; m.rotation.x = 0; f.state = 'rest'; f.t = 0.3 + rng() * 0.3; }
        continue;
      }
      f.t -= dt; // rest: 少し転がっていてから、持ち物へ戻る(入らなければ、待つ)
      if (f.t <= 0) {
        if (!o.canCollect || o.canCollect(f.kind)) { if (o.collect) o.collect(f.kind, { x: m.position.x, y: m.position.y, z: m.position.z }); if (m.parent) m.parent.remove(m); falling.splice(i, 1); }
        else f.t = 0.8;
      }
    }
  }

  function serialize() {
    const trees = [];
    conifers.forEach((t, i) => { if (t.decorObjs && t.decorObjs.length) trees.push({ i, d: t.decorObjs.map((d) => [KIND_CODE[d.kind], +d.object.userData.base.p.x.toFixed(3), +d.object.userData.base.p.y.toFixed(3), +d.object.userData.base.p.z.toFixed(3), d.big ? 1 : 0]) }); });
    const pending = falling.map((f) => KIND_CODE[f.kind]); // 落ちている途中で保存しても、飾りが消えないように(読み込み時に持ち物へ戻す)
    return { trees, pending };
  }
  /** 保存した飾りを戻す。壊れた部分は飛ばす。戻せなかった数を返す。 */
  function restore(data) {
    let skipped = 0; if (!data || typeof data !== 'object') return { skipped };
    for (const e of Array.isArray(data.trees) ? data.trees : []) {
      const tree = conifers[e && e.i]; if (!tree || !Array.isArray(e.d) || tree.decorObjs.length) { skipped++; continue; }
      ensureEnv(tree);
      for (const r of e.d.slice(0, maxFor(tree))) {
        const kind = KIND_BY_CODE[r && r[0]]; if (!kind || !r.slice(1, 4).every(Number.isFinite)) { skipped++; continue; }
        attach(tree, kind, new THREE.Vector3(r[1], r[2], r[3]), kind === 'star' && r[4] === 1 && !tree.topStar);
      }
      syncSnowMaterial(tree);
    }
    for (const c of Array.isArray(data.pending) ? data.pending : []) { const kind = KIND_BY_CODE[c]; if (kind && o.collect) o.collect(kind, null); }
    return { skipped };
  }

  return {
    findTarget, findShakeTarget, place, shake, update, isFull, serialize, restore,
    isBusy: () => falling.length > 0 || shakes.length > 0,
    getPlacedCount: () => conifers.reduce((n, t) => n + (t.decorObjs ? t.decorObjs.length : 0), 0),
    getPlaced: () => conifers.flatMap((t) => (t.decorObjs || []).map((d) => ({ x: t.x, z: t.z, kind: d.kind, big: d.big }))),
    getFallingCount: () => falling.length,
  };
}
