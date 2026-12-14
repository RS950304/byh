// 规则表（层序、读哪一层、写什么）+ 校验。求值器 evaluate.js 照这张表的顺序手写实现；
// validate() 检查表本身自洽、和 contract.js 一致，并像旧版 src/core/reactions.js 的 validateRules 那样断言：
//   否定条件（not）引用的东西必须在更早的层里定型。
//
// 记号（token）：
//   base.*   底层地面（笔刷写，第 0 层输入）：base.snow / base.water（含挖低蓄水）/ base.terrace / base.ground
//   prop.*   立件本身（第 0 层输入）：prop.lamp / prop.star / prop.snowman / prop.plant / prop.gift / prop.any
//   warm     暖区（每格一字节）
//   derived.melt / derived.ice   派生层
//   state.X  立件状态；attr.light 派生的「光」属性；comp.lit 冰片被映亮；wonder.X 奇观；gift 礼物蹦出物
import {
  REACTIONS, RID_ORDER, WONDERS, STATE, STATE_ORDER, PROP_KINDS, KIND_ATTRS, GT, GIFT_CONTENTS,
  GIFT_BY_NEIGHBOR, GIFT_BY_GROUND, FESTIVE_VARIANTS, LIGHT_TONE, PLANTS,
} from '../contract.js';

/** 层名（§2.2 固定求值顺序） */
export const LAYER_NAMES = Object.freeze({ 1: '暖区', 2: '融雪 / 暖意', 3: '结冰', 4: '地面给立件加状态', 5: '光', 6: '奇观' });

/**
 * 求值步骤，按 (layer, ord) 执行。reads / not / writes 见文件头记号。
 * selfRelay：允许读自己写的东西（点亮按跳数接力，是层内的不动点）。
 */
export const RULE_TABLE = Object.freeze([
  { id: 'warm', layer: 1, ord: 0, reads: ['prop.lamp'], writes: ['warm'] },
  { id: 'hang', layer: 1, ord: 1, reads: ['prop.star', 'prop.tree', 'prop.lights', 'prop.bird', 'prop.lamp', 'prop.snowman'], writes: ['state.hung', 'state.crowned', 'state.strung'] },   // 12-02 R6：星与松同坐标 = 挂上；[xA] 灯串缠松、小鸟落松 / 灯 / 雪人
  { id: 'N1', layer: 2, ord: 0, reads: ['base.snow', 'warm', 'prop.lamp'], writes: ['derived.melt', 'state.melting'] },
  { id: 'N6', layer: 2, ord: 1, reads: ['prop.lamp', 'prop.plant'], writes: ['state.warmth'] },
  { id: 'N2', layer: 3, ord: 0, reads: ['base.water', 'prop.snowman'], not: ['warm'], writes: ['derived.ice', 'state.freezing'] },
  { id: 'N3', layer: 4, ord: 0, reads: ['base.water', 'derived.melt', 'derived.ice', 'prop.plant'], writes: ['state.grown'] },
  { id: 'N4', layer: 4, ord: 1, reads: ['base.snow', 'derived.melt', 'prop.snowman', 'prop.plant'], not: ['warm'], writes: ['state.frost'] },
  { id: 'N12', layer: 4, ord: 2, reads: ['base.water', 'derived.melt', 'derived.ice', 'prop.lamp', 'prop.star'], writes: ['state.reflect'] },
  { id: 'N17', layer: 4, ord: 3, reads: ['prop.lamp', 'prop.snowman'], writes: ['state.hearth', 'state.hearthLamp'] },
  { id: 'N18', layer: 4, ord: 4, reads: ['base.terrace', 'prop.any'], writes: ['state.echo'] },
  { id: 'N10', layer: 4, ord: 5, reads: ['prop.any', 'base.ground', 'derived.melt', 'derived.ice'], writes: ['gift'] },
  { id: 'bridge', layer: 4, ord: 6, reads: ['base.path', 'base.water', 'base.terrace', 'derived.ice'], writes: ['bridge'] },   // 12-02 xB 小桥跨溪（派生显示）
  { id: 'N5', layer: 5, ord: 0, reads: ['prop.lamp', 'prop.star', 'prop.plant', 'attr.light'], writes: ['state.lit', 'attr.light'], selfRelay: true },
  { id: 'glint', layer: 5, ord: 1, reads: ['derived.ice', 'prop.star', 'attr.light'], writes: ['comp.lit', 'state.glint'] },
  // 12-02 R9（xB）：雪人对望（炉边的雪人看灯，不对望：否定条件引用第 4 层的 hearth）、小住客靠灯睡 / 看雪人（睡优先）
  { id: 'N19', layer: 5, ord: 2, reads: ['prop.snowman'], not: ['state.hearth'], writes: ['state.gaze'] },
  { id: 'N20', layer: 5, ord: 3, reads: ['prop.guest', 'prop.lamp'], writes: ['state.doze'] },
  { id: 'N21', layer: 5, ord: 4, reads: ['prop.guest', 'prop.snowman'], not: ['prop.lamp'], writes: ['state.watch'] },   // 身边没有灯（灯在就是 N20 睡）
  { id: 'festive', layer: 6, ord: 0, reads: ['state.grown', 'state.lit', 'state.frost', 'attr.light'], writes: ['wonder.festive', 'state.festive'] },
  { id: 'aurora', layer: 6, ord: 1, reads: ['comp.lit', 'derived.ice'], writes: ['wonder.aurora'] },
  { id: 'eve', layer: 6, ord: 2, reads: ['wonder.festive', 'prop.gift', 'prop.star', 'state.crowned'], writes: ['wonder.eve'] },   // 12-02 R7：星要挂在树顶
]);

