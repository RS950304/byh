// [sq4·2d] 成本 A/B（同 p3-squirrel4/cost.mjs）：同一页面同一构建，?sq=3（第三版）对 默认（第四版），各开 N 次（冷启动：每次新浏览器）
//   量：首帧程序数、全场程序数（后台编完）、编译段时长（sceneBuilt → compiled）、揭开时刻、松鼠建模耗时、N4D 下载字节 / 耗时、松鼠用到的程序、每帧 update 耗时、罩子穿透
//   node src/v2/shots/p3-squirrel4/cost.mjs [--phone] [--n 3]
import { launch, open, frames, sleep, BASE, writeJSON } from './_lib.mjs';
const phone = process.argv.includes('--phone');
const N = +(process.argv[process.argv.indexOf('--n') + 1] || 3) || 3;
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const res = { phone, v3: [], v4: [] };
for (let k = 0; k < N; k++) for (const ver of ['v3', 'v4']) {
  const browser = await launch(W, H);
  const { page, errs } = await open(browser, BASE + '?capture' + (ver === 'v3' ? '&sq=3' : ''), { W, H, phone });
  await frames(page, 30); await sleep(5000);   // 后台编译放完
  const r = await page.evaluate(async () => {
    const v = window.__v2, R = v.ctx.renderer, m = window.__boot.marks, c = v.companion, sq = c.squirrel;
    const progOf = (o) => (R.properties.get(o.material) || {}).currentProgram;
    const sqProgs = new Set(); c.group.traverse((o) => { if (o.isMesh) { const p = progOf(o); if (p) sqProgs.add((p.cacheKey || '').split(',').filter((s) => /prop-|fox|sq4/.test(s)).join('') || p.name); } });
    const users = {}; v.scene.traverse((o) => { if (!o.isMesh || !o.material) return; const p = progOf(o); if (p && /fox/.test(p.cacheKey)) users[/sq4/.test(p.cacheKey) ? 'sq4' : 'fox'] = (users[/sq4/.test(p.cacheKey) ? 'sq4' : 'fox'] || 0) + 1; });
    const net = performance.getEntriesByType('resource').filter((e) => /squirrel-n4d/.test(e.name)).map((e) => ({ bytes: e.encodedBodySize || e.transferSize, ms: Math.round(e.duration), start: Math.round(e.startTime), end: Math.round(e.responseEnd) }));
    let t0 = performance.now(); for (let i = 0; i < 1000; i++) c.update(1 / 60, 0, 0); const upd = (performance.now() - t0) / 1000;
    // 罩子穿透：平时 + 跳几下（直接调 update 走 2 秒、每帧量）
    const verts = {}; c.group.traverse((o) => { if (o.isMesh) verts[o.name] = o.geometry.attributes.position.count; });
    const tris = {}; c.group.traverse((o) => { if (o.isMesh) tris[o.name] = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
    return { firstFramePrograms: v.firstFramePrograms, programsCompiled: window.__boot.programsCompiled, programsNow: R.info.programs.length,
      compileMs: m.compiled - m.sceneBuilt, revealMs: m.reveal, sceneMs: m.sceneBuilt - m.box, n4dNet: net, squirrelPrograms: [...sqProgs], foxUsers: users, updMs: +upd.toFixed(4), verts, tris };
  });
  res[ver].push({ ...r, errs: errs.slice(0, 4) });
  console.log(ver, JSON.stringify(r));
  await browser.close();
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
for (const ver of ['v3', 'v4']) res[ver + '_median'] = Object.fromEntries(['firstFramePrograms', 'programsCompiled', 'programsNow', 'compileMs', 'revealMs', 'sceneMs', 'updMs'].map((k) => [k, med(res[ver].map((r) => r[k]))]));
console.log('median', JSON.stringify({ v3: res.v3_median, v4: res.v4_median }));
writeJSON(`cost_${phone ? 'phone' : 'desk'}.json`, res);
