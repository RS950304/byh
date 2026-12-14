// fx：反应演出（C1）。共用的首演队列、四段演出（首演 / 常驻 / 过线 / 退回）+ 差一点、粒子池、地面贴花、波前驱动。
// 接口约定：docs/m2-contract.md §5；说明见同目录 README.md。
//
//   import { init } from './fx/index.js';
//   const fxMod = init(ctx);           // ctx 照 contract §10；挂载后 ctx.fx = fxMod.fx（C2 用它 register）
//   每帧：fxMod.update(dt, now, pos)
//
// 进来的只有两样：总线 react:result { result, diff, prev, cause } 和 music:event（prop 事件）。
import * as THREE from 'three';
import {
  BUS, PHASE, PREMIERE_CAUSES, TIMING, RID_ORDER, WONDERS, STORE, CROSS_TINT, STATE_COLOR,
} from '../contract.js';
import { createParticles } from './particles.js';
import { createDecal, WAVE, DISC } from './decal.js';
import { createGround, GROUND_RID } from './ground.js';
import { cellX, cellZ, cellsSpan, propXZ, crossColor, canonKey, cmpKey } from './geom.js';
import { REACTION_PERFORMERS } from './reactions/index.js';
import { createBridges } from './bridge.js';   // [xB] 小桥跨溪

const WRANK = Object.fromEntries(WONDERS.map((w) => [w.wid, w.rank]));
const RIDX = Object.fromEntries(RID_ORDER.map((r, i) => [r, i]));
/** 跟着另一条一起首演、不单独排队（协调人裁定 11-30：融雪带出的倒影并进融雪的首演） */
const FOLD = Object.freeze({ N12: 'N1' });
/** H8（12-01）：一次松手新出 ≥ batchFrom 条反应时只首演 batchKeep 条，其余排在这次的首演后面，一起落常驻 + 一次共用的闪 */
const BATCH_FROM = TIMING.batchFrom ?? 3, BATCH_KEEP = TIMING.batchKeep ?? 2;

export function init(ctx) {
  const fx = createFx(ctx);
  for (const [rid, p] of Object.entries(REACTION_PERFORMERS)) fx.register(rid, p);
  // [xB] 小桥：result.bridges 里的桥也走同一条首演队列（id 'bridge'）；立件站上桥面用 ctx.deckAt
  const bridges = createBridges(ctx);
  fx.register('bridge', bridges.performer);
  ctx.deckAt = bridges.deckAt;
  fx.bridges = bridges;
  ctx.fx = fx;
  return { fx, update: fx.update, dispose: fx.dispose };
}

