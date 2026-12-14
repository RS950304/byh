// 设计说明素材：静帧（docs/assets/img/*.jpg + index.json）。由 render-assets.mjs 调用：node tools/render-assets.mjs img [名字…]
// 名字：presets items cover gift chain wonders themes place bird（不给 = 全部）。
//
// 需要「某个时刻」的图（收礼、连锁、奇观、摆放、主角）：正式页面照常实时运行，但整页跑在 Chrome 的虚拟时间里
// （CDP Emulation.setVirtualTimePolicy）：rAF、定时器、performance.now、CSS 动画都只按放行的时长走，所以取到的时刻可复现，
// 界面 DOM（名牌、信、提示）与画面在同一条时间线上。触摸手势用 CDP 触摸事件在放行之间发。
// 页面里去掉了 AudioContext：图里没有声音，而声音一解锁应用时钟就改跟音频硬件的实时时钟走，会脱离虚拟时间。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { encodeBox } from '../src/core/codec.js';
import { readyBox, READY_BOXES } from '../src/core/presets.js';
import { ITEM_ORDER, ITEMS } from '../src/core/items.js';
import { THEMES } from '../src/core/state.js';

const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { width: 960, height: 540, deviceScaleFactor: 1 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const I = (kind, ring, step) => ({ kind, ring, step });
let ctx;        // { BASE, OUT, browser, dir, index }

async function openPage(pathQs, vp, { hash = '' } = {}) {
  const bc = await ctx.browser.createBrowserContext();
  const page = await bc.newPage();
  await page.setViewport(vp);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.evaluateOnNewDocument(() => {
    window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };      // 断热更新
    window.AudioContext = undefined; window.webkitAudioContext = undefined;
  });
  await page.goto(`${ctx.BASE}/${pathQs}${hash ? '#' + hash : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 120000 });
  page.__errs = errs; page.__bc = bc;
  return page;
}
async function done(page) {
  const e = [...new Set(page.__errs)].filter((x) => !/404/.test(x));
  if (e.length) console.log('  页面报错：' + e.slice(0, 5).join(' | '));
  await page.__bc.close();
}
/** 虚拟时间：pause 之后每次 step(秒) 只放行这么多 */
async function virtualTime(page) {
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
  return async (sec) => {
    const p = new Promise((r) => cdp.once('Emulation.virtualTimeBudgetExpired', r));
    await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: Math.round(sec * 1000) });
    await p;
  };
}
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mb-stills-'));
const out = (name) => path.join(ctx.dir, name);
function note(name, desc) { ctx.index[name] = desc; console.log(name.padEnd(26), desc); }
const shot = (page, file) => page.screenshot({ path: file, type: 'jpeg', quality: 90 });
const ff = (a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: ['ignore', 'pipe', 'pipe'] });
/** 拼图：等大的格子，cols 列，每格缩到 cellW 宽，格间 6 像素深色缝 */
function tile(files, cols, cellW, dst) {
  const rows = Math.ceil(files.length / cols), g = 6;
  const ins = files.flatMap((f) => ['-i', f]);
  const sc = files.map((_, i) => `[${i}]scale=${cellW}:-2:flags=lanczos,pad=iw+${g}:ih+${g}:0:0:color=0x0F1828[s${i}]`).join(';');
  const cellH = `h0`;
  const lay = files.map((_, i) => { const c = i % cols, r = Math.floor(i / cols); return `${c ? Array.from({ length: c }, () => 'w0').join('+') : '0'}_${r ? Array.from({ length: r }, () => cellH).join('+') : '0'}`; }).join('|');
  ff([...ins, '-filter_complex', `${sc};${files.map((_, i) => `[s${i}]`).join('')}xstack=inputs=${files.length}:layout=${lay}:fill=0x0F1828,crop=iw-${g}:ih-${g}:0:0`, '-q:v', '3', dst]);
  void rows;
}

const S = {};

// —— 四个现成盒子的手机首页：首页 → 挑盒 → 翻到第 i 个 → 回首页 ——
S.presets = async () => {
  for (let i = 0; i < 4; i++) {
    const r = READY_BOXES[i];
    const page = await openPage('index.html?quality=high', PHONE);
    await sleep(1200);
    if (i > 0) {
      await page.evaluate(() => document.querySelector('[data-a="pick"]').click());
      await sleep(1600);
      for (let k = 0; k < i; k++) { await page.evaluate(() => document.querySelector('[data-a="next"]').click()); await sleep(1400); }
      await page.evaluate(() => document.querySelector('[data-a="home"]').click());
    }
    await sleep(3200);
    const now = await page.evaluate(() => window.__gift.pick);
    await shot(page, out(`preset-${r.id}.jpg`));
    note(`preset-${r.id}.jpg`, `手机首页（390×844，2 倍像素），展示盒子「${r.name}」${now === r.id ? '' : '（⚠ 实际是 ' + now + '）'}`);
    await done(page);
  }
};

// —— 十样东西基础形态特写：props.html?all=1（十样各一个排在第 4 圈），只留这一样，镜头贴到它正面 ——
S.items = async () => {
  const page = await openPage('props.html?all=1&quality=high', { width: 480, height: 480, deviceScaleFactor: 2 });
  for (const [i, k] of ITEM_ORDER.entries()) {
    const url = await page.evaluate((k) => {
      const mb = window.__mb, w = mb.world;
      const it = mb.items.find((x) => x.id === k);
      for (const x of mb.items) x.inst.group.visible = x === it;
      const phi = Math.atan2(it.x, it.z) + w.lanternWorldAngle;         // 转盘 spin=0，世界角 = 本地角 + 灯的方位
      const R = Math.hypot(it.x, it.z);
      const tall = ['bell', 'pine', 'lamp', 'mill', 'star'].includes(k);         // 高的退远一点、看高一点，矮的俯得多一点免得被草挡
      w.shots.item = { target: [Math.sin(phi) * R, tall ? 0.85 : 0.3, Math.cos(phi) * R], pitch: tall ? 14 : 26, yaw: (phi * 180) / Math.PI - 18, dist: tall ? 4.2 : 3.1 };
      mb.setShot('item');
      mb.setTime(1);
      return mb.grab();
    }, k);
    fs.writeFileSync(out(`item-${k}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    note(`item-${k}.jpg`, `${ITEMS[k].name}（${k}）基础形态特写，props.html?all=1 里只留这一样（960×960）`);
    void i;
  }
  await done(page);
};

