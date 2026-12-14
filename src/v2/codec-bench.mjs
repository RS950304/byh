// 第三版编码实测：lab/demo.js 的 8 种随机刷法 + 示范，各生成一个盒子 → 编码 → 还原，统计链接长度与还原保真度，
// 并对其中 3 个截「原样 / 还原后」并排图（全景 + 俯视）。
//   node src/v2/codec-bench.mjs [输出目录=src/v2/shots/codec] [--seed 1] [--pairs demo,newbie,stream]
// 需要 dev 服务在 127.0.0.1:5210。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'src/v2/shots/codec';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const seed = +opt('seed', 1);
const pairs = String(opt('pairs', 'demo,newbie,stream')).split(',');
fs.mkdirSync(out, { recursive: true });
const W = 1280, H = 720;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`],
  protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/v2.html?capture=1&q=high&stub=all', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
await page.addStyleTag({ content: '#ui,#hint,#toast{display:none!important}' });

// 页面内：精细网格上逐点比较「可见地面种类」与「台地 / 挖低」
await page.evaluate(async () => {
  const G = await import('/src/v2/data/grid.js');
  const T = await import('/lab/terrain.js');
  const t = window.__v2.terrain;
  window.__bench = {
    fine() {
      const M = T.NV * T.NV, kind = new Uint8Array(M), lvl = new Uint8Array(M), ins = new Uint8Array(M);
      const names = ['none', 'grass', 'snow', 'water', 'flower', 'path'];
      for (let n = 0; n < M; n++) {
        if (t.rad[n] > T.RI - 0.05) continue;
        ins[n] = 1;
        kind[n] = names.indexOf(G.kindFromLayers((k) => t.L[k][n]));
        lvl[n] = t.H[n] > T.H_ON ? 1 : t.H[n] < -0.12 ? 2 : 0;
      }
      return { kind, lvl, ins };
    },
    compare(a, b) {
      let n = 0, k = 0, l = 0; const per = {};
      const names = ['none', 'grass', 'snow', 'water', 'flower', 'path'];
      for (let i = 0; i < a.ins.length; i++) {
        if (!a.ins[i]) continue;
        n++;
        if (a.kind[i] === b.kind[i]) k++;
        if (a.lvl[i] === b.lvl[i]) l++;
        const nm = names[a.kind[i]]; per[nm] = per[nm] || [0, 0]; per[nm][0]++; if (a.kind[i] === b.kind[i]) per[nm][1]++;
      }
      const perKind = {};
      for (const [nm, [c, ok]] of Object.entries(per)) if (c > n * 0.01) perKind[nm] = { share: +(c / n * 100).toFixed(1), keep: +(ok / c * 100).toFixed(1) };
      return { kindAgree: +(k / n * 100).toFixed(2), levelAgree: +(l / n * 100).toFixed(2), perKind };
    },
    async shots(tag) {
      const v = window.__v2, res = {};
      for (const s of ['wide', 'top']) { v.setShot(s); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); res[s] = v.grab(0.9); }
      v.setShot('wide');
      return res;
    },
    async compose(before, after, title) {
      const load = (src) => new Promise((r) => { const im = new Image(); im.onload = () => r(im); im.src = src; });
      const ims = await Promise.all([before.wide, after.wide, before.top, after.top].map(load));
      const w = ims[0].width, h = ims[0].height, pad = 44;
      const cv = document.createElement('canvas'); cv.width = w * 2; cv.height = h * 2 + pad;
      const g = cv.getContext('2d');
      g.fillStyle = '#0b0f22'; g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(ims[0], 0, pad); g.drawImage(ims[1], w, pad); g.drawImage(ims[2], 0, pad + h); g.drawImage(ims[3], w, pad + h);
      g.fillStyle = '#f4ecd8'; g.font = '24px "Microsoft YaHei", sans-serif';
      g.fillText('原样（精细笔刷）', 16, 31); g.fillText('还原后（48×48 粗网格 → 双三次 + 噪声）', w + 16, 31);
      g.fillStyle = '#9aa1cf'; g.font = '20px "Microsoft YaHei", sans-serif'; g.fillText(title, w * 2 - g.measureText(title).width - 16, 31);
      return cv.toDataURL('image/jpeg', 0.9);
    },
  };
});

const cases = [['demo', 0], ...(await page.evaluate(() => window.__v2.RANDOM_KINDS)).map((k) => [k, seed])];
const rows = [];
for (const [kind, sd] of cases) {
  await page.evaluate((kind, sd) => (kind === 'demo' ? window.__v2.paintDemo(false) : window.__v2.paintRandom(kind, sd)), kind, sd);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const shotPair = pairs.includes(kind);
  const r = await page.evaluate(async (shotPair, kind) => {
    const v = window.__v2, B = window.__bench;
    v.spinTo(0);
    const before = B.fine();
    const imgB = shotPair ? await B.shots() : null;
    const code = v.encode();
    const t0 = performance.now();
    v.applyCode(code);
    const ms = performance.now() - t0;
    const after = B.fine();
    const imgA = shotPair ? await B.shots() : null;
    const again = v.encode();
    const cmp = B.compare(before, after);
    const props = v.props.filter((p) => !p.dying).length;
    const comp = shotPair ? await B.compose(imgB, imgA, `${kind} · 链接数据 ${code.length} 字符 · 地面一致 ${cmp.kindAgree}%`) : null;
    return { kind, chars: code.length, props, ...cmp, reencodeSame: again === code, reencodeChars: again.length, rebuildMs: +ms.toFixed(1), comp };
  }, shotPair, kind);
  if (r.comp) { fs.writeFileSync(path.join(out, `还原对比_${kind}.jpg`), Buffer.from(r.comp.split(',')[1], 'base64')); delete r.comp; }
  rows.push(r);
  console.log(JSON.stringify(r));
}
const L = rows.map((r) => r.chars).sort((a, b) => a - b);
const med = L.length % 2 ? L[(L.length - 1) / 2] : (L[L.length / 2 - 1] + L[L.length / 2]) / 2;
const summary = { boxes: rows.length, chars: { min: L[0], median: med, max: L[L.length - 1] }, urlPrefixExample: 'https://<域名>/v2.html#', kindAgreeMean: +(rows.reduce((a, r) => a + r.kindAgree, 0) / rows.length).toFixed(2), levelAgreeMean: +(rows.reduce((a, r) => a + r.levelAgree, 0) / rows.length).toFixed(2), errors: errs };
console.log('summary', JSON.stringify(summary));
fs.writeFileSync(path.join(out, 'codec-bench.json'), JSON.stringify({ summary, rows }, null, 1));
await browser.close();
