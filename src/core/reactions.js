// 属性反应与奇观：数据表 + 通用求值器。依据 docs/系统设计评审.md 2.3、2.5、2.6。
// 系统设计师改反应只改 RULES / WONDERS / CAPS 三张表，不用动求值器。
//
// 求值（全部与 items 的存储顺序无关）：
//   按 layer 从小到大逐层求值；每层内按表序把该层规则各跑一遍算一轮，重复到一整轮没有变化为止
//   （单层上限 MAX_ROUNDS 轮）。同一条规则在一轮内对所有东西「同时」生效：先按当前状态找出全部命中，再统一应用。
//   层 1 暖的传导 N7 → 层 2 融雪 N1 → 层 3 结冰 N2 → 层 4 水的传导/滋长 N3 → 层 5 光的传导 N5、N8
//   → 层 6 其余装饰类 → 层 7 奇观 → 上限取舍（泉眼最多三眼）。
//   规则只加不减；否定条件（unless）引用的属性必须在更早的层里已经定型（validateRules 会检查）。
//
// 匹配器（matcher）字段，同时出现时须全部满足：
//   attr: 'warm'            带这个属性（含派生属性；带作用域的派生属性只对指定规则可见）
//   anyAttr: [...]          带其中任一属性
//   kind: 'pine' | [...]    东西种类（不随形态变）
//   form: 'pond' | [...]    当前形态（pond 即「水面」，化掉的雪也是 pond；冰是 ice）
//   state: 'lit'            带这个状态
//   states: [...]           同时带这些状态
//
// 规则字段：
//   id, name, layer
//   target / partner / unless   目标 / 至少一个相邻东西满足 partner / 没有任何相邻东西满足 unless
//   form        { 原形态: 新形态 } 换形；目标当前形态不在表里就不触发
//   grant       给目标加派生属性：'light'，或 { attr, only: ['N3'] }（只对列出的规则可见）
//   states      给目标加状态（画面模块按名字做造型/表演）
//   voice, octave   换音色 / 换基础八度
//   sound       声音开关补丁（见 SOUND_DEFAULT）；echo 写 { perPartner, max, interval, gain }，次数按相邻风源个数算
//   byKind      { 东西种类: 覆盖上面任意字段 }（「结果按东西查表」）
//   partnerStates  [{ when, states, link }] 给满足 when 的相邻东西加状态；link 记它挂在哪个目标上（取最近）
//   linkNearest 在目标上记录最近的那个相邻东西（如倒影映的是哪颗星）
//   pop         礼物盒蹦出物，见 N10
//   decor       true = 免费装饰：只加状态，不算反应、不进图鉴、不计连锁

import { FORMS, ITEMS } from './items.js';
import { neighborsOf, cellKey, cellDistance } from './grid.js';

export const MAX_ROUNDS = 64;

/** 上限（评审 2.3「叠加上限」） */
export const CAPS = Object.freeze({
  springs: 3, // 泉眼自鸣全盒最多三眼；超出的不自鸣，只保留画面
  sustains: 2, // 持续音（N8 与极光）同时最多两个，超出的只留最新的（在 sequencer.js 里按时间取舍）
});

/** 每样东西的声音开关默认值（sequencer 会把它们展开成结构化字段） */
export const SOUND_DEFAULT = Object.freeze({
  third: false, // 叠三度：音阶内上方三度（五声音阶里是上方隔一个音）
  fifth: false, // 叠五度：上方 7 个半音
  octaveUp: false, // 叠高八度
  octaveDown: false, // 叠低八度
  staccato: false, // 余音变短（N4「余音变短」；开关表里没有，另加）
  hold: 0, // 延音：多拖几拍
  echo: null, // 回声 { count, interval, gain }
  sustain: 0, // 持续音拍数（受 CAPS.sustains 限制）
  grace: null, // 半拍后装饰音 { afterBeats, voice }
  self: null, // 自鸣 { period, pattern: 'same' | 'rootFifthLow' }
  strum: null, // W3：同拍和弦向上扫成滑音 'up'
});

