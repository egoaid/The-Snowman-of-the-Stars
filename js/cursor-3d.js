// cursor-3d.js (v1.172) — 雪のミトンのカーソルを、3Dで作り、斜めから1回だけ写して、絵(スプライト)にする。
import * as THREE from 'three';
export const SPRITE = { px: 168, units: 84, hx: 30, hy: 28 }; // 絵の大きさ(px)・写す幅(カーソルの単位)・指す先の位置(単位)
export function createCursorSprites() {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(SPRITE.px, SPRITE.px, false); r.setClearColor(0, 0); r.outputColorSpace = THREE.SRGBColorSpace;
  const cam = new THREE.OrthographicCamera(-SPRITE.hx, SPRITE.units - SPRITE.hx, SPRITE.hy, SPRITE.hy - SPRITE.units, -300, 300); cam.position.z = 100;
  const mat = (color) => new THREE.MeshPhongMaterial({ color, shininess: 45, specular: 0x444a66 });
  const snow = mat(0xfdfbf4), cuffWhite = mat(0xf4f4f8), shade = mat(0xc9cfe2), gold = mat(0xffc933), navy = new THREE.MeshBasicMaterial({ color: 0x66739c, side: THREE.BackSide });
  cuffWhite.emissive.setHex(0x6a6e80); // 下の面が、環境光の青で暗く見えないように
  const out = {};
  for (const type of ['arrow', 'point', 'open', 'closed']) {
    const scene = new THREE.Scene(), g = new THREE.Group(); scene.add(g);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x5a6aa8, 1.9)); const sun = new THREE.DirectionalLight(0xfff2d8, 1.7); sun.position.set(-1, 1.4, 1.6); scene.add(sun);
    const add = (geo, m) => { // 本体と、少し大きい裏面(紺のふち)
      geo.computeBoundingBox(); const c = geo.boundingBox.getCenter(new THREE.Vector3()), s = geo.boundingBox.getSize(new THREE.Vector3());
      const mesh = new THREE.Mesh(geo, m), rim = new THREE.Mesh(geo, navy), k = [s.x, s.y, s.z].map((v) => (v + 1.7) / v);
      rim.scale.set(...k); rim.position.set(c.x * (1 - k[0]), c.y * (1 - k[1]), c.z * (1 - k[2])); g.add(mesh, rim);
    };
    const prism = (pts, depth, bevel, m) => { const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, -y))); const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelThickness: bevel, bevelSize: bevel * 0.6, bevelSegments: 3 }); geo.translate(0, 0, -depth / 2); add(geo, m); };
    const star = (x, y, rad, z) => prism(Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5 - Math.PI / 2, q = i % 2 ? rad * 0.45 : rad; return [x + Math.cos(a) * q, y + Math.sin(a) * q]; }), 3, 1, gold);
    const blob = (x, y, w, h, d) => { const geo = new THREE.SphereGeometry(0.5, 24, 18); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) for (let j = 0; j < 3; j++) { const v = p.array[i * 3 + j] * 2; p.array[i * 3 + j] = 0.5 * Math.sign(v) * Math.abs(v) ** 0.72; } geo.computeVertexNormals(); geo.scale(w, h, d); geo.translate(x, -y, 0); add(geo, snow); };
    if (type === 'arrow') { prism([[1, 2], [28, 26], [18, 28], [23, 40], [16, 43], [11, 31], [3, 37]], 7, 2.5, snow); star(32, 42, 9, 4); }
    else {
      const [ox, oy] = type === 'point' ? [13, 2] : type === 'open' ? [22, 24] : [22, 26];
      if (type === 'point') { blob(13 - ox, 16 - oy, 13, 30, 13); blob(22 - ox, 31 - oy, 33, 25, 20); }
      else if (type === 'open') { blob(23 - ox, 23 - oy, 27, 39, 19); blob(8 - ox, 29 - oy, 16, 15, 13); }
      else { blob(23 - ox, 28 - oy, 30, 29, 22); blob(15 - ox, 30 - oy, 20, 12, 27); }
      const cuff = new THREE.CylinderGeometry(14, 14, 10, 24); cuff.scale(1, 1, 0.7); cuff.translate(23 - ox, -(45 - oy), 0); add(cuff, cuffWhite);
      for (const dy of [-4.6, -0.4, 3.8]) { const rib = new THREE.TorusGeometry(14, 0.75, 6, 32); rib.rotateX(Math.PI / 2); rib.scale(1, 1, 0.7); rib.translate(23 - ox, -(45 - oy + dy), 0); g.add(new THREE.Mesh(rib, shade)); } // 編み目の段
      const before = g.children.length; star(20 - ox, 30 - oy, 6, 0); for (let i = before; i < g.children.length; i++) g.children[i].position.z += type === 'closed' ? 14 : 11.5;
    }
    g.rotation.set(-0.32, 0.5, 0); // 指す先(原点)を中心に、少し斜めに
    r.render(scene, cam);
    const c = document.createElement('canvas'); c.width = c.height = SPRITE.px; c.getContext('2d').drawImage(r.domElement, 0, 0); out[type] = c;
    scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
  out.pixel = {}; for (const k of Object.keys(out)) if (k !== 'pixel') out.pixel[k] = pixelate(out[k]);
  r.dispose(); if (r.forceContextLoss) r.forceContextLoss();
  return out;
}

/** v1.173: ドット風。48px に縮めて、半透明をなくし、色の段を減らして、1ドットの紺のふちを付ける。 */
function pixelate(src, n = 48) {
  const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, n, n);
  const img = g.getImageData(0, 0, n, n), d = img.data, solid = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) { solid[i] = d[i * 4 + 3] >= 128 ? 1 : 0; for (let j = 0; j < 3; j++) d[i * 4 + j] = Math.min(255, Math.round(d[i * 4 + j] / 40) * 40); d[i * 4 + 3] = solid[i] * 255; }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x; if (solid[i]) continue;
    if ((x > 0 && solid[i - 1]) || (x < n - 1 && solid[i + 1]) || (y > 0 && solid[i - n]) || (y < n - 1 && solid[i + n])) d.set([0x66, 0x73, 0x9c, 255], i * 4);
  }
  g.putImageData(img, 0, 0); return c;
}
