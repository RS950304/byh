// p7 反馈·分享链接：网格编码还能省多少？只算理想码长（-log2 p 累加，自适应概率与 codec3 同法），不改 codec3。
//   node src/v2/shots/p7-feedback/share/grid-model.mjs
// V0 = 复刻 codec3 现行模型（用来校准：理想码长 + 约 2 字节 ≈ 实际网格字节）；V1..V3 = 几种更强的上下文。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeBox3, encodeBox3, base64urlToBytes, GRID, inside, OUT } from '../../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const boxes = JSON.parse(fs.readFileSync(path.join(HERE, 'boxes.json'), 'utf8'));

const PONE = 2048;
function model(shift) {
  const tabs = new Map();
  const get = (name, n) => { let t = tabs.get(name); if (!t) { t = new Map(); tabs.set(name, t); } return t; };
  let bits = 0;
  return {
    bit(name, ctx, b) {
      const t = get(name); let p = t.get(ctx); if (p == null) p = PONE >> 1;
      const p0 = p / PONE; bits += -Math.log2(b ? 1 - p0 : p0);
      t.set(ctx, b ? p - (p >> shift) : p + ((PONE - p) >> shift));
    },
    get bits() { return bits; },
  };
}
function scan(grid, fn) {
  const at = (i, j) => (inside(i, j) ? grid[j * GRID + i] : OUT);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) if (inside(i, j)) fn(grid[j * GRID + i], at(i - 1, j), at(i, j - 1), at(i - 1, j - 1), at(i + 1, j - 1), at(i - 2, j), at(i, j - 2));
}
const sym5 = (M, name, base, s) => { let node = 1; for (let k = 4; k >= 0; k--) { const b = (s >> k) & 1; M.bit(name, base * 32 + node, b); node = (node << 1) | b; } };

function V0(grid) {   // 现行
  const M = model(4);
  scan(grid, (s, L, U, UL, UR) => {
    if (L !== OUT) { const same = s === L; M.bit('A', (L === U ? 1 : 0) + (L === UL ? 2 : 0) + (U === UR ? 4 : 0), same); if (same) return; }
    if (U !== OUT && U !== L) { const same = s === U; M.bit('B', (U === UR ? 1 : 0) + (U === UL ? 2 : 0), same); if (same) return; }
    sym5(M, 'T', L === OUT ? 31 : L, s);
  });
  return M.bits;
}
function V1(grid) {   // 同左判断多看两格（LL、UU）；符号树上下文 = (L, U) 一对
  const M = model(4);
  scan(grid, (s, L, U, UL, UR, LL, UU) => {
    if (L !== OUT) { const same = s === L; M.bit('A', (L === U ? 1 : 0) + (L === UL ? 2 : 0) + (U === UR ? 4 : 0) + (L === LL ? 8 : 0) + (U === UU ? 16 : 0), same); if (same) return; }
    if (U !== OUT && U !== L) { const same = s === U; M.bit('B', (U === UR ? 1 : 0) + (U === UL ? 2 : 0) + (UR === OUT ? 4 : 0), same); if (same) return; }
    if (UR !== OUT && UR !== L && UR !== U) { const same = s === UR; M.bit('C', 0, same); if (same) return; }
    sym5(M, 'T', (L === OUT ? 31 : L) * 32 + (U === OUT ? 31 : U), s);
  });
  return M.bits;
}
function V2(grid) {   // V1 + 种类 / 高度级拆开编：先「种类同左？」再「高度同左？」
  const M = model(4);
  scan(grid, (s, L, U, UL, UR, LL, UU) => {
    if (L !== OUT) { const same = s === L; M.bit('A', (L === U ? 1 : 0) + (L === UL ? 2 : 0) + (U === UR ? 4 : 0) + (L === LL ? 8 : 0) + (U === UU ? 16 : 0), same); if (same) return; }
    if (U !== OUT && U !== L) { const same = s === U; M.bit('B', (U === UR ? 1 : 0) + (U === UL ? 2 : 0), same); if (same) return; }
    const R = L !== OUT ? L : U !== OUT ? U : 0;
    const kS = (s / 3) | 0, lS = s % 3, kR = (R / 3) | 0, lR = R % 3;
    M.bit('K', lS === lR ? 1 : 0, kS === kR);          // 只换了高度级 / 只换了种类，各自更便宜
    if (kS !== kR) { let node = 1; for (let k = 2; k >= 0; k--) { const b = (kS >> k) & 1; M.bit('KT', kR * 8 + node, b); node = (node << 1) | b; } }
    let node = 1; for (let k = 1; k >= 0; k--) { const b = (lS >> k) & 1; M.bit('LT', (kS === kR ? 1 : 0) * 12 + lR * 4 + node, b); node = (node << 1) | b; }
  });
  return M.bits;
}
function V3(grid) { const a = V2(grid); return a; }

const rows = [];
for (const x of boxes) {
  const g = decodeBox3(x.plain).box.grid;
  const actual = base64urlToBytes(encodeBox3({ grid: g, props: [], speed: 1 })).length - 5;
  const r = { kind: `${x.kind}${x.seed || ''}`, 实际网格B: actual, V0估B: +(V0(g) / 8).toFixed(1), V1估B: +(V1(g) / 8).toFixed(1), V2估B: +(V2(g) / 8).toFixed(1) };
  rows.push(r);
}
console.table(rows);
const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
console.log('合计', { 实际: sum('实际网格B'), V0: +sum('V0估B').toFixed(0), V1: +sum('V1估B').toFixed(0), V2: +sum('V2估B').toFixed(0) });
void V3;
