// 第三版盒子编码：48×48 粗网格（地面种类 + 高度级）+ 立件 + 速度 → base64url。纯函数，不依赖 three。
//
// 字节布局：
//   字节 0           版本号 3
//   位流（高位在前）  speed 2 | 立件数 6 | 标志 4（最高位 = 有扩展 HDR_FLAG_EXT；次高位 = 有立件大小 HDR_FLAG_SIZE；其余 2 位非 0 → UNKNOWN_VERSION）
//                    每件：种类 4 | 拍 step 5 | 半径 8（单位 R_Q）| 朝向 5（32 档）
//                    [有立件大小]（[resize·r12]）每件 1 位「调过」；调过的再跟 整体 5 | 宽 5 | 高 5（档号，见 contract.js PROP_SIZE）
//                      档号超范围、调过却三项都是 1×、有标志却一件都没调过 → INVALID_BOX（只认规范写法：再编码逐字节不变）
//                      没有一件调过大小就不写（标志 0、不占位）：老链接、没调过的盒子逐字节不变；老页面打开新链接 → UNKNOWN_VERSION
//                    [有扩展] 字段掩码 4：LOOK 0b1000、LETTER 0b0100、PERSONA 0b0010、SONG 0b0001（[melody] 四位都已认识）；掩码 = 0 → INVALID_BOX
//                      [LOOK]   礼盒款 3 | 钥匙柄 3 | 背景 2
//                      [LETTER] 称呼字节数 7 | 信字节数 9 | 落款字节数 7 | 三段 UTF-8（每字节 8 位）
//                      [PERSONA] 判定版本 3（1..7，0 不合法）| 型号 5（persona/types.json 的下标）   // [persona] 分享时盖的戳，见 docs/m2-contract-changes/persona.md
//                      [SONG]    歌号 4（1..15；0 → INVALID_BOX；> SONG_KNOWN → UNKNOWN_VERSION）| 编曲规则版本 3（1..7，0 → INVALID_BOX）| 续位 1（必须 0，否则 UNKNOWN_VERSION）   // [melody] 见 docs/m2-contract-changes/E-melody-link.md
//                    [有第二扩展]（[fb·F1] 头部 HDR_FLAG_EXT2 = 0b0010）字段掩码 4：FACE 0b1000、SEAL 0b0100（低 2 位保留 → UNKNOWN_VERSION；掩码 0 → INVALID_BOX）
//                      [FACE]   朝向 5 位（1..31；0 → INVALID_BOX：默认朝向不写）
//                      [SEAL]   图章 2 位（contract.js SEAL_STYLES 下标）；是 initial 时再跟 2 位候选字序号
//                      [HAND]   [gift·b5] 亲手痕迹 0b0010：每件立件 1 位（链接里立件的顺序），1 = 送的人亲手放的；全 0 不写（写了全 0 → INVALID_BOX）
//                      都是默认（朝向 0、没选图章）就不写：老链接逐字节不变；老页面打开带它的新链接 → UNKNOWN_VERSION
//                    补零到整字节
//   （外观是默认值、信为空时不写扩展：链接逐字节和 M1 一样。docs/m2-contract.md §9）
//   网格             区间编码（LZMA 式二元区间编码器）的输出，首字节恒为 0 已省去、末尾的 0 已裁掉
//   末尾 2 字节       CRC-16/CCITT-FALSE（覆盖前面全部字节）
//
// 网格：岛面 [-7, 7]² 分 48×48 格（每格 0.2917），只编格心落在 r < GRID_R 内的格子（其余视为岛外）。
//   每格符号 = 种类 × 3 + 高度级；种类 KINDS（含 snowgrass = 底下有草的雪：灌木、草缘要靠它），高度级 LEVELS。
//   逐行扫描，按「和左格相同？」「和上格相同？」两个二元判断（上下文 = 邻格之间是否相同）+ 5 位符号树（上下文 = 左格符号）编码，
//   大片同类地面每格只花零点几位。
//
// 解码永不抛异常：返回 { ok: true, box } 或 { ok: false, error: { code, message } }。

import {
  PROP_KINDS as KINDS_ALL, HDR_FLAG_EXT, HDR_FLAG_SIZE, HDR_FLAG_KNOWN, PROP_SIZE, EXT_FIELD, EXT_FIELD_KNOWN, EXT_BITS,   // [resize·r12] HDR_FLAG_SIZE、PROP_SIZE
  SONG_KNOWN, SONG_ARR_V,   // [melody]
  HDR_FLAG_EXT2, EXT2_FIELD, EXT2_FIELD_KNOWN, EXT2_BITS, FACE_STEPS, SEAL_STYLES,   // [fb·F1] 朝向、图章
  LOOK_STYLES, LOOK_HANDLES, LOOK_BGS, LOOK_DEFAULT,
} from '../contract.js';
import { CHAR_TABLE, CHAR_INDEX, CHAR_ESC, CHAR_BITS } from './chartable.js';   // [fb·p2b] v4 信的常用字表

