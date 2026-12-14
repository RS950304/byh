// [fb·p3] 明信片 + 二维码：微信里图片才是最自然的礼物形态（长按图片 →「发送给朋友」；收到的人长按 →「识别图中二维码」就拆开）。
//   一张 1080 × 1440 的竖卡（和人格卡同尺寸，手机一屏看全）。[fb·F1] 版式改成照片满版 + 邮票式二维码（见 drawPostcard）。
//   信的内容不上卡（拆开才看得到）。二维码编码完整礼物链接：M 级纠错，超过 21 版（链接约 600 字符以上，信写得很满）退到 L 级；边长按链接长短 340 / 400px（qrSide）。
//   微信识别引擎（OpenCV wechat_qrcode）实测：普通链接长边缩到 540 + JPEG q35 还能扫；最长链接（约 1150 字符）长边缩到 720 + q35 还能扫（微信发图默认不会压到这么小）。
import qrcode from 'qrcode-generator';
import { downscale, perforated } from '../ui/snap.js';

export const PC_W = 1080, PC_H = 1440;
const SERIF = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif';
const SANS = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", system-ui, sans-serif';
const INK = '#2E241A', INK2 = '#6E5D48', RED = '#9A4637', QR_INK = '#1F1812';   // [art·12-09] 红 = 蜡红（物料语言色板）

/** 二维码矩阵：{ n, dark(r, c) } */
export function qrMatrix(text) {
  let q = qrcode(0, 'M');
  q.addData(text, 'Byte'); q.make();
  if (q.getModuleCount() > 101) { q = qrcode(0, 'L'); q.addData(text, 'Byte'); q.make(); }   // 101 = 21 版：再大就换 L 级，省下的格子给每格留更多像素
  const n = q.getModuleCount();
  return { n, dark: (r, c) => q.isDark(r, c) };
}

function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function lcg(seed) { let a = (seed * 2654435761) >>> 0 || 1; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; }
/** 一行放不下就缩字号（最小 min） */
function fit(g, text, weight, size, family, maxW, min = 20) {
  let s = size;
  for (; s > min; s--) { g.font = `${weight} ${s}px ${family}`; if (g.measureText(text).width <= maxW) break; }
  return s;
}

/** [fb·F1] 二维码边长（含 4 格静区）：链接 ≤ 500 字符 340 像素，更长 400 像素。微信引擎实测（p20-feedback/f1-decode.py）：450–900 字符压到长边 720、JPEG q35 仍能扫；540 档和「960 + 模糊」只有短链接过（老版 520 像素时更宽裕） */
export const qrSide = (url) => (String(url || '').length <= 500 ? 340 : 400);

/**
 * 画明信片（[fb·F1] 新版式：照片做主视觉，二维码缩成右下角一枚邮票。docs/反馈五条方案.html 第四节）。
 *   上：这只盒子的照片满版（占卡高约 62–64%），下沿渐隐进纸里；蜡封压在照片和纸的交界。
 *   下：左「给 小满」「小燕子给你封了 / 一只八音盒」「拧一下钥匙，听听盒子里的冬天」+ 日期；右下一枚齿边邮票，里面是二维码 +「长按识别 · 拆开听听」。
 * @param shot   盒子截图 canvas（任意宽高比；可为 null → 深色占位）
 * @param seal   蜡封 Image / canvas（可为 null）
 * @param letter { to, from }
 * @param url    礼物链接（编进二维码）
 * @param paper  纸纹 Image（可为 null）
 */
