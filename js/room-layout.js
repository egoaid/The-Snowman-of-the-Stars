// room-layout.js (v1.122) — 部屋(My Room)の「家具の定義表」。画面にも three.js にも依存しない(Nodeで試験できる)。
//   ・家具ごとに「置き場所(place)・足あと(foot。歩けない範囲)・雪だるまが使う位置と向き(spots)」を、ここにまとめる。
//   ・intro-room-core.js の SPOTS / SHELVES は、この表から導く(以前は、家具の座標と、別々に書いていた)。
//   ・将来(ドールハウスで、ユーザーが家具を動かす時): makeLayout({ sofa: { x, z, ry } }) のように、置き場所だけを渡せば、
//     使う位置・向き・足あと(障害物)が、家具といっしょに、動く。経路(room-nav.js)と行動の計画(intro-room-core.js)は、その layout を使う。
//   ・「spots」の数字は、既定の置き場所での、世界座標。置き場所が動くと、家具との相対位置を保ったまま、まるごと動く(移動+回転)。
//   v1.124: 家具には、入り方(source)がある: desk=デスク一式(初期から部屋にある。外せない)/ starter=Dollhouseを初めて開いた時に、設置済みの初期セット /
//   stock=初めからDollhouseに入っているが、未設置 / collect=main_gameの地形から回収(v1.125: 仕様の一覧に無かった安楽椅子・右手前のサイドテーブル・額4つも、ここ)。
//   壁に付ける物(mount:'wall')は、床の位置(x,z)ではなく、壁の位置(どの壁・壁に沿った位置u・高さy)で置く。
//   v1.123: 家具には、「初期から部屋にある物(core)」と「地形から回収して、Dollhouseで置く物」がある。置いてある物だけで、レイアウトを作れる
//   (makeLayout の opts.only)。置いていない家具は、使う位置も、足あとも、行動も、無い。置く・外すの記録は、room-state.js。
//   座標: x=右, z=手前(奥の窓の壁が z=-2.3)。単位 m。ry=three.js の rotation.y(正面の向きは (sin ry, cos ry))。yaw も同じ向き。

export const ROOM = { x0: -3.6, x1: 3.9, z0: -2.3, z1: 7.0, h: 3.3 }; // 部屋の広さ(m)。stream-room.js も、これを使う

export const FACE_YAW = Math.atan2(-1.2 - 0.4, 0.82 - 0.35) + 0.05; // 椅子の向き(モニターのほうを向く。もとの録画用ワイプの部屋と同じ)
export const TV_YAW = 2.48; // テレビデオ(奥の右の角に、斜めに置く)の正面の、反対の向き = テレビを見る人が、向く向き
const PI = Math.PI;

/**
 * 既定の家具。
 *   id / place {x,z,ry} / foot {ox,oz,hw,hd}(家具の局所座標。hw=局所xの半分の幅・hd=局所zの半分の奥行き。low=true は、またげる低い物で、障害物にしない)
 *   spots {名前: 位置} / shelf {id,w}(本棚)
 *   core=true: 初期から部屋にある物(デスク一式。外せない)。movable=false: 置き場所を、自分では動かせない(付いている家具について行く物・部屋そのもの)。
 *   attachedTo='desk': 机に付く物(机の上の小物・椅子)。机を動かすと、いっしょに動く(v1.127.3: 机は、動かせる。足あとが有る物=椅子も、机の動きについて行く)。
 * 足あとは、実際の3Dの大きさ(Box3)から取った(verify_roomlayout.mjs が、実物とのずれを調べる)。
 */
