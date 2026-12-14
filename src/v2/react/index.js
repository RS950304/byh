// 规则线（A）对外入口。纯库，不依赖 three / DOM，node 可测：node src/v2/react/selftest.mjs
//   evaluate(base, opts?) → Result      docs/m2-contract.md §2.1、§3
//   diff(prev | null, next) → Diff
//   validate() → { ok, errors }         规则表自检（否定条件只引用更早的层）
//   sampleGround(result) → (x, z) => { type, terrace, melt }
//   checkResult(base, result) → string[]   结果不变量（调试用）
export { evaluate, sampleGround, checkResult } from './evaluate.js';
export { diff, isEmptyDiff } from './diff.js';
export { validate, RULE_TABLE, READ_LAYERS, LAYER_NAMES } from './rules.js';
export { BAND, cellOf } from './geom.js';
