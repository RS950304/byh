// 人格线走查：node src/v2/shots/p2-persona/persona.mjs [--phone] [--skip-soft]
//   做：拧满一首放完 → 小签 → 卡片（离线先出，模型到了淡入）→「怎么算的」→ 收起；复制链接盖戳、存盘不盖；示范盒原样放完 = 「再动一动它」。
//   收：带戳 + 信的链接，听完一首 → 落款下一行 → 点开；老链接（没戳）本地现算；戳和本地不一致时按戳。
//   截图、卡片 PNG、report*.json 都在本目录。需要 dev 服务（5210）和转发服务（npm run wish，5290）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
import { personaOf } from '../../persona/classify.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const phone = process.argv.includes('--phone');
const skipSoft = process.argv.includes('--skip-soft');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const T = phone ? 'phone_' : 'desktop_';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = 'http://127.0.0.1:5210/v2.html';

// —— 测试盒子：示范盒 + 三盏灯 + 一只狐狸（够格）；示范盒原样（不够格） ——
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box;
const warmBox = { ...demo, speed: 2, props: [...demo.props, { kind: 'lamp', step: 5, rq: 110, yaw: 0 }, { kind: 'lamp', step: 13, rq: 100, yaw: 0 }, { kind: 'lamp', step: 21, rq: 120, yaw: 0 }, { kind: 'guest', step: 5, rq: 118, yaw: 0 }] };
const WARM = encodeBox3(warmBox);
const warmCls = personaOf(decodeBox3(WARM).box).cls;
const letter = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的盒子。', from: '阿树' };
const STAMPED = encodeBox3({ ...decodeBox3(WARM).box, letter, persona: { v: 1, index: warmCls.index } });
const OLD = encodeBox3({ ...decodeBox3(WARM).box, letter });                       // 老链接：没有戳
const OTHER = encodeBox3({ ...decodeBox3(WARM).box, letter, persona: { v: 1, index: (warmCls.index + 9) % 32 } });   // 戳上的型 ≠ 本地（模拟以后调过门槛）

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
await browser.defaultBrowserContext().overridePermissions('http://127.0.0.1:5210', ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const report = { phone, warm: { code: warmCls.code, len: WARM.length } };
const allErrs = [];
async function open(url) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text().slice(0, 300)); });
  page.on('dialog', (d) => d.dismiss());
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  await page.addStyleTag({ content: '#hint,#toast{display:none!important}' });
  await page.evaluate(() => { window.__howtoAt = null; window.__v2.bus.on('howto:auto', () => { window.__howtoAt = performance.now(); }); window.__v2.bus.on('song:over', () => { window.__overAt = performance.now(); }); });
  allErrs.push(errs);
  return { page, errs };
}
const fpsOver = (page, ms) => page.evaluate((ms) => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }), ms);
const shot = (page, name) => page.screenshot({ path: path.join(HERE, `${T}${name}.jpg`), type: 'jpeg', quality: 88 });
async function tapEl(page, sel) {
  const b = await page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  if (phone) await page.touchscreen.tap(b.x, b.y); else await page.mouse.click(b.x, b.y);
}
async function playFull(page) {
  const t0 = Date.now();
  await page.evaluate(() => { window.__songOver = null; window.__v2.bus.on('song:over', (e) => { window.__songOver = e; }); window.__v2.autoWind(); });
  await page.waitForFunction(() => window.__songOver, { timeout: 240000, polling: 500 });
  await sleep(600);
  return Math.round((Date.now() - t0) / 100) / 10;
}
async function saveCardPng(page, file) {
  const data = await page.evaluate(async () => { const img = [...document.querySelectorAll('#pz-card .pz-imgs img')].pop(); const b = await (await fetch(img.src)).blob(); return await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); });
  fs.writeFileSync(path.join(HERE, file), Buffer.from(data.split(',')[1], 'base64'));
}

