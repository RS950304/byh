// 盒子数据结构与不可变式修改。方案 §3、§6；评审 §3（线）、§6（保密与改编）。
// 所有修改函数都不改动传入的盒子，返回 { ok: true, box } 或 { ok: false, error: { code, message } }。

import { ITEMS, MAX_ITEMS, MAX_WIRES, TEXT_LIMITS, isItemKind, countChars } from './items.js';
import { isValidCell } from './grid.js';

export const SPEEDS = 3; // 速度档 0/1/2，对应一圈 16/12/9 秒（见 sequencer.js）
export const DEFAULT_SPEED = 1; // 中速（评审 §7「默认五声音阶、中速」）
export const SCALE_IDS = Object.freeze(['penta', 'hepta']);

/** 四种天气（评审汇总 4.4）。盒子存下标；编码里占 4 位，只能往后追加。画面落点在 src/world/themes.js */
export const THEMES = Object.freeze([
  Object.freeze({ id: 'xmas', name: '圣诞雪夜' }),
  Object.freeze({ id: 'thaw', name: '融雪' }),
  Object.freeze({ id: 'deepsnow', name: '大雪' }),
  Object.freeze({ id: 'spring', name: '春泉' }),
]);
export const DEFAULT_THEME = 0;
const isTheme = (t) => Number.isInteger(t) && t >= 0 && t < THEMES.length;
/** 盒子的天气下标。旧盒子没有这个字段、或来自更新版本的值，一律当圣诞雪夜 */
export function themeOf(box) {
  return isTheme(box?.theme) ? box.theme : DEFAULT_THEME;
}

/**
 * 盒子：
 * {
 *   items:   [{ kind, ring, step }],   // 最多 36 样，格位互不重复；下标即放置先后（新放的在末尾）
 *   wires:   [{ from, to }],           // items 下标，有向，最多 8 根，无环、无重复
 *   speed:   0 | 1 | 2,
 *   scale:   'penta' | 'hepta',
 *   theme:   0 | 1 | 2 | 3,            // 天气，见 THEMES；旧盒子可以没有，按 0 算
 *   letter:  { to, text, from },       // 称呼 / 一句话 / 落款
 *   secret:  boolean,                  // true=保密做法（默认），false=公开做法。界面层保密，不是加密
 *   remixOf: string,                   // 「改自某某的盒子」里的名字，可空
 * }
 */
export function createBox() {
  return {
    items: [],
    wires: [],
    speed: DEFAULT_SPEED,
    scale: 'penta',
    theme: DEFAULT_THEME,
    letter: { to: '', text: '', from: '' },
    secret: true,
    remixOf: '',
  };
}

// —— 错误 ——

export const ERR = Object.freeze({
  BAD_BOX: '盒子结构不合法',
  UNKNOWN_KIND: '没有这样东西',
  BAD_CELL: '格位超出范围',
  OCCUPIED: '这个格位已经有东西了',
  CAPACITY_ITEMS: `最多放 ${MAX_ITEMS} 样东西`,
  NO_ITEM: '这个格位没有东西',
  CAPACITY_WIRES: `最多拉 ${MAX_WIRES} 根线`,
  WIRE_ENDPOINT: '线的两端必须是已有的东西',
  WIRE_SELF: '线不能连回自己',
  WIRE_DUPLICATE: '这根线已经有了',
  WIRE_CYCLE: '线不能连成环',
  NO_WIRE: '没有这根线',
  BAD_SPEED: '速度只有 0、1、2 三档',
  BAD_SCALE: '音阶只能是 penta 或 hepta',
  BAD_THEME: `天气只有 0 到 ${THEMES.length - 1}`,
  BAD_TEXT: '必须是文字',
  TEXT_TOO_LONG: '写得太长了',
  BAD_FLAG: '保密必须是 true 或 false',
  SECRET_BOX: '保密的盒子不能拆开改',
});

function fail(code, detail) {
  return { ok: false, error: { code, message: detail ? `${ERR[code]}：${detail}` : ERR[code] } };
}

function clone(box) {
  return {
    items: box.items.map((it) => ({ kind: it.kind, ring: it.ring, step: it.step })),
    wires: box.wires.map((w) => ({ from: w.from, to: w.to })),
    speed: box.speed,
    scale: box.scale,
    theme: themeOf(box),
    letter: { to: box.letter.to, text: box.letter.text, from: box.letter.from },
    secret: box.secret,
    remixOf: box.remixOf,
  };
}

const done = (box) => ({ ok: true, box });

// —— 查询 ——

/** 格位上的东西下标，没有返回 −1 */
export function itemAt(box, ring, step) {
  return box.items.findIndex((it) => it.ring === ring && it.step === step);
}

