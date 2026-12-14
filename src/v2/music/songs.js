// 第十轮 · 旋律方案原型：6 首公有领域旋律的数据（旋律 + 两套和声 + 结构）。纯数据，不依赖引擎。
//
// 记法（工程规格见 docs/m2-contract-changes/E-melody-spec.md §2）：
//   unit      旋律时值的单位（'q' = 四分音符，'e' = 八分音符），下面所有数字都以它为 1
//   bar       一小节几个 unit；beat = 一个主拍几个 unit；sub = 伴奏花样的细分；pulse = 立件吸附的格子
//   lapUnits  一圈（= 一段 = 岛转一整圈 = 32 个立件拍位）有几个 unit
//   pickup    弱起占几个 unit：写在每段**最后**（下一圈的弱起），第一圈的弱起由前奏带出，最后一圈的弱起不弹
//   mel       'C5:1 D5:.5 r:.5 | …'  音名:时值，r = 休止，| = 小节线（parse 时逐小节校验时值之和）
//   warm/cold 'C:6 G7:3 Am/E:3 | …' 和弦:时值。warm = 暖盒（草多），cold = 雪盒（雪多）。大调曲 warm 是原和声，小调曲 cold 是原和声
//   transpose 记谱 → 实际音高的半音数（把旋律放进 A4–E6 的旋律席位）
//   lapSeconds 速度三档（慢 / 中 / 快）一圈的秒数
//   form      4 圈各弹哪一段；ending = 最后一圈结尾的改写（从第几个 unit 起换成什么）
//   intro     前奏：quote = 引用某段的 [from, to)（通常是最后一句）；vamp = 只有低音 / 垫底走几小节
//
// 旋律来源（逐首核对过，见 docs/旋律方案.html §6）：
//   silent  Franz Xaver Gruber 1818。维基百科 Silent night 条目的 LilyPond 谱（"Contemporary" 版，C 大调记谱）逐音一致
//   jingle  James Lord Pierpont 1857。副歌与 Wikimedia Commons「Jingle Bells refrain vector.mid」逐音一致；主歌按通行版（弱起两个十六分）
//   wewish  英格兰西部传统曲调。通行版（简谱 5 | 1 1 2 1 7 | 6 6 6 | 2 2 3 2 1 | 7 5 5 | …）；Commons「We Wish You A Merry Christmas.mid」第 4 小节第 3 拍是 7 不是 5（另一个版本），其余一致
//   sugar   柴可夫斯基《胡桃夹子》1892。Ted Muller 排的钢片琴分谱 MusicXML（tedmuller.us/Piano/SugarPlumFairy.htm）第 5–20 小节最高声部
//   carol   Mykola Leontovych《Щедрик》1916。维基百科 Shchedryk (song) 条目的四声部 LilyPond 谱的女高音声部；低音线取自同谱的中音 / 男低音声部
//   green   英格兰传统曲调（16 世纪）。法语维基 Greensleeves 条目的 ABC 谱（G 小调）移到 A 小调；六级音按 Stainer 1871《What Child Is This》通行版一律升高（多利亚）

