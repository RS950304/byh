// 编辑机位的开合：拿着东西或工具时镜头推近（全推）；点空地、选中盘上的东西、拖着放完之后只温和推近约一半（半推，盒沿还看得见）。
// 推近了转盘就停住，一直停到「听听看」、取消选中托盘里的东西或 Esc，再推回全景、转盘从当前拍续上。
// 不做「放手几秒自动推回」：试玩里它让下一次点击落在已经变了的画面上，是「点不上」的主因。
// 空白处拖动转盘（含松手后的一点惯性）、双指或滚轮缩放、前后平移也在这里。时间全用应用时钟，截图可复现。
import { STEPS } from '../core/grid.js';

const IN_SEC = 0.75, HALF_SEC = 1.15, OUT_SEC = 0.9;
const HALF = 0.5;                 // 半推：混合到编辑机位的一半
const ZOOM_MIN = 0.45, ZOOM_MAX = 2.2;
const WIRE_ZOOM_PORTRAIT = 0.46, WIRE_ZOOM_LANDSCAPE = 0.8;   // 拉线要看得到两头
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

export function createViewCtl({ world, player, clock, onChange = () => {} }) {
  let on = false, k = 0, kFrom = 0, kTo = 0, dur = IN_SEC, t0 = -99;
  let zoom = 1, zoomTo = 1, z = null, zTo = null;
  let held = false, wire = false;
  let spinV = 0, lastT = null;            // 转盘惯性（弧度每秒）
  let stoppedByEdit = false;

  const zDef = () => world.getEditView().zDefault;
  const portrait = () => window.innerWidth < window.innerHeight;
  function apply() { world.setEditView({ k, zoom, z }); }
  const baseZoom = () => (wire ? (portrait() ? WIRE_ZOOM_PORTRAIT : WIRE_ZOOM_LANDSCAPE) : 1);
  const baseZ = () => (wire ? (portrait() ? -1.3 : 0) : null);

  const api = {
    get on() { return on; },
    get k() { return k; },
    get zoom() { return zoom; },
    get moving() { return k !== kTo; },
    /** 半推（点空地、选中盘上的东西）还是全推 */
    get half() { return on && kTo === HALF; },
    /** 手指 / 鼠标键按着时惯性不走 */
    hold(h) { held = h; },
    enter({ forWire = false, half = false } = {}) {
      const T = clock.now();
      if (wire !== forWire || !on) { wire = forWire; zoomTo = baseZoom(); zTo = baseZ(); if (k < 0.02) { zoom = zoomTo; z = zTo; } }
      const to = half ? HALF : 1;
      if (player.playing) { player.stop(); stoppedByEdit = true; }
      if (!on || to !== kTo) { kFrom = k; kTo = to; t0 = T; dur = half ? HALF_SEC : IN_SEC; }
      if (on) return;
      on = true; spinV = 0;
      onChange(true);
    },
    exit() {
      if (!on) return;
      on = false; kFrom = k; kTo = 0; dur = OUT_SEC; t0 = clock.now(); spinV = 0; held = false;
      if (stoppedByEdit) { player.play(); stoppedByEdit = false; }
      onChange(false);
    },
    /** 立即到位（截图、切模式） */
    settle() { k = kTo; kFrom = k; t0 = -99; zoom = zoomTo; z = zTo; spinV = 0; apply(); },
    /** 用户转动转盘：dθ 弧度（俯视逆时针为正，即 rotation.y 增加） */
    rotate(dTheta, dt = 0) {
      if (!on) return;
      player.nudge((-dTheta * STEPS) / (2 * Math.PI));
      if (dt > 0) spinV = spinV * 0.6 + (dTheta / dt) * 0.4;
    },
    /** 时间从钉住恢复后：还在编辑机位里就让转盘停住 */
    resync() { if (on && player.playing) { player.stop({ instant: true }); stoppedByEdit = true; } },
    grabSpin() { spinV = 0; },
    /** 手按住了盘上的东西（挪、拉线、从托盘拖过来）：转盘当场停住，镜头不动；之后要么 enter 要么 exit */
    freeze() { spinV = 0; if (player.playing) { stoppedByEdit = true; player.stop({ instant: true }); } player.nudge(0); },
    zoomBy(f) { zoomTo = zoom = clamp(zoom * f, ZOOM_MIN, ZOOM_MAX); apply(); },
    panZ(dz) { z = zTo = clamp((z ?? zDef()) + dz, -2, 6.5); apply(); },
    reset() { zoomTo = baseZoom(); zTo = baseZ(); },
    update(T) {
      const dt = lastT === null ? 0 : clamp(T - lastT, 0, 0.1);
      lastT = T;
      const want = kTo;
      let dirty = false;
      if (k !== want) {
        const x = clamp((T - t0) / dur, 0, 1);
        k = x >= 1 ? want : kFrom + (want - kFrom) * ease(x);
        dirty = true;
      }
      if (Math.abs(zoom - zoomTo) > 1e-3 || (z ?? zDef()) !== (zTo ?? zDef())) {
        const a = 1 - Math.exp(-dt * 8);
        zoom += (zoomTo - zoom) * a;
        const zc = z ?? zDef(), zt = zTo ?? zDef();
        z = Math.abs(zc - zt) < 1e-3 ? zTo : zc + (zt - zc) * a;
        dirty = true;
      }
      if (spinV && !held) {
        player.nudge((-spinV * dt * STEPS) / (2 * Math.PI));
        spinV *= Math.exp(-dt * 5);
        if (Math.abs(spinV) < 0.02) spinV = 0;
      }
      if (dirty) apply();
    },
  };
  return api;
}
