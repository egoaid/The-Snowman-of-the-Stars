// v1.191: 建築台の収納(作りかけ・保存した作品・余った材料)。work は置いた建築台と一緒に、ワールドに保存される。
import { materialsOf, decodeBuild, encodeBuild } from './builds.js';
export function createBuildStore(work, pool) {
  work.draft = work.draft || ''; work.works = work.works || []; work.stock = work.stock || {};
  // v1.192: 丸太から自動で作る(角材・板は丸太1本で16個、立方体は角材12本)。余りは建築台に残る
  const kept = (m) => pool.count(m) + (work.stock[m] || 0);
  const have = (m) => m === 'none' ? 999 : m === 'star_shard' ? kept(m) : m === 'glass' || m === 'roof_tile' ? kept(m) + pool.count('stone_block') * 4 : (m === 'wood_cube' ? kept(m) + Math.floor((kept('beam') + pool.count('log') * 16) / 12) : kept(m) + pool.count('log') * 16);
  const takeKept = (m) => { if (work.stock[m] > 0) { work.stock[m]--; return true; } if (pool.count(m) < 1) return false; pool.take(m, 1); return true; };
  const takeMat = (m) => {
    if (m === 'none') return true;
    if (takeKept(m)) return true;
    if (have(m) < 1) return false;
    if (m === 'wood_cube') { for (let i = 0; i < 12; i++) takeMat('beam'); return true; }
    if (m === 'glass' || m === 'roof_tile') { pool.take('stone_block', 1); work.stock[m] = (work.stock[m] || 0) + 3; return true; }
    pool.take('log', 1); work.stock[m] = (work.stock[m] || 0) + 15; return true;
  };
  const giveMat = (m) => { if (m !== 'none' && !pool.give(m)) work.stock[m] = (work.stock[m] || 0) + 1; };
  const stow = () => { if (work.draft) work.works.push(work.draft); work.draft = ''; };
  const scrap = (id) => { for (const [m, n] of Object.entries(materialsOf(decodeBuild(id)))) for (let i = 0; i < n; i++) giveMat(m); };
  return {
    have, takeMat, giveMat,
    load: () => (work.draft ? decodeBuild(work.draft) || [] : []),
    save: (parts) => { work.draft = parts.length ? encodeBuild(parts) : ''; },
    stow,
    /** 完成: 持ち物へ。空きが無ければ、建築台にしまう。 */
    finish() { if (!work.draft) return null; const id = work.draft; work.draft = ''; if (pool.give(id)) return 'bag'; work.works.push(id); return 'table'; },
    works: () => work.works.slice(),
    owned: () => pool.builds(),
    /** from: 'table'(番号) または 'bag'(ID) */
    edit(from, key) { const id = from === 'table' ? work.works[key] : key; if (!id || (from === 'bag' && pool.count(id) < 1)) return false; if (from === 'table') work.works.splice(key, 1); else pool.take(id, 1); stow(); work.draft = id; return true; },
    apart(from, key) { const id = from === 'table' ? work.works[key] : key; if (!id || (from === 'bag' && pool.count(id) < 1)) return false; if (from === 'table') work.works.splice(key, 1); else pool.take(id, 1); scrap(id); return true; },
    toBag(i) { const id = work.works[i]; if (!id || !pool.give(id)) return false; work.works.splice(i, 1); return true; },
    isEmpty: () => !work.draft && !work.works.length && !Object.values(work.stock).some((n) => n > 0),
  };
}
