// 礼物流程的界面：首页、挑盒子、写信、送出、合盖与发条、信、去向、异常。只管 DOM，流程在 src/gift/index.js。
import './gift.css';
import { BTN_ICONS } from './icons.js';
import { countChars } from '../core/items.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const EYE_SHUT = '<svg viewBox="0 0 24 24"><g stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"><path d="M3 10 C7 15 17 15 21 10"/><path d="M6 13.5 L4.5 16 M12 14.5 V17.5 M18 13.5 L19.5 16"/></g></svg>';
const EYE_OPEN = '<svg viewBox="0 0 24 24"><g stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"><path d="M2.5 12 C6 6 18 6 21.5 12 C18 18 6 18 2.5 12Z"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></g></svg>';
const REPLAY = '<svg viewBox="0 0 24 24"><g stroke="#4A2A22" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12 A7 7 0 1 1 16.5 6.6"/><path d="M17 2.8 V7 H12.8"/></g></svg>';
const ARROW = '<svg viewBox="0 0 24 24"><path d="M14.5 5 L8 12 L14.5 19" stroke="#4A2A22" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const HOME_ICON = '<svg viewBox="0 0 24 24"><path d="M4 11.5 L12 4.5 L20 11.5 M6.5 10 V19 H17.5 V10" stroke="#4A2A22" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const HAND = '<svg viewBox="0 0 40 46"><path d="M15 4 C18 4 19.5 6 19.5 8.5 V20 C20.5 17.5 25.5 18 25.8 21 C27 19 31.5 19.6 31.6 23 C33 21.6 36.6 22.4 36.6 25.6 V31 C36.6 39 32 44 24.5 44 C17.5 44 14.6 41 11.5 35.5 L5.4 26 C3.6 23 7 20.4 9.4 22.8 L11 24.6 V8.5 C11 6 12.4 4 15 4Z" fill="#fff"/></svg>';

const WHY = { secret: '保密：对方只能听，看不到怎么摆的', open: '公开：对方可以拆开看' };
const clipTo = (s, n) => { const a = Array.from(s); return a.length > n ? a.slice(0, n - 1).join('') + '…' : s; };
/** 信上墨的节奏（秒，从揭信算起）：称呼一直在纸上；首行 0.08 秒起、0.26 秒出齐；之后每行隔 0.42 秒。gift.css 里用同样的数 */
export const INK = { first: 0.08, dur: 0.18, row: 0.42 };