export const CODEC3_VERSION = 3;
// [fb·p2b] 链接 v4（玩家反馈：链接太长）：布局和 v3 一字不差，只换两处编码 ——
//   ① 信：每个字 12 位定长码（data/chartable.js 写死的常用字表），表外的字 = 转义码 4095 + 21 位码点；三段长度按「字（码点）」计，位宽照旧 7 / 9 / 7。
//      截断规则照旧按 UTF-8 字节（LETTER_MAX），所以 v3 能装下的信 v4 一定装得下。
//   ② 网格：更强的上下文（见 newModel）。
//   新编码一律写 v4；解码 v3 / v4 都认。解码出来的 box 带 codecV（3 | 4），原样再编码就还是原来那一版（老链接逐字节不变）；
//   新拼的 box 没有 codecV = 写 v4。
export const CODEC_VERSION = 4;
export const CODEC_VERSIONS = Object.freeze([3, 4]);
export const GRID = 48;
export const GRID_EXT = 7.0;                    // 网格半边长
export const CELL = (2 * GRID_EXT) / GRID;      // 0.2917
export const GRID_R = 7.2;                      // 格心半径 < 这个值的格子才编码
export const KINDS = ['none', 'grass', 'snow', 'water', 'flower', 'path', 'snowgrass'];   // snowgrass = 雪（底下有草），对外算雪
export const LEVELS = ['flat', 'terrace', 'dig'];
export const NSYM = KINDS.length * LEVELS.length; // 21
export const OUT = 255;                          // 岛外格
export const PROP_KINDS = KINDS_ALL;   // 编号即位置（contract.js，只许往后追加）；种类号 ≥ 长度 → UNKNOWN_VERSION
export const STEPS = 32;
export const R_Q = 0.03;                         // 半径量化（放下时就按它吸附，编解码无损）
export const YAW_N = 32;
export const MAX_PROPS = 36;

// —— [resize·r12] 立件大小的档（contract.js PROP_SIZE）：值 = (min×100 + 4·档号) / 100，1× 恰好是档 10 ——
export const SIZE_AXES = ['s', 'w', 'h'];
const SZ100 = { s: Math.round(PROP_SIZE.s[0] * 100), w: Math.round(PROP_SIZE.w[0] * 100), h: Math.round(PROP_SIZE.h[0] * 100) };
const SZ_STEP100 = Math.round(PROP_SIZE.step * 100);
/** 每项的档数上限（含）：整体 30，宽 / 高 25 */
export const SIZE_TOP = Object.freeze({ s: Math.round((PROP_SIZE.s[1] - PROP_SIZE.s[0]) / PROP_SIZE.step), w: Math.round((PROP_SIZE.w[1] - PROP_SIZE.w[0]) / PROP_SIZE.step), h: Math.round((PROP_SIZE.h[1] - PROP_SIZE.h[0]) / PROP_SIZE.step) });
/** 1× 的档号（三项都是 10） */
export const SIZE_ONE = Object.freeze({ s: (100 - SZ100.s) / SZ_STEP100, w: (100 - SZ100.w) / SZ_STEP100, h: (100 - SZ100.h) / SZ_STEP100 });
/** 值 → 档号（四舍五入、夹到范围内；不是数 = 1×） */
export const sizeLevel = (axis, v) => (Number.isFinite(+v) ? Math.max(0, Math.min(SIZE_TOP[axis], Math.round((+v * 100 - SZ100[axis]) / SZ_STEP100))) : SIZE_ONE[axis]);
/** 档号 → 值（最接近的双精度十进制，1× 正好是 1） */
export const sizeValue = (axis, i) => (SZ100[axis] + SZ_STEP100 * i) / 100;
/** 量化成档上的值；{ s, w, h } 缺项 = 1 */
export const quantSize = (sz) => ({ s: sizeValue('s', sizeLevel('s', sz?.s ?? 1)), w: sizeValue('w', sizeLevel('w', sz?.w ?? 1)), h: sizeValue('h', sizeLevel('h', sz?.h ?? 1)) });
const sizeLevels = (sz) => (sz ? { s: sizeLevel('s', sz.s ?? 1), w: sizeLevel('w', sz.w ?? 1), h: sizeLevel('h', sz.h ?? 1) } : null);
const isOneLv = (L) => !L || (L.s === SIZE_ONE.s && L.w === SIZE_ONE.w && L.h === SIZE_ONE.h);

export const sym = (kind, level) => kind * 3 + level;
export const symKind = (s) => (s / 3) | 0;
export const symLevel = (s) => s % 3;

/** 第 (i, j) 格的格心 */
export const cellCenter = (i, j) => [-GRID_EXT + (i + 0.5) * CELL, -GRID_EXT + (j + 0.5) * CELL];
const INSIDE = (() => {
  const m = new Uint8Array(GRID * GRID);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const [x, z] = cellCenter(i, j); m[j * GRID + i] = Math.hypot(x, z) < GRID_R ? 1 : 0; }
  return m;
})();
export const inside = (i, j) => i >= 0 && j >= 0 && i < GRID && j < GRID && INSIDE[j * GRID + i] === 1;
export const INSIDE_COUNT = INSIDE.reduce((a, b) => a + b, 0);

