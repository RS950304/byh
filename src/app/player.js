// 播放头：按应用时钟算「现在转到第几拍」，并把每一拍的事件同时交给声音（带前瞻）和画面（到点才发）。
// 声音与画面用同一套拍时刻 beatTime(n)，声音的 when = clock.toAudio(beatTime(n))，画面在 clock.now() 走过 beatTime(n) 的那一帧发，
// 而 clock.now() 解锁后就是「此刻正在出声的音频时刻」，所以两者落在同一个时钟上。
//
// 停：已经排进声音引擎的拍（最多前瞻 0.3 秒）照常走完，之后 0.4 秒减速停住（滑过的不到一拍，不会再碰到下一拍）。
// 走：0.5 秒加速到正常转速，从停住的那一拍续上。加速段里的拍时刻按同一条曲线反算，声画仍然对齐。
import { STEPS } from '../core/grid.js';
import { toTrigger, beatExtras } from './sound-adapter.js';

const LOOKAHEAD = 0.3;     // 声音往前排 0.3 秒
const MAX_CATCHUP = 1.0;   // 画面落后超过 1 秒（切后台回来）就跳过，不补发一堆
const STOP_D = 0.4;        // 减速时长（滑行距离 = 一半；须小于 LOOKAHEAD）
const START_D = 0.5;       // 加速时长