export function createGiftUI(on) {
  const root = h('div', 'mbg');
  document.body.appendChild(root);
  const shield = h('div', 'mbg-shield');           // 盖住画布：非制作状态下不让手指碰到盘面
  root.appendChild(shield);

  const R = {};
  const show = (el, v = true) => el.classList.toggle('on', v);

  // —— 首页：片名写在盖子夜空上（src/gift/night.js），这里只有入口 ——
  R.home = h('div', 'mbg-home mbg-fade', `
    <button class="mbg-red big" data-a="pick">挑一个现成的盒子</button>
    <div class="row"><button class="mbg-paper" data-a="make">自己摆</button><button class="mbg-link" data-a="fresh">摆个新的</button></div>`);
  // —— 挑盒子：名字写在盖子上；两个箭头夹着圆点换盒子（宽屏的箭头在左右两边） ——
  R.pick = h('div', 'mbg-pick mbg-fade', `
    <div class="name" aria-live="polite"></div>
    <div class="turn"><button class="mbg-brass mbg-prev" data-a="prev" aria-label="上一个盒子">${ARROW}</button><div class="dots"></div><button class="mbg-brass mbg-next" data-a="next" aria-label="下一个盒子">${ARROW}</button></div>
    <div class="row"><button class="mbg-red" data-a="write">写信送出</button><button class="mbg-paper" data-a="tweak">改一改再送</button></div>`);
  R.back = h('button', 'mbg-brass mbg-back', HOME_ICON); R.back.dataset.a = 'home'; R.back.setAttribute('aria-label', '回首页');
  R.pick.append(R.back);

  // —— 合盖：发条、卡片、提示 ——
  R.key = h('div', 'mbg-key mbg-fade', `
    <div class="glow"></div><div class="wave"></div><div class="wave b"></div>
    <svg class="ring" viewBox="0 0 132 132"><circle class="bg" cx="66" cy="66" r="56"/><circle class="fg" cx="66" cy="66" r="56"/></svg>
    <div class="finger"><i>${HAND}</i></div>
    <div class="hit" role="button" tabindex="0" aria-label="按住钥匙转一圈，或者长按"></div>`);
  R.string = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  R.string.setAttribute('class', 'mbg-string');
  R.string.innerHTML = '<path fill="none" stroke="#C23B30" stroke-width="2" stroke-linecap="round"/>';
  R.tag = h('div', 'mbg-tag mbg-fade', '<div class="paper"><i class="hole"></i><span></span></div>');
  R.hint = h('div', 'mbg-hint mbg-fade');

  // —— 信：从盖子上揭下来，变成贴屏的卡片 ——
  R.dim = h('div', 'mbg-dim');
  R.letter = h('div', 'mbg-letter', '<div class="sheet" role="button" tabindex="0" aria-label="信，点一下放大"><i class="wax"></i><div class="paper"></div></div>');
  R.miniTip = h('div', 'mbg-minitip', '信在这儿，点一下再看');

  // —— 去向：主按钮、再听一遍；公开的盒子多一条「拆开看看」；最下面一行能点的小字 ——
  R.after = h('div', 'mbg-after', `
    <div class="credit"></div>
    <div class="row">
      <button class="mbg-brass pill" data-a="again">${REPLAY}再听一遍</button>
      <button class="mbg-red" data-a="mine"></button>
      <button class="mbg-paper openit" data-a="open"><b>拆开看看</b><small></small></button>
    </div>
    <button class="secret" data-a="try"></button>`);
  // —— 页内预览 ——
  R.preview = h('div', 'mbg-preview', '<span>对方会看到的样子</span><button class="mbg-red" data-a="preview-end">回去送出</button>');

  // —— 写信 ——
  R.compose = h('section', 'mbg-sheet mbg-compose', `
    <button class="mbg-x" data-a="compose-close" aria-label="关">${BTN_ICONS.close}</button>
    <div class="card">
      <i class="wax"></i>
      <div class="resume"><span>接着上次写</span><button data-a="letter-clear">清空</button></div>
      <label class="line">给 <input class="to" maxlength="48" placeholder="称呼" autocomplete="off" enterkeyhint="next"></label>
      <textarea class="text" rows="3" placeholder="写一句话" autocomplete="off"></textarea>
      <div class="rule"></div>
      <div class="foot"><span class="count">0/80</span><label class="line">—— <input class="from" maxlength="48" placeholder="落款" autocomplete="off" enterkeyhint="done"></label></div>
      <div class="remix"></div>
    </div>
    <div class="seg" role="radiogroup">
      <button data-m="secret" role="radio">${EYE_SHUT}保密</button><button data-m="open" role="radio">${EYE_OPEN}公开</button>
    </div>
    <p class="why"></p>
    <p class="warn" role="alert"></p>
    <button class="mbg-red big" data-a="send">送出</button>`);

  // —— 送出：一个主按钮，封面图、更多；「先打开看看」挂在盒子底下 ——
  R.send = h('section', 'mbg-sheet mbg-send', `
    <button class="mbg-x" data-a="send-close" aria-label="关">${BTN_ICONS.close}</button>
    <div class="cols">
      <button class="thumb" data-a="zoom" aria-label="看封面图"><span class="wait">正在给盒子拍照</span><img alt=""><em>封面图</em></button>
      <div class="acts">
        <p class="kind"></p>
        <button class="mbg-red big" data-a="copy">复制链接</button>
        <p class="say">粘贴出来是：<span></span><i></i></p>
        <p class="wx">微信里也可以直接点右上角「···」转发给对方。</p>
        <button class="mbg-link dark" data-a="more" aria-expanded="false">更多</button>
      </div>
    </div>
    <textarea class="manual" readonly rows="3" aria-label="要发给对方的话和链接"></textarea>
    <div class="extra">
      <button class="mbg-paper" data-a="copy-link">只复制链接</button>
      <button class="mbg-paper" data-a="copy-other"></button>
      <button class="mbg-paper" data-a="share">系统分享</button>
      <p class="tiny other"></p>
    </div>`);
  R.peek = h('button', 'mbg-paper mbg-peek mbg-fade', '先打开看看'); R.peek.dataset.a = 'preview';
  R.zoom = h('div', 'mbg-zoom', `<img alt="封面图">
    <div class="bar"><div class="ratios"><button data-r="3:4">竖图</button><button data-r="16:9">横图</button></div>
    <a class="mbg-paper" data-a="save" download="八音盒.jpg">保存封面图</a><button class="mbg-link" data-a="zoom-close">关</button></div><p>长按图片保存</p>`);

  // —— 异常 ——
  R.error = h('div', 'mbg-error', '<div class="paper"><i class="wax"></i><p></p><button class="mbg-red" data-a="mine">自己做一个</button></div>');
  R.toast = h('div', 'mbg-toast');

  R.snack = h('div', 'mbg-snack', '<span></span><button></button>');
  for (const k of ['home', 'pick', 'string', 'key', 'tag', 'hint', 'after', 'dim', 'letter', 'miniTip', 'compose', 'peek', 'send', 'zoom', 'error', 'preview', 'snack', 'toast']) root.appendChild(R[k]);
  const $ = (sel) => root.querySelector(sel);

  // ============ 事件 ============
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (b && root.contains(b)) { on(b.dataset.a, e); return; }
    const r = e.target.closest('[data-r]');
    if (r) { on('ratio', r.dataset.r); return; }
    const m = e.target.closest('[data-m]');
    if (m) { setMode(m.dataset.m === 'secret'); on('mode', m.dataset.m === 'secret'); }
  });
  R.zoom.addEventListener('click', (e) => { if (e.target === R.zoom) show(R.zoom, false); });
  R.letter.querySelector('.sheet').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); on('letter'); } });
  R.dim.addEventListener('click', () => on('letter'));
  R.letter.addEventListener('click', (e) => { e.stopPropagation(); on('letter'); });

  // 挑盒子：左右滑
  let sx = null, sy = 0;
  shield.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; });
  window.addEventListener('pointerup', (e) => {
    if (sx === null) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    sx = null;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.2) on('swipe', dx < 0 ? 1 : -1);
    else if (Math.abs(dx) + Math.abs(dy) < 10) on('tap');
  });
  shield.addEventListener('pointercancel', () => { sx = null; });
  shield.addEventListener('contextmenu', (e) => e.preventDefault());

  // 写信：按码点截断；输入法组字时不动文字，组完再截
  const inputs = { to: R.compose.querySelector('.to'), text: R.compose.querySelector('.text'), from: R.compose.querySelector('.from') };
  let limits = { to: 12, text: 80, from: 12 };
  /** 正文框跟着字长高：80 字全部露出来，首行不会滚到称呼线底下。键盘弹起时封顶，字再小一号 */
  function grow() {
    const el = inputs.text;
    el.classList.toggle('long', countChars(el.value) > 44);
    el.style.height = 'auto';
    const typing = R.compose.classList.contains('typing');
    const cap = typing ? Math.max(96, (parseFloat(root.style.getPropertyValue('--vh')) || window.innerHeight) - 245) : 230;
    el.style.height = `${Math.min(cap, Math.max(typing ? 88 : 112, el.scrollHeight))}px`;
    el.classList.toggle('over', el.scrollHeight > cap + 2);
  }
  for (const k of Object.keys(inputs)) {
    const el = inputs[k];
    let composing = false;
    const fix = () => {
      if (!composing) {
        const a = Array.from(el.value);
        if (a.length > limits[k]) { const at = el.selectionStart; el.value = a.slice(0, limits[k]).join(''); try { el.setSelectionRange(Math.min(at, el.value.length), Math.min(at, el.value.length)); } catch (e) { /* 忽略 */ } }
        on('letter-input', { key: k, value: el.value });
      }
      const n = countChars(inputs.text.value);
      const c = R.compose.querySelector('.count');
      c.textContent = `${n}/${limits.text}`; c.classList.toggle('full', n >= limits.text);
      if (k === 'text') grow();
    };
    el.addEventListener('compositionstart', () => { composing = true; });
    el.addEventListener('compositionend', () => { composing = false; fix(); });
    el.addEventListener('input', fix);
    el.addEventListener('focus', () => setTimeout(() => el.scrollIntoView({ block: 'nearest' }), 60));
    // 里面已经有字（接着上次写、回信自动填的）：第一次点进来光标放到末尾，不落在字中间把新写的插进去；之后点哪儿是哪儿
    const toEnd = () => {
      if (!el._prefilled) return;
      el._prefilled = false;
      const n = el.value.length;
      try { el.setSelectionRange(n, n); } catch (e) { /* 忽略 */ }
    };
    el.addEventListener('click', toEnd);
    el.addEventListener('keydown', toEnd);
  }
  inputs.to.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); inputs.text.focus(); } });
  inputs.from.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); inputs.from.blur(); } });

  // 键盘弹起：面板贴着可见区域的底边走，不信任布局视口（iOS 键盘不改布局视口，安卓内置浏览器可能改）
  function viewport(vv = window.visualViewport) {
    const H = window.innerHeight;
    const vh = vv ? vv.height : H, top = vv ? vv.offsetTop : 0;
    const kb = Math.max(0, H - vh - top);
    root.style.setProperty('--kb', `${Math.round(kb)}px`);
    root.style.setProperty('--vh', `${Math.round(vh)}px`);
    R.compose.classList.toggle('typing', kb > 80 || vh < 480);
    grow();
  }
  if (window.visualViewport) { window.visualViewport.addEventListener('resize', () => viewport()); window.visualViewport.addEventListener('scroll', () => viewport()); }
  window.addEventListener('resize', () => viewport());
  viewport();

  // ============ 各屏 ============
  function setMode(secret) {
    R.compose.querySelectorAll('[data-m]').forEach((b) => { const v = (b.dataset.m === 'secret') === secret; b.classList.toggle('on', v); b.setAttribute('aria-checked', String(v)); });
    R.compose.querySelector('.why').textContent = secret ? WHY.secret : WHY.open;
  }
  /** 把信的文字塞进三个输入框，并刷新字数 */
  function putLetter(d) {
    for (const k of Object.keys(inputs)) { inputs[k].value = d[k] || ''; inputs[k]._prefilled = !!d[k]; }
    inputs.text.dispatchEvent(new Event('input'));
    grow();
  }
  let toastT = 0, snackT = 0, snackFn = null;
  R.snack.querySelector('button').addEventListener('click', () => { if (snackFn) snackFn(); });
  /** 先打开看看：挂在合上的盒子和面板之间 */
  function placePeek() {
    const port = window.innerWidth < window.innerHeight;
    R.peek.style.bottom = port ? `${R.send.offsetHeight + 14}px` : '36px';
    R.peek.style.left = port ? '50%' : 'calc((100% - 420px) / 2)';
  }
  window.addEventListener('resize', placePeek);
  const ring = R.key.querySelector('.fg');
  const C = 2 * Math.PI * 56;
  ring.style.strokeDasharray = String(C);
  ring.style.strokeDashoffset = String(C);

  return {
    root, R, show, setMode, viewport, inputs, HOME_ICON,
    get zoomOpen() { return R.zoom.classList.contains('on'); },
    get reading() { return R.letter.classList.contains('read'); },
    hit: R.key.querySelector('.hit'),
    /** 同时只有一屏；传名字数组 */
    screens(names) {
      for (const k of ['home', 'pick', 'key', 'tag', 'hint', 'after', 'compose', 'send', 'error', 'preview']) show(R[k], names.includes(k));
      show(R.peek, names.includes('send'));
      if (names.includes('send')) placePeek();
      show(R.zoom, false);
      R.string.classList.toggle('on', names.includes('tag'));
      root.classList.toggle('covering', names.length > 0);
    },
    toast(msg) { R.toast.textContent = msg; show(R.toast, true); clearTimeout(toastT); toastT = setTimeout(() => show(R.toast, false), 2200); },
    /** 一条可撤销的提示 */
    snack(text, action, fn, ms = 7000) {
      R.snack.querySelector('span').textContent = text;
      R.snack.querySelector('button').textContent = action;
      snackFn = fn;
      show(R.snack, true);
      clearTimeout(snackT);
      snackT = setTimeout(() => show(R.snack, false), ms);
    },
    snackHide() { clearTimeout(snackT); snackFn = null; show(R.snack, false); },
    setHome({ resume, count }) {
      const b = R.home.querySelector('[data-a=make]');
      b.innerHTML = resume ? `接着摆<small>${count} 样</small>` : '自己摆';
      R.home.querySelector('[data-a=fresh]').classList.toggle('gone', !resume);
    },
    setPick({ name, index, total, hint }) {
      R.pick.querySelector('.name').textContent = name;
      R.pick.querySelector('.dots').innerHTML = (hint ? '<span>左右滑，换一个</span>' : '') + Array.from({ length: total }, (_, i) => `<i class="${i === index ? 'on' : ''}"></i>`).join('');
    },
    // —— 发条 ——
    placeKey(x, y, s = 1) { R.key.style.transform = `translate(${x}px, ${y}px) scale(${s.toFixed(3)})`; },
    setWind({ progress, pressing, idle }) {
      ring.style.strokeDashoffset = String(C * (1 - progress));
      R.key.classList.toggle('pressing', pressing);
      R.key.classList.toggle('full', progress >= 1);
      R.key.classList.toggle('idle', idle);
      R.key.style.setProperty('--p', progress.toFixed(3));
    },
    clickFlash() { R.key.classList.remove('tick'); void R.key.offsetWidth; R.key.classList.add('tick'); },
    setHint(t) { if (R.hint.textContent !== t) R.hint.textContent = t; },
    setTag(to) {
      const s = R.tag.querySelector('span');
      s.textContent = to ? `给 ${to}` : '给你';
      const n = countChars(s.textContent);
      R.tag.style.fontSize = n <= 7 ? '24px' : n <= 10 ? '20px' : '17px';
      R.tag.classList.remove('fall');
    },
    placeTag(kx, ky, x, y, rot) {
      R.tag.style.transform = `translate(${x}px, ${y}px) rotate(${rot}deg)`;
      R.string.firstChild.setAttribute('d', `M${kx} ${ky} Q${(kx + x) / 2 + 6} ${(ky + y) / 2 + 12} ${x} ${y + 12}`);
    },
    dropTag() { R.tag.classList.add('fall'); R.string.classList.remove('on'); },
    tagWidthReal: () => R.tag.querySelector('.paper').offsetWidth,
    // —— 信 ——
    /** 填字：先一字一格量出实际折行，再按行合并成一段一个动画（一字一个动画，开头那一下会卡三百毫秒） */
    fillLetter(l) {
      const p = R.letter.querySelector('.paper');
      const n = countChars(l.text);
      const chars = (t) => Array.from(t).map((c) => (c === '\n' ? '<br>' : `<b>${esc(c)}</b>`)).join('');
      p.className = 'paper' + (countChars(l.to) > 9 ? ' longto' : '') + (n > 0 && n < 20 ? ' short' : '') + (n > 56 ? ' long' : '');
      p.innerHTML = (l.to ? `<p class="to"><b>${esc(`给 ${l.to}：`)}</b></p>` : '')
        + (l.text ? `<p class="text">${chars(l.text)}</p>` : '')
        + (l.from ? `<p class="from">${esc(`—— ${l.from}`)}</p>` : '');
      R.letter.classList.remove('peel', 'read', 'mini', 'inked');
      let row = -1, last = -1e9;
      const text = p.querySelector('.text'), rows = [];
      if (text) {
        for (const e of text.childNodes) {
          if (e.nodeName === 'BR') { if (rows.length) rows[rows.length - 1].br = (rows[rows.length - 1].br || 0) + 1; continue; }
          if (e.offsetTop > last + 4) { row++; last = e.offsetTop; rows.push({ t: '' }); }
          rows[row].t += e.textContent;
        }
        text.innerHTML = rows.map((r, i) => `<b style="--l:${i}">${esc(r.t)}</b>${'<br>'.repeat(r.br || 0)}`).join('');
      }
      R.letter.style.setProperty('--rows', String(row + 1));
      return row + 1;
    },
    /** 几乎看不见地先画两帧：渐变、投影第一次上屏会卡一下，别卡在揭信那一刻 */
    warmLetter() { R.letter.classList.add('warm', 'peel'); setTimeout(() => R.letter.classList.contains('warm') && R.letter.classList.remove('warm', 'peel'), 900); },
    /** 从屏幕 (x, y)（盖子夜空正中）揭下来 */
    peelLetter(x, y) {
      const sheet = R.letter.querySelector('.sheet');
      sheet.style.animation = 'none';
      const r = R.letter.getBoundingClientRect();
      sheet.style.animation = '';
      R.letter.style.setProperty('--dx', `${Math.round(x - (r.left + r.width / 2))}px`);
      // 横屏盖子上缘出画：起点也留在屏内，称呼一露面就看得到
      R.letter.style.setProperty('--dy', `${Math.round(Math.max(y, r.height * 0.5) - (r.top + r.height / 2))}px`);
      R.letter.classList.add('peel');
    },
    /** 字都出齐了：之后收小、放大都不再重演上墨 */
    inked() { R.letter.classList.add('inked'); },
    toggleRead(v = !R.letter.classList.contains('read')) {
      R.letter.classList.add('inked');
      R.letter.classList.toggle('read', v);
      show(R.dim, v);
      if (v) { R.letter.classList.remove('mini'); R.miniTip.classList.remove('on'); }
    },
    get mini() { return R.letter.classList.contains('mini'); },
    /** 收成小小一张，贴在盖子上沿：(x, y) 是它中心在屏幕上的位置 */
    setMini(x, y, scale, tip) {
      const L = R.letter, sheet = L.querySelector('.sheet');
      L.classList.add('peel', 'inked', 'mini');
      L.style.setProperty('--mx', `${Math.round(x - (L.offsetLeft + (sheet.offsetWidth / 2) * scale))}px`);
      L.style.setProperty('--my', `${Math.round(y - (L.offsetTop + (sheet.offsetHeight / 2) * scale))}px`);
      L.style.setProperty('--ms', String(scale));
      if (tip) {
        const t = R.miniTip, half = t.offsetWidth / 2 + 10;
        t.style.left = `${Math.round(Math.min(window.innerWidth - half, Math.max(half, x)))}px`;
        t.style.top = `${Math.round(y + (sheet.offsetHeight / 2) * scale + 10)}px`;
        show(t, true);
        setTimeout(() => show(t, false), 4200);
      }
    },
    miniSize: (scale) => { const s = R.letter.querySelector('.sheet'); return { w: s.offsetWidth * scale, h: s.offsetHeight * scale }; },
    hideLetter() { R.letter.classList.remove('peel', 'read', 'warm', 'mini', 'inked'); show(R.dim, false); show(R.miniTip, false); },
    /** 去向。from：对方的落款；line：最下面那行小字；canTry：那行小字能不能点进去自己摆 */
    setAfter({ from, line, canTry, credit, canOpen }) {
      const mine = R.after.querySelector('[data-a=mine]');
      const long = countChars(from || '') > 6;
      mine.classList.toggle('long', long);
      mine.innerHTML = from ? (long ? `回一个给<span>${esc(from)}</span>` : `回一个给${esc(from)}<small>约两分钟</small>`) : '我也做一个<small>约两分钟</small>';
      const o = R.after.querySelector('[data-a=open]');
      o.classList.toggle('gone', !canOpen);
      o.querySelector('small').innerHTML = `${from ? `看${esc(clipTo(from, 8))}是怎么摆的，` : '看看是怎么摆的，'}<br>随便改不会动到原来的`;
      const s = R.after.querySelector('.secret');
      s.textContent = line || '';
      s.disabled = !canTry;
      R.after.querySelector('.credit').textContent = credit || '';
    },
    // —— 写信 ——
    fillCompose(d, remixOf, lim, resumed = false) {
      limits = lim;
      putLetter(d);
      R.compose.classList.toggle('resumed', resumed);
      const m = R.compose.querySelector('.remix');
      m.innerHTML = remixOf ? `改自${esc(remixOf)}的盒子 <button data-a="remix-off" aria-label="去掉">×</button>` : '';
      setMode(d.secret);
      grow();
    },
    clearCompose(d) { putLetter(d); R.compose.classList.remove('resumed'); },
    /** 太空了先说一声：按钮变成「就这样送出」，再按一次照走 */
    warnSend(msg) {
      R.compose.querySelector('.warn').textContent = msg || '';
      R.compose.classList.toggle('warned', !!msg);
      R.compose.querySelector('[data-a=send]').textContent = msg ? '就这样送出' : '送出';
    },
    // —— 送出 ——
    openSend({ share, wechat, secret, lead, host }) {
      R.send.classList.add('loading');
      R.send.classList.remove('more');
      R.send.querySelector('[data-a=more]').textContent = '更多';
      R.send.querySelector('[data-a=more]').setAttribute('aria-expanded', 'false');
      R.send.querySelector('[data-a=share]').classList.toggle('gone', !share);
      R.send.querySelector('.wx').classList.toggle('gone', !wechat);
      R.send.querySelector('.manual').classList.remove('on');
      R.send.querySelector('.kind').innerHTML = (secret ? WHY.secret : WHY.open).replace('：', '：<br>');
      R.send.querySelector('.say span').textContent = lead;
      R.send.querySelector('.say i').textContent = `${host}…`;
      for (const [k, t] of [['copy', '复制链接'], ['copy-link', '只复制链接'], ['copy-other', secret ? '复制公开的链接' : '复制保密的链接']]) {
        const b = R.send.querySelector(`[data-a=${k}]`);
        b.dataset.label = b.textContent = t;
      }
      R.send.querySelector('.other').textContent = secret ? '对方来问怎么摆的时，再发公开的那条。保密只是界面上不给拆看入口，数据仍在链接里。' : '保密的那条，对方打开只能听，没有「拆开看看」。';
    },
    toggleMore() {
      const v = R.send.classList.toggle('more');
      const b = R.send.querySelector('[data-a=more]');
      b.textContent = v ? '收起' : '更多'; b.setAttribute('aria-expanded', String(v));
      placePeek();
    },
    setCover({ url, ratio }) {
      R.send.classList.remove('loading');
      if (ratio === '3:4') R.send.querySelector('.thumb img').src = url;
      R.zoom.querySelectorAll('[data-r]').forEach((x) => x.classList.toggle('on', x.dataset.r === ratio));
      R.zoom.querySelector('img').src = url;
      const s = R.zoom.querySelector('[data-a=save]');
      s.href = url; s.download = `八音盒-${ratio === '3:4' ? '竖图' : '横图'}.jpg`;
    },
    copied(which, ok, text) {
      const b = R.send.querySelector(`[data-a=${which}]`);
      if (ok) {
        b.textContent = { copy: '已复制，去粘贴', 'copy-link': '链接已复制', 'copy-other': '另一条已复制' }[which];
        setTimeout(() => { b.textContent = b.dataset.label; }, 1800);
        return;
      }
      const m = R.send.querySelector('.manual');
      m.value = text; m.classList.add('on');
      placePeek();
      m.focus(); m.select(); m.setSelectionRange(0, text.length); m.scrollTop = 0;
    },
    setError(msg) { R.error.querySelector('p').textContent = msg; },
    q: $,
  };
}
