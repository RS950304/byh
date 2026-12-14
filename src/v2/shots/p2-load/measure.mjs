// 前后对比实测：对一个 dev 服务跑若干组 boot-probe，汇总成表。
//   node src/v2/shots/p2-load/measure.mjs <基线 url> <新版 url> [--runs 3]
//   例：node ... http://127.0.0.1:5212/v2.html http://127.0.0.1:5210/v2.html   （5212 = 基线 f874705 的工作树）
// 基线和新版交替跑（同一时段的显卡争用两边都吃到），输出 src/v2/shots/p2-load/measure.json
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const [baseA, baseB] = process.argv.slice(2);
const runs = +(process.argv.includes('--runs') ? process.argv[process.argv.indexOf('--runs') + 1] : 3);
const link = '#' + fs.readFileSync('src/v2/shots/p2-load/link.txt', 'utf8').trim();
const CONF = [
  { name: 'desktop make cold', args: [], n: runs },
  { name: 'desktop make warm', args: ['--warm'], n: 1 },
  { name: 'phone make cold', args: ['--phone'], n: Math.max(2, runs - 1) },
  { name: 'desktop receive cold', args: ['--hash', link], n: Math.max(2, runs - 1) },
  { name: 'phone receive cold', args: ['--phone', '--hash', link], n: Math.max(2, runs - 1) },
];
const out = { before: baseA, after: baseB, at: new Date().toISOString(), conf: [] };
const tmp = 'src/v2/shots/p2-load/_tmp_measure.json';
for (const c of CONF) {
  const R2 = { before: [], after: [] };
  for (let i = 0; i < c.n; i++) for (const [tag, base] of [['before', baseA], ['after', baseB]]) {
    const rows = R2[tag];
    execFileSync('node', ['src/v2/shots/p2-load/boot-probe.mjs', '--base', base, '--out', tmp, ...c.args], { stdio: 'inherit' });
    const R = JSON.parse(fs.readFileSync(tmp, 'utf8')).runs;
    for (const r of (c.args.includes('--warm') ? R.slice(-1) : R)) {
      const b = r.boot || {};
      // 盒子第一次画出来：新版 = 首帧画完（加载屏下）；基线 = __v2 就绪后第一帧结束（基线没有加载屏，之前是空画布）
      const boxMs = b.firstFramePainted ?? Math.round(r.t.firstFrameStart + r.t.firstFrameMs);
      rows.push({ boxVisibleMs: boxMs, interactiveMs: r.t.ready, sceneBuiltMs: b.sceneBuilt ?? null, compileMs: r.t.precompileMs, frame1Ms: b.frame1Done != null ? b.frame1Done - b.frame1 : r.t.firstFrameMs,
        modulesMs: b.modules ?? null, programs: r.nPrograms, firstFramePrograms: r.bootProgs ? r.bootProgs[0] : null, keysHash: r.keysHash, p50: r.frameMs.p50, p95: r.frameMs.p95, maxFrame: r.frameMs.max, errors: r.errors.length, boot: b });
    }
  }
  for (const tag of ['before', 'after']) {
  const rows = R2[tag];
  const med = (k) => { const v = rows.map((r) => r[k]).filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
  const sum = { tag, name: c.name, n: rows.length, boxVisibleMs: med('boxVisibleMs'), interactiveMs: med('interactiveMs'), compileMs: med('compileMs'), sceneBuiltMs: med('sceneBuiltMs'), frame1Ms: med('frame1Ms'), programs: med('programs'), firstFramePrograms: med('firstFramePrograms'), keys: [...new Set(rows.map((r) => r.keysHash))], maxFrame: Math.max(...rows.map((r) => r.maxFrame)), rows };
  out.conf.push(sum);
  console.log(tag, c.name, JSON.stringify({ ...sum, rows: undefined }));
  }
}
fs.writeFileSync('src/v2/shots/p2-load/measure.json', JSON.stringify(out, null, 1));
fs.rmSync(tmp, { force: true });
