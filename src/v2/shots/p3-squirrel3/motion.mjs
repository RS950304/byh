// [sq3] 动作实录：画布 captureStream(60) + MediaRecorder（真实时间、60 帧），近景机位；再用 ffmpeg 转 mp4 / gif、抽帧拼条。
//   node src/v2/shots/p3-squirrel3/motion.mjs hop|idle|nibble
//   hop   ：拧钥匙放歌，机位框住它蹦的那段弧，录 6 秒 → motion_hop.mp4 / .gif、strip_hop.jpg（一跳：蹲 → 拉长 → 空中尾巴拖后 → 落地压扁 → 尾巴回弹）
//   idle  ：平时，依次做 洗脸 → 甩尾巴 → 挠耳簇，录 6 秒 → motion_idle.mp4 / .gif
//   nibble：捡松果、捧着转着啃，录 5 秒 → motion_nibble.mp4、strip_nibble.jpg
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, open, frames, sleep, BASE, HERE, closeCam, rimCam, writeJSON } from './_lib.mjs';
const what = process.argv[2] || 'hop';
const W = 960, H = 720;   // 录像画布
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { W, H });
await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
await frames(page, 20); await sleep(1500);

// 录像：CDP 屏幕流（每帧带墙钟时间戳）→ 按真实时间拼成 60 帧的 mp4；页面里同时按墙钟记松鼠的状态（和画面对齐，抽帧用）
async function record(ms, during) {
  const cdp = await page.createCDPSession();
  const shots = [];
  cdp.on('Page.screencastFrame', (e) => { shots.push({ t: e.metadata.timestamp, data: e.data }); cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {}); });
  await page.evaluate((ms) => {
    window.__log = []; const t0 = Date.now();
    const f = () => { const v = window.__v2; window.__log.push({ wall: Date.now() / 1000, hop: v.companion.hop, act: v.companion.act }); if (!window.__stopLog && Date.now() - t0 < 20000) requestAnimationFrame(f); };
    window.__stopLog = false; void ms;
    requestAnimationFrame(f);
  }, ms);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, everyNthFrame: 1 });
  if (during) await during();
  await sleep(ms);
  await cdp.send('Page.stopScreencast');
  await page.evaluate(() => { window.__stopLog = true; });
  const log = await page.evaluate(() => window.__log);
  const dir = path.join(HERE, `_rec_${what}`); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const T0 = shots[0].t;
  let list = '';
  shots.forEach((s, i) => { const f = `f${String(i).padStart(4, '0')}.jpg`; fs.writeFileSync(path.join(dir, f), Buffer.from(s.data, 'base64')); const d = i + 1 < shots.length ? shots[i + 1].t - s.t : 1 / 60; list += `file '${f}'\nduration ${d.toFixed(4)}\n`; });
  fs.writeFileSync(path.join(dir, 'list.txt'), list);
  for (const l of log) l.t = +(l.wall - T0).toFixed(3);
  const gaps = shots.slice(1).map((s, i) => s.t - shots[i].t);
  return { dir, log, shots: shots.map((s) => +(s.t - T0).toFixed(3)), fps: +(shots.length / (shots[shots.length - 1].t - T0)).toFixed(1), maxGap: +Math.max(...gaps).toFixed(3) };
}
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
/** 按真实时间戳拼 mp4（60 帧恒定）+ gif（30 帧、640 宽） */
function mux(dir, name) {
  ff('-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-vf', 'fps=60', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', path.join(HERE, name + '.mp4'));
  ff('-i', path.join(HERE, name + '.mp4'), '-vf', 'fps=30,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192[p];[b][p]paletteuse', path.join(HERE, name + '.gif'));
}
/** 从录下的帧里按时间取：从 t0 起每 dt 秒一张，共 n 张（取时间最近的那一帧），拷到 sub 目录 */
function pick(R, t0, dt, n, sub) {
  const d = path.join(HERE, sub); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true });
  const outs = [];
  for (let k = 0; k < n; k++) {
    const t = t0 + k * dt; let bi = 0;
    R.shots.forEach((s, i) => { if (Math.abs(s - t) < Math.abs(R.shots[bi] - t)) bi = i; });
    fs.copyFileSync(path.join(R.dir, `f${String(bi).padStart(4, '0')}.jpg`), path.join(d, `f${String(k).padStart(2, '0')}.jpg`));
    let li = 0; R.log.forEach((l, i) => { if (Math.abs(l.t - R.shots[bi]) < Math.abs(R.log[li].t - R.shots[bi])) li = i; });
    outs.push({ k, t: R.shots[bi], hop: R.log[li].hop, act: R.log[li].act });
  }
  return outs;
}
const out = { what };
if (what === 'hop') {
  // 机位：对准它蹦的那段弧的中点，侧前方
  await rimCam(page, { az0: -0.16, azc: -0.03, pol: 1.38, dist: 7.6, h: 1.0 });   // 从台面外侧看它沿台面蹦（侧面，略偏前；近机位）
  await page.evaluate(() => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing' && window.__v2.music.rate() > 1.2, { timeout: 30000 });
  await sleep(800);
  const R = await record(7000);
  const { log } = R; out.fps = R.fps; out.maxGap = R.maxGap;
  out.log = log.filter((_, i) => i % 3 === 0);
  mux(R.dir, 'motion_hop');
  // 一跳的逐帧：找第一个「这一拍是 hop、离地 > 0」的起点，往前 0.25 秒起，每 1/30 秒一帧，共 24 帧
  const air = log.findIndex((f, i) => i > 10 && f.hop.kind === 'hop' && f.hop.lift > 0.002 && log[i - 1].hop.lift <= 0.002);
  const t0 = Math.max(0, log[air].t - 0.3);
  out.stripFrom = t0;
  out.stripFrames = pick(R, t0, 1 / 30, 27, '_hopf');
} else if (what === 'idle') {
  await page.evaluate(() => { window.__v2.companion.yawDev = -2.2; }); await sleep(600);   // 转向岛上的灯：机位在罩外、正面受光（只为拍）
  await closeCam(page, { rel: 0.8, pol: 1.36, dist: 5.8, h: 1.0 });
  const R = await record(1200, async () => { page.evaluate(() => window.__v2.companion.doAct('look')); await sleep(3100); await page.evaluate(() => window.__v2.companion.doAct('wash')); await sleep(2900); await page.evaluate(() => window.__v2.companion.doAct('flick')); await sleep(1700); await page.evaluate(() => window.__v2.companion.doAct('scratch')); await sleep(2100); await page.evaluate(() => window.__v2.companion.doAct('nibble')); await sleep(5200); });
  out.fps = R.fps; out.maxGap = R.maxGap;
  out.log = R.log.filter((_, i) => i % 6 === 0).map((f) => ({ t: f.t, act: f.act }));
  mux(R.dir, 'motion_idle');
} else if (what === 'nibble') {
  await page.evaluate(() => { window.__v2.companion.yawDev = -2.2; }); await sleep(600);
  await closeCam(page, { rel: 0.75, pol: 1.36, dist: 4.4, h: 1.1 });
  const R = await record(5000, async () => { await page.evaluate(() => window.__v2.companion.doAct('nibble')); });
  out.fps = R.fps; out.maxGap = R.maxGap;
  mux(R.dir, 'motion_nibble');
  out.stripFrames = pick(R, 1.0, 0.25, 14, '_nibf');
}
out.errs = errs.slice(0, 5);
writeJSON(`motion_${what}.json`, out);
console.log(JSON.stringify({ what, errs: out.errs, stripFrom: out.stripFrom }));
await browser.close();
