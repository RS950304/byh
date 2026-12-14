// 真机自检页（check.html）：设备信息加逐项按钮，结果一键复制。只在本机算，不发请求。
// 对应 docs/gift-api.md「必须真机验证」。复制、判断微信与礼物流程用同一份代码（gift/share.js）。
import { copyText, canShare, isWeChat, pageUrl } from '../gift/share.js';

const ua = navigator.userAgent;
const list = document.getElementById('list');
const results = {};                                  // 名字 → { state: 'ok' | 'bad' | 'info' | '', text }
const marks = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (tag, o = {}, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids); return e; };

/** 一项：标题、说明、按钮。按钮 [文字, 回调, 次要?] */
function item(name, help, buttons = []) {
  const em = el('em', { textContent: '未测' }), out = el('pre');
  const sec = el('section', {}, el('h2', {}, name, em));
  if (help) sec.append(el('p', { className: 'dim', textContent: help }));
  const row = el('div');
  for (const [text, fn, minor] of buttons) {
    const b = el('button', { textContent: text, type: 'button', className: minor ? 's' : '' });
    if (fn) b.addEventListener('click', () => { Promise.resolve().then(() => fn(b)).catch((e) => set(name, 'bad', '出错：' + (e && e.message))); });
    row.append(b);
  }
  sec.append(row, out);
  list.append(sec);
  marks[name] = { em, out, sec, row };
  results[name] = { state: '', text: '' };
  return sec;
}
function set(name, state, text) {
  results[name] = { state, text };
  const m = marks[name];
  m.em.className = state;
  m.em.textContent = state === 'ok' ? '通过' : state === 'bad' ? '不行' : state === 'info' ? '已记录' : '未测';
  m.out.textContent = text;
}
/** 需要人看、人听的：两个按钮记结果 */
const askYes = (name, yes, no, extra = () => '') => [[yes, () => set(name, 'ok', yes + extra()), true], [no, () => set(name, 'bad', no + extra()), true]];

