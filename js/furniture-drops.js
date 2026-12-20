// furniture-drops.js (v1.150) — 地形に落ちている家具の、置き場所の計画。
//   ドールハウスの初期セット以外の家具は、main_game の地形に、地面へ少し埋まって落ちている。拾うと、「しまってある家具」に入る。
//   ・川の両岸に、ばらばらに(おおよそ半々に)散らす。キャンプ(スポーン地点)のそばには、置かない。MIDIキーボード(kb)とドールハウスだけが、スポーン地点のそばに落ちている(それぞれ、別の仕組み)。
//   ・置き場所は、世界のシードから決める(同じ世界なら、毎回同じ場所)。
//   ・このモジュールは three.js に依存しない(Nodeで決定的に試験できる)。
import { seededRng } from './remnants.js';

/** 世界に落ちている家具(MIDIキーボード kb は、別の拾い方(既存のMIDIキーボード)なので、ここには入れない)。 */
export const FURNITURE_DROP_IDS = ['floorRug', 'shelfF1', 'shelfF2', 'sofa2', 'armchair', 'vhsPile', 'kettle', 'tvCushion', 'floorLampR', 'clock', 'plantCorner', 'lampPumpkin', 'tvStand', 'console', 'synth', 'radio', 'solderKit', 'booksF1', 'booksF2'];

/** 埋まる割合(その家具の高さに対する)と、傾きの最大(rad)。大きい物ほど、深くは沈まず、傾きも小さい。 */
export const DROP_LOOK = { buried: [0.1, 0.22], tilt: 0.16, glowOpacity: 0.3 };

/**
 * @param {object} o
 * @param {number} o.seed 世界のシード
 * @param {number} o.radius 置いてよい範囲(中心から)
 * @param {(x:number,z:number)=>boolean} o.isFree 水・急斜面・障害物・キャンプの近くなどを除いた、置いてよい場所か
 * @param {(x:number,z:number)=>{distance:number, side:number}} o.riverInfo distance = 川の水際からの距離(m)・side = 川のどちら岸か(-1 / +1)
 * @param {Array<{x:number,z:number,r:number}>} [o.avoid] 避ける所(落とし物・キャンプ・ドールハウスなど)
 * @param {string[]} [o.ids]
 * @param {number} [o.minSpacing] 家具どうしの最小間隔(m)
 */
export function planFurnitureDrops({ seed, radius, isFree, riverInfo, avoid = [], ids = FURNITURE_DROP_IDS, minSpacing = 10 }) {
  const rng = seededRng((seed ^ 0xF0771) >>> 0);
  const out = [];
  const okAt = (x, z, wantSide, strict) => {
    if (!isFree(x, z)) return false;
    for (const a of avoid) if (Math.hypot(a.x - x, a.z - z) < (a.r || 4)) return false;
    for (const p of out) if (Math.hypot(p.x - x, p.z - z) < minSpacing) return false;
    const ri = riverInfo(x, z); if (!ri || !(ri.distance >= 2.2 && ri.distance <= (strict ? 14 : 30))) return false; // 川の近く(両岸)に
    return !strict || ri.side === wantSide;
  };
  ids.forEach((id, n) => {
    const wantSide = n % 2 === 0 ? 1 : -1; // 交互に、両岸へ
    let placed = null;
    for (let tries = 0; tries < 900 && !placed; tries++) {
      const strict = tries < 600; // 先に、岸を指定して探し、見つからなければ、岸を問わない
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * radius, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (okAt(x, z, wantSide, strict)) placed = { x, z, side: riverInfo(x, z).side };
    }
    if (!placed) return; // 場所が見つからなければ、その1つは置かない
    const b = DROP_LOOK.buried;
    out.push({ id, x: placed.x, z: placed.z, side: placed.side, buried: b[0] + rng() * (b[1] - b[0]), tilt: (rng() * 2 - 1) * DROP_LOOK.tilt, tiltYaw: rng() * Math.PI * 2, yaw: rng() * Math.PI * 2 });
  });
  return out;
}
