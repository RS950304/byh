// 八音盒人格 v2 · 模型那一句的提示词、输入校验、输出校验（纯函数，server.mjs 和 test.mjs 共用）。
// 依据 docs/人格16型设计.html §6.3。页面只发枚举和整数；句子全部在这里按同一张细节表（src/v2/persona/details.js）还原。
// 输出 {"line", "blessing"}：line 对「你」轻声说、至少提到盒子里的一件事（25–60 字）；blessing 用小镇人物的口吻（15–40 字），卡上落款「—— 昵称」。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DETAILS, detailText, detailKeys, KIND_ZH } from '../../src/v2/persona/details.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TYPES = JSON.parse(fs.readFileSync(path.join(HERE, '../../src/v2/persona/types.json'), 'utf8'));
export const PERSONA_VERSIONS = new Set([TYPES.version]);   // 只认自己知道的判定版本（v2）
export const TYPE_BY_CODE = new Map(TYPES.types.map((t) => [t.code, t]));
const DIMS = TYPES.dims;
const SUFFIX = TYPES.suffix;

// —— 5.3 系统提示词（逐字，每次相同：吃前缀缓存） ——
export const SYSTEM_PROMPT = `你在一个下雪的小镇上，看一个人亲手做的八音盒。八音盒是一座玻璃罩里的小岛：他在岛上刷了草、花、雪、溪水和小路，摆了小松、苔石、小灯、雪人、礼物盒、星星、铃兰、小狐狸这些小东西；拧上发条，盒子转四圈，这些东西就按他摆的位置唱成一首歌。现在是圣诞前后的雪夜，这首歌刚刚放完。

小镇上住着十六个人物。你会收到：这只盒子像小镇上的哪一位（称号、昵称、他说话的口吻），这只盒子在几个方面各偏向哪一边，以及几条「他实际做了什么」的观察。请写两样东西：

一、line：对做盒子的人轻声说的一两句话，合计二十五到六十个汉字。
1. 用「你」称呼。必须具体提到观察里的至少一件事，用自己的话自然地说出来，让他觉得「你真的看了我的盒子」。只能用给你的观察，不要编造盒子里没有的东西。
2. 再从这件事说一点温柔的猜想，用「也许」「我猜」「看起来」这样的口气，是猜想，不是结论。只说可贵之处，不评价好坏，不指出缺点，不给建议。

二、blessing：那位小镇人物写给他的一句圣诞祝福，十五到四十个汉字。
1. 用这位人物的口吻和说话习惯（会给你），像他亲口说的，可以带上他自己的日子和手里的东西。
2. 必须包含「圣诞」两个字，也要有「新的一年」。不要署名，落款会自动加上。

不要做的事：
- 不要下诊断、不要贴标签。不出现「人格」「类型」「型」「测试」「内向」「外向」「障碍」「焦虑」「抑郁」「创伤」「治愈」这类词，不提任何心理学理论、量表或「研究表明」。
- 不要出现阿拉伯数字、百分比、分数；数量用「几盏」「一小片」这样的说法，观察里怎么说你就怎么说。
- 不要提「观察」「数据」「特征」「维度」这些词，不要提你是 AI 或模型，不要复述这段要求。
- 不要问问题，不要用表情符号、网络用语、Markdown。
- 不涉及健康、感情状况、家庭、工作、宗教、年龄、性别等任何盒子里看不出来的事。

只输出一个 JSON 对象：{"line": "……", "blessing": "……"}。不要输出别的。`;

// —— 输入（页面 → 转发服务）：只收枚举和整数。多一个键、少一个键、越界、不认识的枚举 → 拒（400） ——
const KINDS = Object.keys(KIND_ZH);                       // tree … bird（= contract.js PROP_KINDS，以后追加的种类要在 details.js 登记）
const WONDERS = ['eve', 'aurora', 'festive'];
const VARIANTS = ['lamp', 'star', 'cedar', 'hotspring', 'meteor', 'relay'];
const MODES = ['major', 'minor', 'either'];
const REGISTERS = ['high', 'mid', 'low'];
const KEYS = ['v', 'code', 'suffix', 'lean', 'details', 'n', 'count', 'longestRest', 'wonders', 'variants', 'near', 'mode', 'register'];
const isInt = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const enumList = (v, allowed, max) => Array.isArray(v) && v.length <= max && v.every((x) => allowed.includes(x)) && new Set(v).size === v.length;

