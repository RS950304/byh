// 启动（P2 启动线）：打点 + 加载屏进度 + 揭开 + 退路。
//
// 加载屏本身在 v2.html 里（纯 HTML/CSS + 一小段内联脚本 window.__bootUI），任何模块还没下载时就已经在画面上；
// 这里只把真实的阶段和编译进度报给它，最后揭开。模块下载失败、没有 WebGL 2 这些「本模块根本跑不起来」的情况由内联脚本自己处理。
//
// 进度是真的：每段占一截，段内按真实计数走（编译 = 已就绪的程序数 / 要等的程序数），不按时间假装走。
//   load 0–0.12（内联脚本给 0.04；本模块开始执行 = 0.12） → scene 0.12–0.3 → compile 0.3–0.96 → frame 1
// 打点：window.__boot.marks = { 名字: performance.now() 毫秒 }，boot-probe.mjs 读它。
const UI = window.__bootUI || null;
const B = (window.__boot = window.__boot || { marks: {} });
const SPAN = { load: [0, 0.12], scene: [0.12, 0.3], compile: [0.3, 0.96], frame: [0.96, 1] };

export function mark(name) { B.marks[name] = Math.round(performance.now()); }

/** 进入一个阶段；f = 段内进度 0..1（真实计数） */
export function stage(name, f = 0) {
  const s = SPAN[name];
  if (!s) return;
  B.stage = name;
  if (UI) UI.stage(name, s[0] + (s[1] - s[0]) * Math.max(0, Math.min(1, f)));
}

/** 编译进度：done / total 个程序已就绪 */
export function compileProgress(done, total) { B.compile = [done, total]; stage('compile', total ? done / total : 1); }

/** 跑不起来：kind = nogl（没有 WebGL 2）| noctx（有但建不出上下文）| lost（上下文丢了）| error（启动出错）| net（模块下载失败，内联脚本自己报） */
export function fail(kind, err) {
  if (err) console.error('[boot] ' + kind, err);
  B.failed = kind;
  if (UI) UI.fail(kind);
}

/**
 * [p21·加载] 让出主线程到下一次绘制之后：建场景是一长段同步工作（手机 4× 降速时 15–20 秒一整块），中间不让，加载屏的进度条、
 * 收礼页的信封都不会动。在几段之间调它：浏览器先画一帧再接着建。页面在后台（rAF 不走）时 50 毫秒后照样继续，不会卡住启动。
 */
export function breathe() {
  return new Promise((res) => {
    let done = false; const go = () => { if (!done) { done = true; res(); } };
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 50);
  });
}

const revealStart = [];
/** [p21·加载] 首帧已画、加载屏刚开始退的那一刻调 f（收礼页加载屏上的信封从这一刻滑到桌上） */
export function onRevealStart(f) { revealStart.push(f); }

let revealDone;
/** 加载屏完全退掉时兑现（收礼页的信笺等它再出来） */
export const revealed = new Promise((res) => { revealDone = res; });

/** 揭开：等首帧真画出来（两次 rAF）之后，加载屏退场（收礼 = 盒盖掀开，约 0.9 秒；做 = 约 0.6 秒） */
export function reveal() {
  mark('reveal');
  stage('frame', 1);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    mark('firstFramePainted');
    for (const f of revealStart.splice(0)) { try { f(); } catch (e) { console.error('[boot] reveal hook', e); } }   // [p21·加载]
    const done = () => { mark('revealed'); revealDone(); };
    if (UI) UI.reveal(done); else done();
  }));
  return revealed;
}

mark('modules');                                        // 本模块开始执行 = 整个模块图已下载、解析完
stage('load', 1);

/**
 * iPhone 静音键提示：iOS 上第一次拧钥匙（出声的那一刻）后，如果没能用会话 API 绕开静音键（audio.session !== 'playback'），
 * 在底部轻轻说一句「听不到声音？关掉静音键试试」，4 秒后淡掉；一页只说一次。截图模式不说。
 */
export function soundHint(audio, isIOS) {
  if (!isIOS || !audio || audio.session === 'playback' || B.soundHinted || document.body.classList.contains('capture')) return false;
  B.soundHinted = true;
  const el = document.createElement('div');
  el.id = 'sndhint'; el.textContent = '听不到声音？关掉静音键试试';
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('on'), 1200);
  setTimeout(() => el.classList.remove('on'), 5600);
  setTimeout(() => el.remove(), 7000);
  return true;
}