// ———————————————————————— 做 ————————————————————————
{
  const { page, errs } = await open(`${BASE}?edit&q=${phone ? 'low' : 'high'}`);
  await page.evaluate((c) => window.__v2.applyCode(c), WARM);
  const store0 = await page.evaluate(() => window.__v2.encode());
  report.make = { storeNoStamp: decodeBox3(store0).box.persona === null };
  await page.evaluate(() => window.__v2.resetPerf());
  const fpsPromise = (async () => { await sleep(4000); return fpsOver(page, 4000); })();
  const songSec = playFull(page);
  report.make.playFps = await fpsPromise;
  report.make.songSec = await songSec;
  const st = await page.evaluate(() => window.__v2.persona.state);
  report.make.afterSong = st;
  await shot(page, '1_放完_小签');
  // 点小签 → 卡片
  report.make.howtoBeforeClick = await page.evaluate(() => window.__v2.howto.isOpen);
  const tClick = Date.now();
  await tapEl(page, '#pz-tag');
  await page.waitForFunction(() => window.__v2.persona.state.open, { timeout: 8000 });
  report.make.offlineShownMs = Date.now() - tClick;
  let model = true;
  try { await page.waitForFunction(() => window.__v2.persona.state.source === 'model', { timeout: 10000, polling: 100 }); } catch (e) { model = false; }
  report.make.modelMs = model ? Date.now() - tClick : null;
  await sleep(1300);
  report.make.card = await page.evaluate(() => window.__v2.persona.state);
  await shot(page, '2_卡片');
  await saveCardPng(page, `${T}card.png`);
  report.make.cardFps = await fpsOver(page, 3000);
  await tapEl(page, '#pz-card button:nth-of-type(1)');   // 怎么算的
  await sleep(300);
  await shot(page, '3_怎么算的');
  await page.evaluate(() => document.querySelector('#pz-how button').click());
  report.make.howtoWhileCard = await page.evaluate(() => ({ open: window.__v2.howto.isOpen, auto: window.__howtoAt }));
  await sleep(6000);                                     // 卡开着多等一会儿：「怎么玩」不能这时弹
  report.make.howtoWhileCardLong = await page.evaluate(() => ({ open: window.__v2.howto.isOpen, auto: window.__howtoAt }));
  const closeAt = await page.evaluate(() => performance.now());
  await tapEl(page, '#pz-card button:nth-of-type(2)');   // 收起
  await sleep(600);
  report.make.closed = await page.evaluate(() => ({ open: window.__v2.persona.state.open, tag: window.__v2.persona.state.tag }));
  await page.waitForFunction(() => window.__howtoAt, { timeout: 20000, polling: 100 }).catch(() => {});
  report.make.howtoAfterCloseMs = await page.evaluate((c) => (window.__howtoAt ? Math.round(window.__howtoAt - c) : null), closeAt);
  await sleep(400);
  await shot(page, '3b_收起后怎么玩');
  await page.evaluate(() => window.__v2.howto.close());
  // 离线卡（转发服务不通时的样子）：拦掉 /api/wish，清本机缓存，再开一次
  await page.evaluate(() => { const f = window.fetch; window.fetch = (u, o) => (String(u).includes('/api/wish') ? Promise.reject(new Error('offline')) : f(u, o)); for (const k of Object.keys(localStorage)) if (k.startsWith('mb.persona.wish.')) localStorage.removeItem(k); });
  await page.evaluate(() => window.__v2.persona.openCard());
  await sleep(1500);
  report.make.offlineCard = await page.evaluate(() => window.__v2.persona.state);
  await saveCardPng(page, `${T}card_offline.png`);
  await page.evaluate(() => window.__v2.persona.closeCard());
  // 复制链接：盖戳；存盘仍不盖
  const url = await page.evaluate(() => window.__v2.copyLink());
  const code = url.split('#')[1];
  const d = decodeBox3(code);
  report.make.copyLink = { len: code.length, plainLen: store0.length, stamp: d.box.persona, wantIndex: (await page.evaluate(() => window.__v2.persona.state.code)) };
  report.make.copyLink.ok = !!d.box.persona && d.box.persona.index === warmCls.index && d.box.persona.v === 1;
  report.make.storeStillNoStamp = (await page.evaluate(() => window.__v2.encode())) === store0;
  report.make.idleFps = await fpsOver(page, 3000);
  // 不够格：示范盒原样放完一首 → 一句软话，不出卡
  if (!skipSoft) {
    await page.evaluate(() => window.__v2.paintDemo());
    report.make.demoStamp = await page.evaluate(() => { const v = window.__v2; return v.persona.stampFor(v.decode(v.encode()).box); });
    await playFull(page);
    report.make.demoAfterSong = await page.evaluate(() => window.__v2.persona.state);
    await page.evaluate(() => window.__v2.howto && window.__v2.howto.close());   // 新手第一首放完会弹「怎么玩」，先收掉再截
    await sleep(300);
    await shot(page, '4_不够格');
  }
  report.make.errs = errs;
  await page.close();
}