export const FURNITURE = [
  { id: 'sofa', place: { x: -3.05, z: 2.5, ry: PI / 2 }, foot: { ox: 0, oz: 0, hw: 1.0, hd: 0.55, h: 1.07 },
    spots: { sofa: { seat: { x: -2.95, z: 2.5 }, seatY: 0.45, yaw: PI / 2, front: { x: -2.0, z: 2.5 }, frontYaw: -PI / 2, bookTarget: { x: -2.95, y: 0.5, z: 2.1 }, bookRest: { x: -2.95, y: 0.452, z: 2.05 } } } },
  { id: 'sofa2', place: { x: 3.05, z: 4.9, ry: -PI / 2 }, foot: { ox: 0, oz: 0, hw: 1.0, hd: 0.55, h: 1.07 },
    spots: { sofa2: { seat: { x: 2.95, z: 4.9 }, seatY: 0.45, yaw: -PI / 2, front: { x: 2.0, z: 4.9 }, frontYaw: PI / 2, bookTarget: { x: 2.95, y: 0.5, z: 5.3 }, bookRest: { x: 2.95, y: 0.452, z: 5.35 } } } }, // v1.127.5: 読書もできる(本の置き場所)
  { id: 'desk', core: true, place: { x: -1.1, z: 0.75, ry: 0 }, foot: { ox: 0, oz: 0, hw: 1.0, hd: 0.7, h: 0.8 },
    spots: {
      cupDesk: { stand: { x: 0.2, z: 1.97 }, yaw: PI, target: { x: -0.26, y: 0.9, z: 1.24 } },
      headsetDesk: { stand: { x: -2.0, z: 1.97 }, yaw: PI, target: { x: -1.55, y: 0.92, z: 1.25 } },
    } },
  { id: 'window', core: true, movable: false, place: { x: -0.95, z: -2.3, ry: 0 }, // 奥の壁の窓(部屋そのもの。雪だるまが、外を眺める場所だけ、ここに持つ)
    spots: { window: { stand: { x: -0.4, z: -1.35 }, yaw: PI } } }, // 窓の前(窓の幅 x -1.7〜-0.2、壁は z -2.3。ケトルベルのマットの右がわ)で、窓のほう(-z)を向く
  { id: 'chair', core: true, movable: false, attachedTo: 'desk', place: { x: 0.4, z: 0.35, ry: FACE_YAW }, foot: { ox: 0, oz: 0, hw: 0.45, hd: 0.45, h: 0.95 },
    spots: { chair: { seat: { x: 0.4, z: 0.35 }, seatY: 0.42, yaw: FACE_YAW, side: { x: 0.71, z: 1.25 } } } },
  { id: 'sideTable', place: { x: -2.95, z: 3.95, ry: 0 }, foot: { ox: 0, oz: 0, hw: 0.27, hd: 0.27, h: 0.55 },
    spots: { table: { stand: { x: -2.2, z: 3.49 }, yaw: -PI / 2, target: { x: -2.8, y: 0.6, z: 3.95 } } } },
  { id: 'lampPumpkin', attachedTo: 'shelfL', movable: false, place: { x: -3.4, z: 5.35, ry: PI / 2 }, // 低い本棚(shelfL)の上に置く(いまは、低い本棚の上だけ。低い本棚について行く)
    spots: { lamp: { stand: { x: -2.75, z: 4.89 }, yaw: -PI / 2, target: { x: -3.4, y: 1.5, z: 5.35 } } } },
  { id: 'kb', lean: true, place: { x: -0.25, z: 6.88, ry: 0 }, foot: { ox: 0, oz: 0, hw: 0.12, hd: 0.1, h: 0.7 }, // 手前の壁に縦に立てかけたMIDIキーボード
    spots: { kb: { stand: { x: -0.25, z: 6.3 }, yaw: 0 } } },
  { id: 'synth', lean: true, place: { x: -0.95, z: 6.88, ry: 0 }, foot: { ox: 0, oz: 0, hw: 0.18, hd: 0.1, h: 1.03 }, // その横の、大きなシンセ
    spots: { synth: { stand: { x: -0.95, z: 6.3 }, yaw: 0, reach: { x: -0.95, y: 0.6, z: 6.85 } } } },
  { id: 'floorRug', place: { x: 0.2, z: 4.7, ry: 0 }, foot: { ox: 0, oz: 0, hw: 1.3, hd: 0.85, flat: true }, // 手前の敷物: 大きなシンセを床へ寝かせて、床に座って弾く場所(歩ける)
    spots: { floor: { seat: { x: 0.2, z: 5.3 }, seatY: 0, yaw: PI, front: { x: 0.2, z: 5.95 }, pickup: { x: 0.2, z: 5.35 }, pickupYaw: PI, synth: { x: 0.2, z: 4.62 }, synthReach: { x: 0.2, y: 0.2, z: 4.62 + 0.1 } } } },
  { id: 'tvCushion', place: { x: 1.9, z: 0.25, ry: 0 }, foot: { ox: 0, oz: 0, hw: 0.32, hd: 0.32, low: true, h: 0.11 }, // テレビの前の、床のクッション(床に座る。歩ける)
    spots: { tv: { seat: { x: 1.9, z: 0.25 }, seatY: 0, yaw: TV_YAW, front: { x: 1.4, z: 0.95 } } } },
  { id: 'tvStand', place: { x: 3.15, z: -1.4, ry: -0.66 }, foot: { ox: -0.024, oz: -0.146, hw: 0.674, hd: 0.474, h: 1.37 },
    spots: { tvDeck: { stand: { x: 2.6, z: -0.4 }, yaw: TV_YAW, target: { x: 3.07, y: 0.5, z: -1.04 } } } },
  { id: 'console', attachedTo: 'tvStand', movable: false, place: { x: 3.15, z: -1.4, ry: -0.66 }, // 初代PS風のゲーム機とコントローラー(テレビ台の上。別の回収品。テレビ台について行く)
    spots: { console: { stand: { x: 2.3, z: -1.05 }, yaw: TV_YAW, target: { x: 2.78, y: 0.45, z: -1.66 }, padTarget: { x: 2.71, y: 0.42, z: -1.49 } } } },
  { id: 'vhsPile', place: { x: 2.2, z: -1.95, ry: 0.4 }, foot: { ox: 0.133, oz: 0.011, hw: 0.361, hd: 0.279, low: true, h: 0.13 }, // 床に積んだ、ビデオテープの山(低い)
    spots: { vhsPile: { stand: { x: 2.1, z: -1.15 }, yaw: PI, target: { x: 2.2, y: 0.15, z: -1.95 } } } },
  { id: 'kettle', place: { x: -0.95, z: -1.45, ry: 0 }, foot: { ox: 0, oz: 0.25, hw: 0.38, hd: 0.85, low: true, h: 0.3 }, // 窓の前の、運動用のマットと、ケトルベル
    spots: { kettle: { stand: { x: -0.95, z: -0.85 }, yaw: PI, target: { x: -0.95, y: 0.14, z: -1.45 } } } },
  // ---- v1.147: 低い本棚(shelfL)に付く物。ラジオは天板の上、はんだごて修理セットは、下の段の収納箱の中 ----
  { id: 'radio', attachedTo: 'shelfL', movable: false, place: { x: -3.41, z: 4.7, ry: PI / 2 }, // アンティークラジオ(壊れている。Harmonic Tapes の移植後に、直る)
    spots: { radio: { stand: { x: -2.7, z: 4.7 }, yaw: -PI / 2, target: { x: -3.38, y: 1.58, z: 4.7 } } } },
  { id: 'solderKit', attachedTo: 'shelfL', movable: false, place: { x: -3.41, z: 4.7, ry: PI / 2 }, // はんだごて修理セット(下の段の収納箱の中)
    spots: { solderKit: { stand: { x: -2.75, z: 5.3 }, yaw: -PI / 2, target: { x: -3.3, y: 0.3, z: 5.3 } } } }, // 収納箱は、棚の手前側(z 5.3)の、いちばん下の段
  // ---- v1.153: 本の束。ドアの左/右の本棚は、空のまま落ちている。本は、数十冊を束ねて、別に落ちている。本棚に置くと、本が収まる(本棚が置いてなければ、置けない)。
  //      本棚の段(rows)は、本以外の物も、飾れる。今後の家具は、`attachedTo: 'shelfF1'` と `slot: { row, u }` で、棚の段に置く想定(shelfRowSlots)。まだ、足す物は、決まっていない。
  { id: 'booksF1', attachedTo: 'shelfF1', movable: false, place: { x: -2.75, z: 6.83, ry: PI } }, // ドアの左の本棚の、本(約40冊)
  { id: 'booksF2', attachedTo: 'shelfF2', movable: false, place: { x: 3.0, z: 6.84, ry: PI } }, // ドアの右の本棚の、本(約30冊)
  // ---- 机の上の小物(回収して、置く物。机・椅子に対して位置が決まるので、場所は、まだ動かせない) ----
  { id: 'cup', attachedTo: 'desk', movable: false, place: { x: -0.26, z: 1.24, ry: 0 } }, // コーヒーカップ
  { id: 'headset', attachedTo: 'desk', movable: false, place: { x: -1.55, z: 1.25, ry: 0 } }, // ヘッドホン(ヘッドセット)
  { id: 'mixer', attachedTo: 'desk', movable: false, place: { x: -0.8, z: 1.22, ry: 0.15 } }, // 小型ミキサー
  { id: 'mic', attachedTo: 'desk', movable: false, place: { x: 0.05, z: 1.5, ry: 0 } }, // 卓上マイク
  // ---- 見た目だけの物(行動には使わない) ----
  { id: 'clock', mount: 'wall', box: { w: 0.44, y0: -0.05, y1: 1.3, depth: 0.17 }, place: { wall: 'N', u: 2.6, y: 0.95 } }, // 壁の振り子時計(奥の壁。窓の右)
  // ---- 壁に付ける物(wall: N=奥の窓の壁 / S=手前のドアの壁 / W=左の壁 / E=右の壁。u=壁に沿った位置(N・Sは x、W・Eは z)、y=高さ) ----
  { id: 'corkBoard', mount: 'wall', box: { w: 0.9, y0: -0.31, y1: 0.31, depth: 0.05 }, place: { wall: 'W', u: 3.0, y: 1.75 } }, // メモが貼ってあるコルクボードの額(説明書のメモ・日記)
  { id: 'fairyLights', mount: 'wall', box: { w: 5.12, y0: -0.2, y1: 0.14, depth: 0.06 }, place: { wall: 'W', u: 2.75, y: 2.84 } }, // 壁の上の、横長のフェアリーライト(電球14個)
  { id: 'pictureFairy', mount: 'wall', box: { w: 0.76, y0: -0.26, y1: 0.26, depth: 0.04 }, place: { wall: 'W', u: 1.0, y: 2.1 } }, // フェアリーライトの下の絵(額あり)
  { id: 'pictureWindow', mount: 'wall', box: { w: 0.62, y0: -0.4, y1: 0.4, depth: 0.03 }, place: { wall: 'N', u: 1.0, y: 2.0 } }, // 窓際の、額なしの絵(星の絵)
  { id: 'windowShelf', mount: 'wall', box: { w: 1.0, y0: -0.03, y1: 0.25, depth: 0.32 }, place: { wall: 'N', u: -2.7, y: 1.55 } }, // 窓際の小さな棚と、その上の2つのオブジェ
  { id: 'frameLeftCat', mount: 'wall', box: { w: 0.52, y0: -0.26, y1: 0.26, depth: 0.04 }, place: { wall: 'W', u: 2.0, y: 2.0 } }, // 左の壁の額(猫)。仕様の一覧に無い
  { id: 'frameFrontMountain', mount: 'wall', box: { w: 0.68, y0: -0.24, y1: 0.24, depth: 0.04 }, place: { wall: 'S', u: -1.25, y: 2.0 } }, // 手前の壁の額(山)。仕様の一覧に無い
  { id: 'frameFrontSea', mount: 'wall', box: { w: 0.48, y0: -0.34, y1: 0.34, depth: 0.04 }, place: { wall: 'S', u: -0.55, y: 2.0 } }, // 手前の壁の額(海)。仕様の一覧に無い
  { id: 'frameFrontCat', mount: 'wall', box: { w: 0.56, y0: -0.2, y1: 0.2, depth: 0.04 }, place: { wall: 'S', u: 0.15, y: 2.05 } }, // 手前の壁の額(猫)。仕様の一覧に無い
  { id: 'viewB', kind: 'view' }, // 窓外の景色B(Dollhouseに、初めから入っている。置く物ではなく、窓の外の景色を、切り替える。まだ作っていない)
  { id: 'rugRound', place: { x: 0.1, z: 0.35, ry: 0 }, foot: { ox: 0, oz: 0, hw: 1.25, hd: 1.25, flat: true } }, // 机の下の、丸い敷物
  { id: 'floorLampR', place: { x: 3.5, z: 4.9, ry: 0 }, foot: { ox: 0, oz: 0, hw: 0.2, hd: 0.2, h: 1.86 } }, // 右手前の、床置きのスタンド
  // ---- 本棚(壁ぎわ)。w=横幅、d=奥行き(stream-room.js の makeBookshelf と同じ) ----
  { id: 'shelfR', place: { x: 3.71, z: 1.6, ry: -PI / 2 }, shelf: { id: 'R', w: 3.6, rows: 7 }, foot: { ox: 0, oz: 0, hw: 1.8, hd: 0.19, h: 2.6 } }, // 右の壁の大きな本棚
  { id: 'shelfF1', place: { x: -2.75, z: 6.83, ry: PI }, shelf: { id: 'F1', w: 1.5, rows: 6, books: 'booksF1' }, foot: { ox: 0, oz: 0, hw: 0.75, hd: 0.17, h: 2.3 } }, // 手前の壁(ドアの左)
  { id: 'shelfF2', place: { x: 3.0, z: 6.84, ry: PI }, shelf: { id: 'F2', w: 1.2, rows: 5, books: 'booksF2' }, foot: { ox: 0, oz: 0, hw: 0.6, hd: 0.16, h: 2.0 } }, // 手前の壁(ドアの右)
  { id: 'shelfL', place: { x: -3.41, z: 4.7, ry: PI / 2 }, shelf: { id: 'L', w: 2.4, rows: 4 }, foot: { ox: 0, oz: 0, hw: 1.2, hd: 0.19, h: 1.5 } }, // 左の壁の低い本棚(ソファのとなり)。v1.147: 奥行き 0.34 → 0.38m(ラジオを置く・下段に収納箱を置くため。サイドテーブルに、ぶつからない範囲)
  // ---- 行動には使わないが、歩けない物(stream-room.js が置いている) ----
  { id: 'armchair', place: { x: 2.7, z: 4.3, ry: -PI / 2 - 0.45 }, foot: { ox: 0, oz: -0.002, hw: 0.58, hd: 0.428, h: 1.03 },
    spots: { armchair: couchSpot({ x: 2.7, z: 4.3, ry: -PI / 2 - 0.45 }, { seatY: 0.42, front: 0.95, lat: 0.25 }) } }, // v1.127.5: ソファと同じように、座れる(読書・コーヒー・テレビ)
  { id: 'sideTableR', place: { x: 3.45, z: 3.2, ry: 0 }, foot: { ox: 0, oz: 0, hw: 0.225, hd: 0.225, h: 0.7 } },
  { id: 'plantCorner', place: { x: -3.2, z: 6.4, ry: 0 }, foot: { ox: -0.024, oz: 0.026, hw: 0.406, hd: 0.426, h: 1.28 } },
  { id: 'floorLamp', place: { x: -3.4, z: 0.35, ry: 0 }, foot: { ox: 0, oz: 0, hw: 0.19, hd: 0.19, h: 1.44 } }, // ソファのわきの、床置きの小さなランプ
];

