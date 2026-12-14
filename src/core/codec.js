// 盒子 ⇄ 网址 # 片段。位级紧凑打包 + base64url（无填充）。方案 §6.3。
//
// 版本 2 的布局（字节 0 是版本号，之后是位流，按字节高位在前）：
//   scale 1 | speed 2 | secret 1 | 天气 4 | 东西数 6 | 线数 4
//   每样东西：种类 code 4 | ring 3 | step 5                （12 位 × ≤36）
//   每根线：from 6 | to 6                                    （12 位 × ≤8）
//   称呼字节数 7 | 信字节数 9 | 落款字节数 7 | 改自字节数 7
//   四段 UTF-8 字节（称呼、信、落款、改自）
//   补零到整字节
//   末尾 2 字节 CRC-16/CCITT-FALSE（覆盖前面全部字节，含版本号）
// 版本 1 没有「天气 4」这四位，其余相同；仍然能解，天气按 0（圣诞雪夜）。编码一律写版本 2。
// 东西保留原有顺序（放置先后），线下标不重映射。
//
// 解码永不抛异常：返回 { ok: true, box } 或 { ok: false, error: { code, message } }。

import { ITEMS, ITEM_ORDER } from './items.js';
import { validateBox, themeOf, THEMES, DEFAULT_THEME } from './state.js';

export const CODEC_VERSION = 2;

const SCALE_BITS = ['penta', 'hepta'];

// —— base64url ——
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const REV = new Map([...ALPHA].map((c, i) => [c, i]));

export function bytesToBase64url(bytes) {
  let s = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    s += ALPHA[n >> 18] + ALPHA[(n >> 12) & 63] + ALPHA[(n >> 6) & 63] + ALPHA[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    s += ALPHA[n >> 18] + ALPHA[(n >> 12) & 63];
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    s += ALPHA[n >> 18] + ALPHA[(n >> 12) & 63] + ALPHA[(n >> 6) & 63];
  }
  return s;
}

/** 非法字符或长度返回 null */
export function base64urlToBytes(s) {
  if (s.length % 4 === 1) return null;
  const out = [];
  let buf = 0;
  let bits = 0;
  for (const c of s) {
    const v = REV.get(c);
    if (v === undefined) return null;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  if (bits > 0 && (buf & ((1 << bits) - 1)) !== 0) return null; // 末尾多余位必须为 0
  return Uint8Array.from(out);
}

// —— CRC-16/CCITT-FALSE ——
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
  write(value, bits) {
    for (let i = bits - 1; i >= 0; i--) {
      this.cur = (this.cur << 1) | ((value >> i) & 1);
      if (++this.n === 8) { this.bytes.push(this.cur); this.cur = 0; this.n = 0; }
    }
  }
  finish() {
    if (this.n > 0) { this.bytes.push(this.cur << (8 - this.n)); this.cur = 0; this.n = 0; }
    return this.bytes;
  }
}

class BitReader {
  constructor(bytes, start, end) { this.b = bytes; this.pos = start * 8; this.end = end * 8; }
  read(bits) {
    if (this.pos + bits > this.end) throw new DecodeError('TRUNCATED');
    let v = 0;
    for (let i = 0; i < bits; i++) {
      const p = this.pos++;
      v = (v << 1) | ((this.b[p >> 3] >> (7 - (p & 7))) & 1);
    }
    return v;
  }
}

class DecodeError extends Error {
  constructor(code, detail) { super(code); this.code = code; this.detail = detail; }
}

const MESSAGES = {
  EMPTY: '链接里没有盒子数据',
  BAD_BASE64: '链接里有无法识别的字符，可能被截断或改动过',
  UNKNOWN_VERSION: '这个盒子来自更新版本的八音盒，当前页面打不开',
  TRUNCATED: '盒子数据不完整，链接可能被截断了',
  CHECKSUM: '盒子数据校验失败，链接可能被截断或改动过',
  BAD_PADDING: '盒子数据末尾有多余内容',
  BAD_UTF8: '信的文字编码损坏',
  INVALID_BOX: '盒子数据不合法',
};

const enc = new TextEncoder();
const TEXT_FIELDS = [['to', 7], ['text', 9], ['from', 7], ['remixOf', 7]];

