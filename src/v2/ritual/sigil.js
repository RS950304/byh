// [fb·p2b] 蜡封（玩家反馈：「封印的章太丑，参考西方蜡封」）。替换原来的「36 个均匀凸起的瓶盖 + 细线小太阳 + 4 个小点」。
//   底 = Codex 出的不规则酒红蜡池（public/ui/postcard/seal/wax_pool_1..4.webp，平的、没有花纹）；
//   中心 = 程序化压纹：落款的花押字（monogramOf），没有落款 = 一枚雪花；外加一道细圈。压纹 = 错开的暗影 + 反方向的亮边。
//   压下那一刻：蜡池外圈挤出来一点（1 → 1.06），高光层跟着挪。
//   不看人格（人格只给做的人看，12-05 用户）：同一个落款 → 同一枚印。落款在链接里，收礼端按它重画，一模一样。
//   [fb·F1] 图章可选（docs/反馈五条方案.html 第三节）：星星（新封的默认）/ 松枝 / 雪花 / 署名首字（落款里的候选字，点着换）。选择进链接（codec3 第二扩展块 SEAL）；
//     链接里没有这个字段 = 老规则（落款猜字，没落款 = 雪花），已经发出去的礼物看起来不变。
//   全流程只用这一枚：写信角落、盖印、完成页、拆封确认、收礼端裂开的两半（canvas → dataURL）、底座上的 3D 蜡封（同一个花押的浮雕）。
import * as THREE from 'three';
import { PropKit, lumpSphere, TRS, ROW } from '../../../lab/props/kit.js';
import { art } from '../ui/dock.js';

const TAU = Math.PI * 2;
const PREFIX = '阿小老大';
const HAN = /\p{Script=Han}/u;
const LETTER = /\p{L}/u;

/**
 * 落款 → 花押：{ chars: ['森'] | ['A', 'S'], han: bool } | null（空 / 没有字母 = 用雪花）
 *   拉丁等拼音文字：每个词的首字母，至多 2 个，大写；中文：「阿 / 小 / 老 / 大」开头取第二个字，否则取第一个字。
 */
export function monogramOf(from) {
  const s = String(from || '').trim();
  if (!s) return null;
  const cs = [...s];
  if (HAN.test(cs[0])) {
    const hs = cs.filter((c) => HAN.test(c));
    const c = hs.length >= 2 && PREFIX.includes(hs[0]) ? hs[1] : hs[0];
    return { chars: [c], han: true };
  }
  const words = s.split(/[\s·._\-]+/u).map((w) => [...w].find((c) => LETTER.test(c))).filter(Boolean);
  if (!words.length) {
    const h = cs.find((c) => HAN.test(c));
    return h ? { chars: [h], han: true } : null;
  }
  return { chars: words.slice(0, 2).map((c) => c.toLocaleUpperCase()), han: false };
}

/**
 * [fb·F1] 「署名首字」的候选：{ list: [{ chars, han }]（最多 4 个）, def: 老规则默认选第几个 }。
 *   中文：落款里的汉字（去重、按出现顺序）；默认 = monogramOf 的取法（阿 / 小 / 老 / 大开头取第二个）。
 *   拼音文字：只有一个候选（词首字母，至多 2 个）。没有可用的字 = 空表。
 */
export function sealChars(from) {
  const mono = monogramOf(from);
  if (!mono) return { list: [], def: 0 };
  if (!mono.han) return { list: [mono], def: 0 };
  const hs = [];
  for (const c of String(from || '').trim()) if (HAN.test(c) && !hs.includes(c)) hs.push(c);
  const list = hs.slice(0, 4).map((c) => ({ chars: [c], han: true }));
  const def = Math.max(0, list.findIndex((m) => m.chars[0] === mono.chars[0]));
  return { list, def };
}

/**
 * 一枚印的规格：图案 + 用哪一摊蜡、转多少（按落款算哈希：同一个落款永远同一摊蜡）。
 *   pick（[fb·F1]）= { style: 'star' | 'pine' | 'snow' | 'initial', idx? } | null。null = 老规则（落款猜字，没落款 = 雪花）。
 *   返回 { mono（花押 | null）, emblem（'star' | 'pine' | 'snow' | null：有 mono 时 null）, style（pick 的 style | null）, idx, pool, rot, key }
 */
