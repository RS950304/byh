// 礼物流程自动化自检：首页取景 → 挑盒 → 写信 → 送出与页内预览 → 新页面收礼（画圈、长按、点三下）→ 信的时刻与镜头位移 → 去向 → 草稿与撤销 → 异常链接，并存整套截图。
// 用法：node tools/gift-check.mjs [输出目录，默认 review/gift]
// 默认连 dev 服务 127.0.0.1:5210；同事正在改代码时热更新会刷新页面，可先 vite build + vite preview，用 BASE 指过去：
//   BASE=http://127.0.0.1:5290/index.html node tools/gift-check.mjs
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { decodeBox, encodeBox } from '../src/core/codec.js';
import { createBox } from '../src/core/state.js';
import { evaluate } from '../src/core/reactions.js';
import { TITLE } from '../src/app/brand.js';

const out = process.argv[2] || 'review/gift';
fs.mkdirSync(out, { recursive: true });
const BASE = process.env.BASE || 'http://127.0.0.1:5210/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const results = [];
function check(name, cond, detail = '') {
  const line = `${cond ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  — ' + detail : ''}`;
  results.push(line); console.log(line);
  if (!cond) failed++;
}
const info = (s) => { results.push('INFO  ' + s); console.log('INFO  ' + s); };

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'],      // 不放开自动播放：声音必须由手势解锁
  protocolTimeout: 300000,
});
const PHONE = { width: 390, height: 844, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true };
const DESK = { width: 1600, height: 900, deviceScaleFactor: 1 };
const errors = [];
/** 断掉 vite 热更新（同事存盘不打断），并逐帧记录：开盖那一刻、信首行可读那一刻、锁机位之后镜头走了多远 */
async function prep(page) {
  await page.evaluateOnNewDocument(() => {
    window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
    const R = (window.__rec = { open: 0, show: 0, locked: 0, letterAt: 0, toAt: 0, readable: 0, allAt: 0, afterAt: 0, miniAt: 0, tip: false, move: 0, frames: 0, hints: [] });
    let p0 = null, last = '';
    const op = (e) => (e ? +getComputedStyle(e).opacity : 0);
    const tick = () => {
      requestAnimationFrame(tick);
      const g = window.__gift, mb = window.__mb;
      if (!g || !mb) return;
      const now = performance.now();
      if (g.phase !== last) { if (g.phase === 'opening') { R.open = now; R.locked = R.letterAt = R.toAt = R.readable = R.allAt = R.afterAt = R.miniAt = R.show = R.move = R.frames = 0; p0 = null; } last = g.phase; }
      const h = document.querySelector('.mbg-hint'); if (h && h.classList.contains('on') && h.textContent && R.hints[R.hints.length - 1] !== h.textContent) R.hints.push(h.textContent);
      if (!R.open) return;
      if (!R.locked && g.clock.locked) R.locked = now;
      const L = document.querySelector('.mbg-letter');
      if (!R.afterAt && g.phase === 'after') R.afterAt = now;
      if (!R.miniAt && g.letter.mini) R.miniAt = now;
      if (op(document.querySelector('.mbg-minitip')) > 0.5) R.tip = true;
      if (L && L.classList.contains('peel') && !L.classList.contains('warm')) {
        if (!R.letterAt) R.letterAt = now;
        if (!R.toAt && op(L.querySelector('.to b')) > 0.95) R.toAt = now;
        const row = L.querySelectorAll('.text b');
        if (!R.readable && row.length && op(row[0]) > 0.95) R.readable = now;
        if (!R.allAt && row.length && op(row[row.length - 1]) > 0.95) R.allAt = now;
      }
      // 到位之后（2.5 秒）直到去向出现：镜头一动不动
      if (R.locked && ['playing', 'letter', 'after'].includes(g.phase) && g.clock.rt > 2.6) {
        const c = mb.world.camera, a = [...c.position.toArray(), ...c.quaternion.toArray(), c.fov, c.view ? c.view.offsetX : 0, c.view ? c.view.offsetY : 0];
        if (!p0) p0 = a;
        R.move = Math.max(R.move, ...a.map((x, i) => Math.abs(x - p0[i]))); R.frames++;
      }
    };
    requestAnimationFrame(tick);
  });
}
async function open(qs, vp) {
  // 每个页面一个独立上下文：图鉴、剪贴板互不影响，等于另一台设备
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport(vp);
  await prep(page);
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.goto(BASE + qs, { waitUntil: 'load' });
  await page.waitForFunction('window.__mb && window.__mb.ready === true && window.__gift', { timeout: 120000 });
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 86 });
const G = (page, expr) => page.evaluate(`(() => { const g = window.__gift; return (${expr}); })()`);
const waitPhase = (page, p, ms = 30000) => page.waitForFunction(`window.__gift.phase === '${p}'`, { timeout: ms });
const visible = (page, sel) => page.evaluate((s) => {
  const e = document.querySelector(s);
  if (!e) return false;
  const r = e.getBoundingClientRect(), c = getComputedStyle(e);
  if (!(r.width > 0 && r.height > 0) || c.visibility === 'hidden' || c.display === 'none') return false;
  for (let x = e; x; x = x.parentElement) if (+getComputedStyle(x).opacity < 0.05) return false;
  return true;
}, sel);
const click = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
const toolsShown = (page) => visible(page, '.mb-tray');

