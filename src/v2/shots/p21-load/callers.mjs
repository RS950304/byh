// [p21·加载] 读 cpu-profile.mjs --save 存下的采样，看某个函数被谁调（up）或它调了谁（down），按耗时排。
//   node src/v2/shots/p21-load/callers.mjs <prof.json> <函数名> [up|down] [深度=1]
import fs from 'node:fs';
const [file, want, dir = 'down', depthArg = '1'] = process.argv.slice(2);
const depth = +depthArg;
const p = JSON.parse(fs.readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n])); const parent = new Map(); for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
const key = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
const agg = new Map();
for (let i = 0; i < p.samples.length; i++) {
  const ms = (p.timeDeltas[i + 1] || 0) / 1000; const st = []; let c = p.samples[i];
  while (c != null) { st.push(key(byId.get(c))); c = parent.get(c); }
  const j = st.findIndex((s) => s.startsWith(want + ' ')); if (j < 0) continue;
  const k = dir === 'up' ? st.slice(j + 1, j + 1 + depth).join(' < ') : st.slice(Math.max(0, j - depth), j).reverse().join(' > ');
  if (!k) continue;
  agg.set(k, (agg.get(k) || 0) + ms);
}
console.log([...agg].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => `${v.toFixed(0).padStart(6)} ${k}`).join('\n'));