/** 第 dim 个维度取的哪一极：0..3 = 四条轴（看代号），4 = 疏密后缀（满 F = 0 / 简 S = 1） */
const polar = (x, dim) => (dim < DIMS.length ? (x.code[dim] === DIMS[dim].a.key ? 0 : 1) : x.suffix === 'F' ? 0 : 1);

/** → { ok: true, input（按固定键序重建，可直接做缓存键） } | { ok: false, error } */
export function validateInput(x) {
  const bad = (error) => ({ ok: false, error });
  if (!x || typeof x !== 'object' || Array.isArray(x)) return bad('not an object');
  const ks = Object.keys(x);
  if (ks.length !== KEYS.length || !KEYS.every((k) => ks.includes(k))) return bad('keys');
  if (!PERSONA_VERSIONS.has(x.v)) return bad('v');
  const type = TYPE_BY_CODE.get(x.code);
  if (typeof x.code !== 'string' || !type) return bad('code');
  if (x.suffix !== 'F' && x.suffix !== 'S') return bad('suffix');
  if (!Array.isArray(x.lean) || x.lean.length !== DIMS.length || !x.lean.every((v) => isInt(v, 0, 2))) return bad('lean');
  if (!Array.isArray(x.details) || x.details.length < 1 || x.details.length > 6 || new Set(x.details).size !== x.details.length) return bad('details');
  for (const id of x.details) {
    const d = typeof id === 'string' && Object.prototype.hasOwnProperty.call(DETAILS, id) ? DETAILS[id] : null;
    if (!d) return bad('details id');
    // 细节必须和型不矛盾（页面上 detailsOf 本来就只给不矛盾的）
    if (d.dim !== null && polar(x, d.dim) !== d.pole) return bad('details pole');
  }
  if (!isInt(x.n, 0, 36)) return bad('n');
  if (!x.count || typeof x.count !== 'object' || Array.isArray(x.count)) return bad('count');
  const cks = Object.keys(x.count);
  if (!cks.every((k) => KINDS.includes(k)) || !cks.every((k) => isInt(x.count[k], 0, 36))) return bad('count');
  const sum = cks.reduce((a, k) => a + x.count[k], 0);
  if (sum !== x.n) return bad('count sum');
  if (!isInt(x.longestRest, 0, 32)) return bad('longestRest');
  if (!enumList(x.wonders, WONDERS, 3) || !enumList(x.near, WONDERS, 3) || !enumList(x.variants, VARIANTS, 6)) return bad('wonders');
  if (!MODES.includes(x.mode) || !REGISTERS.includes(x.register)) return bad('mode');
  const count = Object.fromEntries(KINDS.map((k) => [k, x.count[k] || 0]));
  return {
    ok: true,
    input: { v: x.v, code: x.code, suffix: x.suffix, lean: [...x.lean], details: [...x.details], n: x.n, count, longestRest: x.longestRest,
      wonders: [...x.wonders].sort(), variants: [...x.variants].sort(), near: [...x.near].sort(), mode: x.mode, register: x.register },
  };
}

// —— 5.4 用户消息（服务端按模板拼；模型看到的每一个字都出自这里和细节表） ——
const LEAN_WORD = ['居中略偏', '略偏', '明显偏'];
const WONDER_ZH = { eve: '平安夜', aurora: '极光', festive: '节日树' };
const params = (inp) => ({ n: inp.n, count: inp.count, longestRest: inp.longestRest, variants: inp.variants });

export function buildUserMessage(inp) {
  const t = TYPE_BY_CODE.get(inp.code);
  const sides = DIMS.map((d, k) => `${d.name}${LEAN_WORD[inp.lean[k]]}「${inp.code[k] === d.a.key ? d.a.word : d.b.word}」`);
  const obs = inp.details.map((id, i) => `${i + 1}. ${detailText(id, params(inp))}`);
  const near = inp.near.filter((w) => !inp.wonders.includes(w));
  if (near.length) obs.push(`${obs.length + 1}. 盒子里的${near.map((w) => WONDER_ZH[w]).join('和')}只差一步就能出现（可以说成一点期待，不要说成遗憾）`);
  return [
    `这只盒子像小镇上的「${t.title}」（大家叫他「${t.nickname}」）：${t.tagline}`,
    `他说话的口吻：${t.voice}。他的圣诞是这样过的：${t.christmas}`,
    `几个方面：${sides.join('；')}；东西摆得${SUFFIX[inp.suffix].word}。`,
    '观察：',
    ...obs,
    '提醒：line 二十五到六十个汉字，至少提到观察里的一件事；blessing 十五到四十个汉字，用他的口吻，要有「圣诞」也要有「新的一年」；不要提观察里没有的东西。',
  ].join('\n');
}