/** 满载盒子：36 样 8 根线 */
function fullBox() {
  const kinds = ['bell', 'pine', 'shroom', 'stone', 'lamp', 'snow', 'pond', 'mill', 'star', 'gift'];
  const items = [], taken = new Set();
  for (let i = 0; i < 36; i++) {
    const ring = i % 8;
    let step = (i * 7) % 32;
    while (taken.has(ring + ':' + step)) step = (step + 1) % 32;
    taken.add(ring + ':' + step);
    items.push({ kind: kinds[i % 10], ring, step });
  }
  const wires = [[0, 5], [1, 6], [2, 7], [3, 8], [4, 9], [10, 15], [11, 16], [12, 17]].map(([from, to]) => ({ from, to }));
  return { ...createBox(), items, wires, speed: 2, scale: 'hepta' };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const TO = '住在三楼的小满同学一二三'.slice(0, 12), FROM = '阿白';
const TEXT80 = '今年的第一场雪，我替你留在这只盒子里了。灯扫过去的时候，铃兰会先响，然后是冰，最后是那棵小松。你不用弄懂它为什么会响，想我的时候，拧一下就好。冬天很长，慢慢听。';
const text80 = Array.from(TEXT80 + '愿你平安喜乐一二三四五六七八九十').slice(0, 80).join('');

/** 绕着钥匙画圈。touch 用触摸事件，否则鼠标 */
async function circle(page, turns, { touch = false, end = true, startAt = 0, radius = 50, steps = 40, hold = false, mid } = {}) {
  const k = await G(page, '({ x: g.key.x, y: g.key.y })');
  const at = (a) => [k.x + radius * Math.cos(a), k.y + radius * Math.sin(a)];
  const T = page.touchscreen, M = page.mouse;
  if (touch) await T.touchStart(...at(startAt)); else { await M.move(...at(startAt)); await M.down(); }
  for (let i = 1; i <= steps; i++) {
    const a = startAt + (i / steps) * turns * Math.PI * 2;
    if (touch) await T.touchMove(...at(a)); else await M.move(...at(a));
    await sleep(22);
    if (mid && i === Math.round(steps * 0.6)) await mid();
  }
  if (hold) await sleep(hold);
  if (end) { if (touch) await T.touchEnd(); else await M.up(); }
}

// ================= 1. 三十秒路径：首页 → 挑 → 写信 → 送出（手机、桌面各走一遍，存图） =================
let giftLinks = null;
for (const [tag, vp] of [['m', PHONE], ['d', DESK]]) {
  const page = await open('', vp);
  await sleep(1800);
  check(`${tag} 没有 # 打开是首页，没有任何工具`, (await G(page, 'g.phase')) === 'home' && !(await toolsShown(page)));
  await sleep(700);
  await shot(page, `${tag}-01-首页`);
  check(`${tag} 标题是片名`, (await page.title()) === TITLE, await page.title());
  if (tag === 'm') {
    const m = await G(page, 'g.measure()');
    check('m 首页：转盘宽 96%', Math.abs(m.discW - 0.96) < 0.01, `${(m.discW * 100).toFixed(1)}%`);
    check('m 首页：转盘高 ≥ 屏高 32%', m.tableH >= 0.32, `${m.tablePx}px = ${(m.tableH * 100).toFixed(1)}%`);
    check('m 首页：盖子 ≤ 屏高 28%', m.lidH <= 0.281, `${m.lidPx}px = ${(m.lidH * 100).toFixed(1)}%`);
    // 主角身宽：bird.js 的 SIZE 1.45 × W 1.05，再乘礼物流程的放大
    const bird = 1.45 * 1.05 * m.stage * m.pxPerUnit;
    check('m 首页：主角 ≥ 44px', bird >= 44, `${bird.toFixed(1)}px`);
    const met = await G(page, 'g.meteorAt');
    check('m 首页：五秒内有一颗流星', met.last > 0 && met.last < 5 + (met.now - 2.5), `起飞 ${met.last.toFixed(1)}s`);
    check('m 首页：入口两个，没有草稿时不出「摆个新的」', (await visible(page, '[data-a=pick]')) && (await page.evaluate(() => document.querySelector('[data-a=make]').textContent)) === '自己摆' && !(await visible(page, '[data-a=fresh]')));
  }
  await click(page, '[data-a=pick]'); await sleep(1900);
  check(`${tag} 挑盒：有「写信送出」「改一改再送」，没有工具`, (await visible(page, '.mbg-pick [data-a=write]')) && (await visible(page, '.mbg-pick [data-a=tweak]')) && !(await toolsShown(page)));
  if (tag === 'm') {
    const share = await page.evaluate(() => { const t = document.querySelector('.mbg-pick .dots').getBoundingClientRect().top; return (innerHeight - t) / innerHeight; });
    check('m 挑盒：底部合计 ≤ 屏高 16%', share <= 0.16, (share * 100).toFixed(1) + '%');
    const nav = await page.evaluate(() => { const b = (s) => document.querySelector(s).getBoundingClientRect(), p = b('.mbg-prev'), d = b('.mbg-pick .dots'), n = b('.mbg-next'), w = b('.mbg-pick [data-a=write]'), t = b('.mbg-pick [data-a=tweak]'); return { order: p.right < d.left && d.right < n.left, size: Math.round(Math.min(p.width, n.width)), gap: Math.round(t.left - w.right), piece: !!window.__mb.world.scene.getObjectByName('neighbor') }; });
    check('m 挑盒：箭头夹着圆点，没有裁切的残片；写着可以滑；两个按钮隔开 ≥ 22px', nav.order && nav.size >= 40 && !nav.piece && nav.gap >= 22 && (await page.evaluate(() => document.querySelector('.mbg-pick .dots').textContent)).includes('滑'), JSON.stringify(nav));
    await shot(page, 'm-02-挑盒-第一眼');
  }
  const first = await G(page, 'g.pick');
  const y = vp.height * 0.55;
  if (tag === 'm') { await page.touchscreen.touchStart(300, y); for (let i = 1; i <= 6; i++) await page.touchscreen.touchMove(300 - i * 30, y); await page.touchscreen.touchEnd(); } else await click(page, '[data-a=next]');
  await sleep(1600);
  const second = await G(page, 'g.pick');
  check(`${tag} ${tag === 'm' ? '左滑' : '点箭头'}换到下一个盒子`, first !== second, `${first} → ${second}`);
  await shot(page, `${tag}-02-挑盒`);
  await click(page, '[data-a=write]'); await sleep(900);
  check(`${tag} 写信：默认保密，解释一句，信是空的`, await page.evaluate(() => document.querySelector('[data-m=secret]').classList.contains('on') && document.querySelector('.mbg-compose .why').textContent === '保密：对方只能听，看不到怎么摆的' && ['to', 'text', 'from'].every((k) => !document.querySelector('.mbg-compose .' + k).value)) && !(await visible(page, '.mbg-compose .resume')));
  if (tag === 'm') {
    await click(page, '[data-a=send]'); await sleep(300);
    const w = await page.evaluate(() => ({ t: document.querySelector('.mbg-compose .warn').textContent, b: document.querySelector('.mbg-compose [data-a=send]').textContent }));
    check('m 没写字按送出：不走，先提醒', (await G(page, 'g.phase')) === 'compose' && w.t.includes('还没写') && w.b !== '送出', `${w.t} / ${w.b}`);
    await shot(page, 'm-03-没写字提醒');
  }
  await page.type('.mbg-compose .to', '小满');
  await page.type('.mbg-compose .text', '今年的第一场雪，我替你留在这只盒子里了。');
  await page.type('.mbg-compose .from', '阿白');
  await sleep(300);
  await shot(page, `${tag}-03-写信`);
  if (tag === 'm') {
    check('m 写了字提醒就收起', (await page.evaluate(() => document.querySelector('.mbg-compose [data-a=send]').textContent)) === '送出');
    const t0 = await page.evaluate(() => document.querySelector('.mbg-compose .text').value);
    await page.evaluate((v) => { const e = document.querySelector('.mbg-compose .text'); e.value = v; e.dispatchEvent(new Event('input')); }, text80);
    await sleep(250);
    const r = await page.evaluate(() => { const e = document.querySelector('.mbg-compose .text'), to = document.querySelector('.mbg-compose .to').getBoundingClientRect(), b = e.getBoundingClientRect(); return { hidden: e.scrollHeight - e.clientHeight, top: Math.round(b.top), line: Math.round(to.bottom), scroll: e.scrollTop }; });
    check('m 80 字整段露出来，首行不被称呼线挡', r.hidden <= 2 && r.scroll === 0 && r.top >= r.line, JSON.stringify(r));
    await shot(page, 'm-03-写信-80字');
    await page.evaluate((v) => { const e = document.querySelector('.mbg-compose .text'); e.value = v; e.dispatchEvent(new Event('input')); }, t0);
  }
  if (tag === 'm') {
    await page.focus('.mbg-compose .text');
    await G(page, 'g.keyboard(336)'); await sleep(500);
    const r = await page.evaluate(() => {
      const lim = innerHeight - 336;
      const b = (s) => document.querySelector(s).getBoundingClientRect();
      return ['.to', '.text', '.from'].map((s) => { const x = b('.mbg-compose ' + s); return [Math.round(x.top), Math.round(x.bottom)]; }).concat([[Math.round(b('.mbg-compose [data-a=send]').top), Math.round(b('.mbg-compose [data-a=send]').bottom)]]).map((x) => [...x, x[0] >= 0 && x[1] <= lim]);
    });
    check('m 键盘占 336px 时三个输入框和「送出」都在键盘上方', r.every((x) => x[2]), JSON.stringify(r));
    await shot(page, 'm-04-写信-键盘弹起');
    await G(page, 'g.keyboard(0)'); await sleep(300);
  }
  await click(page, '[data-a=send]');
  await page.waitForFunction('window.__gift.cover', { timeout: 30000 });
  await sleep(2000);
  check(`${tag} 送出页没有任何工具`, !(await toolsShown(page)));
  await shot(page, `${tag}-05-送出`);
  const links = await G(page, 'g.links');
  if (!giftLinks) giftLinks = links;
  if (tag === 'm') {
    const acts = await page.evaluate(() => [...document.querySelectorAll('.mbg-send button, .mbg-send a')].filter((e) => e.offsetParent && !e.classList.contains('mbg-x') && getComputedStyle(e).display !== 'none').map((e) => e.textContent.trim() || e.getAttribute('aria-label')));
    check('m 送出面板可点项 ≤ 3，红色主按钮只有「复制链接」', acts.length <= 3 && (await page.evaluate(() => [...document.querySelectorAll('.mbg-send .mbg-red')].filter((e) => e.offsetParent).map((e) => e.textContent).join())) === '复制链接', acts.join(' / '));
    await page.evaluate(() => { window.__copied = null; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true }); });
    await click(page, '[data-a=copy]'); await sleep(250);
    check('m 复制 = 一句引导语 + 换行 + 链接，跟着写信时的选择（保密）', (await page.evaluate(() => window.__copied)) === `给小满：做了个会响的小盒子，点开按住钥匙转一圈 🎁${String.fromCharCode(10)}${links.secret}`, JSON.stringify((await page.evaluate(() => window.__copied)).slice(0, 60)));
    await click(page, '[data-a=zoom]'); await sleep(300);
    for (const ratio of ['16:9', '3:4']) {
      await page.evaluate((r) => document.querySelector(`[data-r="${r}"]`).click(), ratio);
      await sleep(900);
      const c = await G(page, 'g.cover');
      const size = await page.evaluate((u) => new Promise((r) => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = u; }), c.url);
      check(`封面 ${ratio} 尺寸，收件人字号 ≥ 88、正文 ≥ 56`, same(size, ratio === '3:4' ? [1080, 1440] : [1920, 1080]) && c.nameSize >= 88 && c.bodySize >= 56, `${size.join('×')}，字号 ${c.nameSize} / ${c.bodySize}，${Math.round((c.url.length * 0.75) / 1024)} KB`);
      fs.writeFileSync(path.join(out, ratio === '3:4' ? 'cover-3x4.jpg' : 'cover-16x9.jpg'), Buffer.from(c.url.split(',')[1], 'base64'));
      if (ratio === '3:4') {
        const small = await page.evaluate((u) => new Promise((r) => { const i = new Image(); i.onload = () => { const c2 = document.createElement('canvas'); c2.width = 180; c2.height = 240; const g = c2.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, 180, 240); r(c2.toDataURL('image/png')); }; i.src = u; }), c.url);
        fs.writeFileSync(path.join(out, 'cover-180.png'), Buffer.from(small.split(',')[1], 'base64'));
      }
    }
    check('m 点封面出大图，能存、能换横竖', (await visible(page, '.mbg-zoom img')) && (await visible(page, '.mbg-zoom [data-a=save]')));
    await shot(page, 'm-06-封面大图');
    await click(page, '[data-a=zoom-close]'); await sleep(200);
    await click(page, '[data-a=more]'); await sleep(300);
    check('m 更多里有「只复制链接」和另一条链接', (await visible(page, '[data-a=copy-link]')) && (await visible(page, '[data-a=copy-other]')));
    await click(page, '[data-a=copy-link]'); await sleep(150);
    check('m 只复制链接：没有引导语', (await page.evaluate(() => window.__copied)) === links.secret);
    await shot(page, 'm-06-更多');
    await click(page, '[data-a=copy-other]'); await sleep(250);
    check('m 另一条是公开做法的链接', (await page.evaluate(() => window.__copied)) === links.open);
    // 剪贴板全不可用：退回选中文本
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); document.execCommand = () => false; });
    await click(page, '[data-a=copy]'); await sleep(400);
    const man = await page.evaluate(() => { const m = document.querySelector('.mbg-send .manual'); return { v: m.value, on: m.classList.contains('on'), sel: m.selectionEnd - m.selectionStart }; });
    check('剪贴板不可用时露出整段话和链接并选中', man.on && man.v.endsWith(String.fromCharCode(10) + links.secret) && man.sel === man.v.length);
    await shot(page, 'm-07-手动复制');
    // 页内预览
    const tabs0 = (await browser.pages()).length, url0 = page.url();
    const before = await page.evaluate(() => JSON.stringify(window.__mb.getBox()));
    await click(page, '[data-a=preview]'); await sleep(900);
    check('m 先打开看看：页内打开，不新增标签、不跳走', (await browser.pages()).length === tabs0 && page.url() === url0 && (await G(page, 'g.preview')) && (await G(page, 'g.phase')) === 'closed', `标签 ${tabs0} → ${(await browser.pages()).length}`);
    await shot(page, 'm-07-预览');
    const a0 = await G(page, 'g.key.angle');
    for (let i = 0; i < 3; i++) {
      const k = await G(page, '({ x: g.key.x, y: g.key.y })');
      await page.touchscreen.tap(k.x, k.y);
      if (i) { await sleep(600); continue; }
      await sleep(60);
      const tick = await page.evaluate(() => document.querySelector('.mbg-key').classList.contains('tick'));
      await sleep(90); await shot(page, 'm-07-预览-点一下'); await sleep(500);
      const r = await page.evaluate(() => ({ angle: window.__gift.key.angle, p: window.__gift.progress, ring: parseFloat(document.querySelector('.mbg-key .fg').style.strokeDashoffset) / (2 * Math.PI * 56), hint: document.querySelector('.mbg-hint').textContent }));
      check('m 预览里点一下钥匙：闪一下、转半圈、进度圈涨、提示跟着变，和收礼一样', tick && Math.abs(Math.abs(r.angle - a0) - Math.PI) < 0.7 && r.p > 0.3 && r.ring < 0.72 && r.hint.includes('转'), JSON.stringify(r));
    }
    await waitPhase(page, 'playing', 8000);
    await sleep(1600);
    check('m 预览里开盖照样演', (await G(page, 'g.phase')) === 'playing' && same(await page.evaluate(() => window.__mb.getBox().items.length), JSON.parse(before).items.length));
    await page.evaluate(() => document.querySelector('[data-a=preview-end]').click()); await sleep(500);
    check('m 回去送出：面板还在，盒子没变', (await G(page, 'g.phase')) === 'send' && !(await G(page, 'g.preview')) && (await page.evaluate(() => JSON.stringify(window.__mb.getBox()))) === before);
    // 浏览器后退：从送出退一层，不离开页面
    await page.goBack().catch(() => {}); await sleep(1600);
    check('m 后退从送出回到挑盒，没有离开页面', (await G(page, 'g.phase')) === 'pick');
    await click(page, '[data-a=write]'); await sleep(700);
    const val = (k) => page.evaluate((x) => document.querySelector('.mbg-compose .' + x).value, k);
    check('m 同一个盒子回来写信：续上，纸上写「接着上次写」和「清空」', (await val('to')) === '小满' && (await visible(page, '.mbg-compose .resume')), await page.evaluate(() => document.querySelector('.mbg-compose .resume').innerText.replace(/\s+/g, ' ')));
    await shot(page, 'm-04-接着上次写');
    // 点进正文中间再打字：第一次点光标到末尾，不插进旧字中间；第二次点哪儿是哪儿
    const box = await page.evaluate(() => { const r = document.querySelector('.mbg-compose .text').getBoundingClientRect(); return [r.left + 60, r.top + 18]; });
    const old = await val('text');
    await page.touchscreen.tap(...box); await sleep(250);
    const c1 = await page.evaluate(() => document.querySelector('.mbg-compose .text').selectionStart);
    await page.keyboard.type('晚安');
    const now = await val('text');
    await page.touchscreen.tap(...box); await sleep(250);
    const c2 = await page.evaluate(() => document.querySelector('.mbg-compose .text').selectionStart);
    check('m 点进有字的正文：光标先到末尾，新字接在后面不拼进中间；再点才按点的位置', now === old + '晚安' && c1 === old.length && c2 < old.length, `${c1} → ${c2}，${now}`);
    await page.evaluate((v) => { const e = document.querySelector('.mbg-compose .text'); e.value = v; e.dispatchEvent(new Event('input')); e.blur(); }, old);
    // 换一个盒子：白纸；换回来：还在；清空
    await click(page, '[data-a=compose-close]'); await sleep(900);
    await click(page, '[data-a=next]'); await sleep(1500); await click(page, '[data-a=write]'); await sleep(700);
    check('m 换一个盒子写信：空的', !(await val('to')) && !(await val('text')) && !(await val('from')) && !(await visible(page, '.mbg-compose .resume')));
    await click(page, '[data-a=compose-close]'); await sleep(900);
    await click(page, '[data-a=prev]'); await sleep(1500); await click(page, '[data-a=write]'); await sleep(700);
    check('m 换回原来那个：信还在', (await val('text')) === old);
    await click(page, '[data-a=letter-clear]'); await sleep(150);
    check('m 清空：三处都空，提示收起', !(await val('to')) && !(await val('text')) && !(await val('from')) && !(await visible(page, '.mbg-compose .resume')));
    await page.type('.mbg-compose .to', '小满'); await page.type('.mbg-compose .text', old); await page.type('.mbg-compose .from', '阿白');
    await click(page, '[data-a=send]');
    await page.waitForFunction('window.__gift.cover', { timeout: 30000 }); await sleep(1800);
  } else {
    await page.evaluate(() => { window.__copied = null; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true }); });
    await click(page, '[data-a=more]'); await sleep(200);
    await click(page, '[data-a=copy-other]'); await sleep(300);
    check('d 另一条（公开）写进剪贴板', (await page.evaluate(() => window.__copied)) === links.open);
  }
  await click(page, '[data-a=send-close]'); await sleep(1400);
  check(`${tag} 关掉送出页回到挑盒，网址没有 #`, (await G(page, 'g.phase')) === 'pick' && !(await page.evaluate(() => location.hash)));
  if (tag === 'm') {
    const blank = () => page.evaluate(() => ['to', 'text', 'from'].every((k) => !document.querySelector('.mbg-compose .' + k).value));
    await click(page, '.mbg-back'); await sleep(900); await click(page, '[data-a=pick]'); await sleep(900);
    await click(page, '[data-a=write]'); await sleep(700);
    check('m 回首页重新挑同一个盒子：信是空的', await blank());
    await page.type('.mbg-compose .text', '挑盒里写的'); await click(page, '[data-a=compose-close]'); await sleep(900);
    await click(page, '[data-a=tweak]'); await sleep(800); await click(page, '.mbg-write'); await sleep(700);
    check('m 改一改再送：是同一个盒子，信跟着走', (await page.evaluate(() => document.querySelector('.mbg-compose .text').value)) === '挑盒里写的' && (await visible(page, '.mbg-compose .resume')));
    await click(page, '[data-a=compose-close]'); await sleep(700);
    await click(page, '.mbg-home-btn'); await sleep(900); await click(page, '[data-a=fresh]'); await sleep(700);
    await page.evaluate(() => { for (const [k, r, s] of [['bell', 2, 0], ['pine', 3, 8], ['star', 4, 3]]) window.__mb.place(k, r, s); });
    await click(page, '.mbg-write'); await sleep(700);
    check('m 摆个新的：信是空的', await blank());
    await page.type('.mbg-compose .text', '新盒子的信'); await click(page, '[data-a=compose-close]'); await sleep(700);
    await page.reload({ waitUntil: 'load' }); await page.waitForFunction('window.__mb && window.__mb.ready === true && window.__gift', { timeout: 60000 }); await sleep(700);
    await click(page, '[data-a=make]'); await sleep(800); await click(page, '.mbg-write'); await sleep(700);
    check('m 刷新后接着摆同一个盒子：信续上', (await page.evaluate(() => document.querySelector('.mbg-compose .text').value)) === '新盒子的信' && (await visible(page, '.mbg-compose .resume')));
  }
  await page.browserContext().close();
}

