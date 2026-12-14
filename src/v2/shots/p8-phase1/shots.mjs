// [fb·p1] 第一期快改：前后对比截图。node src/v2/shots/p8-phase1/shots.mjs [--phone] [--tag before|after]
//   01 首屏工具栏 · 02 更多 · 03 选歌卡（转速）· 04 清空 + 撤销提示 · 05 放歌中（■ 停下 / 回到布置）· 06 写信页 · 07 收礼放完（无人格行）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box;
// 和 p3-ritual 走查同一只「暖」盒子：够格出人格（以前收礼页会出「送你这只盒子的人是」那一行）
const warm = encodeBox3({ ...demo, speed: 1, props: [...demo.props, { kind: 'lamp', step: 5, rq: 110, yaw: 0 }, { kind: 'lamp', step: 13, rq: 100, yaw: 0 }, { kind: 'lamp', step: 21, rq: 120, yaw: 0 }, { kind: 'guest', step: 5, rq: 118, yaw: 0 }] });
// 老礼物链接：带信 + 人格戳（12-05 之前送出去的样子）
const oldStamped = encodeBox3({ ...decodeBox3(warm).box, letter: { to: '小满', text: '圣诞快乐', from: '阿树' }, persona: { v: 1, index: 3 }, song: 2 });
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const tag = (process.argv.find((a) => a.startsWith('--tag=')) || '--tag=after').slice(6);
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const snap = (page, n, clip) => page.screenshot({ path: path.join(HERE, `${D}_${n}_${tag}.jpg`), type: 'jpeg', quality: 86, ...(clip ? { clip } : {}) });
const rect = (page, s) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const q = e.getBoundingClientRect(); return { x: Math.round(q.left), y: Math.round(q.top), w: Math.round(q.width), h: Math.round(q.height), vis: getComputedStyle(e).display !== 'none' && q.width > 0 }; }, s);
const out = { tag, phone };
const b = await launch(W, H);
await b.defaultBrowserContext().overridePermissions('http://127.0.0.1:5210', ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const { page, errs } = await open(b, BASE + '?capture', { phone, W, H });
await frames(page, 30); await sleep(2500);
out.programs0 = await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length);
await page.evaluate(() => { const o = document.getElementById('invite'); if (o) o.classList.remove('on'); document.body.classList.remove('inviting'); });
await snap(page, '01_工具栏');
out.common = await rect(page, '.pnl-common');
out.music = await rect(page, '.pnl-music');
out.clearBtn = await rect(page, '.pnl-common [data-act="clear"]');
// 02 更多
await page.click('#morebtn'); await sleep(450);
await snap(page, '02_更多');
out.moreItems = await page.evaluate(() => [...document.querySelectorAll('#more .mi')].filter((m) => !m.hidden).map((m) => m.textContent.trim()));
await page.click('#morebtn'); await sleep(300);
// 03 选歌卡
await page.click('#songbtn'); await sleep(600);
await snap(page, '03_选歌卡');
const hasSpd = await page.$('#songs [data-speed="2"]');
if (hasSpd) {
  await page.click('#songs [data-speed="2"]'); await sleep(500);
  await snap(page, '03b_选歌卡_转速快');
  out.speedAfter = await page.evaluate(() => ({ title: document.querySelector('#songbtn').textContent.trim(), enc: window.__v2.decode(window.__v2.encode()).box.speed }));
}
await page.keyboard.press('Escape'); await sleep(400);
if (hasSpd) { await sleep(300); await snap(page, '03c_歌名带转速'); await page.click('#songbtn'); await sleep(400); await page.click('#songs [data-speed="1"]'); await sleep(200); await page.keyboard.press('Escape'); await sleep(300); }
// 05 放歌中
await page.evaluate(() => window.__v2.autoWind());
await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 30000 });
await sleep(1800);
await snap(page, '05_放歌中');
// 整首取景：开头 / 中段（第 2 圈）/ 收尾（第 4 圈）都应整只罩子在画面里（相机距离不变 = 没有首演推近）
const camAt = () => page.evaluate(() => ({ dist: +window.__v2.cam.dist.toFixed(2), goal: +window.__v2.camGoal.dist.toFixed(2) }));
out.frame = { p1_8: await camAt() };
await page.waitForFunction(() => window.__v2.eventLog.some((e) => e.type === 'lap' && e.lap === 1), { timeout: 60000 }); await sleep(1500);
await snap(page, '05m_放歌中段'); out.frame.mid = await camAt();
await page.waitForFunction(() => window.__v2.eventLog.some((e) => e.type === 'lap' && e.lap === 3), { timeout: 90000 }); await sleep(3000);
await snap(page, '05e_放歌收尾'); out.frame.end = await camAt();
const mr = await rect(page, '.pnl-music');
await snap(page, '05b_放歌中_音乐区', { x: Math.max(0, mr.x - 12), y: Math.max(0, mr.y - 12), width: Math.min(W - Math.max(0, mr.x - 12), mr.w + 24), height: mr.h + 24 });
out.playing = { music: mr, back: await rect(page, '.pnl-music [data-act="back"]'), stopLabel: await page.evaluate(() => { const l = document.querySelector('#playbtn .pl-lb'); return l ? getComputedStyle(l).opacity + ' ' + l.textContent : null; }) };
const back = await page.$('.pnl-music [data-act="back"]');
if (back) { await back.click(); await sleep(1600); out.afterBack = await page.evaluate(() => ({ app: window.__v2.appState, music: window.__v2.music.state, performing: document.body.classList.contains('performing') })); }
else { await page.click('#playbtn'); await sleep(1600); }
await snap(page, '05c_停下后');
// 04 清空 + 撤销（放在放歌之后：清空再撤销 = 反应全部「重新发现」，下一次放歌会有首演推近镜头，不是这里要看的）
const nBefore = await page.evaluate(() => window.__v2.props.filter((p) => !p.dying).length);
const clr = await page.$('.pnl-common > [data-act="clear"]');
if (clr) {
  await page.evaluate(() => document.body.classList.remove('capture'));   // capture 模式藏了提示条
  await clr.click(); await sleep(700);
  await snap(page, '04_清空提示');
  const nAfter = await page.evaluate(() => window.__v2.props.filter((p) => !p.dying).length);
  const tb = await page.evaluate(() => { const t = document.querySelector('#toast'); return { text: t.textContent, on: t.classList.contains('on'), btn: !!t.querySelector('button') }; });
  await page.click('#toast button'); await sleep(900);
  await page.evaluate(() => document.body.classList.add('capture'));
  out.clear = { nBefore, nAfter, toast: tb, nUndo: await page.evaluate(() => window.__v2.props.filter((p) => !p.dying).length) };
}
// 06 写信页（换成够格出人格的「暖」盒子）
await page.evaluate((c) => window.__v2.applyCode(c), warm); await frames(page, 10); await sleep(1200);
await page.click('[data-act="seal"]'); await sleep(800);
await page.evaluate(() => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, '小雨'); put(tx, '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。'); put(fr, '阿森'); });
await sleep(300);
await snap(page, '06_写信页');
const ar = await rect(page, '#rt-write .rt-acts'), nr = await rect(page, '#rt-write .rt-note');
await snap(page, '06b_按钮与说明', { x: 0, y: Math.max(0, ar.y - 16), width: W, height: Math.min(H - Math.max(0, ar.y - 16), nr.y + nr.h - ar.y + 32) });
out.write = { acts: ar, note: nr, main: await rect(page, '#rt-write .rt-btn.main'), later: await page.evaluate(() => [...document.querySelectorAll('#rt-write .rt-btn')].map((x) => x.textContent.trim())),
  noteLines: await page.evaluate(() => { const n = document.querySelector('#rt-write .rt-note'); const r = document.createRange(); r.selectNodeContents(n); return Math.round(n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).lineHeight)); }) };
