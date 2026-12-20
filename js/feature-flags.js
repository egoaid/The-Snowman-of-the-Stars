// feature-flags.js
// v1.146: 機能のオン/オフ(1か所にまとめた)。オフにした機能も、コードは、そのまま残してある。true に戻すだけで、元どおりになる。
//   tentBundle   : 世界に落ちている「たたんだテント」(拾って、ゆるやかな所に置ける)。オフの間は、世界に出ない。
//                  (テントのアイテム・置く処理・見た目は、そのまま。すでに持っているテントも、使える)
//   recordPlayer : 世界に落ちている「古いレコードプレーヤー」(remnants.js)。オフの間は、世界に出ない。
//                  (アイテム・見た目・持つ処理は、そのまま。ほかの落とし物の位置は、変わらない)
//   windowViewEurope : ドールハウス編集モードの「窓の外の景色」の「ヨーロッパの街」(景色B。room-view-europe.js)。v1.147 でオフ。
//                  オフの間は、選ぶ欄を出さず、景色Bが保存されていても、窓の外は夜の都会(景色A)になる。(景色Bの作り・保存の形は、そのまま)
//   radioRepairable : アンティークラジオを、はんだごて修理セットで、直せるか(Harmonic Tapes の、ラジオ機能の移植後に、true にする)。オフの間は「修理できませんでした」になり、スイッチを入れても、光らず、音も鳴らない。
export const FEATURES = {
  radioRepairable: true, // v1.148: Harmonic Tapes RADIO edition を移植した。はんだごて修理セットで、直せる
  windowViewEurope: false,
  tentBundle: false,
  recordPlayer: false,
};