// ================= 2. 满载盒子：编辑器里写信 → 两种链接 → 数据逐项一致 =================
const full = fullBox();
let fullLinks;
{
  const page = await open('?edit=1', DESK);
  await page.evaluate((b) => window.__mb.load(b), full);
  check('编辑器右上有「写信」', await visible(page, '.mbg-write'));
  await click(page, '.mbg-write'); await sleep(800);
  await page.type('.mbg-compose .to', TO + '多出来的字');
  await page.type('.mbg-compose .text', text80 + '这些应该被截掉');
  await page.type('.mbg-compose .from', FROM);
  const d = await G(page, 'g.draft');
  check('称呼截到 12 字、正文截到 80 字', Array.from(d.to).length === 12 && Array.from(d.text).length === 80, `${Array.from(d.to).length} / ${Array.from(d.text).length}`);
  await click(page, '[data-m=open]');
  await sleep(200);
  check('切到公开时解释跟着换', (await page.evaluate(() => document.querySelector('.mbg-compose .why').textContent)) === '公开：对方可以拆开看');
  await click(page, '[data-m=secret]');
  await click(page, '[data-a=send]');
  await page.waitForFunction('window.__gift.cover', { timeout: 60000 });
  fullLinks = await G(page, 'g.links');
  const expect = { ...full, letter: { to: TO, text: text80, from: FROM } };
  for (const [k, secret] of [['secret', true], ['open', false]]) {
    const frag = fullLinks[k].split('#')[1];
    const r = decodeBox(frag);
    check(`满载 ${k} 链接解回来与原盒逐项一致`, r.ok && same(r.box, { ...expect, secret }));
    info(`满载${secret ? '保密' : '公开'}版：# 之后 ${frag.length} 字符，整条（本机地址）${fullLinks[k].length} 字符`);
  }
  fs.writeFileSync(path.join(out, 'cover-full-3x4.jpg'), Buffer.from((await G(page, 'g.cover')).url.split(',')[1], 'base64'));
  await click(page, '[data-a=send-close]');
  await waitPhase(page, 'make'); await sleep(400);
  check('从编辑器来的，关掉送出页回编辑器，盒子没变', same((await page.evaluate(() => window.__mb.getBox())).items, full.items) && (await toolsShown(page)));
  await page.browserContext().close();
}
info(`一颗星 + 20 字信：# 之后 ${giftLinks.secret.split('#')[1].length} 字符`);