// —— base64url / CRC（与 v1 src/core/codec.js 同法） ——
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const REV = new Map([...ALPHA].map((c, i) => [c, i]));
export function bytesToBase64url(bytes) {
  let s = '', i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    s += ALPHA[n >> 18] + ALPHA[(n >> 12) & 63] + ALPHA[(n >> 6) & 63] + ALPHA[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) { const n = bytes[i] << 16; s += ALPHA[n >> 18] + ALPHA[(n >> 12) & 63]; }
  else if (rest === 2) { const n = (bytes[i] << 16) | (bytes[i + 1] << 8); s += ALPHA[n >> 18] + ALPHA[(n >> 12) & 63] + ALPHA[(n >> 6) & 63]; }
  return s;
}
export function base64urlToBytes(s) {
  if (s.length % 4 === 1) return null;
  const out = [];
  let buf = 0, bits = 0;
  for (const c of s) {
    const v = REV.get(c);
    if (v === undefined) return null;
    buf = ((buf << 6) | v) & 0xffffff; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 0xff); }
  }
  if (bits > 0 && (buf & ((1 << bits) - 1)) !== 0) return null;
  return Uint8Array.from(out);
}
export function crc16(bytes, end = bytes.length) {
  let c = 0xffff;
  for (let i = 0; i < end; i++) {
    c ^= bytes[i] << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c;
}

// —— 位流 ——
class BitWriter {
  constructor() { this.bytes = []; this.cur = 0; this.n = 0; }
  write(v, bits) { for (let i = bits - 1; i >= 0; i--) { this.cur = (this.cur << 1) | ((v >> i) & 1); if (++this.n === 8) { this.bytes.push(this.cur); this.cur = 0; this.n = 0; } } }
  finish() { if (this.n > 0) { this.bytes.push(this.cur << (8 - this.n)); this.cur = 0; this.n = 0; } return this.bytes; }
}
class BitReader {
  constructor(b, start, end) { this.b = b; this.pos = start * 8; this.end = end * 8; }
  read(bits) {
    if (this.pos + bits > this.end) throw new DecodeError('TRUNCATED');
    let v = 0;
    for (let i = 0; i < bits; i++) { const p = this.pos++; v = (v << 1) | ((this.b[p >> 3] >> (7 - (p & 7))) & 1); }
    return v;
  }
}
class DecodeError extends Error { constructor(code, detail) { super(code); this.code = code; this.detail = detail; } }

// —— 二元区间编码器（LZMA 式：11 位概率，带进位缓存） ——
const PBITS = 11, PONE = 1 << PBITS, PSHIFT = 4, TOP = 1 << 24;
class RangeEncoder {
  constructor() { this.low = 0; this.range = 0xffffffff; this.cache = 0; this.cacheSize = 1; this.out = []; }
  bit(P, i, b) {
    const p = P[i], bound = (this.range >>> PBITS) * p;
    if (!b) { this.range = bound; P[i] = p + ((PONE - p) >> PSHIFT); }
    else { this.low += bound; this.range -= bound; P[i] = p - (p >> PSHIFT); }
    while (this.range < TOP) { this.range = (this.range * 256) >>> 0; this.shiftLow(); }
  }
  shiftLow() {
    if (this.low < 0xff000000 || this.low >= 0x100000000) {
      const carry = this.low >= 0x100000000 ? 1 : 0;
      let t = this.cache;
      do { this.out.push((t + carry) & 0xff); t = 0xff; } while (--this.cacheSize !== 0);
      this.cache = (this.low >>> 24) & 0xff;
    }
    this.cacheSize++;
    this.low = (this.low & 0x00ffffff) * 256;
  }
  finish() { for (let k = 0; k < 5; k++) this.shiftLow(); return this.out; }
}
class RangeDecoder {
  constructor(bytes, start, end) {
    this.b = bytes; this.p = start; this.end = end; this.range = 0xffffffff; this.code = 0;
    for (let k = 0; k < 4; k++) this.code = ((this.code * 256) + this.next()) >>> 0;   // 省掉的首字节 0 不必读
  }
  next() { return this.p < this.end ? this.b[this.p++] : 0; }
  bit(P, i) {
    const p = P[i], bound = (this.range >>> PBITS) * p;
    let b;
    if (this.code < bound) { this.range = bound; P[i] = p + ((PONE - p) >> PSHIFT); b = 0; }
    else { this.code -= bound; this.range -= bound; P[i] = p - (p >> PSHIFT); b = 1; }
    while (this.range < TOP) { this.range = (this.range * 256) >>> 0; this.code = ((this.code * 256) + this.next()) >>> 0; }
    return b;
  }
}

/** 编解码共用的上下文模型：对每格依次回调 visit(i, j, L, U, UL, UR, LL, UU)，返回该格符号 */
function scanGrid(visit) {
  const g = new Uint8Array(GRID * GRID).fill(OUT);
  const at = (i, j) => (inside(i, j) ? g[j * GRID + i] : OUT);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    if (!inside(i, j)) continue;
    g[j * GRID + i] = visit(i, j, at(i - 1, j), at(i, j - 1), at(i - 1, j - 1), at(i + 1, j - 1), at(i - 2, j), at(i, j - 2));
  }
  return g;
}
// v3：「同左？」上下文 3 位、「同上？」2 位、符号树上下文 = 左格。
// [fb·p2b] v4：「同左？」多看 LL / UU 两格（5 位）；「同上？」多看右上是不是岛外（3 位）；再问一次「同右上？」；符号树上下文 = (左, 上) 一对。
//   25 个样例盒网格合计省约 6%（p7-feedback/share/grid-model.mjs 的 V1 实测；p9-phase2b/link-len-v4.mjs 复核实际字节）。
const newModel = (v) => ({
  A: new Uint16Array(v >= 4 ? 32 : 8).fill(PONE >> 1),
  B: new Uint16Array(v >= 4 ? 8 : 4).fill(PONE >> 1),
  C: new Uint16Array(1).fill(PONE >> 1),
  T: new Uint16Array(v >= 4 ? 32 * 32 * 32 : 32 * 32).fill(PONE >> 1),
});
const ctxA = (L, U, UL, UR) => (L === U ? 1 : 0) + (L === UL ? 2 : 0) + (U === UR ? 4 : 0);
const ctxB = (L, U, UL, UR) => (U === UR ? 1 : 0) + (U === UL ? 2 : 0);
const ctxA4 = (L, U, UL, UR, LL, UU) => ctxA(L, U, UL, UR) + (L === LL ? 8 : 0) + (U === UU ? 16 : 0);
const ctxB4 = (L, U, UL, UR) => ctxB(L, U, UL, UR) + (UR === OUT ? 4 : 0);
const treeBase = (v, L, U) => (v >= 4 ? ((L === OUT ? 31 : L) * 32 + (U === OUT ? 31 : U)) : (L === OUT ? 31 : L)) * 32;

