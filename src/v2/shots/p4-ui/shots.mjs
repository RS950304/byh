// [ui·r12] 新界面验收截图：node src/v2/shots/p4-ui/shots.mjs [--phone] [--only=a,b]
//   电脑：默认、四个分类、按钮四种状态特写、更多 / 笔刷气泡、选歌、怎么玩、外观、写信封存、人格卡、封好面板、收礼（信封 / 读信 / 信笺 + 人格行）
//   手机：默认、横滑、选歌、写信、人格卡、收礼
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const ONLY = onlyArg ? new Set(onlyArg.slice(7).split(',')) : null;
const want = (k) => !ONLY || ONLY.has(k);
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const ROOT = path.resolve(HERE, '../../../..');
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box;
const warm = encodeBox3({ ...demo, speed: 2, props: [...demo.props, { kind: 'lamp', step: 5, rq: 110, yaw: 0 }, { kind: 'lamp', step: 13, rq: 100, yaw: 0 }, { kind: 'lamp', step: 21, rq: 120, yaw: 0 }, { kind: 'guest', step: 5, rq: 118, yaw: 0 }] });
const LETTER = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。小松鼠会一直陪着你。', from: '阿树' };
const report = { phone, shots: [] };
const browser = await launch(W, H);
const ev = (page, fn, arg) => page.evaluate(fn, arg);
async function snap(page, name, clip) {
  const f = path.join(HERE, `${D}_${name}.png`);
  await page.screenshot({ path: f, ...(clip ? { clip: { ...clip, scale: phone ? 1 : 2 } } : {}) });
  report.shots.push(path.basename(f));
}
const rectOf = (page, sel, pad = 0) => ev(page, ([s, p]) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.max(0, r.left - p), y: Math.max(0, r.top - p), width: Math.min(innerWidth, r.width + 2 * p), height: Math.min(innerHeight - Math.max(0, r.top - p), r.height + 2 * p) }; }, [sel, pad]);
const click = (page, sel) => ev(page, (s) => document.querySelector(s).click(), sel);

