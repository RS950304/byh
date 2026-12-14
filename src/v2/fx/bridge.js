// 小桥跨溪（12-02 用户拍板，扩展线 xB；规则在 src/v2/react/bridges.js，说明 docs/m2-contract-changes/X-B.md）。
//
// 桥是求值结果里的派生显示（result.bridges），不是立件：编码、存盘、撤销都不碰它。这里只管画：
//   - 一座桥 = 一个 Group：木件网格（桥板、两根托梁、栏杆柱、扶手）+ 积雪网格（冻了才显示）。踏石同理（石块 + 石顶积雪）。
//   - 材质走立件笔触材质 kit.js propMaterial('m2', { instance: true })：缓存键与礼物盒 / 星星 / 蹦出物相同 → 不新增着色程序
//     （启动预编译里已经有了）；阴影用 propDepthMaterial（'prop-depth-m2'，同样已有）。暖木色 = 色阶行 WOOD / BARK，不加新颜色。
//   - 首演：每块桥板从近岸桥头（本地原点）抛出、边飞边翻、落到位（kit 的「迸散」kind 4，uBurst 0 → 1），落定时一小团雪粉；
//     退回：反着飞回桥头（0.5 秒）。冻上：桥面积雪从板面里「长出来」（CPU 上按顶点插值，只有转场那 0.8 秒每帧改）。
//   - 过线：曲子转到桥的那一拍（bridge.step，与 E 的木声同一拍），桥身轻轻一颤。
//   - 立件可以站在桥上（ctx.deckAt(x, z)，壳每帧取 max(地面, 桥面)）。踏石上不站（石头太小）。
import * as THREE from 'three';
import { PropKit, propMaterial, propDepthMaterial, lumpSphere, sweep, TRS, ROW } from '../../../lab/props/kit.js';
import { BUS, STEPS } from '../contract.js';
import { easeOut, smooth } from './reactions/common.js';

const W = 0.46;          // 桥面宽
const RAIL_Z = 0.215;    // 栏杆离中线
const RAIL_H = 0.2;      // 扶手离桥面
const DECK_T = 0.032;    // 桥板厚
const BEAT_A = (Math.PI * 2) / STEPS;
const WOOD = {
  term: 0.8, floor: 0.08, gain: 1.45, mottle: 0.06, bands: 0.45, bandLv: [0.16, 0.38, 0.62], bandAt: [0.27, 0.47],
  // 木：笔顺着板（横向短笔），交界推移中等，受光偶暖（PATH）背光偶冷（CLIFF）；棱上干笔擦边
  brush: { tile: 0.8, ang: 0.15, jit: 0.28, stroke: 0.07, dry: 0.3, dryLift: 0.16, tintMot: 0.4, temper: [ROW.PATH, ROW.CLIFF, 0.25, 0.3] },
};

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** 桥的几何（本地坐标：原点 = 近岸桥头 A 的桥面底，x 沿桥，z 横向，y 上）。yAt(s) = 桥面底高度（相对 A） */
function frame(b, terrain) {
  const dx = b.bx - b.ax, dz = b.bz - b.az, len = Math.hypot(dx, dz);
  const ux = dx / len, uz = dz / len;
  const yA = terrain.height(b.ax, b.az), yB = terrain.height(b.bx, b.bz);
  // 水面最高处（沿桥采样）：桥面中段至少高出它 0.1
  let surf = -Infinity;
  for (let k = 1; k < 8; k++) { const s = (k / 8) * len; surf = Math.max(surf, terrain.sample(terrain.surf, b.ax + ux * s, b.az + uz * s)); }
  const dy = yB - yA;
  const need = surf + 0.1 - (yA + dy / 2);
  const arch = Math.min(0.3, Math.max(0.045 + 0.04 * len, need));
  const yAt = (s) => { const u = s / len; return dy * u + arch * 4 * u * (1 - u); };
  const slope = (s) => { const u = s / len; return (dy + arch * 4 * (1 - 2 * u)) / len; };
  return { len, ux, uz, yA, yB, dy, arch, yAt, slope, yaw: Math.atan2(-uz, ux), surf };
}

