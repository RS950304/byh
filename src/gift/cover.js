// 分享封面图（美术圣经 11.2、评审汇总 2.1）。画面 = 这个盒子的真实渲染，盒子占满、盖子上缘出画；
// 盖子夜空里写「给 某某」和信的第一句，盒身木面上是引导语、片名、「白也」朱印。
import * as THREE from 'three';
import { BOX } from '../world/box.js';
import { TITLE } from '../app/brand.js';
import { themeOf } from '../core/state.js';
import { TONES, FAR, softCloud } from './night.js';

const KAI = '"LXGW WenKai","霞鹜文楷",KaiTi,STKaiti,"Kaiti SC","楷体",serif';
export const COVER_SIZES = { '3:4': [1080, 1440], '16:9': [1920, 1080] };
/** 盒底正前方：取景用 */
export const BOX_FRONT = new THREE.Vector3(0, -3.1, 8.2);
const MIN_NAME = 92;                // 收件人最小字号（1080 宽的画布）
const BODY = 58;                    // 正文字号（不小于 56）
// 盖子夜空里要避开的东西（贴图坐标，同 world/box.js 的 LID_MOON、LID_HERO）：圣诞雪夜的满月、大雪的主星
const HAZARDS = { 0: { u: 0.70, v: 0.255, r: 0.085 }, 2: { u: 0.655, v: 0.285, r: 0.07 } };

/** 封面取景。竖图：俯角 46，转盘宽占画宽 88%，盒底贴着下缘；横图：盒子靠右，字在左。返回盖子夜空在画面上的外框（像素） */
export function coverAim({ director, world, ratio }, out) {
  const tall = ratio === '3:4';
  return (camera, aspect) => {
    const view = { w: 1000 * aspect, h: 1000, aspect };
    const lid = world.box.lid;
    if (tall) { lid.rotation.x = -THREE.MathUtils.degToRad(98); lid.scale.set(0.96, 1, 0.84); } else { lid.rotation.x = -THREE.MathUtils.degToRad(100); lid.scale.set(0.96, 1, 0.80); }
    world.stage.scale.setScalar(1.2);
    let p = tall
      ? director.fitDisc({ target: [0, 0, 0], pitch: 46, yaw: 0, dist: 50 }, 7.49, 0.88, 1, view)
      : director.fitDisc({ target: [0, 0, 0], pitch: 40, yaw: 0, dist: 50 }, 7.49, 0.50, 1, view);
    p = director.anchor(p, BOX_FRONT, tall ? 0.5 : 0.69, tall ? 0.985 : 0.975, view);
    director.place(camera, p, view);
    // 盖子夜空的外框、盒身木面的上下沿，给排字用
    lid.updateWorldMatrix(true, false);
    const v = new THREE.Vector3(), W = view.w, H = view.h, skyR = BOX.lidR - 0.58;
    const P = () => { v.project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
    const L = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      lid.localToWorld(v.set(Math.sin(a) * skyR, 0, -BOX.hingeZ + Math.cos(a) * skyR));
      const [x, y] = P();
      L.x0 = Math.min(L.x0, x / W); L.x1 = Math.max(L.x1, x / W); L.y0 = Math.min(L.y0, y / H); L.y1 = Math.max(L.y1, y / H);
    }
    out.lid = L;
    const hz = HAZARDS[out.theme];
    if (hz) {
      const at = (u) => { lid.localToWorld(v.set((u - 0.5) * 2 * skyR, 0, -BOX.hingeZ + (hz.v - 0.5) * 2 * skyR)); const [x, y] = P(); return [x / W, y / H]; };
      const c = at(hz.u), e = at(hz.u + hz.r);
      out.hazard = { x: c[0], y: c[1], r: (e[0] - c[0]) };                // 占画宽、画高的比例；r 按画宽
    }
    v.set(0, -0.05, BOX.outerR); out.wallTop = P()[1] / H;
    v.set(0, -BOX.height, BOX.outerR); out.wallBottom = P()[1] / H;
  };
}