export const RULES = [
  { id: 'N7', name: '传热', layer: 1, target: { kind: 'stone' }, partner: { attr: 'warm' },
    grant: ['warm'], states: ['warmStone'], voice: 'warmBass', octave: -1 },
  { id: 'N1', name: '融雪', layer: 2, target: { form: 'snow' }, partner: { attr: 'warm' },
    form: { snow: 'pond' }, states: ['melted'] },
  { id: 'N2', name: '结冰', layer: 3, target: { form: 'pond' }, partner: { attr: 'cold' }, unless: { attr: 'warm' },
    form: { pond: 'ice' }, states: ['frozen'] },
  { id: 'N3', name: '滋长', layer: 4, target: { attr: 'live' }, partner: { attr: 'water' },
    states: ['grown'], sound: { third: true },
    byKind: { shroom: { grant: [{ attr: 'water', only: ['N3'] }] } } },
  { id: 'N5', name: '点亮', layer: 5, target: { attr: 'live' }, partner: { attr: 'light' },
    states: ['lit'], sound: { fifth: true },
    byKind: { pine: { grant: ['light'], partnerStates: [{ when: { kind: 'star' }, states: ['topper'], link: 'topperOf' }] } } },
  { id: 'N8', name: '映光', layer: 5, target: { form: 'ice' }, partner: { attr: 'light' },
    grant: ['light'], states: ['litIce'], sound: { sustain: 4 } },
  { id: 'N4', name: '挂霜', layer: 6, target: { attr: 'live' }, partner: { attr: 'cold' }, unless: { attr: 'warm' },
    states: ['frosted'], sound: { octaveUp: true, staccato: true } },
  { id: 'N6', name: '暖意', layer: 6, target: { attr: 'live' }, partner: { attr: 'warm' },
    states: ['fireflies'], sound: { hold: 1 } },
  { id: 'N9', name: '风带声', layer: 6, target: {}, partner: { attr: 'wind' },
    states: ['windborne'], sound: { echo: { perPartner: 1, max: 3, interval: 2, gain: 0.5 } } },
  { id: 'N10', name: '拆礼物', layer: 6, target: { kind: 'gift' },
    partner: { anyAttr: ['cold', 'light', 'live', 'water', 'warm', 'wind', 'stone'] },
    states: ['popped'],
    // 取最近的邻居；一样近时按下列顺序（冷、光、生、水、暖、风、石）取第一个
    pop: { afterBeats: 0.5, choices: [
      { attr: 'cold',  result: 'snowman',     voice: 'brush' },
      { attr: 'light', result: 'confetti',    voice: 'glockenspiel' },
      { attr: 'live',  result: 'sprout',      voice: 'musicbox' },
      { attr: 'water', result: 'paperBoat',   voice: 'drip' },
      { attr: 'warm',  result: 'gingerbread', voice: 'celesta' },
      { attr: 'wind',  result: 'balloon',     voice: 'breathFlute' },
      { attr: 'stone', result: 'clayBird',    voice: 'woodblock' },
    ] } },
  { id: 'N11', name: '泉眼', layer: 6, target: { form: 'pond' }, partner: { attr: 'stone' },
    states: ['spring'], sound: { self: { period: 4, pattern: 'same' } },
    partnerStates: [{ when: { attr: 'stone' }, states: ['waterfall'] }] },
  { id: 'N12', name: '倒影', layer: 6, target: { form: 'pond' }, partner: { attr: 'light' },
    states: ['reflection'], sound: { octaveDown: true }, linkNearest: 'reflects' },
  // 免费装饰（评审 2.3：苔蔓延降级，没有声音，不进图鉴）
  { id: 'D1', name: '苔蔓延', layer: 6, decor: true, target: { attr: 'stone' }, partner: { attr: 'live' }, states: ['moss'] },
];

