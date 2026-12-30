// v1.187: 本棚の上に飾る建築。建築は持ち物(チェスト)に置いたまま、小さな写しを飾る。解体すると、棚からも消える。
// v1.192: 編集画面で見える本棚(低い本棚のラジオの横・背の高い本棚)を先に。F1/F2はドア側の壁で、編集画面では隠れる
export const SHELF_SLOTS = [['L:0', 0.55], ['L:1', 0.95], ['R:0', -1.0], ['R:1', 0], ['R:2', 1.0], ['F1:0', -0.45], ['F1:1', 0], ['F1:2', 0.45], ['F2:0', -0.3], ['F2:1', 0.3]];
export const SHELF_KEY = 'snowman.shelfDisplay.v1';
export function createShelfDisplay({ getOwned, getKey, storage }) {
  const readAll = () => { try { const v = JSON.parse(storage.getItem(SHELF_KEY)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const saved = () => readAll()[getKey()] || {};
  /** 持っている数までだけ、飾る。 */
  function visible() {
    const left = Object.fromEntries(getOwned().map((o) => [o.id, o.count])), out = {};
    const map = saved();
    for (const [slot] of SHELF_SLOTS) { const id = map[slot]; if (id && left[id] > 0) { out[slot] = id; left[id]--; } }
    return out;
  }
  function set(slot, id) {
    const map = visible(); delete map[slot];
    if (id) { const have = getOwned().find((o) => o.id === id); if (!have || Object.values(map).filter((v) => v === id).length >= have.count) return false; map[slot] = id; }
    try { const all = readAll(); all[getKey()] = map; storage.setItem(SHELF_KEY, JSON.stringify(all)); } catch (e) { return false; }
    return true;
  }
  return { visible, set, owned: getOwned };
}
