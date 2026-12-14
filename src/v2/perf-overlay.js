// [p24·加载] 真机测速浮层：网址带 ?perf=show 时，角上显示一小块各段打点，给真机 / 微信里截图或复制回传（不上报任何后端）。
//   默认不加载（main.js 只在带这个参数时动态 import 本文件），正常用户不受影响。
//   内容：设备与浏览器、WebGL 版本、显卡、有没有并行编译扩展、各段时刻（从导航开始，秒）、首帧程序数 / 总程序数、
//         着色器编译那段多长、主线程最长一次卡住（只有支持 longtask 的浏览器有）、脚本下完的时刻和总传输量、内存（安卓 Chrome 有）。
//   时刻都取 window.__boot.marks（boot.js 打的点）；收礼页另有 envShown（加载屏上出现信封）、envTap（信封可以拆）、envOpened（拆开）、boxWait（读完等盒子）。
const S = (ms) => (ms == null ? '—' : (ms / 1000).toFixed(2));

export function mountPerfOverlay({ renderer = null, getRenderer = null } = {}) {
  const B = (window.__boot = window.__boot || { marks: {} });
  const long = { max: 0, n: 0, supported: false };
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { long.n++; long.max = Math.max(long.max, e.duration); } }).observe({ type: 'longtask', buffered: true });
    long.supported = true;
  } catch (e) { /* Safari 没有 longtask */ }
  const box = document.createElement('div');
  box.id = 'perf-show';
  box.setAttribute('aria-hidden', 'true');
  Object.assign(box.style, {
    position: 'fixed', left: '6px', top: 'calc(6px + env(safe-area-inset-top, 0px))', zIndex: '10000', maxWidth: 'min(330px, calc(100vw - 12px))',
    padding: '6px 8px 7px', borderRadius: '8px', background: 'rgba(8,10,20,.82)', color: '#e8ecf6', border: '1px solid rgba(255,255,255,.18)',
    font: '10.5px/1.38 ui-monospace, Menlo, Consolas, monospace', whiteSpace: 'pre-wrap', wordBreak: 'break-all', pointerEvents: 'auto', userSelect: 'text', WebkitUserSelect: 'text',
  });
  const pre = document.createElement('div');
  const bar = document.createElement('div');
  Object.assign(bar.style, { display: 'flex', gap: '6px', marginTop: '5px' });
  const btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; Object.assign(b.style, { font: 'inherit', fontSize: '11px', padding: '2px 8px', borderRadius: '5px', border: '1px solid rgba(255,255,255,.35)', background: 'rgba(255,255,255,.08)', color: 'inherit' }); b.addEventListener('click', (e) => { e.stopPropagation(); f(b); }); bar.appendChild(b); return b; };
  btn('复制', (b) => {
    const t = text();
    const ok = () => { b.textContent = '已复制'; setTimeout(() => { b.textContent = '复制'; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, () => window.prompt('复制：', t));
    else window.prompt('复制：', t);
  });
  let small = false;
  btn('收起', (b) => { small = !small; pre.style.display = small ? 'none' : ''; b.textContent = small ? '展开' : '收起'; });
  for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'touchstart', 'wheel']) box.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  box.append(pre, bar);
  const add = () => { if (document.body) document.body.appendChild(box); else addEventListener('DOMContentLoaded', add, { once: true }); };
  add();

  let gl = null, glInfo = null;
  function readGL() {
    const r = renderer || (getRenderer && getRenderer());
    if (!r || glInfo) return;
    try {
      gl = r.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      glInfo = {
        ver: gl.getParameter(gl.VERSION), glsl: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
        gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        par: !!r.extensions.has('KHR_parallel_shader_compile'),
        maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      };
    } catch (e) { glInfo = { err: String(e).slice(0, 60) }; }
  }
  function text() {
    readGL();
    const m = B.marks || {}, v = window.__v2 || null;
    const r = renderer || (getRenderer && getRenderer());
    const res = performance.getEntriesByType ? performance.getEntriesByType('resource') : [];
    const js = res.filter((e) => /\.js(\?|$)/.test(e.name));
    const jsEnd = js.length ? Math.max(...js.map((e) => e.responseEnd)) : null;
    const kb = Math.round(res.reduce((s, e) => s + (e.transferSize || 0), 0) / 1024);
    const nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    const progs = r ? r.info.programs.length : null;
    const L = [];
    L.push(`八音盒测速 ?perf=show  ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`);
    L.push(`UA ${navigator.userAgent}`);
    L.push(`屏 ${innerWidth}×${innerHeight} @${devicePixelRatio}  核 ${navigator.hardwareConcurrency || '?'}  内存档 ${navigator.deviceMemory || '?'}  LOW ${v ? v.LOW : '?'}`);
    if (glInfo) L.push(glInfo.err ? `WebGL 出错 ${glInfo.err}` : `${glInfo.ver} | ${glInfo.glsl}\n显卡 ${glInfo.gpu}\n并行编译 KHR_parallel_shader_compile：${glInfo.par ? '有' : '没有'}  最大贴图 ${glInfo.maxTex}`);
    else L.push('WebGL：还没建上下文');
    L.push(`—— 时刻（秒，从打开算）——`);
    L.push(`页面 ${S(nav && nav.responseEnd)}  脚本下完 ${S(jsEnd)}（共传 ${kb} KB）  模块开始 ${S(m.modules)}`);
    if (m.envShown != null || m.envTap != null) L.push(`信封出现 ${S(m.envShown)}  可拆 ${S(m.envTap)}  拆开 ${S(m.envOpened)}  读完 ${S(m.envDone)}  等盒子 ${S(m.boxWait)}`);
    L.push(`上下文 ${S(m.renderer)}  场景建完 ${S(m.sceneBuilt)}  编完 ${S(m.compiled)}`);
    L.push(`首帧 ${S(m.frame1)}→${S(m.frame1Done)}  画出 ${S(m.firstFramePainted)}  可操作 ${S(m.revealed)}`);
    if (m.fxUngate != null) L.push(`贴花层淡入 ${S(m.fxUngate)}`);
    L.push(`—— 着色器 ——`);
    L.push(`首帧程序 ${v ? v.firstFramePrograms : '—'}  现在共 ${progs ?? '—'}  首个发出 ${S(m.shader1)}  只等编译 ${m.compiled != null && m.sceneBuilt != null ? S(m.compiled - m.sceneBuilt) : '—'}  编译段 ${m.compiled != null && m.shader1 != null ? S(m.compiled - m.shader1) : '—'}`);
    L.push(`主线程最长卡住 ${long.supported ? `${(long.max / 1000).toFixed(2)} 秒（≥50ms 的 ${long.n} 次）` : '（这个浏览器量不了）'}`);
    if (performance.memory) L.push(`JS 堆 ${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB`);
    if (r) L.push(`贴图 ${r.info.memory.textures}  几何 ${r.info.memory.geometries}  画布 ${r.domElement.width}×${r.domElement.height}`);
    if (B.failed) L.push(`出错：${B.failed}`);
    if (B.sqBake) L.push(`松鼠几何：${B.sqBake}`);
    return L.join('\n');
  }
  let t = 0;
  const tick = () => {
    pre.textContent = text();
    const m = B.marks || {};
    if (m.revealed != null && performance.now() - m.revealed > 8000) return;   // 揭开 8 秒后不再刷新（后台编译、贴花层淡入都记进去了）
    t = setTimeout(tick, 500);
  };
  tick();
  return { text, stop() { clearTimeout(t); box.remove(); } };
}
