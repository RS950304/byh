// 声音模块对外接口。用法见 docs/audio-api.md
import { createEngine, mtof, noteFreq, A4 } from './engine.js';
import { VOICE_NAMES, VOICE_ALIAS, MOD_NAMES, FX_NAMES } from './voices.js';

export { mtof, noteFreq, A4, VOICE_NAMES, VOICE_ALIAS, MOD_NAMES, FX_NAMES, createEngine };

// —— iPhone 静音键（P2 启动线）——
// iOS 上 Web Audio 默认走「环境音」通道，侧面静音键一开就没声；<audio> 元素走「播放」通道，不受静音键管。两种办法：
//   1 Safari 16.4+ / iOS 17+：navigator.audioSession.type = 'playback'（标准做法，W3C Audio Session）；
//   2 更旧的 iOS：在手势里播一个循环的静音 <audio>，整页的音频会话被切到「播放」，Web Audio 跟着能出声（unmute-ios-audio 的做法）。
//      切到后台时暂停它，回来再接着播（不然锁屏「正在播放」里会一直挂着）。
// 都不保证（尤其微信内置浏览器），所以 api.session 报告用了哪一种，壳据此决定要不要提示「关掉静音键试试」。
export const IS_IOS = typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
// 0.1 秒 8 kHz 8 位单声道静音 WAV
function silentWav() {
  const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  b.fill(128, 44);
  let bin = ''; for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  return 'data:audio/wav;base64,' + btoa(bin);
}
let unmuteEl = null;
/** 必须在手势里同步调用。返回 'playback'（会话 API）| 'element'（静音 audio 兜底）| 'none' */
function iosUnmute() {
  try { if (navigator.audioSession) { navigator.audioSession.type = 'playback'; if (navigator.audioSession.type === 'playback') return 'playback'; } } catch (e) { /* 没有就走兜底 */ }
  if (!IS_IOS) return 'none';
  try {
    if (!unmuteEl) {
      unmuteEl = document.createElement('audio');
      unmuteEl.setAttribute('x-webkit-airplay', 'deny');
      unmuteEl.preload = 'auto'; unmuteEl.loop = true; unmuteEl.src = silentWav();
      document.addEventListener('visibilitychange', () => { if (document.hidden) unmuteEl.pause(); else unmuteEl.play().catch(() => {}); });
    }
    const pr = unmuteEl.play(); if (pr && pr.catch) pr.catch(() => {});
    return 'element';
  } catch (e) { return 'none'; }
}

// 不立刻创建音频上下文；第一次 unlock()（必须在用户手势里调用）时才建
export function createAudio(options = {}) {
  let ctx = null;
  let eng = null;
  let volume = options.volume ?? 0.8;
  let hiddenSuspended = false;
  let warmWanted = false;
  let session = '';

  function build(c) {
    ctx = c;
    eng = createEngine(ctx, { ...options, volume });
    if (warmWanted) eng.setWarmReverb(true);
  }

  function hookLifecycle() {
    if (typeof document === 'undefined') return;
    // 切到后台就挂起（省电），回来再恢复
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) {
        if (ctx.state === 'running') { hiddenSuspended = true; ctx.suspend().catch(() => {}); }
      } else if (hiddenSuspended) {
        hiddenSuspended = false;
        ctx.resume().catch(() => {});
      }
    });
    // iOS 来电等会把上下文打断成 interrupted/suspended：下一次触摸时顺手恢复
    const kick = () => { if (ctx && ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {}); };
    document.addEventListener('pointerdown', kick, { passive: true });
    document.addEventListener('touchend', kick, { passive: true });
  }

  const api = {
    // 在点击/触摸的处理函数里调用。返回 true 表示声音已开
    async unlock() {
      if (!session) session = iosUnmute();               // 静音键：要在建上下文之前、手势里同步做
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        let c;
        try { c = new AC({ latencyHint: 'interactive' }); } catch (e) { c = new AC(); }
        build(c);
        hookLifecycle();
      }
      // iOS 旧版本需要在手势里真的播一个声音才算解锁：播一个 1 帧的静音
      try {
        const b = ctx.createBuffer(1, 1, ctx.sampleRate);
        const s = ctx.createBufferSource();
        s.buffer = b; s.connect(ctx.destination); s.start(0);
      } catch (e) { /* 忽略 */ }
      if (ctx.state !== 'running') { try { await ctx.resume(); } catch (e) { /* 忽略 */ } }
      return ctx.state === 'running';
    },
    get unlocked() { return !!ctx && ctx.state === 'running'; },
    /** iPhone 静音键的对策：'playback' = 会话 API（静音键不管用了，放心）| 'element' = 静音 audio 兜底（多半行，不保证）| 'none' = 不是 iOS 或都不行 */
    get session() { return session; },
    get context() { return ctx; },
    get engine() { return eng; },

    // { voice, freq, mods, velocity, when, pan }；未解锁时静默忽略
    trigger(ev) { if (eng) eng.trigger(ev); },
    // 'place' | 'react' | 'wonder' | 'ratchet' | 'lid' | 'treeChime' | 'glissUp'
    fx(name, o) { if (eng) eng.fx(name, o); },
    setMasterVolume(x) { volume = x; if (eng) eng.setMasterVolume(x); },
    setWarmReverb(on) { warmWanted = !!on; if (eng) eng.setWarmReverb(!!on); },
    now() { return ctx ? ctx.currentTime : 0; },
    // 返回句柄 { stop, setEvents, setStepSeconds, step, nextTime, onStep }；未解锁时返回 null
    scheduleLoop(eventsPerStep, stepSeconds, startAt, o) {
      if (!eng) return null;
      return eng.scheduleLoop(eventsPerStep, stepSeconds, startAt, o);
    },
    setBeat(seconds) { if (eng) eng.beat = seconds; },
    activeVoices() { return eng ? eng.activeVoices() : 0; },
    stats() { return eng ? eng.stats() : null; },
  };
  return api;
}
