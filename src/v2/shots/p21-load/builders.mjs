// [p21·加载] 每种立件 builder 的建造耗时（第一次 = 含模板 / 共享几何初始化，后两次 = 再建一件），dev 服务上直接 import 各 builder。
//   node src/v2/shots/p21-load/builders.mjs [--low] [--cpu 4]      CPU 降速倍数默认 1；--low = 手机档（LOW）
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const low = args.includes('--low'), cpu = +(args.includes('--cpu') ? args[args.indexOf('--cpu') + 1] : 1);
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbp21bld-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'], protocolTimeout: 300000 });
const p = await b.newPage();
await p.goto('http://127.0.0.1:5210/lookdev.html', { waitUntil: 'domcontentloaded' }).catch(() => {});
if (cpu > 1) await p.emulateCPUThrottling(cpu);
const r = await p.evaluate(async (LOW) => {
  const THREE = await import('/node_modules/.vite/deps/three.js').catch(() => import('three'));
  const P = await import('/lab/props.js');
  const T = await import('/lab/textures.js');
  const glowTex = T.makeGlowTexture ? T.makeGlowTexture() : null;
  const files = { gift: 'buildGift', star: 'buildStar', lily: 'buildLily', guest: 'buildGuest', lights: 'buildLights', bird: 'buildBird', cottage: 'buildCottage', plum: 'buildPlum', snowman: null, lamp: null, tree: null, stone: null };
  const out = {};
  const leaf = new THREE.Texture();
  for (const [k, fn] of Object.entries(files)) {
    let make;
    if (fn) { const m = await import(`/lab/props/${k}.js`); make = () => m[fn]({ seed: 1, low: LOW, palette: 0, glowTex }); }
    else make = { snowman: () => P.makeSnowman(), lamp: () => P.makeLamp(glowTex), tree: () => P.makeTree(leaf, 3, { density: LOW ? 0.6 : 1, scale: 0.8, snowTop: 0.75 }), stone: () => P.makeMossStone(5) }[k];
    const ts = [];
    for (let i = 0; i < 3; i++) { const t0 = performance.now(); const g = make(); ts.push(Math.round(performance.now() - t0)); let n = 0; g.traverse((o) => { if (o.geometry && o.geometry.attributes.position) n += o.isInstancedMesh ? o.count : 1; }); out[k] = { ms: ts, meshes: n }; }
  }
  return out;
}, low);
for (const [k, v] of Object.entries(r).sort((a, b) => b[1].ms[0] - a[1].ms[0])) console.log(k.padEnd(8), v.ms.join(' / ').padEnd(18), 'ms   网格/实例', v.meshes);
await b.close();