export const SONGS = {
  silent: {
    id: 1, name: '平安夜', orig: 'Silent Night · Stille Nacht', unit: 'e', bar: 6, beat: 3, sub: 1, pulse: 1, lapUnits: 72, pickup: 0,
    transpose: 7, home: 'major', lapSeconds: [26, 23, 20], form: ['A', 'A', 'A', 'A'], intro: { type: 'quote', sec: 'A', from: 60, to: 72 },
    sections: {
      A: {
        mel: `G4:1.5 A4:.5 G4:1 E4:3 | G4:1.5 A4:.5 G4:1 E4:3 | D5:2 D5:1 B4:3 | C5:2 C5:1 G4:3 |
              A4:2 A4:1 C5:1.5 B4:.5 A4:1 | G4:1.5 A4:.5 G4:1 E4:3 | A4:2 A4:1 C5:1.5 B4:.5 A4:1 | G4:1.5 A4:.5 G4:1 E4:3 |
              D5:2 D5:1 F5:1.5 D5:.5 B4:1 | C5:3 E5:3 | C5:1.5 G4:.5 E4:1 G4:1.5 F4:.5 D4:1 | C4:6`,
        warm: `C:6 | C:6 | G:6 | C:6 | F:6 | C:6 | F:6 | C:6 | G7:6 | C:6 | C:3 G7:3 | C:6`,
        cold: `Am:6 | Am:6 | G:6 | Am:6 | F:6 | Am:6 | Dm:6 | Am:6 | G:6 | Am:6 | Am:3 G:3 | Am:6`,
      },
    },
  },
  jingle: {
    id: 2, name: '铃儿响叮当', orig: 'Jingle Bells', unit: 'q', bar: 2, beat: 1, sub: 0.5, pulse: 0.5, lapUnits: 32, pickup: 0,
    transpose: 0, home: 'major', lapSeconds: [19, 16.5, 14], form: ['A', 'B', 'A', 'A'], intro: { type: 'quote', sec: 'A', from: 24, to: 32 },
    sections: {
      A: {   // 副歌 Jingle bells, jingle bells…
        mel: `E5:.5 E5:.5 E5:1 | E5:.5 E5:.5 E5:1 | E5:.5 G5:.5 C5:.75 D5:.25 | E5:2 |
              F5:.5 F5:.5 F5:.75 F5:.25 | F5:.5 E5:.5 E5:.5 E5:.25 E5:.25 | E5:.5 D5:.5 D5:.5 E5:.5 | D5:1 G5:1 |
              E5:.5 E5:.5 E5:1 | E5:.5 E5:.5 E5:1 | E5:.5 G5:.5 C5:.75 D5:.25 | E5:2 |
              F5:.5 F5:.5 F5:.75 F5:.25 | F5:.5 E5:.5 E5:.5 E5:.25 E5:.25 | G5:.5 G5:.5 F5:.5 D5:.5 | C5:2`,
        warm: `C:2 | C:2 | C:2 | C:2 | F:2 | C:2 | D7:2 | G7:2 | C:2 | C:2 | C:2 | C:2 | F:2 | C:2 | G7:2 | C:2`,
        cold: `Am:2 | Am:2 | Am:2 | Am:2 | Dm:2 | Am:2 | G:2 | G:2 | Am:2 | Am:2 | Am:2 | Am:2 | Dm:2 | Am:2 | G:2 | Am:2`,
      },
      B: {   // 主歌 Dashing through the snow…
        mel: `G4:.5 E5:.5 D5:.5 C5:.5 | G4:1.5 G4:.25 G4:.25 | G4:.5 E5:.5 D5:.5 C5:.5 | A4:2 |
              A4:.5 F5:.5 E5:.5 D5:.5 | B4:2 | G5:.5 G5:.5 F5:.5 D5:.5 | E5:2 |
              G4:.5 E5:.5 D5:.5 C5:.5 | G4:2 | G4:.5 E5:.5 D5:.5 C5:.5 | A4:1.5 A4:.5 |
              A4:.5 F5:.5 E5:.5 D5:.5 | G5:.5 G5:.5 G5:.5 G5:.5 | A5:.5 G5:.5 F5:.5 D5:.5 | C5:1 G5:1`,
        warm: `C:2 | C:2 | C:2 | F:2 | Dm:2 | G:2 | G7:2 | C:2 | C:2 | C:2 | C:2 | F:2 | Dm:2 | C:2 | G7:2 | C:1 G7:1`,
        cold: `Am:2 | Am:2 | Am:2 | F:2 | Dm:2 | Em:2 | G:2 | Am:2 | Am:2 | Am:2 | Am:2 | F:2 | Dm:2 | Em:2 | G:2 | Am:1 G:1`,
      },
    },
  },
  wewish: {
    id: 3, name: '我们祝你圣诞快乐', orig: 'We Wish You a Merry Christmas', unit: 'q', bar: 3, beat: 1, sub: 1, pulse: 0.5, lapUnits: 48, pickup: 1,
    transpose: 2, home: 'major', lapSeconds: [22, 19, 16.5], form: ['A', 'A', 'A', 'A'], intro: { type: 'quote', sec: 'A', from: 36, to: 48 },
    ending: { from: 45, mel: 'C5:3', warm: 'C:3', cold: 'Am:3' },
    sections: {
      A: {   // 前 8 小节 We wish you…，后 8 小节 Good tidings we bring…；每个弱起记在上一小节的第 3 拍
        mel: `C5:1 C5:.5 D5:.5 C5:.5 B4:.5 | A4:1 A4:1 A4:1 | D5:1 D5:.5 E5:.5 D5:.5 C5:.5 | B4:1 G4:1 G4:1 |
              E5:1 E5:.5 F5:.5 E5:.5 D5:.5 | C5:1 A4:1 G4:.5 G4:.5 | A4:1 D5:1 B4:1 | C5:2 G4:1 |
              C5:1 C5:1 C5:1 | B4:2 B4:1 | C5:1 B4:1 A4:1 | G4:2 D5:1 |
              E5:1 D5:1 C5:1 | G5:1 G4:1 G4:.5 G4:.5 | A4:1 D5:1 B4:1 | C5:2 G4:1`,
        warm: `C:3 | F:3 | D7:3 | G:3 | E7:3 | Am:3 | Dm:2 G7:1 | C:3 | C:3 | G:3 | Am:3 | G:3 | C:3 | C:3 | Dm:2 G7:1 | C:3`,
        cold: `Am:3 | F:3 | Dm:3 | G:3 | E7:3 | Am:3 | Dm:2 E:1 | Am:3 | Am:3 | Em:3 | Am:3 | G:3 | Am:3 | Em:3 | Dm:2 E:1 | Am:3`,
      },
    },
  },
  sugar: {
    id: 4, name: '糖梅仙子之舞', orig: 'Dance of the Sugar Plum Fairy', unit: 'q', bar: 2, beat: 1, sub: 0.5, pulse: 0.5, lapUnits: 16, pickup: 0,
    transpose: -5, home: 'minor', lapSeconds: [15, 13, 11.25], form: ['A', 'B', 'A', 'B'], intro: { type: 'vamp', bars: 2 },
    ending: { from: 14, mel: 'r:.5 B5:.5 E6:1', warm: 'B7:1 E:1', cold: 'B7:1 Em:1' },
    sections: {
      A: {   // 原谱第 5–12 小节
        mel: `r:.5 G6:.25 E6:.25 G6:.5 F#6:.5 | D#6:.5 E6:.5 D6:.25 D6:.25 D6:.5 | C#6:.25 C#6:.25 C#6:.5 C6:.25 C6:.25 C6:.5 | B5:.25 E6:.25 C6:.25 E6:.25 B5:.5 r:.5 |
              r:.5 G5:.25 E5:.25 G5:.5 F#5:.5 | C6:.5 B5:.5 G6:.25 G6:.25 G6:.5 | F#6:.25 F#6:.25 F#6:.5 E6:.25 E6:.25 E6:.5 | D#6:.25 F#6:.25 E6:.25 F#6:.25 D#6:.5 r:.5`,
        cold: `Em:2 | Em:1 E7:1 | A:1 Am:1 | Em:1 B7:1 | Em:2 | Am:1 Em:1 | B7:1 Em:1 | B7:2`,
        warm: `C:2 | Em:1 E7:1 | A:1 Am:1 | Em:1 B7:1 | C:2 | Am:1 G:1 | D:1 C:1 | B7:2`,
      },
      B: {   // 原谱第 13–20 小节
        mel: `r:.5 G6:.25 E6:.25 G6:.5 F#6:.5 | D#6:.5 E6:.5 D6:.25 D6:.25 D6:.5 | C#6:.25 C#6:.25 C#6:.5 C6:.25 C6:.25 C6:.5 | B5:.25 E6:.25 C6:.25 E6:.25 B5:.5 r:.5 |
              r:.5 E6:.25 C#6:.25 E6:.5 D#6:.5 | r:.5 D6:.25 B5:.25 D6:.5 C#6:.5 | r:.5 C6:.25 A5:.25 C6:.5 B5:.5 | r:.5 B5:.125 D#6:.125 F#6:.125 B6:.125 E6:.5 B6:.5`,
        cold: `Em:2 | Em:1 E7:1 | A:1 Am:1 | Em:1 B7:1 | F#7:1.5 B:.5 | E7:1.5 A:.5 | D7:1.5 G:.5 | B7:2`,
        warm: `C:2 | Em:1 E7:1 | A:1 Am:1 | Em:1 B7:1 | F#7:1.5 B:.5 | E7:1.5 A:.5 | D7:1.5 G:.5 | B7:2`,
      },
    },
  },
  carol: {
    id: 5, name: '钟声颂', orig: 'Carol of the Bells · Щедрик', unit: 'q', bar: 3, beat: 3, sub: 1, pulse: 0.5, lapUnits: 48, pickup: 0,
    transpose: 5, home: 'minor', lapSeconds: [17, 14.5, 12.5], form: ['A', 'A2', 'B', 'A2'], intro: { type: 'quote', sec: 'A', from: 0, to: 6 },
    ending: { from: 42, mel: 'Bb4:1 A4:.5 Bb4:.5 G4:1 | G4:3', warm: 'Gm:3 | G:3', cold: 'Gm:3 | Gm:3' },
    sections: {
      A: {   // 原谱第 1–16 小节的前半：四音动机，下面的声部一层层进来（低音线 G F Eb D 取自中音声部）
        mel: `Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 |
              Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 |
              Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 |
              Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1`,
        cold: `Gm:3 | Gm:3 | Gm:3 | Gm:3 | Gm:3 | Gm/F:3 | Eb:3 | Gm/D:3 | Gm:3 | Gm/F:3 | Eb:3 | Gm/D:3 | Gm:3 | Gm/F:3 | Eb:3 | Gm/D:3`,
        warm: `Bb:3 | Bb:3 | Bb:3 | Bb:3 | Bb:3 | Gm:3 | Eb:3 | F:3 | Bb:3 | Gm:3 | Eb:3 | F:3 | Bb:3 | Gm:3 | Eb:3 | F:3`,
      },
      A2: {  // 同一个动机，和声换成原谱第 13–16 小节男高音 / 男低音进来之后的 Eb Bb Cm Gm
        mel: `Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 |
              Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 |
              Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 |
              Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1`,
        cold: `Gm:3 | Gm/F:3 | Eb:3 | Gm/D:3 | Eb:3 | Gm/Bb:3 | Cm:3 | Gm:3 | Gm:3 | Gm/F:3 | Eb:3 | Gm/D:3 | Eb:3 | Gm/Bb:3 | Cm:3 | Gm:3`,
        warm: `Bb:3 | Gm:3 | Eb:3 | F:3 | Eb:3 | Bb/D:3 | Cm:3 | F:3 | Bb:3 | Gm:3 | Eb:3 | F:3 | Eb:3 | Bb/D:3 | Cm:3 | F:3`,
      },
      B: {   // 原谱第 17–32 小节：高三度的动机 ×4 → 高音下行 → 两次音阶上行 → 回到动机
        mel: `D5:1 C5:.5 D5:.5 Bb4:1 | D5:1 C5:.5 D5:.5 Bb4:1 | D5:1 C5:.5 D5:.5 Bb4:1 | D5:1 C5:.5 D5:.5 Bb4:1 |
              G5:1 G5:.5 G5:.5 F5:.5 Eb5:.5 | D5:1 D5:.5 D5:.5 C5:.5 Bb4:.5 | C5:1 C5:.5 C5:.5 D5:.5 C5:.5 | G4:1 G4:.5 G4:.5 G4:1 |
              D4:.5 E4:.5 F#4:.5 G4:.5 A4:.5 Bb4:.5 | C5:.5 D5:.5 C5:1 Bb4:1 | D4:.5 E4:.5 F#4:.5 G4:.5 A4:.5 Bb4:.5 | C5:.5 D5:.5 C5:1 Bb4:1 |
              Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1 | Bb4:1 A4:.5 Bb4:.5 G4:1`,
        cold: `Gm:3 | Gm:3 | Eb/G:3 | Gm:3 | Gm:3 | Bb:3 | Cm:3 | Gm:3 | D:3 | Gm/D:3 | D:3 | Gm/D:3 | Gm/F:3 | Eb:3 | Gm/D:3 | Cm:3`,
        warm: `Bb:3 | Gm:3 | Eb:3 | F:3 | Eb:3 | Bb:3 | F:3 | Gm:3 | D:3 | Gm/D:3 | D:3 | Gm/D:3 | Bb:3 | Gm:3 | Eb:3 | F:3`,
      },
    },
  },
  green: {
    id: 6, name: '绿袖子', orig: 'Greensleeves · What Child Is This', unit: 'e', bar: 6, beat: 3, sub: 1, pulse: 0.5, lapUnits: 48, pickup: 1,
    transpose: 5, home: 'minor', lapSeconds: [17, 14.5, 12.5], form: ['A', 'B', 'A', 'B'], intro: { type: 'quote', sec: 'B', from: 36, to: 48 },
    ending: { from: 42, mel: 'A4:6', warm: 'A:6', cold: 'Am:6' },
    sections: {
      A: {   // Alas, my love…（弱起 A 记在每段最后一个八分）
        mel: `C5:2 D5:1 E5:1.5 F#5:.5 E5:1 | D5:2 B4:1 G4:1.5 A4:.5 B4:1 | C5:2 A4:1 A4:1.5 G#4:.5 A4:1 | B4:2 G#4:1 E4:2 A4:1 |
              C5:2 D5:1 E5:1.5 F#5:.5 E5:1 | D5:2 B4:1 G4:1.5 A4:.5 B4:1 | C5:1.5 B4:.5 A4:1 G#4:1.5 F#4:.5 G#4:1 | A4:3 A4:2 r:1`,
        cold: `Am:6 | G:6 | Am:6 | E:6 | Am:6 | G:6 | Am:3 E:3 | Am:6`,
        warm: `C:6 | G:6 | F:6 | E:6 | C:6 | G:6 | Am:3 E:3 | Am:6`,
      },
      B: {   // Greensleeves was all my joy…
        mel: `G5:3 G5:1.5 F#5:.5 E5:1 | D5:2 B4:1 G4:1.5 A4:.5 B4:1 | C5:2 A4:1 A4:1.5 G#4:.5 A4:1 | B4:2 G#4:1 E4:3 |
              G5:3 G5:1.5 F#5:.5 E5:1 | D5:2 B4:1 G4:1.5 A4:.5 B4:1 | C5:1.5 B4:.5 A4:1 G#4:1.5 F#4:.5 G#4:1 | A4:5 A4:1`,
        cold: `C:6 | G:6 | Am:6 | E:6 | C:6 | G:6 | Am:3 E:3 | Am:6`,
        warm: `C:6 | G:6 | F:6 | E:6 | C:6 | G:6 | Am:3 E:3 | A:6`,
      },
    },
  },
};
export const SONG_ORDER = ['silent', 'jingle', 'wewish', 'sugar', 'carol', 'green'];

