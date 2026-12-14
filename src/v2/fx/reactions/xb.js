// 扩展线 xB（12-02 R9）：N19 雪人对望、N20 靠灯睡、N21 看雪人。说明 docs/m2-contract-changes/X-B.md。
//
// N19 对望：两个挨着的雪人互相转头（首演 1.1 秒：慢慢转过去，对上时一起微微歪一下头 + 几点冷光）。
//   一问一答（过线）：谁唱谁点头（stage 原有的过线小动作）；对面那个在 0.22 秒后歪一下头、帽子跟着一斜，像在回话。
//   每次过线发总线 gaze:beat { id 唱的, other 听的, when, answer }，小住客看雪人时跟着它转头；声音归 E（见 X-B.md）。
// 雪人的头统一在这里每帧摆（builder 的 lookAt，带平滑）：对望 > 炉边看灯 > 回正。
//   炉边看灯（N17 设计稿「转头看灯」）原来没人调 lookAt，头其实不转；这里顺手接上（HEARTH_LOOK，关掉 = 原样）。
// N20 / N21：小住客的姿态、呼吸、暖光、视线全在 ui/guest.js（它按 fx.phaseOf 等首演开始才换姿态）；这里只给首演一点粒子。
import * as THREE from 'three';
import { BUS } from '../../contract.js';
import { store, smooth, easeInOut, warmMotes, coldGlints, propHeight } from './common.js';

export const HEARTH_LOOK = true;
const ANSWER_DELAY = 0.22;   // 对面歪头回应：唱的那一下之后多久（秒）
// 对望时整个雪人转身（协调人 12-02 复审：只转头在默认机位读不出来）：身体朝对面转，最多 BODY_CAP（相对放下时的朝向——
//   放下时雪人朝着相机，所以封顶 = 转完仍是对相机约四分之三侧脸）；剩下的角度由头补（头本身 ±74°）。约 0.6 秒转到位。
//   只改画面上的 group.rotation.y；链接里的朝向是 p.yaw，不动。
export const BODY_CAP = 0.95;          // ≈ 54°
const BODY_RATE = 5;                   // 1 − e^(−5·0.6) ≈ 95%：0.6 秒到位
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const GZ = store();          // N19 实例 key → { a, b, w }（w = 对望程度 0..1）
const _t = new THREE.Vector3();
const tilts = new Map();     // 雪人 id → { t, dur, sgn }

function headPos(api, id, out) {
  const p = api.propPos(id), o = api.objOf(id);
  if (!p) return null;
  return out.set(p.x, p.y + propHeight(o) * 0.85, p.z);
}
function tilt(id, sgn = 1, dur = 0.6) { tilts.set(id, { t: 0, dur, sgn }); }

