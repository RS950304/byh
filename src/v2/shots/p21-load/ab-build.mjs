// [p21·加载] 同一时刻的同一棵工作树打两份生产包：after = 原样；before = 只把本车道（p21·加载）的改动退回去。
// 其它车道同时在改这棵树，「改前」那组数如果是早上测的，和现在的代码不可比；这样两份只差本车道的改动，交替测才公平。
//   node src/v2/shots/p21-load/ab-build.mjs [--r2] [--noearly]   → D:/moyu/musicbox/dist-p21ab/{before,after}/（按部署时的 dist 结构；--r2 = 第二轮，见 REVERT2）
// 做法：把要打包的文件（html、vite 配置、src 去掉 shots、lab 去掉 review、public）拷到临时目录，node_modules 用目录联接；before 那份按下面的
// 文本替换退回改动（每一处都断言命中，树变了对不上就报错，不会悄悄测错）。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execSync } from 'node:child_process';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '../../../..');
const OUT = path.join(ROOT, 'dist-p21ab');
const SITE = 'https://shenqili.github.io/byh/';
const skip = (p) => /[\\/](shots|review|node_modules|dist[^\\/]*)([\\/]|$)/.test(p);
function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (skip(s)) continue;
    if (e.isDirectory()) copyTree(s, d); else fs.copyFileSync(s, d);
  }
}
function stage(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['v2.html', 'index.html', 'check.html', 'vite.config.js', 'package.json']) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  for (const d of ['src', 'lab', 'public']) copyTree(path.join(ROOT, d), path.join(dir, d));
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
}
/** 退回本车道改动：[文件, 原文（现在的）, 退回后] */
const REVERT = [
  ['v2.html', /\r?\n  \/\* \[p21·加载\] 收礼页[^\n]*\n  \.bt-env \{[^\n]*\n  \.bt-env\.on \{[^\n]*\n  #boot\.env \.bt-box \{[^\n]*\n  #boot\.failed \.bt-env[^\n]*(?=\r?\n)/, ''],
  ['v2.html', /\r?\n    \/\/ \[p21·加载\] 模块还在下载时[\s\S]*?\}, 0\); \}\); \}\);(?=\r?\n)/, ''],
  ['v2.html', /\r?\n    \/\/ \[p21·加载\] 收礼页：加载屏上要先出的那只信封[^\n]*\r?\n    if \(recv\) \['paper'[^\n]*(?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\nimport \{ earlyEnvelope \} from '\.\/boot-envelope\.js';[^\n]*(?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\n  const earlyEnv = appState === 'receive'[^\n]*(?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\n  if \(earlyEnv\) await earlyEnv\.ready;[^\n]*(?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\n  \/\/ \[p21·加载\] 上下文多半已经[^\n]*\r?\n  \/\/ [^\n]*\r?\n  await boot\.breathe\(\);(?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\n  const early = createEarlyCompile\(renderer, camera\);[^\n]*(?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\n  await boot\.breathe\(\);\s+\/\/ \[p21·加载\] 让加载屏走一帧[^\n]*(?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\n  early\(scene\); await boot\.breathe\(\);\s+\/\/ \[p21·加载\] 地面[^\n]*(?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\n  await boot\.breathe\(\);\s+\/\/ \[p21·加载\](?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\n  early\(scene\); await boot\.breathe\(\);\s+\/\/ \[p21·加载\] 外观[^\n]*(?=\r?\n)/, ''],
  ['src/v2/main.js', /\r?\n  early\(scene\); await boot\.breathe\(\);\s+\/\/ \[p21·加载\] 盒子里的立件(?=\r?\n)/, ''],
  ['src/v2/main.js', /  \/\/ \[p21·加载\] 以前这里一启动就把每种立件都建一遍[\s\S]*?\}\)\(\);/, "  const GROW_KINDS = new Set();\n  for (const [kind, make] of Object.entries(PROP_MAKERS)) if ((make().userData.grownScale || 1) > 1) GROW_KINDS.add(kind);"],
  ['src/v2/main.js', 'GROW_KINDS.has(p.type, p.g)', 'GROW_KINDS.has(p.type)'],
  ['src/v2/main.js', 'ritual.gate(boot.revealed, earlyEnv)', 'ritual.gate(boot.revealed)'],
  ['src/v2/companion/squirrel.js', 'sculptOnce(n4d, low, d3));', 'buildSculpt(n4d, { low, d3 }));'],
  ['src/v2/ritual/index.js', /rc\.intersectObjects\(meshes\.filter\(\(_, i\) => rc\.ray\.intersectsBox\(boxes\[i\]\)\), false\)/, 'rc.intersectObjects(meshes, false)'],
];
/**
 * 第二轮（--r2）：before = 第一轮做完的样子，只退回第二轮的改动（贴花层首帧不等、量具共用、礼物盒用到才量、壳毛簇贴图、雪人 / 路灯几何共用）。
 * 退回的写法是「行为等价」：共用改回每次重建、门控改回只在没在演时，结果和改之前的代码一样。
 */
const REVERT2 = [
  ['src/v2/fx/decal.js', '  mesh.userData.deferCompile = true;', '  mesh.userData.deferCompile = () => !api.active();'],
  ['src/v2/main.js', /  const measureObj = \(kind\) => \{[^\n]*\};/, '  const measureObj = (kind) => PROP_MAKERS[kind]();'],
  ['src/v2/main.js', 'if (spare && (palette === 0 || !D_BUILDERS[type]))', 'if (false && spare)'],
  ['src/v2/main.js', /(  preview\.profile = \(type\) => propProfile\([^\n]*\);)/, "$1\n  if (PROP_MAKERS.gift) preview.profile('gift');"],
  ['src/v2/companion/shell.js', /  const hash = \(x, y, z, k\) => HT\[[^\n]*;/, '  const hash = hash0;'],
  ['lab/terrain.js', 'let nz = en[n]; if (nz !== nz) nz = en[n] = vnoise(px * 2.3, pz * 2.3);', 'const nz = vnoise(px * 2.3, pz * 2.3);'],
  ['src/v2/companion/shell.js', ' if (dx * dx >= R * R) continue;', ''],
  ['src/v2/companion/shell.js', ' if (dx * dx + dy * dy >= R * R) continue;', ''],
  ['lab/props/snowman.js', /  if \(!_geo\.has\(seed\)\) _geo\.set\(seed, snowmanGeo\(seed\)\);\r?\n  const \{ geo, knot, neckY, hatTop \} = _geo\.get\(seed\);/, '  const { geo, knot, neckY, hatTop } = snowmanGeo(seed);'],
  ['lab/props/lamp.js', /  if \(!_lampGeo\) _lampGeo = lampGeo\(\);\r?\n  return lampFrom\(glowTex, _lampGeo\.geo, _lampGeo\.ry\);/, '  const L0 = lampGeo(); return lampFrom(glowTex, L0.geo, L0.ry);'],
];
const R2 = process.argv.includes('--r2');
fs.rmSync(OUT, { recursive: true, force: true });
const tmp = path.join(ROOT, '.p21ab-tmp'); fs.rmSync(tmp, { recursive: true, force: true });   // 不放系统临时目录：那里路径带空格 / 8.3 短名，vite 的 html 代理模块会对不上
const A = path.join(tmp, 'before'), B = path.join(tmp, 'after'), C = path.join(tmp, 'noearly');
stage(B);
stage(A);
// 第三份（--noearly）：after 去掉「边建边编」那几次 early(scene)，别的改动都在——单独看边建边编值不值
const NOEARLY = process.argv.includes('--noearly');
if (NOEARLY) { stage(C); const p = path.join(C, 'src/v2/main.js'); fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/  early\(scene\); await boot\.breathe\(\);/g, '  await boot.breathe();')); }
for (const [f, from, to] of (R2 ? REVERT2 : REVERT)) {
  const p = path.join(A, f); const s = fs.readFileSync(p, 'utf8');
  const hit = typeof from === 'string' ? s.includes(from) : from.test(s);
  if (!hit) throw new Error(`退回不了：${f} ${String(from).slice(0, 80)}`);
  fs.writeFileSync(p, s.replace(from, to));
}
if (!R2) {
const left = execSync(`git grep -n "p21·加载" -- v2.html src/v2/main.js src/v2/companion/squirrel.js`, { cwd: ROOT }).toString();   // 仅供参考：本车道在这些文件里的标记
const leftA = ['v2.html', 'src/v2/main.js', 'src/v2/companion/squirrel.js'].map((f) => (fs.readFileSync(path.join(A, f), 'utf8').match(/p21·加载/g) || []).length);
console.log('before 里还剩的 p21 标记（应只剩 squirrel.js 里两处注释）：', leftA.join(' / '), '；工作树里：', left.split('\n').filter(Boolean).length);
}
for (const [name, dir] of [['before', A], ['after', B], ...(NOEARLY ? [['noearly', C]] : [])]) {
  execSync(`npx vite build --outDir "${path.join(OUT, name)}" --emptyOutDir`, { cwd: dir, env: { ...process.env, SITE_URL: SITE }, stdio: ['ignore', 'ignore', 'inherit'] });
  console.log('built', name);
}
fs.rmSync(tmp, { recursive: true, force: true });
