// N1 融雪（封面级）。anchor = 小灯；cells = 它圈内化掉的雪格。
//   首演 1.2 秒：灯先闪 → 雪从灯脚一圈圈退开（三圈，每圈先快后停）。前沿是一道湿边 + 琥珀亮线，前沿经过处冒热气。
//            地面本身（去雪、浅融水、湿土圈）由 B 的 setWave 在同一半径上显示，演完 setDerived。
//   常驻：浅融水 + 湿土圈（B）+ 3 缕热气（这里）。
//   过线：琥珀落光（stage）+ 融水亮一下 + 两圈滴水涟漪 + 一口热气。
//   退回 0.5 秒：波前反向，湿边收回灯脚，无声。
//   差一点（far）：离灯最近的那片雪边上，一小块雪时融时冻（湿斑一呼一吸，亮到最大时冒一丝气）。
import { WAVE, DISC } from '../decal.js';
import { STATE_COLOR, CELL } from '../../contract.js';
import { store, rings, smooth, easeOut, steamPuff, clamp01 } from './common.js';

const AMBER = STATE_COLOR.N1;
const S = store(), NEAR = store();

function span(item, api) {
  const p = api.propPos(item.anchor);
  if (!p) return null;
  const s = api.cellsSpan(item.cells, p.x, p.z);
  return { p, far: s.far + 0.12 };
}
/** 3 缕热气的位置：融化区里离灯 0.45–0.9 处，按角度错开（取融化格里最贴近目标角的） */
function wisps(item, api, p) {
  const out = [];
  const cells = item.cells.map((n) => ({ n, x: api.cellX(n), z: api.cellZ(n) })).filter((c) => Math.hypot(c.x - p.x, c.z - p.z) > 0.25);
  if (!cells.length) return [{ x: p.x + 0.4, z: p.z }];
  const a0 = (item.anchor * 2.399) % 6.283;
  for (let k = 0; k < 3; k++) {
    const a = a0 + k * 2.09, tx = p.x + Math.cos(a) * 0.7, tz = p.z + Math.sin(a) * 0.7;
    let best = cells[0], bd = Infinity;
    for (const c of cells) { const d = (c.x - tx) ** 2 + (c.z - tz) ** 2; if (d < bd) { bd = d; best = c; } }
    out.push({ x: best.x + (Math.random() - 0.5) * CELL * 0.6, z: best.z + (Math.random() - 0.5) * CELL * 0.6 });
  }
  return out;
}

