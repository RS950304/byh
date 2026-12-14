// N2 结冰（封面级）。anchor = 雪人；cells = 它圈内冻上的水格。
//   首演 1.5 秒：雪人一闪 → 霜花像蕨叶一样从雪人脚下往外爬（先慢后快再收住），前沿是一圈蕨叶状的白霜和冷亮的尖，
//            经过的水面由 B 的 setWave 换成冰（流水停住、冰白带裂纹），演完 setDerived。前沿贴水处飘一点冷雾。
//   常驻：冰（B）+ 偶尔一颗冷闪点。
//   过线：冰白落光（stage）+ 整片冰亮一下 + 冰面上一串冷闪点（像玻璃叮一声）。
//   退回 0.5 秒：霜花前沿缩回雪人脚下。
//   12-01 H2：雪人冻的是整片连通水面（可能是一长段溪）。波前从「接触点」（离雪人最近的冰格）起步、沿冰走
//            （B 的 setWave 带 reach，到达距离按冰格的倒角距离算），所以顺着溪流爬过去，不是从雪人画一个大圆。
//            贴花的蕨叶只在接触点附近开一圈（≤ FERN_R），再往外由 B 的波前边（蕨叶手指 + 一线霜白，只落在改动的水格上）接着走；
//            冷雾沿当前前沿所在的冰格冒。
//   差一点：far = 霜花从雪人脚下往水那边爬到一半就停住（扇形蕨叶，离水还差一截）；
//          blocked = 霜往水面爬一半就被暖退回去，退的那一下挡它的灯同拍闪（循环 3.6 秒）。
import { WAVE, DISC } from '../decal.js';
import { STATE_COLOR } from '../../contract.js';
import { store, smooth, easeOut, easeInOut, coldGlints, clamp01 } from './common.js';

const ICE = STATE_COLOR.N2, FERN_TIP = '#e6f4ff';   // 霜白（前沿尖上的冷亮）
const S = store(), NEAR = store();
const FERN_R = 1.25;   // 贴花蕨叶只在接触点这一圈开（再往外贴花会画到岸上）

/** 接触点与起点格：起点 = 雪人 1.0 圈里归它的冰格（没有就取最近的一格）；接触点 = 其中离雪人最近的那格 */
function contact(item, api, p) {
  let best = -1, bd = Infinity;
  const seeds = [];
  for (const n of item.cells) {
    const d = Math.hypot(api.cellX(n) - p.x, api.cellZ(n) - p.z);
    if (d <= 1.0) seeds.push(n);
    if (d < bd) { bd = d; best = n; }
  }
  if (!seeds.length && best >= 0) seeds.push(best);
  return best < 0 ? null : { x: api.cellX(best), z: api.cellZ(best), seeds, sx: p.x, sz: p.z };
}

function span(item, api) {
  const p = api.propPos(item.anchor);
  if (!p) return null;
  const s = api.cellsSpan(item.cells, p.x, p.z);
  return { p, far: s.far + 0.18, cx: s.cx, cz: s.cz, rad: s.rad };
}
// 霜爬：起步慢（从脚下冒出来），中段快，最后收住
const creep = (u) => { const a = smooth(0, 0.22, u) * 0.12, b = easeInOut(clamp01((u - 0.1) / 0.85)); return Math.max(a, b); };
const cold = (api, x, z) => api.particles.soft(1, (q) => {
  q.p.set(x, api.terrain.height(x, z) + 0.06, z);
  q.v.set((Math.random() - 0.5) * 0.08, 0.05 + Math.random() * 0.05, (Math.random() - 0.5) * 0.08);
  q.drag = 1.2; q.life = 1.4; q.c.set('#dfeeff').multiplyScalar(0.5); q.s = 0.14; q.grow = 2.4; q.a0 = 0.16; q.sway = 0.04;
});