function encodeGrid(grid, v = CODEC_VERSION) {
  const rc = new RangeEncoder(), M = newModel(v);
  scanGrid((i, j, L, U, UL, UR, LL, UU) => {
    const s = grid[j * GRID + i];
    if (L !== OUT) { const same = s === L; rc.bit(M.A, v >= 4 ? ctxA4(L, U, UL, UR, LL, UU) : ctxA(L, U, UL, UR), same ? 1 : 0); if (same) return s; }
    if (U !== OUT && U !== L) { const same = s === U; rc.bit(M.B, v >= 4 ? ctxB4(L, U, UL, UR) : ctxB(L, U, UL, UR), same ? 1 : 0); if (same) return s; }
    if (v >= 4 && UR !== OUT && UR !== L && UR !== U) { const same = s === UR; rc.bit(M.C, 0, same ? 1 : 0); if (same) return s; }
    const base = treeBase(v, L, U);
    let node = 1;
    for (let k = 4; k >= 0; k--) { const b = (s >> k) & 1; rc.bit(M.T, base + node, b); node = (node << 1) | b; }
    return s;
  });
  const out = rc.finish();
  out.shift();                                   // 首字节恒为 0
  while (out.length && out[out.length - 1] === 0) out.pop();   // 解码器读过头补 0
  return out;
}
function decodeGrid(bytes, start, end, v = CODEC_VERSION) {
  const rc = new RangeDecoder(bytes, start, end), M = newModel(v);
  return scanGrid((i, j, L, U, UL, UR, LL, UU) => {
    if (L !== OUT && rc.bit(M.A, v >= 4 ? ctxA4(L, U, UL, UR, LL, UU) : ctxA(L, U, UL, UR))) return L;
    if (U !== OUT && U !== L && rc.bit(M.B, v >= 4 ? ctxB4(L, U, UL, UR) : ctxB(L, U, UL, UR))) return U;
    if (v >= 4 && UR !== OUT && UR !== L && UR !== U && rc.bit(M.C, 0)) return UR;
    const base = treeBase(v, L, U);
    let node = 1;
    for (let k = 0; k < 5; k++) node = (node << 1) | rc.bit(M.T, base + node);
    const s = node - 32;
    if (s >= NSYM) throw new DecodeError('INVALID_BOX', `网格符号 ${s}`);
    return s;
  });
}

