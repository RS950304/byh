// 摇一摇与两个彩蛋（G）。设计依据：docs/第六轮设计.html §6、lab/review/round6-反应与奇观/design.md §2.4（E3 午夜钟、E4 暴风雪）。
//   - 摇一摇：拖视角时，1 秒内高速来回晃 ≥ 3 次（3 次换向，每次换向前横向速度 ≥ 1.1 px/ms、幅度 ≥ 24 px）→ 罩里扬一阵雪。
//     手机也是拖屏幕晃，不用设备摇动（iOS 要弹授权框）。
//   - 暴风雪（E4）：6 秒内摇满 3 次（就是一直在摇）→ 一圈的大雪，风绕罩子转，雪人帽子被吹歪（要 D2 给 parts.hat，没有就只下雪）。
//     一圈 = 正在放时按当前速度算 32 拍，停着时 12 秒。冷却 20 秒。
//   - 午夜钟（E3）：播放中本机时间跨过 0:00 → 远处 12 声钟（低八度的钟，很轻、偏左），雪下大一圈。
//     自测：?clock=23:59:50 把本机钟拨到那一刻，或 __v2.eggs.midnight()。
import { BUS } from '../contract.js';

export function initEggs(ctx, shell) {
  const { bus } = ctx, flags = shell.flags;
  // —— 摇一摇检测 ——
  let lastX = null, lastT = 0, dir = 0, ext = 0, peak = 0, flips = [], shakes = [], coolUntil = 0, bzCool = 0;
  function orbitStart(x, t) { lastX = x; lastT = t; dir = 0; ext = x; peak = 0; flips = []; }
  function orbitMove(x, t) {
    if (lastX == null) { orbitStart(x, t); return; }
    const dx = x - lastX, dt = Math.max(1, t - lastT);
    lastX = x; lastT = t;
    if (!dx) return;
    const d = Math.sign(dx), v = Math.abs(dx) / dt;
    if (dir && d !== dir) {                      // 换向：上一个点是拐点；这一段够快、够长才算一次
      const turn = x - dx;
      if (peak >= 1.1 && Math.abs(turn - ext) >= 24) flips.push(t);
      ext = turn; peak = 0;
    }
    peak = Math.max(peak, v);
    dir = d;
    flips = flips.filter((f) => t - f <= 1000);
    if (flips.length >= 3 && t >= coolUntil) { flips = []; coolUntil = t + 600; shake(t); }
  }
  function shake(t = performance.now()) {
    if (!flags.shake) return;
    shell.snow.shake();
    bus.emit(BUS.SHAKE, {});
    shakes = shakes.filter((s) => t - s <= 6000);
    shakes.push(t);
    if (flags.blizzard && shakes.length >= 3 && t >= bzCool) { shakes = []; bzCool = t + 20000; blizzard(); }
  }
  // —— 暴风雪 ——
  let hatT = 0;
  const hats = () => ctx.props.list().filter((p) => p.type === 'snowman').map((p) => p.g.userData.parts && p.g.userData.parts.hat).filter((h) => h && h.isObject3D);
  function lapSec() {
    const m = ctx.music;
    if (m && m.state === 'playing' && typeof m.rate === 'function') { const r = m.rate(ctx.now()); if (r > 0.1) return 32 / r; }
    return 12;
  }
  function blizzard() {
    const sec = lapSec();
    shell.snow.blizzard(sec);
    hatT = sec;
    bus.emit('egg:blizzard', { sec });
  }
  // —— 午夜钟 ——
  const qs = new URLSearchParams(location.search);
  let clockOfs = 0;
  function setClock(str) {
    if (!str || !/^\d{1,2}:\d{2}(:\d{2})?$/.test(str)) { clockOfs = 0; return; }
    const [h, m, s = 0] = str.split(':').map(Number), d = new Date(); d.setHours(h, m, s, 0); clockOfs = d.getTime() - Date.now();
  }
  setClock(qs.get('clock'));
  let lastHour = null, chimed = -Infinity;
  function midnight() {
    shell.whenAudio((audio) => {
      const t0 = audio.now() + 0.05;
      for (let k = 0; k < 12; k++) audio.trigger({ voice: 'bell', freq: 130.81, velocity: 0.34 - k * 0.006, when: t0 + k * 1.7, pan: -0.35 });
    });
    shell.snow.heavy(lapSec());
    bus.emit('egg:midnight', {});
  }
  return {
    orbitStart, orbitMove, shake, blizzard, midnight, setClock,
    update(dt) {
      if (hatT > 0) {
        hatT -= dt;
        const k = Math.max(0, Math.min(1, hatT / 1.2, (lapSec() - hatT) / 0.8));
        for (const h of hats()) { h.rotation.z = 0.38 * k; }
      }
      if (!flags.midnight) return;
      const m = ctx.music;
      const hour = new Date(Date.now() + clockOfs).getHours();
      if (m && m.state === 'playing' && lastHour === 23 && hour === 0 && performance.now() - chimed > 120000) { chimed = performance.now(); midnight(); }
      lastHour = hour;
    },
  };
}