export const gaze = {
  premiere(item, api) {
    const s = GZ.get(item.key) || GZ.set(item.key, { a: item.anchor, b: item.cause[0], w: 0 });
    let bowed = false;
    return {
      dur: 1.1,
      update(u) {
        s.w = easeInOut(smooth(0, 0.6, u));
        if (!bowed && u > 0.66) {
          bowed = true;
          tilt(s.a, 1, 0.7); tilt(s.b, -1, 0.7);
          const A = api.propPos(s.a), B = api.propPos(s.b);
          if (A && B) coldGlints(api.particles, 4, { x: (A.x + B.x) / 2, y: Math.max(A.y, B.y) + 1.1, z: (A.z + B.z) / 2 }, 0.3, 0.25);
        }
      },
      end() { s.w = 1; },
      cancel() { s.w = 1; },
    };
  },
  resident(item, on) {
    if (!on) { GZ.del(item.key); return; }
    const s = GZ.get(item.key);
    if (s) { s.a = item.anchor; s.b = item.cause[0]; s.w = 1; } else GZ.set(item.key, { a: item.anchor, b: item.cause[0], w: 1 });
  },
  retreat(item, api, { from = 1 } = {}) {
    const s = GZ.get(item.key);
    return { dur: 0.5, update(u) { if (s) s.w = from * (1 - u); }, end() { GZ.del(item.key); } };
  },
  cross(item, e) {
    const { api } = e, s = GZ.get(item.key);
    if (!s || s.w < 0.5) return;
    const singer = e.id, other = singer === s.a ? s.b : s.a;
    const answer = (e.when ?? api.now()) + ANSWER_DELAY;
    api.later(e.when, () => api.after(ANSWER_DELAY, () => tilt(other, singer === s.a ? -1 : 1)));
    api.ctx.bus?.emit?.(BUS.GAZE_BEAT || 'gaze:beat', { id: singer, other, when: e.when, answer });
  },
  /** 每帧摆所有雪人的头：对望 > 炉边看灯 > 回正 */
  tick(dt, t, api) {
    const list = api.ctx.props?.list?.() || [];
    const res = api.result;
    const look = new Map();   // 雪人 id → 目标 id
    for (const s of GZ.all().values()) if (s.w > 0.25) { look.set(s.a, s.b); look.set(s.b, s.a); }
    const k = 1 - Math.exp(-dt * 4);
    for (const [id, tl] of tilts) { tl.t += dt; if (tl.t >= tl.dur) tilts.delete(id); }
    for (const p of list) {
      if (p.type !== 'snowman' || !p.g || !p.g.userData.lookAt) continue;
      const u = p.g.userData;
      let tgt = null;
      const other = look.get(p.id);
      if (other != null) tgt = headPos(api, other, _t);
      else if (HEARTH_LOOK) {
        const ps = res?.propStates?.[p.id];
        if (ps && ps.states.includes('hearth') && ps.partner.hearth != null) {
          const L = api.propPos(ps.partner.hearth), lo = api.objOf(ps.partner.hearth);
          if (L) tgt = _t.set(L.x, L.y + (lo?.userData.lightY || 1.2) * (lo?.scale.y || 1), L.z);   // [resize·r12] 灯高按 y 缩放
        }
      }
      // 身体：对望时朝对面转（封顶），否则回到放下时的朝向
      let want = 0;
      if (other != null && tgt) {
        const s = [...GZ.all().values()].find((q) => q.a === p.id || q.b === p.id), w = s ? s.w : 1;
        want = Math.max(-BODY_CAP, Math.min(BODY_CAP, wrap(Math.atan2(tgt.x - p.g.position.x, tgt.z - p.g.position.z) - p.yaw))) * w;
      }
      const off = u.xbBody || 0;
      if (Math.abs(want - off) > 1e-4 || Math.abs(p.g.rotation.y - (p.yaw + off)) > 1e-4) {
        u.xbBody = off + (want - off) * (1 - Math.exp(-dt * BODY_RATE));
        if (Math.abs(u.xbBody) < 1e-4 && !want) u.xbBody = 0;
        p.g.rotation.y = p.yaw + u.xbBody;
        p.g.updateMatrixWorld();
      }
      const tl = tilts.get(p.id), tv = tl ? tl.sgn * Math.sin(Math.PI * Math.min(1, tl.t / tl.dur)) : 0;
      if (!tgt && Math.abs(u.state?.headYaw || 0) < 1e-3 && Math.abs(u.state?.headPitch || 0) < 1e-3 && !tl && !(u.state?.tilt)) continue;
      if (u.state && 'tilt' in u.state) u.state.tilt = tv;
      u.lookAt(tgt, k);
    }
  },
};

export const doze = {
  premiere(item, api) {
    const p = api.propPos(item.anchor);
    let done = false;
    return {
      dur: 1.2,
      update(u) { if (!done && p && u > 0.45) { done = true; warmMotes(api.particles, 5, p, 0.35, 0.3); } },
    };
  },
  resident() {},
  retreat() { return { dur: 0.4, update() {}, end() {} }; },
};

export const watch = {
  premiere(item, api) {
    const p = api.propPos(item.anchor);
    let done = false;
    return {
      dur: 1.0,
      update(u) { if (!done && p && u > 0.35) { done = true; coldGlints(api.particles, 3, { x: p.x, y: p.y + 0.6, z: p.z }, 0.3, 0.15); } },
    };
  },
  resident() {},
  retreat() { return { dur: 0.4, update() {}, end() {} }; },
};