// ================= 3. 收礼：保密盒子（手机触摸画圈）、公开盒子（桌面长按） =================
const derivedFull = evaluate(full);
const expectN = new Set([...derivedFull.fired, ...derivedFull.wonderIds]).size;
async function receive(tag, vp, link, { how, isSecret, label, full: isFull }) {
  const page = await open('#' + link.split('#')[1], vp);
  await sleep(900);
  check(`${label} 打开是合盖，有卡片和提示`, (await G(page, 'g.phase')) === 'closed' && (await visible(page, '.mbg-tag .paper')) && (await visible(page, '.mbg-hint')) && !(await toolsShown(page)));
  await sleep(1500);
  await shot(page, `${tag}-08-合盖`);
  check(`${label} 没碰之前声音没解锁`, !(await page.evaluate(() => window.__mb.audio.unlocked)));
  if (how === 'circle') {
    await circle(page, 0.4, { touch: vp.hasTouch, steps: 14 });
    await sleep(300);
    const p1 = await G(page, 'g.progress');
    check(`${label} 转不满一圈松手：不开，进度留着`, (await G(page, 'g.phase')) === 'closed' && p1 > 0.3 && p1 < 0.9, p1.toFixed(2));
    await sleep(900);
    const a0 = await G(page, 'g.key.angle');
    await circle(page, 0.75, { touch: vp.hasTouch, end: false, mid: async () => { await shot(page, `${tag}-09-上发条中`); } });
    const a1 = await G(page, 'g.key.angle');
    check(`${label} 钥匙跟手（转 270 度，钥匙角度变化）`, Math.abs(Math.abs(a1 - a0) - 1.5 * Math.PI) < 0.6, ((Math.abs(a1 - a0) * 180) / Math.PI).toFixed(0) + '°');
    await sleep(150);
    check(`${label} 画圈累计满一圈后上满`, (await G(page, 'g.progress')) >= 1);
    await shot(page, `${tag}-10-上满`);
    if (vp.hasTouch) await page.touchscreen.touchEnd(); else await page.mouse.up();
  } else if (how === 'tap') {
    const a0 = await G(page, 'g.key.angle');
    for (let i = 1; i <= 3; i++) {
      const k = await G(page, '({ x: g.key.x, y: g.key.y })');
      if (vp.hasTouch) await page.touchscreen.tap(k.x, k.y); else await page.mouse.click(k.x, k.y);
      if (i === 1) {
        await sleep(90); await shot(page, `${tag}-09-点一下`); await sleep(600);
        const a1 = await G(page, 'g.key.angle');
        check(`${label} 点一下：钥匙自己转半圈、进度涨`, Math.abs(Math.abs(a1 - a0) - Math.PI) < 0.7 && (await G(page, 'g.progress')) > 0.3, `${((Math.abs(a1 - a0) * 180) / Math.PI).toFixed(0)}°，进度 ${(await G(page, 'g.progress')).toFixed(2)}`);
      } else await sleep(620);
    }
  } else {
    const k = await G(page, '({ x: g.key.x, y: g.key.y })');
    await page.mouse.move(k.x + 6, k.y + 4);
    const secs = page.evaluate(() => new Promise((r) => { let t0 = 0; const f = () => { const g = window.__gift; if (!t0 && document.querySelector('.mbg-key').classList.contains('pressing')) t0 = performance.now(); if (t0 && g.progress >= 1) r((performance.now() - t0) / 1000); else requestAnimationFrame(f); }; f(); }));
    await page.mouse.down();
    const held = await secs;
    check(`${label} 长按约 1.5 秒上满`, held > 1.2 && held < 1.9, held.toFixed(2) + ' 秒');
    await shot(page, `${tag}-10-上满`);
    await page.mouse.up();
  }
  await waitPhase(page, 'opening', 3000).catch(() => {});
  check(`${label} 松手后开盖`, (await G(page, 'g.phase')) === 'opening');
  for (const [i, at] of [[1, 0.9], [2, 1.6], [3, 2.2]]) { await page.waitForFunction(`window.__gift.clock.rt >= ${at}`, { timeout: 8000 }); await shot(page, `${tag}-11-开盖${i}`); }
  await waitPhase(page, 'playing', 15000);
  check(`${label} 这一下手势解锁了声音`, await page.evaluate(() => window.__mb.audio.unlocked));
  const b0 = await page.evaluate(() => window.__mb.app.player.beat());
  check(`${label} 从第 0 拍开始`, b0 < 4, b0.toFixed(2));
  const shown = await G(page, 'g.clock.show');
  await page.waitForFunction('window.__gift.clock.rt >= 3.4', { timeout: 8000 });
  await shot(page, `${tag}-12-前四秒的看点`);
  check(`${label} 前 4 秒有看点（当场演一处连锁或奇观）`, !!shown && shown.impact > 0, JSON.stringify(shown));
  check(`${label} 表演之后盒子与发出的一致`, same(await page.evaluate(() => window.__mb.getBox()), decodeBox(link.split('#')[1]).box));
  check(`${label} 收礼的表演不记进收礼人的图鉴`, (await page.evaluate(() => Object.keys(window.__mb.discovered().reactions).length)) === 0);
  await waitPhase(page, 'letter', 12000);
  await sleep(120); await shot(page, `${tag}-13-信揭下来`);
  await page.waitForFunction('window.__rec.allAt > 0', { timeout: 15000 });
  await shot(page, `${tag}-14-信`);
  await waitPhase(page, 'after', 30000); await sleep(450);
  const T = await page.evaluate(() => { const r = window.__rec, s = (x) => +((x - r.open) / 1000).toFixed(2); return { locked: s(r.locked), letter: s(r.letterAt), to: s(r.toAt), readable: s(r.readable), all: s(r.allAt), after: s(r.afterAt) }; });
  check(`${label} 卡片贴上时称呼已在纸上，首行 0.4 秒内出`, T.to - T.letter <= 0.05 && T.readable - T.letter <= 0.4, `称呼 +${(T.to - T.letter).toFixed(2)}，首行 +${(T.readable - T.letter).toFixed(2)}，末行 +${(T.all - T.letter).toFixed(2)}`);
  check(`${label} 开盖到信首行可读 ≤ 7.5 秒，80 字 10 秒内全部可读`, T.readable > 0 && T.readable <= 7.5 && T.all <= 10, JSON.stringify(T));
  check(`${label} 正文出齐后 1.5 秒出去向`, Math.abs(T.after - T.all - 1.5) <= 0.25, (T.after - T.all).toFixed(2));
  await shot(page, `${tag}-14-信与去向`);
  const mv = await page.evaluate(() => ({ move: window.__rec.move, frames: window.__rec.frames }));
  check(`${label} 运镜结束后镜头位移为零`, mv.frames > 100 && mv.move === 0, `${mv.frames} 帧，最大变化 ${mv.move}`);
  const fs_ = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.mbg-letter .text')).fontSize));
  check(`${label} 看信时正文字高 ≥ 14px`, fs_ >= 14, fs_.toFixed(1) + 'px');
  if (vp === PHONE) {
    const z = await page.evaluate(() => { const r = document.querySelector('.mbg-letter .sheet').getBoundingClientRect(); return { top: +(r.top / innerHeight).toFixed(3), bottom: +(r.bottom / innerHeight).toFixed(3), table: +(window.__gift.measure().tableY[0] / innerHeight).toFixed(3) }; });
    check(`${label} 信停在屏高 8% 到 44% 之间，不压转盘`, z.top >= 0.06 && z.bottom <= 0.452, JSON.stringify(z));
  }
  const overlap = await page.evaluate(() => { const a = document.querySelector('.mbg-letter .sheet').getBoundingClientRect(), b = document.querySelector('.mbg-after .row').getBoundingClientRect(); return { letterBottom: Math.round(a.bottom), letterTop: Math.round(a.top), rowTop: Math.round(b.top), l: Math.round(a.left), r: Math.round(innerWidth - a.right) }; });
  check(`${label} 信完整在屏内，按钮不挡信`, overlap.letterTop >= 0 && overlap.l >= 0 && overlap.r >= 0 && overlap.letterBottom <= overlap.rowTop, JSON.stringify(overlap));
  const openBtn = await visible(page, '.mbg-after [data-a=open]');
  check(`${label} ${isSecret ? '没有' : '有'}「拆开看看」`, openBtn === !isSecret && (await page.evaluate(() => document.querySelector('.mbg-after [data-a=open] b').textContent)) === '拆开看看');
  const main = await page.evaluate(() => document.querySelector('.mbg-after [data-a=mine]').textContent);
  check(`${label} 主按钮「回一个给${FROM}」，写明约两分钟`, main === `回一个给${FROM}约两分钟`, main);
  if (!isSecret) check(`${label} 「拆开看看」有副标题`, (await page.evaluate(() => document.querySelector('.mbg-after [data-a=open] small').textContent)) === `看${FROM}是怎么摆的，随便改不会动到原来的`);
  const line = await page.evaluate(() => document.querySelector('.mbg-after .secret').textContent);
  check(`${label} 「藏着 N 个你没试过的搭配，自己摆摆看」，能点`, /^这盒里藏着 \d+ 个你没试过的搭配，自己摆摆看$/.test(line) && (!isFull || line.includes(` ${expectN} 个`)) && (await page.evaluate(() => { const e = document.querySelector('.mbg-after .secret'), r = e.getBoundingClientRect(); return !e.disabled && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e && r.height >= 34; })), line);
  const fit = await page.evaluate(() => [...document.querySelectorAll('.mbg-after button')].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return r.left >= 4 && r.right <= innerWidth - 4 && r.bottom <= innerHeight; }));
  check(`${label} 去向都在屏内`, fit.every(Boolean), `${fit.length} 个`);
  if (isSecret) {
    check(`${label} 盘面点不到（收礼时输入全关）`, (await page.evaluate(() => window.__mb.app.mode)) === 'gift');
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
    check(`${label} 按 Ctrl+Z 盒子不变`, same((await page.evaluate(() => window.__mb.getBox())).items, decodeBox(link.split('#')[1]).box.items));
  }
  await page.waitForFunction('window.__rec.miniAt > 0', { timeout: 30000 }); await sleep(1300);
  const M = await page.evaluate(() => { const r = window.__rec, b = document.querySelector('.mbg-letter .sheet').getBoundingClientRect(), L = window.__gift.measure().lidY; return { wait: +((r.miniAt - r.letterAt) / 1000).toFixed(2), tip: r.tip, w: Math.round(b.width), h: Math.round(b.height), right: Math.round(innerWidth - b.right), top: Math.round(b.top), lidTop: L[0], lidBottom: L[1] }; });
  const chars = Array.from(decodeBox(link.split('#')[1]).box.letter.text).length;
  const want = Math.max(T.all - T.letter, chars / 8) + 3;
  check(`${label} 读完 3 秒后收小到盖子上沿一角，有一次轻提示`, Math.abs(M.wait - want) < 0.4 && M.tip && M.w < 160 && M.top >= 0 && M.right >= 0 && M.top + M.h / 2 < Math.max(0, M.lidTop) + (M.lidBottom - Math.max(0, M.lidTop)) * 0.5, `信出来后 ${M.wait} 秒（${chars} 字，应 ${want.toFixed(1)}） ${JSON.stringify(M)}`);
  await shot(page, `${tag}-15-信收小`);
  return page;
}
{
  const page = await receive('m', PHONE, giftLinks.secret, { how: 'circle', isSecret: true, label: '手机·保密·触摸画圈' });
  const hints = await page.evaluate(() => window.__rec.hints);
  check('提示跟着进度走，没有乱跳', hints.includes('转起来') && hints.includes('再转一点') && hints.includes('松手') && hints.indexOf('再转一点') < hints.lastIndexOf('松手'), hints.join(' → '));
  const at = await page.evaluate(() => { const r = document.querySelector('.mbg-letter .sheet').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await page.touchscreen.tap(...at); await sleep(900);
  const big = await page.evaluate(() => document.querySelector('.mbg-letter .sheet').getBoundingClientRect().width / innerWidth);
  check('点信放大到屏宽 92%，背景压暗', big > 0.9 && (await visible(page, '.mbg-dim')), (big * 100).toFixed(0) + '%');
  await shot(page, 'm-15-放大看信');
  await page.evaluate(() => document.querySelector('.mbg-dim').click()); await sleep(1300);
  check('再点收回成小的，镜头没动', !(await G(page, 'g.ui.reading')) && (await G(page, 'g.letter.mini')) && (await page.evaluate(() => window.__rec.move)) === 0);
  // 再听一遍
  await click(page, '[data-a=again]');
  let seen = true;
  for (let i = 0; i < 8; i++) { await sleep(200); seen = seen && (await visible(page, '.mbg-after [data-a=mine]')); }
  await waitPhase(page, 'opening', 8000);
  await waitPhase(page, 'playing', 10000);
  check('再听一遍：合上再开，从头放；去向一直在', (await page.evaluate(() => window.__mb.app.player.beat())) < 4 && seen && (await visible(page, '.mbg-after [data-a=again]')));
  await waitPhase(page, 'after', 10000); await sleep(900);
  check('再听一遍：信直接是小的', await G(page, 'g.letter.mini'));
  await shot(page, 'm-16-再听一遍');
  // 回一个：进挑盒，称呼、落款自动填好
  await click(page, '[data-a=mine]'); await sleep(1200);
  check('回一个：进挑盒', (await G(page, 'g.phase')) === 'pick');
  await click(page, '[data-a=write]'); await sleep(800);
  check('回一个：「给」填对方落款，「落款」填收件人，正文空', same(await page.evaluate(() => ['to', 'text', 'from'].map((k) => document.querySelector('.mbg-compose .' + k).value)), [FROM, '', '小满']) && !(await visible(page, '.mbg-compose .resume')));
  await shot(page, 'm-16-回一个-写信');
  await click(page, '[data-a=compose-close]'); await sleep(900); await click(page, '.mbg-back'); await sleep(900); await click(page, '[data-a=pick]'); await sleep(900); await click(page, '[data-a=write]'); await sleep(700);
  check('回首页另挑一个：不再带着回信的称呼', await page.evaluate(() => ['to', 'text', 'from'].every((k) => !document.querySelector('.mbg-compose .' + k).value)));
  await page.browserContext().close();
}
{
  // 没落款的信：主按钮「我也做一个」；点「自己摆摆看」进编辑器
  const b = decodeBox(giftLinks.secret.split('#')[1]).box;
  const page = await open('#' + encodeBox({ ...b, letter: { to: '小满', text: '想你', from: '' } }), PHONE); await sleep(900);
  for (let i = 0; i < 3; i++) { const k = await G(page, '({ x: g.key.x, y: g.key.y })'); await page.touchscreen.tap(k.x, k.y); await sleep(620); }
  await waitPhase(page, 'after', 20000); await sleep(500);
  check('没落款：主按钮「我也做一个」', (await page.evaluate(() => document.querySelector('.mbg-after [data-a=mine]').textContent)).startsWith('我也做一个'));
  await click(page, '.mbg-after .secret'); await sleep(900);
  check('点「自己摆摆看」：进自己摆，空盒', (await G(page, 'g.phase')) === 'make' && (await toolsShown(page)) && (await page.evaluate(() => window.__mb.getBox().items.length)) === 0 && !(await page.evaluate(() => location.hash)));
  await page.browserContext().close();
}
{
  // 全部都见过的人
  const known = await open('?edit=1', PHONE);
  await known.evaluate(() => { const j = window.__mb.journal; for (const id of j.REACTION_IDS) j.data.reactions[id] = '1.1'; for (const id of j.WONDER_IDS) j.data.wonders[id] = '1.1'; j.setUi('journal', true); });
  await known.goto(BASE + '?r=1#' + giftLinks.secret.split('#')[1]);
  await known.waitForFunction('window.__gift && window.__gift.phase === "closed"', { timeout: 60000 });
  const u = await G(known, 'g.unknown()');
  check('图鉴全满的人：没发现的是 0 处', u.unknown === 0 && u.total > 0, JSON.stringify(u));
  await known.browserContext().close();
}
{
  const page = await receive('d', DESK, fullLinks.open, { how: 'hold', isSecret: false, label: '桌面·公开满载·长按', full: true });
  await click(page, '[data-a=open]');
  await waitPhase(page, 'make'); await sleep(900);
  const b = await page.evaluate(() => window.__mb.getBox());
  check('拆开看看：进编辑器，东西和线都在', same(b.items, full.items) && same(b.wires, full.wires) && (await toolsShown(page)));
  check('副本信清空、恢复保密、带「改自」', same(b.letter, { to: '', text: '', from: '' }) && b.secret === true && b.remixOf === FROM, b.remixOf);
  check('界面上有「改自某某的盒子」，网址 # 已去掉', (await page.evaluate(() => document.querySelector('.mbg-remix').textContent)).includes(`改自${FROM}的盒子`) && !(await page.evaluate(() => location.hash)));
  await shot(page, 'd-16-拆开看');
  await page.evaluate(() => document.querySelector('.mbg-remix button').click());
  check('「改自」可以去掉', (await page.evaluate(() => window.__mb.getBox())).remixOf === '');
  await page.browserContext().close();
}
{
  // 手机·公开：去向三个按钮都放得下，点三下开；桌面·保密满载（数字核对）
  const p1 = await receive('m-open', PHONE, fullLinks.open, { how: 'tap', isSecret: false, label: '手机·公开满载·点三下', full: true });
  await p1.browserContext().close();
  const p2 = await receive('d-secret', DESK, fullLinks.secret, { how: 'circle', isSecret: true, label: '桌面·保密满载·鼠标画圈', full: true });
  await click(p2, '[data-a=mine]'); await sleep(1200);
  check('回一个：到挑盒，网址 # 已去掉', (await G(p2, 'g.phase')) === 'pick' && !(await p2.evaluate(() => location.hash)));
  await p2.browserContext().close();
}

// ================= 4. 异常 =================
{
  const good = giftLinks.secret.split('#')[1];
  const bytes = Buffer.from(good.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const v9 = Buffer.from(bytes); v9[0] = 9;
  const cases = {
    截断: good.slice(0, 40),
    改了一个字符: good.slice(0, 30) + (good[30] === 'A' ? 'B' : 'A') + good.slice(31),
    不是编码: '你好%%%世界',
    乱码很长: 'x'.repeat(3000),
    版本过新: v9.toString('base64url'),
    空盒子: encodeBox({ ...createBox(), letter: { to: '小满', text: '', from: '' } }),
  };
  for (const [name, frag] of Object.entries(cases)) {
    const page = await open('#' + frag, PHONE);
    await sleep(500);
    const msg = await page.evaluate(() => document.querySelector('.mbg-error p').textContent.replace(/\n/g, ''));
    check(`异常·${name}：不崩，给人话`, (await G(page, 'g.phase')) === 'error' && (await visible(page, '.mbg-error .paper')) && msg.length > 8, msg);
    if (name === '截断') await shot(page, 'm-17-链接损坏');
    if (name === '版本过新') await shot(page, 'm-18-版本过新');
    await click(page, '.mbg-error [data-a=mine]'); await sleep(1800);
    if (name === '截断') check('异常出口：自己做一个 → 挑盒', (await G(page, 'g.phase')) === 'pick' && (await visible(page, '.mbg-pick [data-a=write]')));
    await page.browserContext().close();
  }
}
{
  // 坏链接页：盒子整个在画面里、居中（连同伸出去的灯杆）
  const page = await open('#abcdefg', PHONE);
  await sleep(700);
  const b = await page.evaluate(() => {
    const w = window.__mb.world, v = w.camera.position.clone(), o = {};
    let x0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < 120; i++) for (const y of [0.4, -3]) { v.set(Math.sin((i * Math.PI) / 60) * 8.35, y, Math.cos((i * Math.PI) / 60) * 8.35); window.__gift.director.project(v, o); x0 = Math.min(x0, o.x); x1 = Math.max(x1, o.x); y1 = Math.max(y1, o.y); }
    return { x0: Math.round(x0), x1: Math.round(x1), bottom: Math.round(y1), card: Math.round(document.querySelector('.mbg-error .paper').getBoundingClientRect().top), W: innerWidth };
  });
  check('坏链接页：盒子不裁切、不被卡片压住', b.x0 > 10 && b.x1 < b.W - 10 && Math.abs((b.x0 + b.x1) / 2 - b.W / 2) < 40 && b.bottom < b.card, JSON.stringify(b));
  await page.browserContext().close();
}

// ================= 5. 自己摆：空盒、少于 3 件、草稿、撤销、载入覆盖 =================
{
  const page = await open('', PHONE);
  const reload = async () => { await page.reload({ waitUntil: 'load' }); await page.waitForFunction('window.__mb && window.__mb.ready === true && window.__gift', { timeout: 60000 }); await sleep(700); };
  const items = () => page.evaluate(() => window.__mb.getBox().items);
  await click(page, '[data-a=make]'); await sleep(900);
  check('自己摆：进编辑器', (await G(page, 'g.phase')) === 'make' && (await toolsShown(page)));
  await shot(page, 'm-19-自己摆');
  await click(page, '.mbg-write'); await sleep(200);
  check('空盒子点写信：提示先放东西', (await G(page, 'g.phase')) === 'make' && (await visible(page, '.mbg-toast')));
  await page.evaluate(() => { window.__mb.place('bell', 2, 0); window.__mb.place('pine', 3, 8); });
  await click(page, '.mbg-write'); await sleep(700);
  await page.type('.mbg-compose .text', '两样');
  await click(page, '[data-a=send]'); await sleep(300);
  check('少于 3 件按送出：先提醒', (await G(page, 'g.phase')) === 'compose' && (await page.evaluate(() => document.querySelector('.mbg-compose .warn').textContent)).includes('2 样'), await page.evaluate(() => document.querySelector('.mbg-compose .warn').textContent));
  await click(page, '[data-a=send]');
  await waitPhase(page, 'send', 5000);
  check('再按一次照样送出', true);
  await page.waitForFunction('window.__gift.cover', { timeout: 30000 }); await sleep(1600);
  await click(page, '[data-a=send-close]'); await waitPhase(page, 'make', 6000);
  await page.evaluate(() => { window.__mb.place('star', 4, 3); window.__mb.place('lamp', 5, 5); window.__mb.undo(); });
  const want = await items();
  await reload();
  check('刷新后回到首页：有「接着摆」和「摆个新的」', (await G(page, 'g.phase')) === 'home' && (await page.evaluate(() => document.querySelector('[data-a=make]').textContent)).startsWith('接着摆') && (await visible(page, '[data-a=fresh]')), await page.evaluate(() => document.querySelector('.mbg-home').innerText.replace(/\s+/g, ' ')));
  await shot(page, 'm-20-首页-有草稿');
  await click(page, '[data-a=make]'); await sleep(800);
  check('接着摆：撤销之后的样子都在', same(await items(), want) && want.length === 3, want.map((i) => i.kind).join(','));
  await click(page, '.mbg-home-btn'); await sleep(900);
  check('编辑器左上回首页，草稿还在', (await G(page, 'g.phase')) === 'home' && (await G(page, 'g.hasDraft')));
  await click(page, '[data-a=make]'); await sleep(600);
  check('回首页再接着摆：一样不少', same(await items(), want));
  await page.goBack().catch(() => {}); await sleep(900);
  check('编辑器里按后退：回首页，草稿还在', (await G(page, 'g.phase')) === 'home' && (await G(page, 'g.hasDraft')));
  await click(page, '[data-a=fresh]'); await sleep(700);
  check('摆个新的：空盒，并提示可撤销', (await items()).length === 0 && (await visible(page, '.mbg-snack')), await page.evaluate(() => document.querySelector('.mbg-snack').textContent));
  await click(page, '.mbg-snack button'); await sleep(500);
  check('撤销：原来的作品回来', same(await items(), want));
  await page.evaluate(() => window.__mb.ui('drawer')); await page.evaluate(() => window.__mb.ui('songs')); await sleep(300);
  await page.evaluate(() => document.querySelector('.mb-sheet .mb-card').click()); await sleep(500);
  check('载入现成曲子盖掉作品：出一条可撤销提示', (await visible(page, '.mbg-snack')) && !same(await items(), want), await page.evaluate(() => document.querySelector('.mbg-snack').textContent));
  await shot(page, 'm-21-已换成-撤销');
  await click(page, '.mbg-snack button'); await sleep(400);
  check('撤销：作品回来，草稿也跟着回来', same(await items(), want));
  await reload(); await click(page, '[data-a=make]'); await sleep(600);
  check('撤销后刷新，不会回到撤销前', same(await items(), want));
  await click(page, '.mbg-home-btn'); await sleep(700);
  await click(page, '[data-a=pick]'); await sleep(900); await click(page, '[data-a=tweak]'); await sleep(700);
  check('挑盒里「改一改再送」盖掉草稿：也有可撤销提示', (await G(page, 'g.phase')) === 'make' && (await visible(page, '.mbg-snack')), await page.evaluate(() => document.querySelector('.mbg-snack').textContent));
  await click(page, '.mbg-snack button'); await sleep(400);
  check('撤销：草稿回来', same(await items(), want));
  await click(page, '.mbg-write'); await sleep(600);
  check('信的草稿也在', (await page.evaluate(() => document.querySelector('.mbg-compose .text').value)) === '两样');
  await page.browserContext().close();
}
check('全程页面无报错', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} 项失败 / 共 ${results.filter((r) => !r.startsWith('INFO')).length} 项` : `\n全部通过（${results.filter((r) => r.startsWith('PASS')).length} 项）`);
process.exit(failed ? 1 : 0);
