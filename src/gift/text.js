// 信的文字：字数按 Unicode 码点数；界面上限比 core 的上限紧（称呼、落款 12，core 为 16）。
import { countChars } from '../core/items.js';

export const LIMITS = { to: 12, text: 80, from: 12 };
export { countChars };

// 控制字符（保留换行）、行 / 段分隔符、落单的代理对
const isBad = (c) => { const n = c.codePointAt(0); return (n < 32 && n !== 10) || n === 127 || n === 0x2028 || n === 0x2029 || (n >= 0xd800 && n <= 0xdfff); };

/** 单行字段去掉换行；正文里连续空行并成一个换行 */
export function clean(s, multiline = false) {
  const out = Array.from(String(s == null ? '' : s)).filter((c) => !isBad(c)).join('');
  return multiline ? out.replace(/\n{2,}/g, '\n') : out.replace(/\n/g, '');
}
export function clip(s, n) { const a = Array.from(s); return a.length > n ? a.slice(0, n).join('') : s; }
export const field = (key, s) => clip(clean(s, key === 'text'), LIMITS[key]);
export const finish = (d) => ({ to: field('to', d.to).trim(), text: field('text', d.text).trim(), from: field('from', d.from).trim() });
export const isEmptyLetter = (l) => !l || !(l.to || l.text || l.from);
