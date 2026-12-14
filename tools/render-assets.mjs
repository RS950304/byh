// 设计说明（docs/设计说明.html）用的素材：声音、静帧，全部写到 docs/assets/。
// 用法：
//   node tools/render-assets.mjs                 全部
//   node tools/render-assets.mjs audio           只出声音（docs/assets/audio/*.mp3 + index.json）
//   node tools/render-assets.mjs audio [前缀…]   只出部分声音（例：audio box- fx-ratchet）
//   node tools/render-assets.mjs img [名字…]     只出静帧（presets items cover gift chain wonders themes place bird）
// 需要 dev 服务在 127.0.0.1:5210（MB_BASE 可改）、ffmpeg/ffprobe 在 PATH、本机 Chrome（CHROME 可改）。
// 声音：tools/asset-audio.html 在 OfflineAudioContext 里跑真实引擎 + core 排程 + app/player.js + sound-adapter（见 asset-audio.js）。
// 静帧：见 tools/asset-stills.mjs。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const BASE = process.env.MB_BASE || 'http://127.0.0.1:5210';
const OUT = path.join(ROOT, 'docs', 'assets');
const args = process.argv.slice(2);
const want = (k) => !args.length || args[0] === k;

export const launch = () => puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 600000,
});

const ff = (a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: ['ignore', 'pipe', 'pipe'] });
/** 解码后的真实峰值（dBFS） */
function astats(file) {
  const r = require_spawn('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'astats=measure_perchannel=none', '-f', 'null', '-']);
  const pk = /Peak level dB:\s*(-?[\d.]+|-inf)/.exec(r);
  return pk ? (pk[1] === '-inf' ? -200 : +pk[1]) : NaN;
}
function require_spawn(cmd, a) { const r = spawnSync(cmd, a, { encoding: 'utf8' }); return (r.stderr || '') + (r.stdout || ''); }
function duration(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return +(+r.stdout.trim()).toFixed(3);
}

// ======================== 声音 ========================
async function audio() {
  const dir = path.join(OUT, 'audio');
  fs.mkdirSync(dir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-audio-'));
  const browser = await launch();
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
  await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(BASE + '/tools/asset-audio.html', { waitUntil: 'load' });
  await page.waitForFunction('window.__assetAudio && window.__assetAudio.ready', { timeout: 60000 });
  const jia = JSON.parse(fs.readFileSync(path.join(ROOT, 'review', 'boxes', 'chain-jia.json'), 'utf8'));
  await page.evaluate((b) => window.__assetAudio.setChainJia(b), jia);
  const only = args.slice(1);
  const jobs = (await page.evaluate(() => window.__assetAudio.jobs())).filter((j) => !only.length || only.some((o) => j.startsWith(o)));
  const idxFile = path.join(dir, 'index.json');
  const index = fs.existsSync(idxFile) && only.length ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : {};
  for (const name of jobs) {
    const t0 = Date.now();
    const r = await page.evaluate((n) => window.__assetAudio.render(n), name);
    const wav = path.join(tmp, name + '.wav');
    fs.writeFileSync(wav, Buffer.from(r.wav, 'base64'));
    const mp3 = path.join(dir, name + '.mp3');
    let extra = 0, peak = 0;
    for (let k = 0; k < 4; k++) {
      ff(['-i', wav, ...(extra ? ['-af', `volume=${extra.toFixed(2)}dB`] : []), '-codec:a', 'libmp3lame', '-b:a', '128k', '-ar', '48000', mp3]);
      peak = astats(mp3);
      if (peak <= -1.05) break;
      extra -= peak + 1.2;
    }
    const dur = duration(mp3);
    index[name + '.mp3'] = {
      seconds: dur, peakDb: +peak.toFixed(2), desc: r.desc,
      ...(r.gainDb < -0.01 || extra ? { attenuatedDb: +(r.gainDb + extra).toFixed(2) } : {}),
      ...(r.info ? { box: r.info } : {}),
    };
    console.log(`${name.padEnd(24)} ${dur.toFixed(2)}s  峰 ${peak.toFixed(2)} dBFS  原峰 ${r.rawPeakDb.toFixed(2)}  降 ${(r.gainDb + extra).toFixed(2)} dB${r.nan ? '  NaN×' + r.nan : ''}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  fs.writeFileSync(idxFile, JSON.stringify({
    _说明: '声音素材。全部在 OfflineAudioContext（48 kHz 立体声）里用产品真实发声路径渲染：src/audio 引擎（总线、混响、压限、发声池）；盒子另经 core evaluate/schedule → app/player.js → app/sound-adapter.js。结尾至少留 1 秒余音、末 0.4 秒淡出；峰值高于 -1.5 dBFS 的整体降到 -1.5 dBFS 再编码（attenuatedDb）。mp3 128 kbps。peakDb 为解码后的实测峰值。',
    _渲染: 'node tools/render-assets.mjs audio',
    ...Object.fromEntries(Object.entries(index).filter(([k]) => !k.startsWith('_')).sort(([a], [b]) => a.localeCompare(b))),
  }, null, 2));
  if (errs.length) console.log('页面报错 / 警告：\n' + [...new Set(errs)].join('\n'));
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (want('audio')) await audio();
if (want('img')) {
  const m = await import('./asset-stills.mjs');
  await m.run({ args: args.length ? args : ['img'], BASE, OUT, launch });
}
