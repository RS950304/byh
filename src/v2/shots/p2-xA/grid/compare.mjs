// 往返前后的网格对求值结果的影响：node compare.mjs（读 rt-wt-now.json）
import fs from 'node:fs';
import { decodeBox3, encodeBox3 } from '../../../data/codec3.js';
import { evaluate } from '../../../react/index.js';
import { cellCenter } from '../../../data/codec3.js';
const fx = JSON.parse(fs.readFileSync(new URL('../../../react/fixtures/boxes.json', import.meta.url), 'utf8'));
const codes = { demo: fx.demo, ...fx.random };
const rt = JSON.parse(fs.readFileSync(new URL('./rt-wt-now.json', import.meta.url), 'utf8'));
for (const o of rt) {
  if (o.same) continue;
  const a = decodeBox3(codes[o.name]).box;
  const g2 = a.grid.slice(); for (const [n, , , , v] of o.cells) g2[n] = v;
  const props = a.props.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq }));
  const strip = (r) => JSON.stringify({ ...r, derived: Array.from(r.derived), warm: Array.from(r.warm), ground: Array.from(r.ground), terrace: Array.from(r.terrace), ice: { comps: r.ice.comps } });
  const r1 = evaluate({ grid: a.grid, props }), r2 = evaluate({ grid: g2, props });
  const sameAll = strip(r1) === strip(r2);
  const rest = (r) => JSON.stringify([r.propStates, r.reactions, r.wonders, r.near, r.gifts, Array.from(r.derived), Array.from(r.ground)]);
  const radii = o.cells.map(([n, i, j]) => { const [x, z] = cellCenter(i, j); return +Math.hypot(x, z).toFixed(2); });
  console.log(o.name, 'cells', o.cells.length, 'r', JSON.stringify(radii), 'evalIdentical', sameAll, 'statesReactionsWondersGround', rest(r1) === rest(r2));
}
