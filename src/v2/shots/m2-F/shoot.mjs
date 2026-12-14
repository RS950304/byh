// F 线交付图：node shoot.mjs [only]   only ∈ styles | laps | bead | landing | perf（省略 = 全部）
// 输出在本目录。依赖 5210 上的 vite；look 由壳自动挂，铜铃用 beads.adoptStage 垫上（C1 接入前）。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { open, grab } from './_base.mjs';
const DIR = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
const only = process.argv[2] || 'all';
const ATTACH = fs.readFileSync(path.join(DIR, '_attach.js'), 'utf8');
const out = (n) => path.join(DIR, n);
const log = (...a) => console.log(...a);

async function page(q = '') {
  const o = await open({ url: `http://127.0.0.1:5210/v2.html?capture=1&q=high${q}` });
  await o.frames(20);
  await o.page.addScriptTag({ content: ATTACH });
  if (!q.includes('stub=look')) log('attach', await o.page.evaluate(() => window.__attachF()));
  await o.frames(10);
  return o;
}
const setCam = (pg, c) => pg.evaluate((c) => {
  const V = window.__v2;
  for (const k of [V.cam, V.camGoal]) { k.az = c.az; k.pol = c.pol; k.dist = c.dist; k.target.set(...c.target); }
}, c);
/** 演示用：小松缩 0.8 + 雪顶（D2 正式改 makeTree 前的样子，只在拍图页面里改） */
const pineTidy = (pg, snowTop = 0.75) => pg.evaluate((st) => {
  for (const p of window.__v2.props) if (p.type === 'tree') {
    for (const c of p.g.children) c.scale.multiplyScalar(0.8);
    p.g.traverse((o) => { const U = o.material && o.material.userData && o.material.userData.U; if (U && U.uSnowTop) U.uSnowTop.value = st; });
  }
}, snowTop);

if (only === 'all' || only === 'styles') {
  const { browser, page: pg, errs, frames } = await page();
  const names = ['walnut', 'ebony', 'peacock'], keys = ['doubleRing', 'heart'];
  const kw = await pg.evaluate(() => { const v = new window.__v2.key.position.constructor(); window.__v2.key.getWorldPosition(v); window.__v2.caseRig.worldToLocal(v); return v.toArray(); });
  const KEYCAM = { az: -0.42, pol: 1.3, dist: 16, target: [kw[0] * 0.92, kw[1] + 0.9, kw[2] * 0.92] };
  const files = [];
  for (let s = 0; s < 3; s++) for (let h = 0; h < 2; h++) {
    await pg.evaluate((l) => window.__F.look.set(l), { style: s, handle: h, bg: 0 });
    await setCam(pg, KEYCAM);
    await frames(12);
    const f = out(`style_${s}${h}_${names[s]}_${keys[h]}.jpg`); await grab(pg, f); files.push(f); log('shot', f);
  }
  // 全景三款（默认双环）
  await setCam(pg, await pg.evaluate(() => { window.__v2.setShot('wide'); const c = window.__v2.camGoal; return { az: c.az, pol: c.pol, dist: c.dist, target: c.target.toArray() }; }));
  for (let s = 0; s < 3; s++) {
    await pg.evaluate((l) => window.__F.look.set(l), { style: s, handle: 0, bg: 0 });
    await frames(12);
    const f = out(`stylewide_${s}_${names[s]}.jpg`); await grab(pg, f); log('shot', f);
  }
  await pg.evaluate(() => window.__F.look.set({ style: 0, handle: 0, bg: 1 })); await frames(12);
  await grab(pg, out('bg_deepBlue.jpg'));
  log('errors', errs);
  await browser.close();
  execFileSync('python', [path.join(DIR, 'compose.py'), 'styles'], { stdio: 'inherit', cwd: DIR });
}

if (only === 'all' || only === 'laps') {
  const { browser, page: pg, errs, frames } = await page();
  await pg.evaluate(() => { window.__v2.setShot('wide'); window.__v2.stage.setState('playing'); });
  await frames(90);
  for (let lap = 0; lap < 4; lap++) {
    await pg.evaluate((l) => window.__F.look.setNight(l, 1), lap);
    await pg.evaluate((pos) => window.__v2.spinTo && window.__v2.spinTo(pos), 6 + lap * 0.0);
    await frames(24);
    const f = out(`lap${lap + 1}.jpg`); await grab(pg, f); log('shot', f);
  }
  // 小调霜边罩（第 1 圈夜色上）
  await pg.evaluate(() => { window.__F.look.setNight(0, 1); window.__F.look.setMinor(true); });
  await frames(150);
  await grab(pg, out('minor_frost.jpg'));
  await pg.evaluate(() => { window.__F.look.setMinor(false); window.__F.look.setNight(2, 1); window.__F.look.glint({ k: 1 }); });
  await frames(4);
  await grab(pg, out('lap3_glint.jpg'));
  log('errors', errs);
  await browser.close();
  execFileSync('python', [path.join(DIR, 'compose.py'), 'laps'], { stdio: 'inherit', cwd: DIR });
}