function seal(g, x, y, s) {
  g.save();
  g.translate(x + s / 2, y + s / 2); g.rotate(-0.02); g.translate(-s / 2, -s / 2);
  g.fillStyle = '#E0483A';
  g.beginPath();
  if (g.roundRect) g.roundRect(0, 0, s, s, s * 0.12); else g.rect(0, 0, s, s);
  g.fill();
  g.strokeStyle = 'rgba(251,243,224,.85)'; g.lineWidth = s * 0.03;
  g.strokeRect(s * 0.09, s * 0.09, s * 0.82, s * 0.82);
  g.fillStyle = '#FBF3E0'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${s * 0.38}px ${KAI}`;
  g.fillText('白', s / 2, s * 0.31); g.fillText('也', s / 2, s * 0.7);
  g.restore();
}

/** 信的第一句：到第一个句末标点或换行为止 */
export function firstLine(text) {
  const s = String(text || '').trim();
  const m = /^[^。！？!?\n]*[。！？!?]?/.exec(s);
  return ((m && m[0]) || s).trim();
}
const NO_HEAD = /[，。！？、；：,.!?」』）)]/;      // 标点不放行首
/** 按每一行的宽折行；放不下时末行加省略号 */
function wrapTo(g, text, widths) {
  const lines = [];
  let cur = '', i = 0, over = false;
  for (const c of Array.from(text)) {
    if (cur && g.measureText(cur + c).width > widths[i] && !NO_HEAD.test(c)) {
      lines.push(cur); cur = c; i++;
      if (i >= widths.length) { over = true; break; }
    } else cur += c;
  }
  if (over) { const a = Array.from(lines[lines.length - 1]); while (a.length > 1 && g.measureText(a.join('') + '…').width > widths[widths.length - 1]) a.pop(); lines[lines.length - 1] = a.join('') + '…'; } else if (cur) lines.push(cur);
  return { lines, over };
}
const wrap = (g, text, width, max) => wrapTo(g, text, new Array(max).fill(width)).lines;

/** 在拍好的画面上排字。info：coverAim 算出来的外框与要避开的月亮 / 主星；info.theme 天气下标 */
export function paintCover(cv, letter, ratio, info = {}) {
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const tall = ratio === '3:4';
  const tone = TONES[info.theme] || TONES[0];
  g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  const font = (px) => { g.font = `${px}px ${KAI}`; };
  const lid = info.lid || { x0: 0.06, x1: 0.94, y0: -0.1, y1: 0.4 };
  // 竖图写在盖子夜空里；横图写在左边夜色里
  const boxW = tall ? Math.min(W * 0.84, (lid.x1 - lid.x0) * W * 0.9) : W * 0.36;
  const cx = tall ? W / 2 : W * 0.05 + boxW / 2;
  const title = info.title || (letter.to ? `给 ${letter.to}` : '给你');      // info.title：站点分享图直接写片名（tools/og.mjs）
  // 收件人：尽量大，不小于 MIN_NAME；放不下折成两行
  let fs = tall ? 132 : 128;
  let names;
  for (;;) {
    font(fs);
    names = [title];
    if (g.measureText(title).width <= boxW) break;
    if (fs <= MIN_NAME) { names = wrap(g, title, boxW, 2); break; }
    fs -= 4;
  }
  const nameW = Math.max(...names.map((n) => g.measureText(n).width));
  const line = firstLine(letter.text), sign = letter.from ? `—— ${letter.from}` : '';
  const ls = BODY, fromS = ls * 0.76;
  const gapN = fs * 1.1, gapB = ls * 1.3, gapT = ls * 0.56, gapF = fromS * 1.42;
  const nameH = fs * 0.86 + gapN * (names.length - 1);
  const block = (n) => nameH + (n ? gapT + gapB * n : 0) + (sign ? gapF : 0);
  const top = tall ? Math.max(0, lid.y0 * H) : H * 0.1, bot = tall ? lid.y1 * H - H * 0.03 : H * 0.72;
  const el = { x: ((lid.x0 + lid.x1) / 2) * W, y: ((lid.y0 + lid.y1) / 2) * H, rx: ((lid.x1 - lid.x0) / 2) * W, ry: ((lid.y1 - lid.y0) / 2) * H };
  /** 盖子夜空在高度 y 处的左右边，各留一点 */
  const span = (y) => { const hw = el.rx * Math.sqrt(Math.max(0, 1 - ((y - el.y) / el.ry) ** 2)) - 30; return [el.x - hw, el.x + hw]; };
  const hz = tall && info.hazard ? { x: info.hazard.x * W, y: info.hazard.y * H, r: info.hazard.r * W } : null;
  const hits = (y, h) => !!hz && y > hz.y - hz.r - 12 && y - h < hz.y + hz.r + 12;

  let rows = [], y0 = 0, from = null, dodge = false;
  // 有月亮 / 主星：正文排在它左边，每一行的宽随盖子的弧走，最多三行
  for (let n = 1; hz && line && n <= 3 && !dodge; n++) {
    const y = top + Math.max(H * 0.021, (bot - top - block(n)) * 0.36);
    if (hits(y + nameH, nameH) && cx + nameW / 2 > hz.x - hz.r) break;
    const at = (i) => {
      const b = y + nameH + gapT + gapB * (i + 1), s = span(b);
      const l = s[0], r = hits(b, ls * 0.85) ? Math.min(s[1], hz.x - hz.r - 24) : s[1];
      return { y: b, l, r, w: Math.min(r - l, boxW * 0.86) };
    };
    font(ls);
    const cells = Array.from({ length: n }, (_, i) => at(i));
    const t = wrapTo(g, line, cells.map((c) => c.w));
    if (t.over && n < 3) continue;
    const last = cells[t.lines.length - 1];
    let f = null;
    if (sign) {
      font(fromS);
      const b = last.y + gapF, s = span(b), r = hits(b, fromS) ? hz.x - hz.r - 24 : Math.min(s[1], hz.x);
      if (b > lid.y1 * H - 24 || r - Math.max(s[0], 0) < g.measureText(sign).width) break;
      f = { x: r, y: b, align: 'right', fs: fromS };
    }
    y0 = y; dodge = true; from = f;
    // 能居中就居中，碰到月亮才往左让，让得刚刚好
    font(ls);
    rows = t.lines.map((x, i) => { const c = cells[i], hw = g.measureText(x).width / 2; return { t: x, x: Math.max(c.l + hw, Math.min(cx, c.r - hw)), y: c.y }; });
  }
  if (!dodge) {
    font(ls);
    const body = line ? wrap(g, line, boxW * (tall ? 0.88 : 1), 2) : [];
    y0 = top + Math.max(H * (tall ? 0.026 : 0.045), (bot - top - block(body.length)) * 0.5);
    rows = body.map((t, i) => ({ t, x: tall ? cx : W * 0.05, y: y0 + nameH + gapT + gapB * (i + 1) }));
    if (sign) {
      const y = (rows.length ? rows[rows.length - 1].y : y0 + nameH) + gapF;
      font(fromS);
      const s = span(y), w = g.measureText(sign).width, k = tall ? Math.max(0.6, Math.min(1, (s[1] - s[0] + 30) / w)) : 1;       // 落款太长：缩到盖子里放得下
      from = !tall ? { x: W * 0.05, y, align: 'left', fs: fromS } : k < 1 ? { x: cx, y, align: 'center', fs: fromS * k } : { x: Math.min(cx + boxW * 0.42, s[1]), y, align: 'right', fs: fromS };
    }
    // 躲不开（称呼太长）：把月亮 / 主星压暗
    if (hz && rows.some((r) => hits(r.y, ls))) {
      const gr = g.createRadialGradient(hz.x, hz.y, 0, hz.x, hz.y, hz.r * 1.8);
      gr.addColorStop(0, `rgba(${tone},.6)`); gr.addColorStop(0.55, `rgba(${tone},.5)`); gr.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = gr; g.fillRect(hz.x - hz.r * 2, hz.y - hz.r * 2, hz.r * 4, hz.r * 4);
    }
  }
  const nameX = tall ? cx : W * 0.05, align = tall ? 'center' : 'left';
  const nameY = names.map((_, i) => y0 + fs * 0.86 + gapN * i);

  // 字后柔暗底：一团淡的椭圆（躲开月亮时不要，免得压到它），再贴着字形一层软云，星点压在下面
  if (!dodge) {
    const yb = from ? from.y : rows.length ? rows[rows.length - 1].y : y0 + nameH;
    g.save();
    g.translate(cx, (y0 + yb) / 2); g.scale(boxW * 0.66, (yb - y0) * 0.95);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(${tone},.5)`); gr.addColorStop(0.6, `rgba(${tone},.28)`); gr.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = gr; g.fillRect(-1, -1, 2, 2);
    g.restore();
  }
  g.textAlign = align;
  font(fs);
  softCloud(g, tone, 0.6, fs, () => names.forEach((n, i) => g.strokeText(n, nameX - FAR, nameY[i])));
  font(ls);
  softCloud(g, tone, 0.75, ls * 1.3, () => rows.forEach((r) => g.strokeText(r.t, r.x - FAR, r.y)));
  g.shadowColor = 'rgba(8,14,28,.8)'; g.shadowBlur = 16;
  g.fillStyle = g.strokeStyle = '#FBF3E0';
  font(fs);
  // 楷体笔画细，缩到 180 像素宽也要读得出：描粗一点
  g.lineWidth = fs * 0.022;
  names.forEach((n, i) => { g.strokeText(n, nameX, nameY[i]); g.fillText(n, nameX, nameY[i]); });
  g.shadowBlur = 10;
  font(ls); g.fillStyle = g.strokeStyle = '#F8ECD0'; g.lineWidth = ls * 0.022;
  for (const r of rows) { g.strokeText(r.t, r.x, r.y); g.fillText(r.t, r.x, r.y); }
  if (from) { font(from.fs); g.textAlign = from.align; g.fillStyle = 'rgba(251,243,224,.88)'; g.fillText(sign, from.x, from.y); }

  // 下缘：引导语两行、片名、朱印。竖图压在木盒正面上
  const s = tall ? 92 : 84, m = tall ? 46 : 44;
  const sx = W - m - s, sy = H - m - s;
  if (tall) {
    const gd = g.createLinearGradient(0, H * 0.86, 0, H);
    gd.addColorStop(0, 'rgba(20,14,16,0)'); gd.addColorStop(1, 'rgba(20,14,16,.66)');
    g.shadowBlur = 0; g.fillStyle = gd; g.fillRect(0, H * 0.86, W, H * 0.14);
  }
  g.shadowColor = 'rgba(8,14,28,.8)'; g.shadowBlur = 10; g.textAlign = 'left'; g.fillStyle = '#FBF3E0';
  font(tall ? 50 : 46);
  g.fillText('拧一下发条，听听看', m, H - m - (tall ? 46 : 44));
  if (!info.title) {
    font(tall ? 32 : 30); g.globalAlpha = 0.88;
    g.fillText('点开，按住钥匙转一圈', m, H - m);
    g.globalAlpha = 0.75; g.textAlign = 'right';
    g.fillText(TITLE, sx - 24, H - m);
    g.globalAlpha = 1;
  }
  g.shadowBlur = 0;
  seal(g, sx, sy, s);
  return { cv, nameSize: fs, bodySize: rows.length ? ls : 0, lines: names.length, dodge };
}

export function makeCover({ bridge, director, box, ratio = '3:4' }) {
  const [w, h] = COVER_SIZES[ratio];
  const info = { theme: themeOf(box) };
  const cv = bridge.snapshot(w, h, box, coverAim({ director, world: bridge.world, ratio }, info));
  const r = paintCover(cv, box.letter, ratio, info);
  return { url: cv.toDataURL('image/jpeg', 0.9), w, h, ratio, nameSize: r.nameSize, bodySize: r.bodySize, dodge: r.dodge };
}