// —— 扩展块：外观、信 ——
/** 信三段的字节上限（7 / 9 / 7 位长度） */
export const LETTER_MAX = Object.freeze({ to: (1 << EXT_BITS.toLen) - 1, text: (1 << EXT_BITS.textLen) - 1, from: (1 << EXT_BITS.fromLen) - 1 });
const enc = new TextEncoder();
const dec8 = new TextDecoder();
/** 字符串 → UTF-8，超出 max 字节就在字符边界截断 */
export function utf8Truncate(str, max) {
  const b = enc.encode(String(str ?? ''));
  if (b.length <= max) return b;
  let cut = max;
  while (cut > 0 && (b[cut] & 0xc0) === 0x80) cut--;   // b[cut] 是续字节 → 往回退到首字节
  return b.subarray(0, cut);
}
/** 信截断到能进链接的样子（G 的输入框可以拿它显示剩余字数） */
export function clampLetter(letter) {
  if (!letter) return null;
  const dec = new TextDecoder();
  return { to: dec.decode(utf8Truncate(letter.to, LETTER_MAX.to)), text: dec.decode(utf8Truncate(letter.text, LETTER_MAX.text)), from: dec.decode(utf8Truncate(letter.from, LETTER_MAX.from)) };
}
/** [persona] 人格戳 { v: 1..7, index: 0..31 }；不合法（或 null）= 不写 */
const personaStamp = (p) => (p && Number.isInteger(p.v) && p.v >= 1 && p.v < 1 << EXT_BITS.personaV && Number.isInteger(p.index) && p.index >= 0 && p.index < 1 << EXT_BITS.personaType ? { v: p.v, index: p.index } : null);
/** [melody] 歌号 { song: 1..SONG_KNOWN, songV?: 1..7 }；song 为 null / 不合法 = 不写（示范盒、老链接逐字节不变） */
const songField = (b) => (Number.isInteger(b.song) && b.song >= 1 && b.song <= SONG_KNOWN
  ? { id: b.song, v: Number.isInteger(b.songV) && b.songV >= 1 && b.songV < 1 << EXT_BITS.songV ? b.songV : SONG_ARR_V } : null);
/** [fb·F1] 朝向：整数 0..31（取模）；0 / 不合法 = 默认（不写） */
const faceField = (f) => (Number.isFinite(+f) ? ((Math.round(+f) % FACE_STEPS) + FACE_STEPS) % FACE_STEPS : 0);
/** [fb·F1] 图章 { style, idx? }：style 不认识 / 没给 = 不写；initial 才有 idx（0..3，缺省 0） */
const sealField = (sl) => {
  if (!sl || typeof sl !== 'object') return null;
  const k = SEAL_STYLES.indexOf(sl.style);
  if (k < 0) return null;
  const idx = sl.style === 'initial' ? Math.max(0, Math.min((1 << EXT2_BITS.sealIdx) - 1, Math.round(+sl.idx) || 0)) : null;
  return { k, idx };
};
const isDefaultLook = (lk) => !lk || ((lk.style | 0) === LOOK_DEFAULT.style && (lk.handle | 0) === LOOK_DEFAULT.handle && (lk.bg | 0) === LOOK_DEFAULT.bg);
const fieldBits = (v, bits) => { const n = v | 0; if (n < 0 || n >= 1 << bits) throw new Error(`encodeBox3: 外观值 ${v} 超出 ${bits} 位`); return n; };

const MESSAGES = {
  EMPTY: '链接里没有盒子数据',
  BAD_BASE64: '链接里有无法识别的字符，可能被截断或改动过',
  UNKNOWN_VERSION: '这个盒子不是新版八音盒的（或来自更新的版本）',
  TRUNCATED: '盒子数据不完整，链接可能被截断了',
  CHECKSUM: '盒子数据校验失败，链接可能被截断或改动过',
  INVALID_BOX: '盒子数据不合法',
};

/**
 * box = { grid: Uint8Array(48*48)（岛外格任意，内部格 0..20）, props: [{ kind, step, r | rq, yaw, size? }], speed: 0|1|2,
 *         look?: { style, handle, bg }（下标，默认全 0）, letter?: { to, text, from }（UTF-8 超长按字符边界截断）,
 *         persona?: { v, index }（[persona] 人格戳；不给 = 不写）, song?: 1..6 | null, songV?: 1..7（[melody] 歌号；null / 不给 = 不写）,
 *         face?: 0..31（[fb·F1] 朝向；0 / 不给 = 不写）, seal?: { style: 'star'|'pine'|'snow'|'initial', idx?: 0..3 } | null（[fb·F1] 图章；不给 = 不写） }
 * r 会按 R_Q 取整（给了整数 rq 就直接用）、yaw 按 32 档取整。
 * [resize·r12] size = { s, w, h }（缺 / 全 1× = 没调过）：按 0.04 一档取整、夹到范围内。解码时只有调过的那件带 size（值在档上），其余不带这个键。
 * [gift·b5] hand = true：送的人亲手放的那件（第二扩展块 HAND）。解码时只有亲手放的那几件带 hand: true，其余（和老链接）不带这个键。
 * 解码：{ ok: true, box: { grid, props: [{ kind, step, r, rq, yaw, size? }], speed, look, letter | null, persona | null, song | null, songV | null }, warn: null | 'LOOK_UNKNOWN' }
 */
