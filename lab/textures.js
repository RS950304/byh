// 程序画的贴图：叶片卡（明度+透明）、花丛图集、木纹、光晕
import * as THREE from 'three';
import { rng } from './util.js';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
const grey = (v, a = 1) => `rgba(${v * 255 | 0},${v * 255 | 0},${v * 255 | 0},${a})`;

// 一片尖叶：从 (0,0) 指向 +y，长 L 宽 W。明度由根到尖渐亮，一侧描暗边、中脉
function leaf(g, L, W, lumBase, lumTip, bend = 0.15) {
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(W * 0.9, L * 0.25, W * (0.7 + bend), L * 0.75, bend * W * 2, L);
  g.bezierCurveTo(-W * (0.5 - bend), L * 0.75, -W * 0.9, L * 0.3, 0, 0);
  const gr = g.createLinearGradient(0, 0, 0, L);
  gr.addColorStop(0, grey(lumBase)); gr.addColorStop(0.55, grey((lumBase + lumTip) * 0.5 + 0.05)); gr.addColorStop(1, grey(lumTip));
  g.fillStyle = gr; g.fill();
  // 背光一侧暗边
  g.save(); g.clip();
  g.strokeStyle = grey(lumBase * 0.55, 0.9); g.lineWidth = W * 0.35;
  g.beginPath(); g.moveTo(-W * 0.9, L * 0.05); g.bezierCurveTo(-W * 1.0, L * 0.35, -W * 0.6, L * 0.8, bend * W * 2 - W * 0.4, L * 1.02); g.stroke();
  // 受光一侧亮笔
  g.strokeStyle = grey(Math.min(1, lumTip + 0.08), 0.55); g.lineWidth = W * 0.18;
  g.beginPath(); g.moveTo(W * 0.35, L * 0.2); g.bezierCurveTo(W * 0.6, L * 0.45, W * 0.55, L * 0.7, bend * W * 2 + W * 0.1, L * 0.92); g.stroke();
  g.restore();
  // 中脉
  g.strokeStyle = grey(lumBase * 0.7, 0.7); g.lineWidth = Math.max(1, W * 0.07);
  g.beginPath(); g.moveTo(0, L * 0.04); g.quadraticCurveTo(bend * W, L * 0.5, bend * W * 2, L * 0.9); g.stroke();
}

/** 树的叶片卡：一枝羽状小枝（明度在 R，透明在 A） */
export function makeLeafTexture() {
  const S = 512;
  const [c, g] = canvas(S, S);
  g.clearRect(0, 0, S, S);
  const r = rng(7);
  // 三枝交叠成一簇，中间枝最长
  const sprigs = [
    { x: 256, y: 500, a: 0, len: 470, s: 1 },
    { x: 250, y: 470, a: -0.55, len: 330, s: 0.8 },
    { x: 262, y: 470, a: 0.6, len: 320, s: 0.8 },
  ];
  for (const sp of sprigs) {
    g.save(); g.translate(sp.x, sp.y); g.rotate(Math.PI + sp.a);
    // 枝干
    g.strokeStyle = grey(0.22); g.lineWidth = 7 * sp.s; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(10, sp.len * 0.5, 0, sp.len * 0.95); g.stroke();
    const n = 11;
    for (let k = 0; k < n; k++) {
      const t = 0.1 + (k / n) * 0.85;
      const y = sp.len * t, x = Math.sin(t * Math.PI) * 6;
      const L = sp.len * (0.34 - 0.2 * t) * (0.9 + r() * 0.2) * 1.1;
      const W = L * 0.24;
      for (const side of [-1, 1]) {
        g.save(); g.translate(x, y); g.rotate(side * (1.05 - 0.45 * t) + (r() - 0.5) * 0.15);
        leaf(g, L, W, 0.28 + t * 0.1, 0.8 + r() * 0.15, side * 0.12);
        g.restore();
      }
    }
    g.save(); g.translate(0, sp.len * 0.9); leaf(g, sp.len * 0.16, sp.len * 0.045, 0.45, 0.98, 0); g.restore();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  return t;
}

function petalFlower(g, cx, cy, R, petals, cols, center) {
  const [pa, pb, edge] = cols;
  for (let k = 0; k < petals; k++) {
    const a = (k / petals) * Math.PI * 2 + 0.3;
    g.save(); g.translate(cx, cy); g.rotate(a);
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(R * 0.55, R * 0.25, R * 0.62, R * 0.95, 0, R);
    g.bezierCurveTo(-R * 0.62, R * 0.95, -R * 0.55, R * 0.25, 0, 0);
    const gr = g.createLinearGradient(0, 0, 0, R);
    gr.addColorStop(0, pb); gr.addColorStop(0.6, pa); gr.addColorStop(1, pa);
    g.fillStyle = gr; g.fill();
    g.strokeStyle = edge; g.lineWidth = R * 0.05; g.stroke();
    // 花瓣纹
    g.strokeStyle = edge; g.globalAlpha = 0.35; g.lineWidth = R * 0.03;
    g.beginPath(); g.moveTo(0, R * 0.15); g.lineTo(0, R * 0.75); g.stroke(); g.globalAlpha = 1;
    g.restore();
  }
  g.beginPath(); g.arc(cx, cy, R * 0.26, 0, Math.PI * 2); g.fillStyle = center[0]; g.fill();
  for (let k = 0; k < 14; k++) {
    const a = k * 2.4, rr = R * 0.18 * Math.sqrt((k + 1) / 14);
    g.beginPath(); g.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, R * 0.05, 0, Math.PI * 2); g.fillStyle = center[1]; g.fill();
  }
}