/** 从 from 出发沿线能否走到 target */
function reaches(wires, from, target) {
  const seen = new Set();
  const stack = [from];
  while (stack.length) {
    const n = stack.pop();
    if (n === target) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const w of wires) if (w.from === n) stack.push(w.to);
  }
  return false;
}

/** 检查一根新线能否加进已有线集（不检查容量）。允许一拖多、多对一。 */
function checkWire(box, wires, from, to) {
  const n = box.items.length;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= n || to >= n) {
    return fail('WIRE_ENDPOINT', `${from}→${to}`);
  }
  if (from === to) return fail('WIRE_SELF');
  if (wires.some((w) => w.from === from && w.to === to)) return fail('WIRE_DUPLICATE');
  if (reaches(wires, to, from)) return fail('WIRE_CYCLE');
  return null;
}

function checkText(key, s) {
  if (typeof s !== 'string') return fail('BAD_TEXT', key);
  const n = countChars(s);
  if (n > TEXT_LIMITS[key]) return fail('TEXT_TOO_LONG', `${key} ${n}/${TEXT_LIMITS[key]}`);
  return null;
}

function checkLetter(letter) {
  if (!letter || typeof letter !== 'object') return fail('BAD_TEXT', 'letter');
  for (const k of ['to', 'text', 'from']) {
    const e = checkText(k, letter[k]);
    if (e) return e;
  }
  return null;
}

// —— 修改 ——

export function placeItem(box, kind, ring, step) {
  if (!isItemKind(kind)) return fail('UNKNOWN_KIND', String(kind));
  if (!isValidCell(ring, step)) return fail('BAD_CELL', `${ring}:${step}`);
  if (itemAt(box, ring, step) !== -1) return fail('OCCUPIED');
  if (box.items.length >= MAX_ITEMS) return fail('CAPACITY_ITEMS');
  const b = clone(box);
  b.items.push({ kind, ring, step });
  return done(b);
}

/** 删除格位上的东西，连带删除接在它身上的线；其余线的下标随之重排 */
export function removeItem(box, ring, step) {
  const idx = itemAt(box, ring, step);
  if (idx === -1) return fail('NO_ITEM');
  const b = clone(box);
  b.items.splice(idx, 1);
  const shift = (i) => (i > idx ? i - 1 : i);
  b.wires = b.wires.filter((w) => w.from !== idx && w.to !== idx).map((w) => ({ from: shift(w.from), to: shift(w.to) }));
  return done(b);
}

/** 移动：下标不变，线跟着走 */
export function moveItem(box, ring, step, toRing, toStep) {
  const idx = itemAt(box, ring, step);
  if (idx === -1) return fail('NO_ITEM');
  if (!isValidCell(toRing, toStep)) return fail('BAD_CELL', `${toRing}:${toStep}`);
  if (ring === toRing && step === toStep) return done(clone(box));
  if (itemAt(box, toRing, toStep) !== -1) return fail('OCCUPIED');
  const b = clone(box);
  b.items[idx].ring = toRing;
  b.items[idx].step = toStep;
  return done(b);
}

export function addWire(box, from, to) {
  if (box.wires.length >= MAX_WIRES) return fail('CAPACITY_WIRES');
  const e = checkWire(box, box.wires, from, to);
  if (e) return e;
  const b = clone(box);
  b.wires.push({ from, to });
  return done(b);
}

export function removeWire(box, from, to) {
  const i = box.wires.findIndex((w) => w.from === from && w.to === to);
  if (i === -1) return fail('NO_WIRE');
  const b = clone(box);
  b.wires.splice(i, 1);
  return done(b);
}

export function setSpeed(box, speed) {
  if (!Number.isInteger(speed) || speed < 0 || speed >= SPEEDS) return fail('BAD_SPEED', String(speed));
  const b = clone(box);
  b.speed = speed;
  return done(b);
}

export function setScale(box, scale) {
  if (!SCALE_IDS.includes(scale)) return fail('BAD_SCALE', String(scale));
  const b = clone(box);
  b.scale = scale;
  return done(b);
}

/** 换天气。只改画面，不改音，也不影响 boxSeed */
export function setTheme(box, theme) {
  if (!isTheme(theme)) return fail('BAD_THEME', String(theme));
  const b = clone(box);
  b.theme = theme;
  return done(b);
}

/** 部分更新信：只传要改的字段 { to?, text?, from? } */
export function setLetter(box, patch) {
  if (!patch || typeof patch !== 'object') return fail('BAD_TEXT', 'letter');
  const letter = { ...box.letter };
  for (const k of ['to', 'text', 'from']) if (k in patch) letter[k] = patch[k];
  const e = checkLetter(letter);
  if (e) return e;
  const b = clone(box);
  b.letter = letter;
  return done(b);
}

