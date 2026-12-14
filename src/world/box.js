// 木盒、黄铜盘缘、发条钥匙、盖子（内面夜空）、弯杆与提灯。尺寸见美术圣经 4 节。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL, R, LIGHT, SHARED, GLSL_LAMP, GLSL_HASH, GLSL_OUT, clockDir, clockAngle, mulberry32, smooth, clamp01 } from './shared.js';
import { GLSL_AURORA, AURORA } from './fx/aurora.js';
import { createToonMaterial, toneGeo, createGlowSprite } from './materials.js';

export const BOX = {
  outerR: 1.14 * R,        // 8.21
  innerR: 7.56,
  height: 0.42 * R,        // 3.02
  ringOuterR: 7.49,        // 黄铜盘缘外沿
  lidR: 1.16 * R,          // 8.35
  lidOpenDeg: 106,         // 美术圣经写 100；第二轮按统筹意见仰得更开，把画面重心还给转盘
  hingeZ: -8.3,
  armBaseR: 7.8,
  keyClock: 4,
};

const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const prep = (g) => { const ng = g.index ? g.toNonIndexed() : g; ng.deleteAttribute('uv'); return ng; };
const merge = (parts) => mergeGeometries(parts.map(prep));
const easeOutBack = (x, s) => { x = clamp01(x); const c3 = s + 1; return 1 + c3 * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2); };