/**
 * 「条件或用途读哪一层」（docs/第六轮设计.html §2.2 的表，逐行照抄）。
 * layer：'base' 底层 / 'derived' 派生层（= 有效地面）/ 'none' 不读地面。step 是 RULE_TABLE 里实现它的步骤。
 */
export const READ_LAYERS = Object.freeze([
  { what: '融雪', reads: 'base', note: '底层的雪 → 写进派生层（雪变成水）', step: 'N1', writesDerived: true },
  { what: '结冰', reads: 'derived', note: '派生层的水（包括融水），但暖区内的不结 → 写进派生层（水变成冰）；融水必在暖区，故等价于「底层的水且不在暖区」', step: 'N2', writesDerived: true },
  { what: '滋长、倒影', reads: 'derived', note: '派生层，冰也算水', step: 'N3,N12' },
  { what: '挂霜', reads: 'derived', note: '派生层的雪，加上暖区', step: 'N4' },
  { what: '山谷回声', reads: 'base', note: '底层的台地', step: 'N18' },
  { what: '拆礼物', reads: 'derived', note: '派生层，和眼睛看到的一致', step: 'N10' },
  { what: '映光、极光', reads: 'derived', note: '派生层的冰', step: 'glint,aurora' },
  { what: '小桥跨溪', reads: 'derived', note: '桥架不架只看底层的路和水（链接不变）；冻没冻看派生层的冰（12-02 xB）', step: 'bridge' },
  { what: '对望、靠灯睡、看雪人', reads: 'none', note: '只看立件之间的距离（12-02 xB）', step: 'N19,N20,N21' },
  { what: '暖意', reads: 'none', note: '「一小圈春天」只是画面，不写进派生层', step: 'N6' },
  { what: '音乐和弦、珠子颜色', reads: 'derived', note: '派生层（result.ground / sampleGround）', step: null },
  { what: '编码、存盘、撤销', reads: 'base', note: '只读写底层（求值器从不改 base）', step: null },
]);

const INPUT = (t) => t.startsWith('base.') || t.startsWith('prop.');

