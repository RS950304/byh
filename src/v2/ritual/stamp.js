// [fb·p2b] 信纸右上角的邮票 = 自己这只盒子的定格画面（玩家反馈：「邮票放大，用自己盒子的定格画面」）。
//   一帧盒子（ui/snap.js captureBox，4:5）→ 提亮暗部、铺一层纸色 → 白边 + 齿孔（perforated）→ 半个圆邮戳「二〇二六 · 圣诞」+ 波浪注销线（约 50% 墨）
//   → 底边一行小金字「拧给你听 · 圣诞」。按显示尺寸的 2 倍画（再由浏览器缩），源帧先逐级减半缩小（渲染器没开抗锯齿）。
//   链接带不了图：收礼端解码出同一只盒子，本地再截一张，照同一套做法出邮票。
import { perforated, downscale } from '../ui/snap.js';

const SERIF = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif';
const TAU = Math.PI * 2;

/** 提亮暗部 + 纸色（暖白）薄薄一层：像印在纸上的照片 */
function develop(c) {
  const g = c.getContext('2d');
  const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
  const P = [244, 234, 214];
  for (let i = 0; i < d.length; i += 4) {
    for (let k = 0; k < 3; k++) {
      let v = d[i + k] / 255;
      v = 0.1 + 0.9 * Math.pow(v, 0.78);          // 暗部抬起来
      v = v * 0.86 + (P[k] / 255) * 0.14 * (0.6 + 0.4 * v);   // 纸色
      d[i + k] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  }
  g.putImageData(im, 0, 0);
  return c;
}

/**
 * shot：一帧盒子（canvas，宽高比约 4:5）；w × h：显示尺寸（CSS 像素）。返回 2 倍大小的 canvas。
 */
export function makeStamp(shot, w, h) {
  const W = w * 2, H = h * 2;
  const pad = Math.round(W * 0.07), cap = Math.round(H * 0.12);
  const iw = W - pad * 2, ih = H - pad - cap;
  const pic = shot ? develop(downscale(shot, iw, ih)) : null;
  return perforated(W, H, Math.max(2, W * 0.022), Math.max(7, W * 0.075), (g) => {
    g.fillStyle = '#f8f1e1'; g.fillRect(0, 0, W, H);
    if (pic) g.drawImage(pic, pad, pad);
    else { const gr = g.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, W * 0.7); gr.addColorStop(0, '#2f5a58'); gr.addColorStop(1, '#14302f'); g.fillStyle = gr; g.fillRect(pad, pad, iw, ih); }
    g.strokeStyle = 'rgba(160,124,70,.45)'; g.lineWidth = Math.max(1, W * 0.008); g.strokeRect(pad + 0.5, pad + 0.5, iw - 1, ih - 1);
    // 底边小金字
    g.fillStyle = '#a7843f'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `600 ${Math.round(cap * 0.5)}px ${SERIF}`;
    g.fillText('拧给你听 · 圣诞', W / 2, H - cap * 0.52);
    // 半个圆邮戳（圆心落在左边缘外侧一点）+ 往右的波浪注销线
    const R = W * 0.36, cx = W * 0.06, cy = H * 0.3;
    g.save();
    g.globalAlpha = 0.55;
    // 盒子是夜景、画面偏暗：邮戳用浅色油墨（压在暗画面上才读得出），带一点暗边
    g.strokeStyle = '#f6ead0'; g.fillStyle = '#f6ead0';
    g.shadowColor = 'rgba(20,12,6,.7)'; g.shadowBlur = Math.max(1, W * 0.01);
    g.lineWidth = Math.max(1.4, W * 0.014);
    g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2, Math.PI / 2); g.stroke();
    g.lineWidth = Math.max(1, W * 0.008);
    g.beginPath(); g.arc(cx, cy, R * 0.72, -Math.PI / 2, Math.PI / 2); g.stroke();
    // 邮戳字：沿两圈之间的弧排（从上到下）
    const txt = [...'二〇二六·圣诞'];
    const fs = R * 0.24, rr = R * 0.86;
    g.font = `700 ${fs}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    txt.forEach((ch, i) => {
      const a = -Math.PI / 2 + 0.28 + (i / (txt.length - 1)) * (Math.PI - 0.56);
      g.save(); g.translate(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); g.rotate(a + Math.PI / 2); g.fillText(ch, 0, 0); g.restore();
    });
    // 注销线：三道波浪，从邮戳右侧往右
    g.lineWidth = Math.max(1.2, W * 0.012);
    for (let k = -1; k <= 1; k++) {
      const y0 = cy + k * R * 0.32;
      g.beginPath();
      for (let x = cx + R * 1.06, n = 0; x <= W * 0.98; x += 2, n++) {
        const y = y0 + Math.sin((x - cx) / (W * 0.085) * TAU * 0.5) * R * 0.07;
        n ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
    g.restore();
  });
}
