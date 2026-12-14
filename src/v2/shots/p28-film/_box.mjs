// p28 拍片：片中「同一只盒子」= 节日大松（现成盒）+ 星挂大松树顶（礼物盒已挨着它 → 平安夜）+ 雪人旁一盏灯（N17 雪人被照暖）+ 钟声颂。
//   人格：佳音领唱人「小指挥」（WGOX，index 0）——box-search.mjs 定的位置；壳里按 stampNow() 再核一次。
import * as C from '../../data/codec3.js';
import { PRESETS } from '../../data/presets.js';
export const PINE = C.decodeBox3(PRESETS.find((p) => p.id === 'pine').code).box;
export const STAR = { kind: 'star', step: 5, r: 3.45, rq: 115, yaw: 0 };              // 和大松同坐标 = 挂在树顶
export const LAMP2 = { kind: 'lamp', step: 20, r: 3.75, rq: 125, yaw: 0.39 };          // 雪人（21 拍 r 4.14）旁边
export const BASE_PROPS = PINE.props.filter((p) => p.kind !== 'squirrel');
export const FULL_PROPS = [...BASE_PROPS, STAR, LAMP2];
export const LETTER = { to: '小满', text: '拧一下，听听我。', from: '阿树' };
export const PERSONA = { v: 2, index: 0 };
export const enc = (props, extra = {}) => C.encodeBox3({ ...PINE, props, song: 5, persona: null, ...extra });
export const FULL = enc(FULL_PROPS);
export const GIFT = enc(FULL_PROPS, { letter: LETTER, face: 9, persona: PERSONA });
export { C };
/** B1 / K3 的起点：同一块地，雪坡和池塘还没刷（雪、雪草、水 → 同高度的草） */
export const GREEN_GRID = (() => {
  const g = new Uint8Array(PINE.grid), GR = C.KINDS.indexOf('grass');
  for (let n = 0; n < g.length; n++) { const v = g[n]; if (v === C.OUT) continue; const k = C.KINDS[C.symKind(v)]; if (k === 'snow' || k === 'snowgrass' || k === 'water') g[n] = C.sym(GR, C.symLevel(v)); }
  return g;
})();
export const encGrid = (grid, props, extra = {}) => C.encodeBox3({ ...PINE, grid, props, song: 5, persona: null, ...extra });
/** 地面里雪 / 水格子的中心（世界坐标），给笔刷走位用 */
export function cellsOf(kinds) { const out = []; for (let j = 0; j < C.GRID; j++) for (let i = 0; i < C.GRID; i++) { const v = PINE.grid[j * C.GRID + i]; if (v !== C.OUT && kinds.includes(C.KINDS[C.symKind(v)])) out.push(C.cellCenter(i, j)); } return out; }