/**
 * 奇观表。type：
 *   each       每个满足 member 的东西各算一处
 *   component  满足 member 的东西按「相邻」连成的连通块，个数 ≥ minCount ——「连成一段」即此定义
 *   sameStep   同一拍上满足 member 的东西 ≥ minCount（同一拍即同一条半径线）
 *   cluster    满足 center 的东西，相邻东西里每条 around 要求各至少 min 个
 * effect 加到成员（cluster 只加到 center）身上；global 是全盒效果。
 */
export const WONDERS = [
  { id: 'W1', name: '节日树', type: 'each', member: { kind: 'pine', states: ['grown', 'lit', 'frosted'] },
    effect: { states: ['festiveTree'] } },
  { id: 'W2', name: '极光', type: 'component', member: { form: 'ice', state: 'litIce' }, minCount: 4,
    effect: { states: ['aurora'] } },
  { id: 'W3', name: '流星雨', type: 'sameStep', member: { kind: 'star' }, minCount: 4,
    effect: { states: ['meteor'], sound: { strum: 'up' } } },
  { id: 'W4', name: '温泉', type: 'cluster', center: { form: 'pond' },
    around: [{ match: { kind: 'stone', attr: 'warm' }, min: 2 }],
    effect: { states: ['hotSpring'], sound: { self: { period: 2, pattern: 'rootFifthLow' } } },
    global: { reverb: true } },
];

// —— 匹配 ——

const asList = (v) => (Array.isArray(v) ? v : [v]);
const MATCHER_KEYS = new Set(['attr', 'anyAttr', 'kind', 'form', 'state', 'states']);

function hasAttr(d, a, ruleId) {
  return d.attrs.includes(a) || (d.scoped[a] !== undefined && d.scoped[a].includes(ruleId));
}

export function matches(m, d, ruleId = null) {
  if (!m) return true;
  if (m.attr !== undefined && !hasAttr(d, m.attr, ruleId)) return false;
  if (m.anyAttr !== undefined && !m.anyAttr.some((a) => hasAttr(d, a, ruleId))) return false;
  if (m.kind !== undefined && !asList(m.kind).includes(d.kind)) return false;
  if (m.form !== undefined && !asList(m.form).includes(d.form)) return false;
  if (m.state !== undefined && !d.states.includes(m.state)) return false;
  if (m.states !== undefined && !m.states.every((s) => d.states.includes(s))) return false;
  return true;
}

/** 一个匹配器在某东西上成立所依赖的最深连锁层数（用于「最长连锁」） */
function matcherDepth(m, d, ruleId) {
  if (!m) return 0;
  const attrD = (a) => {
    if (d.attrs.includes(a)) return d.depth[a] ?? 0;
    return d.scopedDepth[a] ?? 0;
  };
  let x = 0;
  if (m.attr !== undefined) x = Math.max(x, attrD(m.attr));
  if (m.anyAttr !== undefined) {
    const ds = m.anyAttr.filter((a) => hasAttr(d, a, ruleId)).map(attrD);
    if (ds.length) x = Math.max(x, Math.min(...ds));
  }
  if (m.form !== undefined) x = Math.max(x, d.formDepth);
  for (const s of [...(m.state !== undefined ? [m.state] : []), ...(m.states || [])]) x = Math.max(x, d.stateDepth[s] ?? 0);
  return x;
}

// —— 自检 ——