if (want('invite')) {                                   // 第一次来：钥匙邀请 + 界面半透明（引导，onboard.js）
  const { page, errs } = await open(browser, BASE, { phone, W, H });
  await frames(page, 30); await sleep(3500);
  await snap(page, '00_首次_钥匙邀请');
  report.invite = await ev(page, () => ({ inviting: document.body.classList.contains('inviting'), label: !!document.querySelector('#invite.on'), uiOpacity: getComputedStyle(document.getElementById('ui')).opacity }));
  report.errs0 = errs.slice(0, 10);
  await page.close();
}
{
  const { page, errs } = await open(browser, BASE + '?capture&ff=howto', { phone, W, H });   // ff=howto：截图模式下也露出「更多」里的「怎么玩」
  await frames(page, 30); await sleep(2500);
  if (want('default')) await snap(page, '01_默认');
  if (want('cats')) {
    const pick = { surface: 'snow', terrain: 'raise', decor: 'lamp', life: 'guest' };
    let n = 2;
    for (const [c, t] of Object.entries(pick)) {
      await click(page, `.tab[data-cat="${c}"]`); await sleep(120);
      await click(page, `.pc[data-tool="${t}"]`); await page.mouse.move(5, 5); await sleep(450);
      await snap(page, `0${n++}_分类_${c}`);
      if (!phone) await snap(page, `0${n - 1}_分类_${c}_特写`, await rectOf(page, '.pnl-cats', 14));
    }
    report.tool = await ev(page, () => window.__v2.tool);
    // 再点一次 = 回到「看」
    await click(page, '.pc[data-tool="guest"]'); await sleep(200);
    report.reclickToLook = await ev(page, () => window.__v2.tool);
    // Esc 回「看」
    await click(page, '.tab[data-cat="surface"]'); await click(page, '.pc[data-tool="grass"]'); await sleep(100);
    await page.keyboard.press('Escape'); await sleep(100);
    report.escToLook = await ev(page, () => window.__v2.tool);
  }
  if (want('states') && !phone) {
    await click(page, '.tab[data-cat="surface"]'); await sleep(300);
    await ev(page, () => window.__v2.selectTool('look'));
    const r = await rectOf(page, '.pc[data-tool="snow"]', 12);
    await page.mouse.move(5, 5); await sleep(300);
    await snap(page, '06_状态_常态', r);
    const b = await rectOf(page, '.pc[data-tool="snow"]');
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await sleep(350);
    await snap(page, '06_状态_悬停', r);
    await page.mouse.down(); await sleep(140);
    await snap(page, '06_状态_按下', r);
    await page.mouse.up(); await page.mouse.move(5, 5); await sleep(450);
    await snap(page, '06_状态_选中', r);
    await ev(page, () => window.__v2.selectTool('look'));
  }
  if (want('pops')) {
    await click(page, '#morebtn'); await sleep(350);
    await snap(page, '07_更多');
    await click(page, '#morebtn'); await click(page, '#brushbtn'); await sleep(350);
    await snap(page, '08_笔刷大小');
    await click(page, '#brushbtn'); await sleep(200);
  }
  if (want('song')) {
    await click(page, '#songbtn'); await sleep(500);
    await snap(page, '09_选歌');
    await click(page, '.sg-it[data-song="4"]'); await sleep(600);
    await snap(page, '09b_选歌_试听');
    report.song = await ev(page, () => ({ pick: window.__v2.song.pick, name: document.querySelector('#songbtn .sg-nm').textContent, n: document.querySelectorAll('.sg-it').length, names: [...document.querySelectorAll('.sg-nm2')].map((e) => e.firstChild.textContent) }));
    await click(page, '#songs .gbtn'); await sleep(300);
  }
  if (want('howto')) {
    await click(page, '#more [data-act="howto"]'); await sleep(600);
    await snap(page, '10_怎么玩');
    report.howto = await ev(page, () => ({ open: window.__v2.howto.isOpen, imgs: [...document.querySelectorAll('#howto img')].map((i) => i.naturalWidth > 0), caps: [...document.querySelectorAll('.ht-cap')].map((e) => e.textContent) }));
    await click(page, '#howto .ht-ok'); await sleep(300);
  }
  if (want('picker')) {
    const has = await ev(page, () => !document.querySelector('#more [data-act="look"]').hidden);
    report.picker = has;
    if (has) { await click(page, '#more [data-act="look"]'); await sleep(500); await snap(page, '11_外观'); await click(page, '#picker .pcard-x'); await sleep(200); }
  }
  if (want('play')) {
    await click(page, '#playbtn');
    await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
    await sleep(2500);
    await snap(page, '12_播放中');
    report.playing = await ev(page, () => ({ app: window.__v2.appState, cls: document.getElementById('ui').className, fit: window.__v2.camRig.lastFit }));
    await click(page, '#playbtn'); await sleep(2500);
    report.stopped = await ev(page, () => ({ app: window.__v2.appState, music: window.__v2.music.state }));
  }
  report.errs1 = errs.slice(0, 10);
  await page.close();
}
// —— 写信封存 + 人格卡（做的一侧）——
let sealedCode = null;
if (want('seal')) {
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, (c) => window.__v2.applyCode(c), warm);
  await frames(page, 20); await sleep(3000);
  await click(page, '[data-act="seal"]'); await sleep(800);
  await snap(page, '13_写信_空');
  await ev(page, (L) => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, L.to); put(tx, L.text); put(fr, L.from); }, LETTER);
  await sleep(250);
  await snap(page, '14_写信_写好');
  await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
  await sleep(2300); await snap(page, '15_封存中_信封');
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 20000 });
  await sleep(2600);
  await snap(page, '16_人格卡');
  report.persona = await ev(page, () => window.__v2.persona.state);
  await ev(page, () => window.__v2.persona.closeCard()); await sleep(800);
  await snap(page, '17_封好_面板');
  sealedCode = await ev(page, () => window.__v2.ritual.sealed && window.__v2.ritual.sealed.code);
  await ev(page, () => window.__v2.ritual.hideDone()); await sleep(700);
  await snap(page, '18_封好_小签');
  // 人格卡：等模型解读回来（转发服务在 5290）
  await ev(page, () => window.__v2.persona.openCard());
  await page.waitForFunction(() => window.__v2.persona.state.source === 'model', { timeout: 12000 }).catch(() => {});
  await sleep(1200);
  report.personaModel = await ev(page, () => window.__v2.persona.state.source);
  await snap(page, '19_人格卡_模型解读');
  // 存成图片：原图 1080×1440
  const png = await ev(page, () => document.querySelector('#pz-card .pz-imgs img:last-child').src);
  const b64 = await ev(page, (u) => fetch(u).then((r) => r.blob()).then((b) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result.split(',')[1]); fr.readAsDataURL(b); })), png);
  fs.writeFileSync(path.join(HERE, `${D}_19b_人格卡原图.png`), Buffer.from(b64, 'base64'));
  await ev(page, () => window.__v2.persona.closeCard()); await sleep(400);
  await ev(page, () => document.querySelector('#pz-card .pz-row button:nth-child(2)') && 0);
  report.errs2 = errs.slice(0, 10);
  await page.close();
}
// —— 收礼 ——
if (want('recv') && sealedCode) {
  const { page, errs } = await open(browser, BASE + '?capture#' + sealedCode, { phone, W, H });
  await sleep(1800);
  await snap(page, '20_收礼_信封');
  await ev(page, () => window.__v2.ritual.unseal()); await sleep(2800);
  await snap(page, '21_收礼_读信');
  await ev(page, () => document.querySelector('.rt-sheet.read').click()); await sleep(1800);
  await snap(page, '22_收礼_信笺');
  await ev(page, () => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await ev(page, () => window.__v2.stopSong()); await sleep(3500);
  await ev(page, () => window.__v2.bus.emit('song:over', { why: 'end' })); await sleep(1500);
  await snap(page, '23_收礼_放完_人格行');
  report.recv = await ev(page, () => ({ letter: document.querySelector('#letter') && document.querySelector('#letter').textContent, persona: !!document.querySelector('#letter .lt-persona'), end: document.querySelector('#recv-end').classList.contains('on') }));
  report.errs3 = errs.slice(0, 10);
  await page.close();
}
// —— 手机：横滑 ——
if (want('swipe') && phone) {
  const { page } = await open(browser, BASE + '?capture', { phone, W, H });
  await frames(page, 20); await sleep(1500);
  await click(page, '.tab[data-cat="decor"]'); await sleep(400);
  await snap(page, '24_摆件_横滑前');
  await ev(page, () => { const t = document.querySelector('.track'); t.style.scrollBehavior = 'auto'; t.scrollLeft = 200; });
  await sleep(400);
  await snap(page, '25_摆件_横滑后');
  report.swipe = await ev(page, () => { const t = document.querySelector('.track'); return { sw: t.scrollWidth, cw: t.clientWidth, sl: t.scrollLeft, cls: document.querySelector('.trackwrap').className }; });
  await page.close();
}
fs.writeFileSync(path.join(HERE, `shots_${D}.json`), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1).slice(0, 3000));
await browser.close();
