// portrait-render.js (v1.167) — 縦動画の録画用。画面(横)はそのままで、同じ場面を、縦(9:16)の画角で、もう一度描いて、別のキャンバスへ写す。
//   横の描画バッファより縦が長いので、区画に分けて描き、つなぎ合わせる(バッファの大きさは変えない)。最後に restore で、画面の絵を描き直す。
export const PORTRAIT_ZOOM = 0.75; // 縦は左右が狭いので、少し引いて写す
export function portraitSize(bw, bh) { const h = Math.max(bw, bh); return { w: Math.round((h * 9) / 16), h }; }
export function tiles(w, h, bw, bh) { const out = []; for (let y = 0; y < h; y += bh) for (let x = 0; x < w; x += bw) out.push({ x, y, w: Math.min(bw, w - x), h: Math.min(bh, h - y) }); return out; }
export function renderPortrait({ renderer, scene, camera, out, zoom = PORTRAIT_ZOOM, restore, after }) {
  const src = renderer.domElement, bw = src.width, bh = src.height; if (!(bw > 0 && bh > 0)) return null;
  const size = portraitSize(bw, bh), cv = out || document.createElement('canvas');
  if (cv.width !== size.w || cv.height !== size.h) { cv.width = size.w; cv.height = size.h; }
  const ctx = cv.getContext('2d'), pr = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
  const aspect = camera.aspect, z = camera.zoom, shadow = renderer.shadowMap ? renderer.shadowMap.autoUpdate : null;
  try {
    ctx.clearRect(0, 0, size.w, size.h); camera.zoom = z * zoom; if (shadow !== null) renderer.shadowMap.autoUpdate = false; // 影は、画面の分を使い回す
    renderer.setScissorTest(true);
    for (const t of tiles(size.w, size.h, bw, bh)) {
      renderer.setViewport(0, 0, t.w / pr, t.h / pr); renderer.setScissor(0, 0, t.w / pr, t.h / pr);
      camera.setViewOffset(size.w, size.h, t.x, t.y, t.w, t.h); renderer.render(scene, camera); if (after) after();
      ctx.drawImage(src, 0, bh - t.h, t.w, t.h, t.x, t.y, t.w, t.h); // バッファの左下が、描いた区画
    }
  } finally {
    renderer.setScissorTest(false); renderer.setViewport(0, 0, bw / pr, bh / pr); renderer.setScissor(0, 0, bw / pr, bh / pr);
    camera.clearViewOffset(); camera.aspect = aspect; camera.zoom = z; camera.updateProjectionMatrix(); if (shadow !== null) renderer.shadowMap.autoUpdate = shadow;
    if (restore) restore();
  }
  return cv;
}