// —— 封面 1920×1080：与 public/og.jpg 同一套取景与排字（gift/cover.js），写片名 ——
S.cover = async () => {
  const page = await openPage('index.html?quality=high&edit=1', { width: 1280, height: 720, deviceScaleFactor: 1 });
  await sleep(1500);
  const url = await page.evaluate(async () => {
    const [{ createBridge }, { createDirector }, { coverAim, paintCover }, { readyBox }, { TITLE, SUB }] = await Promise.all(['/src/gift/app-bridge.js', '/src/gift/director.js', '/src/gift/cover.js', '/src/core/presets.js', '/src/app/brand.js'].map((u) => import(u)));
    const bridge = createBridge(window.__mb.app), director = createDirector(window.__mb.world);
    const box = readyBox('christmas-eve'), info = { title: TITLE };
    bridge.loadBox(box);
    const cv = bridge.snapshot(1920, 1080, box, coverAim({ director, world: bridge.world, ratio: '16:9' }, info));
    paintCover(cv, { to: '', text: SUB, from: '' }, '16:9', info);
    return cv.toDataURL('image/jpeg', 0.9);
  });
  fs.writeFileSync(out('cover.jpg'), Buffer.from(url.split(',')[1], 'base64'));
  note('cover.jpg', '封面 1920×1080：「圣诞夜」盒子，封面取景与排字（gift/cover.js，与 og 图同一套），写片名与副标题');
  await done(page);
};