/** 表的自检：编号唯一、字段合法、换形图无环、否定条件引用的属性已在更早的层定型 */
export function validateRules(rules = RULES, wonders = WONDERS) {
  const errors = [];
  const ids = new Set();
  const checkM = (m, where) => {
    if (!m) return;
    for (const k of Object.keys(m)) if (!MATCHER_KEYS.has(k)) errors.push(`${where}: 未知匹配字段 ${k}`);
    if (m.kind !== undefined) for (const k of asList(m.kind)) if (!ITEMS[k]) errors.push(`${where}: 未知东西 ${k}`);
    if (m.form !== undefined) for (const f of asList(m.form)) if (!FORMS[f]) errors.push(`${where}: 未知形态 ${f}`);
  };
  const edges = new Map();
  const grantsAt = []; // [layer, attr]
  for (const r of rules) {
    if (ids.has(r.id)) errors.push(`重复编号 ${r.id}`);
    ids.add(r.id);
    if (!Number.isInteger(r.layer) || r.layer < 1) errors.push(`${r.id}: layer 必须是正整数`);
    checkM(r.target, `${r.id}.target`);
    checkM(r.partner, `${r.id}.partner`);
    checkM(r.unless, `${r.id}.unless`);
    for (const k of Object.keys(r.byKind || {})) if (!ITEMS[k]) errors.push(`${r.id}.byKind: 未知东西 ${k}`);
    const variants = [r, ...Object.values(r.byKind || {})];
    for (const v of variants) {
      for (const p of v.partnerStates || []) checkM(p.when, `${r.id}.partnerStates`);
      for (const g of v.grant || []) grantsAt.push([r.layer, typeof g === 'string' ? g : g.attr]);
    }
    for (const [a, b] of Object.entries(r.form || {})) {
      if (!FORMS[a] || !FORMS[b]) { errors.push(`${r.id}: 未知形态 ${a}→${b}`); continue; }
      if (!edges.has(a)) edges.set(a, new Set());
      edges.get(a).add(b);
      for (const at of FORMS[b].attrs) grantsAt.push([r.layer, at]);
    }
  }
  for (const r of rules) {
    if (!r.unless) continue;
    const attrs = [r.unless.attr, ...(r.unless.anyAttr || [])].filter(Boolean);
    for (const [L, a] of grantsAt) {
      if (attrs.includes(a) && L >= r.layer) errors.push(`${r.id}: 否定条件里的「${a}」在第 ${L} 层还会变，必须早于第 ${r.layer} 层定型`);
    }
  }
  for (const w of wonders) {
    if (ids.has(w.id)) errors.push(`重复编号 ${w.id}`);
    ids.add(w.id);
    for (const k of ['center', 'member']) checkM(w[k], `${w.id}.${k}`);
    for (const a of w.around || []) checkM(a.match, `${w.id}.around`);
  }
  const mark = new Map();
  const dfs = (n, path) => {
    if (mark.get(n) === 1) { errors.push(`换形成环：${[...path, n].join('→')}`); return; }
    if (mark.get(n) === 2) return;
    mark.set(n, 1);
    for (const m of edges.get(n) || []) dfs(m, [...path, n]);
    mark.set(n, 2);
  };
  for (const n of edges.keys()) dfs(n, []);
  return errors.length ? { ok: false, errors } : { ok: true };
}

// —— 求值 ——

function addUnique(arr, xs) {
  for (const x of xs || []) if (!arr.includes(x)) arr.push(x);
}

function applySound(snd, patch, partnerCount) {
  for (const [k, v] of Object.entries(patch || {})) {
    if (k === 'echo') {
      const count = Math.min(v.max, partnerCount * v.perPartner);
      snd.echo = { count, interval: v.interval, gain: v.gain };
    } else if (k === 'hold' || k === 'sustain') {
      snd[k] = Math.max(snd[k], v);
    } else if (typeof v === 'boolean') {
      snd[k] = snd[k] || v;
    } else {
      snd[k] = v && typeof v === 'object' ? { ...v } : v;
    }
  }
}

