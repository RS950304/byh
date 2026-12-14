// [p24·加载] 木 / 漆贴图离线出图：在 Chrome 里（开发服务 5210，?woodbake=1 强制运行时烘）照常烘一遍，把渲染目标里的字节原样读回来，
//   存成无损 WebP（public/ui/pedestal/wood/），并写清单 lab/tex/wood-offline.js（签名、文件名、分带布局、贴皮照片的哈希）。
//   node tools/wood-bake.mjs [--kinds walnut,ebony,peacock] [--only hi|lo]
//   烘焙结果和显卡有关：在哪台机器上出，离线图就是哪块显卡的那一版（换显卡运行时烘本来也会略有不同）。
//   需要 python（PIL）把读回的 RGBA 字节写成无损 WebP（alpha 一律 255：读回时会检查）。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const KINDS = opt('kinds', 'walnut,ebony,peacock').split(',');
const TIERS = opt('only', 'hi,lo').split(',');
const OUT = path.join(ROOT, 'public/ui/pedestal/wood');
const MAN = path.join(ROOT, 'lab/tex/wood-offline.js');
fs.mkdirSync(OUT, { recursive: true });
const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
const STYLE = { walnut: 0, ebony: 1, peacock: 2 };

// 旧清单（保留没重出的那些条目）
let man = {};
try { const m = /export const WOOD_OFFLINE = (\{[\s\S]*\});/.exec(fs.readFileSync(MAN, 'utf8')); if (m) man = JSON.parse(m[1]); } catch (e) { /* 没有就从空的开始 */ }

for (const tier of TIERS) {
  const phone = tier === 'lo', W = phone ? 390 : 1440, H = phone ? 844 : 900;
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbwood-')),
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 600000 });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto('http://127.0.0.1:5210/v2.html?capture&woodbake=1', { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 200000 });
  for (const kind of KINDS) {
    const r = await page.evaluate(async (style) => {
      const v = window.__v2;
      v.setLook({ ...v.look, style }, false);
      // 要和页面用的是同一份模块（开发服务改过文件后页面的 import 带 ?t= 时间戳）：按资源列表里第一条 luxe.js 的地址取
      const lu = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/lab\/luxe\.js(\?|$)/.test(n)) || '/lab/luxe.js';
      const L = await import(lu);
      await L.luxeBakes(); await new Promise((res) => setTimeout(res, 300)); await L.luxeBakes();
      const T = L.luxeWoodTargets();
      const name = ['walnut', 'ebony', 'peacock'][style], e = T[name];
      if (!e) return { err: 'no targets ' + Object.keys(T) };
      const R = v.ctx.renderer, out = { sig: L.woodSig(name, e.layout), layout: e.layout, low: L.LUXE.low, veneer: !!window.__veneerAtBake };
      for (const k of ['map', 'mask']) {
        const rt = e.targets[k], buf = new Uint8Array(rt.width * rt.height * 4);
        R.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf);
        let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        out[k] = { w: rt.width, h: rt.height, b64: btoa(s) };
      }
      return out;
    }, STYLE[kind]);
    if (r.err) throw new Error(r.err);
    if (r.low !== phone) throw new Error(`档位不对：要 ${tier}，页面 LOW=${r.low}`);
    const files = {};
    for (const k of ['map', 'mask']) {
      const raw = Buffer.from(r[k].b64, 'base64');
      let a255 = true; for (let i = 3; i < raw.length; i += 4) if (raw[i] !== 255) { a255 = false; break; }
      if (!a255) throw new Error(`${kind} ${tier} ${k}：alpha 不全是 255，无损 WebP 解码会预乘，不能用这条路`);
      const name = `wood_${kind}_${tier}_${r.sig}_${k}.webp`, rawF = path.join(os.tmpdir(), `mbwood_${kind}_${tier}_${k}.rgba`);
      fs.writeFileSync(rawF, raw);
      const py = spawnSync('python', ['-I', '-c', `import sys\nfrom PIL import Image\nim = Image.frombytes('RGBA', (${r[k].w}, ${r[k].h}), open(sys.argv[1], 'rb').read())\nim.convert('RGB').save(sys.argv[2], 'WEBP', lossless=True, quality=100, method=6, exact=True)\nchk = Image.open(sys.argv[2]).convert('RGBA').tobytes()\nprint('same' if chk == open(sys.argv[1], 'rb').read() else 'DIFF')`, rawF, path.join(OUT, name)], { encoding: 'utf8' });
      if (py.status !== 0 || !/same/.test(py.stdout)) throw new Error('写 WebP 失败 / 回读不一致：' + py.stdout + py.stderr);
      files[k] = name;
      console.log(`${kind} ${tier} ${k} ${r[k].w}×${r[k].h} → ${name} ${(fs.statSync(path.join(OUT, name)).size / 1024).toFixed(0)} KB（回读逐字节相同）`);
    }
    // 清掉这一款这一档的旧图
    for (const f of fs.readdirSync(OUT)) if (f.startsWith(`wood_${kind}_${tier}_`) && !Object.values(files).includes(f)) fs.unlinkSync(path.join(OUT, f));
    man[`${kind}|${tier}`] = { sig: r.sig, map: files.map, mask: files.mask, layout: r.layout, veneer: kind === 'walnut' ? sha(path.join(ROOT, `public/ui/pedestal/walnut_veneer_${phone ? 512 : '1k'}.webp`)) : null, veneerAtBake: kind === 'walnut' ? r.veneer : null };
  }
  await browser.close();
}
const keys = Object.keys(man).sort();
fs.writeFileSync(MAN, `// [p24·加载] 离线出好的木 / 漆贴图清单（tools/wood-bake.mjs 生成，别手改）。键 = 款|档（hi 电脑 2048×512 / lo 手机 1024×256）。
//   sig = lab/luxe.js woodSig()（着色器 + 参数 + 布局 + 尺寸）：运行时对得上才用；veneer = 贴皮照片文件的哈希（tests/wood-offline.test.js 比对）
export const WOOD_OFFLINE = ${JSON.stringify(Object.fromEntries(keys.map((k) => [k, man[k]])), null, 1)};
`);
console.log('清单 →', path.relative(ROOT, MAN), keys.join(' '));
