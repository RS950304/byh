// 四种天气（评审汇总 4.4）：雪场与水面的布局、草与雪的颜色、灯与环境光、落雪与光点、盖子夜空、主角默认情绪。
// 下标与名字以 src/core/state.js 的 THEMES 为准；这里只放画面参数。颜色、数值都可以在两种天气之间插值（见 lerpLook）。
import * as THREE from 'three';

const c = (hex) => new THREE.Color(hex);
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

// —— 雪与水的布局：圆的并集，[半径, 角度(度，core 约定：从 +z 转向 +x), 圆半径]。转盘本地坐标 ——
// 圣诞雪夜：沿盘缘一圈花环，大瓣小瓣相间，瓣与瓣之间露出高草
const wreath = [];
for (let i = 0; i < 12; i++) {
  const a = i * 30 + 7;
  const k = [1, 0.86, 1.08, 0.92][i % 4];
  wreath.push([6.45, a, 0.94 * k], [6.80, a + 10, 0.52], [6.82, a + 17, 0.50], [6.80, a + 23, 0.55], [5.85, a + 4, 0.52 * k]);
  if (i % 4 === 0) wreath.push([5.1, a + 3, 0.5]);
}
wreath.push([3.25, 100, 0.5], [3.5, 111, 0.4], [3.2, 288, 0.52], [3.55, 277, 0.36]);

// 大雪：先铺满，再挖出斜穿盘面的一条草带（含舞台）和几处小草岛
const strip = [];
for (let i = -5; i <= 5; i++) {
  const s = i * 1.42, w = Math.sin(i * 1.3 + 0.6) * 0.55;
  const dir = THREE.MathUtils.degToRad(78);
  const x = Math.sin(dir) * s + Math.cos(dir) * w, z = Math.cos(dir) * s - Math.sin(dir) * w;
  strip.push([Math.hypot(x, z), THREE.MathUtils.radToDeg(Math.atan2(x, z)), i === 0 ? 2.35 : 1.95 + 0.4 * Math.sin(i * 2.1 + 1)]);
}

