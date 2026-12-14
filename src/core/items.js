// 东西目录：属性、音色、八度、形态、容量。纯数据，零依赖。
// 依据：docs/系统设计评审.md 2.2（十样东西不换）。改东西只改这里。

/** 八种属性（代码键 → 中文） */
export const ATTRS = Object.freeze({
  live: '生',
  stone: '石',
  warm: '暖',
  light: '光',
  cold: '冷',
  water: '水',
  wind: '风',
  secret: '藏',
});

export const ATTR_KEYS = Object.freeze(Object.keys(ATTRS));

/**
 * 十样东西。
 * code：编码用的 4 位编号，一旦发布永不改动、只能往后追加。
 * voice：音色名（声音模块按这个名字实现）。
 * octave：基础八度偏移（叠加在圈决定的音高上）。
 */
export const ITEMS = Object.freeze({
  bell:   { id: 'bell',   code: 0, name: '铃兰',   attrs: ['live'],          voice: 'musicbox',     octave: 0 },
  pine:   { id: 'pine',   code: 1, name: '小松',   attrs: ['live'],          voice: 'xylophone',    octave: -1 },
  shroom: { id: 'shroom', code: 2, name: '蘑菇',   attrs: ['live'],          voice: 'kalimba',      octave: 0 },
  stone:  { id: 'stone',  code: 3, name: '苔石',   attrs: ['stone'],         voice: 'woodblock',    octave: 0 },
  lamp:   { id: 'lamp',   code: 4, name: '小灯',   attrs: ['warm', 'light'], voice: 'celesta',      octave: 0 },
  snow:   { id: 'snow',   code: 5, name: '雪堆',   attrs: ['cold'],          voice: 'brush',        octave: 0 },
  pond:   { id: 'pond',   code: 6, name: '水洼',   attrs: ['water'],         voice: 'drip',         octave: 0 },
  mill:   { id: 'mill',   code: 7, name: '风车',   attrs: ['wind'],          voice: 'breathFlute',  octave: 0 },
  star:   { id: 'star',   code: 8, name: '星星',   attrs: ['light'],         voice: 'glockenspiel', octave: 1 },
  gift:   { id: 'gift',   code: 9, name: '礼物盒', attrs: ['secret'],        voice: 'thump',        octave: -1 },
});

/** 编码顺序（下标 = code）。只能追加。 */
export const ITEM_ORDER = Object.freeze(
  Object.values(ITEMS).sort((a, b) => a.code - b.code).map((it) => it.id),
);

/**
 * 形态：会改变「是什么」的变化（换形）。每样东西的初始形态 id = 它自己的 id。
 * 形态决定基础属性与音色。只有两处换形：
 *   N1 雪堆 → pond（化出的水洼与普通水洼完全一样，评审 2.3）
 *   N2 水洼 → ice（冰面不再是水，也不是冷：冰不会去冻别的水，也不会给植物挂霜）
 * 其余变化（暖石、点亮、长大……）不换形，只叠状态与派生属性，见 reactions.js。
 */
export const FORMS = Object.freeze({
  ...Object.fromEntries(
    Object.values(ITEMS).map((it) => [it.id, { id: it.id, name: it.name, attrs: it.attrs, voice: it.voice, octave: it.octave }]),
  ),
  ice: { id: 'ice', name: '冰面', attrs: [], voice: 'glass', octave: 0 },
});

/**
 * 全部音色名（声音模块需要实现的清单）：十样东西各一种，加上反应与奇观带出的三种。
 *   glass      冰面（N2）
 *   warmBass   暖石（N7：低八度、有音高的圆润低音）
 *   auroraPad  极光和弦（W2）
 */
export const VOICES = Object.freeze([
  ...Object.values(ITEMS).map((it) => it.voice),
  'glass', 'warmBass', 'auroraPad',
]);

/** 容量（方案 §3） */
export const MAX_ITEMS = 36;
export const MAX_WIRES = 8;

/** 文字上限，按 Unicode 码点计数（一个汉字、一个基本表情各算 1） */
export const TEXT_LIMITS = Object.freeze({ to: 16, text: 80, from: 16, remixOf: 16 });

export function isItemKind(kind) {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(ITEMS, kind);
}

/** 按码点数字符（与 TEXT_LIMITS 同口径） */
export function countChars(s) {
  let n = 0;
  for (const _ of s) n++;
  return n;
}