export function sealSpec(from, pick = null) {
  let mono = null, emblem = null, idx = null;
  const style = pick && ['star', 'pine', 'snow', 'initial'].includes(pick.style) ? pick.style : null;
  if (!style) mono = monogramOf(from);
  else if (style === 'initial') {
    const c = sealChars(from);
    if (c.list.length) { idx = Math.max(0, Math.min(c.list.length - 1, Number.isInteger(pick.idx) ? pick.idx : c.def)); mono = c.list[idx]; }
  } else emblem = style;
  if (!mono && !emblem) emblem = 'snow';
  let h = 2166136261;
  for (const c of String(from || '').trim()) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
  return { mono, emblem, style, idx, pool: h % 4, rot: ((h >>> 8) % 360) * Math.PI / 180, key: `${mono ? mono.chars.join('') : emblem === 'snow' ? '*' : emblem}|${h % 4}|${(h >>> 8) % 360}` };
}

// —— 素材（Codex）：4 摊蜡、一层高光、一滴蜡、黄铜印 ——
const ART_FILES = { pools: [1, 2, 3, 4].map((i) => `seal/wax_pool_${i}.webp`), sheen: 'seal/wax_sheen.webp', drip: 'seal/wax_drip.webp', stamp: 'seal/seal_stamp.webp' };   // [perf·12-06] WebP：0.95MB → 0.13MB
export const sealArt = { pools: [null, null, null, null], sheen: null, drip: null, stamp: null, url: {} };
const img = (u) => new Promise((res) => { if (!u) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; });
let artP = null;
/** 预载（[perf·12-06] 不再一加载模块就取：开场不抢带宽。ritual/index.js 决定什么时候取；画之前 await 一下，到不了就用程序画的蜡池兜底） */
export function loadSealArt() {
  if (artP) return artP;
  artP = Promise.all([
    ...ART_FILES.pools.map((f, i) => art(f).then((u) => img(u)).then((im) => { sealArt.pools[i] = im; })),
    art(ART_FILES.sheen).then((u) => img(u)).then((im) => { sealArt.sheen = im; }),
    art(ART_FILES.drip).then((u) => { sealArt.url.drip = u; return img(u); }).then((im) => { sealArt.drip = im; }),
    art(ART_FILES.stamp).then((u) => { sealArt.url.stamp = u; return img(u); }).then((im) => { sealArt.stamp = im; }),
  ]).then(() => sealArt);
  return artP;
}

