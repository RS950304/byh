// 转盘上的东西与红绳：按盒子增删道具实例、传派生状态、触发、汇总软影与小光源、星星上树、温泉里的泡泡。
// 道具优先用 src/world/props 里的真道具（createProp），没有时用占位体（placeholders.js），接口相同。
import * as THREE from 'three';
import { createProp } from '../world/props/index.js';
import { cellToLocal, cellKey, RINGS } from '../core/grid.js';
import { ITEMS } from '../core/items.js';
import { PAL } from '../world/shared.js';
import { snowAt } from '../world/ground.js';
import { lampShade } from '../world/props/_util-b.js';
import { createPlaceholder, createWireFallback } from './placeholders.js';

const keyOf = (it) => cellKey(it.ring, it.step);
const ease = (x) => 1 - (1 - x) ** 3;

/** 道具尺度：随圈渐变，外圈大、内圈小（内圈相邻两拍只有 0.49 单位） */
export const SCALE_OUTER = 1.8, SCALE_INNER = 1.2;
export const propScale = (ring) => SCALE_OUTER + (SCALE_INNER - SCALE_OUTER) * (ring / (RINGS - 1));
export const propSeed = (kind, ring, step) => (ITEMS[kind].code * 997 + ring * 32 + step) >>> 0;

/**
 * 道具的实际占地（已乘尺度）。各道具 footprint 的单位不统一：在 group 上缩放的（铃兰、小松、蘑菇、苔石、礼物盒）r、h 都没乘；
 * 在内层缩放的（小灯、雪堆、水洼、风车、星星）r 已乘、h 没乘。
 */
export function footprintOf(prop, scale) {
  const f = prop.footprint || { r: 0.2, h: 0.4 };
  const g = prop.isPlaceholder ? 1 : prop.group.scale.x;
  return { r: (f.r ?? 0.2) * g, h: (f.h ?? 0.4) * (g !== 1 ? g : scale) };
}

const SNOW_LIFT = 0.12;              // 雪斑隆起的最高处（ground.js 的 SNOW_H）
/** 贴地的东西（水洼、冰）落在雪斑上时要抬到雪面：占地范围内雪面的最高处 */
export function snowLift(x, z, r) {
  let h = snowAt(x, z);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; h = Math.max(h, snowAt(x + Math.sin(a) * r, z + Math.cos(a) * r), snowAt(x + Math.sin(a) * r * 0.5, z + Math.cos(a) * r * 0.5)); }
  return h > 0.02 ? h * SNOW_LIFT + 0.012 : 0;
}
/**
 * 节日树本身就有 2.2 高、1.3 宽，再按圈放大会顶到提灯：成节日树时收回到这个尺度。
 * 树顶的星星也要从提灯下面过得去，所以连星星封顶 2.4。
 */
const FESTIVE_SCALE = 0.95;
export const festiveScale = (ring) => Math.min(FESTIVE_SCALE, propScale(ring));
const isFlat = (d, kind) => (d ? d.form === 'pond' || d.form === 'ice' : kind === 'pond');

/** 一根红绳的两端（结的位置）与中点。与 world/props/wire.js 的 build 同一套让出量：矮东西（低于 0.6）立木签、结抬到 0.64 */
export function ropeLine(a, b, obj) {
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1, ux = (b.x - a.x) / len, uz = (b.z - a.z) / len, room = len * 0.3;
  const post = (p) => p.y < 0.6, h = (p) => (post(p) ? Math.max(p.y, 0.64 + 0.5 * Math.max(0, p.y - 0.45)) : p.y);
  const ia = Math.min(post(a) ? 0.26 : 0.16, room), ib = Math.min(post(b) ? 0.26 : 0.16, room);
  const m = obj.labelAnchor();
  return { a: [a.x + ux * ia, h(a), a.z + uz * ia], b: [b.x - ux * ib, h(b), b.z - uz * ib], mid: [m.x, m.y - 0.22, m.z] };
}

const WARM = PAL.lamp, GOLD = PAL.gold[0];

