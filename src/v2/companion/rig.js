// [sq2] 松鼠的动作件：二阶弹簧（固定子步长，30 帧 / 60 帧结果一样稳）、两段手臂 IK。
//   用户 12-03：「动态动作也要自然，比如毛，比如爪子，比如形体」—— 所有姿态参数都走弹簧（缓起缓停、可以略冲过头再回来），不线性插值、不跳姿态。
import * as THREE from 'three';

const H = 1 / 240;   // 子步长（秒）：ω ≤ 40 rad/s 时半隐式欧拉稳定

/** 一个二阶弹簧：x 追 target，ω 固有频率（rad/s），ζ 阻尼比（1 = 临界，不冲过头；< 1 会冲过头再回来） */
export class Spring {
  constructor(x = 0, w = 10, z = 1) { this.x = x; this.v = 0; this.w = w; this.z = z; this.acc = 0; }
  /** 推进 dt 秒；ext = 额外角加速度（惯性力），在整段 dt 里恒定 */
  step(target, dt, ext = 0) {
    this.acc += dt;
    const w = this.w, z = this.z;
    while (this.acc >= H) {
      this.acc -= H;
      this.v += (w * w * (target - this.x) - 2 * z * w * this.v + ext) * H;
      this.x += this.v * H;
    }
    return this.x;
  }
  kick(dv) { this.v += dv; }
}

/** 一组同参数风格的弹簧，按名字取 */
export class Springs {
  constructor(init, params) { this.s = {}; for (const k in init) { const [w, z] = params[k] || [10, 1]; this.s[k] = new Spring(init[k], w, z); } }
  step(G, dt) { for (const k in this.s) this.s[k].step(G[k], dt); }
  get(k) { return this.s[k].x; }
}

const _u = new THREE.Vector3(), _w = new THREE.Vector3(), _e = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _m = new THREE.Matrix4(), _qs = new THREE.Quaternion(), _qe = new THREE.Quaternion();
/** 一根骨朝向：本地 −y 指向 dir，本地 +z 尽量朝 hint */
function boneQuat(dir, hint, out) {
  _y.copy(dir).normalize().negate();
  _z.copy(hint).addScaledVector(_y, -hint.dot(_y));
  if (_z.lengthSq() < 1e-8) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _z.normalize();
  _x.crossVectors(_y, _z).normalize();
  _m.makeBasis(_x, _y, _z);
  return out.setFromRotationMatrix(_m);
}
/**
 * 两段 IK（全在父空间 = 臀部本地）：sh 肩（位置固定）、el 肘（sh 的子，位置 (0, −L1, 0)），target = 爪心，pole = 肘往哪边弯，
 * palm = 前臂 +z（手指那面）朝哪。手够不着时伸直指向目标。
 */
export function ik2(sh, el, L1, L2, target, pole, palm) {
  _u.copy(target).sub(sh.position);
  const d = Math.min(L1 + L2 - 1e-4, Math.max(Math.abs(L1 - L2) + 1e-4, _u.length()));
  _u.normalize();
  const a = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
  _w.copy(pole).addScaledVector(_u, -pole.dot(_u));
  if (_w.lengthSq() < 1e-8) _w.set(0, -1, 0);
  _w.normalize();
  _e.copy(sh.position).addScaledVector(_u, Math.cos(a) * L1).addScaledVector(_w, Math.sin(a) * L1);   // 肘（父空间）
  boneQuat(_x.copy(_e).sub(sh.position), _z.copy(_u), _qs);
  sh.quaternion.copy(_qs);
  // 前臂：父空间里 −y 指向爪心，+z 朝 palm；换到肩本地
  const fd = target.clone().sub(_e);
  boneQuat(fd, palm, _qe);
  el.quaternion.copy(_qs.invert().multiply(_qe));
}