// —— 收礼四个关键时刻：合盖、拧发条、开盖、信 ——
S.gift = async () => {
  const LETTER = { to: '小满', text: '今年的第一场雪，我替你留在这只盒子里了。想我的时候，拧一下就好。', from: '阿白' };
  const page = await openPage('index.html?quality=high', PHONE, { hash: encodeBox({ ...readyBox('christmas-eve'), letter: LETTER }) });
  await page.waitForFunction("window.__gift.phase === 'closed'", { timeout: 60000 });
  await sleep(1200);
  const step = await virtualTime(page);
  await step(0.6);
  await shot(page, out('gift-open-1.jpg'));
  note('gift-open-1.jpg', '收礼第一眼：盒子合着，主角团在盖子里睡，钥匙旁提示「按住钥匙，转一圈」，纸签写着给谁');
  const k = await page.evaluate(() => ({ x: window.__gift.key.x, y: window.__gift.key.y }));
  const R = 46, T = page.touchscreen, N = 42, turns = 1.15;
  const at = (a) => [k.x + R * Math.cos(a), k.y + R * Math.sin(a)];
  await T.touchStart(...at(0));
  for (let i = 1; i <= N; i++) {
    await T.touchMove(...at((i / N) * turns * Math.PI * 2));
    await step(1 / 30);
    if (i === 26) { await shot(page, out('gift-open-2.jpg')); note('gift-open-2.jpg', `拧发条：手指绕钥匙画圈，进度约 ${Math.round((await page.evaluate(() => window.__gift.progress)) * 100)}%`); }
  }
  await T.touchEnd();
  const until = async (rt) => { for (let n = 0; n < 400; n++) { const c = await page.evaluate(() => window.__gift.clock.rt); if (c >= rt) return c; await step(Math.min(0.1, Math.max(1 / 60, rt - c))); } };
  let rt = await until(1.6);
  await shot(page, out('gift-open-3.jpg'));
  note('gift-open-3.jpg', `开盖：松手后 ${rt.toFixed(1)} 秒，盖子起、唯一一次运镜、主角醒来`);
  rt = await until(8.2);
  // 信上逐行的墨迹是带延迟的 CSS 动画，在虚拟时间里卡在第一行（合成器线程不跟虚拟时间走）；
  // 到这一刻按设计早该出齐（5.8 秒揭信 + 每行 0.42 秒），这里把信上的动画直接走到终点再截
  await page.evaluate(() => document.querySelectorAll('.mbg-letter, .mbg-letter *').forEach((e) => e.getAnimations().forEach((a) => a.finish())));
  await step(0.05);
  await shot(page, out('gift-open-4.jpg'));
  note('gift-open-4.jpg', `信：松手后 ${rt.toFixed(1)} 秒，信已揭开、正文出齐，下面是去向按钮`);
  await done(page);
};

// —— 连锁甲、乙：桌面近景，放下最后一样后的六个时刻拼成 3×2 ——
async function chainSheet(name, label, base, put, at, times) {
  const page = await openPage('index.html?capture=1&quality=high', DESK);
  await page.evaluate((base, at) => {
    const mb = window.__mb;
    mb.ui('reset-journal');
    mb.load({ items: base });
    mb.app.player.seek(at[1]);
    mb.app.player.stop({ instant: true });
    const ang = mb.world.lanternWorldAngle, r = 6.7 - 0.6 * at[0];
    mb.world.shots.near = { target: [Math.sin(ang) * r, 0.35, Math.cos(ang) * r], pitch: 34, yaw: -22, dist: 8.2 };
    mb.setShot('near');
  }, base, at);
  await sleep(600);
  const step = await virtualTime(page);
  await step(0.8);
  await page.evaluate((p) => window.__mb.place(...p), put);
  const dir = tmpDir(), files = [];
  let t = 0;
  for (const [i, tt] of times.entries()) { await step(tt - t); t = tt; const f = path.join(dir, `c${i}.jpg`); await shot(page, f); files.push(f); }
  tile(files, 3, 640, out(name + '.jpg'));
  fs.rmSync(dir, { recursive: true, force: true });
  note(name + '.jpg', `${label}：桌面 960×540 近景，放下最后一样后 ${times.join(' / ')} 秒（左上起按行），第一次发现所以整段放慢一倍`);
  await done(page);
}
S.chain = async () => {
  const times = [0.15, 0.5, 0.9, 1.4, 2.1, 3.4];
  await chainSheet('chain-jia', '连锁甲：放下小灯 → 两块苔石传热 → 化雪成水 → 铃兰带三度', [I('stone', 4, 1), I('stone', 4, 2), I('snow', 4, 3), I('bell', 4, 4)], ['lamp', 4, 0], [4, 2], times);
  await chainSheet('chain-yi', '连锁乙：放下雪堆 → 冻住水洼 → 星星照亮冰 → 冰点亮两棵松', [I('star', 3, 8), I('pond', 3, 9), I('pine', 3, 10), I('pine', 3, 11)], ['snow', 5, 9], [4, 9.5], times);
};

