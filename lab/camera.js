// 取景：绕盒子旋转的相机 + 固定机位 + 按包围盒投影求适配距离
//
// 接口：
//   const rig = new CameraRig(camera, { extraBounds: () => [Vector3...] })
//   rig.cam / rig.goal       当前与目标参数 { az, pol, dist, target }（pol = 离竖直的极角，仰角 = 90° - pol）
//   rig.apply(c?)            按参数摆相机
//   rig.setShot(name)        机位：wide（全景，自动适配）/ stream / cliff / tree / top / snow
//   rig.fitWide(az?, pol?)   求全景距离与目标点：底座 + 罩子（按 dome.js 当前罩形）+ 所有立件的包围点投影，横纵视场角都参与
//   rig.clampDist(d)         缩放范围（上限随适配距离放宽，竖屏也能缩回全景）
// 只在请求机位或 resize 时适配；编辑（刷、摆）不会动镜头。
import * as THREE from 'three';
import { RI, BASE_TOP } from './terrain.js';
import { DOME, domeProfile } from './dome.js';

export const BASE_R = 8.4;          // 半球罩时的底座最大半径（其他罩形见 dome.js DOME.BR / BH）
export const BASE_H = 1.35;         // 半球罩时的底座高度
// [globe·r12] 水晶球：默认仰角 21° → 见 ELEV_GLOBE（几乎平视，罩子轮廓接近正圆）；老罩形仍 21°。开发用 ?elev=度 覆盖
const ELEV_Q = typeof location !== 'undefined' ? parseFloat(new URLSearchParams(location.search).get('elev')) : NaN;
const ELEV_GLOBE = 14;
export const ELEV = Number.isFinite(ELEV_Q) ? ELEV_Q : DOME.globe ? ELEV_GLOBE : 21;   // 默认仰角（度）
const POL = THREE.MathUtils.degToRad(90 - ELEV);

// 固定机位（可复现）。wide 只给方位与仰角，距离和目标点由适配求出
export const SHOTS = {
  wide: { az: 0.32, pol: POL },
  stream: { az: 0.2, pol: 1.0, dist: 10.5, target: [0.9, 0.3, 1.6] },
  cliff: { az: 0.42, pol: 1.0, dist: 11.5, target: [-2.5, 0.5, -2.0] },
  tree: { az: 0.36, pol: 1.16, dist: 15, target: [0.7, 3.1, -2.6] },
  top: { az: 0.0, pol: 0.2, dist: 26, target: [0, 0, 0] },
  snow: { az: 0.2, pol: 0.95, dist: 10, target: [3.2, 0.6, 0.0] },
};

// 盒体包围点：罩子轮廓（随 dome.js 当前形状）+ 底座上下沿；无罩时换成地块边缘（地面与一级台地高度）
// 按形状缓存，切换罩形后 fitWide 自动用新的一组
const _box = new Map();
function boxPts() {
  if (_box.has(DOME.name)) return _box.get(DOME.name);
  const pts = [];
  if (DOME.glass) {
    for (const [rr, yy] of domeProfile(16)) {                      // [globe·r12] 16 档：水晶球的赤道（最宽处）要采到
      const n = rr < 1e-3 ? 1 : 48, y = yy + BASE_TOP;
      for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr)); }
    }
  } else {
    for (const y of [0, 1.0]) for (let k = 0; k < 64; k++) { const a = (k / 64) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * RI, y, Math.sin(a) * RI)); }
  }
  for (const y of [BASE_TOP, BASE_TOP - DOME.BH]) for (let k = 0; k < 64; k++) { const a = (k / 64) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * DOME.BR, y, Math.sin(a) * DOME.BR)); }
  _box.set(DOME.name, pts);
  return pts;
}

