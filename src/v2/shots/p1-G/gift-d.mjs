// 拆礼物可见度（shoot-v2 新手 D 段原样搬出来）：node src/v2/shots/p1-G/gift-d.mjs <url> <tag>
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const [url, tagArg] = process.argv.slice(2);
const out = 'src/v2/shots/p1-G/gift';
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 1920, H = 1080, q = 'high';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`], protocolTimeout: 300000 });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
await sleep(2200);
const ev = (page, fn, a) => page.evaluate(fn, a);
const nb = {};
    await ev(page, () => { window.__nb = { gift: null, end: null, howto: null }; const B = window.__v2.bus;
      B.on('gift:open', (p) => { if (!window.__nb.gift) window.__nb.gift = { t: performance.now(), id: p.id, content: p.content }; });
      B.on('song:end', (p) => { window.__nb.end = { t: performance.now(), when: p.when }; });
      B.on('howto:auto', () => { window.__nb.howto = performance.now(); }); });
    const gift = await ev(page, () => { const g = window.__v2.props.find((p) => p.type === 'gift'); return g ? { id: g.id, step: g.step, band: g.band, palette: g.g.userData.palette, ground: window.__v2.ctx.sampleGround(g.x, g.z).type || window.__v2.ctx.sampleGround(g.x, g.z) } : null; });
    nb.gift = { ...gift };
    // 背景（12-02 修测量）：裁切框跟着礼物走，框里礼物以外的东西（灯照亮的草、灯头、经线铃）随盒子转角变化很大——
    // 同一套代码、不放歌、礼物不开，礼物过线前 1.5 拍框里有 300–450 个暖亮像素，过线后只剩 10 左右（旧版 435 → 240）。
    // 原来拿「拆开前几帧的最大值」当背景，量到的是过线前的环境，不是拆开时的环境，结果随机落在 1.0–1.9 秒之间。
    // 现在开歌前先把盒子转到礼物过线前后同样的拍位置（spinTo，不放歌、礼物没开），逐拍量同一个框的背景；实测每帧减掉同一拍位置的背景。
    const warmOf = (f) => ev(page, async (f) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + f.b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const px = (i / 4) % c.width + f.clip.x, py = Math.floor(i / 4 / c.width) + f.clip.y;
        if (f.lamps.some((l) => (px - l.x) ** 2 + (py - l.y) ** 2 < 1600)) continue;
        const L = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
        if (L > 215 && d[i] - d[i + 2] > 40) n++;
      }
      return n;
    }, { b64: f.b64, clip: f.clip, lamps: f.lamps });
    const giftFrame = (gid, pos) => ev(page, ([gid, pos]) => { const v = window.__v2; if (pos != null) v.spinTo(pos); const p = v.props.find((q) => q.id === gid), s = v.worldScreen(p.x, p.g.position.y + 0.5, p.z);
      const lamps = v.props.filter((q) => q.type === 'lamp').map((q) => v.worldScreen(q.x, q.g.position.y + (q.g.userData.lightY || 2), q.z));
      return { t: performance.now(), x: s.x, y: s.y, lamps, pos: v.music ? v.music.pos() : v.ctx.pos(), open: window.__nb.gift ? window.__nb.gift.t : null }; }, [gid, pos]);
    const bgRows = [];
    for (let d = -3; d <= 5.001; d += 0.25) {
      await giftFrame(gift.id, gift.step + d); await sleep(60);
      const info = await giftFrame(gift.id, gift.step + d);
      const clip = { x: Math.round(info.x - 60), y: Math.round(info.y - 80), width: 145, height: 125 };
      bgRows.push({ d, warm: await warmOf({ b64: await page.screenshot({ type: 'png', clip, encoding: 'base64' }), clip, lamps: info.lamps }) });
    }
    await ev(page, () => window.__v2.spinTo(0));
    const bgAt = (d) => { if (d <= bgRows[0].d) return bgRows[0].warm; for (let i = 1; i < bgRows.length; i++) if (d <= bgRows[i].d) { const a = bgRows[i - 1], b = bgRows[i], u = (d - a.d) / (b.d - a.d); return a.warm + (b.warm - a.warm) * u; } return bgRows[bgRows.length - 1].warm; };
    const k = await ev(page, () => window.__v2.keyScreen());
    await page.mouse.click(k.x, k.y); await page.mouse.move(5, 5);
    // 等到礼物差约 1.5 拍过线，然后连续截礼物四周（PNG 小图），直到拆开后 3 秒
    for (let i = 0; i < 600; i++) {
      const s = await ev(page, (gid) => { const v = window.__v2, p = v.props.find((q) => q.id === gid); return { pos: v.music ? v.music.pos() : 0, step: p.step, open: !!window.__nb.gift }; }, gift.id);
      const dd = ((s.step - s.pos) % 32 + 32) % 32;
      if (s.open || (s.pos > 4 && dd > 0 && dd < 1.6)) break;
      await sleep(100);
    }
    const frames = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 6000) {
      const info = await giftFrame(gift.id, null);
      const clip = { x: Math.round(info.x - 60), y: Math.round(info.y - 80), width: 145, height: 125 };
      const b64 = await page.screenshot({ type: 'png', clip, encoding: 'base64' });
      frames.push({ ...info, clip, b64 });
      if (frames.length % 2 === 0 || !info.open) await page.screenshot({ path: path.join(out, `${tagArg}_${String(frames.length).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 85, clip: { x: Math.round(info.x - 240), y: Math.round(info.y - 200), width: 420, height: 300 } });
      if (info.open && info.t - info.open > 3000) break;
    }
    // 每帧：亮（亮度 > 215）且偏暖（R − B > 40）的像素数，扣掉小灯灯头 40 px 以内；减掉同一拍位置的背景后多出 250 个以上算「看得见」
    for (const f of frames) { f.warm = await warmOf(f); delete f.b64; }
    const openT = frames.find((f) => f.open)?.open ?? null;
    const relD = (pos) => ((pos - gift.step + 16) % 32 + 32) % 32 - 16;   // 礼物过线后几拍
    const rows = frames.map((f) => { const d = relD(f.pos), bg = Math.round(bgAt(d)); return { dt: openT == null ? null : +((f.t - openT) / 1000).toFixed(2), d: +d.toFixed(2), warm: f.warm, bg, excess: f.warm - bg }; });
    let run = [], best = [];
    for (const r of rows) { if (r.dt != null && r.dt >= 0 && r.excess >= 250) { run.push(r); if (run.length > best.length) best = [...run]; } else run = []; }
    const pre = rows.filter((r) => r.dt != null && r.dt < 0);
    nb.giftReveal = { opened: openT != null, content: (await ev(page, () => window.__nb.gift))?.content ?? null, preOpenExcessMax: pre.length ? Math.max(...pre.map((r) => r.excess)) : null,
      background: bgRows.map((r) => `${r.d}:${r.warm}`).join(' '), frames: rows,
      visibleRun: best.length ? { frames: best.length, from: best[0].dt, to: best[best.length - 1].dt, span: +(best[best.length - 1].dt - best[0].dt).toFixed(2) } : null };
    nb.giftReveal.ok = !!(nb.giftReveal.visibleRun && nb.giftReveal.visibleRun.frames >= 3 && nb.giftReveal.visibleRun.span >= 1.3);
const post = nb.giftReveal.frames.filter((f) => f.dt != null && f.dt >= 0);
console.log(JSON.stringify({ tag: tagArg, ok: nb.giftReveal.ok, run: nb.giftReveal.visibleRun, preOpenExcessMax: nb.giftReveal.preOpenExcessMax, peakExcess: Math.max(...post.map((f) => f.excess)), frames: nb.giftReveal.frames.map((f) => `${f.dt}:${f.excess}`).join(' '), background: nb.giftReveal.background }));
await browser.close();
