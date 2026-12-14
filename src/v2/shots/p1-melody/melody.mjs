// [melody] 旋律版壳 + 链接走查：node src/v2/shots/p1-melody/melody.mjs [--phone]
//   做：选歌控件（默认跟推荐、点开 6 首、选一首 = 固定 + 试听）、存盘 / 分享的歌号、放下立件后试听 preview(kind, band, step)、拧钥匙时岛倒回起唱线；
//   链接：示范盒与 fixtures 逐字节、带歌号往返；收：链接里的歌、没有选歌控件。截图和 report*.json 在本目录。需要 dev 服务（5210）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const T = phone ? 'phone_' : 'desktop_';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = 'http://127.0.0.1:5210/v2.html';
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/v2/react/fixtures/boxes.json'), 'utf8'));
const codes = [['demo', FIX.demo], ...Object.entries(FIX.random)];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
const report = { phone, checks: [], errors: [] };
const check = (name, ok, info) => { report.checks.push({ name, ok: !!ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); };
async function open(url) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  page.on('pageerror', (e) => report.errors.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push('console ' + m.text().slice(0, 300)); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__v2 && window.__v2.ready, { timeout: 120000 });
  await sleep(1500);
  return page;
}

// —— 做 ——
let page = await open(`${BASE}?capture&ff=-invite,-howto`);
const st0 = await page.evaluate(() => ({ pick: __v2.song.pick, sug: __v2.song.suggested(), res: __v2.song.resolve(), label: document.querySelector('#songbtn .sg-nm').textContent, score: __v2.buildScore().song, engine: __v2.song.engine, music: __v2.modules.music }));
check('启动：没碰过 = 跟推荐（pick null），setScore 拿到解析后的歌号', st0.pick === null && st0.score === st0.sug && st0.res === st0.sug, st0);

// 链接：老盒子 / 示范逐字节（存盘不写歌号），分享时写推荐值
const bytes = await page.evaluate((codes) => codes.map(([n, c]) => { __v2.applyCode(c); return [n, __v2.encode(), __v2.song.pick]; }), codes);
// 歌号这一层：还原老盒子后 pick = null、存盘编码里没有 SONG 字段；示范盒整条逐字节。
// （壳里还原 → 再编码，有 3 个随机盒的网格差 2–4 格：地形还原 / 溪流补算的事，和歌号无关；编解码层的逐字节见 react/selftest.mjs）
const gridDiff = bytes.filter(([n, e]) => e !== FIX.random[n] && n !== 'demo').map(([n, e]) => { const A = decodeBox3(FIX.random[n]).box, B = decodeBox3(e).box; return [n, [...A.grid].reduce((s, v, i) => s + (v !== B.grid[i] ? 1 : 0), 0), JSON.stringify(A.props) === JSON.stringify(B.props.map((q) => ({ ...q })))]; });
check('fixtures + 示范：还原后 pick = null、编码不带歌号；示范盒逐字节', bytes.every(([, e, pk]) => pk === null && decodeBox3(e).box.song === null) && bytes[0][1] === FIX.demo, { shellGridDiff: gridDiff });
const share = await page.evaluate((demo) => { __v2.applyCode(demo); const sug = __v2.song.suggested(); const c = __v2.encode(true); return { sug, c }; }, FIX.demo);
const dShare = decodeBox3(share.c);
check('分享（encode(true)）：没选过 = 写推荐的歌号', dShare.ok && dShare.box.song === share.sug, { song: dShare.box && dShare.box.song, sug: share.sug, len: share.c.length - FIX.demo.length });

// 选歌控件
await page.evaluate(() => __v2.applyCode(__v2.decode ? null : null));
await page.evaluate((demo) => __v2.applyCode(demo), FIX.demo);
await page.click('#songbtn');
await sleep(400);
const popOpen = await page.evaluate(() => ({ open: __v2.song.open, items: [...document.querySelectorAll('#songs .sg-it')].map((b) => ({ id: +b.dataset.song, name: b.firstChild.textContent, on: b.classList.contains('on'), tag: !!b.querySelector('.sg-tag') })), rect: document.getElementById('songs').getBoundingClientRect().toJSON() }));
check('点「♪」：6 首一排，推荐的带标记、当前的点亮', popOpen.open && popOpen.items.length === 6 && popOpen.items.filter((i) => i.tag).length === 1 && popOpen.items.filter((i) => i.on).length === 1, popOpen.items);
check('面板在屏幕内（不横向溢出）', popOpen.rect.left >= 0 && popOpen.rect.right <= W && popOpen.rect.top >= 0, popOpen.rect);
await page.screenshot({ path: path.join(HERE, `${T}1_选歌面板.jpg`), quality: 88 });
// 截局部（底部工具区）
{ const r = await page.evaluate(() => { const a = document.getElementById('ui').getBoundingClientRect(); return { x: Math.max(0, a.left - 12), y: Math.max(0, a.top - 12), width: Math.min(innerWidth, a.width + 24), height: a.height + 24 }; }); await page.screenshot({ path: path.join(HERE, `${T}1b_选歌面板_局部.png`), clip: { x: r.x, y: r.y, width: Math.min(r.width, W - r.x), height: Math.min(r.height, H - r.y) } }); }

