// [p21·加载] 启动段 CPU 采样：按 __boot 打点切段，每段列「含子调用」最贵的函数（找场景搭建里谁最贵）。
//   node src/v2/shots/p21-load/cpu-profile.mjs [--base http://127.0.0.1:5210/v2.html] [--recv] [--phone] [--until sceneBuilt] [--top 12] [--save prof.json]
// 用 dev 服务时函数名、文件名可读（生产包是压缩过的）；只用来排名，不当耗时数字。
// 打点对齐：页面里每打一个点，就跑一个叫 MARK_<名字> 的函数空转 1 毫秒，采样里能看到它 → 知道这个点在采样时间轴上的位置。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const base = opt('base', 'http://127.0.0.1:5210/v2.html'), recv = args.includes('--recv'), until = opt('until', 'sceneBuilt'), TOP = +opt('top', 12);
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const url = `${base}?capture=1${recv ? '#' + fs.readFileSync(path.join(here, 'link.txt'), 'utf8').trim() : ''}`;
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbp21prof-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1920,1080'], protocolTimeout: 300000 });
const p = await b.newPage();
const phone = args.includes('--phone');
await p.setViewport(phone ? { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { width: 1920, height: 1080 });
if (phone) await p.emulateCPUThrottling(4);   // --phone：手机视口（LOW 档）+ CPU 4× 降速（不限网速：只看 CPU）
await p.evaluateOnNewDocument(() => {
  try { localStorage.clear(); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  const spin = (name) => new Function(`return function ${name.replace(/\W/g, '_')}() { const t = performance.now(); while (performance.now() - t < 1.2); }`)();   // 函数名要写死在源码里，采样器才认得（计算属性名在采样里是空的）
  const marks = new Proxy({}, { set(t, k, v) { t[k] = v; spin('MARK_' + String(k))(); return true; } });
  window.__boot = { marks };
});
const cdp = await p.createCDPSession();
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
await p.goto(url, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(`window.__boot && window.__boot.marks && window.__boot.marks[${JSON.stringify(until)}] != null`, { timeout: 280000, polling: 50 });
const { profile } = await cdp.send('Profiler.stop');
if (opt('save', null)) fs.writeFileSync(opt('save', null), JSON.stringify(profile));
const marks = await p.evaluate(() => ({ ...window.__boot.marks }));
await b.close();

const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
const key = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
// 切段
let t = profile.startTime; const seg = []; let cur = 'pre';
const segs = new Map();
for (let i = 0; i < profile.samples.length; i++) {
  t += profile.timeDeltas[i];
  const ms = (profile.timeDeltas[i + 1] || 0) / 1000;
  const keys = []; let c = profile.samples[i];
  while (c != null) { keys.push(key(byId.get(c))); c = parent.get(c); }
  const m = keys.find((k) => k.startsWith('MARK_'));
  if (m) { cur = m.split(' ')[0].slice(5); continue; }
  if (!segs.has(cur)) segs.set(cur, { total: 0, idle: 0, fn: new Map() });
  const S = segs.get(cur);
  if (keys[0].startsWith('(idle)')) { S.idle += ms; continue; }
  S.total += ms;
  for (const k of new Set(keys)) S.fn.set(k, (S.fn.get(k) || 0) + ms);
}
console.log('marks', JSON.stringify(marks));
const skip = /^\((root|program)\)|^main main\.js|chunk-|three|^WebGL|^render|^setProgram|^onFirstUse|^get(Uniforms|Attributes)/;
for (const [name, S] of segs) {
  console.log(`\n== 到 ${name} 之后那一段：忙 ${S.total.toFixed(0)} ms，闲 ${S.idle.toFixed(0)} ms ==`);
  console.log([...S.fn].filter(([k]) => !skip.test(k) || /^\(program\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`).join('\n'));
}