// ———————————————————————————————————————————————————————————————————————————————
// 以下是真引擎加的（E 线旋律版，docs/m2-contract-changes/E-melody-spec.md §2 §8 §11-A）：解析 / 校验、选歌推荐、旋律校验和。
// 上面的数据从 lab/review/round10-旋律/songs.js 原样搬来；改数据要同时改 MELODY_SUM（自测会拦）。

/** 歌号 → 键（'silent' …）；只许往后追加 */
export const SONG_IDS = Object.freeze(Object.fromEntries(SONG_ORDER.map((k) => [SONGS[k].id, k])));
export const SONG_COUNT = SONG_ORDER.length;
/** 歌号（1–15）→ 歌的数据；不认识的号 → null */
export function songById(id) { const k = SONG_IDS[id]; return k ? SONGS[k] : null; }

const mod = (a, n) => ((a % n) + n) % n;
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function noteMidi(name) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error('音名不对：' + name);
  return 12 * (+m[3] + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
const QUAL = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], dim: [0, 3, 6] };
/** 'Gm/F' → { sym, root, bass, iv, minor }（音级 0–11，未移调） */
export function parseChord(sym) {
  const m = /^([A-G])([#b]?)(m7|maj7|m|7|dim)?(?:\/([A-G])([#b]?))?$/.exec(sym);
  if (!m) throw new Error('和弦不对：' + sym);
  const root = mod(PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0), 12);
  const iv = QUAL[m[3] || ''];
  const bass = m[4] ? mod(PC[m[4]] + (m[5] === '#' ? 1 : m[5] === 'b' ? -1 : 0), 12) : root;
  return { sym, root, bass, iv, minor: iv[1] === 3 };
}
function parseLine(str, bar, what, isChord) {
  const out = [];
  let u = 0;
  const bars = str.split('|').map((s) => s.trim()).filter(Boolean);
  bars.forEach((b, bi) => {
    let sum = 0;
    for (const tok of b.split(/\s+/)) {
      const [a, d0] = tok.split(':');
      const d = parseFloat(d0);
      if (!(d > 0)) throw new Error(`${what} 第 ${bi + 1} 小节时值不对：${tok}`);
      if (isChord) out.push({ u, d, ...parseChord(a) });
      else if (a !== 'r') out.push({ u, d, midi: noteMidi(a) });
      u += d; sum += d;
    }
    if (Math.abs(sum - bar) > 1e-6) throw new Error(`${what} 第 ${bi + 1} 小节时值之和 ${sum} ≠ ${bar}`);
  });
  return { list: out, len: u };
}
const parsed = new Map();
/**
 * 校验并展开一首歌（结果按对象缓存）：每段旋律 / 两套和声都必须逐小节时值对、正好一圈长；结尾改写从 ending.from 起补满一圈。
 * 返回 { ...song, sec: { A: { mel: [{u,d,midi}], warm: [{u,d,sym,root,bass,iv,minor}], cold } }, end: { from, mel, warm, cold } | null }。不通过就抛错。
 */
export function parseSong(song) {
  if (song && song.sec) return song;
  if (parsed.has(song)) return parsed.get(song);
  const S = { ...song, sec: {}, end: null };
  for (const k of ['unit', 'bar', 'beat', 'sub', 'pulse', 'lapUnits', 'transpose', 'home', 'lapSeconds', 'form', 'intro', 'sections']) if (song[k] == null) throw new Error(`${song.name} 缺 ${k}`);
  if (Math.abs(song.lapUnits / song.bar - Math.round(song.lapUnits / song.bar)) > 1e-9) throw new Error(`${song.name} 一圈不是整小节`);
  for (const [k, s] of Object.entries(song.sections)) {
    const mel = parseLine(s.mel, song.bar, `${song.name} ${k} 旋律`, false);
    const warm = parseLine(s.warm, song.bar, `${song.name} ${k} 暖和声`, true);
    const cold = parseLine(s.cold, song.bar, `${song.name} ${k} 冷和声`, true);
    for (const [n, x] of [['旋律', mel], ['暖和声', warm], ['冷和声', cold]]) if (Math.abs(x.len - song.lapUnits) > 1e-6) throw new Error(`${song.name} ${k} ${n} 长 ${x.len} ≠ 一圈 ${song.lapUnits}`);
    S.sec[k] = { mel: mel.list, warm: warm.list, cold: cold.list };
  }
  for (const f of song.form) if (!S.sec[f]) throw new Error(`${song.name} form 里的 ${f} 没有这一段`);
  if (song.form.length !== 4) throw new Error(`${song.name} form 必须 4 圈`);
  if (song.intro.type === 'quote' && (!S.sec[song.intro.sec] || !(song.intro.to > song.intro.from))) throw new Error(`${song.name} 前奏引用不对`);
  if (song.ending) {
    const e = song.ending;
    const part = (str, what, ch) => { const r = parseLine(str, song.bar, song.name + what, ch); if (Math.abs(r.len - (song.lapUnits - e.from)) > 1e-6) throw new Error(`${song.name}${what} 长 ${r.len} ≠ ${song.lapUnits - e.from}`); return r.list; };
    S.end = { from: e.from, mel: part(e.mel, ' 结尾旋律', false), warm: part(e.warm, ' 结尾暖', true), cold: part(e.cold, ' 结尾冷', true) };
    for (const k of ['mel', 'warm', 'cold']) for (const x of S.end[k]) x.u += e.from;
  }
  parsed.set(song, S);
  return S;
}

/**
 * 旋律校验和（§11-A）：每段（按段名排序）+ 结尾的「音高:时值」序列，FNV-1a 32 位。
 * 数据和 §2.2 的来源逐音对过之后写死在 MELODY_SUM 里；有人改了音或时值，自测就不过。
 */
export function melodyChecksum(song) {
  const S = parseSong(song);
  const parts = Object.keys(S.sec).sort().map((k) => k + '=' + S.sec[k].mel.map((n) => `${n.midi}:${+n.d.toFixed(4)}`).join(','));
  if (S.end) parts.push('end@' + S.end.from + '=' + S.end.mel.map((n) => `${n.midi}:${+n.d.toFixed(4)}`).join(','));
  let h = 0x811c9dc5;
  for (const c of parts.join('|')) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
export const MELODY_SUM = Object.freeze({ silent: '6c8e2fde', jingle: '7037fda6', wewish: '616ff76f', sugar: '34b2606f', carol: '16868fdd', green: '4e410af1' });

/**
 * 选歌推荐（§8.1，纯函数，确定性）。features = {
 *   snow, grass, water, path, ice（各自占刷过格子的比例，花算草）, flower（花占刷过格子的比例，可省）,
 *   n（发声件数）, k: { 种类: 件数 }, top（奇观：'eve' | 'festive' | 'aurora' | null） }
 * 返回歌号 1–6。先看奇观；否则按表打分取最高，平分取表里靠前的；空盒子（没刷、没摆）= 平安夜。
 */
export function suggestSong(f = {}) {
  const top = f.top || null;
  if (top === 'eve') return 1;
  if (top === 'aurora') return 5;
  if (top === 'festive') return 2;
  const g = (x) => (Number.isFinite(x) ? x : 0);
  const snow = g(f.snow), grass = g(f.grass), water = g(f.water), path = g(f.path), ice = g(f.ice), flower = g(f.flower), n = g(f.n);
  const K = f.k || {}, k = (name) => g(K[name]);
  if (snow + grass + water + path + ice <= 0 && n <= 0) return 1;
  const b = (c) => (c ? 1 : 0);
  const score = [
    [1, 2 * snow + 1 * b(n <= 8) + 0.3 * k('lamp') + 0.5 * k('star')],
    [2, 2 * path + 0.4 * (k('stone') + k('bridge')) + 1 * b(n >= 14) + 0.5 * grass],
    [3, 1.2 * grass + 0.5 * k('gift') + 0.2 * k('tree') + 0.5 * b(n >= 10)],
    [4, 1.5 * ice + 0.6 * k('lily') + 0.3 * k('star') + 0.8 * b(grass > 0 && flower >= 0.5 * grass)],
    [5, 1.5 * snow + 0.4 * k('snowman') + 1 * b(n >= 14)],
    [6, 2.2 * water + 0.4 * k('bird') + 0.8 * b(n <= 12)],
  ];
  let best = score[0];
  for (const s of score) if (s[1] > best[1] + 1e-9) best = s;
  return best[0];
}
