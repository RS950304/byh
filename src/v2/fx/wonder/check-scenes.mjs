// 用 A 的真求值器核对测试页场景：每一步出了哪些反应 / 奇观 / 差一点 / 礼物。
//   node src/v2/fx/wonder/check-scenes.mjs [场景名]
import { evaluate, diff } from '../../react/index.js';
import { SCENES, propsAt, baseOf } from './scenes.js';

const only = process.argv[2];
for (const [name, sc] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const grid = sc.grid();
  let prev = null;
  console.log(`\n== ${name}：${sc.label}`);
  for (let k = 0; k < sc.steps.length; k++) {
    const res = evaluate(baseOf(grid, propsAt(sc, k)));
    const d = diff(prev, res);
    const ps = Object.entries(res.propStates).map(([id, p]) => `${id}${p.kind[0]}[${p.ground}${p.states.length ? ':' + p.states.join(',') : ''}${p.light ? ' ' + p.light + '/by' + p.litBy + '/h' + p.litHop : ''}]`).join(' ');
    console.log(` 步 ${k}：${ps}`);
    console.log(`   反应 ${res.reactions.map((r) => r.key).join(' ')}`);
    console.log(`   奇观 ${res.wonders.map((w) => `${w.key}/${w.variant}${w.top ? '*' : ''}`).join(' ') || '—'}  top=${res.top}  冰片 ${res.ice.comps.map((c) => `${c.idx}:${c.size}${c.lit ? '亮' : ''}`).join(' ') || '—'}`);
    console.log(`   差一点 ${res.near.map((n) => n.key).join(' ') || '—'}  礼物 ${res.gifts.map((g) => `${g.id}→${g.content}`).join(' ') || '—'}`);
    if (prev) console.log(`   diff +${d.reactions.added.map((r) => r.key).join(',')} +${d.wonders.added.map((w) => w.key).join(',')}`);
    prev = res;
  }
}