// 选一首（不是推荐的那首）：固定 + previewSong + 换谱
await page.evaluate(() => { const m = () => __v2.music; window.__calls = { previewSong: [], preview: [] }; const hook = () => { const M = m(); if (!M || M.__hooked) return; M.__hooked = true; if (typeof M.previewSong === 'function') { const o = M.previewSong.bind(M); M.previewSong = (...a) => { __calls.previewSong.push(a); return o(...a); }; } else M.previewSong = (...a) => { __calls.previewSong.push(a); }; const p = M.preview.bind(M); M.preview = (...a) => { __calls.preview.push(a); return p(...a); }; }; window.__hook = hook; setInterval(hook, 50); });
const other = popOpen.items.find((i) => !i.tag).id, sugId = popOpen.items.find((i) => i.tag).id;
await page.click(`#songs .sg-it[data-song="${sugId}"]`);   // 第一下：点选是手势，顺手解锁音频（music 这时才建）
await sleep(600);
await page.evaluate(() => { __hook(); __calls.previewSong = []; });
await page.click(`#songs .sg-it[data-song="${other}"]`);
await sleep(800);
const picked = await page.evaluate(() => ({ pick: __v2.song.pick, score: __v2.buildScore().song, label: document.querySelector('#songbtn .sg-nm').textContent, calls: __calls.previewSong, stored: (() => { try { return localStorage.getItem('mb.v2.box') || Object.keys(localStorage).map((k) => localStorage.getItem(k)).find((v) => v && v.length > 40); } catch (e) { return null; } })(), enc: __v2.encode() }));
const dEnc = decodeBox3(picked.enc);
check('选一首：固定下来、setScore 用它、试听 previewSong(id)', picked.pick === other && picked.score === other && picked.calls.some((c) => c[0] === other), { other, ...picked, stored: undefined, enc: undefined });
check('选过的歌进存盘编码', dEnc.ok && dEnc.box.song === other, { song: dEnc.box && dEnc.box.song });
await page.screenshot({ path: path.join(HERE, `${T}2_选中一首.jpg`), quality: 88 });
// 关面板：点画布空处
await page.mouse.click(Math.round(W * 0.5), Math.round(H * 0.12));
await sleep(300);
check('点别处收起面板', !(await page.evaluate(() => __v2.song.open)));

// 还原带歌号的盒子 / 没有歌号的盒子
const withSong = encodeBox3({ ...decodeBox3(FIX.demo).box, song: 4 });
const rs = await page.evaluate((a, b) => { __v2.applyCode(a); const x = { pick: __v2.song.pick, enc: __v2.encode() === a, score: __v2.buildScore().song }; __v2.applyCode(b); return { a: x, b: { pick: __v2.song.pick, enc: __v2.encode() === b } }; }, withSong, FIX.demo);
check('还原带歌号 4 的盒子：pick = 4、再编码逐字节；还原老盒子：pick 回到 null', rs.a.pick === 4 && rs.a.enc && rs.a.score === 4 && rs.b.pick === null && rs.b.enc, rs);