export const melt = {
  premiere(item, api) {
    const sp = span(item, api); if (!sp) return { dur: 1.2 };
    const { p, far } = sp;
    const o = api.objOf(item.anchor);
    if (o && api.stage.flash) api.stage.flash({ obj: o, kind: 'lamp', pulse: true, color: AMBER });   // 起点：灯一闪 + 脚下亮池一跳
    const g = api.ground.wave(item, { x: p.x, z: p.z, maxR: far });
    const rim = api.decal.wave(WAVE.MELT, { x: p.x, z: p.z, R: 0, amp: 1.6, a: 0.38, b: item.anchor * 1.7, color: AMBER });   // 首演的前沿比常驻、退回亮
    let lastR = 0, puffAcc = 0;
    return {
      dur: 1.2,
      update(u, dt) {
        const e = rings(u, 3), R = far * e;
        g && g.set(e);
        rim.set({ R, amp: 1.6 - 1.1 * smooth(0.82, 1, u) });
        // 前沿经过处冒热气：按前沿扫过的长度给量
        puffAcc += (R - lastR) * 3.5; lastR = R;
        while (puffAcc > 1 && R > 0.2) {
          puffAcc -= 1;
          const a = Math.random() * 6.283, x = p.x + Math.cos(a) * R, z = p.z + Math.sin(a) * R;
          steamPuff(api.particles, x, api.terrain.height(x, z), z, 0.8);
        }
      },
      end() {
        g && g.done();
        api.tween(0.5, (v) => rim.set({ amp: 0.35 * (1 - v) }), () => rim.free());
      },
      cancel() { g && g.kill(); rim.free(); },
    };
  },
  resident(item, on, api) {
    const old = S.get(item.key);
    if (!on) { S.del(item.key); return; }
    const sp = span(item, api); if (!sp) return;
    if (old && old.cellsSig === item.cells.join(',')) return;
    S.set(item.key, { item, p: sp.p, srcs: wisps(item, api, sp.p), t: old?.t ?? 0, cellsSig: item.cells.join(',') });
  },
  tick(dt, t, api) {
    for (const [, s] of S.all()) {
      s.t += dt;
      // 3 缕：每缕约 0.45 秒一团，错相位，连起来是一条细细往上飘的气
      for (let k = 0; k < s.srcs.length; k++) {
        const ph = (s.t + k * 0.15) % 0.45;
        if (ph < dt) { const w = s.srcs[k]; steamPuff(api.particles, w.x, api.terrain.height(w.x, w.z), w.z, 0.75); }
      }
    }
    for (const [, n] of NEAR.all()) {
      n.t += dt;
      const k = 0.5 + 0.5 * Math.sin(n.t * 2.3 + n.ph);       // 时融时冻
      n.h.set({ amp: 0.15 + 0.85 * k * k });
      if (k > 0.98 && n.t - n.lastPuff > 1.5) { n.lastPuff = n.t; steamPuff(api.particles, n.x, api.terrain.height(n.x, n.z), n.z, 0.5); }
    }
  },
  cross(item, e) {
    const { api } = e;
    if (e.role !== 'anchor') return;
    const sp = span(item, api); if (!sp) return;
    const s = S.get(item.key);
    api.later(e.when, () => {
      // 两圈滴水涟漪：落在融水上（离灯 0.5 左右），一前一后
      const at = s?.srcs?.[0] || { x: sp.p.x + 0.5, z: sp.p.z };
      for (const [delay, r1] of [[0, 0.55], [0.22, 0.42]]) {
        api.after(delay, () => {
          const h = api.decal.wave(WAVE.ECHO, { x: at.x, z: at.z, R: 0.02, amp: 0.5, color: '#bfe6ff' });
          api.tween(0.6, (v) => h.set({ R: 0.02 + r1 * easeOut(v), amp: 0.55 * (1 - v) }), () => h.free());
        });
      }
      for (let k = 0; k < 3; k++) { const w = s?.srcs?.[k]; if (w) steamPuff(api.particles, w.x, api.terrain.height(w.x, w.z), w.z, 1.1); }
    });
  },
  retreat(item, api, { from = 1 } = {}) {
    const sp = span(item, api);
    S.del(item.key);
    if (!sp) return { dur: 0.5 };
    const { p, far } = sp;
    const g = api.ground.wave(item, { x: p.x, z: p.z, maxR: far, retreat: true, from });
    const rim = api.decal.wave(WAVE.MELT, { x: p.x, z: p.z, R: far * from, amp: 0.7, a: 0.28, b: item.anchor * 1.7, color: AMBER });
    return {
      dur: 0.5,
      update(u) { g && g.set(u); rim.set({ R: far * from * (1 - u), amp: 0.7 * (1 - 0.6 * u) }); },
      end() { g && g.done(); rim.free(); },
    };
  },
  near(n, on, api) {
    const old = NEAR.get(n.key);
    if (!on) { if (old) old.h.free(); NEAR.del(n.key); return; }
    if (n.kind !== 'far' || !n.other?.cells?.length) return;
    const p = api.propPos(n.anchor); if (!p) return;
    // 最近的雪格心，往灯这边挪半格（正好在雪边上）
    const c = n.other.cells[0], cx = api.cellX(c), cz = api.cellZ(c);
    const d = Math.hypot(cx - p.x, cz - p.z) || 1, x = cx - ((cx - p.x) / d) * CELL * 0.35, z = cz - ((cz - p.z) / d) * CELL * 0.35;
    if (old && Math.abs(old.x - x) < 1e-3 && Math.abs(old.z - z) < 1e-3) return;
    if (old) old.h.free();
    NEAR.set(n.key, { h: api.decal.disc(DISC.NEAR_MELT, { x, z, R: 0.36, amp: 0 }), x, z, t: 0, ph: (n.anchor * 1.3) % 6.28, lastPuff: -9 });
  },
};
export { clamp01 };