// —— 设备 ——
function browserName() {
  if (isWeChat) return '微信 ' + ((/MicroMessenger\/([\d.]+)/.exec(ua) || [])[1] || '');
  if (/xhsdiscover|XiaoHongShu|discover\//i.test(ua)) return '小红书';
  if (/Weibo/i.test(ua)) return '微博';
  if (/aweme|BytedanceWebview/i.test(ua)) return '抖音系';
  if (/ QQ\//i.test(ua)) return 'QQ';
  if (/CriOS|Chrome\//.test(ua)) return 'Chrome 系 ' + ((/(?:CriOS|Chrome)\/([\d.]+)/.exec(ua) || [])[1] || '');
  if (/Version\/([\d.]+).*Safari/.test(ua)) return 'Safari ' + /Version\/([\d.]+)/.exec(ua)[1];
  return '其他';
}
function safeArea() {
  const p = el('div'); p.style.cssText = 'position:fixed;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);visibility:hidden';
  document.body.append(p); const s = getComputedStyle(p), r = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '); p.remove(); return r;
}
function hasKai() {
  const g = document.createElement('canvas').getContext('2d');
  const w = (f) => { g.font = f; return g.measureText('拧给你听写句话iiiWWW').width; };
  const data = (f) => { const c = document.createElement('canvas'); c.width = 60; c.height = 60; const x = c.getContext('2d'); x.font = '48px ' + f; x.fillText('拧', 4, 50); return c.toDataURL(); };
  const base = data('sans-serif');
  return ['KaiTi', 'STKaiti', 'Kaiti SC', '楷体'].filter((f) => data(`"${f}",sans-serif`) !== base && w(`40px "${f}",sans-serif`)).join('、') || '没有（会用衬线代替）';
}
item('设备与浏览器', '');
{
  const vv = window.visualViewport;
  set('设备与浏览器', 'info', [
    `浏览器 ${browserName()}`, `UA ${ua}`,
    `屏幕 ${screen.width}×${screen.height} 像素比 ${devicePixelRatio}`,
    `视口 ${innerWidth}×${innerHeight}${vv ? ` 可见 ${Math.round(vv.width)}×${Math.round(vv.height)}` : ' 没有 visualViewport'}`,
    `安全区（上右下左）${safeArea()}`,
    `核心 ${navigator.hardwareConcurrency || '?'} 内存 ${navigator.deviceMemory || '?'} 语言 ${navigator.language}`,
    `安全连接 ${window.isSecureContext ? '是' : '否（剪贴板、系统分享会用不了）'}`,
    `触屏 ${matchMedia('(pointer: coarse)').matches ? '是' : '否'} 减少动态 ${matchMedia('(prefers-reduced-motion: reduce)').matches ? '是' : '否'}`,
    `楷体 ${hasKai()}`,
    `存储 ${(() => { try { localStorage.setItem('mb.check', '1'); localStorage.removeItem('mb.check'); return '可用'; } catch (e) { return '不可用（草稿存不住）'; } })()}`,
    `震动 ${navigator.vibrate ? '有' : '没有'}  网址 ${location.origin}${location.pathname}`,
  ].join('\n'));
}

// —— 画面 ——
item('画面（WebGL）', '', [['测一下', () => {
  const c = document.createElement('canvas'); c.width = c.height = 8;
  const gl = c.getContext('webgl2');
  if (!gl) { set('画面（WebGL）', 'bad', `没有 WebGL2；WebGL1 ${c.getContext('webgl') ? '有' : '也没有'}`); return; }
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  gl.clearColor(0, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  set('画面（WebGL）', px[1] > 250 ? 'ok' : 'bad', [
    `显卡 ${dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)}`,
    `贴图 ${gl.getParameter(gl.MAX_TEXTURE_SIZE)} 顶点贴图 ${gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS)} 片元 uniform ${gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS)} 顶点 uniform ${gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS)} varying ${gl.getParameter(gl.MAX_VARYING_VECTORS)}`,
    `半浮点 ${gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float') ? '有' : '没有'} 高精度 ${gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision}`,
  ].join('\n'));
}]]);

// —— 帧率：嵌一份真的首页 ——
{
  const name = '帧率';
  const sec = item(name, '把真的首页嵌在下面跑 12 秒。别切走，别划动。', [['跑 12 秒', async (b) => {
    b.disabled = true;
    const old = sec.querySelector('iframe'); if (old) old.remove();
    const t0 = performance.now();
    const f = el('iframe', { src: './index.html' });
    sec.append(f);
    let first = 0;
    for (let i = 0; i < 400 && !first; i++) { await sleep(50); try { if (f.contentWindow.__mb && f.contentWindow.__mb.ready) first = performance.now() - t0; } catch (e) { break; } }
    if (!first) { set(name, 'bad', '20 秒还没画出来：' + ((() => { try { return f.contentDocument.querySelector('#boot p').textContent; } catch (e) { return ''; } })() || '没有提示')); b.disabled = false; return; }
    const w = f.contentWindow, fps = [];
    let n = 0, t = performance.now(), worst = 0, last = t;
    const end = t + 12000;
    await new Promise((res) => {
      const tick = (now) => {
        n++; if (last !== t) worst = Math.max(worst, now - last); last = now;
        if (now - t >= 1000) { fps.push(Math.round((n * 1000) / (now - t))); n = 0; t = now; }
        if (now < end) w.requestAnimationFrame(tick); else res();
      };
      w.requestAnimationFrame(tick);
    });
    const s = w.__mb.world.stats(), tail = fps.slice(4), avg = tail.reduce((a, x) => a + x, 0) / Math.max(1, tail.length);
    set(name, avg >= 24 ? 'ok' : 'bad', `第一帧 ${Math.round(first)} 毫秒\n每秒帧数 ${fps.join(' ')}\n后 8 秒平均 ${avg.toFixed(1)}  最长一帧 ${Math.round(worst)} 毫秒\n档位 ${w.__mb.app.quality} 像素比 ${s.pixelRatio} 自动降档 ${s.degraded ? '降了' : '没有'} 绘制 ${s.calls}`);
    f.remove(); b.disabled = false;
  }]]);
  sec.id = 'fps';
}

// —— 声音 ——
{
  const name = '声音解锁', log = [];
  let ac = null;
  const AC = window.AudioContext || window.webkitAudioContext;
  const sec = item(name, '按住按钮一秒再松手，应该听到一声「叮」。记得关静音键。', [['按住，松手', null], ...askYes(name, '听到了', '没听到', () => '\n' + log.join('\n'))]);
  const b = sec.querySelector('button');
  const note = (ev) => { log.push(`${ev} → ${ac ? ac.state : '没有 AudioContext'}`); set(name, '', log.join('\n')); };
  const ding = () => {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + 0.02;
    o.frequency.value = 1318.5; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 1);
  };
  b.style.touchAction = 'none';
  const touch = (ev, play) => async () => {
    if (!AC) { note(ev); return; }
    if (!ac) { log.length = 0; ac = new AC(); }
    const p = ac.resume ? ac.resume() : null;
    await Promise.race([p, sleep(250)]);
    note(ev);
    if (play && ac.state === 'running') ding();
  };
  b.addEventListener('pointerdown', touch('按下'));
  b.addEventListener('pointerup', touch('松手', true));
  b.addEventListener('click', touch('点击'));
}

// —— 拧发条的长按 ——
{
  const name = '长按会不会弹菜单', cnt = { contextmenu: 0, pointercancel: 0, selectstart: 0 };
  const sec = item(name, '在框里按住不动 2 秒，再绕着画几圈。不该弹出菜单、选字、放大镜，也不该退出页面。', askYes(name, '什么都没弹', '弹出东西了', () => '\n' + JSON.stringify(cnt)));
  const pad = el('div', { id: 'press', textContent: '按住这里' });
  sec.insertBefore(pad, marks[name].row);
  for (const k of Object.keys(cnt)) pad.addEventListener(k, (e) => { cnt[k]++; if (k !== 'pointercancel') e.preventDefault(); });
  pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  let t0 = 0, travel = 0, px = 0, py = 0;
  pad.addEventListener('pointerdown', (e) => { t0 = performance.now(); travel = 0; px = e.clientX; py = e.clientY; try { pad.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ } if (navigator.vibrate) navigator.vibrate(10); });
  pad.addEventListener('pointermove', (e) => { if (!t0) return; travel += Math.hypot(e.clientX - px, e.clientY - py); px = e.clientX; py = e.clientY; pad.textContent = `${((performance.now() - t0) / 1000).toFixed(1)} 秒，划了 ${Math.round(travel)} 像素`; });
  for (const k of ['pointerup', 'pointercancel']) pad.addEventListener(k, () => { if (t0) pad.textContent = `${k === 'pointerup' ? '松手' : '被打断'}：${((performance.now() - t0) / 1000).toFixed(1)} 秒，划了 ${Math.round(travel)} 像素`; t0 = 0; });
}

// —— 剪贴板 ——
{
  const name = '复制';
  const secret = '盒子' + Math.random().toString(36).slice(2, 8);
  const inp = el('input', { placeholder: '在这里长按粘贴' });
  const sec = item(name, '先点「复制一句」，再在框里长按粘贴。', [['复制一句', async () => {
    let api = '没有';
    if (navigator.clipboard && window.isSecureContext) { try { await navigator.clipboard.writeText(secret); api = '成功'; } catch (e) { api = '被拒 ' + e.name; } }
    const ok = await copyText(secret);
    set(name, '', `剪贴板接口 ${api}；游戏里用的复制 ${ok ? '成功' : '失败（会露出链接让人长按）'}\n粘贴看看对不对`);
  }]]);
  inp.addEventListener('input', () => { const ok = inp.value.trim() === secret; set(name, ok ? 'ok' : 'bad', (marks[name].out.textContent.split('\n')[0] || '') + `\n粘贴出来${ok ? '一致' : '不一致：' + inp.value.slice(0, 60)}`); });
  sec.append(inp);
}

// —— 系统分享 ——
item('系统分享', '', [['分享一下', async () => {
  if (typeof navigator.share !== 'function') { set('系统分享', 'info', '没有 navigator.share（游戏里不显示「系统分享」）'); return; }
  try { await navigator.share({ title: '自检', text: '自检', url: pageUrl() }); set('系统分享', 'ok', `能用；游戏里${canShare() ? '会' : '不会'}显示`); } catch (e) { set('系统分享', e.name === 'AbortError' ? 'ok' : 'bad', `${e.name}${e.name === 'AbortError' ? '（弹出来了，自己取消的）' : ''}`); }
}]]);

// —— 长按存图 ——
{
  const name = '长按存图';
  const sec = item(name, '长按下面这张图，存到相册（和游戏里的封面图同一种图）。', askYes(name, '存上了', '存不了'));
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1440;
  const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 1440); gr.addColorStop(0, '#223253'); gr.addColorStop(1, '#E0483A'); g.fillStyle = gr; g.fillRect(0, 0, 1080, 1440);
  g.fillStyle = '#FBF3E0'; g.font = '110px serif'; g.fillText('存图自检', 300, 700);
  sec.insertBefore(el('img', { id: 'saveimg', alt: '存图自检', src: c.toDataURL('image/jpeg', 0.9) }), marks[name].row);
}

// —— 链接长度 ——
const crc = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
const AB = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function testLink(len) {
  let body = '';
  for (let i = 0; i < len - 22; i++) body += AB[(Math.random() * 64) | 0];
  const head = `t.${len}.${crc(body)}.`;
  return `${pageUrl()}#${head}${body}`;
}
{
  const name = '长链接';
  item(name, '点一个长度会复制一条链接。发给自己（微信文件传输助手、小红书私信），再从聊天里点开，看打开的这一页怎么说。满载的礼物约 480 字符。', [200, 480, 800, 1500].map((n) => [`${n} 字符`, async () => { const u = testLink(n); const ok = await copyText(u); set(name, '', `${n} 字符的链接（全长 ${u.length}）${ok ? '已复制，去发给自己' : '没能复制：\n' + u}`); }, true]));
  const h = location.hash.slice(1);
  if (h.startsWith('t.')) {
    const [, len, sum, ...rest] = h.split('.');
    const body = rest.join('.');
    set(name, crc(body) === sum ? 'ok' : 'bad', crc(body) === sum ? `从 ${len} 字符的链接打开，# 之后一字不差` : `从 ${len} 字符的链接打开，只剩 ${h.length} 字符，内容不对`);
  }
}

// —— 微信右上角转发 ——
{
  const name = '右上角转发';
  item(name, '先点按钮（把网址换成带记号的），再用右上角「···」转发给自己，从聊天里点开。', [['换网址', () => {
    const u = `${pageUrl()}#r.${Date.now().toString(36)}`;
    history.replaceState(null, '', u); document.title = '给你的八音盒（自检）';
    set(name, '', '换好了，现在用右上角转发。卡片标题应是「给你的八音盒（自检）」');
  }]]);
  if (location.hash.startsWith('#r.')) set(name, 'ok', '转发出去的是换过的网址（打开的这一页带着记号）');
}

// —— 键盘 ——
{
  const name = '键盘', inp = el('input', { placeholder: '点这里弹出键盘，打两个字' });
  const sec = item(name, '弹起键盘后看输入框有没有被挡住。', askYes(name, '没挡住', '被挡住了', () => '\n' + marks[name].kb));
  marks[name].kb = '';
  sec.insertBefore(inp, marks[name].row);
  const h0 = innerHeight;
  const rec = () => { const vv = window.visualViewport; if (document.activeElement === inp) { marks[name].kb = `视口 ${h0} → ${innerHeight}，可见 ${vv ? Math.round(vv.height) + ' 偏移 ' + Math.round(vv.offsetTop) : '?'}，输入框底 ${Math.round(inp.getBoundingClientRect().bottom)}`; marks[name].out.textContent = marks[name].kb; } };
  (window.visualViewport || window).addEventListener('resize', rec);
  inp.addEventListener('focus', () => setTimeout(rec, 700));
}

// —— 汇总 ——
function report() {
  const tag = { ok: '通过', bad: '不行', info: '记录', '': '未测' };
  return [`八音盒真机自检 ${new Date().toLocaleString('zh-CN')}`, ...Object.entries(results).map(([k, r]) => `【${r.state || !r.text ? tag[r.state] : '没确认'}】${k}${r.text ? '\n' + r.text : ''}`), `备注：${document.getElementById('note').value || '无'}`].join('\n');
}
document.getElementById('copyall').addEventListener('click', async (e) => {
  const text = report(), out = document.getElementById('out');
  document.getElementById('outbox').hidden = false;
  out.value = text;
  const ok = await copyText(text);
  e.target.textContent = ok ? '复制好了，贴回来就行' : '没复制成：长按上面的结果全选、复制';
  if (!ok) { out.focus(); out.select(); }
  setTimeout(() => { e.target.textContent = '复制结果'; }, 3000);
});
window.__check = { results, report };