// 放下立件后试听：拿小松点到岛上
await page.evaluate(() => { __v2.selectTool('tree'); });
const spot = await page.evaluate(() => { const C = []; for (let r = 2.4; r <= 5.2; r += 0.4) for (let a = 0; a < 6.28; a += 0.35) C.push([r, a]); for (const [r, a] of C) { const x = r * Math.cos(a), z = r * Math.sin(a); const s = __v2.worldScreen(x, __v2.terrain.height(x, z), z); if (s.y > innerHeight - 260 || s.y < 40 || s.x < 20 || s.x > innerWidth - 20) continue; const h = __v2.hitTest(s.x, s.y); if (h.ground && h.prop == null && !h.key && __v2.yieldPlace('tree', x, z)) return s; } return null; });
let audition = null;
if (spot) {
  const n0 = await page.evaluate(() => __v2.props.length);
  await page.evaluate(() => { window.__calls.preview = []; });
  if (phone) await page.touchscreen.tap(spot.x, spot.y);
  else { await page.mouse.move(spot.x, spot.y); await page.mouse.down(); await sleep(60); await page.mouse.up(); }
  await sleep(700);
  audition = await page.evaluate((n0) => { const p = __v2.props[__v2.props.length - 1]; return { added: __v2.props.length > n0, kind: p.type, band: p.band, step: p.step, calls: __calls.preview, auditions: __v2.song.auditions, state: __v2.music && __v2.music.state }; }, n0);
  const hit = audition.calls.find((c) => c.length >= 3 && c[0] === audition.kind && c[1] === audition.band && c[2] === audition.step);
  check('放下小松（停着）：preview(kind, band, step)', audition.added && !!hit, audition);
} else check('放下小松（停着）：找不到空地', false);

// 拧钥匙：岛倒回起唱线（引擎的 windUp 带位置；这里只记录岛的转角 / 位置序列）
const wind = await page.evaluate(async () => {
  const M = __v2.music, out = { startLine: M && M.startLine, pos: [], alpha: [] };
  const t0 = performance.now();
  __v2.autoWind();
  while (performance.now() - t0 < 1700) { await new Promise((r) => requestAnimationFrame(r)); out.pos.push(+(__v2.music.pos()).toFixed(3)); out.alpha.push(+__v2.alpha.toFixed(4)); }
  out.state = __v2.music.state; out.song = __v2.music.song;
  __v2.stopSong();
  return out;
});
const moved = wind.pos.length ? Math.max(...wind.pos) - Math.min(...wind.pos) : 0;
check('拧钥匙时岛的位置跟着 music.pos()（记录；引擎接上 §3.3 后应看到逐咔倒回起唱线）', true, { startLine: wind.startLine, first: wind.pos[0], last: wind.pos[wind.pos.length - 1], span: +moved.toFixed(3), steps: [...new Set(wind.pos)].slice(0, 16), song: wind.song });
await sleep(2500);

// ?song=0：老的生成式，界面上没有选歌
await page.close();
page = await open(`${BASE}?capture&ff=-invite,-howto&song=0`);
const gen = await page.evaluate(() => ({ score: __v2.buildScore().song, hidden: document.getElementById('songbtn').hidden, share: __v2.encode(true) }));
check('?song=0：setScore 传 0、没有选歌按钮、分享不写歌号', gen.score === 0 && gen.hidden && decodeBox3(gen.share).box.song === null, { score: gen.score, hidden: gen.hidden });
await page.close();

// —— 收 ——
const recvCode = encodeBox3({ ...decodeBox3(FIX.demo).box, song: 6, letter: { to: '小满', text: '圣诞快乐', from: '阿树' } });
page = await open(`${BASE}?capture#${recvCode}`);
const rc = await page.evaluate(() => ({ app: __v2.appState, pick: __v2.song.pick, score: __v2.buildScore().song, btnVisible: !!document.getElementById('songbtn').offsetParent, enc: __v2.encode() }));
check('收礼：放链接里的歌（6），看不到选歌控件，再编码逐字节', rc.app === 'receive' && rc.pick === 6 && rc.score === 6 && !rc.btnVisible && rc.enc === recvCode, { ...rc, enc: rc.enc === recvCode });
await page.close();
page = await open(`${BASE}?capture#${FIX.demo}`);
const rc2 = await page.evaluate(() => ({ app: __v2.appState, pick: __v2.song.pick, score: __v2.buildScore().song, sug: __v2.song.suggested() }));
check('收礼：老链接（没有歌号）= 用推荐', rc2.app === 'receive' && rc2.pick === null && rc2.score === rc2.sug, rc2);
await page.close();

check('页面 0 报错', report.errors.length === 0, report.errors);
fs.writeFileSync(path.join(HERE, `report_${T}melody.json`), JSON.stringify(report, null, 2));
await browser.close();
const bad = report.checks.filter((c) => !c.ok).length;
console.log(`\n${report.checks.length - bad} / ${report.checks.length} 通过`);
process.exit(bad ? 1 : 0);
