// [perf] 每帧 GL 调用流量：画了几次、传了多少字节的顶点 / 贴图、换了几次帧缓冲、几次 blit（解析）。停着 / 放歌各量一段。
//   node src/v2/shots/perf/gltraffic.mjs [--dsf 1.5] [--extra "perf=off"]
import { launch, open, opt, sleep, pageCounters } from './lib.mjs';
const dsf = +opt('dsf', 1.5), extra = opt('extra', '');
const { browser, page, errs } = await launch({ dsf });
await page.evaluateOnNewDocument(() => {
  const T = window.__gl = { draw: 0, bufData: 0, bufBytes: 0, tex: 0, texBytes: 0, fbo: 0, blit: 0, uniform: 0, useProgram: 0, clear: 0, calls: 0, texBy: {}, bufBy: {} };
  const P = WebGL2RenderingContext.prototype;
  const size = (a) => (a && a.byteLength != null ? a.byteLength : typeof a === 'number' ? a : 0);
  const wrap = (name, fn) => { const f = P[name]; P[name] = function (...a) { T.calls++; fn(a, this); return f.apply(this, a); }; };
  for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) wrap(n, () => { T.draw++; });
  wrap('bufferData', (a) => { T.bufData++; const s = size(a[1]); T.bufBytes += s; const k = new Error().stack.split('\n').slice(3, 9).map((l) => (l.match(/(\w+\.js)[^:]*:(\d+)/) || []).slice(1, 3).join(':')).filter((x) => x && !/^three/.test(x)).slice(0, 2).join('<'); T.bufBy[k] = (T.bufBy[k] || 0) + s; });
  wrap('bufferSubData', (a) => { T.bufData++; const s = size(a[2]); T.bufBytes += s; const k = new Error().stack.split('\n').slice(3, 10).map((l) => (l.match(/(\w+\.js)[^:]*:(\d+)/) || []).slice(1, 3).join(':')).filter((x) => x && !/^three/.test(x)).slice(0, 2).join('<'); T.bufBy[k] = (T.bufBy[k] || 0) + s; });
  for (const n of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'texStorage2D']) wrap(n, (a) => { T.tex++; const last = a[a.length - 1]; const s = size(last) || (last && last.width ? last.width * last.height * 4 : 0); T.texBytes += s; const k = new Error().stack.split('\n').slice(3, 12).map((l) => (l.match(/(\w+\.js)[^:]*:(\d+)/) || []).slice(1, 3).join(':')).filter((x) => x && !/^three/.test(x)).slice(0, 2).join('<'); T.texBy[k] = (T.texBy[k] || 0) + s; });
  wrap('bindFramebuffer', () => { T.fbo++; });
  wrap('blitFramebuffer', () => { T.blit++; });
  wrap('useProgram', () => { T.useProgram++; });
  wrap('clear', () => { T.clear++; });
  for (const n of Object.getOwnPropertyNames(P)) if (/^uniform/.test(n) && typeof Object.getOwnPropertyDescriptor(P, n).value === 'function') wrap(n, () => { T.uniform++; });
});
await open(page, `http://127.0.0.1:5210/v2.html?${extra}`);
await sleep(9000);
async function seg(name, ms) {
  await page.evaluate(() => { const T = window.__gl; for (const k of Object.keys(T)) if (typeof T[k] === 'number') T[k] = 0; T.texBy = {}; T.bufBy = {}; });
  const c0 = await pageCounters(page); await sleep(ms); const c1 = await pageCounters(page);
  const T = await page.evaluate(() => window.__gl), n = c1.raf.n - c0.raf.n;
  const per = (v) => +(v / n).toFixed(1);
  const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}=${(v / n / 1024).toFixed(1)}KB`).join('  ');
  console.log(`${name}: ${n} 帧 | 每帧 draw ${per(T.draw)}  uniform ${per(T.uniform)}  useProgram ${per(T.useProgram)}  bindFBO ${per(T.fbo)}  blit ${per(T.blit)}  clear ${per(T.clear)}  顶点上传 ${per(T.bufData)} 次 ${(T.bufBytes / n / 1024).toFixed(1)} KB  贴图上传 ${per(T.tex)} 次 ${(T.texBytes / n / 1024).toFixed(1)} KB  GL 调用共 ${per(T.calls)}`);
  if (T.bufBytes) console.log('   顶点上传来源：', top(T.bufBy));
  if (T.texBytes) console.log('   贴图上传来源：', top(T.texBy));
}
await seg('停着', 5000);
await page.evaluate(() => window.__v2.autoWind()); await sleep(5000);
await seg('放歌', 6000);
console.log(errs.slice(0, 3));
await browser.close();
