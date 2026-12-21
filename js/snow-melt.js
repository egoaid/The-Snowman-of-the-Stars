// snow-melt.js (v1.96)
// 季節ごとの「雪が全部消えるまで」のきまり。画面や three.js に依存しない(Nodeで試験できる)。
//   ・ゲーム内の1日 = 昼夜サイクル1周 = 現実の1200秒(現実50秒 ≒ ゲーム内1時間)。
//   ・冬に積もった雪は、季節を冬以外にすると、次の時間で消える(最大の積雪量からでも、この時間で消える)。
//       春 = 1日、夏(梅雨・台風の時期も含む) = 半日、秋 = 2日
//   ・冬の間は、これまでどおりのゆっくりした融け方のまま(null を返す)。
export const GAME_DAY_REAL_SEC = 1200;
export const SNOW_MELT_DAYS = { winter: 2.5, spring: 1, tsuyu: 0.5, summer: 0.5, typhoon: 0.5, autumn: 2 }; // v1.144: 冬も、季節の融雪時間を持つ(これまでは、約18分で、深さだけ溶け、地面の白さは、約50秒で、先に消えていた)

// v1.160: 季節を、設定で手動に切り替えた時(春・夏。夏には、梅雨・台風シーズンも含む)は、雪を、2倍の速さで溶かす。
//   自動(実際の暦に合わせる)の時は、これまでどおり。秋・冬を手動にした時は、速くしない。
export const MANUAL_MELT_BOOST = 2;
export const MANUAL_BOOST_SEASONS = ['spring', 'tsuyu', 'summer', 'typhoon'];
/** 手動の季節に、掛ける倍率(1=ふだん)。 */
export function manualMeltFactor(season, manual) { return manual && MANUAL_BOOST_SEASONS.includes(season) ? MANUAL_MELT_BOOST : 1; }

/** その季節に、雪が全部消えるまでの現実の秒数。冬(など未定義の季節)は null。 */
export function snowMeltSeconds(season) {
  const d = SNOW_MELT_DAYS[season];
  return d ? d * GAME_DAY_REAL_SEC : null;
}

// ======================================================================================================================
// v1.144: 積雪・融雪の整理。積雪深(snowDepth, m)を、世界の状態を決める、ただ1つの値にする。見た目の被覆(snowCoverage)は、深さから、滑らかに決める。
//   これまで: snowCoverage(約22秒で満量)と snowDepth(約9分で満量)が、別々の速さで動き、地面だけ先に白くなった/消えた。
//   融雪には、昼夜も、降雪直後の待ちも無く、夜の間に、地面が、すっかり出ることがあった。雪面は、穴あけ(ノイズの discard)で、マダラになった。
//   ここは、three.js に頼らない純粋な計算(Nodeで検証できる)。
// ======================================================================================================================
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export function smoothstep01(e0, e1, x) { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }

/** 見た目の被覆(0〜1): 積雪深から、滑らかに。0.35m で約63%・1.2m で約97%。深さと、同じ速さで、白くなる・消える。 */
export function snowCoverageFromDepth(depth) { return depth > 0 ? 1 - Math.exp(-depth / 0.35) : 0; }