export function encodeBox3(box) {
  const V = box.codecV === 3 ? 3 : CODEC_VERSION;    // [fb·p2b] 解码出来的老链接原样回 v3；其余写 v4
  const props = box.props.slice(0, MAX_PROPS);
  const look = isDefaultLook(box.look) ? null : box.look;
  let letter = null;
  if (box.letter) {
    const L = { to: utf8Truncate(box.letter.to, LETTER_MAX.to), text: utf8Truncate(box.letter.text, LETTER_MAX.text), from: utf8Truncate(box.letter.from, LETTER_MAX.from) };
    if (L.to.length || L.text.length || L.from.length) letter = L;
  }
  const persona = personaStamp(box.persona);   // [persona] 没给就不写：已有的链接逐字节不变
  const song = songField(box);                 // [melody] 没选歌（null）就不写
  const mask = (look ? EXT_FIELD.LOOK : 0) | (letter ? EXT_FIELD.LETTER : 0) | (persona ? EXT_FIELD.PERSONA : 0) | (song ? EXT_FIELD.SONG : 0);
  const lv = props.map((p) => sizeLevels(p.size));             // [resize·r12] 立件大小的档号（null = 没调过）
  const sized = lv.some((L) => !isOneLv(L));
  const face = faceField(box.face), seal = sealField(box.seal);   // [fb·F1]
  const hand = props.some((p) => p.hand) ? props.map((p) => (p.hand ? 1 : 0)) : null;   // [gift·b5] 亲手痕迹：一件都没有 = 不写
  const mask2 = (face ? EXT2_FIELD.FACE : 0) | (seal ? EXT2_FIELD.SEAL : 0) | (hand ? EXT2_FIELD.HAND : 0);
  const w = new BitWriter();
  w.write(V, 8);
  w.write(box.speed & 3, 2);
  w.write(props.length, 6);
  w.write((mask ? HDR_FLAG_EXT : 0) | (sized ? HDR_FLAG_SIZE : 0) | (mask2 ? HDR_FLAG_EXT2 : 0), 4);
  for (const p of props) {
    const k = PROP_KINDS.indexOf(p.kind);
    if (k < 0) throw new Error(`encodeBox3: 未知立件 ${p.kind}`);
    w.write(k, 4);
    w.write(((p.step % STEPS) + STEPS) % STEPS, 5);
    w.write(Math.max(0, Math.min(255, Number.isInteger(p.rq) ? p.rq : Math.round(p.r / R_Q))), 8);
    w.write(((Math.round(((p.yaw ?? 0) / (2 * Math.PI)) * YAW_N) % YAW_N) + YAW_N) % YAW_N, 5);
  }
  if (sized) for (const L of lv) {                             // [resize·r12] 立件大小块
    if (isOneLv(L)) { w.write(0, 1); continue; }
    w.write(1, 1);
    for (const a of SIZE_AXES) w.write(L[a], PROP_SIZE.bits);
  }
  if (mask) {
    w.write(mask, EXT_BITS.mask);
    if (look) {
      w.write(fieldBits(look.style, EXT_BITS.style), EXT_BITS.style);
      w.write(fieldBits(look.handle, EXT_BITS.handle), EXT_BITS.handle);
      const bg = look.bg | 0, BG_ESC = (1 << EXT_BITS.bg) - 1;   // [fb·p3] 0–2 直接写；≥ 3 写扩展位 3 + 再 2 位
      if (bg < BG_ESC) w.write(fieldBits(bg, EXT_BITS.bg), EXT_BITS.bg);
      else { w.write(BG_ESC, EXT_BITS.bg); w.write(fieldBits(bg - BG_ESC, EXT_BITS.bgMore), EXT_BITS.bgMore); }
    }
    if (letter && V >= 4) {                                     // [fb·p2b] v4：按字（码点）计长度，每字 12 位，表外转义
      const parts = [letter.to, letter.text, letter.from].map((b) => [...dec8.decode(b)]);
      w.write(parts[0].length, EXT_BITS.toLen);
      w.write(parts[1].length, EXT_BITS.textLen);
      w.write(parts[2].length, EXT_BITS.fromLen);
      for (const part of parts) for (const ch of part) {
        const i = CHAR_INDEX.get(ch);
        if (i !== undefined) w.write(i, CHAR_BITS);
        else { w.write(CHAR_ESC, CHAR_BITS); w.write(ch.codePointAt(0), 21); }
      }
    } else if (letter) {
      w.write(letter.to.length, EXT_BITS.toLen);
      w.write(letter.text.length, EXT_BITS.textLen);
      w.write(letter.from.length, EXT_BITS.fromLen);
      for (const part of [letter.to, letter.text, letter.from]) for (const b of part) w.write(b, 8);
    }
    if (persona) { w.write(persona.v, EXT_BITS.personaV); w.write(persona.index, EXT_BITS.personaType); }   // [persona]
    if (song) { w.write(song.id, EXT_BITS.song); w.write(song.v, EXT_BITS.songV); w.write(0, EXT_BITS.songMore); }   // [melody]
  }
  if (mask2) {                                                 // [fb·F1] 第二扩展块
    w.write(mask2, EXT2_BITS.mask);
    if (face) w.write(face, EXT2_BITS.face);
    if (seal) { w.write(seal.k, EXT2_BITS.sealStyle); if (seal.idx != null) w.write(seal.idx, EXT2_BITS.sealIdx); }
    if (hand) for (const b of hand) w.write(b, 1);             // [gift·b5]
  }
  const bytes = w.finish();
  for (let n = 0; n < GRID * GRID; n++) if (INSIDE[n] && !(box.grid[n] < NSYM)) throw new Error(`encodeBox3: 网格第 ${n} 格符号 ${box.grid[n]}`);
  for (const b of encodeGrid(box.grid, V)) bytes.push(b);
  const c = crc16(bytes);
  bytes.push(c >> 8, c & 0xff);
  return bytesToBase64url(bytes);
}