export function createFx(ctx, opts = {}) {
  const { scene, renderer, camera, terrain, stage, bus } = ctx;
  const particles = createParticles({ scene, renderer, camera, stage });
  const decal = createDecal({ scene, terrain });
  const ground = createGround(terrain);
  const performers = new Map();
  // 冰边霜：落定的冰一变就换遮罩；有新冰时 0.5 秒淡入（首演时前沿的蕨叶先到，落定后边上的霜接着长出来）
  let iceSig = '';
  ground.onApply = (d) => {
    const ice = new Uint8Array(d.length); let sig = '', grew = false;
    for (let n = 0; n < d.length; n++) if (d[n] === 2) { ice[n] = 1; sig += n + ','; if (!iceSig.includes(',' + n + ',') && !iceSig.startsWith(n + ',')) grew = true; }
    if (sig === iceSig) return;
    iceSig = sig;
    decal.setIceEdge(ice, grew ? 0 : 1);
    if (grew) tween(0.5, (u) => decal.iceK(Math.max(0.001, u)));
  };
  const now = () => (ctx.now ? ctx.now() : performance.now() / 1000);   // 音频时钟：过线 when 用它（解锁前恒为 0）
  let clk = 0;                       // 自己的动画时钟（按 dt 走；闪烁、相对延时用它）

  // —— 已发现（musicbox.v2.seen）——
  let seen = new Set();
  try { seen = new Set(JSON.parse(localStorage.getItem(STORE.SEEN) || '[]')); } catch (e) { /* 隐私模式：当作都没见过 */ }
  const markSeen = (id) => { if (seen.has(id)) return; seen.add(id); try { localStorage.setItem(STORE.SEEN, JSON.stringify([...seen])); } catch (e) { /* 不存 */ } };

  // —— 状态 ——
  let result = null, prev = null, cause = 'open';
  const items = new Map();           // key → { item, id(rid|wid), wonder, phase: queued|playing|resident|retreating, perf }
  const queue = [];                  // 待首演的 key
  let cur = null;                    // { key, h, t, dur }
  const retreats = new Map();        // key → { h, t, dur, item }
  const nears = new Map();           // near.key → near item
  const crosses = [];                // 待到点的 prop 事件
  let idleSent = true;
  let batchSeq = 0;

  // —— 给演出用的工具 ——
  const _v = new THREE.Vector3();
  const recOf = (id) => ctx.props?.byId?.(id) ?? null;
  const objOf = (id) => { const r = recOf(id); if (!r) return null; return r.isObject3D ? r : (r.g || r.obj || r.object || null); };
  const posCache = new Map();        // id → {x, y, z}（立件被拿走后退回还要用）
  function propPos(id, ps = null) {
    const o = objOf(id);
    if (o && o.parent) { o.getWorldPosition(_v); const p = { x: _v.x, y: _v.y, z: _v.z }; posCache.set(id, p); return p; }
    const c = posCache.get(id);
    if (c) return c;
    const s = ps || result?.propStates?.[id] || prev?.propStates?.[id];
    if (s) { const { x, z } = propXZ(s.step, s.rq); const p = { x, y: terrain.height(x, z), z }; posCache.set(id, p); return p; }
    return null;
  }
  const propState = (id) => result?.propStates?.[id] || prev?.propStates?.[id] || null;
  function refPos(ref) {
    if (!ref) return null;
    if (ref.prop != null) { const p = propPos(ref.prop); return p ? { ...p, r: 0.6 } : null; }
    const cells = ref.cells || (ref.comp != null ? (result?.ice?.comps.find((c) => c.idx === ref.comp)?.cells || []) : []);
    if (!cells.length) return null;
    const s = cellsSpan(cells);
    return { x: s.cx, y: terrain.height(s.cx, s.cz), z: s.cz, r: Math.max(0.5, s.rad) };
  }
  /** 同拍闪：另一端各闪一下（立件 → 小动作 + 光点；格子 → 地面软圆亮一下） */
  function flashRef(ref, color, when) {
    if (ref.prop != null) {
      const o = objOf(ref.prop), ps = propState(ref.prop);
      if (o && stage.flash) stage.flash({ obj: o, kind: ps?.kind || o.userData?.type, when, color });
      return;
    }
    const p = refPos(ref); if (!p) return;
    later(when, () => {
      const h = decal.wave(WAVE.FLASH, { x: p.x, z: p.z, R: p.r * 1.25 + 0.45, amp: 0, a: 0.6, color: color || '#ffffff' });
      tween(0.6, (u) => h.set({ amp: u < 0.12 ? u / 0.12 : Math.exp(-(u - 0.12) * 5) }), () => h.free());
    });
  }

  // —— 小时间线：到点调用、补间 ——
  const timers = [];                 // { at, fn }（音频时钟）
  const afters = [];                 // { at, fn }（动画时钟）
  const tweens = new Set();          // { t, dur, fn, end }
  /** 音频时钟到 when 时调用（过线用） */
  function later(when, fn) { if (when == null || when <= now()) fn(); else timers.push({ at: when, fn }); }
  /** sec 秒后调用（动画时钟，不依赖音频） */
  function after(sec, fn) { if (sec <= 0) fn(); else afters.push({ at: clk + sec, fn }); }
  function tween(dur, fn, end) { const tw = { t: 0, dur, fn, end }; tweens.add(tw); fn(0); return tw; }

  const api = {
    THREE, ctx, stage, terrain, particles, decal, ground, WAVE, DISC,
    now, later, after, tween, propPos, propState, objOf, refPos, flashRef,
    cellX, cellZ, cellsSpan,
    get result() { return result; }, get prev() { return prev; },
    seen: (id) => seen.has(id),
  };

  // —— 过线染色：stage.hit 按立件找状态色（G 照旧调 stage.hit，不用传 tint）——
  // 铃舌颜色按有效地面（冰、融水）：壳给 stage 的是底层粗网格，换成求值结果的 sampleGround
  if (stage.setGroundSampler && ctx.sampleGround) stage.setGroundSampler((x, z) => ctx.sampleGround(x, z));
  if (stage.setTintResolver) {
    stage.setTintResolver((ev) => {
      if (ev.tint) return ev.tint;
      const id = ev.id ?? idOfObj(ev.obj);
      const c = id != null ? crossColor(result?.propStates?.[id]) : null;
      return c ? { color: c, k: CROSS_TINT } : null;
    });
  }
  function idOfObj(obj) {
    if (!obj || !ctx.props?.list) return null;
    for (const r of ctx.props.list()) { const o = r.isObject3D ? r : (r.g || r.obj || r.object); if (o === obj) return r.id; }
    return null;
  }

  // —— 首演对焦（原型）：?fxfocus=first（默认：只给每条反应的第一次发现）| all | 0 ——
  //    相机归壳：ctx.cameraFocus（见 focus.js）没接时什么都不做。不演首演的 cause（打开链接、还原）本来就不会走到这里。
  const FOCUS_MODE = (() => { try { return new URLSearchParams(location.search).get('fxfocus') || opts.focus || 'first'; } catch (e) { return 'first'; } })();
  let focusing = false;
  function startFocus(e, first) {
    const cf = ctx.cameraFocus;
    if (!cf || FOCUS_MODE === '0' || FOCUS_MODE === 'off' || (FOCUS_MODE === 'first' && !first)) return;
    const a = e.item.anchor ?? (e.item.bid ? { cells: e.item.cells } : null), id = typeof a === 'number' ? a : a?.prop;   // [xB] 桥对焦桥下的水
    const p = id != null ? propPos(id) : refPos(a);
    if (!p) return;
    cf.focus({ x: p.x, y: p.y + 0.4, z: p.z }, 0.3, 0.6);
    focusing = true;
  }
  function endFocus() { if (focusing && ctx.cameraFocus) ctx.cameraFocus.release(0.8); focusing = false; }

  // —— 注册 ——
  function register(id, performer) { performers.set(id, performer); }
  const idOf = (item) => item.rid || item.wid || item.bid;   // [xB] bid：小桥（result.bridges）
  const perfOf = (item) => performers.get(idOf(item)) || null;
  const call = (p, fn, ...a) => { try { return p && p[fn] ? p[fn](...a) : undefined; } catch (e) { console.error(`[fx] ${fn} 出错`, a[0]?.key, e); return undefined; } };

  // —— 排序：反应按 RID_ORDER 再按规范序，奇观排在反应后面（按 rank）——
  function orderKey(key) {
    const e = items.get(key); const it = e.item;
    if (it.bid) return [0, 98, it.cells[0] ?? 0, 0, 0, 0];   // [xB] 小桥：排在反应之后、奇观之前
    if (e.batch) return [0.5, e.batch, RIDX[it.rid] ?? 99, ...canonKey(result?.propStates?.[it.anchor], it.anchor)];   // 批量落定：排在反应首演之后、奇观之前
    if (e.wonder) return [1, WRANK[it.wid] ?? 9, ...anchorKey(it)];
    return [0, RIDX[it.rid] ?? 99, ...canonKey(result?.propStates?.[it.anchor], it.anchor)];
  }
  function anchorKey(it) { const a = it.anchor; if (a && a.prop != null) return canonKey(result?.propStates?.[a.prop], a.prop); return [a?.comp ?? 0, 0, 0, 0]; }
  const sortQueue = () => queue.sort((a, b) => cmpKey(orderKey(a), orderKey(b)));

  // —— 常驻 ——
  function goResident(e) {
    e.phase = 'resident'; e.batch = 0;
    if (!e.wonder) ground.reveal(e.item);
    call(e.perf, 'resident', e.item, true, api);
  }
  function goGone(key) {
    const e = items.get(key); if (!e) return;
    call(e.perf, 'resident', e.item, false, api);
    ground.forget(key);
    items.delete(key);
  }

  // —— 批量落定（H8）：这一批一起落成常驻；每个锚点立件同一刻闪一下（小动作 + 光点），不对焦、不揭晓、不记已发现 ——
  function landBatch(gid) {
    for (let i = queue.length - 1; i >= 0; i--) { const e = items.get(queue[i]); if (e && e.batch === gid) queue.splice(i, 1); }
    const flashed = new Set();
    for (const e of [...items.values()]) {
      if (e.batch !== gid || e.phase !== 'queued') continue;
      const key = e.item.key;
      goResident(e);
      for (const f of items.values()) if (f.follow === key && f.phase === 'queued') { f.follow = null; goResident(f); }
      const a = typeof e.item.anchor === 'number' ? e.item.anchor : e.item.anchor?.prop;
      if (a != null && !flashed.has(a)) { flashed.add(a); flashRef({ prop: a }, STATE_COLOR[e.item.rid] || '#fff2d0'); }
    }
    bus?.emit?.('fx:batch', { n: flashed.size });
  }

  // —— 退回：0.5 秒，无声，不排队，可同时多条 ——
  function startRetreat(e, fromU = 1) {
    e.phase = 'retreating';
    const h = call(e.perf, 'retreat', e.item, api, { from: fromU }) || {};
    const dur = (h.dur ?? TIMING.retreat) * Math.max(0.2, fromU);
    retreats.set(e.item.key, { e, h, t: 0, dur });
  }

  // —— 收到一次求值 ——
  function onResult({ result: res, diff, prev: pv, cause: cz, known = null }) {   // [fb·p2a] known：撤销回到的那一步里本来就有的 key（Set）
    prev = pv ?? result; result = res; cause = cz || 'edit';
    const perform = PREMIERE_CAUSES.includes(cause) && !(diff && diff.initial);
    if (!diff) diff = null;
    const removed = diff ? [...diff.reactions.removed, ...diff.wonders.removed, ...(diff.bridges?.removed || [])] : [];   // [xB] 桥
    const added = diff ? [...diff.reactions.added, ...diff.wonders.added, ...(diff.bridges?.added || [])] : [...res.reactions, ...res.wonders, ...(res.bridges || [])];
    // [xB] 同一座桥换了 key（路刷宽一点）：把队列 / 常驻里的条目改名，下面按「留下的」更新画面
    for (const k of diff?.bridges?.kept || []) {
      if (k.from === k.to) continue;
      const e = items.get(k.from); if (!e) continue;
      items.delete(k.from); e.item = { ...e.item, key: k.to }; items.set(k.to, e);
      const qi = queue.indexOf(k.from); if (qi >= 0) queue[qi] = k.to;
      if (cur && cur.key === k.from) cur.key = k.to;
      call(e.perf, 'rekey', k.from, k.to);
    }

    // —— 差一点：先撤掉消失的（撤的时候可能把立件参数归零，必须在下面落常驻之前），最后再落新的 ——
    const nowNear = new Map(res.near.map((n) => [n.key, n]));
    for (const [k, n] of nears) if (!nowNear.has(k)) { call(performers.get(n.rid || n.wid), 'near', n, false, api); nears.delete(k); }
    if (!perform) {
      // 不演：一切直接落定
      if (cur) { const e = items.get(cur.key); call(cur.h, 'end'); for (const f of cur.fol) { call(f.h, 'end'); f.e.fh = null; goResident(f.e); } cur = null; if (e) goResident(e); endFocus(); }
      for (const k of queue) { const e = items.get(k); if (e) goResident(e); }
      queue.length = 0;
      for (const e of items.values()) if (e.follow || e.phase === 'queued' || e.fh) { e.follow = null; e.fh = null; goResident(e); }
      for (const [k, r] of retreats) { call(r.h, 'end'); goGone(k); }
      retreats.clear();
      for (const it of removed) goGone(it.key);
      for (const it of added) {
        const old = items.get(it.key);
        if (old) { old.item = it; continue; }
        const e = { item: it, wonder: !!it.wid, perf: perfOf(it), phase: 'resident' };
        items.set(it.key, e); goResident(e);
      }
      // 留下的也全部重新落一遍常驻：打开链接、本机还原、示范时立件是重建的新对象（id 不变、反应 key 不变），状态参数要重新给到新对象上
      const cur2 = new Map([...res.reactions, ...res.wonders, ...(res.bridges || [])].map((r) => [r.key, r]));   // [xB] 桥
      for (const [k, e] of items) { const it = cur2.get(k); if (!it) continue; e.item = it; e.phase = 'resident'; call(e.perf, 'resident', it, true, api); }
      ground.snapAll(res);
    } else {
      // H2（12-01）：同一次松手里有结冰 / 融雪实例新增或删掉时，留下的同类实例换格子先不落定（silent），
      // 交给那条首演 / 退回从它的起因那里一起演出来（两个雪人分一片冰：后来的雪人分走的格在它演之前先托着，不闪）
      const silentKeys = new Set();
      if (diff) {
        const gAdded = diff.reactions.added.filter((x) => ground.isGround(x));
        const gRids = new Set([...gAdded, ...diff.reactions.removed.filter((x) => ground.isGround(x))].map((x) => x.rid));
        if (gRids.size) {
          const now2 = new Map(res.reactions.map((r) => [r.key, r]));
          for (const g of [...diff.reactions.grew, ...diff.reactions.shrank]) {
            const it = now2.get(g.key), e = items.get(g.key);
            if (silentKeys.has(g.key) || !it || !e || e.phase !== 'resident' || !gRids.has(it.rid)) continue;
            silentKeys.add(g.key);
            const lost = ground.silent(it);
            for (const a of gAdded) { if (a.rid !== it.rid) continue; const A = new Set(a.cells); ground.hold(a.key, GROUND_RID[a.rid], lost.filter((c) => A.has(c))); }
          }
        }
      }
      for (const it of removed) {
        const e = items.get(it.key); if (!e) continue;
        if (e.phase === 'queued') { const qi = queue.indexOf(it.key); if (qi >= 0) queue.splice(qi, 1); items.delete(it.key); ground.forget(it.key); continue; }   // 静默丢弃（连同它托着的格）
        if (e.phase === 'playing' && e.fh && cur) {                              // 跟演的那条被删：从当前进度反放
          const u = Math.min(1, cur.t / cur.dur);
          call(e.fh, 'cancel'); cur.fol = cur.fol.filter((f) => f.e !== e); e.fh = null;
          startRetreat(e, Math.max(0.05, u));
          continue;
        }
        if (e.phase === 'playing' && cur) {                                       // 从当前进度反放
          const u = Math.min(1, cur.t / cur.dur);
          call(cur.h, 'cancel');
          for (const f of cur.fol) { call(f.h, 'end'); f.e.fh = null; goResident(f.e); }   // 跟演的留下：直接落定
          cur = null; endFocus();
          startRetreat(e, Math.max(0.05, u));
          continue;
        }
        if (e.phase === 'resident') startRetreat(e, 1);
      }
      const fresh = [];
      for (const it of added) {
        const old = items.get(it.key);
        if (old && old.phase === 'retreating') {                                  // 退回途中又回来了：停掉退回，重新首演
          const r = retreats.get(it.key); call(r?.h, 'end'); retreats.delete(it.key);
          call(old.perf, 'resident', old.item, false, api); ground.forget(it.key); items.delete(it.key);
        } else if (old) { old.item = it; continue; }
        const e = { item: it, wonder: !!it.wid, perf: perfOf(it), phase: 'queued' };
        items.set(it.key, e);
        if (known && known.has(it.key)) { goResident(e); continue; }   // [fb·p2a] 撤销（清空 / 换景之后）回来的：原来就在，直接落定，不首演、不推镜头、不算新发现
        const lead = FOLD[it.rid] ? items.get(`${FOLD[it.rid]}:${it.anchor}`) : null;
        if (lead && lead.phase === 'queued' && e.perf?.premiere) { e.follow = lead.item.key; continue; }   // 跟着领头那条一起演
        if (!e.perf || !e.perf.premiere) { goResident(e); continue; }
        fresh.push(e);
      }
      // H8：这次松手新出的反应 ≥ BATCH_FROM 条 → 只首演 BATCH_KEEP 条。先挑改地面的（融雪、结冰：不演会突然跳出来），
      // 再挑第一次发现的，再按排队序；其余进同一批，排在这次首演之后一起落常驻 + 一次共用的闪（不记「已发现」，下次单独出现时照常首演）。
      // 奇观不进批，照常揭晓。
      const freshR = fresh.filter((e) => !e.wonder);
      if (freshR.length >= BATCH_FROM) {
        const pri = (e) => [ground.isGround(e.item) ? 0 : 1, seen.has(idOf(e.item)) ? 1 : 0, ...orderKey(e.item.key)];
        const keep = new Set([...freshR].sort((a, b) => cmpKey(pri(a), pri(b))).slice(0, BATCH_KEEP));
        const gid = ++batchSeq;
        for (const e of freshR) if (!keep.has(e)) e.batch = gid;
      }
      for (const e of fresh) {
        if (e.batch) continue;
        if (queue.length >= TIMING.queueMax) goResident(e);                        // 溢出：直接落成常驻
        else queue.push(e.item.key);
      }
      for (const e of fresh) if (e.batch) queue.push(e.item.key);                   // 批量落定不占队列上限（不花时间）
      // 领头的没了（丢弃 / 落定）的跟演者：自己落定
      for (const e of items.values()) {
        if (!e.follow) continue;
        const lead = items.get(e.follow);
        if (!lead || (lead.phase !== 'queued' && lead.phase !== 'playing')) { e.follow = null; goResident(e); }
      }
      // 留下的：换成新实例对象；格子变了的地面补一个短波前
      const kept = new Map(res.reactions.map((r) => [r.key, r]));
      for (const w of res.wonders) kept.set(w.key, w);
      for (const b of res.bridges || []) kept.set(b.key, b);   // [xB] 桥：冻上 / 挪了一点 → resident 更新画面
      for (const [k, e] of items) {
        const it = kept.get(k);
        if (!it || it === e.item || e.phase === 'queued' || e.phase === 'retreating') { if (it && e.phase === 'queued') e.item = it; continue; }
        const changed = diff && (diff.reactions.grew.some((g) => g.key === k) || diff.reactions.shrank.some((g) => g.key === k));
        e.item = it;
        if (e.phase === 'resident') {
          if (changed && ground.isGround(it) && !silentKeys.has(k)) {
            const p = propPos(it.anchor);
            const h = ground.patch(it, p ? { x: p.x, z: p.z, maxR: cellsSpan(it.cells, p.x, p.z).far + 0.3 } : null);
            if (h) tween(0.6, (u) => h.set(u), () => h.done());
          }
          call(e.perf, 'resident', it, true, api);
        }
      }
      sortQueue();
    }
    for (const [k, n] of nowNear) { call(performers.get(n.rid || n.wid), 'near', n, true, api); nears.set(k, n); }
    if (queue.length || cur) idleSent = false;
  }

  // —— 过线：prop 事件 ——
  function onMusic(e) {
    if (e && e.type === 'end' && stage.chord) { stage.chord(e.when); return; }   // 发条走完：8 颗铃齐亮（F.md §3 第 5 步）
    if (!e || e.type !== 'prop') return;
    // 过线的珠子、落光、亮池、小动作：fx 挂上后由这里调 stage.hit（壳不再调），落光按状态色染 25%
    if (!e.silent && opts.hit !== false) {
      const o = objOf(e.id);
      if (o) stage.hit({ obj: o, kind: e.kind, band: e.band, when: e.when, id: e.id });
    }
    if (result) crosses.push(e);
  }
  function fireCross(e) {
    const id = e.id, ps = result.propStates[id];
    if (!ps) return;
    const flashed = new Set();
    const ev = { ...e, ps };
    for (const [, en] of items) {
      if (en.phase !== 'resident' && en.phase !== 'playing') continue;
      const it = en.item;
      const pairs = it.pairs || [];
      const anchorId = typeof it.anchor === 'number' ? it.anchor : it.anchor?.prop;
      const isAnchor = anchorId === id, isCause = (it.cause || []).includes(id), inPair = pairs.some((p) => p.from.prop === id || p.to.prop === id);
      if (!isAnchor && !isCause && !inPair) continue;
      call(en.perf, 'cross', it, { ...ev, role: isAnchor ? 'anchor' : 'cause', api });
      const color = STATE_COLOR[it.rid] || crossColor(ps) || '#fff2d0';
      for (const p of pairs) {
        const other = p.from.prop === id ? p.to : p.to.prop === id ? p.from : null;
        if (!other) continue;
        const k = JSON.stringify(other);
        if (flashed.has(k)) continue;
        flashed.add(k); flashRef(other, color, e.when);
      }
    }
    // 被挡的差一点：挡它的那盏灯同拍闪
    for (const [, n] of nears) {
      if (n.anchor !== id || n.kind !== 'blocked' || n.blocker == null) continue;
      const o = objOf(n.blocker); if (o && stage.flash) stage.flash({ obj: o, kind: 'lamp', when: e.when });
      call(performers.get(n.rid), 'nearCross', n, { ...ev, api });
    }
  }

  // —— 每帧 ——
  let upMs = 0, upN = 0, upMax = 0;
  function update(dt, tNow, pos) {
    const t0 = performance.now();
    _update(dt, tNow, pos);
    const ms = performance.now() - t0; upMs += ms; upN++; if (ms > upMax) upMax = ms;
  }
  function _update(dt, tNow, pos) {
    const t = tNow ?? now();
    clk += dt;
    // 到点的回调与过线
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= t) { const f = timers[i].fn; timers.splice(i, 1); f(); }
    for (let i = afters.length - 1; i >= 0; i--) if (afters[i].at <= clk) { const f = afters[i].fn; afters.splice(i, 1); f(); }
    for (let i = crosses.length - 1; i >= 0; i--) if (crosses[i].when == null || crosses[i].when <= t) { const e = crosses[i]; crosses.splice(i, 1); fireCross(e); }
    for (const tw of [...tweens]) {
      tw.t += dt; const u = Math.min(1, tw.t / tw.dur);
      tw.fn(u);
      if (u >= 1) { tweens.delete(tw); tw.end && tw.end(); }
    }
    // 首演：一次一条
    if (cur) {
      cur.t += dt;
      const u = Math.min(1, cur.t / cur.dur);
      call(cur.h, 'update', u, dt);
      for (const f of cur.fol) call(f.h, 'update', u, dt);
      if (u >= 1) {
        const e = items.get(cur.key);
        call(cur.h, 'end');
        for (const f of cur.fol) { call(f.h, 'end'); f.e.fh = null; goResident(f.e); markSeen(idOf(f.e.item)); }
        cur = null;
        if (e) { goResident(e); markSeen(idOf(e.item)); }
        endFocus();
      }
    }
    while (!cur && queue.length) {
      const key = queue.shift(), e = items.get(key);
      if (e && e.batch) { landBatch(e.batch); continue; }
      if (e) {
        const id = idOf(e.item), first = !seen.has(id), slow = first ? TIMING.firstFoundMul : 1;
        e.phase = 'playing';
        try { ctx.music?.reveal?.(e.item); } catch (err) { /* 音乐没接上 */ }
        const h = call(e.perf, 'premiere', e.item, { ...api, slow, first }) || {};
        const lim = e.wonder ? (TIMING.wonderPremiere || [1.5, 2.0]) : TIMING.premiere;   // 奇观揭晓 1.5–2 秒，不压进反应的 1–1.5
        const base = Math.min(lim[1], Math.max(lim[0], h.dur ?? (e.wonder ? 2.0 : 1.2)));
        cur = { key, h, t: 0, dur: base * slow, fol: [] };
        for (const f of items.values()) {
          if (f.follow !== key || f.phase !== 'queued') continue;
          f.phase = 'playing'; f.follow = null;
          f.fh = call(f.perf, 'premiere', f.item, { ...api, slow, first: !seen.has(idOf(f.item)) }) || {};
          cur.fol.push({ e: f, h: f.fh });
        }
        startFocus(e, first);
      }
    }
    if (!cur && !queue.length && !idleSent) { idleSent = true; bus?.emit?.(BUS.FX_IDLE, {}); }
    // 退回
    for (const [k, r] of retreats) {
      r.t += dt; const u = Math.min(1, r.t / r.dur);
      call(r.h, 'update', u, dt);
      if (u >= 1) { call(r.h, 'end'); retreats.delete(k); goGone(k); }
    }
    // 常驻的动态（热气、萤火、闪烁）
    for (const p of new Set(performers.values())) call(p, 'tick', dt, clk, api);
    particles.update(dt, camera);
    decal.update(dt, clk);
    ctx.cameraFocus?.update?.(dt);
  }

  // —— 总线 ——
  const offs = [];
  if (bus) {
    const onR = (m) => onResult(m), onM = (m) => onMusic(m);
    bus.on(BUS.RESULT, onR); bus.on(BUS.MUSIC, onM);
    offs.push(() => bus.off(BUS.RESULT, onR), () => bus.off(BUS.MUSIC, onM));
  }

  const fx = {
    register, update, api,
    /** 不经总线直接喂（自测页） */
    onResult, onMusic,
    stats() {
      return { queue: queue.length, playing: cur ? cur.key : null, retreats: retreats.size, items: items.size, nears: nears.size,
        particles: particles.alive(), decal: decal.stats(), ground: ground.stats() };
    },
    phaseOf: (key) => items.get(key)?.phase ?? null,
    /** 正在首演的那条和进度 */
    progress: () => (cur ? { key: cur.key, u: Math.min(1, cur.t / cur.dur), dur: cur.dur } : null),
    /** fx.update 本身的 CPU 耗时（毫秒；平均 / 最大），reset = true 清零 */
    cost(reset = false) { const r = { avg: upN ? +(upMs / upN).toFixed(3) : 0, max: +upMax.toFixed(2), frames: upN }; if (reset) { upMs = 0; upN = 0; upMax = 0; } return r; },
    seen: () => [...seen],
    resetSeen() { seen.clear(); try { localStorage.removeItem(STORE.SEEN); } catch (e) { /* 无 */ } },
    drawObjects: () => [particles.points, decal.mesh],
    dispose() {
      for (const f of offs) f();
      for (const k of [...items.keys()]) goGone(k);
      for (const [, n] of nears) call(performers.get(n.rid || n.wid), 'near', n, false, api);
      if (stage.setTintResolver) stage.setTintResolver(null);
      particles.dispose(); decal.dispose();
    },
  };
  return fx;
}

export { PHASE };
export { createCameraFocus } from './focus.js';
