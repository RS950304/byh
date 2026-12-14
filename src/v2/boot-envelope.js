// [p21·加载] 收礼页：信封先出，3D 在后面建。
//
// 以前收礼人要在加载屏（礼盒图标 + 进度条）前等完整个场景（电脑约 15 秒、手机约 30 秒），盒子揭开半秒后信封才淡入。
// 现在模块一执行（电脑约 0.2 秒、手机约 3 秒；这时链接已经解出来了）就在加载屏上放出那只封着的信封：同一份 DOM（ritual 的 envelopeDom）、
// 同一枚蜡封（sigil.js，按落款 + 图章画）、同一句「阿树给你封了一只八音盒」。3D 照旧在后面建、编译。
// 揭开那一刻（boot.onRevealStart，首帧已经画在下面）：ritual 在桌上的终点直接建好它那只信封（不淡入），这边把它从加载屏上的位置、大小
// 一路滑过去、转到桌上的角度（FLIP），加载屏同时淡掉——信封从头到尾是同一个样子、一直在画面上，没有闪、没有跳。
// 落款、图章、信的有无都和 ritual.mountReceive 的判断一致；信是空的（没写信）就不出，加载屏照旧。
//
// [p24·加载] 收礼先拆信（用户 12-09 拍板）：信封在加载屏上就能点开读信，读信时后台继续建盒子。
//   · 信封出来后下面一行「轻点封蜡，拆开」，蜡封一亮一暗（和桌上那只一样）。点了：蜡裂成两半落下、封口掀开、信从信封里升起来、放大到正中读
//     （和 ritual.unseal 同一套动作和时长；盒子还没出来，信就放在正中，不躲球）。读信期间加载屏的字和进度条淡下去。
//   · 读完点一下信纸：信纸落回信封、封口合上，信封回到加载屏原来的位置，「八音盒」那几行和进度条淡回来——盒子还没好就是这个样子等着（不闪、不跳）。
//   · 盒子好了才揭开（读信、收信的动画进行中时壳会等它做完：settled()）。揭开时这只「拆过的」信封照旧一路滑到桌上信封的位置，
//     在那里化成读完后的信笺（receive.js 的 #letter）——和在桌上拆、读、收起之后的画面一样：信笺、钥匙邀请、守盒人、运镜、亲手痕迹照常。
//   · 还没点就揭开了：和以前一样滑到桌上，在桌上拆。揭开开始的那一刻起加载屏上的信封不再接受点击（settled() 里锁住）。
//   · 加载屏上拆信是没有声音的（声音模块还没建好）；桌上那只拆的时候照旧有。
import { ritualCss, envelopeDom, recvEnvW, isWide, readSheetDom } from './ritual/index.js';
import { sealSpec, drawSeal, loadSealArt, crackClip } from './ritual/sigil.js';
import { art, ART } from './ui/dock.js';
import { onRevealStart, mark } from './boot.js';

const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const CSS = `
.bt-read { position: fixed; inset: 0; z-index: 52; pointer-events: none; perspective: 1400px; }
.bt-read > * { position: absolute; left: 0; top: 0; transform-origin: 50% 50%; will-change: transform, opacity; }
.bt-read > .rt-env { perspective: 900px; will-change: auto; }
.bt-tap { font-size: 13px; letter-spacing: .16em; color: var(--cream, #efe3c8); opacity: 0; transition: opacity .6s ease; min-height: 1.3em; margin-top: -4px; }
.bt-tap.on { opacity: .92; }
.bt-env.tap { cursor: pointer; -webkit-tap-highlight-color: transparent; }
#boot.folded .bt-tap { display: none; }
`;

/**
 * @param {{ letter: { to?, text?, from? } | null, seal: object | null }} o  链接解出来的信、图章（codec3 的 box.letter / box.seal）
 * @returns {{ ready: Promise, settled(): Promise, take(cb): boolean, readonly phase: string, readonly opened: boolean } | null}
 *   take(cb)：ritual.gate 调，cb(opened) 在终点建好信封并返回 ritual 的 E（{ box, G, who, cap, shadow, afterSlide? }）
 */