// —— 四个奇观：手机全景，放下最后一样后转盘照走，取亮起之后的一刻 ——
const WONDERS = {
  W1: { name: '节日树', base: [I('pond', 4, 16), I('shroom', 4, 17), I('pine', 4, 18), I('star', 4, 19)], put: ['snow', 2, 18], beat: 13, t: 3.2 },
  W2: { name: '极光', base: [20, 21, 22, 23].flatMap((s) => [I('pond', 3, s), I('snow', 1, s)]), put: ['star', 3, 19], beat: 16, t: 3.2 },
  W3: { name: '流星雨', base: [I('star', 0, 6), I('star', 2, 6), I('star', 4, 6)], put: ['star', 6, 6], beat: 2, t: 3.2 },
  W4: { name: '温泉', base: [I('stone', 2, 13), I('pond', 2, 14), I('stone', 2, 15), I('lamp', 2, 12)], put: ['lamp', 2, 16], beat: 10, t: 3.2 },
};
S.wonders = async () => {
  for (const [id, c] of Object.entries(WONDERS)) {
    const page = await openPage('index.html?capture=1&quality=high', PHONE);
    await page.evaluate((c) => { const mb = window.__mb; mb.ui('reset-journal'); mb.load({ items: c.base }); mb.app.player.seek(c.beat - 11); mb.setShot('wide'); }, c);   // 提前 11 拍：取图那一刻这一组转到画面前方
    await sleep(600);
    const step = await virtualTime(page);
    await step(0.5);
    await page.evaluate((p) => window.__mb.place(...p), c.put);
    await step(c.t);
    await shot(page, out(`wonder-${id}.jpg`));
    const w = await page.evaluate(() => window.__mb.derived().wonderIds);
    note(`wonder-${id}.jpg`, `奇观 ${id}「${c.name}」：手机全景，放下最后一样后 ${c.t} 秒，转盘照走，带名牌${w.includes(id) ? '' : '（⚠ 判定里没有 ' + id + '）'}`);
    await done(page);
  }
};

// —— 同一盒子四种天气：「圣诞夜」载入时换 theme，藏起界面，拼成 4×1 ——
S.themes = async () => {
  const page = await openPage('index.html?capture=1&quality=high&preset=christmas-eve', PHONE);
  await page.evaluate(() => window.__mb.app.setUiVisible(false));
  const dir = tmpDir(), files = [];
  for (let i = 0; i < 4; i++) {
    await page.evaluate((i) => { const mb = window.__mb; const b = mb.getBox(); mb.load({ ...b, theme: i }); mb.setShot('wide'); mb.setTime(30); }, i);
    const f = path.join(dir, `t${i}.jpg`); await shot(page, f); files.push(f);
  }
  tile(files, 4, 390, out('themes.jpg'));
  fs.rmSync(dir, { recursive: true, force: true });
  note('themes.jpg', `同一只「圣诞夜」盒子的四种天气，从左到右：${THEMES.map((t) => t.name).join('、')}（手机全景，界面藏起）`);
  await done(page);
};