// 字体：衬线优先；安卓多半只有 Noto Sans / Serif CJK，退到 serif / sans 也读得出（p9-phase2b/fonts.mjs 走查）。可改（走查模拟回退字体用）
export const SEAL_FONTS = { han: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif', lat: '"Cormorant Garamond", Georgia, "Times New Roman", "Noto Serif", serif' };

/** 压纹的形状（白色蒙版，画在 S × S 的画布上，印面半径 = S * 0.5） */
const maskCache = new Map();
function emblemMask(spec, S) {
  const k = `${spec.key}|${S}`;
  if (maskCache.has(k)) return maskCache.get(k);
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const R = S / 2;
  g.fillStyle = g.strokeStyle = '#fff';
  // 一道细圈 + 一圈小珠（西式印面的边）
  g.lineWidth = S * 0.022;
  g.beginPath(); g.arc(R, R, R * 0.9, 0, TAU); g.stroke();
  for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU; g.beginPath(); g.arc(R + Math.cos(a) * R * 0.79, R + Math.sin(a) * R * 0.79, S * 0.012, 0, TAU); g.fill(); }
  const m = spec.mono;
  if (m) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (m.han) {
      const fs = m.chars.length > 1 ? R * 0.62 : R * 1.02;
      g.font = `700 ${fs}px ${SEAL_FONTS.han}`;
      m.chars.forEach((ch, i) => g.fillText(ch, R, R + (m.chars.length > 1 ? (i - 0.5) * fs * 0.98 : fs * 0.04)));
    } else {
      const txt = m.chars.join('');
      let fs = txt.length > 1 ? R * 0.86 : R * 1.12;
      g.font = `italic 700 ${fs}px ${SEAL_FONTS.lat}`;
      const w = g.measureText(txt).width;
      if (w > R * 1.3) { fs *= (R * 1.3) / w; g.font = `italic 700 ${fs}px ${SEAL_FONTS.lat}`; }
      g.fillText(txt, R, R + fs * 0.06);
    }
  } else if (spec.emblem === 'star') {
    // [fb·F1] 星星：五角星（略胖的内径，浮雕读得清）+ 中心一点暗刻的小星芒
    const ro = R * 0.6, ri = R * 0.27;
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? ri : ro; const x = R + Math.cos(a) * r, y = R + Math.sin(a) * r * 1.0 + R * 0.03; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.closePath(); g.lineJoin = 'round'; g.lineWidth = S * 0.02; g.fill(); g.stroke();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(R, R + R * 0.03, R * 0.07, 0, TAU); g.fill();
    g.globalCompositeOperation = 'source-over';
  } else if (spec.emblem === 'pine') {
    // [fb·F1] 松枝：主枝 + 一根侧枝（Y 形，像折下来的一小枝），针叶两侧张开、梢上渐短；枝根挂两颗分开的小松果
    g.lineCap = 'round'; g.lineJoin = 'round';
    const curve = (x0, y0, x1, y1, bend) => (t) => [R + (x0 + (x1 - x0) * t + bend * Math.sin(t * Math.PI) * (y1 - y0) * 0.25) * R, R + (y0 + (y1 - y0) * t - bend * Math.sin(t * Math.PI) * (x1 - x0) * 0.25) * R];
    const main = curve(-0.26, 0.66, 0.36, -0.56, 0.5), side = curve(-0.1, 0.3, -0.56, -0.2, -0.5);
    const twig = (f, t0, n, L0, w) => {
      g.lineWidth = S * w;
      g.beginPath(); for (let i = 0; i <= 24; i++) { const [x, y] = f(i / 24); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
      g.lineWidth = S * 0.024;
      for (let i = 0; i < n; i++) {
        const t = t0 + (i / (n - 1)) * (0.98 - t0), [x, y] = f(t), [x2, y2] = f(Math.min(1, t + 0.02));
        const a = Math.atan2(y2 - y, x2 - x), L = R * L0 * (t > 0.75 ? 1 - (t - 0.75) * 2.2 : 1);
        for (const sd of [-1, 1]) { const b = a + sd * 1.0; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * L, y + Math.sin(b) * L); g.stroke(); }
      }
    };
    twig(main, 0.42, 9, 0.22, 0.044);
    twig(side, 0.25, 6, 0.18, 0.034);
    for (const [cx, cy, rot] of [[-0.34, 0.5, 0.5], [-0.1, 0.58, -0.25]]) {   // 松果：细长的卵形，尖朝下
      g.save(); g.translate(R + cx * R, R + cy * R); g.rotate(rot);
      g.beginPath(); g.moveTo(0, -R * 0.1); g.bezierCurveTo(R * 0.1, -R * 0.1, R * 0.07, R * 0.1, 0, R * 0.15); g.bezierCurveTo(-R * 0.07, R * 0.1, -R * 0.1, -R * 0.1, 0, -R * 0.1); g.fill();
      g.restore();
    }
  } else {
    // 雪花：六臂，每臂两对小枝
    g.lineCap = 'round'; g.lineWidth = S * 0.055;
    for (let k2 = 0; k2 < 6; k2++) {
      const a = (k2 / 6) * TAU - Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
      g.beginPath(); g.moveTo(R, R); g.lineTo(R + ca * R * 0.58, R + sa * R * 0.58); g.stroke();
      for (const [t, L] of [[0.3, 0.17], [0.46, 0.11]]) for (const sd of [-1, 1]) {
        const b = a + sd * 0.75;
        g.beginPath(); g.moveTo(R + ca * R * t, R + sa * R * t); g.lineTo(R + ca * R * t + Math.cos(b) * R * L, R + sa * R * t + Math.sin(b) * R * L); g.stroke();
      }
    }
    g.beginPath(); g.arc(R, R, R * 0.09, 0, TAU); g.fill();
  }
  maskCache.set(k, c);
  return c;
}
/** 蒙版染色：同形状、单一颜色的一张 */
function tinted(mask, color) {
  const c = document.createElement('canvas'); c.width = mask.width; c.height = mask.height;
  const g = c.getContext('2d');
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  return c;
}