export function createPlayer({ clock, audio, onVisual, onBeat = () => {}, onFarBeat = () => {}, panOf = () => 0 }) {
  let plan = null;
  let beatSec = 12 / 32;
  let playing = true;
  let anchorT = 0, anchorBeat = 0;     // 匀速段：beatPos(T) = anchorBeat + (T − anchorT) / beatSec
  let ramp = null;                      // 加速段 { t0, b0 }：t0 起 START_D 秒
  let glide = null;                     // 停：{ tS, bS }：tS 之前匀速，之后 STOP_D 秒减速
  let stopBeat = 0;                     // 停住的位置
  let startBeat = 0;                    // 从这一拍起算「第一次播放」，经线延迟到下一圈的事件在这之前不响
  let nextAudio = 0, nextVisual = 0;
  let muted = false;
  const echoes = [];                    // 画面上的回声：[{ t, ev, strength }]

  const linear = (T) => anchorBeat + (T - anchorT) / beatSec;
  function beatPos(T) {
    if (playing) {
      if (ramp && T < ramp.t0 + START_D) { const u = Math.max(0, T - ramp.t0); return ramp.b0 + (u * u) / (2 * START_D * beatSec); }
      return linear(T);
    }
    if (glide) {
      if (T < glide.tS) return linear(T);
      const u = Math.min(STOP_D, T - glide.tS);
      return glide.bS + (u - (u * u) / (2 * STOP_D)) / beatSec;
    }
    return stopBeat;
  }
  function beatTime(n) {
    if (playing && ramp) {
      const x = (n - ramp.b0) * beatSec;
      if (x < START_D / 2) return ramp.t0 + Math.sqrt(2 * START_D * Math.max(0, x));
    }
    return anchorT + (n - anchorBeat) * beatSec;
  }
  /** 停稳：把滑行折成固定位置 */
  function freeze(T) { if (!playing && glide) { stopBeat = beatPos(T); glide = null; } }
  const eventsAt = (n) => {
    if (!plan) return [];
    const step = ((n % STEPS) + STEPS) % STEPS;
    return plan.byBeat[step].filter((e) => n - e.delay >= startBeat);
  };

  function scheduleAudio(n) {
    if (!audio.unlocked || muted) return;
    const when = clock.toAudio(beatTime(n));
    for (const e of eventsAt(n)) audio.trigger({ ...toTrigger(e, beatSec, { pan: panOf(e, n) }), when });
    for (const x of beatExtras(plan, ((n % STEPS) + STEPS) % STEPS, beatSec)) {
      if (x.kind === 'fx') audio.fx(x.name, { ...x.opts, when });
      else audio.trigger({ ...x.ev, when });
    }
  }

  function fireVisual(n, T) {
    const evs = eventsAt(n);
    onBeat(n);
    if (evs.length) onVisual(evs, n, beatSec);
    for (const e of evs) {
      if (e.mods.echo) for (let k = 1; k <= e.mods.echo.count; k++) echoes.push({ t: beatTime(n) + k * e.mods.echo.interval * beatSec, e, s: 0.5 ** k });
    }
  }

  const api = {
    get beatSec() { return beatSec; },
    get playing() { return playing; },
    /** 停住了（不在走，也不在减速） */
    get still() { return !playing && (!glide || clock.now() >= glide.tS + STOP_D); },
    get plan() { return plan; },
    setPlan(p) {
      const T = clock.now();
      const pos = beatPos(T);
      plan = p;
      if (p.beatSeconds !== beatSec) {
        if (playing) { anchorBeat = pos; anchorT = T; ramp = null; } else { stopBeat = pos; glide = null; }
        beatSec = p.beatSeconds; audio.setBeat?.(beatSec);
      }
    },
    /** 当前转盘位置（拍，可为小数） */
    beat(T = clock.now()) { return beatPos(T); },
    /** core 约定的 rotation.y：−2π × 拍 / 32 */
    spin(T = clock.now()) { return (-2 * Math.PI * beatPos(T)) / STEPS; },
    beatTime,
    play({ instant = false } = {}) {
      if (playing) return;
      const T = clock.now();
      const b = beatPos(T);
      playing = true; glide = null;
      if (instant) { ramp = null; anchorT = T; anchorBeat = b; } else { ramp = { t0: T, b0: b }; anchorT = T + START_D / 2; anchorBeat = b; }
      startBeat = Math.ceil(b - 1e-6);
      nextAudio = nextVisual = startBeat;
    },
    stop({ instant = false } = {}) {
      if (!playing) return;
      const T = clock.now();
      const pos = beatPos(T);
      if (instant || (ramp && T < ramp.t0 + START_D)) { playing = false; glide = null; stopBeat = pos; ramp = null; return; }
      const last = nextAudio - 1;                       // 最后一个已经排进声音的拍
      const tS = Math.max(T, anchorT + (last - anchorBeat) * beatSec);
      glide = { tS, bS: linear(tS) };
      playing = false; ramp = null;
    },
    /** 停住时用手转动转盘：d 拍（可为负） */
    nudge(d) {
      if (playing) return;
      freeze(clock.now());
      stopBeat += d;
    },
    setMuted(m) { muted = m; },
    /** 声音刚解锁：从下一拍开始排 */
    audioReady() { if (playing) nextAudio = Math.ceil(beatPos(clock.now()) - 1e-6); },
    /**
     * 截图用：把时间对齐到 T，并按时间顺序回放此前的画面事件（让弹跳、草波处在该处的相位）。
     * window 秒内的拍事件与回声照常发；再往前到 far 秒只发 onFarBeat（奇观：流星全程约 2.6 秒）
     */
    seek(T, replay, window = 1.2, far = 4) {
      anchorT = 0; anchorBeat = 0; playing = true; startBeat = -1e9; ramp = glide = null;
      echoes.length = 0;
      const to = Math.floor(beatPos(T));
      const list = [];
      for (let n = Math.ceil(beatPos(T - far)); n <= to; n++) {
        const tb = beatTime(n), near = tb > T - window;
        list.push({ t: tb, fire: near ? () => { onBeat(n); const evs = eventsAt(n); if (evs.length) onVisual(evs, n, beatSec); } : () => onFarBeat(n) });
        for (const e of eventsAt(n)) if (e.mods.echo) for (let k = 1; k <= e.mods.echo.count; k++) {
          const t = tb + k * e.mods.echo.interval * beatSec, st = 0.5 ** k;
          if (t > T) echoes.push({ t, e, s: st }); else if (t > T - window) list.push({ t, fire: () => onVisual([e], null, beatSec, st) });
        }
      }
      list.sort((a, b) => a.t - b.t);
      for (const x of list) replay(x.t, x.fire);
      nextAudio = nextVisual = to + 1;
    },
    /** 每帧和定时器里都调；返回无 */
    pump() {
      if (!plan || !playing) return;
      const T = clock.now();
      // 声音：排到 T + 前瞻
      if (beatTime(nextAudio) < T - 0.1) nextAudio = Math.ceil(beatPos(T));
      while (beatTime(nextAudio) < T + LOOKAHEAD) { scheduleAudio(nextAudio); nextAudio++; }
    },
    /** 画面：在 rAF 里调，发出所有已经到点的拍 */
    pumpVisual() {
      if (!plan) return;
      const T = clock.now();
      if (playing) {
        if (beatTime(nextVisual) < T - MAX_CATCHUP) nextVisual = Math.ceil(beatPos(T));
        while (beatTime(nextVisual) <= T) { fireVisual(nextVisual, T); nextVisual++; }
      } else if (glide) {
        // 正在停：只把声音已经排出去的那几拍在画面上走完
        while (nextVisual < nextAudio && nextVisual <= glide.bS + 1e-6 && beatTime(nextVisual) <= T) { fireVisual(nextVisual, T); nextVisual++; }
        if (T >= glide.tS + STOP_D) freeze(T);
      }
      for (let i = echoes.length - 1; i >= 0; i--) {
        if (echoes[i].t <= T) { const x = echoes.splice(i, 1)[0]; if (x.t > T - MAX_CATCHUP) onVisual([x.e], null, beatSec, x.s); }
      }
    },
    /** 重新对齐（载入新盒子时）：从现在这一拍算「第一次播放」 */
    restart() {
      const T = clock.now();
      startBeat = Math.ceil(beatPos(T));
      nextAudio = nextVisual = startBeat;
    },
    /** 跳到第 b 拍，播放状态不变 */
    seekBeat(b) {
      const T = clock.now();
      ramp = glide = null;
      anchorBeat = b; anchorT = T; stopBeat = b; startBeat = Math.ceil(b - 1e-6);
      echoes.length = 0;
      nextAudio = nextVisual = startBeat;
    },
  };
  return api;
}
