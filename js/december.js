// december.js (v1.160) — 12月の夜は、星がたくさん降ってくる(針葉樹へ、たくさん飾るため)。画面に依存しない(Nodeで試験できる)。
//   ・12月(実際の日付。ゲーム内の季節ではない)の間だけ、星が降る間隔を 1/rateMul に縮め、同時に地上に残せる星の数を maxMul 倍にする。
//   ・星は、これまでどおり、夜のあいだだけ降る(数えが進むのは夜だけ)。
export const DECEMBER_STARS = { rateMul: 5, maxMul: 3 };
// v1.161: 12月は、月の石も、多めに見つかる。地形に埋まっている数を足し、降ってくる月の石も、星より控えめに増やす。
export const DECEMBER_MOON = { extraBuried: 6, rateMul: 3, maxMul: 2 };
export const isDecember = (date = new Date()) => date.getMonth() === 11;
/** その日付の、星の降り方の倍率。12月以外は、これまでどおり(1, 1)。 */
export function decemberStarBoost(date = new Date()) { return isDecember(date) ? { rateMul: DECEMBER_STARS.rateMul, maxMul: DECEMBER_STARS.maxMul } : { rateMul: 1, maxMul: 1 }; }
/** 地形に埋まっている月の石の数。12月は、DECEMBER_MOON.extraBuried 個、多い。(ワールドを作る時の日付で決まる) */
export const moonBuriedCount = (base, date = new Date()) => base + (isDecember(date) ? DECEMBER_MOON.extraBuried : 0);
/** 降ってくる月の石の、倍率。12月は、星より控えめ。 */
export function decemberMoonBoost(date = new Date()) { return isDecember(date) ? { rateMul: DECEMBER_MOON.rateMul, maxMul: DECEMBER_MOON.maxMul } : { rateMul: 1, maxMul: 1 }; }
