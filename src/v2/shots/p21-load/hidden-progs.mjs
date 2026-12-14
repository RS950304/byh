// [p21·加载] 首帧那批程序里，有多少是「首帧根本看不见」的东西在用（藏着的层、停在岛下的、透明度 0 的）？按同步编译耗时排。
//   node src/v2/shots/p21-load/hidden-progs.mjs [--base http://127.0.0.1:5322/musicbox/dist-p21ab/after/v2.html] [--recv] [--phone]
// 同步模式（每次 linkProgram 后立刻查 LINK_STATUS）只为拿到每个程序自己的编译耗时，总时间没有意义。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const phone = args.includes('--phone'), recv = args.includes('--recv');
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const base = opt('base', 'http://127.0.0.1:5210/v2.html');
const url = `${base}?capture=1${recv ? '#' + fs.readFileSync(path.join(here, 'link.txt'), 'utf8').trim() : ''}`;
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbp21hid-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'], protocolTimeout: 300000 });
const p = await b.newPage();
await p.setViewport({ width: phone ? 390 : 1920, height: phone ? 844 : 1080, deviceScaleFactor: phone ? 3 : 1, isMobile: phone, hasTouch: phone });
await p.evaluateOnNewDocument(() => {
  try { localStorage.clear(); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  const proto = WebGL2RenderingContext.prototype, lp = proto.linkProgram;
  const ms = window.__linkMs = new WeakMap();
  proto.linkProgram = function (prog) { const t = performance.now(); lp.call(this, prog); this.getProgramParameter(prog, this.LINK_STATUS); ms.set(prog, performance.now() - t); };
});
await p.goto(url, { waitUntil: 'domcontentloaded' });
await p.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 290000, polling: 200 });
const r = await p.evaluate(() => {
  const v = window.__v2, R = v.ctx.renderer, scene = v.scene, cam = v.camera, P = R.properties;
  const firstN = v.firstFramePrograms;
  const shown = new Set(), hidden = new Map();   // program → 用它的对象名
  const progOf = (m) => (P.get(m) || {}).currentProgram;
  // 「看得见」：自己和所有祖先 visible、在主相机的层里、材质 visible 且不全透明
  scene.traverse((o) => {
    if (!o.material) return;
    let vis = true; for (let a = o; a; a = a.parent) if (!a.visible) { vis = false; break; }
    if (!o.layers.test(cam.layers)) vis = false;
    if (o.position && o.getWorldPosition && vis) { const w = o.getWorldPosition(new o.position.constructor()); if (w.y < -30) vis = false; }   // 停在岛下的预热件、松鼠
    for (const m of [].concat(o.material)) {
      if (!m) continue;
      const pr = progOf(m); if (!pr) continue;
      const mv = vis && m.visible && !(m.transparent && m.opacity === 0);
      if (mv) shown.add(pr); else { if (!hidden.has(pr)) hidden.set(pr, new Set()); hidden.get(pr).add(o.name || o.type); }
    }
  });
  const tagOf = (k) => { k = String(k); const m = k.match(/fx-decal[\w-]*|\|(ramp|brush):[^,|]{0,30}|prop-[\w-]+|bladegrass[\w-]*|flowers[\w-]*|sq4:\d|shell:\d|luxe[\w-]*/); return m ? m[0].replace(/\s+/g, ' ') : k.slice(-40).replace(/\s+/g, ' '); };
  const rows = R.info.programs.map((pr) => ({ ms: +(window.__linkMs.get(pr.program) || 0).toFixed(0), name: pr.name + ' ' + tagOf(pr.cacheKey), shown: shown.has(pr), who: hidden.has(pr) ? [...hidden.get(pr)].slice(0, 4).join(',') : '' }));
  return { firstN, total: rows.length, rows: rows.sort((a, b) => b.ms - a.ms) };
});
await b.close();
const onlyHidden = r.rows.filter((x) => !x.shown);
console.log(`程序 ${r.total}（首帧批 ${r.firstN}）；首帧看得见的 ${r.rows.length - onlyHidden.length} 个，合计 ${r.rows.filter((x) => x.shown).reduce((a, x) => a + x.ms, 0)} ms；只给看不见的东西用的 ${onlyHidden.length} 个，合计 ${onlyHidden.reduce((a, x) => a + x.ms, 0)} ms`);
if (args.includes('--top')) { console.log('— 全部按耗时 —'); for (const x of r.rows.slice(0, +opt('top', 15))) console.log(String(x.ms).padStart(6), x.shown ? '看得见' : '看不见', x.name.slice(0, 70)); }
else for (const x of onlyHidden.slice(0, 25)) console.log(String(x.ms).padStart(6), x.name.slice(0, 40), '←', x.who);