// 封存 → 链接
await page.evaluate(() => document.querySelector('#rt-write .rt-btn.main').click());
await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => { try { window.__v2.persona.closeCard(); } catch (e) { /* */ } });
await sleep(600);
out.sealedTitle = await page.evaluate(() => document.title);
const code = await page.evaluate(() => window.__v2.ritual.sealed.code);
out.sealedPersona = await page.evaluate((c) => window.__v2.decode(c).box.persona, code);
out.sealedLen = code.length;
const copied = await page.evaluate(async () => { await window.__v2.ritual.copy(); try { return await navigator.clipboard.readText(); } catch (e) { return 'ERR ' + e.message; } });
out.copied = copied;
await snap(page, '06c_封好');
await page.close();
// 07 收礼：放完（人格行不应出现）
{
  const { page: p2, errs: e2 } = await open(b, BASE + '?capture#' + code, { phone, W, H });
  await sleep(1500);
  out.recvTitle = await p2.evaluate(() => document.title);
  await p2.evaluate(() => { const v = window.__v2; v.bus.emit('song:over', { why: 'end' }); });
  await sleep(1200);
  out.recvLine = await p2.evaluate(() => window.__v2.persona.state.recvLine);
  out.recvSig = await p2.evaluate(() => window.__v2.ritual.recvSigName ?? null);
  out.recvErrs = e2.slice(0, 5);
  await p2.close();
}
// 08 老链接（带人格戳）照样能开，蜡印按戳
{
  const { page: p3, errs: e3 } = await open(b, BASE + '?capture#' + oldStamped, { phone, W, H });
  await sleep(1200);
  out.oldLink = await p3.evaluate(() => ({ state: window.__v2.ritual.state, sig: window.__v2.ritual.recvSigName, title: document.title, persona: window.__v2.decode(window.__v2.encode()).box.persona }));
  await p3.evaluate(() => { window.__v2.bus.emit('song:over', { why: 'end' }); });
  await sleep(600);
  out.oldLink.recvLine = await p3.evaluate(() => window.__v2.persona.state.recvLine);
  out.oldLink.errs = e3.slice(0, 5);
  await p3.close();
}
out.errs = errs.slice(0, 8);
fs.writeFileSync(path.join(HERE, `report_${D}_${tag}.json`), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
await b.close();