function buildBridge(b, F, seed) {
  const r = rng(seed);
  const kit = new PropKit(), snow = new PropKit(), snowBase = [];   // snowBase：每个雪件「藏起来」时压到的高度
  const L = F.len, yAt = F.yAt;
  const addSnow = (geo, t, M, baseY) => { const g = snow.add(geo, t, M); snowBase.push([g.attributes.position.count, baseY]); };
  if (b.kind === 'bridge') {
    // 桥板：两头各伸上岸 0.08；每块略有长短、歪斜、明暗
    const s0 = -0.08, s1 = L + 0.08, n = Math.max(5, Math.round((s1 - s0) / 0.105));
    const pitch = (s1 - s0) / n;
    for (let k = 0; k < n; k++) {
      const s = s0 + (k + 0.5) * pitch, y = yAt(Math.max(0, Math.min(L, s))) + DECK_T / 2, w = W * (0.93 + 0.1 * r());
      const M = TRS(s, y, (r() - 0.5) * 0.025, 0, (r() - 0.5) * 0.08, Math.atan(F.slope(Math.max(0, Math.min(L, s)))));
      kit.add(new THREE.BoxGeometry(pitch * 0.8, DECK_T, w), { row: ROW.WOOD, ofs: (r() - 0.5) * 0.14, snow: 0.12, gloss: 0.04, kind: 4, pivot: [s, y, 0] }, M);
      if (k % 2 === 0 && k < n - 1) {   // 积雪：两块板一团，压扁的雪团
        const sy = y + DECK_T / 2;
        addSnow(lumpSphere(1, { detail: 2, amp: 0.12, seed: seed + k, rand: r }), { row: ROW.SNOW, ofs: 0.04 + (r() - 0.5) * 0.06 }, TRS(s + pitch / 2, sy + 0.002, (r() - 0.5) * 0.05, 0, (r() - 0.5) * 0.5, Math.atan(F.slope(Math.max(0, Math.min(L, s)))), pitch * 1.1, 0.017, W * 0.4), sy - 0.004);   // 薄薄一层，不成枕头
      }
    }
    // 托梁：桥板下两根，跟着拱
    for (const z of [-0.16, 0.16]) {
      const pts = []; for (let k = 0; k <= 8; k++) { const s = -0.05 + (k / 8) * (L + 0.1); pts.push(new THREE.Vector3(s, yAt(Math.max(0, Math.min(L, s))) - 0.022, z)); }
      kit.add(sweep(new THREE.CatmullRomCurve3(pts), { segs: 16, radial: 5, rw: 0.024, rh: 0.03 }), { row: ROW.BARK, ofs: -0.06, kind: 4, pivot: [L / 2, yAt(L / 2), z] });
    }
    // 栏杆：两头 + 桥够长时中间一根；扶手一条，朝上的面收一点雪
    const posts = L > 0.7 ? [0.02, L / 2, L - 0.02] : [0.02, L - 0.02];
    for (const z of [-RAIL_Z, RAIL_Z]) {
      for (const s of posts) {
        const y0 = yAt(s), top = y0 + DECK_T + RAIL_H + 0.02;
        kit.add(new THREE.CylinderGeometry(0.017, 0.022, RAIL_H + 0.06, 6), { row: ROW.WOOD, ofs: -0.1, snow: (p) => (p.y > top - 0.012 ? 1 : 0), kind: 4, pivot: [s, y0 + 0.1, z] }, TRS(s, y0 + DECK_T + (RAIL_H + 0.06) / 2 - 0.04, z, 0, r() * 3, (r() - 0.5) * 0.06));
      }
      const pts = []; for (let k = 0; k <= 8; k++) { const s = 0.02 + (k / 8) * (L - 0.04); pts.push(new THREE.Vector3(s, yAt(s) + DECK_T + RAIL_H, z)); }
      kit.add(sweep(new THREE.CatmullRomCurve3(pts), { segs: 18, radial: 5, rw: 0.013 }), { row: ROW.WOOD, ofs: 0.02, snow: 0.6, gloss: 0.05, kind: 4, pivot: [L / 2, yAt(L / 2) + RAIL_H, z] });
      const sp = pts.map((p) => p.clone().add(new THREE.Vector3(0, 0.011, 0)));
      addSnow(sweep(new THREE.CatmullRomCurve3(sp), { segs: 18, radial: 5, rw: 0.016, rh: 0.011 }), { row: ROW.SNOW, ofs: 0.06 }, null, yAt(L / 2) + DECK_T + RAIL_H - 0.004);
    }
  } else {
    // 踏石：沿桥线一排扁石，露出水面一点；顶上收雪
    const n = Math.max(3, Math.round(L / 0.3)), y = F.surf - F.yA + 0.015;
    for (let k = 0; k < n; k++) {
      const s = 0.17 + (k / (n - 1)) * (L - 0.34), z = (r() - 0.5) * 0.1, rad = 0.115 + 0.035 * r();
      // 石色走 ROCK 行偏暗（踏石是湿的），顶上只一点雪；比岸石小一号，压扁
      kit.add(lumpSphere(rad, { detail: 2, amp: 0.12, seed: seed + k, squashY: 0.5, rand: r }), { row: ROW.ROCK, ofs: -0.12 + (r() - 0.5) * 0.1, snow: 0.12, gloss: 0.06, kind: 4, pivot: [s, y, z] }, TRS(s, y, z, 0, r() * 6, 0));
      addSnow(lumpSphere(1, { detail: 2, amp: 0.1, seed: seed + 40 + k, rand: r }), { row: ROW.SNOW, ofs: 0.05 }, TRS(s, y + rad * 0.38, z, 0, r() * 6, 0, rad * 0.78, 0.028, rad * 0.72), y + rad * 0.3);
    }
  }
  return { kit, snow, snowBase };
}