/**
 * 壁の開口部(窓とドア)。u0〜u1=壁に沿った範囲 / y0〜y1=高さ / clear=その前に、背の高い家具を置いてはいけない奥行き(m)。
 * 窓: 奥の壁(N)の中央左。ドア: 手前の壁(S)。
 */
export const OPENINGS = {
  window: { wall: 'N', u0: -1.7, u1: -0.2, y0: 0.8, y1: 2.7, clear: 0.6 },
  door: { wall: 'S', u0: 0.82, u1: 1.88, y0: 0, y1: 2.13, clear: 0.9 },
};
/** 部屋の中心あたりの、目印(経路には使わない。見た目の中心)。 */
export const HUB = { x: 0.0, z: 3.4 };

// ---------------------------------------------------------------- 幾何
/** three.js の rotation.y = ry で回した時の、局所(dx,dz) → 世界(の差)。 */
export const rotY = (dx, dz, ry) => { const c = Math.cos(ry), s = Math.sin(ry); return [dx * c + dz * s, -dx * s + dz * c]; };

const clone = (o) => JSON.parse(JSON.stringify(o));
/** 位置の入れ物(x,z を持つ物・yaw で終わる名前の数)を、家具の動き(p0 → p1)に合わせて、まるごと動かす。y(高さ)は、そのまま。 */
function moveSpot(o, p0, p1) {
  const dry = p1.ry - p0.ry, out = {};
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number') out[k] = /yaw$/i.test(k) ? v + dry : v;
    else if (v && typeof v === 'object') {
      if (typeof v.x === 'number' && typeof v.z === 'number') { const [rx, rz] = rotY(v.x - p0.x, v.z - p0.z, dry); out[k] = { ...v, x: p1.x + rx, z: p1.z + rz }; }
      else out[k] = v;
    } else out[k] = v;
  }
  return out;
}
const samePlace = (a, b) => a.x === b.x && a.z === b.z && a.ry === b.ry;
/** 家具が p0 から p1 へ動いた時に、その家具に付いている点(世界の x,z。家具の明かり・敷物など)が、動く先。置き場所が同じなら、そのまま。 */
export function rigidMove(pt, p0, p1) {
  if (samePlace(p0, p1)) return { x: pt.x, z: pt.z };
  const [rx, rz] = rotY(pt.x - p0.x, pt.z - p0.z, p1.ry - p0.ry); return { x: p1.x + rx, z: p1.z + rz };
}