/**
 * 输入盒子，输出派生结果：
 * {
 *   items: [{                    // 与 box.items 同下标
 *     index, kind, ring, step,
 *     form, formPath,            // 当前形态与经过的形态（如 ['snow','pond','ice']）
 *     attrs,                     // 全部可见属性（基础 + 派生；不含带作用域的）
 *     scoped,                    // 带作用域的派生属性 { water: ['N3'] }
 *     states, decor,             // 画面状态（反应与奇观给的）/ 免费装饰
 *     voice, octave, sound,      // 音色、基础八度、声音开关（SOUND_DEFAULT 的字段）
 *     reactions,                 // 作为目标触发的反应编号（表序）——图鉴用
 *     involvedIn,                // 作为目标或相邻一方参与的反应编号（表序）
 *     partners,                  // { 反应编号: [相邻一方下标] }
 *     pop,                       // N10 蹦出物
 *     links,                     // { topperOf, reflects }
 *     wonders,                   // 所属奇观编号
 *     selfMuted,                 // 泉眼超出上限、不自鸣
 *   }],
 *   events: [{ rule, target, partners, depth }],  // 每条反应在每个目标上一条；按表序、再按目标格位
 *   wonders: [{ id, members, step?, rings? }],
 *   fired, wonderIds,            // 出现过的反应 / 奇观编号（表序）
 *   longestChain,                // 最长连锁步数（events.depth 的最大值，奇观不计）
 *   reverb,                      // W4 全局混响
 *   rounds, converged,
 * }
 */
