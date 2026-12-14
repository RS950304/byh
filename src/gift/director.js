// 礼物流程的镜头。机位 = { target, pitch, yaw, dist, ox, oy }；ox、oy 是画面整体平移（占画幅的比例，正数 = 内容往左 / 往上）。
// 机位用函数表示，每帧现算，所以转屏、改窗口大小都不用管。
import * as THREE from 'three';

const d2r = THREE.MathUtils.degToRad, r2d = THREE.MathUtils.radToDeg;
const v = new THREE.Vector3(), dir = new THREE.Vector3();
export const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const easeOut = (x) => 1 - Math.pow(1 - x, 3);

export function createDirector(world) {
  const cam = world.camera;
  const probe = new THREE.PerspectiveCamera(cam.fov, 1, cam.near, cam.far);
  const size = () => ({ w: window.innerWidth, h: window.innerHeight, aspect: window.innerWidth / window.innerHeight });
  let active = false, cur = null, from = null, to = null, t = 0, dur = 0, pin = null;

  function place(c, p, view) {
    const { w, h, aspect } = view || size();
    const a = d2r(p.pitch), y = d2r(p.yaw);
    c.position.set(p.target[0] + Math.sin(y) * Math.cos(a) * p.dist, p.target[1] + Math.sin(a) * p.dist, p.target[2] + Math.cos(y) * Math.cos(a) * p.dist);
    c.up.set(0, 1, 0);
    c.lookAt(p.target[0], p.target[1], p.target[2]);
    c.fov = probe.fov; c.aspect = aspect; c.near = probe.near; c.far = probe.far;
    if (p.ox || p.oy) c.setViewOffset(w, h, p.ox * w, p.oy * h, w, h); else c.clearViewOffset();
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
  }
  /** 把世界里的一点放到画面的 (sx, sy)（0..1），返回补好 ox、oy 的机位 */
  function anchor(p, point, sx, sy, view) {
    const q = { ...p, ox: 0, oy: 0 };
    place(probe, q, view);
    v.copy(point).project(probe);
    q.ox = (v.x + 1) / 2 - sx; q.oy = (1 - v.y) / 2 - sy;
    return q;
  }
  /** 调 dist，让 top、bot 两点在画面上的高度差 = span（占画高） */
  function fitSpan(p, top, bot, span, view) {
    const q = { ...p, ox: 0, oy: 0 };
    for (let i = 0; i < 6; i++) {
      place(probe, q, view);
      const a = v.copy(top).project(probe).y, b = v.copy(bot).project(probe).y;
      q.dist *= (a - b) / 2 / span;
    }
    return q;
  }
  const ring = new THREE.Vector3();
  /** 水平圆盘（半径 r、高 y）在画面上的外框：{ w, h }，占画幅的比例 */
  function discSpan(p, r, view) {
    place(probe, { ...p, ox: 0, oy: 0 }, view);
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      ring.set(Math.cos(a) * r, 0, Math.sin(a) * r).project(probe);
      x0 = Math.min(x0, ring.x); x1 = Math.max(x1, ring.x); y0 = Math.min(y0, ring.y); y1 = Math.max(y1, ring.y);
    }
    return { w: (x1 - x0) / 2, h: (y1 - y0) / 2 };
  }
  /** 调 dist，让半径 r 的圆盘占画宽 width；占画高不超过 maxH */
  function fitDisc(p, r, width, maxH = 1, view) {
    const q = { ...p, ox: 0, oy: 0 };
    for (let i = 0; i < 6; i++) { const s = discSpan(q, r, view); q.dist *= Math.max(s.w / width, s.h / maxH); }
    return q;
  }
  /** 现在这台相机 → 机位参数，供平滑接管用 */
  function fromCamera() {
    cam.updateMatrixWorld();
    cam.getWorldDirection(dir);
    const hz = dir.x * dir.x + dir.z * dir.z;       // 视线上离竖轴最近的一点当目标
    const s = hz > 0.02 ? -(cam.position.x * dir.x + cam.position.z * dir.z) / hz : cam.position.y;
    const tg = cam.position.clone().addScaledVector(dir, s);
    const view = cam.view && cam.view.enabled ? cam.view : null;
    return {
      target: [tg.x, tg.y, tg.z], dist: s,
      pitch: r2d(Math.asin(-dir.y)), yaw: r2d(Math.atan2(-dir.x, -dir.z)),
      ox: view ? view.offsetX / view.fullWidth : 0, oy: view ? view.offsetY / view.fullHeight : 0,
    };
  }
  const mix = (a, b, k) => ({
    target: a.target.map((x, i) => x + (b.target[i] - x) * k),
    pitch: a.pitch + (b.pitch - a.pitch) * k, yaw: a.yaw + (b.yaw - a.yaw) * k,
    dist: a.dist * Math.pow(b.dist / a.dist, k),
    ox: a.ox + (b.ox - a.ox) * k, oy: a.oy + (b.oy - a.oy) * k,
  });

  return {
    anchor, fitSpan, fitDisc, discSpan, place, size, mix,
    get active() { return active; },
    get moving() { return t < dur; },
    /** 切过去。seconds = 0 直接到位 */
    go(poseFn, seconds = 0, ease = easeInOut) {
      if (!active || !cur) cur = fromCamera();
      active = true;
      from = seconds > 0 ? cur : null;
      to = { fn: poseFn, ease }; t = 0; dur = seconds;
    },
    /** 让世界里一点钉在屏幕 (sx, sy)，直到 unpin；推近时手指底下的东西不跑 */
    pin(pointFn, sx, sy) { pin = { pointFn, sx, sy }; },
    unpin() { pin = null; },
    get pinned() { return !!pin; },
    release() {
      if (!active) return;
      active = false; cur = null; pin = null;
      cam.clearViewOffset();
      world.setShot('wide');
      world.resize(window.innerWidth, window.innerHeight);
    },
    update(dt) {
      if (!active || !to) return;
      t = Math.min(dur, t + dt);
      const goal = to.fn();
      let p = from && dur > 0 ? mix(from, goal, to.ease(t / dur)) : goal;
      if (t >= dur) from = null;
      if (pin) p = anchor(p, pin.pointFn(), pin.sx, pin.sy);
      cur = p;
      place(cam, p);
    },
    /** 世界点 → 屏幕像素 */
    project(point, out = {}) {
      const { w, h } = size();
      v.copy(point).project(cam);
      out.x = ((v.x + 1) / 2) * w; out.y = ((1 - v.y) / 2) * h; out.ok = v.z < 1;
      return out;
    },
  };
}
