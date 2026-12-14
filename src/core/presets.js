// 现成曲子与现成盒子。方案 §4「现成曲子」、§6.1；评审 2.7、5.2、§7。
// 圈号：ring 0 最外圈（音最低）。七声音阶下 ring 0..7 = C4 D4 E4 F4 G4 A4 B4 C5。
// 一拍（step）= 一个八分音符，一圈 32 拍。

import { createBox } from './state.js';

const C4 = 0, D4 = 1, E4 = 2, F4 = 3, G4 = 4, A4 = 5, B4 = 6, C5 = 7;

/**
 * 三首公有领域圣诞曲（均为 C 大调、七声音阶；速度档 2 = 一圈 9 秒、档 1 = 一圈 12 秒）。
 * notes: [step, ring, kind]。kind 默认 bell；pine 低八度，用来摆 C4 以下的音（G3、A3、B3）。
 * lamp、shroom 与 bell 同一个八度，只换音色和样子：长音放小灯（盘上的光点），这样每首都有明有暗。
 * 灯不挨着任何植物，所以不起反应，音高时值与谱一致（tests/presets.test.js 逐音核对）。
 */
export const SONGS = [
  {
    id: 'jingle-bells',
    name: '铃儿响叮当',
    credit: 'James Lord Pierpont, 1857（公有领域）',
    bars: '副歌第 1–4 小节（4/4）：Jingle bells, jingle bells, jingle all the way',
    speed: 2,
    notes: [
      [0, E4, 'shroom'], [2, E4], [4, E4, 'lamp'],
      [8, E4, 'shroom'], [10, E4], [12, E4, 'lamp'],
      [16, E4], [18, G4], [20, C4, 'lamp'], [23, D4, 'lamp'],
      [24, E4, 'lamp'],
    ],
  },
  {
    id: 'silent-night',
    name: '平安夜',
    credit: 'Franz Xaver Gruber, 1818（公有领域）',
    bars: '第 1–4 小节（按 3/4 记谱；即原谱 6/8 的第 1–2 小节）：Silent night, holy night。3/4 拍放不满 32 拍，后 8 拍留空作换气',
    speed: 1,
    notes: [
      [0, G4, 'lamp'], [3, A4, 'shroom'], [4, G4], [6, E4, 'lamp'],
      [12, G4, 'lamp'], [15, A4, 'shroom'], [16, G4], [18, E4, 'lamp'],
    ],
  },
  {
    id: 'we-wish-you',
    name: '我们祝你圣诞快乐',
    credit: '英国传统歌曲（公有领域）',
    bars: '弱起 + 第 1–4 小节前两拍（3/4，C 大调）：We wish you a merry Christmas ×2。'
      + '旋律音域 G3–E4，低于 C4 的 G3/A3/B3 用小松（低八度）摆；后 8 拍留空',
    speed: 2,
    notes: [
      [0, G4, 'pine'],
      [2, C4, 'shroom'], [4, C4], [5, D4], [6, C4, 'lamp'], [7, B4, 'pine'],
      [8, A4, 'pine'], [10, A4, 'pine'], [12, A4, 'pine'],
      [14, D4, 'lamp'], [16, D4], [17, E4], [18, D4], [19, C4, 'lamp'],
      [20, B4, 'pine'], [22, G4, 'pine'],
    ],
  },
];

/** 把一首曲子铺成盒子。保留 base 的信、保密与改自，东西和线整体替换，音阶切到七声，速度用曲子的。 */
export function songBox(id, base = createBox()) {
  const song = SONGS.find((s) => s.id === id);
  if (!song) return null;
  return {
    ...base,
    letter: { ...base.letter },
    items: song.notes.map(([step, ring, kind = 'bell']) => ({ kind, ring, step })),
    wires: [],
    scale: 'hepta',
    speed: song.speed,
  };
}

// —— 现成盒子：每个埋一处两步以上的连锁、一根线（评审 5.2、§7） ——

const B = (kind, ring, step) => ({ kind, ring, step });

function ready(items, wires, extra = {}) {
  return { ...createBox(), items, wires, ...extra };
}