export function decodeBox3(input) {
  try {
    if (typeof input !== 'string') throw new DecodeError('EMPTY');
    const s = input.trim().replace(/^#/, '');
    if (!s) throw new DecodeError('EMPTY');
    const bytes = base64urlToBytes(s);
    if (!bytes) throw new DecodeError('BAD_BASE64');
    if (bytes.length < 1) throw new DecodeError('TRUNCATED');
    const V = bytes[0];
    if (!CODEC_VERSIONS.includes(V)) throw new DecodeError('UNKNOWN_VERSION', `版本 ${bytes[0]}`);   // [fb·p2b] v3 / v4
    if (bytes.length < 4) throw new DecodeError('TRUNCATED');
    const body = bytes.length - 2;
    if (crc16(bytes, body) !== ((bytes[body] << 8) | bytes[body + 1])) throw new DecodeError('CHECKSUM');
    const r = new BitReader(bytes, 1, body);
    const speed = r.read(2);
    if (speed > 2) throw new DecodeError('INVALID_BOX', `速度 ${speed}`);
    const n = r.read(6);
    if (n > MAX_PROPS) throw new DecodeError('INVALID_BOX', `立件数 ${n}`);
    const flags = r.read(4);
    if (flags & ~HDR_FLAG_KNOWN) throw new DecodeError('UNKNOWN_VERSION', `标志位 ${flags.toString(2).padStart(4, '0')}`);
    const props = [];
    for (let k = 0; k < n; k++) {
      const ki = r.read(4);
      const kind = PROP_KINDS[ki];
      if (!kind) throw new DecodeError('UNKNOWN_VERSION', `立件种类 ${ki}`);
      const step = r.read(5), rq = r.read(8);
      props.push({ kind, step, r: rq * R_Q, rq, yaw: (r.read(5) / YAW_N) * 2 * Math.PI });
    }
    if (flags & HDR_FLAG_SIZE) {                       // [resize·r12] 立件大小块：只认规范写法
      let any = false;
      for (const p of props) {
        if (!r.read(1)) continue;
        const L = {};
        for (const a of SIZE_AXES) { L[a] = r.read(PROP_SIZE.bits); if (L[a] > SIZE_TOP[a]) throw new DecodeError('INVALID_BOX', `立件大小档 ${a}=${L[a]}`); }
        if (isOneLv(L)) throw new DecodeError('INVALID_BOX', '立件大小三项都是 1×');
        p.size = { s: sizeValue('s', L.s), w: sizeValue('w', L.w), h: sizeValue('h', L.h) };
        any = true;
      }
      if (!any) throw new DecodeError('INVALID_BOX', '立件大小块是空的');
    }
    let look = { ...LOOK_DEFAULT }, letter = null, persona = null, song = null, songV = null, warn = null;   // [melody] song / songV
    if (flags & HDR_FLAG_EXT) {
      const mask = r.read(EXT_BITS.mask);
      if (mask & ~EXT_FIELD_KNOWN) throw new DecodeError('UNKNOWN_VERSION', `扩展字段 ${mask.toString(2).padStart(4, '0')}`);
      if (mask === 0) throw new DecodeError('INVALID_BOX', '扩展块是空的');
      if (mask & EXT_FIELD.LOOK) {
        const style = r.read(EXT_BITS.style), handle = r.read(EXT_BITS.handle);
        let bg = r.read(EXT_BITS.bg);
        if (bg === (1 << EXT_BITS.bg) - 1) bg += r.read(EXT_BITS.bgMore);   // [fb·p3] 扩展位
        // 不认识的外观值（以后的新款）：解码照常，按默认外观显示，提示一句
        if (style >= LOOK_STYLES.length || handle >= LOOK_HANDLES.length || bg >= LOOK_BGS.length) warn = 'LOOK_UNKNOWN';
        look = {
          style: style < LOOK_STYLES.length ? style : LOOK_DEFAULT.style,
          handle: handle < LOOK_HANDLES.length ? handle : LOOK_DEFAULT.handle,
          bg: bg < LOOK_BGS.length ? bg : LOOK_DEFAULT.bg,
        };
      }
      if ((mask & EXT_FIELD.LETTER) && V >= 4) {          // [fb·p2b] v4：12 位字表 + 转义
        const lens = [r.read(EXT_BITS.toLen), r.read(EXT_BITS.textLen), r.read(EXT_BITS.fromLen)];
        const parts = lens.map((len) => {
          let out = '';
          for (let i = 0; i < len; i++) {
            const c = r.read(CHAR_BITS);
            if (c === CHAR_ESC) {
              const cp = r.read(21);
              if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) throw new DecodeError('INVALID_BOX', `信里的码点 ${cp}`);
              const ch = String.fromCodePoint(cp);
              if (CHAR_INDEX.has(ch)) throw new DecodeError('INVALID_BOX', '表里有的字不该转义');   // 只认规范写法：再编码逐字节不变
              out += ch;
            } else if (c >= CHAR_TABLE.length) throw new DecodeError('UNKNOWN_VERSION', `信里的字码 ${c}`);   // 以后追加的字
            else out += CHAR_TABLE[c];
          }
          return out;
        });
        letter = { to: parts[0], text: parts[1], from: parts[2] };
        const over = ['to', 'text', 'from'].find((k) => enc.encode(letter[k]).length > LETTER_MAX[k]);
        if (over) throw new DecodeError('INVALID_BOX', `信的${over}超长`);
      } else if (mask & EXT_FIELD.LETTER) {
        const lens = [r.read(EXT_BITS.toLen), r.read(EXT_BITS.textLen), r.read(EXT_BITS.fromLen)];
        const dec = new TextDecoder('utf-8', { fatal: true });
        const parts = lens.map((len) => { const b = new Uint8Array(len); for (let i = 0; i < len; i++) b[i] = r.read(8); return b; });
        try { letter = { to: dec.decode(parts[0]), text: dec.decode(parts[1]), from: dec.decode(parts[2]) }; }
        catch (e) { throw new DecodeError('INVALID_BOX', '信不是合法的 UTF-8'); }
      }
      if (mask & EXT_FIELD.PERSONA) {   // [persona]
        const v = r.read(EXT_BITS.personaV), index = r.read(EXT_BITS.personaType);
        if (v === 0) throw new DecodeError('INVALID_BOX', '人格戳版本 0');
        persona = { v, index };
      }
      if (mask & EXT_FIELD.SONG) {   // [melody]
        const id = r.read(EXT_BITS.song), v = r.read(EXT_BITS.songV), more = r.read(EXT_BITS.songMore);
        if (id === 0) throw new DecodeError('INVALID_BOX', '歌号 0');
        if (v === 0) throw new DecodeError('INVALID_BOX', '编曲规则版本 0');
        if (more) throw new DecodeError('UNKNOWN_VERSION', '歌号字段后还有续位');
        if (id > SONG_KNOWN) throw new DecodeError('UNKNOWN_VERSION', `歌号 ${id}`);
        song = id; songV = v;
      }
    }
    let face = 0, seal = null;                          // [fb·F1]
    if (flags & HDR_FLAG_EXT2) {
      const m2 = r.read(EXT2_BITS.mask);
      if (m2 & ~EXT2_FIELD_KNOWN) throw new DecodeError('UNKNOWN_VERSION', `第二扩展字段 ${m2.toString(2).padStart(4, '0')}`);
      if (m2 === 0) throw new DecodeError('INVALID_BOX', '第二扩展块是空的');
      if (m2 & EXT2_FIELD.FACE) { face = r.read(EXT2_BITS.face); if (face === 0) throw new DecodeError('INVALID_BOX', '朝向 0 不该写'); }
      if (m2 & EXT2_FIELD.SEAL) {
        const style = SEAL_STYLES[r.read(EXT2_BITS.sealStyle)];
        seal = style === 'initial' ? { style, idx: r.read(EXT2_BITS.sealIdx) } : { style };
      }
      if (m2 & EXT2_FIELD.HAND) {                       // [gift·b5] 亲手痕迹：只有亲手放的那几件带 hand: true（同 size）
        let any = false;
        for (const p of props) if (r.read(1)) { p.hand = true; any = true; }
        if (!any) throw new DecodeError('INVALID_BOX', '亲手痕迹一件都没有');
      }
    }
    const gStart = Math.ceil(r.pos / 8);
    const grid = decodeGrid(bytes, gStart, body, V);
    return { ok: true, box: { grid, props, speed, look, letter, persona, song, songV, face, seal, codecV: V }, warn };   // [fb·F1] face（0 = 默认）、seal（null = 老规则）   // [fb·p2b] codecV：原样再编码回同一版   // [melody] song、songV
  } catch (e) {
    if (e instanceof DecodeError) return { ok: false, error: { code: e.code, message: e.detail ? `${MESSAGES[e.code]}（${e.detail}）` : MESSAGES[e.code] } };
    return { ok: false, error: { code: 'INVALID_BOX', message: `${MESSAGES.INVALID_BOX}（${String(e && e.message)}）` } };
  }
}
