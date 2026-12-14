// [p23·加载·Fable] 列 probe.mjs 结果里编译最久的程序。 node shaders.mjs out/x.json [n=20]
import fs from 'node:fs';
const r = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).runs[0], n = +(process.argv[3] || 20), m = r.marks;
console.log(`case=${m.case} mounted=${m.mounted} box=${m.box} built=${m.sceneBuilt} compiled=${m.compiled} revealed=${m.revealed}`);
const ps = r.progs.filter((p) => p.done != null).map((p) => ({ ...p, d: p.done - p.t0 })).sort((a, b) => b.d - a.d);
console.log('发出→就绪(ms) 发出时刻 就绪时刻 [轮询间隔] 源码KB 名字 | 特征 uniform');
for (const p of ps.slice(0, n)) console.log(String(p.d).padStart(6), String(p.t0).padStart(6), String(p.done).padStart(6), `[${p.lag ?? '-'}]`.padStart(7), String(Math.round(p.len / 1024)).padStart(4), p.name || '-', '|', p.sig);
const b = {}; for (const p of r.progs) { const k = (Math.floor(p.t0 / 1000)) + 's'; b[k] = (b[k] || 0) + 1; }
console.log('各秒发出的程序数：', JSON.stringify(b), ' 最后一个首帧前程序就绪：', Math.max(...ps.filter((p) => p.t0 < m.compiled).map((p) => p.done)));
