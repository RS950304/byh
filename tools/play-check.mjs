// 应用层自动化自检：通过 window.__mb 摆连锁甲、断言派生状态与 core 单元测试一致、拿走小灯断言退回、撤销、线校验、
// 因果连线（只画一对、逐段、反向、一个绘制调用）、名牌叠放、图鉴回放、天气切换、声音适配零警告、绘制调用数，并截几张带界面的整页图（__mb.grab() 只截画布，界面要用整页截图看）。
// 用法：node tools/play-check.mjs [输出目录，默认 review/app/check]
// 需要 dev 服务在 127.0.0.1:5210。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const out = process.argv[2] || 'review/app/check';
fs.mkdirSync(out, { recursive: true });
const BASE = (process.env.MB_BASE || 'http://127.0.0.1:5210') + '/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const results = [];
function check(name, cond, detail = '') {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!cond) failed++;
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 300000,
});

async function open(qs, vp) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  const log = { errors: [], warnings: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') log.errors.push(m.text().slice(0, 300));
    if (m.type() === 'warn' || m.type() === 'warning') log.warnings.push(m.text().slice(0, 300));
  });
  await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });   // 断掉 vite 热更新
  await page.goto(`${BASE}${qs}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 120000 });
  return { page, log };
}

const find = (d, ring, step) => d.items.find((x) => x.ring === ring && x.step === step);
const JIA = [['lamp', 4, 0], ['stone', 4, 1], ['stone', 4, 2], ['snow', 4, 3], ['bell', 4, 4]];

// ================= 桌面：真实解锁声音，逐样摆出连锁甲 =================
{
  const { page, log } = await open('?edit=1', { width: 1600, height: 900, deviceScaleFactor: 1 });
  // 第一次点击解锁声音（点在舞台中央，什么都不放）
  await page.mouse.click(800, 450);
  await page.waitForFunction('window.__mb.audio.unlocked === true', { timeout: 10000 }).catch(() => {});
  check('第一次点击后声音解锁', await page.evaluate(() => window.__mb.audio.unlocked));

  const fresh = [];
  for (const [k, r, s] of JIA) fresh.push(await page.evaluate((k, r, s) => window.__mb.place(k, r, s), k, r, s));
  check('连锁甲五样都放下了', fresh.every((x) => x.ok), JSON.stringify(fresh.map((x) => x.ok)));
  check('逐样放下时的新发现', true, fresh.map((x, i) => `${JIA[i][0]}:${(x.fresh || []).join(',') || '-'}`).join(' '));
  let d = await page.evaluate(() => window.__mb.derived());
  check('甲：两块苔石都成暖石', find(d, 4, 1).states.includes('warmStone') && find(d, 4, 2).states.includes('warmStone'));
  check('甲：雪化成水洼', find(d, 4, 3).form === 'pond');
  check('甲：铃兰长大并叠三度', find(d, 4, 4).states.includes('grown') && find(d, 4, 4).sound.third === true);
  check('甲：最长连锁 4 步', d.longestChain === 4, String(d.longestChain));
  const chain = d.events.filter((e) => e.rule !== 'N11').map((e) => [e.rule, e.depth]);
  check('甲：事件与深度 = [N7 1, N7 2, N1 3, N3 4]', JSON.stringify(chain) === JSON.stringify([['N7', 1], ['N7', 2], ['N1', 3], ['N3', 4]]), JSON.stringify(chain));

  // 让它真的转一会儿、响一会儿（声音引擎收到排程事件）
  await page.evaluate(() => window.__mb.ui('drawer'));
  await sleep(2500);
  await page.screenshot({ path: path.join(out, 'desktop-jia-ui.jpg'), type: 'jpeg', quality: 85 });

  // 拿走小灯：退回
  const rm = await page.evaluate(() => window.__mb.remove(4, 0));
  d = await page.evaluate(() => window.__mb.derived());
  check('拿走小灯成功', rm.ok);
  check('退回：苔石变凉', !find(d, 4, 1).states.includes('warmStone') && !find(d, 4, 2).states.includes('warmStone'));
  check('退回：雪回来了', find(d, 4, 3).form === 'snow');
  const b = find(d, 4, 4);
  check('退回：铃兰改挂霜（高八度、无三度）', b.states.includes('frosted') && b.sound.third === false && b.sound.octaveUp === true, b.states.join(','));
  // 撤销：回到连锁甲
  await page.evaluate(() => window.__mb.undo());
  d = await page.evaluate(() => window.__mb.derived());
  check('撤销后小灯回来、铃兰又长大', find(d, 4, 0)?.kind === 'lamp' && find(d, 4, 4).states.includes('grown'));
  await page.evaluate(() => window.__mb.redo());
  d = await page.evaluate(() => window.__mb.derived());
  check('重做后小灯又被拿走', !find(d, 4, 0));
  await page.evaluate(() => window.__mb.undo());

  // 线：校验成环、重复
  const w1 = await page.evaluate(() => window.__mb.wire(0, 4));
  const w2 = await page.evaluate(() => window.__mb.wire(4, 0));
  const w3 = await page.evaluate(() => window.__mb.wire(0, 4));
  check('拉线 小灯→铃兰', w1.ok, `延迟 ${w1.delay} 拍`);
  check('反向成环被拒', !w2.ok && w2.error.code === 'WIRE_CYCLE', w2.error && w2.error.message);
  check('重复的线被拒', !w3.ok && w3.error.code === 'WIRE_DUPLICATE', w3.error && w3.error.message);

  const disc = await page.evaluate(() => window.__mb.discovered());
  check('图鉴记下了自己做出的反应', ['N7', 'N1', 'N3', 'N4'].every((id) => disc.reactions[id]), Object.keys(disc.reactions).join(','));
  check('图鉴最长连锁 4', disc.longest === 4, String(disc.longest));

  // 声音适配：把每个现成盒子、曲子、四条连锁的整圈事件都过一遍引擎（音量极小），收集引擎的「不认识」警告
  const adapter = await page.evaluate(async (boxes) => {
    const A = await import('/src/app/sound-adapter.js');
    const P = await import('/src/core/presets.js');
    const S = await import('/src/core/sequencer.js');
    const R = await import('/src/core/reactions.js');
    const C = await import('/src/core/state.js');
    const audio = window.__mb.audio;
    const all = [...P.READY_BOXES.map((x) => x.box), ...P.SONGS.map((s) => P.songBox(s.id)), ...boxes.map((b) => ({ ...C.createBox(), ...b }))];
    let n = 0;
    const t0 = audio.now() + 0.05;
    for (const bx of all) {
      const plan = S.schedule(bx, R.evaluate(bx));
      for (const e of plan.events) { audio.trigger({ ...A.toTrigger(e, plan.beatSeconds), velocity: 0.01, when: t0 + (n % 64) * 0.01 }); n++; }
      for (let beat = 0; beat < 32; beat++) for (const x of A.beatExtras(plan, beat, plan.beatSeconds)) {
        if (x.kind === 'fx') audio.fx(x.name, { ...x.opts, velocity: 0.01, when: t0 }); else audio.trigger({ ...x.ev, velocity: 0.01, when: t0 });
      }
    }
    return { triggered: n, staccatoOnly: A.adapterStats.staccatoOnly, unknownVoice: [...A.adapterStats.unknownVoice] };
  }, ['jia', 'yi', 'bing', 'ding'].map((c) => JSON.parse(fs.readFileSync(`review/boxes/chain-${c}.json`, 'utf8'))));
  await sleep(1500);
  const audioWarn = log.warnings.filter((w) => w.includes('[audio]'));
  check('声音适配：引擎零「不认识」警告', audioWarn.length === 0, `过了 ${adapter.triggered} 个事件；警告 ${JSON.stringify(audioWarn)}`);
  check('声音适配：无「只有 staccato 没有 octaveUp」', adapter.staccatoOnly === 0, String(adapter.staccatoOnly));
  check('声音适配：无未映射音色', adapter.unknownVoice.length === 0, adapter.unknownVoice.join(','));

  const st = await page.evaluate(() => window.__mb.stats());
  check('桌面绘制调用 ≤ 150（连锁甲 + 1 根线）', st.calls <= 150, `calls ${st.calls} tris ${st.triangles} frameMs ${st.frameMs} 真道具 ${st.realProps}/${st.items}`);
  results.push(`INFO  桌面 stats ${JSON.stringify({ calls: st.calls, triangles: st.triangles, frameMs: st.frameMs, items: st.items, realProps: st.realProps, audio: st.audio })}`);

  // 因果连线：多邻居只画一对、连锁逐段、撤走反向、绘制调用
  const link = await page.evaluate(async () => {
    const mb = window.__mb, r = {};
    mb.load({ items: [{ kind: 'pond', ring: 4, step: 3 }, { kind: 'pond', ring: 4, step: 5 }] });
    mb.live.place('bell', 4, 4);
    r.multi = mb.links().filter((l) => l.rule === 'N3').length;
    mb.load({ items: [{ kind: 'stone', ring: 4, step: 1 }, { kind: 'stone', ring: 4, step: 2 }, { kind: 'snow', ring: 4, step: 3 }, { kind: 'bell', ring: 4, step: 4 }] });
    await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
    const t = mb.app.clock.now();
    mb.live.place('lamp', 4, 0);
    const L = mb.links().filter((l) => !l.reverse && l.rule !== 'N11' && l.rule !== 'N12').sort((a, b) => a.t0 - b.t0);
    r.chain = L.map((l) => [l.rule, l.key, +(l.t0 - t).toFixed(2), +(l.t0 + l.end - t).toFixed(2)]);
    r.lossOnGain = mb.links().filter((l) => l.reverse).map((l) => l.rule);
    await new Promise((f) => setTimeout(f, 900));
    const n = (o) => { let c = 0; mb.world.turntable.traverse((x) => { if (x.renderOrder === 21 && x.visible && x.geometry?.attributes?.aEdge) c++; }); return c; };
    r.ribbonMeshes = n();
    mb.live.remove(4, 0);
    r.back = mb.links().filter((l) => l.reverse).map((l) => [l.rule, l.key]);
    await new Promise((f) => setTimeout(f, 2600));
    r.after = [mb.links().length, n()];
    return r;
  });
  check('因果连线：两个水洼挨着铃兰，只画一对', link.multi === 1, String(link.multi));
  check('因果连线：连锁甲逐段接力 N7→N7→N1→N3，首段到尾段 ≤ 1 秒，一起淡出', JSON.stringify(link.chain.map((x) => x[0])) === '["N7","N7","N1","N3"]' && link.chain[3][2] <= 1 && Math.max(...link.chain.map((x) => x[3])) - Math.min(...link.chain.map((x) => x[3])) < 0.02, JSON.stringify(link.chain));
  check('因果连线：挂霜被顶掉时反向缩回', link.lossOnGain.includes('N4'), link.lossOnGain.join());
  check('因果连线：撤走小灯，四段都反向', ['N7', 'N1', 'N3'].every((id) => link.back.some((x) => x[0] === id)), JSON.stringify(link.back));
  check('因果连线：画着时一个绘制调用、画完归零', link.ribbonMeshes === 1 && link.after[0] === 0 && link.after[1] === 0, JSON.stringify([link.ribbonMeshes, link.after]));

  // 名牌：一次一张，停 3.5 秒，逐条；超过三条的合成「另有 N 处」；两个图标是起因与结果；点名牌翻到图鉴那一格
  await page.waitForFunction('!document.querySelector(".mb-plate")', { timeout: 40000 }); await sleep(900);      // 前面真发现的先放完
  await page.evaluate(() => { const J = window.__mb.journal; J.setPair('N2', ['snow', 'pond']); J.setPair('N5', ['star', 'pine']); window.__pl = []; const t0 = performance.now(); window.__plT = setInterval(() => { const s = [...document.querySelectorAll('.mb-plate.show')].map((x) => x.textContent); const l = window.__pl.at(-1); if (!l || l.s.join('|') !== s.join('|')) window.__pl.push({ t: Math.round(performance.now() - t0), s, pair: document.querySelectorAll('.mb-plate.show .pair .sticker').length }); }, 30); window.__mb.app.ui.showPlates(['N2', 'N5', 'N6', 'N8', 'N9']); });
  await sleep(1200);
  await page.screenshot({ path: path.join(out, 'desktop-plates.jpg'), type: 'jpeg', quality: 85 });
  await sleep(16500);
  const pl = await page.evaluate(() => { clearInterval(window.__plT); return window.__pl; });
  const seen = pl.filter((x) => x.s.length), gaps = seen.map((x) => { const e = pl.find((y) => y.t > x.t && !y.s.length); return e ? e.t - x.t : 0; });
  check('名牌：逐条出，各停 3.5 秒，末张「另有 2 处」，两个图标', seen.length === 4 && pl.every((x) => x.s.length <= 1) && gaps.every((g) => g > 3350 && g < 3900) && seen[3].s[0].startsWith('另有 2 处') && seen[0].pair === 2 && seen[1].pair === 2, JSON.stringify(seen.map((x, i) => [x.s[0], gaps[i], x.pair])));
  await page.evaluate(() => window.__mb.app.ui.showPlates(['N5']));
  await sleep(600);
  const pb = await page.evaluate(() => { const r = document.querySelector('.mb-plate.show').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.click(...pb); await sleep(500);
  const fj = await page.evaluate(() => ({ open: !!document.querySelector('.mb-journal.open'), id: document.querySelector('.mb-stamp.focus')?.dataset.id || document.querySelector('.mb-journal.open [data-id="N5"]')?.dataset.id }));
  check('名牌：点它翻到图鉴那一格', fj.open && fj.id === 'N5', JSON.stringify(fj));
  // 真发现：起因与结果记进图鉴，格子里标出这两样
  const pr = await page.evaluate(async () => { const mb = window.__mb; mb.ui('reset-journal'); mb.load({ items: [{ kind: 'lamp', ring: 4, step: 0 }, { kind: 'stone', ring: 4, step: 1 }] }); mb.place('snow', 4, 2); mb.place('bell', 4, 3); const p = mb.discovered().pairs; mb.ui('journal:reactions'); await new Promise((f) => setTimeout(f, 400)); return { p, cell: document.querySelectorAll('.mb-stamp[data-id="N1"] .pair .sticker').length }; });
  await page.screenshot({ path: path.join(out, 'desktop-journal-pairs.jpg'), type: 'jpeg', quality: 85 });
  check('图鉴格标出这次是哪两样', JSON.stringify(pr.p.N1) === '["stone","snow"]' && JSON.stringify(pr.p.N3) === '["snow","bell"]' && pr.cell === 2, JSON.stringify(pr));
  await page.evaluate((items) => { window.__mb.ui('journal-close'); window.__mb.load({ items }); }, JIA.slice(1).map(([kind, ring, step]) => ({ kind, ring, step })));
  // 回放：盒里有的演盒里的，没有的演例子，演完盒子一字不差
  const rp = await page.evaluate(async () => {
    const mb = window.__mb;
    mb.ui('journal-close');
    const b0 = JSON.stringify(mb.getBox()), seen = [];
    const un = mb.app.onBoxChange(() => seen.push(1));
    const a = mb.replay('N4'); await new Promise((f) => setTimeout(f, 2500));
    const mid = mb.links().some((l) => l.rule === 'N4');
    await new Promise((f) => setTimeout(f, 3200));
    const b = mb.replay('W1'); await new Promise((f) => setTimeout(f, 2500));
    const demoOn = mb.demo, demoW = mb.derived().wonderIds.join(), real = JSON.stringify(mb.getBox()) === b0;
    await new Promise((f) => setTimeout(f, 6000));
    un();
    return { a: a.where, mid, b: b.where, demoOn, demoW, real, end: !mb.demo && JSON.stringify(mb.getBox()) === b0, seen: seen.length, on: mb.view().on };
  });
  check('图鉴回放：盒里有的重演，没有的演例子，盒子不变、不通知订阅者', rp.a === 'box' && rp.mid && rp.b === 'example' && rp.demoOn && rp.demoW === 'W1' && rp.real && rp.end && rp.seen === 0 && !rp.on, JSON.stringify(rp));
  // 天气：托盘上方的按钮，选大雪 → 画面与盒子都换；撤销回来；载入带天气的盒子当场到位
  await page.evaluate(() => window.__mb.ui('drawer-close'));
  await page.click('.mb-tools [data-id="weather"]');
  await sleep(1500);
  await page.evaluate(() => document.querySelectorAll('.mb-card.sky')[2].click());
  await sleep(1200);
  await page.screenshot({ path: path.join(out, 'desktop-weather.jpg'), type: 'jpeg', quality: 85 });
  const th = await page.evaluate(() => { const mb = window.__mb, r = [mb.getBox().theme, mb.world.theme]; mb.undo(); r.push(mb.getBox().theme, mb.world.theme); mb.load({ items: [{ kind: 'bell', ring: 3, step: 3 }], theme: 3 }); r.push(mb.world.theme); mb.load({ items: [] }); r.push(mb.world.theme); mb.ui('sheet-close'); return r; });
  check('天气：选大雪、撤销、载入春泉、回到默认', JSON.stringify(th) === '[2,2,0,0,3,0]', JSON.stringify(th));

  // 满载：36 样 + 8 根线
  const full = await page.evaluate(() => {
    const kinds = ['bell', 'pine', 'shroom', 'stone', 'lamp', 'snow', 'pond', 'mill', 'star', 'gift'];
    const items = [];
    const taken = new Set();
    for (let i = 0; i < 36; i++) {
      const ring = i % 8; let step = (i * 7) % 32;
      while (taken.has(ring + ':' + step)) step = (step + 1) % 32;
      taken.add(ring + ':' + step);
      items.push({ kind: kinds[i % 10], ring, step });
    }
    const wires = [[0, 5], [1, 6], [2, 7], [3, 8], [4, 9], [10, 15], [11, 16], [12, 17]].map(([from, to]) => ({ from, to }));
    const r = window.__mb.load({ items, wires });
    window.__mb.setTime(4);
    return { r, st: window.__mb.stats() };
  });
  check('满载 36 样 8 根线载入', full.r.ok, JSON.stringify(full.r.errors || ''));
  check('桌面满载绘制调用 ≤ 150', full.st.calls <= 150, `calls ${full.st.calls} tris ${full.st.triangles} frameMs ${full.st.frameMs} 真道具 ${full.st.realProps}/36`);
  await page.evaluate(() => window.__mb.ui('labels:on'));
  await page.screenshot({ path: path.join(out, 'desktop-full-labels.jpg'), type: 'jpeg', quality: 85 });
  results.push(`INFO  桌面满载 stats ${JSON.stringify({ calls: full.st.calls, triangles: full.st.triangles, frameMs: full.st.frameMs })}`);

  const layout = await page.evaluate(() => window.__mb.ui('layout'));
  check('桌面底部界面 ≤ 屏高 16%', layout.bottomShare <= 0.16, JSON.stringify(layout.bottomShare));
  check('桌面页面无报错', log.errors.length === 0, log.errors.slice(0, 5).join(' | '));
  if (log.warnings.length) results.push(`INFO  桌面控制台警告 ${JSON.stringify(log.warnings.slice(0, 8))}`);
  await page.close();
}

// ================= 手机竖屏（390×844，像素比 1.5，低档） =================
{
  const { page, log } = await open('?capture=1&quality=low', { width: 390, height: 844, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true });
  await page.evaluate(() => window.__mb.setTime(2));
  // 第二层：刚放下第一样东西（灯 + 雪 → 第一次发现「融雪」，名牌出现）
  await page.evaluate(() => { window.__mb.resume(); window.__mb.ui('select:snow'); window.__mb.place('lamp', 4, 0); window.__mb.place('snow', 4, 1); });
  await sleep(450);
  await page.screenshot({ path: path.join(out, 'mobile-layer2-plate.jpg'), type: 'jpeg', quality: 85 });
  // 第三层：抽屉打开、正在拉一根 3 拍的红绳、手账按钮带红点
  await page.evaluate(() => { window.__mb.place('bell', 4, 2); window.__mb.place('stone', 1, 6); });
  await sleep(2600);
  const wireTo = await page.evaluate(() => {
    // 找一个离小灯正好 3 拍的空格
    for (let r = 0; r < 8; r++) for (let s = 0; s < 32; s++) {
      const a = { ring: 4, step: 0 }, b = { ring: r, step: s };
      const d = Math.hypot(...(() => { const A = (x) => [(6.7 - 0.6 * x.ring) * Math.sin(x.step * Math.PI / 16), (6.7 - 0.6 * x.ring) * Math.cos(x.step * Math.PI / 16)]; const p = A(a), q = A(b); return [p[0] - q[0], p[1] - q[1]]; })());
      if (Math.round(d / 1.7) === 3 && window.__mb.itemAt(r, s) < 0) return [r, s];
    }
    return null;
  });
  await page.evaluate((w) => { window.__mb.ui('drawer'); window.__mb.ui(`wiredrag:0,${w[0]},${w[1]}`); }, wireTo);
  await sleep(300);
  await page.screenshot({ path: path.join(out, 'mobile-layer3-wire.jpg'), type: 'jpeg', quality: 85 });
  const layout = await page.evaluate(() => window.__mb.ui('layout'));
  check('手机底部界面 ≤ 屏高 16%', layout.bottomShare <= 0.16, JSON.stringify(layout));
  await page.evaluate(() => { window.__mb.ui('end-sim'); window.__mb.ui('journal:reactions'); });
  await sleep(300);
  await page.screenshot({ path: path.join(out, 'mobile-journal.jpg'), type: 'jpeg', quality: 85 });
  await page.evaluate(() => window.__mb.ui('journal-close'));
  const st = await page.evaluate(() => { window.__mb.load({ items: [] }); window.__mb.setTime(3); return window.__mb.stats(); });
  results.push(`INFO  手机空盒 stats ${JSON.stringify({ calls: st.calls, triangles: st.triangles, frameMs: st.frameMs, size: st.size })}`);
  const full = await page.evaluate(() => {
    const kinds = ['bell', 'pine', 'shroom', 'stone', 'lamp', 'snow', 'pond', 'mill', 'star', 'gift'];
    const items = [];
    const taken = new Set();
    for (let i = 0; i < 36; i++) {
      const ring = i % 8; let step = (i * 7) % 32;
      while (taken.has(ring + ':' + step)) step = (step + 1) % 32;
      taken.add(ring + ':' + step);
      items.push({ kind: kinds[i % 10], ring, step });
    }
    const wires = [[0, 5], [1, 6], [2, 7], [3, 8], [4, 9], [10, 15], [11, 16], [12, 17]].map(([from, to]) => ({ from, to }));
    window.__mb.load({ items, wires });
    window.__mb.setTime(4);
    return window.__mb.stats();
  });
  check('手机满载绘制调用 ≤ 150', full.calls <= 150, `calls ${full.calls} tris ${full.triangles} frameMs ${full.frameMs}`);
  results.push(`INFO  手机满载 stats ${JSON.stringify({ calls: full.calls, triangles: full.triangles, frameMs: full.frameMs, size: full.size })}`);
  check('手机页面无报错', log.errors.length === 0, log.errors.slice(0, 5).join(' | '));
  await page.close();
}

await browser.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