export function createBridges(ctx) {
  const { scene, terrain, bus } = ctx;
  const live = new Map();   // key → rec { item, g, wood, snowMesh, mat, F, burst, snowK, snowTarget, bounce }
  let seq = 1;
  let stepOfs = 0, stepOfsN = 0;          // 过线拍位校准：music.pos(e.when) − e.step（立件过线事件里量）
  let lastPos = null;

  function dispose(rec) {
    if (!rec || !rec.g) return;
    scene.remove(rec.g);
    rec.wood.geometry.dispose(); rec.snowMesh.geometry.dispose();
    rec.g = null;
  }
  function build(item, rec = null) {
    const F = frame(item, terrain);
    const { kit, snow, snowBase } = buildBridge(item, F, (rec?.seed) ?? (seq += 7));
    const mat = rec?.mat || propMaterial('m2', { instance: true, ...WOOD });
    const depth = rec?.depth || propDepthMaterial(mat);
    const wood = kit.build(mat);
    wood.customDepthMaterial = depth;
    const snowMesh = new THREE.Mesh(snow.merge(), mat);
    snowMesh.castShadow = false; snowMesh.receiveShadow = true;
    // 积雪的「藏起来」形态：每个雪件的顶点压到它的底高度
    const P = snowMesh.geometry.attributes.position, full = Float32Array.from(P.array), flat = Float32Array.from(P.array);
    let v = 0;
    for (const [cnt, by] of snowBase) { for (let q = 0; q < cnt; q++, v++) flat[v * 3 + 1] = by + (full[v * 3 + 1] - by) * 0.04; }
    const g = new THREE.Group();
    g.name = 'xb-bridge';
    g.add(wood, snowMesh);
    g.position.set(item.ax, F.yA, item.az);
    g.rotation.y = F.yaw;
    scene.add(g);
    const out = rec || { burst: 1, snowK: 0, bounce: 0, seed: seq };
    if (rec) dispose(rec);
    Object.assign(out, { item, g, wood, snowMesh, mat, depth, F, full, flat, snowTarget: item.frozen ? 1 : 0 });
    setSnow(out, out.snowK);
    setBurst(out, out.burst);
    return out;
  }
  function setBurst(rec, b) { rec.burst = b; rec.mat.userData.U.uBurst.value = Math.max(0.0005, Math.min(1, b)); rec.g.visible = b > 0.002; }
  function setSnow(rec, k) {
    rec.snowK = k;
    rec.snowMesh.visible = k > 0.002;
    if (!rec.snowMesh.visible) return;
    const P = rec.snowMesh.geometry.attributes.position, a = P.array, e = easeOut(Math.min(1, k));
    for (let i = 1; i < a.length; i += 3) a[i] = rec.flat[i] + (rec.full[i] - rec.flat[i]) * e;
    P.needsUpdate = true;
  }
  /** 冻没冻以地面上已经落定的冰为准（结冰首演演完、B 落定之后桥面才积雪），没有地面信息时按结果 */
  function frozenNow(item) {
    const d = terrain.derived;
    if (!d || !item.cells.length) return item.frozen;
    let ice = 0; for (const n of item.cells) if (d[n] === 2) ice++;
    return ice * 2 > item.cells.length;
  }
  function puff(rec, k = 1) {
    const { item } = rec, mx = (item.ax + item.bx) / 2, mz = (item.az + item.bz) / 2, y = terrain.height(mx, mz) + rec.F.arch + 0.05;
    ctx.fx?.api?.particles?.soft(Math.round(6 * k), (q) => {
      q.p.set(mx + (Math.random() - 0.5) * 0.4, y, mz + (Math.random() - 0.5) * 0.4);
      q.v.set((Math.random() - 0.5) * 0.25, 0.12 + Math.random() * 0.1, (Math.random() - 0.5) * 0.25);
      q.drag = 1.4; q.g = 0.05; q.life = 0.9 + Math.random() * 0.4;
      q.c.set('#e6edf7').multiplyScalar(0.7); q.s = 0.09; q.grow = 2.2; q.a0 = 0.35 * k; q.sway = 0.03;
    });
  }

  const performer = {
    premiere(item, api) {
      const rec = live.get(item.key) || build(item);
      live.set(item.key, rec);
      setBurst(rec, 0.0005);
      let landed = false;
      return {
        dur: 1.2,
        update(u) {
          setBurst(rec, easeOut(smooth(0.0, 0.72, u)));
          if (!landed && u > 0.72) { landed = true; rec.bounce = 1; puff(rec, 1); }
        },
        end() { setBurst(rec, 1); },
        cancel() { setBurst(rec, 1); },
      };
    },
    resident(item, on) {
      const old = live.get(item.key);
      if (!on) { if (old) { dispose(old); live.delete(item.key); } return; }
      if (!old) { live.set(item.key, build(item)); return; }
      const moved = old.item.ax !== item.ax || old.item.az !== item.az || old.item.bx !== item.bx || old.item.bz !== item.bz || old.item.kind !== item.kind || old.item.width !== item.width;
      if (moved) build(item, old); else old.item = item;
      setBurst(old, 1);
    },
    retreat(item, api, { from = 1 } = {}) {
      const rec = live.get(item.key);
      return {
        dur: 0.5,
        update(u) { if (rec && rec.g) setBurst(rec, from * (1 - easeOut(u))); },
        end() { if (rec) { dispose(rec); if (live.get(item.key) === rec) live.delete(item.key); } },
      };
    },
    /** 同一座桥换了 key（路刷宽一点，中点挪到隔壁格）：fx 先调这个，再调 resident(新, true) */
    rekey(from, to) { const r = live.get(from); if (!r) return; live.delete(from); live.set(to, r); },
    tick(dt, t, api) {
      // 积雪：跟着地面上落定的冰
      for (const rec of live.values()) {
        if (!rec.g) continue;
        const tgt = frozenNow(rec.item) ? 1 : 0;
        if (tgt !== rec.snowTarget) { rec.snowTarget = tgt; if (tgt) puff(rec, 0.6); }
        if (Math.abs(rec.snowK - rec.snowTarget) > 1e-3) setSnow(rec, rec.snowK + Math.sign(rec.snowTarget - rec.snowK) * Math.min(Math.abs(rec.snowTarget - rec.snowK), dt / 0.8));
        if (rec.bounce > 0) { rec.bounce = Math.max(0, rec.bounce - dt / 0.35); rec.g.position.y = rec.F.yA - 0.018 * Math.sin(Math.PI * (1 - rec.bounce)) * rec.bounce; }
      }
      // 过线：曲子转到桥那一拍（bridge.step + 校准）——桥身一颤
      const m = ctx.music, playing = m && m.state === 'playing';   // 起转那几拍不发过线（立件那时也没有过线事件）
      const pos = playing ? ctx.pos() : null;
      if (pos != null && lastPos != null && pos > lastPos && pos - lastPos < 4) {
        for (const rec of live.values()) {
          if (!rec.g || rec.burst < 0.99) continue;
          const at = rec.item.step + stepOfs, k0 = Math.floor((lastPos - at) / STEPS), k1 = Math.floor((pos - at) / STEPS);
          if (k1 > k0) { rec.bounce = 1; if (rec.snowK > 0.5) puff(rec, 0.5); bus?.emit?.('bridge:cross', { key: rec.item.key, step: rec.item.step }); }
        }
      }
      lastPos = pos;
    },
  };

  // 过线拍位校准：立件第 k 拍的过线事件在 music.pos(when) 处响；桥按同一个偏移算（和 E 的木声对齐，同一拍）
  if (bus) bus.on(BUS.MUSIC, (e) => {
    if (!e || e.type !== 'prop' || e.step == null || !ctx.music || e.when == null) return;
    let d = ctx.music.pos(e.when) - e.step;
    d = ((d % STEPS) + STEPS + STEPS / 2) % STEPS - STEPS / 2;
    stepOfs = stepOfsN ? stepOfs + (d - stepOfs) * 0.3 : d; stepOfsN++;
  });

  /**
   * 立件站在桥上：(x, z) 在某座桥的桥面上 → 桥面顶的世界高度（首演 / 退回中按进度从地面升起）；不在任何桥上 → null。
   * 壳在 updateProps 里取 max(地面, 桥面)。
   */
  function deckAt(x, z) {
    let best = null;
    for (const rec of live.values()) {
      if (!rec.g || rec.item.kind !== 'bridge' || rec.burst < 0.01) continue;
      const { F, item } = rec, dx = x - item.ax, dz = z - item.az;
      const s = dx * F.ux + dz * F.uz, w = -dx * F.uz + dz * F.ux;
      if (s < -0.06 || s > F.len + 0.06 || Math.abs(w) > W / 2 - 0.02) continue;
      const deck = F.yA + F.yAt(Math.max(0, Math.min(F.len, s))) + DECK_T + 0.025 * rec.snowK + (rec.g.position.y - F.yA);
      const yg = terrain.height(x, z), y = yg + Math.max(0, deck - yg) * rec.burst;
      if (best == null || y > best) best = y;
    }
    return best;
  }

  return {
    performer, deckAt,
    stats: () => ({ bridges: live.size, calls: [...live.values()].reduce((a, r) => a + (r.g ? 1 + (r.snowMesh.visible ? 1 : 0) : 0), 0), stepOfs: +stepOfs.toFixed(3) }),
  };
}