export class CameraRig {
  constructor(camera, { extraBounds = () => [], uiInset = null, obstacleBounds = null } = {}) {
    this.camera = camera;
    this.extraBounds = extraBounds;
    // [ui·r12] 界面量出来的实际占位（v2 用）：() => { rects: [{ x0, x1, top }]（CSS 像素）} | null。null = 按老的写死高度
    this.uiInset = uiInset;
    // [ui·r12] 和界面比「挡没挡住」时用的包围点（不放宽的钥匙等）；不给 = 用 extraBounds
    this.obstacleBounds = obstacleBounds;
    this.cam = { az: SHOTS.wide.az, pol: SHOTS.wide.pol, dist: 28, target: new THREE.Vector3(0, 1.5, 0) };
    this.goal = { ...this.cam, target: this.cam.target.clone() };
    this.wideDist = 28;
    this.shot = 'wide';
  }
  apply(c = this.cam) {
    const s = Math.sin(c.pol);
    this.camera.position.set(c.target.x + c.dist * s * Math.sin(c.az), c.target.y + c.dist * Math.cos(c.pol), c.target.z + c.dist * s * Math.cos(c.az));
    this.camera.lookAt(c.target);
  }
  /** 安全区（占画面比例）：上 6%，左右 4%，下方给工具栏 */
  margins() {
    const W = innerWidth, H = innerHeight;
    // [ui·r12] 有界面实测：下边只留一条窄边（画面边缘），界面面板当「障碍」另算（fitWide 里逐点让开，见 UI_GAP）
    const ins = this.uiInset && this.uiInset();
    if (ins && ins.rects && ins.rects.length) return { top: 0.06, side: 0.04, bottom: Math.max(0.025, 14 / H), rects: ins.rects };
    const uiPx = W < 700 ? 150 : 118;
    return { top: 0.06, side: 0.04, bottom: Math.min(0.3, uiPx / H + 0.015) };
  }
  /** 全景适配：方向固定，迭代平移目标点 + 调距离，让所有包围点的投影落进安全区 */
  fitWide(az = SHOTS.wide.az, pol = SHOTS.wide.pol) {
    // [ui·r12] 界面面板 = 障碍：先按画面边缘适配；再看盒子（罩子 + 底座 + 立件 + 钥匙）有没有点落进哪块面板的横向范围、又低过它的上沿，
    // 有就把下边抬到那块面板上沿之上（多留 UI_GAP）重新适配，几轮收敛。底座下沿是圆弧，两侧的面板只要不真的压住就不让。
    const m = this.margins();
    if (!m.rects || !m.rects.length) return this._fit(az, pol, m, boxPts().concat(this.extraBounds()));
    const H = innerHeight, UI_GAP = 12;
    const all = boxPts().concat(this.extraBounds());
    const tight = boxPts().concat(this.obstacleBounds ? this.obstacleBounds() : this.extraBounds());
    let mm = { ...m }, p = null;
    for (let it = 0; it < 8; it++) {
      p = this._fit(az, pol, mm, all);
      let need = 0;                                   // 需要再往上让的像素
      const scr = this._screen(p, tight);
      for (const r of mm.rects) {
        for (const q of scr) if (q.x >= r.x0 && q.x <= r.x1) need = Math.max(need, q.y - (r.top - UI_GAP));
      }
      if (need <= 0.5) break;
      mm = { ...mm, bottom: Math.min(0.6, mm.bottom + (need * 1.05) / H) };
    }
    this.lastFit = { bottom: mm.bottom };
    return p;
  }
  /** 一组包围点在机位 p 下的屏幕坐标（CSS 像素） */
  _screen(p, pts) {
    const cam = this.camera;
    const ty = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), tx = ty * cam.aspect;
    const s = Math.sin(p.pol);
    const back = new THREE.Vector3(s * Math.sin(p.az), Math.cos(p.pol), s * Math.cos(p.az));
    const fwd = back.clone().negate();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    const pos = p.target.clone().addScaledVector(back, p.dist), d = new THREE.Vector3();
    return pts.map((q) => { d.subVectors(q, pos); const z = d.dot(fwd); return { x: (d.dot(right) / (z * tx) + 1) / 2 * innerWidth, y: (1 - d.dot(up) / (z * ty)) / 2 * innerHeight }; });
  }
  _fit(az, pol, m, pts) {
    const cam = this.camera;
    const ty = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), tx = ty * cam.aspect;
    // 安全区在 NDC 中的范围
    const X0 = -1 + 2 * (m.sideL ?? m.side), X1 = 1 - 2 * (m.sideR ?? m.side), Y0 = -1 + 2 * m.bottom, Y1 = 1 - 2 * m.top;   // [fb·p2b] sideL / sideR：左右不对称取景（收礼首屏、送礼成功页）
    const s = Math.sin(pol);
    const back = new THREE.Vector3(s * Math.sin(az), Math.cos(pol), s * Math.cos(az));   // 目标点 → 相机
    const fwd = back.clone().negate();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    const target = new THREE.Vector3(0, 1.5, 0);
    let dist = 30;
    const pos = new THREE.Vector3(), d = new THREE.Vector3();
    const ext = () => {
      pos.copy(target).addScaledVector(back, dist);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of pts) {
        d.subVectors(p, pos);
        const z = d.dot(fwd), x = d.dot(right) / (z * tx), y = d.dot(up) / (z * ty);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return { x0, x1, y0, y1 };
    };
    for (let it = 0; it < 60; it++) {
      const e = ext();
      if (m.below) e.y0 -= 2 * m.below / innerHeight;   // [fb·p2b] 盒子下面挂着一块固定高度的界面（手机收礼首屏的信封 + 提示字）：和盒子当一组适配、居中
      // 居中到安全区中心
      // [cam·B4] vFrac：上下的空按「上 : 下 = vFrac : 1 − vFrac」分（手机布置全景 0.45：球略偏上，不贴着底部界面）
      const sl = (Y1 - Y0) - (e.y1 - e.y0), vc = m.vFrac != null ? Y1 - sl * m.vFrac - (e.y1 - e.y0) / 2 : (Y0 + Y1) / 2;
      const cx = (e.x0 + e.x1) / 2 - (X0 + X1) / 2, cy = m.vAlign === 'top' ? e.y1 - Y1 : (e.y0 + e.y1) / 2 - vc;   // [fb·p2b] vAlign 'top'：横向撑满时贴上沿（手机收礼 / 完成页：球上移，下面让给信封 / 面板）
      target.addScaledVector(right, cx * dist * tx * 0.8).addScaledVector(up, cy * dist * ty * 0.8);
      // 按较紧的一边缩放距离
      const k = Math.max((e.x1 - e.x0) / (X1 - X0), (e.y1 - e.y0) / (Y1 - Y0));
      dist *= 1 + (k - 1) * 0.8;
    }
    return { az, pol, dist, target };
  }
  setShot(name) {
    const s = SHOTS[name] || SHOTS.wide;
    this.shot = SHOTS[name] ? name : 'wide';
    let p;
    if (this.shot === 'wide') { p = this.fitWide(s.az, s.pol); this.wideDist = p.dist; this.setWideRef(p); }
    else p = { az: s.az, pol: s.pol, dist: s.dist, target: new THREE.Vector3(...s.target) };
    Object.assign(this.cam, { az: p.az, pol: p.pol, dist: p.dist }); this.cam.target.copy(p.target);
    Object.assign(this.goal, { az: p.az, pol: p.pol, dist: p.dist }); this.goal.target.copy(p.target);
    this.apply();
  }
  /** 尺寸变化：全景下重新适配（不是编辑引起的，不会跟笔跳） */
  onResize() {
    if (this.shot !== 'wide') return;
    const p = this.fitWide(this.goal.az, this.goal.pol);
    this.wideDist = p.dist; this.setWideRef(p);
    this.goal.dist = this.cam.dist = p.dist; this.goal.target.copy(p.target); this.cam.target.copy(p.target);
    this.apply();
  }
  /** [fb·12-06] 默认全景机位（盒子坐标）：v2 的背景摄影棚按它投影（look.js） */
  setWideRef(p) { this.wideRef = { az: p.az, pol: p.pol, dist: p.dist, target: p.target.clone() }; }
  clampDist(d) { return Math.min(Math.max(d, 6), Math.max(40, this.wideDist * 1.15)); }
}

/** 立件包围盒的 8 个角（用于全景适配） */
export function propBounds(props) {
  const out = [], b = new THREE.Box3();
  for (const p of props) {
    if (p.dying) continue;
    b.setFromObject(p.g);
    if (b.isEmpty()) continue;
    for (let k = 0; k < 8; k++) out.push(new THREE.Vector3(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z));
  }
  return out;
}