if (only === 'all' || only === 'bead') {
  const { browser, page: pg, errs, frames } = await page();
  const tgt = await pg.evaluate(() => {
    const B = window.__F.beads, v = B.tip(4); B.group.localToWorld(v); return v.toArray();
  });
  await pg.evaluate(() => window.__v2.stage.setState('playing'));
  await setCam(pg, { az: 0.55, pol: 1.32, dist: 9.5, target: [tgt[0] * 0.98, tgt[1] - 0.4, tgt[2] * 0.98] });
  await frames(30);
  await grab(pg, out('bead_rest.jpg'));
  await pg.evaluate(() => { const B = window.__F.beads; B.flash(3, 1); B.flash(5, 0.8); });
  await frames(5);
  await grab(pg, out('bead_hit.jpg'));
  await frames(14);
  await grab(pg, out('bead_swing.jpg'));
  log('errors', errs);
  await browser.close();
  execFileSync('python', [path.join(DIR, 'compose.py'), 'bead'], { stdio: 'inherit', cwd: DIR });
}

if (only === 'all' || only === 'landing') {
  for (const [q, name] of [['&stub=look', 'landing_before'], ['', 'landing_after']]) {
    const { browser, page: pg, errs, frames } = await page(q);
    await pg.evaluate(() => window.__v2.setShot('wide'));
    await frames(30);
    await grab(pg, out(`${name}.jpg`));
    if (!q) {
      await pineTidy(pg, 0); await frames(10);
      // 雪顶取值对比（小松 0.8 倍）：近一点看两棵松
      const tc = await pg.evaluate(() => { const t = window.__v2.props.filter((p) => p.type === 'tree'); const c = window.__v2.camGoal; return { az: c.az, pol: 1.3, dist: 26, target: [t.reduce((a, p) => a + p.x, 0) / t.length, 1.6, t.reduce((a, p) => a + p.z, 0) / t.length] }; });
      const back = await pg.evaluate(() => { const c = window.__v2.camGoal; return { az: c.az, pol: c.pol, dist: c.dist, target: c.target.toArray() }; });
      await setCam(pg, tc); await frames(30);
      for (const st of [0, 0.5, 0.75, 1]) {
        await pg.evaluate((st) => { for (const p of window.__v2.props) if (p.type === 'tree') p.g.traverse((o) => { const U = o.material && o.material.userData && o.material.userData.U; if (U && U.uSnowTop) U.uSnowTop.value = st; }); }, st);
        await frames(6);
        await grab(pg, out(`snowTop_${st}.jpg`));
      }
      await pg.evaluate(() => { for (const p of window.__v2.props) if (p.type === 'tree') p.g.traverse((o) => { const U = o.material && o.material.userData && o.material.userData.U; if (U && U.uSnowTop) U.uSnowTop.value = 0.75; }); });
      await setCam(pg, back); await frames(40);
      await grab(pg, out('landing_after_pineTidy.jpg'));
      // 低机位：看台面有没有硬边、背景跟不跟得上
      await setCam(pg, await pg.evaluate(() => { const c = window.__v2.camGoal; return { az: c.az + 0.9, pol: 1.42, dist: c.dist, target: c.target.toArray() }; }));
      await frames(20);
      await grab(pg, out('landing_after_orbit.jpg'));
    }
    log(name, 'errors', errs);
    await browser.close();
  }
  execFileSync('python', [path.join(DIR, 'compose.py'), 'landing'], { stdio: 'inherit', cwd: DIR });
}

if (only === 'all' || only === 'perf') {
  const res = {};
  for (const [q, name] of [['&stub=look', 'look_off'], ['', 'look_on']]) {
    const { browser, page: pg, frames } = await page(q);
    await pg.evaluate(() => window.__v2.setShot('wide'));
    await frames(60);
    res[name] = await pg.evaluate(() => new Promise((r) => {
      const V = window.__v2; V.resetPerf && V.resetPerf();
      const ts = []; let n = 0;
      const f = (t) => { ts.push(t); if (++n < 300) requestAnimationFrame(f); else {
        const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b);
        const st = V.stats();
        r({ frameMsMedian: +d[d.length >> 1].toFixed(2), frameMsP95: +d[Math.floor(d.length * 0.95)].toFixed(2), calls: st.calls, triangles: st.triangles, cpuRenderMs: st.cpuRenderMs });
      } };
      requestAnimationFrame(f);
    }));
    await browser.close();
  }
  log(JSON.stringify(res, null, 1));
  fs.writeFileSync(out('perf.json'), JSON.stringify(res, null, 1));
}