// 花丛图集：4 格横排（叶、主花、花苞、碎花），只存明度（R=G=B）与透明；颜色由色阶上（shade.js）
export function makeFlowerAtlas() {
  const S = 256;
  const [c, g] = canvas(S * 4, S);
  g.clearRect(0, 0, S * 4, S);
  const r = rng(11);
  // 0 叶簇：宽尖叶放射，根暗尖亮
  g.save(); g.translate(S * 0.5, S * 0.5);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + r() * 0.3;
    g.save(); g.rotate(a);
    const L = S * (0.4 + r() * 0.08), W = L * 0.32;
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(W, L * 0.3, W * 0.7, L * 0.8, 0, L);
    g.bezierCurveTo(-W * 0.7, L * 0.8, -W, L * 0.3, 0, 0);
    const gr = g.createLinearGradient(0, 0, 0, L);
    gr.addColorStop(0, grey(0.32)); gr.addColorStop(0.5, grey(0.5)); gr.addColorStop(1, grey(0.68));
    g.fillStyle = gr; g.fill();
    g.strokeStyle = grey(0.25); g.lineWidth = 3; g.stroke();
    g.strokeStyle = grey(0.72, 0.5); g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(0, 6); g.lineTo(0, L * 0.85); g.stroke();
    g.restore();
  }
  g.restore();
  // 1 主花：五瓣，瓣尖亮、瓣根与花心暗半档
  petalFlower(g, S * 1.5, S * 0.5, S * 0.44, 5, [grey(0.86), grey(0.62), grey(0.45, 0.8)], [grey(0.5), grey(0.7)]);
  petalFlower(g, S * 1.5, S * 0.5, S * 0.24, 5, [grey(0.92), grey(0.72), grey(0.5, 0.6)], [grey(0.52), grey(0.72)]);
  // 2 花苞：闭合的水滴形，侧边暗
  g.save(); g.translate(S * 2.5, S * 0.9);
  for (const [sx, lum] of [[-1, 0.55], [1, 0.7], [0, 0.82]]) {
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(S * (0.22 + sx * 0.04), -S * 0.2, S * (0.12 + sx * 0.05), -S * 0.62, sx * S * 0.03, -S * 0.78);
    g.bezierCurveTo(-S * (0.12 - sx * 0.05), -S * 0.62, -S * (0.22 - sx * 0.04), -S * 0.2, 0, 0);
    g.fillStyle = grey(lum); g.fill(); g.strokeStyle = grey(0.4, 0.7); g.lineWidth = 3; g.stroke();
  }
  g.restore();
  // 3 碎花：单朵小五瓣
  petalFlower(g, S * 3.5, S * 0.5, S * 0.42, 5, [grey(0.9), grey(0.74), grey(0.5, 0.7)], [grey(0.6), grey(0.78)]);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 八音盒底座木纹（横向年轮条纹） */
export function makeWoodTexture() {
  const W = 1024, H = 256;
  const [c, g] = canvas(W, H);
  const r = rng(5);
  g.fillStyle = '#6b3d22'; g.fillRect(0, 0, W, H);
  for (let k = 0; k < 160; k++) {
    const y = r() * H, a = 0.05 + r() * 0.12, w = 1 + r() * 3;
    g.strokeStyle = r() < 0.5 ? `rgba(40,18,8,${a})` : `rgba(170,110,60,${a})`;
    g.lineWidth = w;
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= W; x += 32) g.lineTo(x, y + Math.sin(x * 0.006 + k) * 4 + Math.sin(x * 0.03 + k * 3) * 1.2);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function makeGlowTexture() {
  const S = 128;
  const [c, g] = canvas(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export function makeBackground() {
  const W = 512, H = 512;
  const [c, g] = canvas(W, H);
  const gr = g.createRadialGradient(W * 0.5, H * 0.42, 10, W * 0.5, H * 0.5, W * 0.75);
  gr.addColorStop(0, '#262d4b'); gr.addColorStop(0.55, '#1f2644'); gr.addColorStop(1, '#191e35');   // 参考背景约 #2d2e4a，冬夜取 #1f2644（明度≈0.14、饱和≈0.54）
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