/** 家具のid → 定義(既定の置き場所つき)。 */
export const FURNITURE_BY_ID = Object.fromEntries(FURNITURE.map((f) => [f.id, f]));

// ---------------------------------------------------------------- 家具の入り方(source)
/**
 * どこから来る家具か。
 *   desk    デスク一式(初期から部屋にある。外せない)
 *   starter Dollhouse を、初めて開いた時に、設置済みの初期セット(壁の飾りなど)
 *   stock   初めから Dollhouse に入っているが、My Room には未設置(緑のソファ・本棚セット・カーペット・クッション・MIDIキーボード・ジャックオーランタン・窓外の景色B)
 *   collect main_game の地形から回収する物(回収したら、家具リストに入る。同じ物を何個回収しても、家具リストには1つ)
 */
export const SOURCES = {
  desk: ['desk', 'window', 'chair'],
  // v1.147: 初期セット(ルイスさんが決めた20点)。starter=Dollhouseを初めて開いた時に、部屋へ置いてある物(壁の飾り5点)/ stock=最初から家具リストにある、未設置の物(15点)。
  starter: ['corkBoard', 'fairyLights', 'pictureFairy', 'pictureWindow', 'windowShelf'],
  stock: ['shelfR', 'sofa', 'sideTable', 'cup', 'headset', 'mixer', 'mic', 'frameLeftCat', 'frameFrontMountain', 'frameFrontSea', 'frameFrontCat', 'rugRound', 'shelfL', 'sideTableR', 'floorLamp', 'viewB'], // viewB(窓の外の景色B)は、置く物ではない。いまは、選ぶ欄を出さない(feature-flags.js)
  // v1.147: 地形に落ちている18点(拾うと、家具リストに入る)。MIDIキーボードは、スポーン地点のそばに落ちている(ドールハウスと同じ)。
  collect: ['floorRug', 'shelfF1', 'shelfF2', 'sofa2', 'armchair', 'vhsPile', 'kettle', 'tvCushion', 'floorLampR', 'clock', 'kb', 'plantCorner', 'lampPumpkin', 'tvStand', 'console', 'synth', 'radio', 'solderKit', 'booksF1', 'booksF2'],
};
for (const [src, ids] of Object.entries(SOURCES)) for (const id of ids) { if (FURNITURE_BY_ID[id]) FURNITURE_BY_ID[id].source = src; }
/** 入り方ごとの、家具のid(定義の順)。 */
export const idsBySource = (src) => FURNITURE.filter((f) => f.source === src).map((f) => f.id);
/** 置く物(景色などの、置かない物を除く)。 */
export const isPlaceable = (id) => !!FURNITURE_BY_ID[id] && FURNITURE_BY_ID[id].kind !== 'view';
export const isWallItem = (id) => !!FURNITURE_BY_ID[id] && FURNITURE_BY_ID[id].mount === 'wall';
/** 初期から部屋にある家具のid(外せない)。 */
export const CORE_IDS = FURNITURE.filter((f) => f.core).map((f) => f.id);

