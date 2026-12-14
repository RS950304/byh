// [fb·p2a] 现成盒自测：每个现成盒必须碰出它该有的变化，且不剧透顶级奇观（极光、平安夜）。防止以后改规则悄悄失效。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../src/v2/data/presets.js';
import { decodeBox3 } from '../src/v2/data/codec3.js';
import { evaluate } from '../src/v2/react/index.js';
import { MAX_PROPS, SONG_KNOWN } from '../src/v2/contract.js';

const evalPreset = (p) => {
  const d = decodeBox3(p.code);
  assert.ok(d.ok, `${p.id} 解不开：${d.error && d.error.message}`);
  const props = d.box.props.map((q, i) => ({ id: i + 1, kind: q.kind, step: q.step, rq: q.rq, yaw: q.yaw }));
  return { box: d.box, r: evaluate({ grid: d.box.grid, props }) };
};

test('五个现成盒：名字、编码都在，歌号写死，件数在上限内', () => {
  assert.equal(PRESETS.length, 5);
  assert.deepEqual(PRESETS.map((p) => p.name), ['炉边小夜', '节日大松', '雪原', '糖梅花园', '冰湖']);   // [fb·F1] 「主题」五个
  const songs = { hearth: 3, pine: 2, snowmen: 6, garden: 4, lake: 5 };   // 我们祝你圣诞快乐 / 铃儿响叮当 / 绿袖子 / 糖梅仙子之舞 / 钟声颂
  for (const p of PRESETS) {
    const { box } = evalPreset(p);
    assert.equal(box.song, songs[p.id], `${p.id} 歌号`);
    assert.ok(box.song >= 1 && box.song <= SONG_KNOWN);
    assert.ok(box.props.length > 0 && box.props.length <= MAX_PROPS);
    assert.equal(box.letter, null, `${p.id} 不该带信`);
    assert.equal(box.persona, null, `${p.id} 不该带人格戳`);
  }
});

test('每个现成盒碰出它该有的变化', () => {
  for (const p of PRESETS) {
    const { r } = evalPreset(p), e = p.expect || {};
    const rids = new Set(r.reactions.map((x) => x.rid)), wids = new Set(r.wonders.map((w) => w.wid)), nearR = new Set(r.near.map((n) => n.rid).filter(Boolean));
    for (const rid of e.reactions || []) assert.ok(rids.has(rid), `${p.name} 少了反应 ${rid}（现有 ${[...rids].join(' ')}）`);
    for (const wid of e.wonders || []) assert.ok(wids.has(wid), `${p.name} 少了奇观 ${wid}`);
    for (const rid of e.near || []) assert.ok(nearR.has(rid), `${p.name} 少了「差一点」${rid}`);
    if (e.bridges) assert.ok((r.bridges || []).length >= e.bridges, `${p.name} 溪上没架桥`);
  }
});

test('现成盒不剧透顶级奇观：没有极光、没有平安夜；节日树只在「节日大松」', () => {
  for (const p of PRESETS) {
    const { r } = evalPreset(p);
    const wids = r.wonders.map((w) => w.wid);
    assert.ok(!wids.includes('aurora'), `${p.name} 出了极光`);
    assert.ok(!wids.includes('eve'), `${p.name} 出了平安夜`);
    if (p.id !== 'pine') assert.ok(!wids.includes('festive'), `${p.name} 出了节日树`);
  }
});

test('具体关系：灯串、小鸟挂在节日树上；四个雪人都在炉边、小狐狸靠灯睡；铃兰被星星点亮；冰湖的雪人冻了水、灯有倒影', () => {
  const by = (id) => evalPreset(PRESETS.find((p) => p.id === id));
  {
    const { r } = by('pine');
    const tree = Object.entries(r.propStates).find(([, s]) => s.kind === 'tree' && s.states.includes('festive'));
    assert.ok(tree, '没有节日树');
    assert.ok(tree[1].states.includes('strung'), '节日树没缠灯串');
    const bird = Object.values(r.propStates).find((s) => s.kind === 'bird');
    assert.ok(bird && bird.states.includes('hung') && bird.partner.host === +tree[0], '小鸟没落在节日树上');
  }
  {
    const { r } = by('snowmen');
    const men = Object.values(r.propStates).filter((s) => s.kind === 'snowman');
    assert.equal(men.length, 4);
    assert.ok(men.every((s) => s.states.includes('hearth')), '有雪人不在炉边');
    const fox = Object.values(r.propStates).find((s) => s.kind === 'guest');
    assert.ok(fox && fox.states.includes('doze'), '小狐狸没靠灯睡');
  }
  {
    const { r } = by('garden');
    const lit = Object.values(r.propStates).filter((s) => s.kind === 'lily' && s.states.includes('lit'));
    assert.ok(lit.length >= 3 && lit.every((s) => s.light === 'cold'), '铃兰没被星星点亮');
  }
  {
    const { r } = by('lake');
    const man = Object.values(r.propStates).find((s) => s.kind === 'snowman');
    assert.ok(man && man.states.includes('freezing'), '冰湖的雪人没冻水');
    const lamp = Object.values(r.propStates).find((s) => s.kind === 'lamp');
    assert.ok(lamp && lamp.states.includes('reflect'), '冰湖的灯没倒影');
  }
});

test('[scene·r2] 每个主题都有调大的主角（≥ 1.4 倍），而且五个主角各不相同：小木屋 / 大松 / 大雪人 / 糖梅树 / 高灯', () => {
  const HERO = { hearth: 'cottage', pine: 'tree', snowmen: 'snowman', garden: 'plum', lake: 'lamp' };
  for (const p of PRESETS) {
    const { box } = evalPreset(p);
    const vol = (q) => (q.size ? q.size.s * Math.sqrt((q.size.w ?? 1) * (q.size.h ?? 1)) : 1);
    const top = [...box.props].sort((a, b) => vol(b) - vol(a))[0];
    assert.ok(vol(top) >= 1.4, `${p.name} 没有主角（最大 ${vol(top)}）`);
    assert.equal(top.kind, HERO[p.id], `${p.name} 的主角应是 ${HERO[p.id]}，现在是 ${top.kind}`);
  }
});

test('[scene·r2] 炉边小夜 = 示范盒：小木屋在，上课用的灯、雪人、礼物、松都还在原拍位', () => {
  const { box } = evalPreset(PRESETS.find((p) => p.id === 'hearth'));
  const at = (k, step) => box.props.some((q) => q.kind === k && q.step === step);
  assert.ok(at('cottage', 20), '没有小木屋');
  for (const [k, st] of [['lamp', 4], ['snowman', 6], ['gift', 2], ['tree', 28], ['lamp', 0]]) assert.ok(at(k, st), `${k}@${st} 不在了`);
});
