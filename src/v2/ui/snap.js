// [fb·p2b] 截一帧盒子（人格卡、写信页的邮票、完成页、收礼端都用它）+ 齿边纸 + 高质量缩小。
//   从 persona/ui.js 的 capture() / perforated() 抽出来：同一份取景规则，各处只换宽高比。
import { Box3, Vector3 } from 'three';

/** 盒子（罩子 + 底座）在屏幕上的范围（CSS 像素）；拿不到 = null。frame() → { objects, camera } */
export function boxRect(frame) {
  if (!frame) return null;
  const { objects, camera } = frame();
  const b = new Box3();
  for (const ob of objects) b.union(new Box3().setFromObject(ob));
  if (b.isEmpty()) return null;
  const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, v = new Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera);
    const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight;
    r.x0 = Math.min(r.x0, x); r.x1 = Math.max(r.x1, x); r.y0 = Math.min(r.y0, y); r.y1 = Math.max(r.y1, y);
  }
  return r;
}

/**
 * [fb·p3] 盒子在屏幕上的真实轮廓范围：逐个网格投影顶点（抽样到每个网格 ≤ 2000 个），不算粒子 / 精灵 / 隐藏的。
 * boxRect 投的是包围盒 8 个角，圆罩圆底座斜着看会大出一圈（大多少随视角变）；要贴着盒子取景时用这个。
 */
export function silRect(frame) {
  if (!frame) return null;
  const { objects, camera } = frame();
  const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, v = new Vector3();
  for (const root of objects) root.traverseVisible((m) => {
    if (!m.isMesh || m.isInstancedMesh || !m.geometry || !m.geometry.attributes.position) return;
    const pos = m.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 2000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).project(camera);
      if (v.z > 1) continue;
      const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight;
      if (x < r.x0) r.x0 = x; if (x > r.x1) r.x1 = x; if (y < r.y0) r.y0 = y; if (y > r.y1) r.y1 = y;
    }
  });
  return r.x1 > r.x0 ? r : null;
}

/**
 * 截一帧：只留盒子那一块（外扩 pad 倍、按 aspect = 宽 / 高 补齐），缩到 ≤ maxW 宽。
 *   grab() → 画好这一帧的 <canvas>（同一个任务里读，不需要 preserveDrawingBuffer）
 *   rect   直接给屏幕范围（CSS 像素）就不用 frame
 *   zoom   > 1 = 往盒子中心再收一点（邮票只要球和底座）
 *   keep   true = 屏幕不够宽时不按 aspect 裁高（返回的图会比 aspect 窄）
 */
export function captureBox({ grab, frame, rect = null, aspect = 1.5, pad = 1.12, maxW = 1400, zoom = 1, cy = 0.5, keep = false } = {}) {
  try {
    const R = rect || boxRect(frame);
    const src = grab();
    if (!src || !src.width) return null;
    const k = src.width / innerWidth;   // CSS 像素 → 画布像素
    let x0 = 0, y0 = 0, w = src.width, h = src.height;
    if (R && R.x1 > R.x0 && R.y1 > R.y0) {
      const cx = (R.x0 + R.x1) / 2 * k, cyy = (R.y0 + (R.y1 - R.y0) * cy) * k;
      w = (R.x1 - R.x0) * k * pad / zoom; h = (R.y1 - R.y0) * k * pad / zoom;
      if (w / h < aspect) w = h * aspect; else h = w / aspect;
      if (w > src.width) { w = src.width; if (!keep) h = w / aspect; }   // keep：屏幕不够宽时宁可窄一点，也不裁掉盒子（[fb·p3] 明信片：两边由画的人补）
      if (h > src.height) { h = src.height; w = Math.min(src.width, h * aspect); }
      x0 = Math.max(0, Math.min(src.width - w, cx - w / 2)); y0 = Math.max(0, Math.min(src.height - h, cyy - h / 2));
    }
    const s = Math.min(1, maxW / w);
    const c = document.createElement('canvas');
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(src, x0, y0, w, h, 0, 0, c.width, c.height);
    return c;
  } catch (e) { return null; }
}

/** 高质量缩小：每次至多减半（渲染器没开抗锯齿，一步缩会出锯齿 / 摩尔纹） */
export function downscale(src, w, h) {
  let cur = src, cw = src.width, ch = src.height;
  while (cw / 2 >= w && ch / 2 >= h) {
    const n = document.createElement('canvas'); n.width = Math.round(cw / 2); n.height = Math.round(ch / 2);
    const g = n.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, n.width, n.height);
    cur = n; cw = n.width; ch = n.height;
  }
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, w, h);
  return out;
}

/** 一张带齿边的纸（离屏画好再贴）：w × h，孔半径 r、孔距 gap */
export function perforated(w, h, r, gap, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  paint(g, w, h);
  g.globalCompositeOperation = 'destination-out';
  const nx = Math.round(w / gap), ny = Math.round(h / gap), sx = w / nx, sy = h / ny;
  g.beginPath();
  for (let i = 0; i <= nx; i++) { g.moveTo(i * sx + r, 0); g.arc(i * sx, 0, r, 0, Math.PI * 2); g.moveTo(i * sx + r, h); g.arc(i * sx, h, r, 0, Math.PI * 2); }
  for (let j = 1; j < ny; j++) { g.moveTo(r, j * sy); g.arc(0, j * sy, r, 0, Math.PI * 2); g.moveTo(w + r, j * sy); g.arc(w, j * sy, r, 0, Math.PI * 2); }
  g.fill();
  g.globalCompositeOperation = 'source-over';
  return c;
}
