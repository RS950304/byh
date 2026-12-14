// p28 拍片：片中「同一只盒子」的搜索——节日大松 + 星挂树顶（= 平安夜）+ 雪人旁一盏灯，再随机添几件，找人格落在目标型的那一只。
//   node src/v2/shots/p28-film/box-search.mjs [目标代号=WGOX] [次数=4000]
import * as C from '../../data/codec3.js';
import { PRESETS } from '../../data/presets.js';
import { personaOf } from '../../persona/classify.js';
import { evaluate } from '../../react/index.js';
const target = process.argv[2] || 'WGOX', N = +(process.argv[3] || 4000);
const pine = C.decodeBox3(PRESETS.find((p) => p.id === 'pine').code).box;
const base = pine.props.filter((p) => p.kind !== 'squirrel');
const star = { kind: 'star', step: 5, r: 3.45, rq: 115, yaw: 0 };
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const KINDS = ['lamp', 'gift', 'snowman', 'stone', 'tree', 'star', 'lamp', 'snowman'];
const hits = [];
for (let it = 0; it < N; it++) {
  const props = [...base, star];
  const n = Math.floor(rnd() * 6);
  for (let k = 0; k < n; k++) {
    const kind = KINDS[Math.floor(rnd() * KINDS.length)];
    const step = Math.floor(rnd() * 32), rq = 50 + Math.floor(rnd() * 140);
    props.push({ kind, step, rq, r: rq * 0.03, yaw: 0 });
  }
  const box = { ...pine, props, persona: null, song: 5 };
  let cls;
  try { cls = personaOf(box, null).cls; } catch (e) { continue; }
  if (cls.code !== target || !cls.eligible) continue;
  const res = evaluate ? (() => { try { return evaluate(box); } catch (e) { return null; } })() : null;
  hits.push({ n, cls: cls.scores, extra: props.slice(base.length + 1) });
  if (hits.length >= 5) break;
}
console.log(JSON.stringify(hits, null, 0));
// 基础盒本身
console.log('base+star', JSON.stringify(personaOf({ ...pine, props: [...base, star] }, null).cls));
