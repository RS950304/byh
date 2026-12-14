// [edit·p19] 编辑交互改版（第一到第三批）走查：真实地点、拖（电脑用鼠标，手机用 touchscreen），截图证明——
//   刷了一笔看得出来 / 放下摆件有反馈 / 点到已有摆件会放一个新的 / 进度环在播放键上 / 换景提示完整；另外：邀请态不变灰、小签不压罩子、
//   长按才选中（手机调大小卡在底部）、放不下有小签、白刷有提示。
//   node src/v2/shots/p19-edit/walk.mjs [--phone]      需要 dev 服务（5210）。产出：本目录 <dev>_NN_*.jpg + report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const report = { phone, checks: {}, info: {} };
const ok = (k, v, extra) => { report.checks[k] = { pass: !!v, ...(extra !== undefined ? { extra } : {}) }; if (!v) console.log('FAIL', k, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); };
const shotP = (page, name, clip) => page.screenshot({ path: path.join(HERE, `${D}_${name}.jpg`), type: 'jpeg', quality: 88, ...(clip ? { clip } : {}) });
const ev = (page, fn, a) => page.evaluate(fn, a);
const progs = (page) => ev(page, () => window.__v2.ctx.renderer.info.programs.length);

// —— 真实输入：电脑 = 鼠标，手机 = 触屏 ——
async function tapAt(page, x, y) { if (phone) await page.touchscreen.tap(x, y); else { await page.mouse.move(x, y); await page.mouse.down(); await sleep(60); await page.mouse.up(); } }
async function pressAt(page, x, y, ms) {
  if (phone) { await page.touchscreen.touchStart(x, y); await sleep(ms); await page.touchscreen.touchEnd(); }
  else { await page.mouse.move(x, y); await page.mouse.down(); await sleep(ms); await page.mouse.up(); }
}
/** 一笔：pts 屏幕点，逐点挪；hold = 抬手前截图的回调 */
async function stroke(page, pts, { stepMs = 28, hold = null } = {}) {
  const [x0, y0] = pts[0];
  if (phone) await page.touchscreen.touchStart(x0, y0); else { await page.mouse.move(x0, y0); await page.mouse.down(); }
  for (const [x, y] of pts.slice(1)) { if (phone) await page.touchscreen.touchMove(x, y); else await page.mouse.move(x, y); await sleep(stepMs); }
  if (hold) await hold();
  if (phone) await page.touchscreen.touchEnd(); else await page.mouse.up();
}
async function uiTap(page, sel) { if (phone) await page.tap(sel); else await page.click(sel); await sleep(250); }
async function pickTool(page, cat, tool) { await uiTap(page, `.tab[data-cat="${cat}"]`); await uiTap(page, `.pc[data-tool="${tool}"]`); }
/** 岛面上找一段横向连续的空地（按下去先碰到地面、不碰立件 / 钥匙） */
const findRun = (page, len, step = phone ? 4 : 6) => ev(page, ({ len, step }) => {
  const v = window.__v2;
  const dock = document.getElementById('ui').getBoundingClientRect().top;
  // 先找岛面里圈的草地（刷花看得清），找不到放宽到任意草地、再到任意空地
  const tiers = [(h) => Math.hypot(h.gx, h.gz) < 4.4 && (v.ctx.sampleGround(h.gx, h.gz) || {}).type === 'grass', (h) => (v.ctx.sampleGround(h.gx, h.gz) || {}).type === 'grass', () => true];
  let fallback = null;   // [cam·B4] 这一档只有短的：先记着，再试下一档（近景里岛心常被房子、树占满）
  const cache = new Map(), hit = (x, y) => { const k = x * 10000 + y; if (!cache.has(k)) cache.set(k, v.hitTest(x, y)); return cache.get(k); };   // 每个点只拾取一次，三档共用
  for (const want of tiers) {
    const runs = [];
    for (let y = Math.round(innerHeight * 0.25); y < dock - 10; y += step) {
      let run = [];
      for (let x = 10; x < innerWidth - 10; x += step) {
        const h = hit(x, y);
        if (h.ground && h.prop == null && !h.key && want(h)) run.push([x, y]); else { if (run.length > 3) runs.push(run); run = []; }
      }
      if (run.length > 3) runs.push(run);
    }
    if (!runs.length) continue;
    runs.sort((a, b) => b.length - a.length);
    const good = runs.filter((r) => r.length * step >= len);
    if (good.length) return good.map((r) => r.slice(0, Math.ceil(len / step)));
    if (!fallback || runs[0].length > fallback[0].length) fallback = runs.slice(0, 1);
  }
  return fallback || [];
}, { len, step });
/** 岛面上的空点（按下去先碰到地面、不碰立件），离立件尽量远 */
const freeSpots = (page) => ev(page, () => {
  const v = window.__v2, dock = document.getElementById('ui').getBoundingClientRect().top, pts = [];
  for (let y = Math.round(innerHeight * 0.2); y < dock - 10; y += 8) for (let x = 10; x < innerWidth - 10; x += 8) { const h = v.hitTest(x, y); if (h.ground && h.prop == null && !h.key) pts.push([x, y]); }
  const props = v.props.filter((p) => !p.dying).map((p) => v.propScreen(p.id)).filter(Boolean);
  const score = (p) => Math.min(...props.map((q) => Math.hypot(q.x - p[0], q.y - p[1])));
  return pts.sort((a, b) => score(b) - score(a)).slice(0, 12);
});
const nProps = (page) => ev(page, () => window.__v2.props.filter((p) => !p.dying).length);
/** 立件在屏幕上的「身子」点（按下去先碰到它自己） */
const propHit = (page, id) => ev(page, (id) => {
  const v = window.__v2, s = v.propScreen(id);
  if (!s) return null;
  for (let dy = 0; dy <= 30; dy += 3) for (const dx of [0, -3, 3, -6, 6]) { const h = v.hitTest(s.x + dx, s.y + dy); if (h.prop === id && !h.key) return [s.x + dx, s.y + dy]; }
  return null;
}, id);
const crop = async (page, name, pts, pad = 90) => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.max(0, Math.min(...xs) - pad), y = Math.max(0, Math.min(...ys) - pad);
  return shotP(page, name, { x, y, width: Math.min(W - x, Math.max(...xs) - Math.min(...xs) + pad * 2), height: Math.min(H - y, Math.max(...ys) - Math.min(...ys) + pad * 2), scale: phone ? 1 : 2 });
};