/** 盒子 → base64url 字符串。盒子不合法时抛 Error（这是调用方的编程错误，不是用户数据问题）。 */
export function encodeBox(box) {
  const v = validateBox(box);
  if (!v.ok) throw new Error(`encodeBox: ${v.errors.map((e) => e.message).join('；')}`);
  const w = new BitWriter();
  w.write(CODEC_VERSION, 8);
  w.write(SCALE_BITS.indexOf(box.scale), 1);
  w.write(box.speed, 2);
  w.write(box.secret ? 1 : 0, 1);
  w.write(themeOf(box), 4);
  w.write(box.items.length, 6);
  w.write(box.wires.length, 4);
  for (const it of box.items) {
    w.write(ITEMS[it.kind].code, 4);
    w.write(it.ring, 3);
    w.write(it.step, 5);
  }
  for (const x of box.wires) {
    w.write(x.from, 6);
    w.write(x.to, 6);
  }
  const texts = TEXT_FIELDS.map(([k]) => enc.encode(k === 'remixOf' ? box.remixOf : box.letter[k]));
  TEXT_FIELDS.forEach(([, bits], i) => w.write(texts[i].length, bits));
  for (const t of texts) for (const byte of t) w.write(byte, 8);
  const bytes = w.finish();
  const c = crc16(bytes);
  bytes.push(c >> 8, c & 0xff);
  return bytesToBase64url(bytes);
}

/** base64url 字符串（可带开头的 #，前后空白忽略）→ { ok, box } | { ok:false, error } */
export function decodeBox(input) {
  try {
    return { ok: true, box: decodeOrThrow(input) };
  } catch (e) {
    if (e instanceof DecodeError) {
      const message = e.detail ? `${MESSAGES[e.code]}（${e.detail}）` : MESSAGES[e.code];
      return { ok: false, error: { code: e.code, message } };
    }
    return { ok: false, error: { code: 'INVALID_BOX', message: `${MESSAGES.INVALID_BOX}（${String(e && e.message)}）` } };
  }
}

function decodeOrThrow(input) {
  if (typeof input !== 'string') throw new DecodeError('EMPTY');
  const s = input.trim().replace(/^#/, '');
  if (!s) throw new DecodeError('EMPTY');
  const bytes = base64urlToBytes(s);
  if (!bytes) throw new DecodeError('BAD_BASE64');
  if (bytes.length < 1) throw new DecodeError('TRUNCATED');
  const version = bytes[0];
  if (version !== 1 && version !== CODEC_VERSION) throw new DecodeError('UNKNOWN_VERSION', `版本 ${version}`);
  if (bytes.length < 3 + 2) throw new DecodeError('TRUNCATED');
  const body = bytes.length - 2;
  const want = (bytes[body] << 8) | bytes[body + 1];
  if (crc16(bytes, body) !== want) throw new DecodeError('CHECKSUM');

  const r = new BitReader(bytes, 1, body);
  const scale = SCALE_BITS[r.read(1)];
  const speed = r.read(2);
  const secret = r.read(1) === 1;
  const themeBits = version >= 2 ? r.read(4) : DEFAULT_THEME;
  const theme = themeBits < THEMES.length ? themeBits : DEFAULT_THEME;      // 以后新加的天气，旧页面按圣诞雪夜显示
  const nItems = r.read(6);
  const nWires = r.read(4);
  const items = [];
  for (let i = 0; i < nItems; i++) {
    const code = r.read(4);
    const kind = ITEM_ORDER[code];
    if (!kind) throw new DecodeError('INVALID_BOX', `未知东西编号 ${code}`);
    items.push({ kind, ring: r.read(3), step: r.read(5) });
  }
  const wires = [];
  for (let i = 0; i < nWires; i++) wires.push({ from: r.read(6), to: r.read(6) });
  const lens = TEXT_FIELDS.map(([, bits]) => r.read(bits));
  const dec = new TextDecoder('utf-8', { fatal: true });
  const strs = lens.map((len) => {
    const buf = new Uint8Array(len);
    for (let i = 0; i < len; i++) buf[i] = r.read(8);
    try {
      return dec.decode(buf);
    } catch {
      throw new DecodeError('BAD_UTF8');
    }
  });
  // 剩余只能是不足一字节的补零
  const left = r.end - r.pos;
  if (left >= 8) throw new DecodeError('BAD_PADDING');
  if (left > 0 && r.read(left) !== 0) throw new DecodeError('BAD_PADDING');

  const box = {
    items, wires, speed, scale, theme,
    letter: { to: strs[0], text: strs[1], from: strs[2] },
    secret, remixOf: strs[3],
  };
  const v = validateBox(box);
  if (!v.ok) throw new DecodeError('INVALID_BOX', v.errors.map((e) => e.message).join('；'));
  return box;
}

/** 便捷：生成带 # 的片段 */
export function toHash(box) {
  return `#${encodeBox(box)}`;
}
export const fromHash = decodeBox;