export function drawPostcard({ shot, seal, letter, url, paper }) {
  const cv = document.createElement('canvas');
  cv.width = PC_W; cv.height = PC_H;
  const g = cv.getContext('2d');
  const W = PC_W, H = PC_H, M = 56;
  const to = String((letter && letter.to) || '').trim(), from = String((letter && letter.from) || '').trim();
  const QS = qrSide(url), SP = 18, CAP = 50;              // 二维码边长、邮票白边、邮票底下那行字
  const SW = QS + SP * 2, SH = QS + SP * 2 + CAP;          // 邮票外框
  const SX = W - M + 8 - SW, SY = H - M + 8 - SH;          // 邮票左上角（往右下多贴一点）
  const HERO = Math.min(920, SY + 34);                      // 照片高：大码时照片让一点

  // 纸
  const pg = g.createRadialGradient(W / 2, H * 0.75, 100, W / 2, H * 0.75, H * 0.7);
  pg.addColorStop(0, '#FBF3E0'); pg.addColorStop(1, '#EBDDBF');   // [art·12-09] 和信纸、守盒人卡同一张纸
  g.fillStyle = pg; g.fillRect(0, 0, W, H);
  if (paper) { g.globalAlpha = 0.5; g.fillStyle = g.createPattern(paper, 'repeat'); g.fillRect(0, 0, W, H); g.globalAlpha = 1; }

  // 上：照片满版（cover 裁切；比照片窄的竖屏截图，两边拉这帧边上的背景柔焦补齐）
  const ph = document.createElement('canvas'); ph.width = W; ph.height = HERO;
  const pgc = ph.getContext('2d');
  if (shot && shot.width > 0) {
    const a = W / HERO, sa = shot.width / shot.height;
    if (sa >= a * 0.97) {
      const cw = Math.min(shot.width, shot.height * a), ch = cw / a, sx = (shot.width - cw) / 2, sy = Math.max(0, Math.min(shot.height - ch, (shot.height - ch) * 0.45));
      const crop = document.createElement('canvas'); crop.width = Math.round(cw); crop.height = Math.round(ch);
      crop.getContext('2d').drawImage(shot, sx, sy, cw, ch, 0, 0, crop.width, crop.height);
      pgc.drawImage(crop.width > W * 1.5 ? downscale(crop, W, HERO) : crop, 0, 0, W, HERO);
    } else {
      const dw = Math.round(HERO * sa), strip = Math.max(2, Math.round(shot.width * 0.05));
      for (const [sx, dx] of [[0, 0], [shot.width - strip, W / 2]]) {
        const tiny = document.createElement('canvas'); tiny.width = 6; tiny.height = 24;
        const tg = tiny.getContext('2d'); tg.imageSmoothingQuality = 'high';
        tg.drawImage(shot, sx, 0, strip, shot.height, 0, 0, 6, 24);
        pgc.save(); pgc.imageSmoothingQuality = 'high'; pgc.drawImage(tiny, 0.5, 0.5, 5, 23, dx, 0, W / 2, HERO); pgc.restore();
      }
      const fg = downscale(shot, dw, HERO), fk = Math.round(dw * 0.12);
      const fgc = fg.getContext('2d'); fgc.globalCompositeOperation = 'destination-in';
      const lg = fgc.createLinearGradient(0, 0, dw, 0);
      lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(fk / dw, 'rgba(0,0,0,1)'); lg.addColorStop(1 - fk / dw, 'rgba(0,0,0,1)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
      fgc.fillStyle = lg; fgc.fillRect(0, 0, dw, HERO);
      pgc.drawImage(fg, (W - dw) / 2, 0);
    }
  } else {
    const rg = pgc.createRadialGradient(W / 2, HERO * 0.45, 20, W / 2, HERO * 0.45, W * 0.7);
    rg.addColorStop(0, '#24504c'); rg.addColorStop(1, '#153633');   // [art·12-09] 深绿绒 pgc.fillStyle = rg; pgc.fillRect(0, 0, W, HERO);
  }
  // 下沿 70 像素渐隐进纸里（照片和背面是一张纸，不是贴上去的相片）
  pgc.globalCompositeOperation = 'destination-in';
  const fade = pgc.createLinearGradient(0, 0, 0, HERO);   // 一次画满：destination-in 没画到的地方会被清掉
  fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop((HERO - 90) / HERO, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  pgc.fillStyle = fade; pgc.fillRect(0, 0, W, HERO);
  g.drawImage(ph, 0, 0);

  // 蜡封：压在照片和纸的交界（左下）
  if (seal) {
    const s = 176;
    g.save(); g.shadowColor = 'rgba(40,10,6,.35)'; g.shadowBlur = 14; g.shadowOffsetY = 5;
    g.drawImage(seal, M - 18, HERO - s * 0.8, s, s); g.restore();
  }

  // 右下：齿边邮票 + 二维码（白底、4 格静区，模块取整像素）
  const qr = qrMatrix(url);
  const st = perforated(SW, SH, 7, 22, (sg) => {
    sg.fillStyle = '#FFFDF6'; sg.fillRect(0, 0, SW, SH);
    sg.strokeStyle = 'rgba(160,124,70,.35)'; sg.lineWidth = 1.5; sg.strokeRect(SP - 7.5, SP - 7.5, QS + 15, QS + 15);
  });
  g.save(); g.shadowColor = 'rgba(60,40,20,.22)'; g.shadowBlur = 12; g.shadowOffsetY = 3; g.drawImage(st, SX, SY); g.restore();
  const QX = SX + SP, QY = SY + SP, cell = QS / (qr.n + 8);
  const edge = (i) => Math.round((i + 4) * cell);
  g.fillStyle = QR_INK;
  for (let r = 0; r < qr.n; r++) for (let c = 0; c < qr.n; c++) if (qr.dark(r, c)) { const x0 = edge(c), y0 = edge(r); g.fillRect(QX + x0, QY + y0, edge(c + 1) - x0, edge(r + 1) - y0); }
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = INK; g.font = `600 26px ${SERIF}`;
  g.fillText('长按识别 · 拆开听听', SX + SW / 2, SY + SH - 22);

  // 左：收件人 / 寄件人
  const LX = M + 8, LW = SX - 44 - LX;
  g.textAlign = 'left';
  let y = HERO + 78;
  g.fillStyle = INK2; g.font = `26px ${SANS}`; g.fillText(to ? '给' : '给你', LX, y);
  if (to) {
    y += 12;
    const fs = fit(g, to, 700, 76, SERIF, LW);
    g.fillStyle = INK; g.font = `700 ${fs}px ${SERIF}`; g.fillText(to, LX, y + fs);
    y += fs + 16;
  } else y += 12;
  g.strokeStyle = 'rgba(110,93,72,.4)'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(LX, y + 4); g.lineTo(LX + LW, y + 4); g.stroke();
  y += 62;
  const who = from || '有人';
  g.font = `600 40px ${SERIF}`;
  const lines = g.measureText(`${who}给你封了`).width <= LW ? [`${who}给你封了`, '一只八音盒'] : [who, '给你封了一只八音盒'];
  const fs = Math.min(fit(g, lines[0], 600, 40, SERIF, LW, 26), fit(g, lines[1], 600, 40, SERIF, LW, 26));
  g.fillStyle = INK; g.font = `600 ${fs}px ${SERIF}`;
  g.fillText(lines[0], LX, y); y += Math.round(fs * 1.4);
  g.fillText(lines[1], LX, y);
  y += 56;
  g.fillStyle = INK2; g.font = `26px ${SANS}`;
  if (g.measureText('拧一下钥匙，听听盒子里的冬天').width <= LW) g.fillText('拧一下钥匙，听听盒子里的冬天', LX, y);
  else { g.fillText('拧一下钥匙，', LX, y); g.fillText('听听盒子里的冬天', LX, y + 38); }
  g.fillStyle = RED; g.font = `600 26px ${SERIF}`; g.fillText('二〇二六 · 圣诞', LX, H - M - 4);
  g.fillStyle = 'rgba(110,93,72,.75)'; g.font = `22px ${SERIF}`; g.fillText('拧 给 你 听', LX + 230, H - M - 4);

  // 一点细雪（固定随机：同一封礼物每次存出来一样；不落在邮票上）
  const R = lcg(url.length * 31 + (to.length << 4) + from.length);
  for (let i = 0; i < 46; i++) {
    const x = R() * W, yy = R() * H, rr = 1 + R() * R() * 3;
    if (x > SX - 20 && yy > SY - 20) continue;
    g.globalAlpha = 0.25 + R() * 0.35; g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(x, yy, rr, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  return cv;
}

// —— 面板：卡显示成 <img>（电脑点「存成图片」，手机长按存 / 直接发给朋友）——
const CSS = `
#pc-card { position: fixed; inset: 0; z-index: 41; display: flex; overflow-y: auto; padding: max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom)); box-sizing: border-box;
  background: radial-gradient(ellipse at 50% 45%, rgba(8,20,20,.93), rgba(3,8,10,.97)); opacity: 0; pointer-events: none; transition: opacity .45s ease; touch-action: pan-y; overscroll-behavior: contain; }
#pc-card.on { opacity: 1; pointer-events: auto; }
#pc-card .pc-col { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 16px; transform: translateY(10px); transition: transform .5s cubic-bezier(.2,.8,.3,1); }
#pc-card.on .pc-col { transform: none; }
#pc-card .pc-img { flex: none; height: min(calc(100vh - 150px), calc((100vw - 28px) * 4 / 3)); aspect-ratio: 3 / 4; border-radius: 10px; overflow: hidden; box-shadow: 0 0 0 1px rgba(201,172,112,.65), 0 24px 70px rgba(0,0,0,.6); }
#pc-card .pc-img img { width: 100%; height: 100%; display: block; -webkit-touch-callout: default; user-select: auto; }
#pc-card .pc-row { display: flex; gap: 12px; align-items: center; justify-content: center; flex-wrap: wrap; }
#pc-card button, #pc-card a.pc-btn { height: 38px; padding: 0 18px; border-radius: 19px; font-family: var(--sans, sans-serif); font-size: 14px; letter-spacing: .1em; color: var(--ice, #EDF4ED); text-decoration: none; display: inline-flex; align-items: center;
  border: 1px solid rgba(201,172,112,.7); background: linear-gradient(180deg, rgba(40,72,71,.95), rgba(14,34,33,.97)); box-shadow: inset 0 1px 0 rgba(255,244,214,.12); cursor: pointer; -webkit-tap-highlight-color: transparent; white-space: nowrap; }
#pc-card .pc-save { height: 40px; padding: 0 24px; font-family: var(--serif, serif); font-weight: 600; font-size: 15px; letter-spacing: .2em; border-color: var(--gold-hi, #F2D79A); box-shadow: inset 0 1px 0 rgba(255,244,214,.2), 0 0 0 3px rgba(9,27,29,.5), 0 0 0 4px rgba(201,172,112,.35); }
#pc-card .pc-hint { max-width: 30em; text-align: center; font-size: 12.5px; line-height: 1.6; color: var(--ice2, #B8C9C0); letter-spacing: .04em; }
#pc-card .pc-hint b { color: var(--gold-hi, #F2D79A); font-weight: 600; }
#pc-card .pc-back { display: none; position: fixed; left: max(12px, env(safe-area-inset-left)); top: max(12px, env(safe-area-inset-top)); height: 36px; padding: 0 14px 0 10px; z-index: 2; }
@media (max-width: 640px) { #pc-card .pc-back { display: inline-flex; } #pc-card { padding-top: calc(max(14px, env(safe-area-inset-top)) + 44px); } #pc-card .pc-img { height: auto; width: calc(100vw - 28px); } }
`;

/**
 * 挂一个明信片面板。o.render() → Promise<canvas>（调用时现画）；o.name() → 文件名；o.wechat 是否在微信里；o.onToggle(open)
 * 返回 { open(), close(), get open }
 */
export function mountPostcard(o) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const el = (t, cls, text) => { const e = document.createElement(t); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const panel = el('div'); panel.id = 'pc-card';
  const col = el('div', 'pc-col');
  const box = el('div', 'pc-img');
  const row = el('div', 'pc-row');
  const save = el('a', 'pc-btn pc-save', '存成图片');
  const close = el('button', '', '收起'); close.type = 'button';
  const back = el('button', 'pc-back', '‹ 返回'); back.type = 'button';
  const coarse = matchMedia('(pointer: coarse)').matches;
  const hint = el('div', 'pc-hint');
  if (o.wechat) hint.innerHTML = '长按图片，选<b>「发送给朋友」</b>或<b>「保存图片」</b><br>对方长按图里的二维码就能拆开';
  else if (coarse) hint.innerHTML = '长按图片存到相册，再发给 ta<br>对方用微信长按二维码就能拆开';
  else hint.innerHTML = '存下来发给 ta：对方用微信长按图里的二维码就能拆开';
  if (o.wechat) row.append(close); else row.append(save, close);
  col.append(box, row, hint);
  panel.append(back, col);
  document.body.appendChild(panel);
  const stop = (ev) => ev.stopPropagation();
  for (const t of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'click', 'touchstart']) panel.addEventListener(t, stop, { passive: true });
  panel.addEventListener('click', (ev) => { if (ev.target === panel) hide(); });
  close.addEventListener('click', () => hide());
  back.addEventListener('click', () => hide());
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel.classList.contains('on')) hide(); });

  let url = null, seq = 0;
  async function show() {
    const my = ++seq;
    const cv = await o.render();
    if (my !== seq || !cv) return false;
    const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.93));
    if (my !== seq || !blob) return false;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    const img = new Image(); img.alt = '明信片'; img.src = url;
    await img.decode().catch(() => {});
    box.replaceChildren(img);
    save.href = url; save.download = `${o.name()}.jpg`;
    panel.scrollTop = 0;
    panel.classList.add('on');
    if (o.onToggle) o.onToggle(true);
    return true;
  }
  function hide() {
    if (!panel.classList.contains('on')) return;
    seq++;
    panel.classList.remove('on');
    if (o.onToggle) o.onToggle(false);
  }
  return { open: show, close: hide, get isOpen() { return panel.classList.contains('on'); }, get img() { return box.querySelector('img'); } };
}