const browser = await launch(W, H);
try {
  const { page, errs } = await open(browser, BASE + '?ff=-welcome,-hint60', { phone, W, H });
  await frames(page, 30); await sleep(3000);
  report.info.programs0 = await progs(page);

  // ———— 1 首开：不变灰、播放键呼吸、「拧一下钥匙」带底板且不压罩子 ————
  const inv = await ev(page, () => {
    const d = window.__v2.ctx && window.__v2.onboard;
    const ui = document.getElementById('ui'), lab = window.__v2.onboard.labelRect;
    const dr = window.__v2.domeRect ? window.__v2.domeRect() : null;
    return { inviting: document.body.classList.contains('inviting'), uiOpacity: +getComputedStyle(ui).opacity, playAnim: getComputedStyle(document.getElementById('playbtn')).animationName, lab, dome: dr, labBg: getComputedStyle(document.getElementById('invite')).backgroundColor };
  });
  report.info.invite = inv;
  ok('B1 邀请态底栏不变灰（透明度 1）', inv.inviting && inv.uiOpacity === 1, inv);
  ok('B1 邀请态播放键金边呼吸', inv.playAnim === 'play-breathe', inv.playAnim);
  const labOff = (() => { const d = inv.dome, l = inv.lab; if (!d || !l) return false; if (l.y0 >= d.yCut) return true; const nx = Math.max(l.x0, Math.min(d.cx, l.x1)), ny = Math.max(l.y0, Math.min(d.cy, Math.min(l.y1, d.yCut))); return Math.hypot(nx - d.cx, ny - d.cy) >= d.r; })();
  ok('B1「拧一下钥匙」有底板、不压玻璃罩', inv.lab.on && labOff && inv.labBg !== 'rgba(0, 0, 0, 0)', inv);
  await shotP(page, '01_首开_不变灰_小签');

  // ———— 2 刷一笔：花丛（看得出来：余晖 + 新长的提亮）；同一处来回再刷到满（白刷提示） ————
  await pickTool(page, 'surface', 'flower');
  await sleep(700);   // [cam·B4] 手机拿起工具镜头凑近（0.5 秒）：落笔的地方要在镜头停稳之后找
  const runs = await findRun(page, phone ? 175 : 220);   // [cam·B4] 手机近景岛面放大约 1.45 倍：同样长的一笔（岛上的距离）在屏上更长
  ok('B3 找到一段空地', runs.length > 0, runs.length);
  const run = runs[0];
  report.info.run = run ? { n: run.length, px: run.length ? run[run.length - 1][0] - run[0][0] : 0, y: run[0] && run[0][1] } : null;
  const area = [run[0], run[run.length - 1]];
  await crop(page, '02a_刷前', area);
  const t0 = await ev(page, () => ({ ...window.__v2.touch.stats }));
  const pts = run.filter((_, i) => i % 2 === 0);
  const back = pts.slice().reverse();
  await stroke(page, pts, { hold: async () => { await sleep(60); await crop(page, '02b_刷中_手指还在', area); } });
  await sleep(320);
  await crop(page, '02c_抬手0.3秒_余晖', area);
  await sleep(2600);
  await crop(page, '02d_抬手3秒', area);
  const t1 = await ev(page, () => ({ ...window.__v2.touch.stats }));
  ok('B3 刷一笔：撒了笔迹余晖、有落定音的计数', t1.trail - t0.trail >= 6 && t1.settles > t0.settles, { t0, t1 });
  // 草地上再刷草：白刷（盲评脚本刷的正是这种）
  const w0 = t1.whiteTips;
  await pickTool(page, 'surface', 'grass');   // 草地上刷草：刷不出新东西
  await stroke(page, [...pts, ...back, ...pts, ...back, ...pts, ...back], { stepMs: 34, hold: async () => { await sleep(40); await shotP(page, '03_白刷_虚线圈与提示'); } });
  await sleep(200);
  const t2 = await ev(page, () => ({ ...window.__v2.touch.stats, toast: document.getElementById('toast').textContent }));
  ok('B3 白刷：0.6 秒后提示「这里已经长满了」', t2.whiteTips > w0, t2);
  await ev(page, () => window.__v2.selectTool('look'));

  // ———— 3 放摆件：空地上点一下 → 落地回弹 + 金色波纹 + 对应铃亮一下 ————
  await pickTool(page, 'decor', 'lamp');
  const spots = await freeSpots(page);
  const sp = spots[0];
  const n0 = await nProps(page), s0 = await ev(page, () => ({ ...window.__v2.touch.stats }));
  await tapAt(page, sp[0], sp[1]);
  await sleep(200);
  await shotP(page, '04a_放小灯_0.2秒_波纹与铃');
  await sleep(500);
  await shotP(page, '04b_放小灯_0.7秒');
  const n1 = await nProps(page), s1 = await ev(page, () => ({ ...window.__v2.touch.stats }));
  ok('B3 空地点一下放下了，并有落地反馈（波纹 + 铃）', n1 === n0 + 1 && s1.lands > s0.lands && s1.bells > s0.bells, { n0, n1, s0, s1 });

  // ———— 4 拿着小灯点已有摆件 → 在旁边放一个新的，不弹调大小卡 ————
  const target = await ev(page, () => { const v = window.__v2; const ps = v.props.filter((p) => !p.dying && (p.type === 'tree' || p.type === 'snowman' || p.type === 'lamp')); return ps.map((p) => p.id); });
  let hitPt = null, hitId = null;
  for (const id of target) { hitPt = await propHit(page, id); if (hitPt) { hitId = id; break; } }
  ok('B2 找到一件能点中的已有立件', !!hitPt, { target });
  const n2 = await nProps(page);
  await shotP(page, '05a_点已有立件之前');
  await tapAt(page, hitPt[0], hitPt[1]);
  await sleep(700);
  const after = await ev(page, () => ({ n: window.__v2.props.filter((p) => !p.dying).length, sel: window.__v2.resize.sel ? window.__v2.resize.sel.id : null, card: document.getElementById('sizecard').classList.contains('on'), toast: document.getElementById('toast').classList.contains('on') ? document.getElementById('toast').textContent : '', chip: document.getElementById('placechip').classList.contains('on') ? document.getElementById('placechip').textContent : '' }));
  await shotP(page, '05b_点已有立件_放了新的');
  ok('B2 拿着摆件点到已有立件 = 旁边放一个新的、不选中', (after.n === n2 + 1 || after.chip) && after.sel == null && !after.card, { n2, after, hitId });

  // ———— 5 长按已有立件 = 选中（手机：调大小卡在底部） ————
  const lp = await propHit(page, hitId);
  await pressAt(page, lp[0], lp[1], 700);
  await sleep(500);
  const sel = await ev(page, () => { const c = document.getElementById('sizecard'), r = c.getBoundingClientRect(); return { sel: window.__v2.resize.sel ? window.__v2.resize.sel.id : null, on: c.classList.contains('on'), top: r.top, bottom: r.bottom, h: innerHeight, n: window.__v2.props.filter((p) => !p.dying).length }; });
  await shotP(page, '06_长按_选中_调大小卡');
  ok('B2 长按 = 选中（不放新的）', sel.sel === hitId && sel.on && sel.n === after.n, sel);
  if (phone) ok('B2 手机调大小卡在底部', sel.bottom > sel.h - 40 && sel.top > sel.h * 0.6, sel);
  await ev(page, () => window.__v2.resize.clear());

  // ———— 6 放不下：拿着灯串点空地（只能缠在小松上） → 手指旁小签 ————
  const canLights = await ev(page, () => window.__v2.modules.pickable.includes('lights'));
  if (canLights) {
    await pickTool(page, 'decor', 'lights');
    const b0 = await ev(page, () => window.__v2.touch.stats.bounces);
    await tapAt(page, spots[3][0], spots[3][1]);
    await sleep(250);
    const b = await ev(page, () => ({ b: window.__v2.touch.stats.bounces, chip: document.getElementById('placechip').classList.contains('on') ? document.getElementById('placechip').textContent : '' }));
    await shotP(page, '07_放不下_小签');
    ok('B2 放不下：弹回 + 一句话', b.b > b0 && /放不下/.test(b.chip), b);
  }
  await ev(page, () => window.__v2.selectTool('look'));

  // ———— 7 进度环在播放键上、歌名下面写第几圈 ————
  await uiTap(page, '#playbtn');
  await sleep(9000);
  const pr = await ev(page, () => { const b = document.getElementById('playbtn'), s = b.querySelector('svg.prog'), lk = document.querySelector('[data-tool="look"] .prog'); const st = getComputedStyle(s); return { inPlay: !!s, on: s.classList.contains('on'), op: +st.opacity, lookRing: !!lk, lap: document.querySelector('#ui .laptxt').textContent, lapShown: getComputedStyle(document.querySelector('#ui .laptxt')).display !== 'none', look: document.querySelector('[data-tool="look"]').getBoundingClientRect().width > 0 ? 'shown' : 'none', arc: s.querySelector('.prog-arc').style.strokeDashoffset, music: window.__v2.music && window.__v2.music.state }; });
  const ub = await ev(page, () => { const r = document.getElementById('ui').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await shotP(page, '08_放歌_进度环在播放键', { x: Math.max(0, ub.x - 8), y: Math.max(0, ub.y - 16), width: Math.min(W, ub.w + 16), height: Math.min(H - Math.max(0, ub.y - 16), ub.h + 24), scale: 2 });
  ok('B1 进度环在播放键上（「看」上没有环）', pr.inPlay && pr.on && !pr.lookRing && +pr.arc < 100, pr);
  ok('B1 歌名下面一行「第 N 圈，共 4 圈」', pr.lapShown && /^第 \d 圈，共 4 圈$/.test(pr.lap), pr.lap);
  if (phone) ok('B1 手机放歌条没有「看」那一格', pr.look === 'none', pr.look);
  await uiTap(page, '#playbtn');   // 停下
  await sleep(2500);

  // ———— 8 换景：提示写全，给「留着原来的歌」 ————
  await uiTap(page, '[data-act="scene"]');
  await sleep(600);
  const before = await ev(page, () => window.__v2.song.names[window.__v2.song.resolve() - 1]);
  await uiTap(page, '#welcome .wc-pc[data-preset="pine"]');
  await sleep(700);
  const ts = await ev(page, () => ({ text: document.getElementById('toast').textContent, on: document.getElementById('toast').classList.contains('on'), acts: [...document.querySelectorAll('#toast .tst-act')].map((b) => b.textContent), r: (() => { const r = document.getElementById('toast').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; })(), dockTop: document.getElementById('ui').getBoundingClientRect().top, song: window.__v2.song.names[window.__v2.song.resolve() - 1] }));
  await shotP(page, '09_换景提示_写全');
  ok('B1 主题提示：换了什么、歌换成了什么、撤销、留着原来的歌', ts.on && /已换成「节日大松」/.test(ts.text) && /歌也换成了《/.test(ts.text) && ts.acts.includes('撤销') && ts.acts.includes('留着原来的歌'), { ...ts, before });
  ok('B1 提示条在底部界面上沿、整条在屏幕里', ts.r.b <= ts.dockTop && ts.r.l >= 0 && ts.r.r <= W, ts.r);
  // 点「留着原来的歌」：回到原来那首并锁定
  await ev(page, () => { const b = [...document.querySelectorAll('#toast .tst-act')].find((x) => x.textContent === '留着原来的歌'); if (b) b.click(); });
  await sleep(300);
  const kept = await ev(page, () => ({ song: window.__v2.song.names[window.__v2.song.resolve() - 1], locked: window.__v2.song.locked }));
  ok('B1「留着原来的歌」= 回到原来那首并锁定', kept.song === before && kept.locked, { before, kept });

  report.info.programsEnd = await progs(page);
  report.info.touch = await ev(page, () => ({ ...window.__v2.touch.stats }));
  report.errs = errs.filter((e) => !/favicon|WebSocket|405/.test(e));
  ok('页面没有报错', report.errs.length === 0, report.errs.slice(0, 5));
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(report, null, 2));
const c = Object.values(report.checks);
console.log(D, 'checks', c.length, 'fail', c.filter((x) => !x.pass).length, 'programs', report.info.programs0, report.info.programsEnd);
