// [p24·加载] ⑤ 木 / 漆贴图离线出图：离线图拷进渲染目标的字节 vs 运行时现烘的字节，逐字节比；顺带看程序数、走的是哪条路。
//   node src/v2/shots/p24-load/wood-check.mjs [--phone] [--kinds walnut,ebony,peacock] [--base http://127.0.0.1:5210/v2.html]
//   每一款：同一台机器、同一块显卡上开两页（默认 = 离线图；?woodbake=1 = 运行时烘），读回两张渲染目标（颜色 map、遮罩 mask）比。产出：本目录 wood-check_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const phone = args.includes('--phone'), W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const KINDS = opt('kinds', 'walnut').split(','), BASE = opt('base', 'http://127.0.0.1:5210/v2.html');
const STYLE = { walnut: 0, ebony: 1, peacock: 2 };
const browser = await launch(W, H);
async function grab(q) {
  const { page, errs } = await open(browser, `${BASE}?capture${q}`, { phone, W, H });
  await sleep(1500);
  const out = { progsFirst: await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length), kinds: {} };
  for (const kind of KINDS) {
    out.kinds[kind] = await page.evaluate(async (style) => {
      const v = window.__v2;
      if (v.look.style !== style) v.setLook({ ...v.look, style }, false);
      const lu = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/lab\/luxe\.js(\?|$)/.test(n)) || '/lab/luxe.js';
      const L = await import(lu);
      await L.luxeBakes(); await new Promise((r) => setTimeout(r, 400)); await L.luxeBakes();
      const name = ['walnut', 'ebony', 'peacock'][style], e = L.luxeWoodTargets()[name];
      const R = v.ctx.renderer, r = { offline: window.__woodOffline || 0 };
      for (const k of ['map', 'mask']) {
        const rt = e.targets[k], buf = new Uint8Array(rt.width * rt.height * 4);
        R.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf);
        let h = 2166136261 >>> 0; for (let i = 0; i < buf.length; i++) h = Math.imul(h ^ buf[i], 16777619) >>> 0;
        let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        r[k] = { w: rt.width, h: rt.height, hash: h, b64: btoa(s) };
      }
      return r;
    }, STYLE[kind]);
  }
  out.progs = await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length);
  out.errs = errs;
  await page.close();
  return out;
}
const off = await grab(''), live = await grab('&woodbake=1');
const rep = { dev: D, progs: { offline: [off.progsFirst, off.progs], runtime: [live.progsFirst, live.progs] }, errs: { offline: off.errs, runtime: live.errs }, kinds: {} };
for (const kind of KINDS) {
  const R = {};
  for (const k of ['map', 'mask']) {
    const a = Buffer.from(off.kinds[kind][k].b64, 'base64'), b = Buffer.from(live.kinds[kind][k].b64, 'base64');
    let nd = 0, max = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d) { nd++; if (d > max) max = d; } }
    R[k] = { size: `${off.kinds[kind][k].w}×${off.kinds[kind][k].h}`, sameBytes: a.equals(b), bytesDiff: nd, maxDiff: max };
  }
  R.offlineUsed = off.kinds[kind].offline; R.runtimeOffline = live.kinds[kind].offline;
  rep.kinds[kind] = R;
  console.log(R.map.sameBytes && R.mask.sameBytes ? 'ok  ' : 'FAIL', `${D} ${kind}`, `map ${R.map.size} ${R.map.sameBytes ? '逐字节相同' : `不同 ${R.map.bytesDiff} 字节，最大差 ${R.map.maxDiff}`}`, `mask ${R.mask.sameBytes ? '逐字节相同' : `不同 ${R.mask.bytesDiff}`}`, `离线页走离线图 ${R.offlineUsed} 次 / 现烘页 ${R.runtimeOffline} 次`);
}
console.log(D, '程序数（首帧后 / 换款后）：离线', rep.progs.offline.join(' / '), '现烘', rep.progs.runtime.join(' / '), '报错', off.errs.length + live.errs.length);
fs.writeFileSync(path.join(HERE, `wood-check_${D}.json`), JSON.stringify(rep, null, 1));
await browser.close();
