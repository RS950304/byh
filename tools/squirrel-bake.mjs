// [p24·加载] 松鼠几何离线烘焙：在 node 里跑 squirrel.js 的 squirrelGeo（和页面里现算是同一份代码），写成
//   public/companion/squirrel-bake-hi.bin（电脑款）、squirrel-bake-lo.bin（手机款）。格式见 src/v2/companion/bake.js。
//   node tools/squirrel-bake.mjs            烘两款（版本没变就跳过）
//   node tools/squirrel-bake.mjs --force    不管版本，重烘
//   node tools/squirrel-bake.mjs --ver      只打印源码指纹
// 构建时由 vite.config.js 的 squirrelBake 插件自动调（版本不对才烘）；开发服务启动时也查一次。
// 源码指纹 = squirrel.js、bake.js 和它们 import 到的所有项目文件 + N4D 资产 + three 版本 + 本脚本，sha1 取前 12 位。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BAKE_FILES = { hi: 'companion/squirrel-bake-hi.bin', lo: 'companion/squirrel-bake-lo.bin' };
const ENTRY = ['src/v2/companion/squirrel.js', 'src/v2/companion/bake.js', 'tools/squirrel-bake.mjs'];
const ASSETS = ['public/companion/squirrel-n4d.bin'];

/** 源码指纹 */
export function bakeVersion(root = ROOT) {
  const seen = new Set(), list = [];
  const visit = (rel) => {
    const f = path.resolve(root, rel);
    if (seen.has(f) || !fs.existsSync(f)) return;
    seen.add(f); list.push(f);
    const src = fs.readFileSync(f, 'utf8');
    const re = /(?:from\s+|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g;
    let m; while ((m = re.exec(src))) visit(path.relative(root, path.resolve(path.dirname(f), m[1])));
  };
  for (const e of ENTRY) visit(e);
  const h = crypto.createHash('sha1');
  for (const f of list.sort()) { h.update(path.relative(root, f).replace(/\\/g, '/')); h.update(fs.readFileSync(f)); }
  for (const a of ASSETS) { h.update(a); h.update(fs.readFileSync(path.resolve(root, a))); }
  h.update(JSON.parse(fs.readFileSync(path.resolve(root, 'node_modules/three/package.json'), 'utf8')).version);
  return h.digest('hex').slice(0, 12);
}

/** 已有文件的版本（读文件头；没有 / 坏了 = null） */
export function bakedVersion(file) {
  try {
    const b = fs.readFileSync(file);
    if (b.toString('latin1', 0, 4) !== 'SQB1') return null;
    const hl = b.readUInt32LE(4);
    return JSON.parse(b.toString('utf8', 8, 8 + hl)).ver || null;
  } catch (e) { return null; }
}

/** 烘焙两款写进 outDir（默认 public/）。返回 { ver, files: { hi, lo }, ms } */
export async function bake(root = ROOT, outDir = path.resolve(root, 'public')) {
  const t0 = Date.now();
  const ver = bakeVersion(root);
  const U = (p) => pathToFileURL(path.resolve(root, p)).href;
  const { parseN4D } = await import(U('src/v2/companion/sculpt.js'));
  const { squirrelGeo } = await import(U('src/v2/companion/squirrel.js'));
  const { encodeBake } = await import(U('src/v2/companion/bake.js'));
  const b = fs.readFileSync(path.resolve(root, 'public/companion/squirrel-n4d.bin'));
  const n4d = parseN4D(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const files = {};
  for (const [k, low] of [['hi', false], ['lo', true]]) {
    const buf = encodeBake(squirrelGeo({ low, n4d }), { ver, low });
    const f = path.resolve(outDir, BAKE_FILES[k]);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.from(buf));
    files[k] = f;
  }
  return { ver, files, ms: Date.now() - t0 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ver = bakeVersion();
  if (args.includes('--ver')) { console.log(ver); process.exit(0); }
  const cur = Object.values(BAKE_FILES).map((f) => bakedVersion(path.resolve(ROOT, 'public', f)));
  if (!args.includes('--force') && cur.every((v) => v === ver)) { console.log(`[squirrel-bake] ${ver} 已是最新`); process.exit(0); }
  const r = await bake();
  console.log(`[squirrel-bake] ${r.ver} 烘好（${r.ms} ms）：${Object.values(r.files).map((f) => `${path.relative(ROOT, f)} ${(fs.statSync(f).size / 1024).toFixed(0)} KB`).join('，')}`);
}