// —— 新手第一首放完、不点小签：「怎么玩」至少等小签露面 8 秒 ——
{
  const { page, errs } = await open(`${BASE}?edit&q=low`);
  await page.evaluate((c) => window.__v2.applyCode(c), WARM);
  await playFull(page);
  await page.waitForFunction(() => window.__howtoAt, { timeout: 30000, polling: 100 }).catch(() => {});
  report.tagWait = await page.evaluate(() => ({ tag: window.__v2.persona.state.tag, howtoAfterSongOverMs: window.__howtoAt ? Math.round(window.__howtoAt - window.__overAt) : null }));
  await sleep(400);
  await shot(page, '4b_不点小签_怎么玩');
  report.tagWait.errs = errs;
  await page.close();
}

// ———————————————————————— 收 ————————————————————————
{
  const { page, errs } = await open(`${BASE}?q=${phone ? 'low' : 'high'}#${STAMPED}`);
  report.recv = { appState: await page.evaluate(() => window.__v2.appState), roundTrip: (await page.evaluate(() => window.__v2.encode())) === STAMPED };
  await sleep(1500);
  await shot(page, '5_收礼_开头');
  report.recv.songSec = await playFull(page);
  await sleep(1200);
  report.recv.line = await page.evaluate(() => window.__v2.persona.state.recvLine);
  await shot(page, '6_收礼_一行');
  await tapEl(page, '#letter .lt-persona');
  await sleep(500);
  report.recv.open = await page.evaluate(() => document.querySelector('#letter .lt-persona').classList.contains('open'));
  await shot(page, '7_收礼_展开');
  report.recv.roundTripAfter = (await page.evaluate(() => window.__v2.encode())) === STAMPED;
  report.recv.errs = errs;
  await page.close();
}
// 老链接（没戳）：本地现算；戳和本地不一致：按戳
for (const [name, code] of [['old', OLD], ['other', OTHER]]) {
  const { page, errs } = await open(`${BASE}?q=low#${code}`);
  await page.evaluate(() => window.__v2.persona.showReceiveLine());
  report[name] = { line: await page.evaluate(() => window.__v2.persona.state.recvLine), roundTrip: (await page.evaluate(() => window.__v2.encode())) === code, errs };
  await page.close();
}

const types = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/v2/persona/types.json'), 'utf8')).types;
report.checks = {
  tagAfterFullWind: report.make.afterSong.tag === '这只盒子像你',
  modelReplaced: report.make.card.source === 'model',
  offlineFallback: report.make.offlineCard.source === 'offline' && report.make.offlineCard.open,
  copyLinkStamped: report.make.copyLink.ok,
  storeUnstamped: report.make.storeNoStamp && report.make.storeStillNoStamp,
  softWhenDemo: skipSoft || (report.make.demoAfterSong.tag === '再动一动它，它才会像你' && report.make.demoStamp === null),
  recvLineStamped: !!report.recv.line && report.recv.line.includes(types[warmCls.index].name),
  recvRoundTrip: report.recv.roundTrip && report.recv.roundTripAfter,
  oldLinkLocal: !!report.old.line && report.old.line.includes(types[warmCls.index].name) && report.old.roundTrip,
  stampWins: !!report.other.line && report.other.line.includes(types[(warmCls.index + 9) % 32].name),
  howtoWaitsForCard: report.make.howtoBeforeClick === false && !report.make.howtoWhileCard.open && !report.make.howtoWhileCardLong.open && !report.make.howtoWhileCardLong.auto,
  howtoAfterClose: report.make.howtoAfterCloseMs != null && report.make.howtoAfterCloseMs >= 3000,
  howtoAfterTag8s: report.tagWait.tag === '这只盒子像你' && report.tagWait.howtoAfterSongOverMs != null && report.tagWait.howtoAfterSongOverMs >= 8000,
  noErrors: allErrs.every((e) => e.length === 0),
};
fs.writeFileSync(path.join(HERE, `report_${phone ? 'phone' : 'desktop'}.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.checks, null, 1));
console.log('fps', { play: report.make.playFps, card: report.make.cardFps, idle: report.make.idleFps }, 'song', report.make.songSec, 's', 'model', report.make.modelMs, 'ms', 'offline', report.make.offlineShownMs, 'ms');
console.log('howto', { afterClose: report.make.howtoAfterCloseMs, afterTag: report.tagWait.howtoAfterSongOverMs });
console.log('errors', allErrs.flat());
await browser.close();
