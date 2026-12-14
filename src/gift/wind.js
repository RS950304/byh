// 拧发条的手势：在钥匙周围按住画圈（顺、逆都行）、按住不动、或者一下一下地点。三种可以混着来，进度只进不退（棘轮）。
// 进度 1 = 转满一圈；松手时满了就放开，没满就停在原处等下一次。点一下 = 钥匙抖一下、自己转半圈、进度加三分之一多，点三下也能开。
const TAU = Math.PI * 2;
const CLICKS = 12;                  // 一圈 12 声，每 30 度一声
const HOLD_WAIT = 0.15;             // 按住不动多久开始自己上紧
const CIRCLE_WAIT = 0.6;            // 正在画圈的人停一下，不抢着自己上
const HOLD_SECONDS = 1.3;           // 再过多久上满（合计约 1.5 秒）
const TAP_SECONDS = 0.28;           // 比这短、没怎么动 = 点一下
const TAP_GAIN = 0.34, TAP_RUN = 0.42;   // 点一下涨多少、钥匙用多久自己转完半圈
const TURN_NEEDED = TAU * 0.94;     // 差一点也算一圈

export function createWinder({ el, center, onPress, onGrip, onTap, onClick, onRelease }) {
  let on = false, pid = null, last = null, sum = 0, base = 0, hold = 0, best = 0;
  let still = 0, pressed = 0, clicks = 0, enabled = false, keyAngle = 0, turned = 0, jolt = 0, gripped = false, shakeT = 9;
  const taps = [];                  // 正在自己转的：{ t, dir }
  let tapBase = 0;

  const angleAt = (e) => {
    const c = center();
    const dx = e.clientX - c.x, dy = e.clientY - c.y;
    return Math.hypot(dx, dy) < 16 ? null : Math.atan2(dy, dx);      // 正中间角度不稳，当长按
  };
  function wound() { return Math.min(1, best); }
  function bump() {
    const p = Math.min(1, base + tapBase + Math.abs(sum) / TURN_NEEDED + hold);
    if (p > best) best = p;
    while (clicks < Math.floor(best * CLICKS + 1e-6)) { clicks++; jolt = 1; onClick && onClick(clicks, clicks >= CLICKS); }
  }
  function down(e) {
    if (!enabled || on) return;
    on = true; pid = e.pointerId; last = e.clientX === undefined ? null : angleAt(e);
    base = best; tapBase = 0; sum = 0; hold = 0; still = 0; pressed = 0; turned = 0; gripped = false;
    if (pid !== undefined && el.setPointerCapture) { try { el.setPointerCapture(pid); } catch (err) { /* 合成事件没有真指针 */ } }
    onPress && onPress();
    e.preventDefault && e.preventDefault();
  }
  function move(e) {
    if (!on || e.pointerId !== pid) return;
    const a = angleAt(e);
    if (a !== null && last !== null) {
      let d = a - last;
      if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
      if (Math.abs(d) < 1.2) {
        sum += d; turned += Math.abs(d);
        keyAngle -= d;               // 屏幕顺时针 = 从外面看钥匙顺时针
        if (Math.abs(d) > 0.01) still = 0;
      }
    }
    if (a !== null) last = a;
    bump();
    e.preventDefault && e.preventDefault();
  }
  function up(e) {
    if (!on || (e && e.pointerId !== undefined && e.pointerId !== pid)) return;
    on = false; pid = null;
    if (pressed < TAP_SECONDS && turned < 0.35 && best < 1) {
      // 点一下：松手之后钥匙自己走，走完再看满没满
      taps.push({ t: 0, dir: sum < -0.2 ? -1 : 1 });
      shakeT = 0;
      onTap && onTap(e);
      return;
    }
    onRelease && onRelease(best >= 1, e);
  }
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });   // 微信里长按不出菜单
  el.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) down({ preventDefault: () => e.preventDefault() }); });
  el.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(null); });

  return {
    enable(v) { enabled = v; if (!v) { on = false; } },
    reset() { on = false; sum = base = hold = best = tapBase = 0; clicks = 0; taps.length = 0; shakeT = 9; },
    /** 每帧：按住不动就自己上紧；点过的那几下接着转完 */
    update(dt) {
      jolt *= Math.exp(-dt * 14);
      shakeT += dt;
      for (let i = taps.length - 1; i >= 0; i--) {
        const tp = taps[i], ease = (x) => 1 - (1 - x) ** 3;
        const x0 = Math.min(1, tp.t / TAP_RUN); tp.t += dt; const x1 = Math.min(1, tp.t / TAP_RUN);
        const de = ease(x1) - ease(x0);
        keyAngle -= de * Math.PI * tp.dir;
        tapBase += de * TAP_GAIN;
        bump();
        if (x1 >= 1) { taps.splice(i, 1); if (!on && !taps.length && best >= 1) { onRelease && onRelease(true, null); return; } }
      }
      if (!on) return;
      pressed += dt; still += dt;
      if (!gripped && (pressed > TAP_SECONDS || turned > 0.35)) { gripped = true; onGrip && onGrip(); }
      if (still > (turned > 0.35 ? CIRCLE_WAIT : HOLD_WAIT) && best < 1) {
        hold += dt / HOLD_SECONDS;
        keyAngle -= (dt / HOLD_SECONDS) * TAU * (sum < -0.2 ? -1 : 1);
        bump();
      }
    },
    get pressing() { return on; },
    get progress() { return wound(); },
    /** 钥匙角度（棘轮每响一下回弹约 2 度；点一下另抖约 9 度） */
    get keyAngle() { return keyAngle + jolt * 0.035 + 0.16 * Math.sin(shakeT * 46) * Math.exp(-shakeT * 9); },
    /** 点一下之后还在自己转 */
    get running() { return taps.length > 0; },
    /** 上紧的方向：+1 屏幕顺时针 */
    get direction() { return sum < -0.2 ? -1 : 1; },
    get turned() { return turned; },
  };
}