export function setSecret(box, flag) {
  if (typeof flag !== 'boolean') return fail('BAD_FLAG');
  const b = clone(box);
  b.secret = flag;
  return done(b);
}

export function setRemixOf(box, name) {
  const e = checkText('remixOf', name);
  if (e) return e;
  const b = clone(box);
  b.remixOf = name;
  return done(b);
}

/**
 * 「拆开接着改」（评审 6.3）：只允许公开做法的盒子。
 * 得到一份副本：信清空，恢复默认保密，remixOf = 原盒子的落款（落款为空则沿用原盒子的 remixOf）。
 */
export function remixBox(box) {
  if (box.secret) return fail('SECRET_BOX');
  const b = clone(box);
  b.remixOf = box.letter.from || box.remixOf;
  b.letter = { to: '', text: '', from: '' };
  b.secret = true;
  return done(b);
}

// —— 整体校验（编码、解码、预设都过这一关） ——

/** 返回 { ok: true } 或 { ok: false, errors: [{ code, message }] } */
export function validateBox(box) {
  const errors = [];
  const push = (r) => errors.push(r.error);
  if (!box || typeof box !== 'object' || !Array.isArray(box.items) || !Array.isArray(box.wires)) {
    return { ok: false, errors: [fail('BAD_BOX').error] };
  }
  if (box.items.length > MAX_ITEMS) push(fail('CAPACITY_ITEMS', String(box.items.length)));
  const seen = new Set();
  box.items.forEach((it, i) => {
    if (!it || typeof it !== 'object') return push(fail('BAD_BOX', `items[${i}]`));
    if (!isItemKind(it.kind)) push(fail('UNKNOWN_KIND', `items[${i}] ${it.kind}`));
    if (!isValidCell(it.ring, it.step)) return push(fail('BAD_CELL', `items[${i}] ${it.ring}:${it.step}`));
    const k = `${it.ring}:${it.step}`;
    if (seen.has(k)) push(fail('OCCUPIED', `items[${i}] ${k}`));
    seen.add(k);
  });
  if (box.wires.length > MAX_WIRES) push(fail('CAPACITY_WIRES', String(box.wires.length)));
  const acc = [];
  box.wires.forEach((w, i) => {
    if (!w || typeof w !== 'object') return push(fail('BAD_BOX', `wires[${i}]`));
    const e = checkWire(box, acc, w.from, w.to);
    if (e) push({ ok: false, error: { code: e.error.code, message: `${e.error.message}（wires[${i}]）` } });
    else acc.push(w);
  });
  if (!Number.isInteger(box.speed) || box.speed < 0 || box.speed >= SPEEDS) push(fail('BAD_SPEED', String(box.speed)));
  if (!SCALE_IDS.includes(box.scale)) push(fail('BAD_SCALE', String(box.scale)));
  if (box.theme !== undefined && !isTheme(box.theme)) push(fail('BAD_THEME', String(box.theme)));
  const le = checkLetter(box.letter);
  if (le) push(le);
  if (typeof box.secret !== 'boolean') push(fail('BAD_FLAG'));
  const re = checkText('remixOf', box.remixOf);
  if (re) push(re);
  return errors.length ? { ok: false, errors } : { ok: true };
}

/**
 * 规范形：东西按 (ring, step) 升序，线下标随之重映射并按 (from, to) 升序。
 * 用于比较两个盒子摆法是否相同、生成种子；编码不做规范化（保留放置先后）。
 */
export function normalizeBox(box) {
  const order = box.items.map((_, i) => i).sort((a, b) => {
    const A = box.items[a];
    const B = box.items[b];
    return A.ring - B.ring || A.step - B.step;
  });
  const remap = new Map(order.map((old, neu) => [old, neu]));
  const b = clone(box);
  b.items = order.map((i) => ({ ...box.items[i] }));
  b.wires = box.wires
    .map((w) => ({ from: remap.get(w.from), to: remap.get(w.to) }))
    .sort((x, y) => x.from - y.from || x.to - y.to);
  return b;
}

/**
 * 由盒子「摆法」（东西、线、音阶；不含信与速度）派生的 32 位种子，与存储顺序无关。
 * 画面需要随机时用它，保证同一个盒子在任何设备上长得一样。
 */
export function boxSeed(box) {
  const n = normalizeBox(box);
  let s = n.scale;
  for (const it of n.items) s += `|${ITEMS[it.kind].code},${it.ring},${it.step}`;
  for (const w of n.wires) s += `|w${w.from},${w.to}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 确定性伪随机（mulberry32），返回 () => [0,1) */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