// ---------------------------------------------------------------- 壁
/** 壁の名前 → 壁に沿った位置 u の範囲(N・S は x、W・E は z)。 */
export const WALL_RANGE = { N: [ROOM.x0, ROOM.x1], S: [ROOM.x0, ROOM.x1], W: [ROOM.z0, ROOM.z1], E: [ROOM.z0, ROOM.z1] };
export const WALL_Y = [0.2, ROOM.h - 0.2]; // 壁の飾りの高さの範囲
// ---------------------------------------------------------------- v1.135: 床の色・壁紙の色(ドールハウスの編集で選ぶ)
/** 床の色の選択肢。先頭が、これまでの色(既定)。name = [日本語, English]。 */
export const FLOOR_PRESETS = [
  { id: 'wood', color: 0x8b6b4e, name: ['ダークウッド(既定)', 'Dark wood (default)'] }, { id: 'oak', color: 0xb98d5b, name: ['オーク', 'Oak'] }, { id: 'walnut', color: 0x5a3d2b, name: ['ウォールナット', 'Walnut'] },
  { id: 'ash', color: 0xb5a998, name: ['アッシュ(明るい灰茶)', 'Ash'] }, { id: 'slate', color: 0x5f6571, name: ['スレート(灰)', 'Slate'] }, { id: 'sage', color: 0x6f8a6a, name: ['セージ(緑)', 'Sage green'] },
  { id: 'rose', color: 0xa86a6a, name: ['ローズ', 'Rose'] }, { id: 'navy', color: 0x3d4a6b, name: ['ネイビー', 'Navy'] },
];
/** 壁紙の色の選択肢。先頭が、これまでの色(既定)。 */
export const WALL_PRESETS = [
  { id: 'blue', color: 0x6f7fa8, name: ['ブルー(既定)', 'Blue (default)'] }, { id: 'cream', color: 0xd8c9a6, name: ['クリーム', 'Cream'] }, { id: 'sage', color: 0x8aa58a, name: ['セージ(緑)', 'Sage green'] },
  { id: 'rose', color: 0xc98a93, name: ['ローズ', 'Rose'] }, { id: 'mustard', color: 0xc9a24a, name: ['マスタード', 'Mustard'] }, { id: 'gray', color: 0x8a8e99, name: ['グレー', 'Gray'] },
  { id: 'teal', color: 0x4f8a8c, name: ['ティール', 'Teal'] }, { id: 'plum', color: 0x7a5a85, name: ['プラム', 'Plum'] },
];
export const DEFAULT_DECOR = { floor: FLOOR_PRESETS[0].id, wall: WALL_PRESETS[0].id };
export const floorPreset = (id) => FLOOR_PRESETS.find((p) => p.id === id) || FLOOR_PRESETS[0];
export const wallPreset = (id) => WALL_PRESETS.find((p) => p.id === id) || WALL_PRESETS[0];