export function evaluate(box, { rules = RULES, wonders = WONDERS, caps = CAPS, maxRounds = MAX_ROUNDS } = {}) {
  const items = box.items;
  const at = new Map(items.map((it, i) => [cellKey(it.ring, it.step), i]));
  const adj = items.map((it) =>
    neighborsOf(it.ring, it.step).map((c) => at.get(cellKey(c.ring, c.step))).filter((j) => j !== undefined),
  );
  const cellOrder = (a, b) => items[a].ring - items[b].ring || items[a].step - items[b].step;
  const byCell = items.map((_, i) => i).sort(cellOrder);
  const dist = (a, b) => cellDistance(items[a], items[b]);
  const nearestFirst = (from) => (a, b) => dist(from, a) - dist(from, b) || cellOrder(a, b);

  const d = items.map((it, i) => {
    const f = FORMS[it.kind];
    return {
      index: i, kind: it.kind, ring: it.ring, step: it.step,
      form: it.kind, formPath: [it.kind],
      attrs: [...f.attrs], scoped: {}, states: [], decor: [],
      voice: f.voice, octave: f.octave, sound: { ...SOUND_DEFAULT },
      reactions: [], involvedIn: [], partners: {}, pop: null, links: {}, wonders: [], selfMuted: false,
      // 内部：连锁深度
      depth: Object.fromEntries(f.attrs.map((a) => [a, 0])), scopedDepth: {}, formDepth: 0, stateDepth: {}, granted: [],
    };
  });
  const events = new Map(); // `${rule}:${i}` → { rule, target, partners:Set, depth }

  const effectOf = (rule, kind) => ({ ...rule, ...(rule.byKind?.[kind] || {}) });

  /** 对一个命中应用效果（幂等）；返回是否有新变化 */
  function apply(rule, i, ps, depth) {
    const t = d[i];
    const eff = effectOf(rule, t.kind);
    let changed = false;
    if (!rule.decor) {
      const key = `${rule.id}:${i}`;
      let ev = events.get(key);
      if (!ev) {
        ev = { rule: rule.id, target: i, partners: new Set(), depth };
        events.set(key, ev);
        changed = true;
      }
      for (const p of ps) if (!ev.partners.has(p)) { ev.partners.add(p); changed = true; }
      if (depth < ev.depth) { ev.depth = depth; changed = true; }
      depth = ev.depth;
      addUnique(t.reactions, [rule.id]);
      addUnique(t.involvedIn, [rule.id]);
      for (const p of ps) addUnique(d[p].involvedIn, [rule.id]);
      t.partners[rule.id] = [...ev.partners].sort(cellOrder);
      ps = t.partners[rule.id];
    } else if (!eff.states.every((s) => t.decor.includes(s))) {
      changed = true;
    }
    if (rule.decor) { addUnique(t.decor, eff.states); return changed; }

    if (eff.form && eff.form[t.form]) {
      const nf = FORMS[eff.form[t.form]];
      changed = true;
      t.form = nf.id;
      t.formPath.push(nf.id);
      t.attrs = [...new Set([...nf.attrs, ...t.granted])];
      for (const a of nf.attrs) t.depth[a] = depth;
      t.formDepth = depth;
      t.voice = nf.voice;
      t.octave = nf.octave;
    }
    for (const g of eff.grant || []) {
      if (typeof g === 'string') {
        addUnique(t.granted, [g]);
        addUnique(t.attrs, [g]);
        t.depth[g] = Math.min(t.depth[g] ?? Infinity, depth);
      } else {
        t.scoped[g.attr] = [...new Set([...(t.scoped[g.attr] || []), ...g.only])];
        t.scopedDepth[g.attr] = Math.min(t.scopedDepth[g.attr] ?? Infinity, depth);
      }
    }
    addUnique(t.states, eff.states);
    for (const s of eff.states || []) t.stateDepth[s] = Math.min(t.stateDepth[s] ?? Infinity, depth);
    if (eff.voice) t.voice = eff.voice;
    if (eff.octave !== undefined) t.octave = eff.octave;
    applySound(t.sound, eff.sound, ps.length);
    if (eff.linkNearest) t.links[eff.linkNearest] = [...ps].sort(nearestFirst(i))[0];
    if (eff.pop) {
      const sorted = [...ps].sort(nearestFirst(i));
      const dmin = dist(i, sorted[0]);
      const nearest = sorted.filter((j) => dist(i, j) - dmin < 1e-9);
      const choice = eff.pop.choices.find((c) => nearest.some((j) => d[j].attrs.includes(c.attr)));
      t.pop = choice.result;
      t.sound.grace = { afterBeats: eff.pop.afterBeats, voice: choice.voice };
    }
    return changed;
  }

  // 层 1..6
  const layers = [...new Set(rules.map((r) => r.layer))].sort((a, b) => a - b);
  let rounds = 0;
  let converged = true;
  for (const L of layers) {
    const layerRules = rules.filter((r) => r.layer === L);
    let stable = false;
    for (let k = 0; k < maxRounds && !stable; k++) {
      rounds++;
      let changed = false;
      for (const rule of layerRules) {
        const hits = [];
        for (const i of byCell) {
          if (rule.form && !(d[i].form in rule.form)) continue; // 换形规则只看还没换过的
          if (!matches(rule.target, d[i], rule.id)) continue;
          const ps = adj[i].filter((j) => matches(rule.partner, d[j], rule.id));
          if (!ps.length) continue;
          if (rule.unless && adj[i].some((j) => matches(rule.unless, d[j], rule.id))) continue;
          const pd = Math.min(...ps.map((j) => matcherDepth(rule.partner, d[j], rule.id)));
          const depth = 1 + Math.max(matcherDepth(rule.target, d[i], rule.id), pd);
          hits.push([i, ps, depth]);
        }
        const linkCand = new Map();
        for (const [i, ps, depth] of hits) {
          if (apply(rule, i, ps, depth)) changed = true;
          const eff = effectOf(rule, d[i].kind);
          for (const pm of eff.partnerStates || []) {
            for (const j of ps) {
              if (!matches(pm.when, d[j], rule.id)) continue;
              if (!pm.states.every((s) => d[j].states.includes(s))) changed = true;
              addUnique(d[j].states, pm.states);
              if (pm.link) {
                if (!linkCand.has(j)) linkCand.set(j, { link: pm.link, targets: [] });
                linkCand.get(j).targets.push(i);
              }
            }
          }
        }
        for (const [j, { link, targets }] of linkCand) d[j].links[link] = targets.sort(nearestFirst(j))[0];
      }
      if (!changed) stable = true;
    }
    if (!stable) converged = false;
  }

  // 层 7：奇观
  const found = [];
  let reverb = false;
  const applyWonder = (w, targets) => {
    for (const i of targets) {
      addUnique(d[i].states, w.effect?.states);
      addUnique(d[i].wonders, [w.id]);
      applySound(d[i].sound, w.effect?.sound, 0);
    }
    if (w.global?.reverb) reverb = true;
  };
  for (const w of wonders) {
    const members = byCell.filter((i) => matches(w.member, d[i]));
    if (w.type === 'each') {
      for (const i of members) { found.push({ id: w.id, members: [i] }); applyWonder(w, [i]); }
    } else if (w.type === 'component') {
      const inSet = new Set(members);
      const seen = new Set();
      for (const s of members) {
        if (seen.has(s)) continue;
        const comp = [];
        const queue = [s];
        seen.add(s);
        while (queue.length) {
          const i = queue.shift();
          comp.push(i);
          for (const j of adj[i]) if (inSet.has(j) && !seen.has(j)) { seen.add(j); queue.push(j); }
        }
        comp.sort(cellOrder);
        if (comp.length < w.minCount) continue;
        const rings = [...new Set(comp.map((i) => items[i].ring))].sort((a, b) => a - b);
        found.push({ id: w.id, members: comp, rings });
        applyWonder(w, comp);
      }
    } else if (w.type === 'sameStep') {
      const bySteps = new Map();
      for (const i of members) {
        const s = items[i].step;
        if (!bySteps.has(s)) bySteps.set(s, []);
        bySteps.get(s).push(i);
      }
      for (const [step, ms] of [...bySteps].sort((a, b) => a[0] - b[0])) {
        if (ms.length >= w.minCount) { found.push({ id: w.id, step, members: ms }); applyWonder(w, ms); }
      }
    } else if (w.type === 'cluster') {
      for (const i of byCell) {
        if (!matches(w.center, d[i])) continue;
        const parts = [];
        const ok = w.around.every((req) => {
          const hit = adj[i].filter((j) => matches(req.match, d[j]));
          parts.push(...hit);
          return hit.length >= req.min;
        });
        if (ok) { found.push({ id: w.id, members: [i, ...[...new Set(parts)].sort(cellOrder)] }); applyWonder(w, [i]); }
      }
    }
  }

  // 上限：泉眼最多 caps.springs 眼自鸣。温泉优先，其余按格位（ring 小、step 小）优先。
  const springs = byCell.filter((i) => d[i].sound.self);
  springs.sort((a, b) => (d[b].states.includes('hotSpring') - d[a].states.includes('hotSpring')) || cellOrder(a, b));
  for (const i of springs.slice(caps.springs)) { d[i].sound.self = null; d[i].selfMuted = true; }

  // 收尾：排序、去掉内部字段
  const order = new Map(rules.map((r, k) => [r.id, k]));
  const byRule = (a, b) => order.get(a) - order.get(b);
  const evList = [...events.values()]
    .map((e) => ({ rule: e.rule, target: e.target, partners: [...e.partners].sort(cellOrder), depth: e.depth }))
    .sort((a, b) => byRule(a.rule, b.rule) || cellOrder(a.target, b.target));
  const outItems = d.map((t) => {
    t.reactions.sort(byRule);
    t.involvedIn.sort(byRule);
    const { depth, scopedDepth, formDepth, stateDepth, granted, ...pub } = t;
    return pub;
  });
  const fired = rules.filter((r) => !r.decor).map((r) => r.id).filter((id) => evList.some((e) => e.rule === id));
  const wonderIds = wonders.map((w) => w.id).filter((id) => found.some((f) => f.id === id));
  const longestChain = evList.reduce((m, e) => Math.max(m, e.depth), 0);
  return { items: outItems, events: evList, wonders: found, fired, wonderIds, longestChain, reverb, rounds, converged };
}

/** 图鉴用：全部反应与奇观的编号与名字（不含免费装饰） */
export function catalog(rules = RULES, wonders = WONDERS) {
  return {
    reactions: rules.filter((r) => !r.decor).map((r) => ({ id: r.id, name: r.name })),
    wonders: wonders.map((w) => ({ id: w.id, name: w.name })),
  };
}