/** 程序画的蜡池（素材没到时的兜底）：圆润的不规则外缘 + 径向渐变 */
function fallbackPool(g, cx, cy, r, seed) {
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const N = 7, ph = [];
  for (let i = 0; i < N; i++) ph.push([rnd() * TAU, 0.04 + rnd() * 0.05]);
  g.beginPath();
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * TAU; let k = 1;
    for (let j = 0; j < 3; j++) k += ph[j][1] * Math.sin(a * (j + 3) + ph[j][0]);
    const x = cx + Math.cos(a) * r * k, y = cy + Math.sin(a) * r * k; i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath();
  const w = g.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.1);
  w.addColorStop(0, '#b0503f'); w.addColorStop(0.6, '#873D32'); w.addColorStop(1, '#4e1d16');
  g.fillStyle = w; g.fill();
}

/**
 * 2D：在 (cx, cy) 画一枚半径 r（印面半径；蜡池本身外扩约 1.45 倍）的蜡封。
 *   press 0..1 = 压下去的程度（0 = 只有一摊蜡、没有花纹）；rim = 外圈挤出的程度（0..1，压下时 1 → 1.06）；sheen 0..1 = 高光挪的程度
 */
export function drawSeal(g, cx, cy, r, spec, { press = 1, rim = press, sheen = press, shadow = true } = {}) {
  g.save();
  const pool = sealArt.pools[spec.pool] || sealArt.pools.find(Boolean);
  const k = 1 + 0.06 * Math.max(0, Math.min(1, rim));
  const D = r * 3.2 * k;   // 蜡池图（裁到外缘 + 4% 边）里平的中心约占 60%：印面半径 r 落在平面里
  g.translate(cx, cy);
  if (shadow) { g.shadowColor = 'rgba(30,10,6,.45)'; g.shadowBlur = r * 0.16; g.shadowOffsetY = r * 0.07; }
  if (pool) { g.save(); g.rotate(spec.rot); g.drawImage(pool, -D / 2, -D / 2, D, D); g.restore(); }
  else fallbackPool(g, 0, 0, r * 1.3 * k, spec.pool + 3);
  g.shadowColor = 'transparent';
  if (press > 0) {
    const a = Math.min(1, press);
    // 印面压下去的一圈浅坑：上沿暗、下沿亮
    g.globalAlpha = a;
    g.lineWidth = r * 0.07;
    g.strokeStyle = 'rgba(48,10,6,.42)'; g.beginPath(); g.arc(-r * 0.012, -r * 0.02, r * 0.97, Math.PI * 0.85, Math.PI * 1.95); g.stroke();
    g.strokeStyle = 'rgba(255,200,180,.22)'; g.beginPath(); g.arc(r * 0.012, r * 0.02, r * 0.97, Math.PI * -0.15, Math.PI * 0.85); g.stroke();
    // 花押 / 雪花浮雕：先暗影（右下）、再亮边（左上）、最后本体（略亮的蜡色）
    const S = Math.max(64, Math.ceil(r * 2));
    const m = emblemMask(spec, S);
    const d = Math.max(1, r * 0.035);
    const draw = (cv, dx, dy) => g.drawImage(cv, -r + dx, -r + dy, r * 2, r * 2);
    draw(tinted(m, 'rgba(40,8,4,.75)'), d, d * 1.2);
    draw(tinted(m, 'rgba(255,205,185,.55)'), -d * 0.8, -d);
    const body = tinted(m, '#9a4637');
    draw(body, 0, 0);
    g.globalAlpha = a * 0.5;
    draw(tinted(m, '#b85a49'), -d * 0.3, -d * 0.35);
    g.globalAlpha = 1;
  }
  // 高光层（加法）：压下时往右下挪一点
  if (sealArt.sheen) {
    const sh = Math.max(0, Math.min(1, sheen));
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.3 + 0.09 * sh;   // [art·12-09] 半哑光蜡：高光暗四成、小一圈（原 0.5 + 0.15·sh、满尺寸，照片级油亮，放在哑光纸上最跳）
    const off = r * 0.08 * sh, Ds = D * 0.85;
    g.drawImage(sealArt.sheen, -Ds / 2 + off, -Ds / 2 + off, Ds, Ds);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }
  g.restore();
}