export function earlyEnvelope({ letter, seal }) {
  const boot = document.getElementById('boot'), card = boot && boot.querySelector('.bt-card');
  if (!card || boot.classList.contains('failed') || !letter || !(letter.text || letter.to || letter.from)) return null;
  ritualCss();
  { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); }
  // 信纸纹理（dock 也会取同一张，浏览器里只下一次）：到了再出信封，免得先出一只没纹理的再变
  art(ART.paper).then((u) => { if (u) document.documentElement.style.setProperty('--paper-tex', `url("${u}")`); });
  const from = String(letter.from || '').trim();
  const sig = sealSpec(from, seal || null);
  const W = isWide() ? 280 : recvEnvW();               // 和 ritual.recvLayout 的宽一样：滑到桌上时只平移、转角，不缩放
  const D = envelopeDom(W);
  const wrap = document.createElement('div');
  wrap.className = 'bt-env';
  Object.assign(wrap.style, { width: `${W}px`, height: `${D.H}px` });
  Object.assign(D.box.style, { position: 'absolute', left: '0', top: '0', perspective: '900px' });
  wrap.appendChild(D.box);
  const draw = () => { const g = D.wax.getContext('2d'); g.clearRect(0, 0, D.wax.width, D.wax.height); drawSeal(g, D.wax.width / 2, D.wax.height / 2, D.wax.width / 3.45, sig, { press: 1 }); };   // 同 ritual 的 waxDraw
  draw(); loadSealArt().then(() => { if (phase === 'sealed' || phase === 'locked') draw(); });
  const tapCap = document.createElement('div'); tapCap.className = 'bt-tap'; tapCap.textContent = '轻点封蜡，拆开';   // 同桌上那只的提示
  // 纸纹、蜡池图（webp 共约 0.17 MB，v2.html 的内联脚本已经和 JS 一起在下）到了再换上信封、淡入，免得先出一只程序画的蜡再换；最多等 1.2 秒
  const shown = Promise.race([Promise.all([art(ART.paper), loadSealArt()]), new Promise((r) => setTimeout(r, 1200))]).then(() => {
    if (!boot.isConnected || boot.classList.contains('failed')) return;
    const title = card.querySelector('.bt-title');
    card.insertBefore(wrap, title);
    title.textContent = `${from || '有人'}给你封了一只八音盒`;   // 同 ritual 收礼首屏那一行
    title.after(tapCap);
    boot.classList.add('env');                         // 礼盒图标换成信封
    void wrap.offsetWidth; wrap.classList.add('on');   // 先按透明排进去，再淡入
    mark('envShown');
  });
  // 主线程接下来要整段整段地忙（建上下文、建场景）：等「淡入」这一帧交出去再让壳往下走（淡入本身在合成线程上跑，主线程忙它也照走）
  //   [p21·加载 第二轮] 要等淡入走完、整只信封交到屏幕上：接下来建 WebGL 上下文时 GPU 进程忙着初始化，合成器也交不出帧，
  //   只等一帧的话画面上停在「刚开始淡入、几乎透明」那一帧，信封要到上下文建完才看得见（电脑实测晚了 3 秒）
  const ready = shown.then(() => new Promise((r) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { mark('envReady'); r(); }, 0))), 520)));

  // —— [p24·加载] 加载屏上拆信 ——
  // phase：sealed（能点）| opening | reading | closing | folded（读完收好，等盒子）| locked（揭开开始，不再能点）| handed
  let phase = 'sealed', layer = null, sheet = null, hint = null, breath = null, waiters = [];
  const anim = (e, kf, ms, ease = 'cubic-bezier(.3,.7,.2,1)', fill = 'forwards') => e.animate(kf, { duration: REDUCED ? Math.min(ms, 120) : ms, easing: ease, fill }).finished.catch(() => {});
  const flush = () => { if (phase === 'sealed' || phase === 'folded') { const w = waiters; waiters = []; for (const f of w) f(); } };
  ready.then(() => {
    if (phase !== 'sealed' || !boot.isConnected || boot.classList.contains('failed')) return;
    wrap.classList.add('tap'); tapCap.classList.add('on');
    breath = D.wax.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.2) drop-shadow(0 0 10px rgba(255,200,110,.55))' }, { filter: 'brightness(1)' }], { duration: 2600, iterations: Infinity });   // 同桌上那只的呼吸
    mark('envTap');
  });
  wrap.addEventListener('click', (e) => { e.stopPropagation(); if (phase === 'sealed' && wrap.classList.contains('tap')) { if (window.__boot && window.__boot.marks) window.__boot.marks.envTapIn = Math.round(e.timeStamp); open(); } });   // envTapIn = 手指按下的时刻（和 envOpened 之差 = 主线程忙着、点击晚了多久才被处理）
  // 加载失败（boot.fail）：读信层一起拿掉，退路页照旧
  new MutationObserver(() => { if (boot.classList.contains('failed') && layer) { layer.remove(); layer = null; } }).observe(boot, { attributes: true, attributeFilter: ['class'] });

  const readW = () => Math.min(480, innerWidth - 32);
  const readPos = (Wr, h) => ({ x: (innerWidth - Wr) / 2, y: Math.max(14, Math.min(innerHeight * 0.12, innerHeight - h - 90)) });   // 同 ritual.readPos 的「放不下时回到正中」那一档
  /** 信封从卡片里挪到读信层（同一屏幕位置，看不出来）：信纸要夹在后片和前袋之间升起来，得和它们在同一个层叠上下文里 */
  function liftEnvelope() {
    const r = wrap.getBoundingClientRect();
    if (!layer) { layer = document.createElement('div'); layer.className = 'bt-read'; document.body.appendChild(layer); }
    Object.assign(D.box.style, { left: `${r.left}px`, top: `${r.top}px` });
    layer.appendChild(D.box);
    return r;
  }
  function dropEnvelope() {
    Object.assign(D.box.style, { left: '0', top: '0' });
    wrap.appendChild(D.box);
  }
  // [p24·加载] 拆信、收信两段动画一次全排好（WAAPI，带 delay，只动 transform / opacity → 在合成线程上走）：
  //   这时主线程在建盒子（手机 4× 降速下单段可达 0.5–1 秒），不能像桌上那只一样「等上一段放完再起下一段」，否则每一段都要等主线程空下来，
  //   2 秒的拆信会被拖成十几秒。层级（z-index）的切换也写成关键帧（主线程忙时可能晚一点生效，只影响信纸压不压着信封前袋那一下）。
  //   时长、缓动、位置和 ritual.unseal / putAway 一样。动画放完之后才需要的 JS（换状态、挪回卡片）用 setTimeout，晚一点执行画面也不变（fill: forwards 停在终态）。
  const T = (ms) => (REDUCED ? Math.min(ms, 120) : ms);
  const play = (e, kf, ms, { delay = 0, ease = 'cubic-bezier(.3,.7,.2,1)', fill = 'forwards' } = {}) => e.animate(kf, { duration: T(ms), delay: T(delay), easing: ease, fill });
  /** 离散地换层级：at 毫秒之前 a、之后 b（fill: forwards；at 之前若 fill 有 backwards 则一直是 a） */
  const zAt = (e, a, b, at, fill = 'both') => e.animate([{ zIndex: a }, { zIndex: a, offset: 0.999 }, { zIndex: b }], { duration: Math.max(1, T(at)), fill });
  let readAt = 0, sheetH = 0;
  function open() {
    phase = 'opening'; mark('envOpened');
    wrap.classList.remove('tap'); tapCap.classList.remove('on');
    if (breath) { breath.cancel(); breath = null; }
    const r = liftEnvelope();
    boot.classList.add('reading');
    play(card, [{ opacity: 1 }, { opacity: 0 }], 500, { ease: 'ease' });   // 加载屏的字、进度条淡下去（读信时）
    // 1 蜡裂开：一分为二往两边落（同 ritual.unseal）
    const half = (dir) => { const c = document.createElement('canvas'); c.className = 'rt-crumb'; c.width = D.wax.width; c.height = D.wax.height; const g = c.getContext('2d'); g.save(); crackClip(g, c.width, dir); g.drawImage(D.wax, 0, 0); g.restore(); c.style.width = c.style.height = `${D.px}px`; c.style.zIndex = 6; c.style.left = `${D.wx}px`; c.style.top = `${D.wy}px`; D.box.appendChild(c); return c; };
    const hl = half(-1), hr = half(1);
    D.wax.style.visibility = 'hidden';
    play(hl, [{ transform: 'none', opacity: 1 }, { transform: 'translate(-26px, 70px) rotate(-38deg)', opacity: 0 }], 820, { ease: 'cubic-bezier(.4,0,.8,.6)' });
    play(hr, [{ transform: 'none', opacity: 1 }, { transform: 'translate(30px, 64px) rotate(42deg)', opacity: 0 }], 820, { ease: 'cubic-bezier(.4,0,.8,.6)' });
    // 2 封口掀开（380 起：先 220 ms 掀到竖直、这时退到信纸后面，再 260 ms 翻过去）
    const F1 = 380, F2 = F1 + 220, F3 = F2 + 260;
    play(D.flap, [{ transform: 'rotateX(0deg)', easing: 'ease-in' }, { transform: 'rotateX(90deg)', offset: 220 / 480, easing: 'ease-out' }, { transform: 'rotateX(180deg)' }], 480, { delay: F1, ease: 'linear' });
    zAt(D.flap, 4, 0, F2);
    // 3 信从信封里升起来（F3 起 520 ms），再放大到正中读（640 ms），信封同时往下淡出
    const Wr = readW();
    sheet = readSheetDom(letter, sig);
    Object.assign(sheet.style, { width: `${Wr}px`, zIndex: 2, visibility: 'hidden' });
    layer.appendChild(sheet);
    const h = sheet.offsetHeight, sc = (W * 0.86) / Wr; sheetH = h;
    const x0 = r.left + W / 2 - Wr / 2, y0 = r.top + D.H * 0.6 - h / 2, y1 = r.top - h * sc * 0.55;
    const p = readPos(Wr, h);
    sheet.style.visibility = '';
    const R1 = F3, R2 = R1 + 520, R3 = R2 + 640;
    play(sheet, [{ opacity: 0 }, { opacity: 0, offset: 0.999 }, { opacity: 1 }], R1 || 1, { ease: 'linear', fill: 'both' });   // 掀开之前看不见（同原来的 visibility: hidden）
    play(sheet, [{ transform: `translate(${x0}px, ${y0}px) scale(${sc})`, easing: 'cubic-bezier(.3,.6,.4,1)' }, { transform: `translate(${x0}px, ${y1}px) scale(${sc})`, offset: 520 / 1160, easing: 'cubic-bezier(.25,.8,.3,1)' }, { transform: `translate(${p.x}px, ${p.y}px) scale(1)` }], 1160, { delay: R1, ease: 'linear', fill: 'both' });
    zAt(sheet, 2, 7, R2);
    play(D.box, [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 50px' }], 500, { delay: R2 });
    hint = document.createElement('div'); hint.className = 'rt-cap';
    const plate = document.createElement('span'); plate.className = 'rt-plate'; plate.textContent = '读完点一下信纸，收起来';
    hint.appendChild(plate);
    Object.assign(hint.style, { zIndex: 7, width: '260px', transform: `translate(${p.x + Wr / 2 - 130}px, ${p.y + h + 14}px)` });
    layer.appendChild(hint);
    play(hint, [{ opacity: 0 }, { opacity: 1 }], 700, { delay: R3, fill: 'both' });
    readAt = performance.now() + T(R3);
    setTimeout(() => { hl.remove(); hr.remove(); if (phase === 'opening') phase = 'reading'; }, T(R3));
    sheet.addEventListener('click', (e) => {
      e.stopPropagation();
      if (phase === 'opening' && performance.now() >= readAt) phase = 'reading';   // 主线程忙、setTimeout 还没轮到：动画已经放完就算读信了
      if (phase === 'reading') putAway();
    });
  }
  /** 读完：信纸落回信封、封口合上，信封回到卡片上原来的位置；盒子没好就这样等着 */
  function putAway() {
    phase = 'closing';
    const r = wrap.getBoundingClientRect();            // 卡片没动过（信封挪走时留着同样大小的占位）
    Object.assign(D.box.style, { left: `${r.left}px`, top: `${r.top}px` });
    const hn = hint; hint = null;
    play(hn, [{ opacity: 1 }, { opacity: 0 }], 300);
    const Wr = sheet.offsetWidth, h = sheetH || sheet.offsetHeight, sc = (W * 0.86) / Wr;
    const cs = getComputedStyle(sheet).transform, tr = cs && cs !== 'none' ? cs : sheet.style.transform;
    for (const an of sheet.getAnimations()) an.cancel();
    sheet.style.transform = tr; sheet.style.zIndex = 7; sheet.style.opacity = 1;
    const xs = r.left + W / 2 - Wr / 2, ya = r.top - h * sc * 0.55, yb = r.top + D.H * 0.6 - h / 2;
    play(D.box, [{ opacity: 0, translate: '0 50px' }, { opacity: 1, translate: '0 0' }], 520);
    // 信纸：缩回信封上方（560 ms）→ 退到前袋后面、落进去（460 ms）→ 不见；封口合上（420 ms）；之后卡片（字、进度条）淡回来
    const S1 = 560, S2 = S1 + 460, F = S2 + 420;
    play(sheet, [{ transform: tr, easing: 'cubic-bezier(.4,0,.3,1)' }, { transform: `translate(${xs}px, ${ya}px) scale(${sc})`, offset: S1 / S2, easing: 'cubic-bezier(.4,0,.6,1)' }, { transform: `translate(${xs}px, ${yb}px) scale(${sc})` }], S2, { ease: 'linear' });
    zAt(sheet, 7, 2, S1);
    play(sheet, [{ opacity: 1 }, { opacity: 1, offset: 0.999 }, { opacity: 0 }], S2, { ease: 'linear' });
    for (const an of D.flap.getAnimations()) an.cancel();
    D.flap.style.transform = 'rotateX(180deg)'; D.flap.style.zIndex = 0;
    play(D.flap, [{ transform: 'rotateX(180deg)' }, { transform: 'rotateX(0deg)' }], 420, { delay: S2, ease: 'ease-in-out' });
    zAt(D.flap, 0, 4, S2, 'forwards');
    play(card, [{ opacity: 0 }, { opacity: 1 }], 500, { delay: F, ease: 'ease', fill: 'both' });
    setTimeout(() => {
      if (hn) hn.remove();
      if (sheet) { sheet.remove(); sheet = null; }
      dropEnvelope();
      boot.classList.remove('reading'); boot.classList.add('folded');
      phase = 'folded'; mark('envDone');
      if (!handedOff) mark('boxWait');
      flush();
    }, T(F));
  }
  let handedOff = false;
  addEventListener('resize', () => {
    if (phase !== 'reading' || !sheet) return;
    const Wr = readW(); sheet.style.width = `${Wr}px`;
    const p = readPos(Wr, sheet.offsetHeight); sheet.style.transform = `translate(${p.x}px, ${p.y}px)`;
    if (hint) hint.style.transform = `translate(${p.x + Wr / 2 - 130}px, ${p.y + sheet.offsetHeight + 14}px)`;
    const r = wrap.getBoundingClientRect(); Object.assign(D.box.style, { left: `${r.left}px`, top: `${r.top}px` });
  });

  let handed = false;
  return {
    /** 信封已经淡入画面（壳 await 它之后再去做阻塞主线程的事；最多约 1.2 秒） */
    ready,
    get phase() { return phase; },
    get opened() { return phase === 'folded' || phase === 'opening' || phase === 'reading' || phase === 'closing'; },
    /** [p24·加载] 壳揭开之前等它：没点过 = 马上兑现并锁住（不再能点，揭开时照旧滑到桌上）；正在拆 / 读 / 收 = 等收好 */
    settled() {
      if (phase === 'sealed') { phase = 'locked'; wrap.classList.remove('tap'); tapCap.classList.remove('on'); if (breath) { breath.cancel(); breath = null; } return Promise.resolve(); }
      if (phase === 'folded' || phase === 'locked' || phase === 'handed') return Promise.resolve();
      return new Promise((res) => waiters.push(res));
    },
    take(cb) {
      if (handed || !wrap.isConnected) return false;
      handed = true;
      onRevealStart(() => {
        handedOff = true;
        const opened = phase === 'folded';
        phase = 'handed';
        if (layer) { layer.remove(); layer = null; }
        const r0 = D.box.getBoundingClientRect();
        let E = null;
        try { E = cb(opened); } catch (e) { console.error('[p21] 信封交接', e); }
        if (!E || !E.box || !E.G) return;               // ritual 没建出来：加载屏那只随加载屏一起淡掉
        const { box, G } = E;
        const stage = box.parentElement;
        // 交接期间 ritual 的舞台抬到加载屏上面（加载屏还要淡 0.7 秒）；说明字、接触阴影等信封落定再淡入
        const z0 = stage.style.zIndex;
        stage.style.zIndex = '51';
        const late = [E.who, E.cap, E.shadow].filter(Boolean);
        for (const e of late) e.style.opacity = '0';
        wrap.style.visibility = 'hidden';
        const x = G.cx - G.W / 2, y = G.cy - G.H / 2, s = r0.width / G.W;
        const tx = r0.left - x - G.W / 2 + (s * G.W) / 2, ty = r0.top - y - G.H + s * G.H;   // 变换原点 = 底边中点（ritual 设的 50% 100%）
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const a = box.animate([{ transform: `translate(${tx}px, ${ty}px) scale(${s})` }, { transform: G.tilt }], { duration: reduce ? 1 : 900, easing: 'cubic-bezier(.3,.7,.2,1)' });
        a.finished.catch(() => {}).then(() => {
          if (E.afterSlide) { try { E.afterSlide(); } catch (e) { console.error('[p24] 信封落定', e); } return; }   // [p24·加载] 拆过的：在桌上化成信笺
          for (const e of late) { e.style.opacity = ''; e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduce ? 1 : 600 }); }
        });
        // 加载屏整个退掉之后舞台回到原来的层
        const back = () => { if (document.getElementById('boot')) return setTimeout(back, 100); stage.style.zIndex = z0; };
        setTimeout(back, 1200);
      });
      return true;
    },
  };
}
