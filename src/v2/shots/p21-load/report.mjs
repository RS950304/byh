// [p21·加载] 汇总 A/B 实测（ab/<before|after>_<dev>_<mode>_<i>.json，同一时段交替跑）成前后对比表（中位数，秒），打印 HTML 表格行。
//   node src/v2/shots/p21-load/report.mjs [--dir ab]
import fs from 'node:fs'; import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const dir = path.join(here, process.argv.includes('--dir') ? process.argv[process.argv.indexOf('--dir') + 1] : 'ab');
const med = (a) => { const b = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); return b.length ? b[Math.floor((b.length - 1) / 2)] : null; };
const rng = (a) => { const b = a.filter((x) => x != null && Number.isFinite(x)); return b.length > 1 ? `${(Math.min(...b) / 1000).toFixed(1)}–${(Math.max(...b) / 1000).toFixed(1)}` : ''; };
const ROWS = [
  ['HTML 到达', (r) => r.html],
  ['加载屏第一帧（主线程画出来）', (r) => r.seen.boot],
  ['JS 全部下载完', (r) => r.jsEnd],
  ['模块开始执行', (r) => r.marks.modules],
  ['收礼：加载屏上出现信封', (r) => r.seen.earlyEnv],
  ['WebGL 上下文建好', (r) => r.marks.renderer],
  ['第一个着色器发出', (r) => r.t.firstShader],
  ['场景建完（JS）', (r) => r.marks.sceneBuilt],
  ['首帧那批着色器编完', (r) => r.marks.compiled],
  ['第一帧画完', (r) => r.marks.frame1Done],
  ['加载屏退完 = 可操作', (r) => r.t.ready],
  ['收礼：桌上信封可以点', (r) => r.seen.envelope],
];
const SEGS = [
  ['· 模块 → 上下文', (r) => r.marks.renderer - r.marks.modules],
  ['· 建场景 JS（上下文 → 场景建完）', (r) => r.marks.sceneBuilt - r.marks.renderer],
  ['· 只等编译（场景建完 → 编完）', (r) => r.marks.compiled - r.marks.sceneBuilt],
  ['· 第一帧', (r) => r.marks.frame1Done - r.marks.compiled],
  ['· 揭开动画', (r) => r.t.ready - r.marks.frame1Done],
  ['主线程最长一次卡住', (r) => Math.max(0, ...r.longtasks.map((l) => l[1]))],
];
// 第一轮（ab/round1，收礼信封还没预载图）和第二轮合在一起取中位数；--only 只看本轮
const dirs = process.argv.includes('--only') ? [dir] : [dir, path.join(dir, 'round1')].filter((d) => fs.existsSync(d));
const load = (v, dev, mode) => dirs.flatMap((d) => fs.readdirSync(d).filter((f) => f.startsWith(`${v}_${dev}_${mode}_`) && f.endsWith('.json')).flatMap((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')).runs));
const s = (ms) => (ms == null ? '—' : (ms / 1000).toFixed(1));
for (const [name, dev, mode] of [['电脑 · 做', 'desk', 'make'], ['电脑 · 收', 'desk', 'recv'], ['手机 · 做', 'phone', 'make'], ['手机 · 收', 'phone', 'recv']]) {
  const A = load('before', dev, mode), B = load('after', dev, mode), C = load('noearly', dev, mode);
  if (!A.length && !B.length) continue;
  console.log(`\n<!-- ${name}：前 ${A.length} 次 / 后 ${B.length} 次${C.length ? ` / 后但不边建边编 ${C.length} 次` : ''} -->`);
  for (const [label, g] of [...ROWS, ...SEGS]) {
    const val = (R) => R.map((r) => { try { return g(r); } catch (e) { return null; } });
    const va = val(A), vb = val(B), vc = val(C);
    const a = med(va), b = med(vb), c = med(vc);
    if (a == null && b == null) continue;
    console.log(`<tr><td>${label}</td><td class="n">${s(a)}</td><td class="n">${s(b)}</td>${C.length ? `<td class="n">${s(c)}</td>` : ''}<td class="n dim">${rng(va)} / ${rng(vb)}${C.length ? ` / ${rng(vc)}` : ''}</td></tr>`);
  }
  const pick = (R, f) => med(R.map(f));
  console.log(`<!-- 程序：前 ${pick(A, (r) => r.programs)}（链接 ${pick(A, (r) => r.nLinks)}，首帧批 ${pick(A, (r) => r.firstFramePrograms)}） 后 ${pick(B, (r) => r.programs)}（链接 ${pick(B, (r) => r.nLinks)}，首帧批 ${pick(B, (r) => r.firstFramePrograms)}）；错误 前 ${A.map((r) => r.errors.length).join(',')} 后 ${B.map((r) => r.errors.length).join(',')} -->`);
}