/** v1.135: 壁の名前 → 部屋の内側へ向く向き(three.js の rotation.y。正面 = (sin ry, cos ry))。壁の飾りは、自分の壁の内側を向いて、作ってある。 */
export const WALL_YAW = { N: 0, S: Math.PI, W: Math.PI / 2, E: -Math.PI / 2 };
/** v1.135: 壁 w の上の、位置 u の点(壁の面の x, z)。 */
export const wallPoint = (w, u) => (w === 'N' ? { x: u, z: ROOM.z0 } : w === 'S' ? { x: u, z: ROOM.z1 } : w === 'W' ? { x: ROOM.x0, z: u } : { x: ROOM.x1, z: u });
export const isWallName = (w) => w === 'N' || w === 'S' || w === 'W' || w === 'E';
/**
 * 壁の飾りの、置き場所 { wall, u, y } を、壁の中に収める。
 * v1.135: 壁は、4つの壁(N=奥 / S=手前(前面) / W=左 / E=右)の、どれにでも替えられる(q.wall)。指定が無い・知らない壁なら、既定の壁(def.wall)。
 */
export function clampWall(q, def) {
  const wall = q && isWallName(q.wall) ? q.wall : def.wall, [u0, u1] = WALL_RANGE[wall];
  return { wall, u: Math.max(u0, Math.min(u1, Number.isFinite(q && q.u) ? q.u : def.u)), y: Math.max(WALL_Y[0], Math.min(WALL_Y[1], Number.isFinite(q && q.y) ? q.y : def.y)) };
}

