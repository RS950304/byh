// N12 倒影、N17 炉边、N18 山谷回声。
import * as THREE from 'three';
import { WAVE, DISC } from '../decal.js';
import { STATE_COLOR, GRID } from '../../contract.js';
import { store, smooth, easeOut, easeInOut, setPropState, propHeight, warmMotes } from './common.js';
import { lightColor } from '../geom.js';

// —— N12 倒影：水面上一条竖向抖动的光带，光源的颜色（B 的 terrain.setReflections 画；最多 4 条，按强度取前 4）——
// 这里只管强度 k：首演从 0 亮起，过线一跳，退回熄掉。setReflections 收的是光源位置（B 按视线算镜面点）。
const R12 = store();
function pushReflections(api) {
  const T = api.terrain;
  if (typeof T.setReflections !== 'function') return;
  const list = [...R12.all().values()].filter((s) => s.k > 0.01).sort((a, b) => b.k - a.k).slice(0, 4)
    .map((s) => ({ x: s.x, y: s.y, z: s.z, color: s.color, k: s.k }));
  T.setReflections(list);
}
function reflState(item, api, k = 0) {
  const p = api.propPos(item.anchor); if (!p) return null;
  const ps = api.propState(item.anchor), o = api.objOf(item.anchor);
  return { x: p.x, z: p.z, y: p.y + (o?.userData.lightY || 1.2) * (o?.scale.y || 1), color: ps ? lightColor(ps) : STATE_COLOR.N5warm, k };
}
export const reflect = {
  premiere(item, api) {
    const s = reflState(item, api); if (!s) return { dur: 1.0 };
    R12.set(item.key, s);
    return {
      dur: 1.0,
      update(u) { s.k = smooth(0, 0.7, u) * (1 + 0.35 * Math.sin(u * Math.PI)); pushReflections(api); },
      end() { s.k = 1; pushReflections(api); },
      cancel() { R12.del(item.key); pushReflections(api); },
    };
  },
  resident(item, on, api) {
    if (!on) { R12.del(item.key); pushReflections(api); return; }
    const s = reflState(item, api, 1); if (!s) return;
    R12.set(item.key, s); pushReflections(api);
  },
  tick(dt, t, api) {
    // 光源被拿起 / 挪动时位置跟上（小灯每帧贴地）
    let ch = false;
    for (const [k, s] of R12.all()) { const id = +k.split(':')[1], p = api.propPos(id); if (p && (Math.abs(p.x - s.x) > 1e-3 || Math.abs(p.z - s.z) > 1e-3)) { s.x = p.x; s.z = p.z; ch = true; } }
    if (ch) pushReflections(api);
  },
  cross(item, e) {
    const { api } = e; const s = R12.get(item.key); if (!s) return;
    api.later(e.when, () => api.tween(0.6, (v) => { s.k = 1 + 0.7 * Math.sin(v * Math.PI) * (1 - v * 0.3); pushReflections(api); }));
  },
  retreat(item, api) {
    const s = R12.get(item.key);
    return {
      dur: 0.5,
      update(u) { if (s) { s.k = 1 - u; pushReflections(api); } },
      end() { R12.del(item.key); pushReflections(api); },
    };
  },
};

// —— N17 炉边：雪人不化，转头看灯，围巾飘起，脸微红（D2 的 hearth + parts.head）；过线时灯火一跳回应 ——
const H17 = store();
function lookAt(item, api) {
  const s = api.propPos(item.anchor), l = api.propPos(item.cause?.[0] ?? api.propState(item.anchor)?.partner?.hearth);
  const o = api.objOf(item.anchor);
  if (!s || !l || !o) return null;
  o.userData.fxLook = Math.atan2(l.x - s.x, l.z - s.z);   // 兜底转身用（dome 约定：+z 是脸）
  const head = o.userData.parts?.head;
  if (head && head.isObject3D) head.userData.fxLookAt = new THREE.Vector3(l.x, l.y + (api.objOf(item.cause?.[0])?.userData.lightY || 1.2), l.z);
  return { o, s, l };
}
export const hearth = {
  premiere(item, api) {
    const L = lookAt(item, api); if (!L) return { dur: 1.2 };
    let answered = false;
    return {
      dur: 1.2,
      update(u) {
        setPropState(L.o, { hearth: easeInOut(smooth(0.05, 0.7, u)) });
        if (!answered && u > 0.62) {                       // 雪人看过去，灯火一跳回应
          answered = true;
          const lo = api.objOf(item.cause?.[0]);
          if (lo && api.stage.flash) api.stage.flash({ obj: lo, kind: 'lamp' });
          warmMotes(api.particles, 4, { x: L.s.x, y: L.s.y + propHeight(L.o) * 0.6, z: L.s.z }, 0.25, 0.15);
        }
      },
      end() { setPropState(L.o, { hearth: 1 }); },
    };
  },
  resident(item, on, api) {
    const o = api.objOf(item.anchor);
    if (!on) { setPropState(o, { hearth: 0 }); H17.del(item.key); return; }
    if (lookAt(item, api)) { setPropState(o, { hearth: 1 }); H17.set(item.key, true); }
  },
  cross(item, e) {
    const { api } = e;
    if (e.role !== 'anchor') return;
    const o = api.objOf(item.anchor), p = api.propPos(item.anchor);
    if (p) api.later(e.when, () => api.after(0.08, () => warmMotes(api.particles, 3, { x: p.x, y: p.y + propHeight(o) * 0.55, z: p.z }, 0.2, 0.15)));
  },
  retreat(item, api, { from = 1 } = {}) {
    const o = api.objOf(item.anchor);
    return { dur: 0.5, update(u) { setPropState(o, { hearth: from * (1 - easeOut(u)) }); }, end() { setPropState(o, { hearth: 0 }); } };
  },
};