export const freeze = {
  premiere(item, api) {
    const sp = span(item, api); if (!sp) return { dur: 1.5 };
    const { p } = sp;
    const c = contact(item, api, p) || { x: p.x, z: p.z, seeds: item.cells.slice(0, 1), sx: p.x, sz: p.z };
    const o = api.objOf(item.anchor);
    if (o && api.stage.flash) api.stage.flash({ obj: o, kind: 'snowman', color: ICE, pulse: true });   // 起点：雪人一闪 + 脚下亮池一跳
    // 沿冰走：geo 起点 = 雪人圈里的冰格，起步距离按到接触点量（接触点 0，波前从那里冒出来）
    const g = api.ground.wave(item, { x: c.x, z: c.z, maxR: sp.far, geo: { seeds: c.seeds, x: c.x, z: c.z } });
    const far = g && g.maxR ? g.maxR : sp.far;
    const reach = g && g.reach;
    // 前沿上的冰格（冒冷雾用）：按到达距离排好
    const front = reach ? item.cells.filter((n) => reach[n] >= 0).sort((a, b) => reach[a] - reach[b]) : [];
    const fern = api.decal.wave(WAVE.FERN, { x: c.x, z: c.z, R: 0, amp: 1.5, a: 0.6, b: (item.anchor * 0.37) % 1, color: FERN_TIP });
    let acc = 0;
    return {
      dur: 1.5,
      update(u, dt) {
        const e = creep(u), R = far * e;
        g && g.set(e);
        // 贴花蕨叶：接触点一圈开到 FERN_R 就停、淡出；更远的前沿归 B 的波前边
        const fk = 1 - smooth(FERN_R * 0.75, FERN_R * 1.35, R);
        fern.set({ R: Math.min(R, FERN_R), amp: (1.5 - 0.9 * smooth(0.85, 1, u)) * Math.max(0.0, fk) });
        acc += dt * 10;
        while (acc > 1 && R > 0.3) {
          acc -= 1;
          let x, z;
          if (front.length) {
            // 前沿所在的冰格（到达距离落在 [R − 0.4, R]）里随便挑一格
            const lo = front.findIndex((n) => reach[n] >= R - 0.4);
            let hi = lo; while (hi >= 0 && hi < front.length && reach[front[hi]] <= R) hi++;
            if (lo < 0 || hi <= lo) continue;
            const n = front[lo + ((Math.random() * (hi - lo)) | 0)];
            x = api.cellX(n) + (Math.random() - 0.5) * 0.2; z = api.cellZ(n) + (Math.random() - 0.5) * 0.2;
          } else { const a = Math.random() * 6.283; x = c.x + Math.cos(a) * R; z = c.z + Math.sin(a) * R; }
          cold(api, x, z);
        }
      },
      end() {
        g && g.done();
        coldGlints(api.particles, 6, { x: sp.cx, y: api.terrain.height(sp.cx, sp.cz), z: sp.cz }, 0.12, Math.min(1.2, sp.rad));
        api.tween(0.6, (v) => fern.set({ amp: 0.5 * (1 - v) }), () => fern.free());
      },
      cancel() { g && g.kill(); fern.free(); },
    };
  },
  resident(item, on, api) {
    if (!on) { S.del(item.key); return; }
    const sp = span(item, api); if (!sp) return;
    S.set(item.key, { item, sp, t: S.get(item.key)?.t ?? Math.random() * 2 });
  },
  tick(dt, t, api) {
    for (const [, s] of S.all()) {
      s.t += dt;
      if (s.t > 2.2) { s.t = 0; const c = s.item.cells[(Math.random() * s.item.cells.length) | 0]; if (c != null) coldGlints(api.particles, 1, { x: api.cellX(c), y: api.terrain.height(api.cellX(c), api.cellZ(c)), z: api.cellZ(c) }, 0.05, 0.1); }
    }
    for (const [, n] of NEAR.all()) {
      n.t += dt;
      if (n.kind === 'far') { n.h.set({ amp: 0.85 + 0.15 * Math.sin(n.t * 1.3) }); continue; }
      // blocked：0–1.6 秒爬到一半，1.6–2.2 秒被暖推回，余下停着
      const T = 3.6, u = (n.t % T) / T, half = n.len;
      let len;
      if (u < 0.45) len = half * easeOut(u / 0.45);
      else if (u < 0.62) len = half * (1 - easeInOut((u - 0.45) / 0.17));
      else len = 0;
      n.h.set({ c: Math.max(0.05, len), amp: len > 0.06 ? 1 : 0 });
      const cyc = Math.floor(n.t / T);
      if (u >= 0.45 && n.flashed !== cyc) {
        n.flashed = cyc;
        const o = n.blocker != null ? api.objOf(n.blocker) : null;
        if (o && api.stage.flash) api.stage.flash({ obj: o, kind: 'lamp' });
      }
    }
  },
  cross(item, e) {
    const { api } = e;
    const sp = span(item, api); if (!sp) return;
    api.later(e.when, () => {
      const pts = item.cells.length ? item.cells : [];
      for (let k = 0; k < 7; k++) {
        const c = pts[(Math.random() * pts.length) | 0]; if (c == null) break;
        api.after(k * 0.05, () => coldGlints(api.particles, 1, { x: api.cellX(c), y: api.terrain.height(api.cellX(c), api.cellZ(c)), z: api.cellZ(c) }, 0.04, 0.12));
      }
    });
  },
  retreat(item, api, { from = 1 } = {}) {
    const sp = span(item, api);
    S.del(item.key);
    if (!sp) return { dur: 0.5 };
    const { p } = sp;
    const c = contact(item, api, p) || { x: p.x, z: p.z, seeds: item.cells.slice(0, 1) };
    // 沿冰缩回接触点
    const g = api.ground.wave(item, { x: c.x, z: c.z, maxR: sp.far, retreat: true, from, geo: { seeds: c.seeds, x: c.x, z: c.z } });
    const far = g && g.maxR ? g.maxR : sp.far;
    const fern = api.decal.wave(WAVE.FERN, { x: c.x, z: c.z, R: Math.min(far * from, FERN_R), amp: 0.7, a: 0.45, b: (item.anchor * 0.37) % 1, color: FERN_TIP });
    return {
      dur: 0.5,
      update(u) {
        g && g.set(u);
        const R = far * from * (1 - u);
        fern.set({ R: Math.min(R, FERN_R), amp: 0.7 * (1 - 0.5 * u) * (1 - smooth(FERN_R * 0.75, FERN_R * 1.35, R)) });
      },
      end() { g && g.done(); fern.free(); },
    };
  },
  near(n, on, api) {
    const old = NEAR.get(n.key);
    if (!on) { if (old) old.h.free(); NEAR.del(n.key); return; }
    const p = api.propPos(n.anchor); if (!p) return;
    const cells = n.other?.cells || [];
    if (!cells.length) return;
    // 朝向：far 取最近的水格；blocked 取候选水格的形心
    let tx, tz;
    if (n.kind === 'far') { tx = api.cellX(cells[0]); tz = api.cellZ(cells[0]); }
    else { const s = api.cellsSpan(cells); tx = s.cx; tz = s.cz; }
    const dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz) || 1;
    const len = n.kind === 'far' ? Math.max(0.35, (dist - 0.15) * 0.55) : Math.max(0.5, dist * 0.9);
    const sig = `${n.kind}:${tx.toFixed(2)}:${tz.toFixed(2)}`;
    if (old && old.sig === sig) return;
    if (old) old.h.free();
    const h = api.decal.disc(DISC.WEDGE, { x: p.x, z: p.z, R: len, amp: n.kind === 'far' ? 0.9 : 0, a: dx / dist, b: dz / dist, c: len });
    NEAR.set(n.key, { h, kind: n.kind, len, t: 0, sig, blocker: n.blocker, flashed: -1 });
  },
};