// —— 摆放：托盘点小灯推近 → 按住瞄准（虚影）→ 松手放下，雪化开、名牌 ——
S.place = async () => {
  const page = await openPage('index.html?capture=1&quality=high', PHONE);
  await page.evaluate(() => {
    const mb = window.__mb;
    mb.ui('reset-journal');
    mb.load({ items: [I2('snow', 3, 5), I2('bell', 3, 6), I2('bell', 1, 2), I2('shroom', 5, 7), I2('pine', 2, 9)] });
    function I2(kind, ring, step) { return { kind, ring, step }; }
    mb.app.player.seek(29.5);                    // 推近后的编辑机位正对着第 5 拍附近（雪堆在画面中间）
    mb.app.player.stop({ instant: true });
  });
  await sleep(800);
  const step = await virtualTime(page);
  await step(0.5);
  await page.evaluate(() => document.querySelector('.mb-item[data-kind="lamp"]').click());
  await step(1.2);
  await shot(page, out('place-1.jpg'));
  note('place-1.jpg', '摆放①：托盘里点了小灯，镜头全推到编辑机位，转盘停住，空格位出候选小点');
  const T = page.touchscreen;
  const tg = await page.evaluate(() => { const [x, y] = window.__mb.cellScreen(3, 4); return { x, y }; });
  await T.touchStart(tg.x - 30, tg.y + 50);
  for (let i = 1; i <= 18; i++) { const u = i / 18; await T.touchMove(tg.x - 30 * (1 - u), tg.y + 50 * (1 - u) + 60 * u); await step(1 / 30); }
  await step(0.2);
  await shot(page, out('place-2.jpg'));
  note('place-2.jpg', '摆放②：手指按住拖动瞄准，落点在手指上方，虚影与落点圈、当拍拍线跟着走');
  await T.touchEnd();
  await step(2.6);
  await shot(page, out('place-3.jpg'));
  const r = await page.evaluate(() => ({ n: window.__mb.getBox().items.length, fired: window.__mb.derived().fired }));
  note('place-3.jpg', `摆放③：松手放下 2.6 秒后，雪被小灯化开（反应 ${r.fired.filter((x) => x[0] === 'N').join(' ')}），底部出反应名牌`);
  await done(page);
};

// —— 主角各动作：舞台近景，每个动作触发后取一刻，拼 4×2 ——
S.bird = async () => {
  const page = await openPage('index.html?capture=1&quality=high&preset=thaw', { width: 400, height: 400, deviceScaleFactor: 2 });
  await page.evaluate(() => {
    const mb = window.__mb;
    mb.app.setUiVisible(false);
    mb.world.shots.near = { target: [0, 1.0, 0], pitch: 14, yaw: 0, dist: 8 };
    mb.setShot('near');
  });
  await sleep(800);
  const step = await virtualTime(page);
  await step(0.5);
  const seq = [
    ['待机', null, 0],
    ['看灯扫到的东西', ['look', { x: -3, z: 3, hold: 0.8, hit: true }], 0.35],
    ['放下时看过去', ['place', { x: 3.2, z: 2.4 }], 0.45],
    ['第一次发现反应：跳一下', ['react', { x: -2.5, z: 2, first: true }], 0.4],
    ['奇观出现：抬头指挥', ['wonder', { x: 0, z: 4 }], 0.7],
    ['看向手指', ['lookAt', { dir: -1, hold: 1.2 }], 0.5],
    ['收礼合盖：团成球睡', ['curl', {}], 1.2],
    ['开盖：醒来扇翅', ['wake', {}], 0.9],
  ];
  const dir = tmpDir(), files = [];
  for (const [i, [label, a, wait]] of seq.entries()) {
    if (a) await page.evaluate((n, o) => window.__mb.app.act(n, o), a[0], a[1]);
    await step(wait || 0.05);
    const f = path.join(dir, `b${i}.jpg`); await shot(page, f); files.push(f);
    await step(1.2);
    void label;
  }
  tile(files, 4, 400, out('bird.jpg'));
  fs.rmSync(dir, { recursive: true, force: true });
  note('bird.jpg', `主角啾啾各动作，舞台近景，左上起按行：${seq.map((s) => s[0]).join('、')}`);
  await done(page);
};

export async function run({ args, BASE, OUT, launch }) {
  const dir = path.join(OUT, 'img');
  fs.mkdirSync(dir, { recursive: true });
  const idx = path.join(dir, 'index.json');
  const index = fs.existsSync(idx) ? JSON.parse(fs.readFileSync(idx, 'utf8')) : {};
  ctx = { BASE, OUT, dir, index, browser: await launch() };
  const only = args.slice(1);
  try {
    for (const [name, fn] of Object.entries(S)) {
      if (only.length && !only.includes(name)) continue;
      try { await fn(); } catch (e) { console.log(`${name} 失败：${e.stack || e.message}`); }
    }
  } finally {
    await ctx.browser.close();
    const sorted = Object.fromEntries(Object.entries(index).filter(([k]) => !k.startsWith('_')).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(idx, JSON.stringify({ _说明: '静帧素材，node tools/render-assets.mjs img 生成。时刻类图片在 Chrome 虚拟时间里取，可复现。', ...sorted }, null, 2));
  }
}