/**
 * 家具の置き場所を決めて、レイアウトを作る。
 * placements = { 家具のid: { x?, z?, ry? } または { u?, y? }(壁の飾り) }(書かなかった家具は、既定の場所)。
 * opts.only = 置いてある家具のid(配列・Set)。指定すると、それ以外の家具は、レイアウトに入らない(使う位置も、足あとも、無い)。省くと、全部。
 *   他の家具に付く物(attachedTo。机の上の小物・ゲーム機)は、その家具の動きについて行く。
 * 戻り値: { furniture[{id,place,foot,w?,spots}], byId, spots(名前→位置), shelves[{id,x,z,ry,w}], obstacles[{id,cx,cz,hw,hd,ry}](歩けない物), footprints[{...,kind,h}](全ての足あと) }
 */

/**
 * v1.127.5: 座る家具(安楽椅子など)の「座る場所」を、家具の置き場所(x, z, ry)から作る。ry は、正面の向き(正面 = (sin ry, cos ry))。
 * seat = 座る位置(いつも、ほぼ、家具の中心)/ yaw = 座った時の向き / front = 立ち上がって立つ場所(正面 opt.front m)/ frontYaw = そこで、家具のほうを向く向き / bookTarget・bookRest = 読む本を、取る・置く場所(横 opt.lat m)
 */
function couchSpot(p, opt = {}) {
  const sy = opt.seatY == null ? 0.45 : opt.seatY, fd = opt.front == null ? 0.95 : opt.front, lat = opt.lat == null ? 0.3 : opt.lat;
  const fx = Math.sin(p.ry), fz = Math.cos(p.ry), ux = Math.cos(p.ry), uz = -Math.sin(p.ry), r2 = (v) => Math.round(v * 1000) / 1000;
  return { seat: { x: r2(p.x), z: r2(p.z) }, seatY: sy, yaw: p.ry, front: { x: r2(p.x + fx * fd), z: r2(p.z + fz * fd) }, frontYaw: Math.atan2(Math.sin(p.ry + Math.PI), Math.cos(p.ry + Math.PI)),
    bookTarget: { x: r2(p.x + ux * lat), y: sy + 0.05, z: r2(p.z + uz * lat) }, bookRest: { x: r2(p.x + ux * (lat + 0.05)), y: sy + 0.002, z: r2(p.z + uz * (lat + 0.05)) } };
}
/** v1.127.5: テレビを見る床の席(spots.tv)を、テレビ台の置き場所から作る。テレビの正面(法線 (sin ry, cos ry))の側の、床で、他の家具(歩けない物)に、ふさがれない所。 */
function floorTvSpot(tp, fps) {
  const nx = Math.sin(tp.ry), nz = Math.cos(tp.ry), ux = Math.cos(tp.ry), uz = -Math.sin(tp.ry);
  const free = (x, z, m) => { if (x < ROOM.x0 + 0.4 || x > ROOM.x1 - 0.4 || z < ROOM.z0 + 0.4 || z > ROOM.z1 - 0.4) return false; for (const f of fps) { if (f.kind !== 'solid') continue; const dx = x - f.cx, dz = z - f.cz, lx = dx * Math.cos(f.ry) - dz * Math.sin(f.ry), lz = dx * Math.sin(f.ry) + dz * Math.cos(f.ry); if (Math.abs(lx) < f.hw + m && Math.abs(lz) < f.hd + m) return false; } return true; };
  for (const d of [2.05, 1.7, 2.4, 1.4, 2.8]) for (const lat of [0, 0.45, -0.45, 0.9, -0.9]) {
    const sx = tp.x + nx * d + ux * lat, sz = tp.z + nz * d + uz * lat, fx = sx + nx * 0.8, fz = sz + nz * 0.8; if (!free(sx, sz, 0.3) || !free(fx, fz, 0.2)) continue;
    return { seat: { x: Math.round(sx * 1000) / 1000, z: Math.round(sz * 1000) / 1000 }, seatY: 0, yaw: Math.atan2(tp.x - sx, tp.z - sz), front: { x: Math.round(fx * 1000) / 1000, z: Math.round(fz * 1000) / 1000 } };
  }
  return null;
}

