// item-thumbs.js (v1.162) — ホットバー・インベントリの、アイテムの絵。平面のアイコンではなく、ゲームの中の、実物(3Dモデル)を、斜めから、小さな画像に描く。
//   ・アイテム1種類につき、1回だけ描いて、覚えておく(2回目からは、すぐ返る)。
//   ・WebGL が使えない・モデルが無い物は、null を返す(呼び出し側は、これまでの絵文字・図に、戻す)。
//   ・描く窓口(renderer)は、1つだけ。テストでは、差し込める(makeRenderer)。
import * as THREE from 'three';

export const THUMB = { size: 112, yaw: -0.62, pitch: 0.42, fov: 26, fill: 0.78 };

/** 箱(Box3)が、画面の fill 割合に収まる、カメラまでの距離。球の半径で見積もる(どの向きでも、はみ出さない)。 */
export function fitDistance(radius, fov = THUMB.fov, fill = THUMB.fill) {
  const half = (fov * Math.PI) / 360;
  return radius / (Math.sin(half) * fill);
}

export function createItemThumbs({ buildHeldItem, makeRenderer, size = THUMB.size } = {}) {
  const cache = new Map();
  let renderer = null, scene = null, camera = null, failed = false;
  function ensure() {
    if (renderer) return true; if (failed) return false;
    try {
      renderer = makeRenderer ? makeRenderer(size) : (() => {
        const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
        r.setPixelRatio(1); r.setSize(size, size, false); r.setClearColor(0x000000, 0); r.outputColorSpace = THREE.SRGBColorSpace; return r;
      })();
      scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(THUMB.fov, 1, 0.01, 100);
      scene.add(new THREE.AmbientLight(0xfff1dc, 1.7));
      const sun = new THREE.DirectionalLight(0xffe2b0, 2.6); sun.position.set(-2, 3.2, 2.4); scene.add(sun);
      const fill = new THREE.DirectionalLight(0xbfd4ff, 0.6); fill.position.set(2.5, 0.6, -1.5); scene.add(fill);
      return true;
    } catch (e) { failed = true; renderer = null; return false; }
  }
  function draw(id) {
    const mesh = buildHeldItem ? buildHeldItem(id) : null; if (!mesh) return null;
    const holder = new THREE.Group(); holder.add(mesh); const view = mesh.userData.thumb || THUMB; holder.rotation.set(view.pitch, view.yaw, 0, 'YXZ'); scene.add(holder); holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder); if (box.isEmpty()) { scene.remove(holder); return null; }
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(0.001, box.getSize(new THREE.Vector3()).length() / 2);
    holder.position.copy(c).multiplyScalar(-1); holder.updateMatrixWorld(true);
    camera.position.set(0, 0, fitDistance(r)); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
    camera.zoom = 1; camera.updateProjectionMatrix(); // v1.164: 前の絵の拡大率を残さない(残っていて、次の絵が小さくなっていた)
    // v1.163: 見えている大きさ(投影)で、枠いっぱいに寄せる(丸太・小枝のような細長い物が、小さく見えないように)
    const b2 = new THREE.Box3().setFromObject(holder); let ext = 0; const v = new THREE.Vector3();
    for (let i = 0; i < 8; i++) { v.set(i & 1 ? b2.max.x : b2.min.x, i & 2 ? b2.max.y : b2.min.y, i & 4 ? b2.max.z : b2.min.z).project(camera); ext = Math.max(ext, Math.abs(v.x), Math.abs(v.y)); }
    camera.zoom = ext > 0.01 ? Math.min(4, 0.94 / ext) : 1; camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    scene.remove(holder);
    return url;
  }
  return {
    /** アイテムの絵(data URL)。作れなければ null。 */
    get(id) {
      if (cache.has(id)) return cache.get(id);
      let url = null;
      if (ensure()) { try { url = draw(id); } catch (e) { url = null; } }
      cache.set(id, url); return url;
    },
    has: (id) => cache.get(id) != null,
    clear() { cache.clear(); },
    get available() { return !failed; },
  };
}