/** 规则表与约定的自检。返回 { ok, errors } */
export function validate(table = RULE_TABLE) {
  const errors = [];
  const ids = new Set();
  const writers = new Map();   // token → [{ id, layer, ord }]
  for (const r of table) {
    if (ids.has(r.id)) errors.push(`重复步骤 ${r.id}`);
    ids.add(r.id);
    if (!Number.isInteger(r.layer) || r.layer < 1 || r.layer > 6) errors.push(`${r.id}: layer 须为 1..6`);
    for (const w of r.writes || []) {
      if (INPUT(w)) errors.push(`${r.id}: 不许写输入「${w}」（编码、存盘、撤销只碰底层，反应不改底层）`);
      if (!writers.has(w)) writers.set(w, []);
      writers.get(w).push(r);
    }
  }
  const before = (a, b) => a.layer < b.layer || (a.layer === b.layer && a.ord < b.ord);
  for (const r of table) {
    for (const t of r.reads || []) {
      if (INPUT(t)) continue;
      const ws = writers.get(t);
      if (!ws) { errors.push(`${r.id}: 读「${t}」但没有步骤写它`); continue; }
      for (const w of ws) {
        if (w === r && r.selfRelay) continue;
        if (!before(w, r)) errors.push(`${r.id}: 读「${t}」，但 ${w.id}（第 ${w.layer} 层）不在它之前`);
      }
    }
    // 否定条件只许引用更早几层定型的东西（严格更早的层，同层也不行）
    for (const t of r.not || []) {
      if (INPUT(t)) continue;
      for (const w of writers.get(t) || []) {
        if (w.layer >= r.layer) errors.push(`${r.id}: 否定条件里的「${t}」在第 ${w.layer} 层还会变，必须早于第 ${r.layer} 层定型`);
      }
    }
  }
  // 与 contract.js 一致
  const byId = new Map(table.map((r) => [r.id, r]));
  for (const x of REACTIONS) {
    const r = byId.get(x.rid);
    if (!r) errors.push(`约定里的反应 ${x.rid} 不在规则表里`);
    else if (r.layer !== x.layer) errors.push(`${x.rid}: 规则表第 ${r.layer} 层，约定第 ${x.layer} 层`);
  }
  for (const w of WONDERS) if (w.built && !byId.has(w.wid)) errors.push(`已建奇观 ${w.wid} 不在规则表里`);
  const num = (rid) => +rid.slice(1);
  const ord = [...REACTIONS].sort((a, b) => a.layer - b.layer || num(a.rid) - num(b.rid)).map((x) => x.rid);
  if (ord.join() !== RID_ORDER.join()) errors.push(`RID_ORDER 应为 ${ord.join(',')}`);
  const states = Object.values(STATE);
  if ([...states].sort().join() !== [...STATE_ORDER].sort().join()) errors.push('STATE 与 STATE_ORDER 不一致');
  for (const r of table) for (const w of r.writes || []) if (w.startsWith('state.') && !states.includes(w.slice(6))) errors.push(`${r.id}: 未知状态 ${w}`);
  for (const k of PROP_KINDS) if (!KIND_ATTRS[k]) errors.push(`KIND_ATTRS 缺 ${k}`);
  for (const k of PROP_KINDS) {
    if (k === 'gift' || k === 'guest' || k === 'lights' || k === 'bird' || k === 'squirrel' || k === 'cottage' || k === 'plum') {   // [scene·r2] 大件同小松鼠   // [xA] 灯串、小鸟同小住客：不当礼物邻居；[fb·12-06] 小松鼠同
      if (GIFT_BY_NEIGHBOR[k]) errors.push(`礼物邻居不该含 ${k}`); continue; }
    if (!GIFT_CONTENTS.includes(GIFT_BY_NEIGHBOR[k])) errors.push(`GIFT_BY_NEIGHBOR 缺或错 ${k}`);
  }
  for (const g of GT) if (!GIFT_CONTENTS.includes(GIFT_BY_GROUND[g])) errors.push(`GIFT_BY_GROUND 缺或错 ${g}`);
  for (const [k, tone] of Object.entries(LIGHT_TONE)) if (!KIND_ATTRS[k].includes('light') || !['warm', 'cold'].includes(tone)) errors.push(`光源 ${k} 配置错`);
  for (const p of PLANTS) if (!KIND_ATTRS[p].includes('life')) errors.push(`植物 ${p} 没有 life`);
  if (FESTIVE_VARIANTS.join() !== 'lamp,star,cedar') errors.push('FESTIVE_VARIANTS 变了，evaluate 要跟着改');
  // 读层表：每个步骤读的地面层和 READ_LAYERS 一致
  const groundReads = (r) => {
    const rs = [...(r.reads || []), ...(r.not || [])];
    const b = rs.some((t) => t.startsWith('base.')), d = rs.some((t) => t.startsWith('derived.'));
    return d ? 'derived' : b ? 'base' : 'none';
  };
  for (const row of READ_LAYERS) {
    if (!row.step) continue;
    for (const sid of row.step.split(',')) {
      const r = byId.get(sid);
      if (!r) { errors.push(`读层表「${row.what}」指向不存在的步骤 ${sid}`); continue; }
      const got = groundReads(r);
      // 结冰：约定写「底层是水且不在暖区」，与设计稿「派生层的水但暖区内不结」等价（融水 ⊂ 暖区）
      const ok = got === row.reads || (sid === 'N2' && got === 'base' && (r.not || []).includes('warm'));
      if (!ok) errors.push(`读层表「${row.what}」应读 ${row.reads}，步骤 ${sid} 读的是 ${got}`);
      if (row.writesDerived && !(r.writes || []).some((w) => w.startsWith('derived.'))) errors.push(`${sid} 应写派生层`);
      if (!row.writesDerived && (r.writes || []).some((w) => w.startsWith('derived.'))) errors.push(`${sid} 不该写派生层`);
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}