export function makeLayout(placements = {}, opts = {}) {
  const furniture = [], spots = { hub: { ...HUB } }, shelves = [], obstacles = [], footprints = [], byId = {};
  const only = opts.only ? new Set(opts.only) : null;
  const placeOf = (f) => (f.place ? { ...f.place, ...(placements[f.id] || {}) } : null); // 置き場所(上書きがあれば、重ねる)
  for (const f of FURNITURE) {
    if (f.kind === 'view') continue; // 景色は、置く物ではない
    if (only && !only.has(f.id)) continue;
    const par = f.attachedTo ? FURNITURE_BY_ID[f.attachedTo] : null;
    const p0 = f.place, wall = f.mount === 'wall';
    const m0 = par ? par.place : p0, m1 = par ? placeOf(par) : placeOf(f); // 動きの元(付いている家具があれば、その家具の動き)
    const p1 = par ? (f.foot && m0 && m1 && !samePlace(m0, m1) ? { ...rigidMove(p0, m0, m1), ry: p0.ry + (m1.ry - m0.ry) } : { ...p0 }) : m1; // 他の家具に付く物は、自分では動かない。足あとが有る物(椅子)は、付く家具の動きについて行く
    const moved = !wall && m0 && m1 && !samePlace(m0, m1);
    const mySpots = {};
    for (const [name, sp] of Object.entries(f.spots || {})) { mySpots[name] = moved ? moveSpot(sp, m0, m1) : clone(sp); spots[name] = mySpots[name]; }
    const e = { id: f.id, place: p1, foot: f.foot || null, spots: mySpots };
    if (f.shelf) { e.shelfId = f.shelf.id; e.w = f.shelf.w; shelves.push({ id: f.shelf.id, x: p1.x, z: p1.z, ry: p1.ry, w: f.shelf.w, needs: f.shelf.books || null }); }
    if (f.foot && !wall) { // 足あと: solid=歩けない(障害物)/ low=またげる低い物 / flat=敷物(平ら。どこにでも重ねられる)
      const [ox, oz] = rotY(f.foot.ox, f.foot.oz, p1.ry), kind = f.foot.flat ? 'flat' : f.foot.low ? 'low' : 'solid', fp = { id: f.id, cx: p1.x + ox, cz: p1.z + oz, hw: f.foot.hw, hd: f.foot.hd, ry: p1.ry };
      footprints.push({ ...fp, kind, h: f.foot.h || 0 }); if (kind === 'solid') obstacles.push(fp);
    }
    furniture.push(e); byId[f.id] = e;
  }
  // v1.127.5: テレビを見る床の席。床クッションが、テレビの正面(距離 1.2〜3.8m・向きのずれ 0.9rad 以内)に有れば、そこ。無い・離れている・別の方向なら、テレビ台の真ん前の床。
  if (byId.tvStand) {
    const tp = byId.tvStand.place, okSpot = (sp) => { if (!sp) return false; const d = Math.hypot(sp.seat.x - tp.x, sp.seat.z - tp.z); if (d < 1.2 || d > 3.8) return false; const a = sp.yaw - Math.atan2(tp.x - sp.seat.x, tp.z - sp.seat.z); return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.9; };
    if (!okSpot(spots.tv)) { const sp = floorTvSpot(tp, footprints); if (sp) spots.tv = sp; else delete spots.tv; }
  }
  // v1.153: 本が入っていない本棚(本の束を置いていない、ドアの左右の本棚)は、「本を取る」本棚に、数えない
  const shelvesWithBooks = shelves.filter((s) => !s.needs || byId[s.needs]).map(({ needs, ...s }) => s);
  return { furniture, byId, spots, shelves: shelvesWithBooks, obstacles, footprints };
}

/**
 * v1.153: 本棚の段(本以外の物を飾る場所の、もと)。棚の中の座標(中心が原点・奥行きの中心が z=0)で、段ごとの { row, y0(棚板の上), y1(上の棚板の下), x0, x1 }。
 */
export function shelfRowSlots(id) {
  const f = FURNITURE_BY_ID[id]; if (!f || !f.shelf || !f.shelf.rows) return [];
  const w = f.shelf.w, h = f.foot.h, t = 0.035, rows = f.shelf.rows, rowH = (h - 0.1 - t) / rows, out = [];
  for (let r = 0; r < rows; r++) { const y0 = 0.1 + r * rowH + (r > 0 ? t / 2 : 0); out.push({ row: r, y0, y1: 0.1 + (r + 1) * rowH - (r + 1 < rows ? t / 2 : 0), x0: -w / 2 + t, x1: w / 2 - t }); }
  return out;
}

export const DEFAULT_LAYOUT = makeLayout();
