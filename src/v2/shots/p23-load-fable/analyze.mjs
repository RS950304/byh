// [p23·加载·Fable] 分析 probe.mjs --profile 存下的 .cpuprofile：主线程时间花在哪。
//   node src/v2/shots/p23-load-fable/analyze.mjs <x.cpuprofile> --dist <不压缩 + sourcemap 的打包目录> [--top 30] [--seg ui] [--json out.json]
// 四张表：
//   1 按函数自身耗时（self）
//   2 按源文件自身耗时
//   3 「归责」：three / 原生调用（WebGL、DOM）的自身耗时记到调用链上最近的那个业务函数（src/、lab/）头上 —— 看是谁让 three 忙的
//   --callers <函数名>：这个函数的时间（含子调用）按「最近的业务调用者链」分摊，看是谁在调它
//   4 按启动打点分段，每段含子调用最贵的函数（--seg 只看一段，列得更长）
import fs from 'node:fs'; import path from 'node:path'; import { SourceMap } from 'node:module';
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const cpu = JSON.parse(fs.readFileSync(args[0], 'utf8')), dist = opt('dist', null), TOP = +opt('top', 30), SEG = opt('seg', null);
const maps = new Map();
const smFor = (u) => {
  if (!dist || !u) return null;
  const f = u.split('/').pop().split('?')[0];
  if (!maps.has(f)) { const p = path.join(dist, 'assets', f + '.map'); maps.set(f, fs.existsSync(p) ? new SourceMap(JSON.parse(fs.readFileSync(p, 'utf8'))) : null); }
  return maps.get(f);
};
const srcOf = (cf) => {
  if (!cf.url) return '(native)';
  const sm = smFor(cf.url);
  if (sm) { const e = sm.findEntry(cf.lineNumber, cf.columnNumber); if (e && e.originalSource) { const s = e.originalSource.replace(/\\/g, '/'); return /node_modules\/three\//.test(s) ? 'three' : s.replace(/^.*?((src|lab)\/)/, '$1').replace(/^(\.\.\/)+/, ''); } }
  return cf.url.split('/').pop().split('?')[0];
};
const parent = new Map(); for (const n of cpu.nodes) for (const c of n.children || []) parent.set(c, n.id);
const info = new Map();
for (const n of cpu.nodes) { const src = srcOf(n.callFrame), fn = n.callFrame.functionName || '(anon)'; info.set(n.id, { fn, src, key: `${fn} @ ${src}`, app: /^(src|lab)\//.test(src) }); }
const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
const CALLERS = opt('callers', null), callerMap = new Map();
const selfFn = new Map(), selfSrc = new Map(), blameFn = new Map(), blameSrc = new Map(), segs = new Map();
let cur = 'start', busy = 0, idle = 0;
for (let i = 0; i < cpu.samples.length; i++) {
  const ms = (cpu.timeDeltas[i + 1] || 0) / 1000;
  const id = cpu.samples[i], me = info.get(id);
  const chain = []; let c = id; while (c != null) { chain.push(info.get(c)); c = parent.get(c); }
  const mk = chain.find((x) => x.fn.startsWith('MARK_'));
  if (mk) { cur = mk.fn.slice(5); continue; }
  if (!segs.has(cur)) segs.set(cur, { busy: 0, idle: 0, incl: new Map(), blame: new Map() });
  const S = segs.get(cur);
  if (me.fn === '(idle)') { idle += ms; S.idle += ms; continue; }
  busy += ms; S.busy += ms;
  add(selfFn, me.key, ms); add(selfSrc, me.src === '(native)' ? `(native) ${me.fn}` : me.src, ms);
  // 归责：调用链上最近的业务函数（不算 main 这个大壳：它下面再往上找不到就记到「main 直接」）
  const owner = chain.find((x) => x.app && x.fn !== 'main') || chain.find((x) => x.app) || me;
  add(blameFn, owner.key, ms); add(blameSrc, owner.app ? owner.src : `(无业务调用者) ${me.src === '(native)' ? me.fn : me.src}`, ms); add(S.blame, owner.key, ms);
  for (const k of new Set(chain.map((x) => x.key))) add(S.incl, k, ms);
  if (CALLERS) { const at = chain.findIndex((x) => x.fn === CALLERS); if (at >= 0) add(callerMap, chain.slice(at + 1).filter((x) => x.app && x.fn !== 'main').slice(0, 4).map((x) => x.fn).join(' ← ') || '(main 直接)', ms); }
}
const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [Math.round(v), k]);
const glue = /^\((root|program|anon)\)|^main @ src\/v2\/main\.js|^onAnimationFrame/;
const res = { busy: Math.round(busy), idle: Math.round(idle), selfFn: top(selfFn, 60), selfSrc: top(selfSrc, 40), blameFn: top(blameFn, 60), blameSrc: top(blameSrc, 40),
  segs: [...segs].map(([name, S]) => ({ after: name, busy: Math.round(S.busy), idle: Math.round(S.idle), incl: top(S.incl, 80).filter(([, k]) => !glue.test(k)).slice(0, 40), blame: top(S.blame, 20) })) };
if (opt('json', null)) fs.writeFileSync(opt('json', null), JSON.stringify(res, null, 1));
const pr = (t, rows) => { console.log(`\n== ${t} ==`); for (const [v, k] of rows) console.log(String(v).padStart(7), (v / busy * 100).toFixed(1).padStart(5) + '%', k); };
if (CALLERS) { console.log(`== ${CALLERS} 的调用者 ==`); for (const [k, v] of [...callerMap].sort((a, b) => b[1] - a[1]).slice(0, TOP)) console.log(String(Math.round(v)).padStart(7), k); process.exit(0); }
console.log(`主线程忙 ${res.busy} ms，闲 ${res.idle} ms（含采样开销）`);
if (!SEG) { pr('1 按函数自身耗时', res.selfFn.slice(0, TOP)); pr('2 按源文件自身耗时', res.selfSrc.slice(0, TOP)); pr('3a 归责到业务函数（含它引起的 three / 原生耗时）', res.blameFn.slice(0, TOP)); pr('3b 归责到业务源文件', res.blameSrc.slice(0, TOP)); }
console.log('\n== 4 分段 ==');
for (const s of res.segs) { if (SEG && s.after !== SEG) continue; console.log(`-- 「${s.after}」之后：忙 ${s.busy} 闲 ${s.idle}`); for (const [v, k] of s.incl.slice(0, SEG ? 40 : 8)) console.log('   ', String(v).padStart(6), k); if (SEG) { console.log('   归责：'); for (const [v, k] of s.blame) console.log('   ', String(v).padStart(6), k); } }