/** 日照(0〜1): 夜は0。朝(5.5〜9.5時)に上がり、昼(9.5〜15時)は1、夕方(15〜19時)に下がる。 */
export function meltDaylight(hour) {
  const h = ((Number(hour) % 24) + 24) % 24;
  return smoothstep01(5.5, 9.5, h) * (1 - smoothstep01(15, 19, h));
}
export const MELT_NIGHT_FLOOR = 0.01; // 夜でも、ゼロにはしない(ごくわずか。夜の間に、すっかり溶けることは、無い)
export function meltDaylightFactor(hour) { return MELT_NIGHT_FLOOR + (1 - MELT_NIGHT_FLOOR) * meltDaylight(hour); }
/** 天気: 雨は、雪を溶かす。降雪中は、溶けない。 */
export function meltWeatherFactor(name) { return name === 'snow' ? 0 : name === 'rain' || name === 'storm' ? 1.6 : name === 'drizzle' ? 1.25 : 1; }
export const MELT_HOLD_SEC = 45, MELT_RAMP_SEC = 120;
/** 降雪が止んでから、すぐには溶け始めない(45秒は待ち、そこから120秒かけて、本来の速さへ)。 */
export function meltHoldFactor(secSinceSnow) { return smoothstep01(MELT_HOLD_SEC, MELT_HOLD_SEC + MELT_RAMP_SEC, secSinceSnow); }
/** 積雪が少ない時は、溶ける速さを、落とす(残りわずかな雪が、急に、消えない)。0.4m 以上は、そのまま。 */
export function meltTailFactor(depth) { return 0.35 + 0.65 * smoothstep01(0, 0.4, depth); }
/** 融雪の速さ(m/秒)。季節の融雪時間(積雪の最大深が、全部、溶けるまで)× 手動の季節の倍率(v1.160)× 昼夜 × 天気 × 降雪直後の待ち × 残りの少なさ。 */
export function snowMeltRate({ season, hour, weather, secSinceSnow, depth, maxDepth = 5, manual = false }) {
  const sec = snowMeltSeconds(season) ?? snowMeltSeconds('winter');
  return (maxDepth / sec) * manualMeltFactor(season, manual) * meltDaylightFactor(hour) * meltWeatherFactor(weather) * meltHoldFactor(secSinceSnow) * meltTailFactor(depth);
}
/** 降雪の強さ(0〜1)に応じた、積もる速さの割合(0〜1)。降り始めは、ゆっくり・強まるほど、速く(降り始めの瞬間に、切り替わらない)。 */
export function snowGainFactor(intensity) { return smoothstep01(0.08, 0.85, intensity); }

// ---- 雪面の、溶け方(後退する境界) ----
//   穴あけ(ランダムな discard)は、やめた。雪の厚み = 積雪深 × 在る度合い(presence)。
//   在る度合いは、場所ごとの「残りやすさ」(field: 高い所・日陰ほど大)と、積雪深から決まる。深さが、SNOW_FRONT_DEPTH 未満になると、
//   境界(雪線)が、残りにくい場所から、残りやすい場所へ、少しずつ、後退する。境界は、なだらかに薄くなる(板状の縁が、できない)。
export const SNOW_FRONT_DEPTH = 0.35;
export const SNOW_FRONT_FEATHER = 0.12;
export const SNOW_MIN_THICKNESS = 0.006; // これより薄い所は、描かない(地形と、同じ高さで、ちらつかない)
/** 境界の位置(0〜1): 深さが、SNOW_FRONT_DEPTH 以上なら 0(全面)。深さ 0 で 1(すべて消える)。 */
export function snowFrontCutoff(depth) { return 1 - smoothstep01(0, SNOW_FRONT_DEPTH, depth); }
/** 在る度合い(0〜1)。field は、その場所の、残りやすさ(0〜1)。 */
export function snowPresence(depth, field) { const c = snowFrontCutoff(depth), w = SNOW_FRONT_FEATHER, cp = c * (1 + w) - w; return smoothstep01(cp, cp + w, field); }
/** 雪の厚み(m)。 */
export function snowThickness(depth, field) { return depth * snowPresence(depth, field); }

function hash2(ix, iz) { let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function valueNoise(x, z) { // 滑らかな値ノイズ(0〜1)
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** その場所の、雪の残りやすさ(0〜1)。高い所ほど大・広い範囲(約45m)でゆるやかに変わる、ばらつきを加える。 */
export function snowMeltField(x, z, heightNorm) {
  const n = valueNoise(x * 0.022, z * 0.022) * 0.65 + valueNoise(x * 0.05 + 9.1, z * 0.05 - 3.7) * 0.35;
  const f = 0.55 * clamp01(heightNorm) + 0.45 * n;
  return clamp01((f - 0.12) / 0.76);
}
