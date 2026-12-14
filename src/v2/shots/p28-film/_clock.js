// p28 拍片模式：页面时钟垫片（evaluateOnNewDocument 注入，产品代码不引用）。
//   加载期 auto = 跟真实时间走；__clock.freeze() 之后时间只在 __clock.advance(ms) 时前进：
//   performance.now / Date.now / setTimeout / setInterval / requestAnimationFrame / requestIdleCallback / AudioContext.currentTime
//   都走虚拟时间；Math.random 换成定种子的；DOM 动画（WAAPI + CSS 过渡 / 动画）每步按虚拟时间对齐（暂停 + 设 currentTime，到点 finish()）。
(() => {
  if (window.__clock) return;
  const N = { now: performance.now.bind(performance), dnow: Date.now, raf: window.requestAnimationFrame.bind(window) };
  let vt = N.now(), off = 0, auto = true;
  const d0 = N.dnow() - N.now();
  // —— 定种子随机（mulberry32）——
  let seed = 0x5eed2612;
  Math.random = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let nudge = 0;   // 冻结时同一步里反复读 now 的忙等循环：每读一次往前挪 0.1 µs（确定的），免得卡死
  performance.now = () => (auto ? N.now() + off : vt + (nudge += 1e-4));
  Date.now = () => Math.round(d0 + (auto ? N.now() + off : vt));
  const cur = () => (auto ? N.now() + off : vt);
  const timers = new Map(); let tid = 1e6, seq = 0;
  window.setTimeout = (fn, ms = 0, ...a) => { const id = ++tid; timers.set(id, { t: cur() + Math.max(0, +ms || 0), fn, a, s: ++seq }); return id; };
  window.setInterval = (fn, ms = 0, ...a) => { const id = ++tid; const iv = Math.max(4, +ms || 0); timers.set(id, { t: cur() + iv, fn, a, iv, s: ++seq }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  const rafs = new Map(); let rid = 1;
  window.requestAnimationFrame = (fn) => { const id = rid++; rafs.set(id, fn); return id; };
  window.cancelAnimationFrame = (id) => { rafs.delete(id); };
  window.requestIdleCallback = (fn) => window.setTimeout(() => { let n = 0; fn({ didTimeout: false, timeRemaining: () => Math.max(0, 12 - 4 * n++) }); }, 1);
  window.cancelIdleCallback = window.clearTimeout;
  // —— AudioContext.currentTime → 虚拟时间（离线渲染的不动）——
  const BAC = window.BaseAudioContext || window.AudioContext;
  const desc = Object.getOwnPropertyDescriptor(BAC.prototype, 'currentTime');
  const base = new WeakMap();
  Object.defineProperty(BAC.prototype, 'currentTime', { configurable: true, get() {
    const o = desc.get.call(this);
    if (window.OfflineAudioContext && this instanceof window.OfflineAudioContext) return o;
    const v = cur() / 1000; if (!base.has(this)) base.set(this, v - o);
    return v - base.get(this);
  } });
  // —— DOM 动画 ——
  const oAnimate = Element.prototype.animate;
  Element.prototype.animate = function (...args) { const an = oAnimate.apply(this, args); an.__vt0 = cur(); if (!auto) { try { an.pause(); an.currentTime = 0; } catch (e) { /* */ } } return an; };
  function syncAnims() {
    for (const a of document.getAnimations()) {
      if (a.__vt0 == null) a.__vt0 = vt - (a.currentTime || 0);
      const t = vt - a.__vt0;
      let end = Infinity; try { end = a.effect.getComputedTiming().endTime; } catch (e) { /* */ }
      try { if (isFinite(end) && t >= end) { if (a.playState !== 'finished') a.finish(); } else { if (a.playState !== 'paused') a.pause(); a.currentTime = t; } } catch (e) { /* */ }
    }
  }
  function runTimers(until) {
    let guard = 0;
    for (;;) {
      let best = null, bid = 0;
      for (const [id, x] of timers) if (x.t <= until && (!best || x.t < best.t || (x.t === best.t && x.s < best.s))) { best = x; bid = id; }
      if (!best || ++guard > 20000) break;
      if (best.t > vt) vt = best.t;
      if (best.iv) { best.t += best.iv; best.s = ++seq; } else timers.delete(bid);
      try { if (typeof best.fn === 'function') best.fn(...best.a); } catch (e) { console.error('[clock timer]', e); }
    }
    if (until > vt) vt = until;
  }
  function runRaf() { const list = [...rafs.values()]; rafs.clear(); for (const fn of list) { try { fn(vt); } catch (e) { console.error('[clock raf]', e); } } }
  const C = window.__clock = {
    get now() { return vt; }, get auto() { return auto; },
    freeze() { vt = N.now() + off; auto = false; syncAnims(); },
    advance(ms, raf = true) { nudge = 0; runTimers(vt + ms); if (raf) runRaf(); syncAnims(); return vt; },
    /** 推进 ms，期间每 step 毫秒跑一次 rAF（不截图的快进） */
    run(ms, step = 33.333) { const end = vt + ms; while (vt < end - 1e-6) { const d = Math.min(step, end - vt); runTimers(vt + d); runRaf(); } syncAnims(); return vt; },
    reseed(s) { seed = s | 0; },
    /** 把还没到点的计时器整体往后推 ms（画面照走、事件晚一点发生：拍片「停一停」用） */
    delayTimers(ms) { for (const x of timers.values()) x.t += ms; },
    pending: () => ({ timers: timers.size, rafs: rafs.size }),
  };
  const pump = () => { if (auto) { vt = N.now() + off; runTimers(vt); runRaf(); } N.raf(pump); };
  // auto 期间 base 的读数要连续：currentTime 用 cur()
  N.raf(pump);
})();
