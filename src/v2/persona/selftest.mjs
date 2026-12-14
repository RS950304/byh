// 八音盒人格 v2 自测：node src/v2/persona/selftest.mjs
//   文案表（16 型、家族、最合拍互为一对、祝福口径、立绘都在）、确定性（逐字相同、与立件顺序和 id 无关、链接往返同型）、
//   16 型都到得了、门槛与分档、不出卡的两种情况、细节与型不矛盾、离线句长度、模型输入过得了转发服务的校验、起步盒参照。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CELLS, OUT, PROP_KINDS, MAX_PROPS } from '../contract.js';
import { PX, PZ, forCells } from '../react/geom.js';
import { encodeBox3, decodeBox3, inside, sym } from '../data/codec3.js';
import {
  PERSONA_VERSION, DIMS, SUFFIX, MIN_SOLO, gAt, scoresOf, classify, personaOf, typeOf, detailsOf, fallbackReading, modelInput,
  familyOf, matchOf, echoOf, demoRef, LINE_MAX, DEMO_REF_CODE,
} from './classify.js';
import { validateInput } from '../../../server/wish/prompt.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const TYPES = JSON.parse(fs.readFileSync(path.join(HERE, 'types.json'), 'utf8'));
const types = TYPES.types;

const results = [];
let cur = null;
function test(name, fn) { cur = { name, ok: true, notes: [] }; try { fn(); } catch (e) { cur.ok = false; cur.notes.push(String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ')); } results.push(cur); }
function ok(c, msg) { if (!c) throw new Error(msg || 'assert'); }
function eq(a, b, msg) { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${msg || 'eq'}: ${String(A).slice(0, 160)} ≠ ${String(B).slice(0, 160)}`); }
const note = (s) => cur.notes.push(s);
const han = (t) => (t.match(/\p{Script=Han}/gu) || []).length;

// —— 造盒子 ——
const KI = { none: 0, grass: 1, snow: 2, water: 3, flower: 4, path: 5, snowgrass: 6 };
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function makeGrid(kind = 'grass') { const g = new Uint8Array(CELLS).fill(OUT); for (let n = 0; n < CELLS; n++) if (inside(n % 48, (n / 48) | 0)) g[n] = sym(KI[kind], 0); return g; }
function disc(g, x, z, r, kind, lv = 0) { forCells(x, z, r * r, (n) => { if (g[n] !== OUT) g[n] = sym(KI[kind], lv); }); return g; }
const BASE8 = PROP_KINDS.slice(0, 8);   // 自测只用头八种（之后追加的挂件种类由求值器自己的自测管）
/** 五花八门的随机盒：底色、几片地、件数、三种摆法（撒开 / 扎堆 / 按拍重复）都随机 */
function randomBox(seed) {
  const R = rng(seed);
  const g = makeGrid(['grass', 'snow', 'none', 'snowgrass'][(R() * 4) | 0]);
  const nd = 2 + ((R() * 8) | 0);
  for (let k = 0; k < nd; k++) { const s = (R() * 32) | 0, q = (R() * 210) | 0; disc(g, PX[s * 256 + q], PZ[s * 256 + q], 0.5 + R() * 2.2, ['grass', 'snow', 'water', 'flower', 'path', 'snowgrass'][(R() * 6) | 0], R() < 0.2 ? 1 : R() < 0.2 ? 2 : 0); }
  const n = (R() * (MAX_PROPS + 1)) | 0, mode = (R() * 3) | 0, props = [];
  const fav = BASE8[(R() * 8) | 0], lag = [2, 4, 8][(R() * 3) | 0], ring = 60 + ((R() * 130) | 0);
  let c0 = (R() * 32) | 0, q0 = 60 + ((R() * 130) | 0);
  for (let k = 0; k < n; k++) {
    const kind = R() < 0.45 ? fav : BASE8[(R() * 8) | 0];
    if (mode === 0) props.push({ kind, step: (R() * 32) | 0, rq: 40 + ((R() * 180) | 0) });
    else if (mode === 1) { if (R() < 0.2) { c0 = (R() * 32) | 0; q0 = 60 + ((R() * 130) | 0); } props.push({ kind, step: (c0 + ((R() * 3) | 0) + 31) % 32, rq: q0 + ((R() * 50) | 0) - 25 }); }
    else props.push({ kind: R() < 0.8 ? fav : kind, step: (k * lag) % 32, rq: ring + ((R() * 9) | 0) - 4 + 30 * ((k * lag / 32) | 0) });
  }
  return { grid: g, props };
}
const shuffle = (a, R) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [b[i], b[j]] = [b[j], b[i]]; } return b; };

const BOXES = Array.from({ length: 400 }, (_, i) => randomBox(1000 + i));
const P = BOXES.map((b) => personaOf(b));

// ———————————————————————— 1 文案表 ————————————————————————
test('types.json：16 型，code 顺序 = index，四个字与代号一致', () => {
  eq(TYPES.version, PERSONA_VERSION, '版本');
  eq(types.length, 16);
  const want = [];
  for (let i = 0; i < 16; i++) want.push(DIMS.map((d, k) => (((i >> (3 - k)) & 1) ? d.b.key : d.a.key)).join(''));
  eq(types.map((t) => t.code), want, 'code 顺序');
  for (const t of types) {
    eq(t.index, types.indexOf(t), `${t.code} index`);
    eq(t.zh, [...t.code].map((ch, k) => (ch === DIMS[k].a.key ? DIMS[k].a.zh : DIMS[k].b.zh)).join(''), `${t.code} zh`);
  }
});
test('称号、昵称不重复；每型五个形容词；家族与代号一致；最合拍互为一对', () => {
  eq(new Set(types.map((t) => t.title)).size, 16, '称号');
  eq(new Set(types.map((t) => t.nickname)).size, 16, '昵称');
  for (const t of types) {
    ok(t.title.length >= 4 && t.title.length <= 5, `${t.code} 称号字数`);
    eq(t.adjectives.length, 5, `${t.code} 形容词`);
    eq(TYPES.families[t.family], { ...TYPES.families[t.family] }, 'family');
    eq(TYPES.families[t.family].name, familyOf(t.code).name, `${t.code} 家族`);
    const m = typeOf(types, matchOf(t.code));
    eq(m.code, t.match.code, `${t.code} 最合拍`); eq(m.title, t.match.title, `${t.code} 最合拍称号`);
    eq(matchOf(m.code), t.code, `${t.code} 互为一对`);
  }
});
test('默认祝福：角色口吻，15–40 个汉字，有「圣诞」和「新的一年」，没有数字；voice ≤ 30 字', () => {
  for (const t of types) {
    const n = han(t.blessing);
    ok(n >= 15 && n <= 40, `${t.code} 祝福 ${n} 字`);
    ok(/圣诞/.test(t.blessing) && /新的一年/.test(t.blessing), `${t.code} 祝福口径`);
    ok(!/[0-9]/.test(t.blessing + t.tagline), `${t.code} 数字`);
    ok(t.voice.length <= 30, `${t.code} voice`);
  }
});
test('立绘：public/ui/persona/<code>.webp 16 张都在', () => {
  for (const t of types) ok(fs.existsSync(path.join(ROOT, 'public/ui/persona', `${t.code.toLowerCase()}.webp`)), t.code);
});

// ———————————————————————— 2 判定 ————————————————————————
test('400 个随机盒：两次计算逐字相同；打乱立件顺序后逐字相同', () => {
  for (let i = 0; i < BOXES.length; i++) {
    const b = BOXES[i], a = P[i];
    eq(personaOf(b).cls, a.cls, `#${i} 两次`);
    const R = rng(i + 7);
    eq(personaOf({ grid: b.grid, props: shuffle(b.props, R) }).cls, a.cls, `#${i} 打乱`);
  }
});
test('链接往返：编码再解码，型、后缀、分数完全一样', () => {
  for (let i = 0; i < 120; i++) {
    const d = decodeBox3(encodeBox3({ grid: BOXES[i].grid, props: BOXES[i].props.map((p) => ({ ...p, r: p.rq * 0.03, yaw: 0 })), speed: 1 }));
    ok(d.ok, `#${i} 解码`);
    const c = personaOf(d.box).cls;
    eq([c.code, c.suffix, c.scores], [P[i].cls.code, P[i].cls.suffix, P[i].cls.scores], `#${i}`);
  }
});
test('16 型都到得了（随机盒里每一型至少一只够格）', () => {
  // 随机压力盒不像人做的（round13 §3.3：同种扎堆、随手撒点），所以多造一些；真分布看 lab/review/round13-人格16型/check-v2.mjs
  const seen = new Map();
  for (let i = 0; i < 2000 && seen.size < 16; i++) { const p = i < P.length ? P[i] : personaOf(randomBox(1000 + i)); if (p.cls.eligible) seen.set(p.cls.code, (seen.get(p.cls.code) || 0) + 1); }
  // 随机生成器造不出「匀开 + 碰出很多变化」：补一只手搭的（外圈六盏灯各压一小片雪，旁边各配一件东西）
  if (!seen.has('WDOX')) {
    const g = makeGrid('grass'), props = [];
    for (let i = 0; i < 6; i++) { const st = i * 5 + (i > 2 ? 1 : 0), rq = i % 2 ? 180 : 120; disc(g, PX[st * 256 + rq], PZ[st * 256 + rq], 1.2, 'snow'); props.push({ kind: 'lamp', step: st, rq }, { kind: 'lily', step: (st + 2) % 32, rq }); }
    const p = personaOf({ grid: g, props }); if (p.cls.eligible) seen.set(p.cls.code, 1); note(`手搭的小邮差盒：${p.cls.code}`);
  }
  note(`出现 ${seen.size} 型；没出现：${types.map((t) => t.code).filter((c) => !seen.has(c)).join(' ') || '无'}`);
  eq(seen.size, 16, '型数');
});
test('门槛：每条轴「分数 ≥ 门槛」取第一极；聚散按件数分档；index 与 code 一致', () => {
  eq([0, 8, 9, 14, 15, 20, 21, 36].map(gAt), [15, 15, 7, 7, -1, -1, -6, -6], '分档');
  for (const p of P) {
    const { cls, features: f } = p, s = scoresOf(f);
    DIMS.forEach((d, k) => { const at = d.at === null ? gAt(f.n) : d.at; eq(cls.bits[k], s[d.score] >= at ? 0 : 1, `${d.id}`); });
    eq(cls.index, cls.bits.slice(0, 4).reduce((a, b) => a * 2 + b, 0), 'index');
    eq(types[cls.index].code, cls.code, 'types[index]');
    eq(cls.suffix, f.solo >= SUFFIX.at ? 'F' : 'S', '后缀');
  }
});
test('不出卡：独立立件 < 3 → few；没怎么动起步盒 → still', () => {
  for (const p of P) if (p.features.solo < MIN_SOLO) ok(!p.cls.eligible && (p.cls.why === 'few' || p.cls.why === 'still'), 'few');
  const demo = decodeBox3(DEMO_REF_CODE).box;
  eq(personaOf(demo).cls.why, 'still', '示范盒原样');
  const two = { grid: BOXES[3].grid, props: BOXES[3].props.slice(0, 2) };
  const c = personaOf(two, { grid: demo.grid, props: [] }).cls;
  ok(!c.eligible, '两件');
});
test('起步盒参照：相对自己 = 没动过（不出卡）；相对示范盒照常', () => {
  let n = 0;
  for (const b of BOXES.slice(0, 80)) {
    const self = personaOf(b, b);
    eq(self.features.change, 0, '相对自己');
    ok(!self.cls.eligible, '自己不出卡');
    if (personaOf(b).cls.eligible) n++;
  }
  note(`相对示范盒够格 ${n} / 80`);
});

// ———————————————————————— 3 文字 ————————————————————————
test('细节：只给与型和后缀不矛盾的；离线句 ≤ 60 个汉字、没有数字；签名物彩蛋只给字或 null', () => {
  let two = 0;
  for (const p of P.filter((x) => x.cls.eligible)) {
    for (const d of detailsOf(p.features, p.cls)) if (d.dim !== null) eq(p.cls.bits[d.dim], d.pole, `${d.id}`);
    const t = typeOf(types, p.cls.code), fb = fallbackReading(t, p.features, p.cls);
    ok(han(fb.line) <= LINE_MAX, `离线句 ${han(fb.line)} 字：${fb.line}`);
    ok(!/[0-9]/.test(fb.line), '数字');
    if (fb.details.length === 2) two++;
    const e = echoOf(t.code, p.features); ok(e === null || typeof e === 'string', 'echo');
  }
  note(`两条细节的 ${two} 只`);
});
test('模型输入：全部过得了转发服务的校验（validateInput）', () => {
  for (const p of P.filter((x) => x.cls.eligible)) {
    const r = validateInput(modelInput(p.features, p.cls));
    ok(r.ok, `${p.cls.code} ${r.error}`);
  }
});

// ———————————————————————— 报告 ————————————————————————
let pass = 0;
for (const r of results) { console.log(`${r.ok ? '✓' : '✗'} ${r.name}`); for (const n of r.notes) console.log(`    ${n}`); if (r.ok) pass++; }
console.log(`\n${pass} / ${results.length} 通过`);
if (pass !== results.length) process.exitCode = 1;
void demoRef; void CELLS; void OUT; void PROP_KINDS; void MAX_PROPS; void PX; void PZ;