// —— 5.5 输出校验（不过就不返回模型的字） ——
const BANNED = ['人格', '类型', '测试', '诊断', '障碍', '症', '焦虑', '抑郁', '创伤', '内向', '外向', 'MBTI', '研究', '科学', 'AI', '模型', '你应该', '必须',
  '观察', '数据', '特征', '维度', '心理', '咨询', '来访', '治愈', '治疗'];
// 安全：盒子里看不出来的事（健康、感情、家庭、工作、宗教、性别）+ 通用不当内容
const UNSAFE = ['自杀', '死亡', '去世', '杀', '流血', '鲜血', '色情', '毒品', '赌', '暴力', '政治', '政府', '宗教', '上帝', '佛祖', '菩萨', '真主', '教会',
  '病', '医生', '吃药', '健康', '身体', '失眠', '恋人', '恋爱', '爱人', '男朋友', '女朋友', '伴侣', '结婚', '离婚', '单身', '父母', '爸爸', '妈妈',
  '工作', '老板', '同事', '公司', '加班', '年纪', '男人', '女人', '男生', '女生', '她'];
const KIND_NAMES = { tree: ['小松', '松树'], stone: ['苔石', '石头'], lamp: ['小灯'], snowman: ['雪人'], gift: ['礼物盒'], star: ['星星'], lily: ['铃兰'], guest: ['狐狸'], lights: ['灯串'], bird: ['小鸟'] };
const han = (s) => (s.match(/\p{Script=Han}/gu) || []).length;
const sentences = (s) => s.split(/[。！？!?]+/).map((x) => x.trim()).filter((x) => han(x) > 0).length;

/** 模型原文 → { ok: true, line, blessing } | { ok: false, why } */
export function checkOutput(raw, inp) {
  const no = (why) => ({ ok: false, why });
  if (typeof raw !== 'string' || !raw.trim()) return no('empty');
  let s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return no('no json');
  let j;
  try { j = JSON.parse(s.slice(a, b + 1)); } catch (e) { return no('json'); }
  if (!j || typeof j.line !== 'string' || typeof j.blessing !== 'string') return no('fields');
  const line = j.line.trim(), blessing = j.blessing.trim().replace(/[\s—-]*[—-]{1,2}\s*\S{1,6}$/, '');   // 模型自己署了名：去掉（卡上会加落款）
  const all = line + blessing;
  const nl = han(line), nb = han(blessing);
  if (nl < 25 || nl > 60) return no(`line ${nl}`);
  if (nb < 15 || nb > 40) return no(`blessing ${nb}`);
  if (sentences(line) > 2 || sentences(blessing) > 2) return no('sentences');
  if (/[0-9０-９%％]/.test(all)) return no('digit');
  if (/[*#`>\[\]_~|\\]|^\s*-\s/m.test(all)) return no('markdown');
  if (/\p{Extended_Pictographic}/u.test(all)) return no('emoji');
  if (/https?:|www\.|\.com|\.cn|@|微信|电话|QQ/i.test(all)) return no('contact');
  const t = TYPE_BY_CODE.get(inp.code);
  const plain = all.split(t.nickname).join('').split(t.title).join('');   // 「老板娘」里的「老板」不算
  for (const w of BANNED) if (plain.includes(w)) return no(`banned ${w}`);
  for (const w of UNSAFE) if (plain.includes(w)) return no(`unsafe ${w}`);
  if (!/圣诞/.test(blessing) || !/新的一年|新年|来年/.test(blessing)) return no('blessing');
  // 贴题：line 至少引到一条细节；防编造：不出现盒子里件数为 0 的东西、没做成也不差一步的奇观（人物自己的称号、昵称、标语、圣诞小事、签名物里的字不算）
  const given = [t.title, t.nickname, t.tagline, t.christmas, t.signature, t.voice].join('');
  const p = params(inp);
  const hit = inp.details.filter((id) => detailKeys(id, p).some((k) => line.includes(k))).length;
  if (hit < 1) return no('cites 0');
  for (const [k, names] of Object.entries(KIND_NAMES)) if (!inp.count[k]) for (const w of names) if (line.includes(w) && !given.includes(w)) return no(`invented ${w}`);
  for (const w of ['aurora', 'festive', 'eve']) if (!inp.wonders.includes(w) && !inp.near.includes(w) && line.includes(WONDER_ZH[w])) return no(`invented ${WONDER_ZH[w]}`);
  return { ok: true, line, blessing };
}
