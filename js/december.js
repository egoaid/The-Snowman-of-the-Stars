// december.js (v1.160) — 12月の夜は、星がたくさん降ってくる(針葉樹へ、たくさん飾るため)。画面に依存しない(Nodeで試験できる)。
//   ・12月(実際の日付。ゲーム内の季節ではない)の間だけ、星が降る間隔を 1/rateMul に縮め、同時に地上に残せる星の数を maxMul 倍にする。
//   ・星は、これまでどおり、夜のあいだだけ降る(数えが進むのは夜だけ)。
export const DECEMBER_STARS = { rateMul: 5, maxMul: 3 };
export const isDecember = (date = new Date()) => date.getMonth() === 11;
/** その日付の、星の降り方の倍率。12月以外は、これまでどおり(1, 1)。 */
export function decemberStarBoost(date = new Date()) { return isDecember(date) ? { rateMul: DECEMBER_STARS.rateMul, maxMul: DECEMBER_STARS.maxMul } : { rateMul: 1, maxMul: 1 }; }
