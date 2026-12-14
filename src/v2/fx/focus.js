// 首演对焦（原型，协调人 11-30）：首演时镜头轻轻推向起因，演完退回用户原来的机位。
// 相机归壳（G）。壳在 main.js 里接一行：
//   ctx.cameraFocus = createCameraFocus({ goal: camGoal, getAlpha: () => alpha, canvas, clampDist: (d) => camRig.clampDist(d) });
// fx 只调：ctx.cameraFocus.focus(worldPoint, amount, dur) / release(dur)，每帧 update(dt)（fx.update 里调，壳不用管）。
//
// 规矩：
//   - 只改 goal 的 dist 和 target（不动方位、仰角），壳每帧照旧把 cam 缓向 goal。
//   - goal 在「盒子坐标」里，盒子绕 y 转 alpha：世界点要先转 −alpha。播放中盒子在转，每帧按当时的 alpha 重算。
//   - 推近 amount（0.3 = 近 30%），target 往起因挪 TARGET_K（不全挪过去，钥匙尽量留在画面里）。
//   - 用户任何指针 / 滚轮输入：立刻取消，target 退回原处（dist 也退回，滚轮那一下照常叠加在原值上）。
import * as THREE from 'three';

const Y = new THREE.Vector3(0, 1, 0);
const TARGET_K = 0.45;
const ease = (u) => u * u * (3 - 2 * u);

export function createCameraFocus({ goal, getAlpha = () => 0, canvas = null, clampDist = (d) => d } = {}) {
  let saved = null;                  // { dist, target }：对焦前用户的机位
  let anim = null;                   // { t, dur, from: {dist, target}, to: 'focus'|'back' }
  let world = null, amount = 0.3;
  const _p = new THREE.Vector3(), _a = new THREE.Vector3();

  function wanted() {
    _p.copy(world).applyAxisAngle(Y, -getAlpha());
    return { dist: clampDist(saved.dist * (1 - amount)), target: _a.copy(saved.target).lerp(_p, TARGET_K) };
  }
  function cancel() {
    if (!saved) return;
    goal.dist = saved.dist; goal.target.copy(saved.target);
    saved = null; anim = null; world = null;
  }
  const onInput = () => cancel();
  if (canvas) { canvas.addEventListener('pointerdown', onInput, true); canvas.addEventListener('wheel', onInput, { capture: true, passive: true }); }

  return {
    get active() { return !!saved; },
    /** 推近：world = 起因的世界坐标（Vector3 或 {x,y,z}）；amount 推近比例；dur 缓入秒数 */
    focus(p, amt = 0.3, dur = 0.6) {
      if (!saved) saved = { dist: goal.dist, target: goal.target.clone() };
      world = new THREE.Vector3(p.x, p.y, p.z); amount = amt;
      anim = { t: 0, dur, from: { dist: goal.dist, target: goal.target.clone() }, to: 'focus' };
    },
    /** 退回用户原来的机位 */
    release(dur = 0.8) {
      if (!saved) return;
      anim = { t: 0, dur, from: { dist: goal.dist, target: goal.target.clone() }, to: 'back' };
    },
    cancel,
    update(dt) {
      if (!saved || !anim) { if (saved && world) { const w = wanted(); goal.dist = w.dist; goal.target.copy(w.target); } return; }
      anim.t += dt;
      const u = ease(Math.min(1, anim.t / anim.dur));
      const to = anim.to === 'focus' ? wanted() : saved;
      goal.dist = anim.from.dist + (to.dist - anim.from.dist) * u;
      goal.target.copy(anim.from.target).lerp(to.target, u);
      if (anim.t >= anim.dur) {
        if (anim.to === 'back') { saved = null; world = null; }
        anim = null;
      }
    },
    dispose() { cancel(); if (canvas) { canvas.removeEventListener('pointerdown', onInput, true); canvas.removeEventListener('wheel', onInput, { capture: true }); } },
  };
}
