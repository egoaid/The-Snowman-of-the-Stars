// furniture-drops-visual.js (v1.150) — 地形に落ちている家具の見た目と、世界への置き方。
//   ・見た目は、部屋の家具の部品を、そのまま複製した物(cloneFurniture(id): 部屋と同じ形・同じ大きさ。部屋の雪だるまと、ゲームの雪だるまは、同じ大きさなので、1:1)。
//   ・土や雪に半分ほど埋まり、少し傾いている。見つけやすいよう、周りが、やわらかく光る(地面の光の輪と、ふわっとした光。点灯の光源は、使わない)。
//   ・部屋の部品は、部屋ができてから複製できる。複製できるようになるまで、毎コマ(ゆっくり)試す。
import * as THREE from 'three';
import { DROP_LOOK } from '../furniture-drops.js';

let haloTex = null;
function getHaloTex() {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); haloTex = new THREE.CanvasTexture(c); haloTex.colorSpace = THREE.SRGBColorSpace; return haloTex;
}

export function createFurnitureField({ scene, plans, terrainHeightAt, cloneFurniture, glowOpacity = DROP_LOOK.glowOpacity }) {
  const items = [], byId = new Map(), pendingTaken = new Set(); let built = false, onItem = null, lastTry = -99, lastSnow = 0;
  const box = new THREE.Box3(), size = new THREE.Vector3();
  function buildOne(p) {
    const proto = cloneFurniture(p.id); if (!proto || !proto.group) return null;
    const height = Math.max(0.1, proto.height || 0.5), radius = Math.max(0.15, proto.radius || 0.4); // 部屋の複製が、測ってある(クリック判定用の見えない箱は、除いてある)
    // 足もとの、いちばん低い地面に合わせて、少し埋める(斜面では、高い側が、埋まる)
    let gy = terrainHeightAt(p.x, p.z); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) gy = Math.min(gy, terrainHeightAt(p.x + dx * radius * 0.6, p.z + dz * radius * 0.6));
    const root = new THREE.Group(); root.rotation.order = 'YXZ'; root.rotation.set(p.tilt * Math.cos(p.tiltYaw), p.yaw, p.tilt * Math.sin(p.tiltYaw));
    const baseY = gy - p.buried * height; root.position.set(p.x, baseY, p.z); root.add(proto.group); root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(root);
    const R = Math.max(0.8, radius * 1.5 + 0.3), tex = getHaloTex();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshBasicMaterial({ map: tex, color: 0xffe6a8, transparent: true, opacity: glowOpacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    disc.rotation.x = -Math.PI / 2; disc.scale.setScalar(R); disc.position.set(p.x, gy + 0.03, p.z); disc.renderOrder = 2; scene.add(disc);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xffdf9a, transparent: true, opacity: glowOpacity * 0.7, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    sprite.scale.setScalar(R * 1.8); sprite.position.set(p.x, gy + height * 0.55, p.z); sprite.renderOrder = 3; scene.add(sprite);
    const it = { tick: proto.tick || null, id: p.id, plan: p, x: p.x, z: p.z, root, disc, sprite, height, radius, groundY: gy, baseY, taken: false, phase: (p.x * 0.37 + p.z * 0.61) % (Math.PI * 2) };
    items.push(it); byId.set(it.id, it); return it;
  }
  /** 部屋の部品が、複製できるようになったら、全部を置く(できるまで、false)。 */
  function ensureBuilt() {
    if (built) return true; if (typeof cloneFurniture !== 'function') return false;
    for (const p of plans) { if (pendingTaken.has(p.id)) continue; const it = buildOne(p); if (!it) { if (!items.length) return false; continue; } }
    built = true; for (const it of items) if (onItem) onItem(it); updateSnow(lastSnow); return true;
  }
  function removeItem(it) { it.taken = true; scene.remove(it.root); scene.remove(it.disc); scene.remove(it.sprite); it.disc.material.dispose(); it.disc.geometry.dispose(); it.sprite.material.dispose(); }
  function updateSnow(depth) { // 雪が積もると、雪面の上に乗る(雪の分だけ、持ち上がる)
    lastSnow = depth; const up = Math.max(0, depth - 0.05);
    for (const it of items) { if (it.taken) continue; it.root.position.y = it.baseY + up; it.disc.position.y = it.groundY + 0.03 + Math.max(0, depth); it.sprite.position.y = it.groundY + it.height * 0.55 + up; }
  }
  return {
    items, plans,
    get built() { return built; },
    /** 置いた家具ごとに、1回ずつ呼ばれる(拾う操作の登録用)。すでに置いてあれば、すぐ呼ぶ。 */
    setOnItem(fn) { onItem = fn; if (built) for (const it of items) if (!it.taken) fn(it); },
    /** 複製できるまで、1秒に1回くらい、試す(部屋が、できていない間)。 */
    tick(now) { if (built || now - lastTry < 1) return; lastTry = now; try { ensureBuilt(); } catch (e) { /* 部屋が、まだ。あとで、また、試す */ } },
    ensureBuilt,
    updateSnow,
    /** 光の、ゆっくりした脈(ほんの少し)。 */
    update(t, dt = 0.016) { for (const it of items) { if (it.taken) continue; if (it.tick) it.tick(t, dt); // 画面の砂嵐など、落ちている物の、動き
  const k = 0.82 + 0.18 * Math.sin(t * 1.6 + it.phase); it.disc.material.opacity = glowOpacity * k; it.sprite.material.opacity = glowOpacity * 0.7 * k; } },
    get: (id) => byId.get(id) || null,
    take(id) { const it = byId.get(id); if (!it) { pendingTaken.add(id); return pendingTakenHas(id); } if (it.taken) return false; removeItem(it); return true; },
    /** 保存用: 拾われた物の id。 */
    serialize: () => [...new Set([...items.filter((i) => i.taken).map((i) => i.id), ...pendingTaken])],
    restore(ids) { for (const id of Array.isArray(ids) ? ids : []) { if (typeof id !== 'string') continue; const it = byId.get(id); if (it) { if (!it.taken) removeItem(it); } else pendingTaken.add(id); } },
    dispose() { for (const it of items) if (!it.taken) removeItem(it); },
  };
  function pendingTakenHas(id) { return true; }
}
