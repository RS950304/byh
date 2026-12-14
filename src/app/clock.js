// 全应用唯一的时钟。画面和声音都从这里取时间，保证同步。
//
// - 声音解锁前：用 performance.now()。
// - 解锁后：用音频「此刻正在出声的那一刻」的上下文时间（getOutputTimestamp，退化为 currentTime − 输出延迟），
//   并在解锁的一瞬间重新对基准，所以时间是连续的、转盘不会跳。
// - 排进声音引擎的 when = 应用时间 + audioBase；这个音真正被听到时，画面时钟恰好走到同一个应用时间。
// - setManual(t)：截图用，时间钉死在 t。

export function createClock() {
  let ctx = null;
  let perfBase = performance.now() / 1000;
  let audioBase = 0;            // 应用时间 = 音频可闻时间 − audioBase
  let manual = null;

  function audibleTime() {
    if (!ctx) return 0;
    if (ctx.getOutputTimestamp) {
      const ts = ctx.getOutputTimestamp();
      if (ts && ts.contextTime > 0 && ts.performanceTime > 0) {
        return ts.contextTime + Math.max(0, (performance.now() - ts.performanceTime) / 1000);
      }
    }
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }
  let wasRunning = false, lastT = 0;
  function liveNow() {
    const running = !!ctx && ctx.state === 'running';
    // 音频被挂起 / 恢复（切后台、来电）时换源，换源瞬间重新对基准，时间不跳
    if (running !== wasRunning) {
      if (running) audioBase = audibleTime() - lastT;
      else perfBase = performance.now() / 1000 - lastT;
      wasRunning = running;
    }
    lastT = running ? audibleTime() - audioBase : performance.now() / 1000 - perfBase;
    return lastT;
  }

  return {
    /** 应用时间（秒） */
    now() { return manual !== null ? manual : liveNow(); },
    get manual() { return manual !== null; },
    setManual(t) { manual = t; },
    /** 回到实时，从 t 接着走 */
    resume(t = manual ?? liveNow()) {
      manual = null;
      lastT = t;
      perfBase = performance.now() / 1000 - t;
      if (ctx) audioBase = audibleTime() - t;
    },
    /** 声音解锁后接上音频时钟，保持时间连续 */
    attachAudio(audioCtx) {
      if (manual === null) liveNow();
      ctx = audioCtx;
      // 下一次 liveNow 发现「换源」，会以 lastT 为基准接上
    },
    /** 应用时间 → 音频上下文时间（给 trigger 的 when） */
    toAudio(t) { return t + audioBase; },
    get hasAudio() { return !!ctx && ctx.state === 'running'; },
  };
}