export const THEME_LOOKS = [
  // 0 圣诞雪夜：灯最暖最亮、雪沿盘缘一圈花环、大满月、雪下得最密
  {
    snow: { blobs: wreath }, water: [],
    mood: { expression: 'happy', pose: 'conduct' },
    lampLevel: 1.0, lampCol: c('#FFB04E'), ambLift: 0.05, ambTint: v3(1.02, 1.0, 1.02), litTint: v3(1.02, 1.0, 0.97),
    moonCol: c('#A9C6FF'), night: c('#1E3566'),
    gNT: c('#D2DE66'), gNB: c('#6DA956'), gNR: c('#24573F'), gFT: c('#549C78'), gFB: c('#31755C'), gFR: c('#164540'),
    soil: c('#1A4A42'), frostAll: 0,
    sTop: c('#D2DCF0'), sEdge: c('#A9BAE2'), sDeep: c('#7C93C8'), sLit: c('#FFF0D4'), sMid: c('#EAE6E6'),
    bgA: c('#223253'), bgB: c('#18243B'), bgC: c('#0F1828'),
    fall: 1.0, fallSize: 1.5, fallSpeed: 1.0, fallWind: 0.0, fallCol: c('#AFC0EC'),
    motes: 12, moteCol: c('#FFE08A'), moteSize: 1.0,
    cloud: 0.55, cloudCol: c('#5A6FA6'), starK: 1, lidWarm: 1,
  },
  // 1 融雪：天将亮，蜜桃色的光，只剩两小块雪，其余化成浅水
  {
    snow: { blobs: [[6.0, 58, 1.2], [5.3, 70, 0.95], [6.5, 43, 0.75], [6.3, 72, 0.8], [3.75, 214, 0.86], [4.35, 226, 0.7], [3.2, 222, 0.5]] },
    water: [[5.75, 128, 0.82], [5.3, 138, 0.62], [6.15, 119, 0.5], [6.05, 296, 0.86], [5.5, 287, 0.6], [5.8, 307, 0.5], [4.9, 352, 0.6], [5.2, 342, 0.42], [3.3, 78, 0.42], [2.9, 290, 0.4]],
    mood: { expression: 'happy', pose: 'tilt' },
    lampLevel: 0.92, lampCol: c('#FFA878'), ambLift: 0.16, ambTint: v3(1.10, 1.02, 1.0), litTint: v3(1.04, 0.99, 0.95),
    moonCol: c('#FFC6B8'), night: c('#46466F'),
    gNT: c('#E2E474'), gNB: c('#86BC55'), gNR: c('#336842'), gFT: c('#8CBE74'), gFB: c('#4E955E'), gFR: c('#235A4A'),
    soil: c('#3A4A3C'), frostAll: 0,
    sTop: c('#F1E6EA'), sEdge: c('#CBB9D6'), sDeep: c('#9C92C0'), sLit: c('#FFE3C6'), sMid: c('#F6E4DE'),
    bgA: c('#3F3C60'), bgB: c('#2A2C4A'), bgC: c('#181E36'),
    fall: 0, fallSize: 1, fallSpeed: 1, fallWind: 0, fallCol: c('#AFC0EC'),
    motes: 9, moteCol: c('#FFD2A0'), moteSize: 0.9,
    cloud: 0.5, cloudCol: c('#E79A96'), starK: 1, lidWarm: 0.4,
  },
  // 2 大雪：几乎全白，草只露出中间一条；冷的蓝白月光，灯暗三成；一颗很大的星
  {
    snow: { blobs: strip, inverse: true }, water: [],
    mood: { expression: 'surprised', pose: 'lookUp' },
    lampLevel: 0.7, lampCol: c('#FFC98C'), ambLift: 0.02, ambTint: v3(0.84, 0.96, 1.16), litTint: v3(0.98, 1.0, 1.02),
    moonCol: c('#C4DCFF'), night: c('#22406E'),
    gNT: c('#BBD694'), gNB: c('#5B9A74'), gNR: c('#1E4F50'), gFT: c('#5E9CA2'), gFB: c('#2C6572'), gFR: c('#143B4C'),
    soil: c('#1B4650'), frostAll: 0.34,
    sTop: c('#D3DFF2'), sEdge: c('#A3B9E2'), sDeep: c('#6F8CC2'), sLit: c('#FBEBD2'), sMid: c('#E4E9F3'),
    bgA: c('#1B3558'), bgB: c('#122640'), bgC: c('#0A172A'),
    fall: 0.4, fallSize: 1.5, fallSpeed: 0.7, fallWind: 0.5, fallCol: c('#CFE0FF'),
    motes: 4, moteCol: c('#CFE4FF'), moteSize: 0.8,
    cloud: 0.25, cloudCol: c('#4E7AA8'), starK: 1, lidWarm: 0.25,
  },
  // 3 春泉：全草加一条溪水；青绿，萤火三倍，银河斜贯
  {
    snow: { blobs: [] },
    water: [[4.6, 148, 1.15], [5.0, 134, 0.9], [4.2, 163, 0.8], [5.4, 122, 0.55], [6.0, 115, 0.5], [6.6, 110, 0.5], [7.1, 107, 0.55], [4.5, 178, 0.45], [5.1, 186, 0.4], [5.7, 190, 0.42], [6.3, 191, 0.45], [6.9, 189, 0.5]],
    mood: { expression: 'blissful', pose: 'sway' },
    lampLevel: 0.9, lampCol: c('#F3D878'), ambLift: 0.05, ambTint: v3(0.88, 1.08, 0.98), litTint: v3(0.98, 1.02, 0.94),
    moonCol: c('#A4F0DC'), night: c('#0F4A54'),
    gNT: c('#CFEA62'), gNB: c('#58B457'), gNR: c('#166048'), gFT: c('#3FB088'), gFB: c('#1D7A62'), gFR: c('#0C4643'),
    soil: c('#124A40'), frostAll: 0,
    sTop: c('#DCE4F4'), sEdge: c('#AFBFE6'), sDeep: c('#7C93C8'), sLit: c('#FFF0D4'), sMid: c('#E9E6EA'),
    bgA: c('#123C4A'), bgB: c('#0E2A38'), bgC: c('#0A1A26'),
    fall: 0, fallSize: 1, fallSpeed: 1, fallWind: 0, fallCol: c('#AFC0EC'),
    motes: 36, moteCol: c('#DCFF8C'), moteSize: 1.05,
    cloud: 0.15, cloudCol: c('#3E8C90'), starK: 1, lidWarm: 0.5,
  },
];

const KEYS = Object.keys(THEME_LOOKS[0]).filter((k) => typeof THEME_LOOKS[0][k] === 'number' || THEME_LOOKS[0][k].isColor || THEME_LOOKS[0][k].isVector3);

/** 可插值部分的一份副本 */
export function copyLook(src) {
  const o = {};
  for (const k of KEYS) o[k] = typeof src[k] === 'number' ? src[k] : src[k].clone();
  return o;
}
/** out = a 与 b 按 k 混合 */
export function lerpLook(out, a, b, k) {
  for (const key of KEYS) {
    if (typeof a[key] === 'number') out[key] = a[key] + (b[key] - a[key]) * k;
    else out[key].copy(a[key]).lerp(b[key], k);
  }
  return out;
}