// 盖子内面的手绘夜空，四种天气各一张（星星另用点画，会明灭，见 LID_STARS）。画布下方 = 靠合页的一侧
const LID_MOON = { u: 0.70, v: 0.255, r: 0.085 };
const LID_HERO = { u: 0.655, v: 0.285 };                 // 「一颗星」的那颗
const milky = (t) => [0.05 + 0.90 * t, 0.11 + 0.55 * t + 0.035 * Math.sin(t * 6.0)];      // 银河斜贯，[u, v]
const lidSkies = new Map();
function lidSkyTexture(theme, S) {
  if (lidSkies.has(theme)) return lidSkies.get(theme);
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const rnd = mulberry32(1225 + theme);
  const X = (u) => u * S, Y = (v) => (1 - v) * S;
  const grad = (stops) => { const gr = g.createLinearGradient(0, S, 0, 0); for (const [k, c] of stops) gr.addColorStop(k, c); g.fillStyle = gr; g.fillRect(0, 0, S, S); };
  const glow = (u, v, r, stops) => { const gr = g.createRadialGradient(X(u), Y(v), 0, X(u), Y(v), r * S); for (const [k, c] of stops) gr.addColorStop(k, c); g.fillStyle = gr; g.fillRect(0, 0, S, S); };
  // 一条手绘云：几个扁椭圆叠成，下缘可以另染一道受光色
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = S;
  const tg = tmp.getContext('2d');
  const cloud = (u, v, w, h, col, a, under) => {
    tg.clearRect(0, 0, S, S);
    const puffs = [];
    for (let i = 0; i < 11; i++) {
      const k = i / 10 - 0.5;
      puffs.push([X(u + k * w), Y(v + (rnd() - 0.4) * h * 0.5), w * (0.10 + 0.10 * rnd()) * S, h * (0.45 + 0.8 * rnd()) * (1 - 2.2 * k * k) * S]);
    }
    const fill = (c, dy) => { tg.fillStyle = c; for (const [x, y, rw, rh] of puffs) { tg.beginPath(); tg.ellipse(x, y + dy * rh, rw, Math.max(1, rh), 0, 0, 7); tg.fill(); } };
    if (under) { fill(under, 0); fill(col, -0.45); } else fill(col, 0);      // 先在草稿上画实，再整片按透明度贴上去，不露圆的边
    g.globalAlpha = a; g.drawImage(tmp, 0, 0); g.globalAlpha = 1;
  };
  if (theme === 0) {
    grad([[0, '#33406F'], [0.35, '#243459'], [1, '#141F38']]);
    glow(0.34, -0.02, 0.60, [[0, 'rgba(240,138,60,0.32)'], [0.45, 'rgba(196,96,70,0.11)'], [1, 'rgba(120,70,90,0)']]);
    // 大满月：外晕、月轮、几块淡斑
    const M = LID_MOON;
    glow(M.u, M.v, 0.36, [[0, 'rgba(206,214,255,0.50)'], [0.28, 'rgba(160,178,240,0.22)'], [0.6, 'rgba(120,140,210,0.08)'], [1, 'rgba(90,110,180,0)']]);
    const mx = X(M.u), my = Y(M.v), mr = M.r * S;
    g.fillStyle = '#FFF3D2'; g.beginPath(); g.arc(mx, my, mr, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(mx, my, mr, 0, 7); g.clip();
    g.fillStyle = '#F3DDB0'; for (const [dx, dy, r] of [[-0.34, -0.22, 0.30], [0.26, 0.10, 0.36], [-0.12, 0.46, 0.22], [0.42, -0.46, 0.17], [-0.58, 0.28, 0.13]]) { g.beginPath(); g.ellipse(mx + dx * mr, my + dy * mr, r * mr, r * mr * 0.86, 0.4, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(mx - mr * 0.16, my - mr * 0.2, mr * 0.98, 0, 7); g.arc(mx + mr * 0.02, my + mr * 0.04, mr * 1.02, 0, 7, true); g.fill();
    g.restore();
    cloud(0.62, 0.175, 0.34, 0.030, '#4A5C93', 0.42, '#7F8FC4');
    cloud(0.30, 0.45, 0.30, 0.022, '#34467A', 0.34);
    cloud(0.42, 0.72, 0.36, 0.024, '#2B3B69', 0.36);
    cloud(0.80, 0.60, 0.22, 0.016, '#33457A', 0.30);
  } else if (theme === 1) {
    // 天将亮：合页一侧最亮，橙粉往上转成藕紫、灰蓝；一道远山压住地平线
    grad([[0, '#FFD39A'], [0.13, '#FFB489'], [0.27, '#EE938F'], [0.44, '#B87DA0'], [0.66, '#6A6CA3'], [1, '#374A80']]);
    glow(0.40, 0.04, 0.46, [[0, 'rgba(255,240,200,0.85)'], [0.25, 'rgba(255,206,140,0.45)'], [1, 'rgba(255,170,130,0)']]);
    const hill = (base, amp, f, ph, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, S); for (let i = 0; i <= 64; i++) { const u = i / 64; g.lineTo(X(u), Y(base + amp * (Math.sin(u * f + ph) * 0.6 + Math.sin(u * f * 2.3 + ph * 2) * 0.4))); } g.lineTo(S, S); g.fill(); };
    hill(0.125, 0.030, 7, 0.6, '#C2798C'); hill(0.085, 0.026, 9, 2.1, '#8E6488'); hill(0.050, 0.022, 11, 4.0, '#5C527C');
    cloud(0.62, 0.30, 0.46, 0.032, '#C98AA0', 0.55, '#FFC49A');
    cloud(0.25, 0.40, 0.34, 0.028, '#A583AE', 0.50, '#F7AE9A');
    cloud(0.66, 0.52, 0.40, 0.032, '#8480B2', 0.45, '#D796A6');
    cloud(0.34, 0.66, 0.38, 0.030, '#6A73AC', 0.40, '#A286B0');
    cloud(0.60, 0.80, 0.30, 0.024, '#56659E', 0.35);
  } else if (theme === 2) {
    grad([[0, '#2E6C97'], [0.30, '#1D4A78'], [0.65, '#12305A'], [1, '#0A1C3A']]);
    // 隐约一抹极光：一笔一笔竖着、上端收尖
    for (let i = 0; i < 150; i++) {
      const u = 0.04 + 0.92 * rnd(), base = 0.20 + 0.07 * Math.sin(u * 5.2 + 0.7), h = 0.10 + 0.30 * rnd() * (0.5 + 0.5 * Math.sin(u * 9 + 1));
      const gr = g.createLinearGradient(0, Y(base), 0, Y(base + h));
      const col = rnd() < 0.72 ? '112,232,196' : '120,200,250';
      gr.addColorStop(0, `rgba(${col},0)`); gr.addColorStop(0.12, `rgba(${col},0.085)`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(X(u), Y(base + h), S * (0.008 + 0.016 * rnd()), h * S);
    }
  } else {
    grad([[0, '#1D5C66'], [0.34, '#143F52'], [1, '#0A1B30']]);
    glow(0.20, -0.02, 0.52, [[0, 'rgba(180,220,120,0.24)'], [0.5, 'rgba(90,170,130,0.10)'], [1, 'rgba(40,110,110,0)']]);
    // 银河斜贯：宽而亮的一条，中间一道暗裂
    for (let i = 0; i < 230; i++) {
      const t = rnd(), [mu, mv] = milky(t), sp = (0.35 + 0.65 * Math.sin(t * Math.PI));
      const u = mu + (rnd() + rnd() - 1) * 0.085, v = mv + (rnd() + rnd() - 1) * 0.085, r = (0.020 + rnd() * 0.052) * sp * S;
      const col = ['150,220,226', '104,176,214', '196,206,250', '120,214,190'][(rnd() * 4) | 0];
      const gr = g.createRadialGradient(X(u), Y(v), 0, X(u), Y(v), r);
      gr.addColorStop(0, `rgba(${col},0.12)`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(X(u) - r, Y(v) - r, r * 2, r * 2);
    }
    for (let i = 0; i < 34; i++) {
      const t = 0.12 + 0.76 * rnd(), [mu, mv] = milky(t), u = mu + 0.012 + (rnd() - 0.5) * 0.03, v = mv - 0.018 + (rnd() - 0.5) * 0.03, r = (0.016 + 0.024 * rnd()) * S;
      const gr = g.createRadialGradient(X(u), Y(v), 0, X(u), Y(v), r);
      gr.addColorStop(0, 'rgba(10,34,54,0.20)'); gr.addColorStop(1, 'rgba(10,34,54,0)');
      g.fillStyle = gr; g.fillRect(X(u) - r, Y(v) - r, r * 2, r * 2);
    }
    for (let i = 0; i < 620; i++) {
      const t = rnd(), [mu, mv] = milky(t), k = rnd() < 0.8 ? 0.10 : 0.45;
      const u = mu + (rnd() + rnd() - 1) * k, v = mv + (rnd() + rnd() - 1) * k;
      g.globalAlpha = 0.25 + rnd() * 0.55; g.fillStyle = rnd() < 0.75 ? '#D8F4FF' : '#FFEFC0';
      g.beginPath(); g.arc(X(u), Y(v), (0.5 + rnd() * rnd() * 1.7) * S / 1024, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  lidSkies.set(theme, tex);
  return tex;
}
/** 会明灭的星：[u, v, 大小(单位), 亮度, 1=带十字芒 2=主星, 暖冷 0 蓝白 1 金] */
function lidStars(theme) {
  const rnd = mulberry32(4321 + theme * 17), out = [];
  const disc = (rmax) => { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * rmax; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]; };
  if (theme === 0) {
    for (let i = 0; out.length < 26 && i < 200; i++) {
      const [u, v] = disc(0.46), big = out.length < 7;
      if (Math.hypot(u - LID_MOON.u, v - LID_MOON.v) < LID_MOON.r + 0.07) continue;
      out.push([u, v, big ? 0.80 + rnd() * 0.35 : 0.13 + rnd() * 0.13, big ? 1 : 0.55 + rnd() * 0.35, big ? 1 : 0, 0.9]);
    }
  } else if (theme === 2) {
    out.push([LID_HERO.u, LID_HERO.v, 5.4, 1, 2, 0.35]);
    for (let i = 0; i < 9; i++) { const [u, v] = disc(0.45); if (Math.hypot(u - LID_HERO.u, v - LID_HERO.v) > 0.2) out.push([u, v, 0.15, 0.45, 0, 0]); }
  } else if (theme === 3) {
    for (let i = 0; i < 96; i++) {
      const t = rnd(), [mu, mv] = milky(t), k = i < 66 ? 0.09 : 0.40;
      const u = mu + (rnd() + rnd() - 1) * k, v = mv + (rnd() + rnd() - 1) * k, big = i % 12 === 0;
      if (Math.hypot(u - 0.5, v - 0.5) < 0.47) out.push([u, v, big ? 0.7 + rnd() * 0.3 : 0.11 + rnd() * 0.14, big ? 1 : 0.5 + rnd() * 0.5, big ? 1 : 0, rnd() < 0.3 ? 0.9 : 0.15]);
    }
  }
  return out;
}

function plaqueTexture() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 80;
  const g = cv.getContext('2d');
  g.fillStyle = '#' + PAL.brass[1].getHexString(); g.fillRect(0, 0, 256, 80);
  g.strokeStyle = '#' + PAL.brass[2].getHexString(); g.lineWidth = 5; g.strokeRect(7, 7, 242, 66);
  g.fillStyle = '#' + PAL.brass[2].getHexString();
  g.font = '600 44px "KaiTi","STKaiti","Microsoft YaHei",serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('白也', 128, 42);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 盖子外面：胡桃木拼板、一圈铜线、中央的八角雪花嵌花、沿后缘积的一弯雪
function lidTopTexture(S) {
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const rnd = mulberry32(77);
  const H = (c) => '#' + c.getHexString();
  const c0 = S / 2, rad = S / 2;
  g.fillStyle = H(PAL.wood[1]); g.fillRect(0, 0, S, S);
  // 拼板：七条横板，每条略有深浅，木纹是顺着板子的长笔触
  const N = 7;
  for (let b = 0; b < N; b++) {
    const y0 = (b / N) * S, h = S / N;
    g.fillStyle = b % 2 ? '#834d30' : '#99603b'; g.globalAlpha = 0.55 + rnd() * 0.35; g.fillRect(0, y0, S, h);
    for (let i = 0; i < 26; i++) {
      const y = y0 + rnd() * h, x = rnd() * S - S * 0.2, w = S * (0.15 + rnd() * 0.5), th = S * (0.002 + rnd() * 0.005);
      const warm = rnd() < 0.5;
      g.globalAlpha = 0.16 + rnd() * 0.3; g.fillStyle = warm ? H(PAL.wood[0]) : '#5c3426';
      g.beginPath(); g.moveTo(x, y);
      g.quadraticCurveTo(x + w * 0.5, y + (rnd() - 0.5) * th * 6 - th, x + w, y); g.quadraticCurveTo(x + w * 0.5, y + (rnd() - 0.5) * th * 4 + th, x, y); g.fill();
    }
    // 一两个木节，纹路绕过去
    if (rnd() < 0.6) {
      const x = S * (0.15 + rnd() * 0.7), y = y0 + h * (0.35 + rnd() * 0.3);
      for (let k = 4; k >= 0; k--) { g.globalAlpha = 0.30; g.fillStyle = k % 2 ? '#a96d42' : '#633a29'; g.beginPath(); g.ellipse(x, y, S * (0.006 + k * 0.009), S * (0.003 + k * 0.0042), 0.05, 0, 7); g.fill(); }
    }
    g.globalAlpha = 0.8; g.fillStyle = H(PAL.wood[2]); g.fillRect(0, y0 - S * 0.0018, S, S * 0.0036);
    g.globalAlpha = 0.35; g.fillStyle = H(PAL.wood[0]); g.fillRect(0, y0 + S * 0.002, S, S * 0.0018);
  }
  g.globalAlpha = 1;
  const ring = (r, w, col, a = 1) => { g.globalAlpha = a; g.strokeStyle = col; g.lineWidth = w * rad; g.beginPath(); g.arc(c0, c0, r * rad, 0, 7); g.stroke(); g.globalAlpha = 1; };
  // 外缘深色木圈、铜线
  ring(0.955, 0.10, '#6a3e2a'); ring(0.955, 0.075, '#7a4930', 0.7);
  for (let i = 0; i < 60; i++) { const a = rnd() * 6.283; g.globalAlpha = 0.25; g.strokeStyle = rnd() < 0.5 ? H(PAL.wood[0]) : H(PAL.wood[2]); g.lineWidth = rad * 0.004; g.beginPath(); g.arc(c0, c0, rad * (0.915 + rnd() * 0.08), a, a + 0.1 + rnd() * 0.3); g.stroke(); }
  ring(0.896, 0.022, H(PAL.wood[2])); ring(0.896, 0.014, H(PAL.brass[1])); ring(0.893, 0.004, H(PAL.brass[0]), 0.9);
  // 嵌花：圆底略深，一圈浅木细环，八角雪花。先刻暗槽，再嵌浅木，最后在朝光一侧描一道亮边
  const FR = 0.335;
  g.globalAlpha = 0.5; g.fillStyle = '#6b3e2a'; g.beginPath(); g.arc(c0, c0, rad * (FR + 0.075), 0, 7); g.fill(); g.globalAlpha = 1;
  ring(FR + 0.075, 0.020, H(PAL.wood[2])); ring(FR + 0.075, 0.012, '#dcae74'); ring(FR + 0.045, 0.006, '#c98a55', 0.8);
  const flake = (col, dx, dy, grow) => {
    g.save(); g.translate(c0 + dx * rad, c0 + dy * rad); g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let k = 0; k < 8; k++) {
      g.save(); g.rotate((k / 8) * Math.PI * 2);
      const L = FR * rad * (k % 2 ? 0.80 : 1.0), w = rad * (0.017 + grow);
      g.beginPath(); g.moveTo(-w, 0); g.lineTo(-w * 0.7, -L * 0.86); g.lineTo(0, -L); g.lineTo(w * 0.7, -L * 0.86); g.lineTo(w, 0); g.fill();
      for (const [p, len] of (k % 2 ? [[0.58, 0.20]] : [[0.46, 0.26], [0.70, 0.20]])) for (const sx of [-1, 1]) {
        g.lineWidth = w * 1.45; g.beginPath(); g.moveTo(0, -L * p); g.lineTo(sx * L * len * 0.8, -L * (p + len * 0.72)); g.stroke();
      }
      if (k % 2) { g.beginPath(); g.arc(0, -L * 1.06, w * 1.5, 0, 7); g.fill(); }
      else { g.beginPath(); const d = w * 2.2; g.moveTo(0, -L - d); g.lineTo(d * 0.75, -L); g.lineTo(0, -L + d); g.lineTo(-d * 0.75, -L); g.fill(); }
      g.restore();
    }
    g.beginPath(); for (let k = 0; k < 16; k++) { const a = (k / 16) * 6.2832, r = rad * (k % 2 ? 0.050 : 0.085) + grow * rad; g.lineTo(Math.sin(a) * r, -Math.cos(a) * r); } g.fill();
    g.restore();
  };
  flake(H(PAL.wood[2]), 0.004, 0.006, 0.0055); flake('#fbe3b4', -0.0035, -0.0045, 0.001); flake('#e3b67c', 0.001, 0.0015, 0.0);
  g.fillStyle = H(PAL.wood[1]); g.beginPath(); g.arc(c0, c0, rad * 0.022, 0, 7); g.fill();
  g.fillStyle = H(PAL.brass[0]); g.beginPath(); g.arc(c0, c0, rad * 0.015, 0, 7); g.fill();
  // 沿后缘和右缘积的一弯雪：圆弧拼的波浪边，底下一圈蓝影
  // 大小悬殊、疏密不匀：几处厚、几处只剩薄薄一条，免得像一串珠子
  const blobs = [];
  for (let i = 0; i < 64; i++) {
    const u = i / 63, a = -2.02 + u * 2.2 + (rnd() - 0.5) * 0.06;
    const m = Math.sin(u * Math.PI) * (0.55 + 0.45 * Math.sin(u * 13.0 + 0.6));
    blobs.push([a, 0.985 - 0.03 * rnd() * m, 0.018 + 0.052 * Math.max(0.12, m) * (0.5 + 0.9 * rnd() * rnd() + 0.3)]);
  }
  for (let i = 0; i < 7; i++) { const u = 0.22 + i * 0.09 + rnd() * 0.05; blobs.push([-2.02 + u * 2.2, 0.945 - rnd() * 0.02, 0.05 + rnd() * 0.045]); }
  for (const [a, r, b] of [[-2.34, 0.965, 0.024], [-2.43, 0.955, 0.015], [0.40, 0.965, 0.030], [0.47, 0.955, 0.019], [0.66, 0.97, 0.016]]) blobs.push([a, r, b]);
  const draw = (col, dx, dy, k) => { g.fillStyle = col; for (const [a, r, b] of blobs) { g.beginPath(); g.arc(c0 + Math.cos(a) * r * rad + dx * rad, c0 + Math.sin(a) * r * rad + dy * rad, b * k * rad, 0, 7); g.fill(); } };
  g.globalAlpha = 0.5; draw('#2b2234', 0.002, 0.016, 1.04); g.globalAlpha = 1;
  draw('#8FA8E0', 0, 0.005, 1.0); draw('#c3d2f3', 0.001, -0.005, 0.92); draw('#eef2fb', 0.004, -0.017, 0.74);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

// 默认的小卡片：纸色、打孔、一圈细金线。礼物流程可以直接传一张自己画好的画布
function tagCanvas(text) {
  const W = 480, Hh = 320;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const g = cv.getContext('2d');
  const H = (c) => '#' + c.getHexString();
  g.fillStyle = H(PAL.paper[0]); g.fillRect(0, 0, W, Hh);
  g.fillStyle = H(PAL.paper[1]); g.globalAlpha = 0.55; g.fillRect(0, Hh * 0.86, W, Hh * 0.14); g.globalAlpha = 1;
  g.strokeStyle = H(PAL.gold[2]); g.lineWidth = 4; g.globalAlpha = 0.65; g.strokeRect(22, 22, W - 44, Hh - 44); g.globalAlpha = 1;
  g.fillStyle = '#3A2E2A'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const font = (px) => `${px}px "KaiTi","STKaiti","Kaiti SC",serif`;
  let fs = 136; g.font = font(fs);
  while (fs > 40 && g.measureText(text).width > W - 84) { fs -= 4; g.font = font(fs); }
  g.lineWidth = 3; g.strokeStyle = '#3A2E2A'; g.strokeText(text, W / 2, Hh * 0.57);      // 楷体笔画细，描粗一点才看得清
  g.fillText(text, W / 2, Hh * 0.57);
  return cv;
}

export function createBox({ quality }) {
  const seg = quality === 'low' ? 64 : 128;
  const root = new THREE.Group(); root.name = 'box';
  const { outerR, innerR, height, lidR } = BOX;
  const boxLight = new THREE.Vector3(-0.8, 0.3, 0.45);   // 木盒的「泛光」方向：左前上，所以正面左亮右暗
  const bodyMat = createToonMaterial({ dirLight: boxLight, rim: 1, wood: true });
  const keyMat = createToonMaterial({ dirLight: boxLight, rim: 1, metal: true });
  // 合盖时余烬照亮它旁边盒壁上巴掌大的一块（美术圣经 3.5）：在盒壁离灯最近处画一块软边暖斑
  const uEmber = { value: 0 }, uEmberPos = { value: new THREE.Vector3() };
  bodyMat.uniforms.uEmber = uEmber; bodyMat.uniforms.uEmberPos = uEmberPos; bodyMat.uniforms.uEmberCol = { value: PAL.lampOuter };
  bodyMat.fragmentShader = 'uniform float uEmber; uniform vec3 uEmberPos, uEmberCol;\n' + bodyMat.fragmentShader.replace('gl_FragColor = vec4(col, 1.0);', `
        if (uEmber > 0.003) {
          float ed = distance(vWp * vec3(1.0, 1.25, 1.0), uEmberPos * vec3(1.0, 1.25, 1.0)) + (vn(vec2(atan(vWp.x, vWp.z) * 30.0, vWp.y * 1.3)) - 0.5) * 0.7;
          float em = 0.40 * (1.0 - smoothstep(2.6, 3.8, ed)) + 0.60 * (1.0 - smoothstep(0.8, 2.1, ed));
          col = mix(col, mix(lt, uEmberCol, 0.55) * 0.85, em * uEmber * 0.95);
        }
        gl_FragColor = vec4(col, 1.0);`);
  const brassNear = createToonMaterial({ night: 0.2, floor: 0.2, metal: true });

  // —— 盒身：只用大块面，三档色带暗示拼板 ——
  const wall = prep(toneGeo(lathe([
    [outerR - 0.14, -height], [outerR, -height + 0.14], [outerR, -0.14], [outerR - 0.14, 0.0],
    [innerR + 0.1, 0.0], [innerR, -0.08], [innerR, -0.6],
  ], seg), PAL.wood));
  {
    const pos = wall.attributes.position;
    const band = [1.0, 0.95, 1.04, 0.97, 1.02, 0.94, 1.0, 1.05, 0.96];
    for (const name of ['color', 'colorL', 'colorD']) {
      const col = wall.attributes[name];
      for (let i = 0; i < pos.count; i++) {
        const a = Math.atan2(pos.getX(i), pos.getZ(i)) + Math.PI;
        const k = band[Math.floor((a / (Math.PI * 2)) * 18 + 0.37) % band.length];
        col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
      }
    }
  }
  const bodyParts = [wall];
  const fitParts = [];
  for (const h of [1, 5, 7, 11]) {                // 四颗黄铜球脚
    const [dx, dz] = clockDir(h);
    fitParts.push(toneGeo(new THREE.SphereGeometry(0.035 * R, 10, 8).translate(dx * (outerR - 0.45), -height - 0.1, dz * (outerR - 0.45)), PAL.brass));
  }
  for (const sx of [-1.7, 1.7]) {                 // 合页
    fitParts.push(toneGeo(new THREE.CylinderGeometry(0.17, 0.17, 1.2, 10).rotateZ(Math.PI / 2).translate(sx, 0.02, BOX.hingeZ), PAL.brass));
  }
  const [lx, lz] = clockDir(LIGHT.clock);
  fitParts.push(toneGeo(new THREE.CylinderGeometry(0.3, 0.36, 0.22, 12).translate(lx * BOX.armBaseR, 0.1, lz * BOX.armBaseR), PAL.brass));   // 弯杆座
  const body = new THREE.Mesh(merge(bodyParts), bodyMat);
  root.add(body);
  root.add(new THREE.Mesh(merge(fitParts), keyMat));

  // 正面的小铜牌
  const plaqueW = 0.22 * R, plaqueH = 0.07 * R;
  const th = plaqueW / (outerR + 0.02);
  const plaqueMat = new THREE.MeshBasicMaterial({ map: plaqueTexture() });
  const plaque = new THREE.Mesh(new THREE.CylinderGeometry(outerR + 0.02, outerR + 0.02, plaqueH, 8, 1, true, -th / 2, th), plaqueMat);
  plaque.position.y = -height * 0.5;
  root.add(plaque);

  // —— 黄铜盘缘（随转盘转；world.js 把它挂到 turntable 下）：32 道拍线 + 第一拍的朱红小珠 ——
  // 圈顶是一道圆鼓的铜箍（弧面才出得了金属高光），外侧一道暗线，再外是放拍线的平台
  const beadIn = R + 0.01, beadOut = R + 0.17, beadPts = [];
  for (let i = 0; i <= 6; i++) {
    const an = Math.PI * (i / 6);          // 从外向内走，面才朝上
    beadPts.push([(beadIn + beadOut) / 2 + Math.cos(an) * (beadOut - beadIn) / 2, 0.06 + Math.sin(an) * 0.085]);
  }
  const dark = [PAL.brass[2], PAL.brass[2], PAL.brass[2].clone().multiplyScalar(0.7)];
  const ringParts = [
    toneGeo(lathe([[BOX.ringOuterR, -0.3], [BOX.ringOuterR, 0.05], [BOX.ringOuterR - 0.03, 0.085], [beadOut + 0.03, 0.085], [beadOut + 0.025, 0.05]], seg), PAL.brass),
    toneGeo(lathe([[beadOut + 0.025, 0.05], [beadOut, 0.06]], seg), dark),
    toneGeo(lathe(beadPts, seg), PAL.brass),
  ];
  // 32 道拍线：每 4 拍一道长线（贯穿平台并压上铜箍），其余短线
  for (let s2 = 0; s2 < 32; s2++) {
    const a2 = (s2 / 32) * Math.PI * 2;
    const long = s2 % 4 === 0;
    const len = long ? 0.2 : 0.085;
    const g = new THREE.BoxGeometry(long ? 0.06 : 0.042, 0.02, len).translate(0, 0.088, BOX.ringOuterR - 0.02 - len / 2).rotateY(a2);
    ringParts.push(toneGeo(g, dark));
  }
  ringParts.push(toneGeo(new THREE.SphereGeometry(0.095, 8, 6).translate(0, 0.17, R + 0.09), PAL.red));
  const turntableBase = new THREE.Mesh(merge(ringParts), createToonMaterial({ night: 0.15, floor: 0.3, metal: true }));

  // —— 发条钥匙（4 点方向，盒高一半处）——
  const key = new THREE.Group();
  {
    const [kx, kz] = clockDir(BOX.keyClock);
    key.position.set(kx * outerR, -height * 0.5, kz * outerR);
    key.rotation.y = Math.atan2(-kz, kx);          // 本地 +x 指向盒外
  }
  const keySpin = new THREE.Group(); key.add(keySpin);
  const shaftL = 0.10 * R, ringR = 0.11 * R / 2 - 0.09, wire = 0.0125 * R;
  keySpin.add(new THREE.Mesh(merge([
    toneGeo(new THREE.CylinderGeometry(0.11, 0.11, shaftL + 0.2, 8).rotateZ(Math.PI / 2).translate(shaftL / 2, 0, 0), PAL.brass),
    toneGeo(new THREE.CylinderGeometry(0.2, 0.24, 0.12, 10).rotateZ(Math.PI / 2).translate(0.05, 0, 0), PAL.brass),
    toneGeo(new THREE.TorusGeometry(ringR, wire, 8, 18).translate(shaftL + ringR * 0.9, ringR + wire * 0.6, 0), PAL.brass),
    toneGeo(new THREE.TorusGeometry(ringR, wire, 8, 18).translate(shaftL + ringR * 0.9, -ringR - wire * 0.6, 0), PAL.brass),
  ]), keyMat));
  root.add(key);

  // —— 系在钥匙上的小卡片 ——
  const tag = new THREE.Group(); tag.name = 'tag'; tag.visible = false;
  const tagMat = new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide,
    uniforms: { uMap: { value: null }, uA: { value: 1 }, uLamp: SHARED.uLampLevel },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D uMap; uniform float uA, uLamp;
      void main() {
        vec2 q = abs(vUv - 0.5) * vec2(3.0, 2.0);                      // 卡片 3 比 2，圆角，顶边打一个孔
        vec2 c = max(q - vec2(1.5 - 0.14, 1.0 - 0.14), 0.0);
        float d = length(c) - 0.14;
        float hole = length((vUv - vec2(0.5, 0.915)) * vec2(3.0, 2.0));
        float a = (1.0 - smoothstep(-0.012, 0.012, d)) * smoothstep(0.055, 0.075, hole);
        vec3 col = texture2D(uMap, vUv).rgb;
        col = mix(col, vec3(0.50, 0.10, 0.08), 1.0 - smoothstep(0.095, 0.115, hole));   // 孔边一圈朱红
        vec3 night = col * vec3(0.74, 0.72, 0.80);
        col = mix(night, col, 0.35 + 0.65 * smoothstep(0.1, 0.9, uLamp));
        col *= mix(0.9, 1.04, vUv.y);
        col = mix(col, vec3(0.66, 0.78, 1.0), smoothstep(0.93, 1.0, vUv.x) * 0.25);     // 右侧月光边
        gl_FragColor = vec4(col, a * uA);
        ${GLSL_OUT}
      }`,
  });
  const TAG_W = 3.3, TAG_H = 2.2;
  const tagPivot = new THREE.Group();
  const tagCard = new THREE.Mesh(new THREE.PlaneGeometry(TAG_W, TAG_H).translate(0, -TAG_H * 0.415, 0), tagMat);
  tagCard.position.y = -0.95; tagCard.rotation.z = -0.05;
  const bow = (sx) => new THREE.TorusGeometry(0.17, 0.045, 5, 12).scale(1, 0.62, 1).rotateZ(sx * 0.5).translate(sx * 0.19, 0.02, 0.06);
  const tagString = new THREE.Mesh(merge([
    toneGeo(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 5).rotateZ(0.06).translate(0.035, -0.45, 0.02), PAL.red),
    toneGeo(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 5).rotateZ(-0.06).translate(-0.035, -0.45, 0.02), PAL.red),
    toneGeo(bow(-1), PAL.red), toneGeo(bow(1), PAL.red), toneGeo(new THREE.SphereGeometry(0.085, 6, 5).translate(0, 0.02, 0.08), PAL.red),
    toneGeo(new THREE.CylinderGeometry(0.035, 0.02, 0.42, 5).rotateZ(0.5).translate(0.14, -0.2, 0.08), PAL.red),
    toneGeo(new THREE.CylinderGeometry(0.035, 0.02, 0.36, 5).rotateZ(-0.6).translate(-0.14, -0.17, 0.08), PAL.red),
  ]), createToonMaterial({ floor: 0.3, night: 0 }));
  tagPivot.add(tagString, tagCard);
  tag.add(tagPivot);
  {
    const [kx, kz] = clockDir(BOX.keyClock), d0 = outerR + shaftL * 0.62;
    tag.position.set(kx * d0, -height * 0.5 - 0.12, kz * d0 + 0.16);
    tag.rotation.set(-0.42, 0.10, 0, 'YXZ');                           // 略仰，正对收礼页的俯视镜头
  }
  root.add(tag);

  // —— 盖子：合页在 12 点，向后掀到 100 度，成为转盘背后的一轮夜空 ——
  const lid = new THREE.Group();
  lid.position.set(0, 0.02, BOX.hingeZ);
  const shellMat = new THREE.ShaderMaterial({
    uniforms: {
      ...SHARED, uMap: { value: lidTopTexture(quality === 'low' ? 768 : 1536) }, uEmber, uEmberPos, uEmberCol: { value: PAL.lampOuter },
      uLt: { value: PAL.wood[0] }, uMd: { value: PAL.wood[1] }, uDk: { value: PAL.wood[2] },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWp, vN; varying vec2 vP; varying float vTop, vUnder;
      void main() {
        vP = vec2(position.x, position.z - ${(-BOX.hingeZ).toFixed(2)}) / ${lidR.toFixed(2)};
        vTop = normal.y; vUnder = 1.0 - smoothstep(0.02, 0.12, position.y);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWp = wp.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWp, vN; varying vec2 vP; varying float vTop, vUnder;
      uniform sampler2D uMap; uniform vec3 uLt, uMd, uDk, uEmberPos, uEmberCol; uniform float uEmber;
      ${GLSL_HASH}
      ${GLSL_LAMP}
      void main() {
        vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
        vec3 V = normalize(cameraPosition - vWp);
        vec2 p = vP;
        float r = length(p);
        float top = smoothstep(0.45, 0.8, vTop);
        // 侧边一圈：竖直短笔触的深木
        float arc = atan(p.x, p.y);
        float gr = vn(vec2(arc * 26.0, 3.0));
        vec3 side = mix(uDk, uMd, 0.55 + 0.35 * smoothstep(0.3, 0.7, gr));
        vec3 tex = texture2D(uMap, vec2(p.x, -p.y) * 0.5 + 0.5).rgb;
        vec3 md = mix(side, tex, top);
        // 月光从右后方来：盖面右后亮、左前沉，亮暗之间是手绘的软阶，不是平滑渐变
        vec2 md2 = normalize(uMoonDir.xz);
        float g = dot(p, md2) * 0.5 + 0.5 + (vn(p * vec2(2.0, 5.0) + 3.0) - 0.5) * 0.14;
        float face = dot(n, uMoonDir);
        float v = 0.34 + 0.16 * smoothstep(0.24, 0.36, g) + 0.18 * smoothstep(0.52, 0.64, g) + 0.18 * smoothstep(0.76, 0.86, g);
        v *= mix(0.55, 1.0, smoothstep(-0.1, 0.5, face));
        vec3 dk = mix(md * 0.30, uNight * 0.62, 0.42);
        vec3 col = mix(dk, md, v);
        col = mix(col, uMoonCol * mix(vec3(1.0), md * 1.6, 0.5), 0.15 * smoothstep(0.66, 0.74, g) * top);
        // 打过蜡的盖面上一道斜斜的月光反光
        float sh = dot(p, vec2(-md2.y, md2.x)) * 0.35 + dot(p, md2);
        float streak = smoothstep(0.02, 0.07, sh + (vn(p * 3.1) - 0.5) * 0.06) * (1.0 - smoothstep(0.17, 0.22, sh + (vn(p * 3.7 + 5.0) - 0.5) * 0.07));
        streak += 0.6 * smoothstep(0.25, 0.28, sh + (vn(p * 3.1) - 0.5) * 0.05) * (1.0 - smoothstep(0.29, 0.33, sh));
        col += uMoonCol * md * streak * top * (1.0 - smoothstep(0.80, 0.86, r)) * 0.16;
        // 余烬：靠灯的盒沿暖一块
        float ed = distance(vWp, uEmberPos + vec3(0.0, 1.3, 0.0)) + (gr - 0.5) * 0.8;
        float em = 0.5 * (1.0 - smoothstep(3.0, 5.4, ed)) + 0.5 * (1.0 - smoothstep(1.6, 3.0, ed));
        col = mix(col, mix(md, uEmberCol, 0.42), em * uEmber * 0.75);
        // 开盖后朝镜头的那圈木边：沿弧的短笔触，下缘受灯光暖一点，其余沉在夜里
        float w = exp(-distance(vWp, uLampPos) * 0.16) * uLampLevel;
        vec3 rimCol = mix(mix(uDk, uNight, 0.28), uMd, 0.16 + 0.22 * smoothstep(0.35, 0.65, vn(vec2(arc * 22.0, r * 30.0))));
        rimCol = mix(rimCol, mix(uMd, uLt, 0.35), clamp(w * 1.15, 0.0, 0.7));
        col = mix(col, rimCol, vUnder * (1.0 - top));
        col = mix(col, uMoonCol, moonRim(n, V) * 0.75);
        gl_FragColor = vec4(col, 1.0);
        ${GLSL_OUT}
      }`,
  });
  const lidShell = new THREE.Mesh(prep(toneGeo(lathe([
    [lidR - 0.58, 0.0], [lidR - 0.1, 0.0], [lidR, 0.1], [lidR, 0.4], [lidR - 0.14, 0.5], [lidR * 0.6, 0.7], [0.001, 0.79],
  ], seg), PAL.wood)).translate(0, 0, -BOX.hingeZ), shellMat);
  // 奇观用的开关（fx/wonders.js 每帧写）：aur 两条极光 [强度, 宽 0..1, 横移, 脉动]；star 手绘小星一起闪
  const lidFx = { aur: { value: [new THREE.Vector4(), new THREE.Vector4()] }, star: { value: 0 }, port: { value: 0 },
    // 天气与夜空微动（world.js、sky.js 写）：两张夜空的混合、云、小流星、星星按天气的权重
    mix: { value: 0 }, cloud: { value: 0.5 }, cloudCol: { value: new THREE.Color() }, warm: { value: 1 }, shoot: { value: new THREE.Vector4() }, shootK: { value: 0 },
    weight: { value: new THREE.Vector4(1, 0, 0, 0) }, starK: { value: 1 }, px: { value: 30 },
    // 月轮、大星光晕的反向补偿 [横, 纵]（setLidRound 每帧按镜头算）；uMoonAB：两张夜空里哪张有月亮
    round: { value: new THREE.Vector2(1, 1) }, moonAB: { value: new THREE.Vector2(1, 1) } };   // port：竖屏 1（夜空整幅可见，极光铺到中部、更宽）
  const lidTexS = quality === 'low' ? 768 : 1024;
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { ...SHARED, uMap: { value: lidSkyTexture(0, lidTexS) }, uMapB: { value: lidSkyTexture(0, lidTexS) }, uLidMix: lidFx.mix, uCloud: lidFx.cloud, uCloudCol: lidFx.cloudCol, uLidWarm: lidFx.warm, uShoot: lidFx.shoot, uShootK: lidFx.shootK, uRound: lidFx.round, uMoonAB: lidFx.moonAB, uLidW: lidFx.weight, uAur: lidFx.aur, uPort: lidFx.port, uMint: { value: AURORA.mint }, uCyan: { value: AURORA.cyan }, uRose: { value: AURORA.rose }, uGold: { value: PAL.gold[0] } },
    defines: quality === 'low' ? { LOW: 1 } : {},
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vWp;
      void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWp = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap, uMapB;
      uniform float uLidMix, uCloud, uLidWarm, uShootK; uniform vec3 uCloudCol; uniform vec4 uShoot;
      varying vec2 vUv; varying vec3 vWp;
      uniform vec4 uAur[2], uLidW; uniform float uTime, uPort; uniform vec3 uGold; uniform vec2 uRound, uMoonAB;
      ${GLSL_HASH}
      ${GLSL_LAMP}
      ${GLSL_AURORA}
      // 一条横贯夜空的极光带：底边是一条缓缓起伏的弧，上面一笔一笔竖着收尖
      vec2 lidBand(vec2 uv, vec4 K, float off, float seed, float hgt) {
        float x = (uv.x - 0.5 - K.z) * 15.5;
        float base = mix(0.165, 0.40, uPort) + off + mix(0.045, 0.075, uPort) * sin(x * 0.30 + uTime * 0.13 + seed) + 0.024 * sin(x * 0.83 - uTime * 0.17 + seed * 2.0) - x * mix(0.010, 0.016, uPort);
        float h = (uv.y - base) / hgt;
        float hw = max(0.02, K.y * 0.60) * mix(1.0, 1.65, uPort);
        // 两端收尖：越靠边每一笔越矮越淡，边缘参差
        float ex = abs(uv.x - 0.5 - K.z) / hw + (vn(vec2(x * 1.6, seed)) - 0.5) * 0.35;
        float tp = 1.0 - smoothstep(mix(0.30, 0.38, uPort), 1.0, ex);
        h /= mix(0.35, 1.0, tp);
        vec2 A = auroraBody(x * 0.62, max(h, 0.03), uTime * 0.8, seed);
        A.x *= smoothstep(0.0, 0.9, tp) * (h < 0.0 ? exp(h * 16.0) * 0.8 : 1.0);
        return vec2(A.x, h / max(A.y, 0.25));
      }
      // 盖子是斜的、竖屏里还被压扁：月亮附近反向拉开，屏幕上保持正圆；离开月轮两三倍半径之外恢复原样
      vec2 moonUv(vec2 uv) {
        vec2 dv = uv - vec2(${LID_MOON.u.toFixed(3)}, ${LID_MOON.v.toFixed(3)});
        float e = length(dv / uRound) / ${LID_MOON.r.toFixed(3)};
        return uv + dv * (1.0 / uRound - 1.0) * (1.0 - smoothstep(1.1, 3.4, e));
      }
      // 大星的光晕，正圆
      vec3 heroGlow(vec3 c) {
        float d = length((vUv - vec2(${LID_HERO.u.toFixed(3)}, ${LID_HERO.v.toFixed(3)})) / uRound) / 0.36;
        if (d > 1.0) return c;
        c = mix(c, vec3(0.105, 0.305, 0.716), (1.0 - smoothstep(0.1, 1.0, d)) * 0.13);
        c = mix(c, vec3(0.352, 0.610, 0.956), (1.0 - smoothstep(0.0, 0.42, d)) * 0.26);
        return mix(c, vec3(0.760, 0.871, 1.0), (1.0 - smoothstep(0.0, 0.18, d)) * 0.42);
      }
      void main() {
        vec2 mUv = moonUv(vUv);
        vec3 col = texture2D(uMap, mix(vUv, mUv, uMoonAB.x)).rgb;
        if (uLidMix > 0.001) col = mix(col, texture2D(uMapB, mix(vUv, mUv, uMoonAB.y)).rgb, uLidMix);
        if (uLidW.z > 0.004) col = mix(col, heroGlow(col), uLidW.z);
        // 云带：两层软边笔触，每分钟横移盖子宽度的 8%
        vec2 cp = vec2((vUv.x - uTime * 0.08 / 60.0) * 2.6, vUv.y * 13.0 + sin(vUv.x * 5.0) * 0.5);
        float cn = vn(cp + 3.0) * 0.6 + vn(cp * vec2(2.1, 1.7) + 11.0) * 0.4;
        col = mix(col, uCloudCol, (smoothstep(0.50, 0.66, cn) * 0.30 + smoothstep(0.62, 0.72, cn) * 0.16) * uCloud * (1.0 - smoothstep(0.40, 0.5, length(vUv - 0.5))));
        // 一颗小流星：头亮尾尖
        if (uShootK > 0.003) {
          vec2 ba = uShoot.zw - uShoot.xy, pa = vUv - uShoot.xy;
          float hL = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
          float wd = mix(0.0006, 0.0052, hL * hL);
          float ln = (1.0 - smoothstep(wd * 0.3, wd, length(pa - ba * hL))) * hL;
          float tipG = 1.0 - smoothstep(0.0, 0.020, length(vUv - uShoot.zw));
          col += mix(uGold, vec3(1.0), 0.45) * (ln * 1.1 + tipG * tipG * 1.2) * uShootK;
        }
        for (int i = 0; i < 2; i++) {
          vec4 K = uAur[i]; if (K.x < 0.004) continue;
          float seed = 2.3 + float(i) * 5.1;
          #ifndef LOW
          vec2 b2 = lidBand(vUv, K, 0.15, seed + 3.7, 0.42);
          vec3 c2 = auroraColor(clamp(b2.y + 0.12, 0.0, 1.0));
          col = mix(col, c2, b2.x * K.x * 0.20);
          #endif
          vec2 b = lidBand(vUv, K, 0.0, seed, 0.46);
          vec3 c = auroraColor(clamp(b.y, 0.0, 1.0));
          float a = b.x * K.x * (1.0 + 0.45 * K.w);
          col = mix(col, c, clamp(a * mix(0.62, 0.80, uPort), 0.0, 0.85));
        }
        // 受灯光微微染暖：下缘亮、上缘暗
        float w = exp(-length(vWp - uLampPos) * 0.3) * uLampLevel;
        col += uLampCol * (w * 0.1 * uLidWarm + 0.008 * uLidWarm * pow(max(1.0 - vUv.y, 0.0), 2.0) * uLampLevel);
        col += vec3(0.012, 0.022, 0.05) * uLidWarm * pow(max(1.0 - vUv.y, 0.0), 1.5) * uLampLevel;
        col *= mix(0.55, 1.0, smoothstep(0.0, 0.5, uLampLevel));
        gl_FragColor = vec4(col, 1.0);
        ${GLSL_OUT}
      }`,
  });
  const lidSky = new THREE.Mesh(new THREE.CircleGeometry(lidR - 0.58, seg).rotateX(Math.PI / 2).translate(0, 0.0, -BOX.hingeZ), skyMat);
  // 会明灭的星：三档周期 2.3 / 3.7 / 5.1 秒，四种天气的都在一个批次里，按天气的权重显隐
  const starLid = lidR - 0.58;
  const sp = [], sa = [], sb = [];
  for (let th = 0; th < 4; th++) lidStars(th).forEach(([u, v, size, bright, kind, warm], i) => {
    sp.push((u - 0.5) * 2 * starLid, -0.04, -BOX.hingeZ + (v - 0.5) * 2 * starLid);
    sa.push(size, bright, kind, warm);
    sb.push(th, [2.3, 3.7, 5.1][i % 3], (i * 2.399) % 6.283);
  });
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  starGeo.setAttribute('aA', new THREE.Float32BufferAttribute(sa, 4));
  starGeo.setAttribute('aB', new THREE.Float32BufferAttribute(sb, 3));
  const stars = new THREE.Points(starGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: SHARED.uTime, uLampLevel: SHARED.uLampLevel, uW: lidFx.weight, uStar: lidFx.star, uStarK: lidFx.starK, uPx: lidFx.px, uGold: { value: PAL.gold[0] } },
    vertexShader: /* glsl */ `
      attribute vec4 aA; attribute vec3 aB;
      uniform float uTime, uLampLevel, uStar, uStarK, uPx; uniform vec4 uW;
      varying float vB, vKind, vWarm;
      void main() {
        int th = int(aB.x + 0.5);
        float w = th == 0 ? uW.x : (th == 1 ? uW.y : (th == 2 ? uW.z : uW.w));
        float s = 0.5 + 0.5 * sin(uTime * 6.2832 / aB.y + aB.z);
        float amp = aA.z > 1.5 ? 0.30 : 0.82;
        vB = aA.y * (1.0 - amp * (1.0 - s * s)) * w * uStarK * smoothstep(0.12, 0.5, uLampLevel);
        vB += (0.5 + 0.5 * aA.y) * uStar * w * 0.9;
        vKind = aA.z; vWarm = aA.w;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = max(aA.x * (aA.z > 0.5 ? 0.86 + 0.14 * s : 1.0) * (1.0 + 0.4 * uStar) * uPx * 2.0 / -mv.z, 2.0);
        mv.xyz *= 1.0 - (0.35 + aA.x * 1.1) / length(mv.xyz);      // 点是正对镜头的，盖子是斜的：沿视线往镜头推一点，免得半颗星插进盖子里
        gl_Position = vB < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGold; varying float vB, vKind, vWarm;
      void main() {
        vec2 p = abs(gl_PointCoord - 0.5) * 2.0; float d = length(p);
        float a;
        if (vKind > 1.5) {
          // 主星：实心的核、长十字芒、一圈短斜芒
          float arm = max(0.0, 1.0 - d);
          float th = 0.030 * arm * arm;
          a = (1.0 - smoothstep(0.045, 0.075, d));
          a += (1.0 - smoothstep(th * 0.4, th + 0.008, min(p.x, p.y))) * arm;
          vec2 q = vec2(p.x + p.y, abs(p.x - p.y)) * 0.7071;
          a += (1.0 - smoothstep(0.004, 0.020, q.y)) * (1.0 - smoothstep(0.06, 0.34, q.x)) * 0.8;
          a += pow(max(1.0 - d * 2.4, 0.0), 2.0) * 0.55;
        } else if (vKind > 0.5) {
          float arm = max(0.0, 1.0 - d);
          a = (1.0 - smoothstep(0.08, 0.24, d)) + (1.0 - smoothstep(0.0, 0.10 * arm + 0.02, min(p.x, p.y))) * arm;
        } else a = 1.0 - smoothstep(0.35, 0.95, d);
        gl_FragColor = vec4(mix(vec3(0.80, 0.90, 1.0), uGold, vWarm) * min(a, 1.4) * vB, 1.0);
        ${GLSL_OUT}
      }`,
  }));
  stars.frustumCulled = false; stars.renderOrder = 3; stars.name = 'lidStars';
  lid.add(lidShell, lidSky, stars);
  root.add(lid);

  // 盖子刚掀开、盘面还没显出来的那一小段：盒里先透出一片冷色（美术圣经 3.5）
  const peek = new THREE.Mesh(new THREE.CircleGeometry(innerR + 0.05, 48).rotateX(-Math.PI / 2).translate(0, -0.35, 0), new THREE.ShaderMaterial({
    uniforms: { uA: { value: PAL.lidSky[0].clone().multiplyScalar(0.8) }, uB: { value: new THREE.Color('#6F9BE0') }, uG: { value: PAL.grassFar[1] } },
    vertexShader: 'varying vec2 vP; void main() { vP = position.xz / 7.6; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vP; uniform vec3 uA, uB, uG;
      void main() { float r = length(vP - vec2(0.0, 0.25)); vec3 c = mix(uB, uG, smoothstep(0.1, 0.6, r)); gl_FragColor = vec4(mix(c, uA, smoothstep(0.35, 1.05, r)), 1.0);
      ${GLSL_OUT} }`,
  }));
  peek.visible = false;
  root.add(peek);

  // —— 弯杆（牧羊杖）与提灯 ——
  const [dx, dz] = clockDir(LIGHT.clock);
  const armYaw = new THREE.Group();
  armYaw.position.set(dx * BOX.armBaseR, 0.1, dz * BOX.armBaseR);
  armYaw.rotation.y = Math.atan2(-dz, dx);        // 本地 +x 指向盒外
  const arm = new THREE.Group();                  // 绕切线方向放倒
  armYaw.add(arm);
  root.add(armYaw);
  const rho = (BOX.armBaseR - LIGHT.radius) / (1 + Math.cos(THREE.MathUtils.degToRad(20)));
  const straight = 0.5 * R - 0.1;
  const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, straight * 0.5, 0)];
  for (let i = 0; i <= 16; i++) {
    const an = THREE.MathUtils.degToRad((i / 16) * 160);
    pts.push(new THREE.Vector3(-rho + Math.cos(an) * rho, straight + Math.sin(an) * rho, 0));
  }
  const tip = pts[pts.length - 1].clone();
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  arm.add(new THREE.Mesh(merge([
    toneGeo(new THREE.TubeGeometry(curve, quality === 'low' ? 28 : 48, 0.0175 * R, 8, false), PAL.brass),
    toneGeo(new THREE.SphereGeometry(0.16, 8, 6).translate(tip.x, tip.y, tip.z), PAL.brass),
    toneGeo(new THREE.SphereGeometry(0.2, 8, 6).scale(1, 0.7, 1).translate(0, 0.16, 0), PAL.brass),
  ]), brassNear));

  const lantern = new THREE.Group();              // 摆动支点 = 杆的末端
  lantern.position.copy(tip);
  arm.add(lantern);
  const frameTone = [PAL.brass[0], PAL.brass[1], PAL.brass[1]];
  const lp = [
    toneGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 5).translate(0, -0.18, 0), frameTone),
    toneGeo(new THREE.TorusGeometry(0.11, 0.028, 6, 14).translate(0, -0.45, 0), frameTone),
    toneGeo(new THREE.ConeGeometry(0.4, 0.22, 4).rotateY(Math.PI / 4).translate(0, -0.66, 0), PAL.red),
    toneGeo(new THREE.CylinderGeometry(0.5, 0.5, 0.08, 4).rotateY(Math.PI / 4).translate(0, -1.49, 0), frameTone),
    toneGeo(new THREE.SphereGeometry(0.07, 6, 5).translate(0, -1.56, 0), frameTone),
  ];
  for (let i = 0; i < 4; i++) {
    const an = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const top = new THREE.Vector3(Math.cos(an) * 0.3, -0.77, Math.sin(an) * 0.3), bot = new THREE.Vector3(Math.cos(an) * 0.46, -1.45, Math.sin(an) * 0.46);
    const rod = new THREE.CylinderGeometry(0.03, 0.03, top.distanceTo(bot), 5);
    rod.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bot).normalize()));
    rod.translate((top.x + bot.x) / 2, (top.y + bot.y) / 2, (top.z + bot.z) / 2);
    lp.push(toneGeo(rod, frameTone));
  }
  lantern.add(new THREE.Mesh(merge(lp), createToonMaterial({ night: 0, floor: 0.4, metal: true })));
  const glassMat = new THREE.MeshBasicMaterial({ color: PAL.lampCore.clone() });
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 0.68, 4).rotateY(Math.PI / 4), glassMat);
  glass.position.y = -1.11;
  lantern.add(glass);
  const flame = new THREE.Object3D();
  flame.position.y = -1.2;
  lantern.add(flame);
  const glow = createGlowSprite(PAL.lamp.clone(), 3.8, 0.6);
  glow.position.y = -1.11;
  lantern.add(glow);
  const halo = createGlowSprite(PAL.lampOuter.clone(), 9.5, 0.2);
  halo.position.y = -1.11;
  lantern.add(halo);

  // —— 状态 ——
  const st = { dim: 1, sec: 3.1, tagOn: false, intro: 1, lamp: 1, wake: 1, fold: 0, kickT: -10, kickAmp: 0, keyTurn: 0, flicker: 1 };
  const col = new THREE.Color();
  const rv0 = new THREE.Vector3(), rv1 = new THREE.Vector3(), rv2 = new THREE.Vector3();
  const lampLook = { color: PAL.lamp.clone(), level: 1 };
  const api = {
    root, turntableBase, body, lid, lidSky, lidShell, key, arm, lantern, plaque, lidFx, tag,
    /** 系在钥匙上的小卡片。传文字（如「给 阿宁」）、一张画布（3 比 2）或 null（拿掉）。松手开盖时它自己飘落 */
    setTag(content) {
      const old = tagMat.uniforms.uMap.value;
      if (old) old.dispose();
      if (content === null || content === undefined || content === '') { tagMat.uniforms.uMap.value = null; st.tagOn = false; tag.visible = false; return; }
      const tex = new THREE.CanvasTexture(typeof content === 'string' ? tagCanvas(content) : content);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      tagMat.uniforms.uMap.value = tex;
      st.tagOn = true;
      api.setIntro(st.intro);
    },
    /** 全盒压暗（首次发现奇观时）：1 正常，0 全暗。灯、盒、草一起暗 */
    setDim(k) { st.dim = k; },
    /** 收礼入场（美术圣经 3.5，对应松手后的 0 到 3.1 秒）：0 合盖、杆放倒、只剩余烬；1 开盖灯亮 */
    setIntro(k) {
      k = clamp01(k);
      st.intro = k;
      const sec = k * 3.1;
      st.sec = sec;
      peek.visible = lid.rotation.x < -0.001 && !api.contentVisible();
      // 卡片：松手后 0.1 到 1.2 秒飘落淡出
      const fk = clamp01((sec - 0.1) / 1.1);
      tag.visible = st.tagOn && fk < 1;
      tagMat.uniforms.uA.value = 1 - smooth(0.55, 1, fk);
      tagCard.position.set(Math.sin(fk * 5) * 0.5 * fk, -0.95 - 3.4 * fk * fk, 0.8 * fk);
      tagCard.rotation.set(Math.sin(fk * 6.5) * 0.6 * fk, Math.sin(fk * 5.2) * 0.5 * fk, -0.05 - 0.5 * Math.sin(fk * 4) * fk);
      tagString.visible = fk < 0.25;
      // 缓入缓出加末端一次小过冲（盖子约 4 度、弯杆约 6 度），动作摊在 0.3 到 1.9 秒里，不挤在开头
      const swing = (x, over) => { x = clamp01(x); const e = x * x * (3 - 2 * x); return e + over * Math.sin(Math.PI * smooth(0.72, 1.0, x)); };
      lid.rotation.x = -THREE.MathUtils.degToRad(BOX.lidOpenDeg) * swing((sec - 0.3) / 1.6, 0.04);
      st.fold = 1 - swing((sec - 0.6) / 1.3, 0.05);
      arm.rotation.z = -THREE.MathUtils.degToRad(115) * st.fold;
      // 灯：余烬 6% → 松手时 25% → 1.9 到 3.1 秒升到 100%，70% 处轻微过亮
      const up = clamp01((sec - 1.9) / 1.2);
      const ramp = up * up * (3 - 2 * up);
      st.lamp = 0.06 + 0.19 * smooth(0.0, 0.5, sec) + 0.75 * ramp + 0.08 * Math.sin(Math.PI * smooth(0.45, 0.95, up)) * (up > 0 ? 1 : 0);
      st.wake = ramp;
      // 入场摆角：12 度衰减到 3 度
      st.introSwing = 9 * (1 - smooth(1.2, 3.1, sec)) * (sec > 0.5 ? 1 : 0);
    },
    introState: () => st,
    /** 盖子夜空换到另一种天气：from、to 两张图就位，过渡量由 lidFx.mix 推 */
    setLidSky(from, to) { skyMat.uniforms.uMap.value = lidSkyTexture(from, lidTexS); skyMat.uniforms.uMapB.value = lidSkyTexture(to, lidTexS); lidFx.mix.value = 0; lidFx.moonAB.value.set(from === 0 ? 1 : 0, to === 0 ? 1 : 0); },
    /** 盖子上横向与纵向一单位在屏幕上各多长：月亮、大星按这个比例反向补偿成正圆（渲染前调） */
    setLidRound(camera) {
      lid.updateWorldMatrix(true, false);
      const z = -BOX.hingeZ + (LID_MOON.v - 0.5) * 2 * starLid, x = (LID_MOON.u - 0.5) * 2 * starLid;
      const P = (v, dx, dz) => lid.localToWorld(v.set(x + dx, 0, z + dz)).project(camera);
      P(rv0, 0, 0); P(rv1, 1, 0); P(rv2, 0, 1);
      const k = camera.aspect, w = Math.hypot((rv1.x - rv0.x) * k, rv1.y - rv0.y), h = Math.hypot((rv2.x - rv0.x) * k, rv2.y - rv0.y);
      const q = THREE.MathUtils.clamp(h > 1e-4 ? w / h : 2.2, 0.8, 2.2);
      lidFx.round.value.set(Math.pow(q, -0.25), Math.pow(q, 0.75));      // 面积不变偏大：横收一点、纵放多一点
    },
    prebakeLidSky(i) { lidSkyTexture(i, lidTexS); },
    /** 提灯的光色与亮度（天气用）。level 乘在闪烁之后 */
    setLampLook(color, level) { lampLook.color.copy(color); lampLook.level = level; },
    /** 盖子开到一定角度前，转盘内容不可见（平盖下面放不下草和东西） */
    contentVisible: () => -lid.rotation.x > 0.2,
    setKeyTurn(rad) { keySpin.rotation.x = rad; },
    /** 每拍触发时给提灯一次小冲击 */
    kick(amp = 1) { st.kickT = SHARED.uTime.value; st.kickAmp = amp; },
    getLampPos(out) { return flame.getWorldPosition(out); },
    update(t) {
      const sw = THREE.MathUtils.degToRad(LIGHT.swayDeg + (st.introSwing || 0));
      const w = (Math.PI * 2) / LIGHT.swayPeriod;
      const age = t - st.kickT;
      const kick = age >= 0 && age < 0.6 ? THREE.MathUtils.degToRad(1.5) * st.kickAmp * Math.sin(age * 21) * (1 - age / 0.6) : 0;
      // 放倒时提灯仍然垂直向下
      lantern.rotation.z = -arm.rotation.z + Math.sin(t * w) * sw + kick;
      lantern.rotation.x = Math.sin(t * w * 0.83 + 1.7) * sw * 0.45;
      // 闪烁：正负 4% 的低频起伏
      const dimL = st.dim >= 1 ? st.dim : 0.10 + 0.90 * st.dim;       // 首次发现奇观时全盒暗一拍
      st.flicker = (1 + 0.04 * (Math.sin(t * 9.4) * 0.6 + Math.sin(t * 5.3 + 1.3) * 0.4)) * dimL;
      const lv = st.lamp;
      // 灯芯颜色：余烬 → 光晕外圈色 → 灯芯色
      col.copy(PAL.ember).lerp(PAL.lampOuter, smooth(0.06, 0.25, lv)).lerp(PAL.lampCore, smooth(0.25, 0.9, lv));
      glassMat.color.copy(col).multiplyScalar((0.55 + 0.45 * smooth(0, 0.3, lv)) * (quality === 'low' ? 1 : 1 + 0.5 * lv) * (0.2 + 0.8 * Math.min(1, st.dim)));
      // 余烬：灯在盒外时照亮盒壁离它最近的一块
      flame.getWorldPosition(uEmberPos.value);
      const eq = Math.hypot(uEmberPos.value.x, uEmberPos.value.z) || 1;
      uEmberPos.value.x *= outerR / eq; uEmberPos.value.z *= outerR / eq;
      uEmberPos.value.y = THREE.MathUtils.clamp(uEmberPos.value.y, -height + 0.7, -0.6);
      uEmber.value = st.fold * (0.62 + 1.2 * lv) * (0.9 + 0.1 * Math.sin(t * 7.1) * Math.sin(t * 3.3));
      tagPivot.rotation.z = Math.sin(t * 1.15) * 0.045; tagPivot.rotation.x = Math.sin(t * 0.83 + 1) * 0.03;
      glow.material.color.copy(PAL.ember).lerp(lampLook.color, smooth(0.1, 0.8, lv));
      glow.material.opacity = 0.6 * (0.35 + 0.65 * lv) * st.flicker * lampLook.level;
      halo.material.opacity = 0.2 * lv * st.flicker * lampLook.level;
      plaqueMat.color.setScalar(0.5 + 0.5 * smooth(0.1, 0.9, lv));
    },
  };
  api.setIntro(1);
  return api;
}

export const LANTERN_ANGLE = clockAngle(LIGHT.clock);