// —— N18 山谷回声：过线时脚下扩出一圈声纹；台地边缘常驻一道细亮线（只亮站着立件的那片台地）——
const E18 = store();
let echoK = 0, echoTarget = 0, echoDirty = false;
function terraceComp(api, start) {
  const T = api.result?.terrace; if (!T || start < 0 || !T[start]) return [];
  const seen = new Set([start]), st = [start];
  while (st.length) {
    const c = st.pop(), i = c % GRID, j = (c / GRID) | 0;
    for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
      if (a < 0 || b < 0 || a >= GRID || b >= GRID) continue;
      const m = b * GRID + a;
      if (T[m] && !seen.has(m)) { seen.add(m); st.push(m); }
    }
  }
  return [...seen];
}
function refreshEcho(api) {
  const cells = new Set();
  for (const [, s] of E18.all()) for (const c of s.cells) cells.add(c);
  api.decal.setEcho([...cells], echoK);
  echoDirty = false;
}
function ring(api, p, R1, amp, dur) {
  const h = api.decal.wave(WAVE.ECHO, { x: p.x, z: p.z, R: 0.05, amp, color: '#ffe0a8' });
  api.tween(dur, (v) => h.set({ R: 0.05 + R1 * easeOut(v), amp: amp * (1 - v) }), () => h.free());
}
export const echo = {
  premiere(item, api) {
    const p = api.propPos(item.anchor); if (!p) return { dur: 1.0 };
    const cell = api.propState(item.anchor)?.cell ?? -1;
    E18.set(item.key, { cells: terraceComp(api, cell), on: false });
    refreshEcho(api);
    ring(api, p, 1.6, 0.9, 1.0);
    return {
      dur: 1.0,
      update(u) { echoK = Math.max(echoK, 0.9 * Math.sin(Math.min(1, u * 1.4) * Math.PI * 0.5)); api.decal.echoK(echoK); },
      end() { echoTarget = 0.42; },
    };
  },
  resident(item, on, api) {
    if (!on) { E18.del(item.key); echoDirty = true; if (!E18.all().size) echoTarget = 0; return; }
    const cell = api.propState(item.anchor)?.cell ?? -1;
    E18.set(item.key, { cells: terraceComp(api, cell) });
    echoTarget = 0.42; echoDirty = true;
  },
  tick(dt, t, api) {
    if (echoDirty) refreshEcho(api);
    if (Math.abs(echoK - echoTarget) > 0.002) { echoK += (echoTarget - echoK) * (1 - Math.exp(-dt * 3)); api.decal.echoK(echoK); }
  },
  cross(item, e) {
    const { api } = e; if (e.role !== 'anchor') return;
    const p = api.propPos(item.anchor); if (!p) return;
    api.later(e.when, () => {
      ring(api, p, 1.8, 0.8, 0.6);
      api.tween(0.6, (v) => { echoK = 0.42 + 0.5 * Math.sin(v * Math.PI); api.decal.echoK(echoK); });
    });
    api.later(e.when, () => api.after(0.9, () => ring(api, p, 1.2, 0.35, 0.6)));     // 回声：晚一点再一圈，弱一些
  },
  retreat(item, api) {
    return { dur: 0.5, update() {}, end() {} };
  },
};