// 摆法的四条（手机全景是大多数人的第一眼）：任意四分之一圈里有一处光；东西成团、团与团之间留空草；
// 一处两步以上的连锁；一根红绳。旋律由铃兰唱，后来加的东西都落在当拍和声里。
export const READY_BOXES = [
  {
    id: 'christmas-eve',
    name: '圣诞夜',
    credit: '旋律《Deck the Halls》：威尔士传统曲调 Nos Galan，16 世纪（公有领域）',
    note: '前 4 小节正好 32 拍：前 17 样是旋律（长音用小灯，低音 B3 用小松）。'
      + '节日树：水洼 → 蘑菇 → 小松 ← 星星，雪堆在里侧挂霜，落在第 3 小节末的属和弦上（G B D）；'
      + '另一处：小灯 → 苔石 → 化雪出泉，泉眼滴 G；最后一个长音的小灯点亮身边的小松，红绳把它接到旁边的蘑菇。东西沿雪花环围成一圈',
    demonstrates: ['N3', 'N5', 'N4', 'N7', 'N1', 'N11', 'N10'],
    melody: 17,
    box: ready(
      [
        B('lamp', G4, 0), B('bell', F4, 3), B('bell', E4, 4), B('bell', D4, 6),
        B('bell', C4, 8), B('bell', D4, 10), B('lamp', E4, 12), B('bell', C4, 14),
        B('bell', D4, 16), B('bell', E4, 17), B('bell', F4, 18), B('bell', D4, 19), B('bell', E4, 20), B('bell', D4, 23),
        B('bell', C4, 24), B('pine', B4, 26), B('lamp', C4, 28),
        B('star', G4, 21), B('pine', G4, 22), B('shroom', G4, 23), B('pond', G4, 24), B('snow', B4, 22), B('gift', B4, 23),
        B('lamp', G4, 8), B('stone', G4, 9), B('snow', G4, 10),
        B('pine', C4, 29), B('shroom', E4, 30), B('star', G4, 16),
      ],
      [{ from: 16, to: 27 }],
      { scale: 'hepta', speed: 2, theme: 0 },
    ),
  },
  {
    id: 'thaw',
    name: '雪化了',
    note: '连锁甲：小灯 → 两块苔石传热 → 化雪 → 铃兰带三度，从灯下斜着往盘心走；线过了舞台接着往对面走：'
      + '星星坐上松顶、小灯照着一朵蘑菇。风车给铃兰回声；一根线把铃兰接到外圈',
    demonstrates: ['N7', 'N1', 'N3', 'N9'],
    box: ready(
      [
        B('lamp', 1, 1), B('stone', 3, 1), B('stone', 4, 2), B('snow', 4, 3), B('bell', 4, 4),
        B('bell', 2, 8), B('mill', 2, 9), B('bell', 2, 12), B('bell', 1, 16), B('bell', 3, 20), B('bell', 2, 24), B('bell', 0, 28),
        B('star', 6, 18), B('pine', 5, 18), B('lamp', 3, 17), B('shroom', 2, 17), B('gift', 1, 18),
        B('star', 5, 9), B('lamp', 5, 25), B('pine', 0, 2), B('shroom', 2, 0),
      ],
      [{ from: 4, to: 7 }],
      { theme: 1 },
    ),
  },
  {
    id: 'one-star',
    name: '一颗星',
    note: '连锁乙：雪冻住水洼 → 星星照亮冰 → 冰点亮两棵松；礼物盒挨着雪蹦出雪人；松接一根线到铃兰。都在露出来的那一条草上。'
      + '对面一颗星独自立在大片空雪里',
    demonstrates: ['N2', 'N8', 'N5', 'N10'],
    box: ready(
      [
        B('star', 3, 5), B('pond', 3, 6), B('pine', 3, 7), B('pine', 3, 8), B('snow', 5, 6), B('gift', 6, 6),
        B('bell', 1, 0), B('bell', 1, 4), B('bell', 2, 16), B('bell', 1, 20), B('bell', 0, 24),
        B('star', 3, 13), B('lamp', 4, 21), B('lamp', 5, 29),
      ],
      [{ from: 3, to: 8 }],
      { theme: 2 },
    ),
  },
  {
    id: 'spring',
    name: '泉边',
    note: '水洼 → 蘑菇长大并传水 → 铃兰带三度；苔石挨着水出泉眼（每四拍自鸣）；小灯给蘑菇暖意与点亮；一根线。'
      + '溪湾里雪冻住一洼水，被星星照亮。东西都挤在溪边，另半边空着',
    demonstrates: ['N3', 'N11', 'N6', 'N5'],
    box: ready(
      [
        B('pond', 3, 10), B('shroom', 3, 9), B('bell', 4, 18), B('stone', 3, 11), B('lamp', 5, 9),
        B('bell', 2, 0), B('bell', 2, 4), B('bell', 3, 8), B('bell', 1, 24), B('bell', 2, 28),
        B('star', 1, 12), B('pond', 1, 13), B('snow', 1, 14), B('lamp', 6, 14), B('pine', 5, 15), B('gift', 4, 16), B('shroom', 2, 19),
        B('star', 5, 22), B('star', 5, 30), B('lamp', 6, 5),
      ],
      [{ from: 7, to: 2 }],
      { speed: 1, theme: 3 },
    ),
  },
];

export function readyBox(id) {
  const r = READY_BOXES.find((x) => x.id === id);
  if (!r) return null;
  return structuredClone(r.box);
}
