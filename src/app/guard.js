// 让网页别乱动、画面断了能接回来、跑不动时降一档。只在入口 index.js 用；说话的那块屏在 index.html 的 #boot。

/** 拦住双击放大、双指放大页面、橡皮筋、长按菜单。能滚的面板、输入框、可以长按存的图不管 */
export function calmPage() {
  const scrolls = (el) => {
    for (let x = el; x && x.nodeType === 1 && x !== document.body; x = x.parentElement) {
      if (/INPUT|TEXTAREA/.test(x.tagName)) return true;
      const c = getComputedStyle(x);
      if (/auto|scroll/.test(c.overflowY) && x.scrollHeight > x.clientHeight + 1) return true;
      if (/auto|scroll/.test(c.overflowX) && x.scrollWidth > x.clientWidth + 1) return true;
    }
    return false;
  };
  const stop = (e) => { if (e.cancelable) e.preventDefault(); };
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || !scrolls(e.target)) stop(e); }, { passive: false });
  for (const n of ['gesturestart', 'gesturechange']) document.addEventListener(n, stop, { passive: false });
  document.addEventListener('dblclick', stop);
  document.addEventListener('dragstart', stop);
  // 微信、安卓长按出菜单会打断拧发条；封面图和输入框要留着
  document.addEventListener('contextmenu', (e) => { if (!(e.target.closest && e.target.closest('input, textarea, .mbg-zoom, .mbg-send .thumb'))) stop(e); });
}

/** WebGL 上下文丢了：停画、说一声；接回来收起；4 秒还没接回来就给「重新打开」。three 自己会重传几何、贴图、着色器 */
export function watchContext(renderer, onBack) {
  const boot = window.__boot, st = { lost: false };
  let timer = 0;
  const el = renderer.domElement;
  el.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();                                      // 不拦默认行为浏览器就不会再还给我们
    st.lost = true;
    boot?.say('lost', 0);
    clearTimeout(timer);
    timer = setTimeout(() => { if (st.lost) boot?.say('lost2', 1); }, 4000);
  });
  el.addEventListener('webglcontextrestored', () => {
    clearTimeout(timer);
    st.lost = false;
    onBack();
    boot?.hide();
  });
  return st;
}

/**
 * 跑不动时降一档，只降一次：连着 2 秒低于 24 帧。开头几秒编译着色器、切走标签页、拍封面那一下都不算。
 * 每帧调 tick(performance.now())；返回 true 的那一帧就降
 */
export function createSlowWatch({ fps = 24, seconds = 2, warmup = 4 } = {}) {
  let last = 0, start = 0, n = 0, slow = 0, t0 = 0, done = false;
  return {
    get done() { return done; },
    tick(now) {
      if (done) return false;
      const dt = now - last; last = now;
      if (!start) { start = now; t0 = now; n = 0; return false; }
      if (dt > 700 || document.hidden || now - start < warmup * 1000) { t0 = now; n = 0; slow = 0; return false; }      // 单独一次长停顿不算慢
      n++;
      if (now - t0 < 500) return false;
      slow = (n * 1000) / (now - t0) < fps ? slow + (now - t0) / 1000 : 0;      // 每半秒结一次账
      t0 = now; n = 0;
      if (slow < seconds - 0.05) return false;
      done = true;
      return true;
    },
  };
}