/** 画到一张新 canvas 上：px = 边长（整摊蜡都在里面） */
export function sealCanvas(spec, px = 240, o = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  drawSeal(c.getContext('2d'), px / 2, px / 2, px / 3.45, spec, o);
  return c;
}
const urlCache = new Map();
/** dataURL（<img> 用；同一枚印缓存） */
export async function sealDataURL(spec, px = 192) {
  await loadSealArt();
  const k = `${spec.key}|${px}`;
  if (!urlCache.has(k)) urlCache.set(k, sealCanvas(spec, px, { press: 1 }).toDataURL('image/png'));
  return urlCache.get(k);
}
/** 裂成两半的那枚（拆封确认用）：左右两块错开一点，各自转一下 */
export async function brokenDataURL(spec, px = 192) {
  await loadSealArt();
  const src = sealCanvas(spec, px, { press: 1 });
  const c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d');
  for (const dir of [-1, 1]) {
    g.save();
    g.translate(px / 2 + dir * px * 0.035, px / 2 + px * 0.01);
    g.rotate(dir * 0.09);
    g.translate(-px / 2, -px / 2);
    crackClip(g, px, dir);
    g.drawImage(src, 0, 0);
    g.restore();
  }
  return c.toDataURL('image/png');
}
/** 裂缝（锯齿，从上到下）：dir < 0 = 左半，> 0 = 右半 */
export function crackClip(g, W, dir) {
  const pts = [[0.53, 0], [0.47, 0.22], [0.56, 0.4], [0.45, 0.58], [0.55, 0.78], [0.5, 1]];
  g.beginPath();
  g.moveTo(dir < 0 ? 0 : W, 0);
  for (const [x, y] of pts) g.lineTo(x * W, y * W);
  g.lineTo(dir < 0 ? 0 : W, W);
  g.closePath();
  g.clip();
}

/**
 * 3D：底座正面的蜡封（本地：印面朝 +z，印面半径约 0.8，厚约 0.2）。mat = 立件笔触材质（propMaterial('m2', { instance: true })），
 *   酒红蜡（ROW.RED）+ 一道凸圈 + 花押 / 雪花的浮雕（蒙版按行切成小条拼起来：同一份材质、一次绘制，不加着色器程序）。
 */
export function buildSeal(spec, mat, { low = false } = {}) {
  const kit = new PropKit();
  const WAX = { row: ROW.RED, ofs: 0.12, gloss: 0.4, glow: 0.05 };     // [art·12-09] 半哑光（原 gloss 0.55 / 0.7）
  const RAISE = { row: ROW.RED, ofs: 0.34, gloss: 0.5, glow: 0.08 };
  kit.add(lumpSphere(1, { detail: low ? 2 : 3, amp: 0.1, freq: 2.0, seed: 7 + spec.pool }), WAX, TRS(0, 0, 0, 0, 0, spec.rot, 1.12, 1.12, 0.15));
  kit.add(new THREE.TorusGeometry(0.8, 0.04, 6, low ? 32 : 48), RAISE, TRS(0, 0, 0.13));
  if (typeof document !== 'undefined') {
    const N = low ? 28 : 40, m = emblemMask(spec, N * 4);
    const c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'); g.drawImage(m, 0, 0, N, N);
    const px = g.getImageData(0, 0, N, N).data;
    const cell = (0.8 * 2) / N;
    for (let y = 0; y < N; y++) {
      let run = -1;
      for (let x = 0; x <= N; x++) {
        const on = x < N && px[(y * N + x) * 4 + 3] > 110 && Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) < N * 0.44;   // 外圈的小珠不要（圆环已有）
        if (on && run < 0) run = x;
        if (!on && run >= 0) {
          const x0 = (run / N) * 1.6 - 0.8, x1 = (x / N) * 1.6 - 0.8, yy = 0.8 - ((y + 0.5) / N) * 1.6;
          kit.add(new THREE.BoxGeometry(x1 - x0, cell * 1.05, 0.06), RAISE, TRS((x0 + x1) / 2, yy, 0.135));
          run = -1;
        }
      }
    }
  }
  const mesh = kit.build(mat);
  mesh.name = 'ritual-seal';
  mesh.castShadow = false;
  return mesh;
}