export function createPieces(world, { quality }) {
  const tt = world.turntable;
  const byKey = new Map();        // cellKey → piece
  const wires = new Map();        // `${fromKey}>${toKey}` → wire piece
  const removing = [];            // 正在缩回的
  const bathers = new Map();      // 温泉水洼的 cellKey → { prop, goneT }
  let lastT = 0, beatSec = 0.375, beatT0 = 0;
  const v3 = new THREE.Vector3();

  function makeProp(kind, ring, step) {
    const ctx = { quality, scale: propScale(ring), seed: propSeed(kind, ring, step) };
    let prop = null;
    try { prop = createProp(kind, ctx); } catch (e) { console.error('[app] 道具创建失败，改用占位体：' + kind, e); prop = null; }
    return prop || createPlaceholder(kind, ctx);
  }

  // 位置与朝向直接给道具的 group（道具里算「朝邻居的方向」「跳到转盘上某点」读的是 group 的 position 和 rotation.y），
  // holder 只做落地与缩回的动画，绕格位中心缩放。
  function pose(p, sxz = 1, sy = 1, y = 0) {
    p.holder.scale.set(sxz, sy, sxz);
    p.holder.position.set(p.x * (1 - sxz), y, p.z * (1 - sxz));
  }

  function add(it, { drop }) {
    const holder = new THREE.Group();
    const { x, z } = cellToLocal(it.ring, it.step);
    const prop = makeProp(it.kind, it.ring, it.step);
    prop.group.position.set(x, 0, z);
    // 朝向：正面朝盘外（镜头一侧会看到更多东西的正面）
    prop.group.rotation.y = Math.atan2(x, z);
    prop.setTempo?.(beatSec, beatT0);
    holder.add(prop.group);
    tt.add(holder);
    const p = { kind: it.kind, ring: it.ring, step: it.step, x, z, scale: propScale(it.ring), holder, prop, dropT: drop ? lastT : -99, hitT: -99, hitS: 0, flyUntil: -99, topperKey: null, lift: snowLift(x, z, 0.3 * propScale(it.ring)), y: 0 };
    p.y = isFlat(null, it.kind) ? p.lift : 0;
    prop.group.position.y = p.y;
    prop.update?.(0, lastT);
    byKey.set(keyOf(it), p);
    return p;
  }

  function drop(p) {
    byKey.delete(keyOf(p));
    p.removeT = lastT;
    removing.push(p);
  }

  function wireEndpoint(p, slot) {
    const h = Math.max(0.45, Math.min(0.9, footprintOf(p.prop, p.scale).h * 0.8)) + slot * 0.1;
    return new THREE.Vector3(p.x, h, p.z);
  }

  // —— 星星坐到树顶：树尖（转盘本地坐标） ——
  function treeTop(pine) {
    const a = pine.prop.anchors?.top;
    if (!a) return null;
    tt.updateWorldMatrix(true, false);
    a.getWorldPosition(v3);                 // 内部会更新上级矩阵
    tt.worldToLocal(v3);
    return [v3.x, v3.y, v3.z];
  }
  function starPivot(star) {
    const inner = star.prop.group.children[0];
    return inner && inner.children.find((c) => c.isGroup);
  }
  /** 星星到位后每帧跟着树尖走（树摇、树长高、节日树变大都跟得上） */
  function followTop(star, t) {
    const pivot = starPivot(star);
    const pine = star.topperKey !== null ? byKey.get(star.topperKey) : null;
    if (pine && t >= star.flyUntil) {
      const top = treeTop(pine);
      if (top) star.prop.setState(star.derived, { animate: false, topperPos: top });
    }
    if (pivot) pivot.scale.setScalar(pine && t >= star.flyUntil - 0.3 ? (pine.prop.topperScale ?? 1) * (pine.prop.group.scale.x / star.scale) : 1);
  }

  const api = {
    get size() { return byKey.size; },
    /** 当前在盘上的东西里有几样是真道具（其余为占位体） */
    get realProps() { let n = 0; for (const p of byKey.values()) if (!p.prop.isPlaceholder) n++; return n; },
    get(ring, step) { return byKey.get(cellKey(ring, step)) || null; },
    all() { return [...byKey.values()]; },

    /** 让实例与盒子一致；新出现的东西带落地动画（drop=true 时） */
    syncItems(box, { drop: dropNew = false } = {}) {
      const want = new Map(box.items.map((it) => [keyOf(it), it]));
      for (const [k, p] of [...byKey]) {
        const it = want.get(k);
        if (!it || it.kind !== p.kind) drop(p);
      }
      const added = [];
      for (const [k, it] of want) if (!byKey.has(k)) added.push(add(it, { drop: dropNew }));
      return added;
    },

    /** 线：按盒子重建（线很少，直接整表对比） */
    syncWires(box, delays) {
      const want = new Map();
      const slots = new Map();
      box.wires.forEach((w, i) => {
        const a = box.items[w.from], b = box.items[w.to];
        want.set(`${keyOf(a)}>${keyOf(b)}`, { a, b, delay: delays[i], index: i });
      });
      for (const [k, w] of [...wires]) {
        if (!want.has(k) || want.get(k).delay !== w.delay) { tt.remove(w.obj.group); w.obj.dispose?.(); wires.delete(k); }
      }
      for (const [k, w] of want) {
        const pa = byKey.get(keyOf(w.a)), pb = byKey.get(keyOf(w.b));
        const sa = slots.get(pa) || 0, sb = slots.get(pb) || 0;
        slots.set(pa, sa + 1); slots.set(pb, sb + 1);
        let entry = wires.get(k);
        if (!entry) {
          let obj = null;
          try { obj = createProp('wire', { quality, scale: 1, seed: w.index }); } catch (e) { obj = null; }
          if (!obj || typeof obj.setEnds !== 'function') obj = createWireFallback();
          tt.add(obj.group);
          entry = { obj, delay: w.delay };
          wires.set(k, entry);
        }
        entry.index = w.index;
        entry.from = keyOf(w.a);
        entry.ends = [wireEndpoint(pa, sa), wireEndpoint(pb, sb)];
        entry.obj.setEnds(entry.ends[0], entry.ends[1], w.delay);
      }
    },
    /** 第 index 根线上跑一粒光点 */
    runWire(index, seconds) {
      for (const w of wires.values()) if (w.index === index) w.obj.run?.(seconds);
    },
    /** 换了天气，雪面高低变了：贴地的东西（水洼、冰）重新量一次抬多高 */
    relift() {
      for (const p of byKey.values()) p.lift = snowLift(p.x, p.z, 0.3 * p.scale);
      for (const [k, b] of bathers) { const p = byKey.get(k); if (p) b.prop.group.position.y = 0.0143 * p.scale + p.lift; }
    },
    wireCount: () => wires.size,
    /** 每根红绳此刻的两端与中点（转盘本地），与道具里的抛物线重合，拉线工具加粗时用 */
    wireLines() {
      const out = [];
      for (const w of wires.values()) if (w.ends && w.obj.labelAnchor) out.push(ropeLine(w.ends[0], w.ends[1], w.obj));
      return out;
    },

    /** 派生状态。星星点亮小松时 derived.links.topperKey 由应用层补上（小松的 cellKey），这里换成真的起跳 */
    setState(ring, step, derived, opts = {}) {
      const p = byKey.get(cellKey(ring, step));
      if (!p) return;
      p.derived = derived;
      p.shiftAt = opts.animate ? lastT + (opts.delay || 0) + 0.2 : -99;      // 体量、抬高从换形的中点开始变
      if (p.kind === 'pine' && !opts.animate && !p.prop.isPlaceholder) p.prop.group.scale.setScalar(derived.states.includes('festiveTree') ? festiveScale(p.ring) : p.scale);
      if (!opts.animate && (p.lift || p.y)) { p.y = isFlat(derived, p.kind) ? p.lift : 0; p.prop.group.position.y = p.y; }
      if (p.kind !== 'star') { p.prop.setState(derived, opts); return; }
      const key = derived.states.includes('topper') && derived.links.topperKey !== undefined ? derived.links.topperKey : null;
      const pine = key !== null ? byKey.get(key) : null;
      if (!pine) { p.topperKey = null; p.prop.setState(derived, opts); return; }
      const changed = p.topperKey !== key;
      p.topperKey = key;
      const top = treeTop(pine);
      if (!opts.animate) { p.flyUntil = -99; p.prop.setState(derived, { animate: false, topperPos: top || undefined }); return; }
      if (!changed) return;                                        // 已经坐在这棵树上，位置由 followTop 跟
      p.flyUntil = lastT + (opts.delay || 0) + 0.62;
      p.prop.setState(derived, { ...opts, topperPos: top || undefined, onLand: () => { pine.prop.trigger(0.6); world.pulseAt(pine.x, pine.z, 0.5); } });
    },
    /** 只换记录的派生状态，不通知道具 */
    setDerived(ring, step, derived) {
      const p = byKey.get(cellKey(ring, step));
      if (p) p.derived = derived;
    },
    trigger(ring, step, strength = 1) {
      const p = byKey.get(cellKey(ring, step));
      if (p) api.hit(p, strength);
      return p;
    },
    /** 触发一样东西（道具动作，它的地光跟着闪一下）。self=true 为泉眼自鸣，水洼有专门的 chime */
    hit(p, strength = 1, { self = false } = {}) {
      p.hitT = lastT; p.hitS = strength;
      if (self && typeof p.prop.chime === 'function') p.prop.chime(strength); else p.prop.trigger(strength);
      const b = bathers.get(keyOf(p));
      if (b && !self) b.prop.trigger?.(strength);
    },
    /** 拿起来正在挪的那样：盘上先不画（虚影代替它），放下或松手再画回来 */
    setLifted(ring, step, on) { const p = byKey.get(cellKey(ring, step)); if (p) p.holder.visible = !on; },
    /** 点得到的身子：半径与高（世界单位） */
    bodyOf(ring, step) { const p = byKey.get(cellKey(ring, step)); return p ? footprintOf(p.prop, p.scale) : null; },
    /** 这一样整体提亮 k（差一点成奇观时的呼吸）；在 update 之后调，只往上提 */
    flash(ring, step, k) {
      const p = byKey.get(cellKey(ring, step));
      if (!p) return;
      p.flashU ||= (() => { const l = []; p.prop.group.traverse((o) => { const u = o.material?.uniforms?.uFlash; if (u) l.push(u); }); return l; })();
      for (const u of p.flashU) u.value = Math.max(u.value, k);
    },
    /** 软影：整表重传 */
    casters() {
      return [...byKey.values()].map((p) => { const f = footprintOf(p.prop, p.scale); return { x: p.x, z: p.z, r: f.r, h: f.h }; }).slice(0, 64);
    },
    /**
     * 地面小光源（美术圣经 3、6、7 节），最多 13 个（奇观另占 3 个），随节日树的光波与首次发现的压暗明灭：小灯最强，触发时半径瞬间扩大；亮灯的植物脚下一小片金光；
     * 星星是冷光，只有很弱的一小片金（坐到树上之后由树脚那片代替）。暖石不给：6.11 写明「暖石绝不照亮地面」。
     */
    pointLights(t) {
      const out = [];
      for (const p of byKey.values()) {
        const st = p.derived ? p.derived.states : [];
        const age = t - p.hitT;
        const f = age >= 0 ? (age < 0.08 ? age / 0.08 : Math.max(0, 1 - (age - 0.08) / 0.5)) * Math.min(1, p.hitS) : 0;
        const s = p.scale;
        const breath = 1 + 0.06 * Math.sin(t * 2.6 + p.ring * 1.7 + p.step);
        if (p.kind === 'lamp') out.push({ shade: lampShade(p.prop.group), pr: 3, x: p.x, z: p.z, radius: (0.9 + 0.5 * f) * s, intensity: Math.min(1, 0.4 * breath + 0.3 * f), color: WARM });
        else if (st.includes('festiveTree')) continue;              // 节日树脚下的金光由奇观给
        else if (st.includes('lit')) out.push({ shade: lampShade(p.prop.group), pr: 1, x: p.x, z: p.z, radius: (0.4 + 0.15 * f) * s, intensity: 0.3 * breath + 0.25 * f, color: GOLD });
        else if (p.kind === 'star' && !(p.topperKey !== null && t >= p.flyUntil)) out.push({ shade: lampShade(p.prop.group), pr: 0, x: p.x, z: p.z, radius: (0.5 + 0.2 * f) * s, intensity: 0.18 * breath + 0.25 * f, color: GOLD });
      }
      const W = world.wonders;
      // 走到提灯下收掉八成：两盏小灯叠在灯下的雪上会烧成一片白
      for (const L of out) L.intensity = Math.min(1, L.intensity * (1 - 0.8 * L.shade) * (W ? W.glowAt(L.x, L.z, t) : 1));
      return out.sort((a, b) => b.pr - a.pr).slice(0, 13);          // 末尾 3 盏留给奇观
    },

    /** 温泉里的泡泡：springs 为温泉水洼的格位列表；animate=false 时直接到位 */
    syncBathers(springs, { animate = true, delay = 0 } = {}) {
      const want = new Set(springs.map(keyOf));
      const kill = (k, b) => { tt.remove(b.prop.group); b.prop.dispose?.(); bathers.delete(k); };
      for (const [k, b] of [...bathers]) {
        if (want.has(k)) { if (b.goneT) kill(k, b); continue; }
        if (b.goneT) continue;
        if (animate) { b.prop.vanish?.(lastT); b.goneT = lastT + 0.8; } else kill(k, b);
      }
      for (const it of springs) {
        const k = keyOf(it);
        if (bathers.has(k)) continue;
        let prop = null;
        try { prop = createProp('bather', { quality, scale: 1, seed: propSeed(it.kind, it.ring, it.step), beatSeconds: beatSec }); } catch (e) { console.error('[app] 泡泡创建失败', e); }
        if (!prop) continue;
        const { x, z } = cellToLocal(it.ring, it.step);
        const s = propScale(it.ring) * 0.95;
        prop.group.position.set(x, 0.015 * s + snowLift(x, z, 0.3 * propScale(it.ring)), z);
        prop.group.rotation.y = Math.atan2(x, z);
        prop.group.scale.setScalar(s);
        prop.setTempo?.(beatSec, beatT0);
        tt.add(prop.group);
        if (animate) prop.appear?.(lastT + delay + 0.7);
        bathers.set(k, { prop, goneT: 0 });
      }
    },
    setTempo(sec, t0) {
      if (sec === beatSec && t0 === beatT0) return;
      beatSec = sec; beatT0 = t0;
      for (const b of bathers.values()) b.prop.setTempo?.(sec, t0);
      for (const p of byKey.values()) p.prop.setTempo?.(sec, t0);
      for (const w of wires.values()) w.obj.setTempo?.(sec, t0);
    },
    get batherCount() { return bathers.size; },

    update(dt, t) {
      lastT = t;
      for (const p of byKey.values()) {
        if (p.kind === 'pine') {
          const want = p.derived && p.derived.states.includes('festiveTree') ? festiveScale(p.ring) : p.scale;
          const g = p.prop.group.scale;
          if (g.x !== want && !p.prop.isPlaceholder && t >= (p.shiftAt ?? -99)) { const n = g.x + (want - g.x) * (1 - Math.exp(-dt * 5)); g.setScalar(Math.abs(n - want) < 0.003 ? want : n); }
        }
        if (p.lift || p.y) {
          const want = isFlat(p.derived, p.kind) ? p.lift : 0;
          if (p.y !== want && t >= (p.shiftAt ?? -99)) { p.y += (want - p.y) * (1 - Math.exp(-dt * 9)); if (Math.abs(p.y - want) < 0.002) p.y = want; p.prop.group.position.y = p.y; }
        }
        p.prop.update?.(dt, t);
        // 落地：0.16 秒从 0.8 高处落下，然后压扁回弹 0.4 秒
        const a = t - p.dropT;
        if (a >= 0 && a < 0.6) {
          if (a < 0.16) { const k = a / 0.16; pose(p, 0.9, 1.12, 0.8 * (1 - k * k)); }
          else {
            const b = (a - 0.16) / 0.44;
            const w = Math.cos(b * Math.PI * 2.5) * Math.exp(-b * 4) * 0.28;
            pose(p, 1 + w * 0.5, 1 - w, 0);
          }
        } else if (p.dropT > -99) { pose(p); p.dropT = -99; }
      }
      for (const p of byKey.values()) if (p.kind === 'star') followTop(p, t);
      for (let i = removing.length - 1; i >= 0; i--) {
        const p = removing[i];
        const a = (t - p.removeT) / 0.22;
        if (a >= 1 || a < 0) { tt.remove(p.holder); p.prop.dispose?.(); removing.splice(i, 1); continue; }
        const s = 1 - ease(a);
        pose(p, s, s, 0);
      }
      for (const [k, b] of [...bathers]) {
        b.prop.update?.(dt, t);
        if (b.goneT && t > b.goneT) { tt.remove(b.prop.group); b.prop.dispose?.(); bathers.delete(k); }
      }
      for (const w of wires.values()) w.obj.update?.(dt, t);
    },
    /** 截图前：把正在缩回的立刻拿掉、落地动画走完 */
    settle() {
      for (const p of removing.splice(0)) { tt.remove(p.holder); p.prop.dispose?.(); }
      for (const p of byKey.values()) { p.dropT = -99; p.flyUntil = -99; pose(p); }
      for (const [k, b] of [...bathers]) if (b.goneT) { tt.remove(b.prop.group); b.prop.dispose?.(); bathers.delete(k); }
    },
  };
  return api;
}
