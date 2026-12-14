// 界面层：木托盘、撤销/重做/橡皮、钻研抽屉、名牌、提示条、曲子与盒子小卡、手账（图鉴）、盘面上的字。
// 只管 DOM，不碰盒子数据；所有动作回调给 app（见 src/app/index.js 里的 controller）。
// 逐层露出（评审 §7、美术圣经 10.2）：起步只有十样东西、撤销、橡皮和一个不起眼的抽屉拉环；第一枚邮戳后才出现图鉴按钮。
import './ui.css';
import { ITEM_ICONS, ATTR_ICONS, BTN_ICONS, THEME_ICONS, HAND_ICON } from './icons.js';
import { ITEM_ORDER, ITEMS, MAX_ITEMS } from '../core/items.js';
import { REACTION_TEXT, REACTION_RIDDLE, WONDER_TEXT, BUTTON_TIP, THEME_LINE } from '../app/texts.js';
import { THEMES } from '../core/state.js';
import { SONGS, READY_BOXES } from '../core/presets.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

function brassButton(id, icon) {
  const b = h('button', 'mb-btn hit', icon + `<span class="tip">${BUTTON_TIP[id] || ''}</span><span class="dot"></span>`);
  b.dataset.id = id;
  b.setAttribute('aria-label', BUTTON_TIP[id] || id);
  // 长按出两个字的说明
  let timer = 0;
  b.addEventListener('pointerdown', () => { timer = setTimeout(() => b.classList.add('tipping'), 450); });
  const clear = () => { clearTimeout(timer); setTimeout(() => b.classList.remove('tipping'), 600); };
  b.addEventListener('pointerup', clear); b.addEventListener('pointerleave', clear); b.addEventListener('pointercancel', clear);
  return b;
}

export function createUI(app) {
  const root = h('div', 'mb-ui');
  document.body.appendChild(root);
  const labelLayer = h('div', 'mb-labels');
  root.appendChild(labelLayer);

  // —— 从托盘把图标拖到盘上（和点选并存）：往上拖出托盘就算；横滑仍是翻托盘 ——
  let dragEnd = -1e9;
  function trayDrag(b, kind) {
    let d = null;
    const over = (e) => e.clientY > tray.getBoundingClientRect().top;
    const finish = (phase) => (e) => {
      if (!d || d.id !== e.pointerId) return;
      const was = d;
      d = null;
      if (!was.on) return;
      dragEnd = performance.now();
      app.trayDrag(phase, kind, e, over(e));
    };
    b.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || d) return;
      d = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, touch: e.pointerType !== 'mouse' };
      if (!d.touch) b.setPointerCapture?.(e.pointerId);
    });
    b.addEventListener('pointermove', (e) => {
      if (!d || d.id !== e.pointerId) return;
      if (!d.on) {
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (Math.hypot(dx, dy) < 10) return;
        if (d.touch && -dy < Math.abs(dx) * 0.6) { d = null; return; }        // 横着走是翻托盘
        d.on = true;
        b.setPointerCapture?.(e.pointerId);
        app.trayDrag('start', kind, e, true);
      }
      app.trayDrag('move', kind, e, over(e));
    });
    b.addEventListener('pointerup', finish('end'));
    b.addEventListener('pointercancel', finish('cancel'));
    b.addEventListener('dragstart', (e) => e.preventDefault());
  }

  // —— 托盘 ——
  const tray = h('div', 'mb-tray hit');
  const scroll = h('div', 'scroll');
  const itemBtns = {};
  for (const k of ITEM_ORDER) {
    const b = h('button', 'mb-item', `<span class="sticker">${ITEM_ICONS[k]}</span>`);
    b.dataset.kind = k;
    b.title = ITEMS[k].name;
    b.setAttribute('aria-label', ITEMS[k].name);
    b.addEventListener('click', () => { if (performance.now() < dragEnd + 120) return; app.selectKind(k); });
    trayDrag(b, k);
    itemBtns[k] = b;
    scroll.appendChild(b);
  }
  // 放不下时右缘（左缘）渐隐加一个小箭头，提示可以横滑。只是画上去的，不接点击：露出的半个图标照样点得到
  const more = h('span', 'mb-more', '<i></i>'), less = h('span', 'mb-more left', '<i></i>');
  function trayEdges() {
    const max = scroll.scrollWidth - scroll.clientWidth;
    tray.classList.toggle('more-r', max > 4 && scroll.scrollLeft < max - 4);
    tray.classList.toggle('more-l', max > 4 && scroll.scrollLeft > 4);
  }
  scroll.addEventListener('scroll', trayEdges, { passive: true });
  window.addEventListener('resize', trayEdges);
  tray.append(scroll, less, more);
  root.appendChild(tray);
  requestAnimationFrame(trayEdges);

  // —— 撤销 / 重做 / 橡皮 ——
  const tools = h('div', 'mb-tools');
  const undoB = brassButton('undo', BTN_ICONS.undo);
  const redoB = brassButton('redo', BTN_ICONS.redo);
  const eraseB = brassButton('erase', BTN_ICONS.erase);
  const weatherB = brassButton('weather', BTN_ICONS.weather);
  weatherB.addEventListener('click', () => (sheet.classList.contains('open') && sheet.dataset.kind === 'weather' ? closeSheet() : openSheet('weather')));
  undoB.addEventListener('click', () => app.undo());
  redoB.addEventListener('click', () => app.redo());
  eraseB.addEventListener('click', () => app.setTool(app.state().tool === 'erase' ? null : 'erase'));
  const listenB = h('button', 'mb-listen hit mb-hidden', `<span class="ico"><svg viewBox="0 0 24 24" fill="none" stroke="#F2C76A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18 V5 L19 3 V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg></span>听听看`);
  listenB.addEventListener('click', () => app.listen());
  const cap = h('span', 'mb-cap', '0/36');
  tools.append(undoB, redoB, eraseB, weatherB, listenB, cap);
  root.appendChild(tools);

  // —— 右上：图鉴 ——
  const top = h('div', 'mb-top');
  const journalB = brassButton('journal', BTN_ICONS.journal);
  journalB.addEventListener('click', () => (journal.classList.contains('open') ? closeJournal() : openJournal()));
  top.appendChild(journalB);
  root.appendChild(top);

  // —— 钻研抽屉（天气在托盘上方那一行，不在这里） ——
  const drawer = h('div', 'mb-drawer closed');
  const handle = h('button', 'mb-handle hit');
  handle.setAttribute('aria-label', '抽屉');
  const rack = h('div', 'rack hit');
  const D = {
    wire: brassButton('wire', BTN_ICONS.wire),
    speed: brassButton('speed', BTN_ICONS.speed),
    scale: brassButton('scale', BTN_ICONS.scale5),
    songs: brassButton('songs', BTN_ICONS.songs),
    boxes: brassButton('boxes', BTN_ICONS.boxes),
    labels: brassButton('labels', BTN_ICONS.labels),
  };
  D.speed.insertAdjacentHTML('beforeend', '<span class="badge">2</span>');
  D.wire.addEventListener('click', () => app.setTool(app.state().tool === 'wire' ? null : 'wire'));
  D.speed.addEventListener('click', () => app.cycleSpeed());
  D.scale.addEventListener('click', () => app.toggleScale());
  D.songs.addEventListener('click', () => openSheet('songs'));
  D.boxes.addEventListener('click', () => openSheet('boxes'));
  D.labels.addEventListener('click', () => app.toggleLabels());
  // 每个圆钮下面两个字：不用长按也知道是什么
  for (const k of ['wire', 'speed', 'scale', 'songs', 'boxes', 'labels']) {
    const cell = h('div', 'mb-cell');
    cell.append(D[k], h('span', 'lab', BUTTON_TIP[k]));
    rack.appendChild(cell);
  }
  handle.addEventListener('click', () => setDrawer(drawer.classList.contains('closed')));
  drawer.append(handle, rack);
  root.appendChild(drawer);

  // —— 名牌（一次一张）、提示条、放不上的纸签 ——
  const plates = h('div', 'mb-plates');
  const toastEl = h('div', 'mb-toast');
  const denyEl = h('div', 'mb-deny');
  // 选中的东西的浮条、奇观差一点的纸签、一次性的手势示意
  const barEl = h('div', 'mb-bar hit mb-hidden'), whisperEl = h('div', 'mb-whisper'), gestureEl = h('div', 'mb-gesture mb-hidden');
  root.append(barEl, whisperEl, gestureEl);
  root.append(plates, toastEl, denyEl);

  // —— 曲子 / 盒子小卡 ——
  const sheet = h('div', 'mb-sheet hit');
  root.appendChild(sheet);

  // —— 手账 ——
  const journal = h('div', 'mb-journal hit');
  root.appendChild(journal);
  let page = 'reactions', openItem = null;

  const tag = h('div', 'mb-tag mb-hidden');
  root.appendChild(tag);

  const ghost = h('div', 'mb-ghost sticker mb-hidden');
  root.appendChild(ghost);
  let ghostKind = null;
  /** 将要放下的东西：一枚贴纸图标悬在落点上方；kind 为 null 时隐藏 */
  function setGhost(kind, x, y) {
    if (kind !== ghostKind) {
      ghostKind = kind;
      ghost.classList.toggle('mb-hidden', !kind);
      if (kind) ghost.innerHTML = ITEM_ICONS[kind];
    }
    if (kind) ghost.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }

  // ============ 行为 ============
  function setDrawer(open) {
    drawer.classList.toggle('closed', !open);
    app.onDrawer?.(open);
  }

  // 名牌：一次一张，每张停 3.5 秒，逐条出；一次带出超过三条时，其余合成最后一张「另有 N 处」。点名牌翻到图鉴那一格。
  // 左端两个图标就是这次的起因与结果（journal.pairs），箭头从起因指向结果；没有记录的旧图鉴退回属性图标。
  const MAX_PLATES = 3, DWELL = 3500;
  let plateQ = [], live = null, moreN = 0, shown = 0;
  const fresh = new Set();               // 图鉴里还没看过的新格子
  const pairIcons = (pair) => `<span class="pair"><span class="sticker">${ITEM_ICONS[pair[0]]}</span><i></i><span class="sticker">${ITEM_ICONS[pair[1]]}</span></span>`;
  const leftText = () => { const n = plateQ.length + moreN; return n ? `还有 ${n}` : ''; };
  function dropPlate(el, fly) {
    if (el.gone) return;
    el.gone = true;
    clearTimeout(el.timer);
    el.classList.remove('show');
    if (fly) el.classList.add('fly');
    setTimeout(() => {
      el.remove();
      if (live === el) live = null;
      if (fly && !journalB.classList.contains('mb-hidden')) { journalB.classList.remove('hop'); void journalB.offsetWidth; journalB.classList.add('hop'); }
      pumpPlates();
    }, 340);
  }
  function addPlate(cls, html, onTap, ms, fly) {
    const el = live = h('button', 'mb-plate hit ' + cls, html);
    el.addEventListener('click', () => { onTap(); dropPlate(el, false); });
    plates.appendChild(el);
    void el.offsetWidth;
    el.classList.add('show');
    el.timer = setTimeout(() => dropPlate(el, fly), ms);
  }
  function pumpPlates() {
    if (live) { const c = live.querySelector('.n'); if (c) c.textContent = leftText(); return; }
    if (plateQ.length) {
      const id = plateQ.shift();
      shown++;
      const isW = id[0] === 'W';
      const t = isW ? WONDER_TEXT[id] : REACTION_TEXT[id];
      const pair = app.journal().pairs[id];
      const icons = pair ? pairIcons(pair) : (t.attrs || ['light']).map((a) => `<span>${ATTR_ICONS[a]}</span>`).join('');
      addPlate(isW ? 'big' : '', `<span class="ic">${icons}</span><span><b>${t.name}</b> · ${t.line}</span><small class="n">${leftText()}</small>`, () => openJournal(isW ? 'wonders' : 'reactions', id), DWELL + (isW ? 700 : 0), true);
    } else if (moreN) {
      const n = moreN;
      moreN = 0;
      addPlate('more', `另有 ${n} 处，看图鉴`, () => openJournal('reactions'), DWELL, false);
    } else shown = 0;
  }
  function showPlates(ids) {
    if (!ids.length) return;
    toastEl.classList.remove('show');
    for (const id of ids) {
      fresh.add(id);
      // 奇观插到最前、正在出的那张让位（要对齐亮起）；这一串已经有三张的，其余并进「另有」
      if (id[0] === 'W') { plateQ.unshift(id); if (live && !live.classList.contains('big')) dropPlate(live, true); } else if (shown + plateQ.length < MAX_PLATES) plateQ.push(id); else moreN++;
    }
    pumpPlates();
  }
  const showPlate = (id) => showPlates([id]);

  // —— 选中的东西的浮条：移动 / 拿走 / 换成手上的 ——
  let barSig = '';
  const barBtn = (id, html, label) => `<button data-b="${id}" aria-label="${label}">${html}</button>`;
  barEl.addEventListener('click', (e) => { const b = e.target.closest('[data-b]'); if (b) app.bar[b.dataset.b](); });
  /** { x, top, foot（屏幕）, moving, swap: 手上的种类 | null }；null 收起 */
  function setBar(s) {
    barEl.classList.toggle('mb-hidden', !s);
    if (!s) return;
    const sig = `${s.moving}:${s.swap}`;
    if (sig !== barSig) {
      barSig = sig;
      barEl.innerHTML = s.moving
        ? `<span class="say">点一个空格放下</span>${barBtn('move', '不挪了', '不挪了')}`
        : barBtn('move', BTN_ICONS.move + '移动', '移动') + barBtn('remove', BTN_ICONS.away + '拿走', '拿走') + (s.swap ? barBtn('swap', `换成<span class="sticker">${ITEM_ICONS[s.swap]}</span>`, '换成手上的') : '');
    }
    const w = barEl.offsetWidth / 2 + 8, H = barEl.offsetHeight, dock = tools.getBoundingClientRect().top;
    const x = Math.min(window.innerWidth - w, Math.max(w, s.x));
    // 放在头顶上方；上面放不下就放到脚下
    let y = s.top - 14 - H;
    if (y < 60) y = s.foot + 22;
    y = Math.min(dock - H - 8, Math.max(60, y));
    barEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateX(-50%)`;
  }

  // —— 奇观差一点：一句话的纸签 ——
  let whisperTimer = 0;
  function whisper(text, ms = 3600) {
    whisperEl.textContent = text;
    whisperEl.classList.add('show');
    clearTimeout(whisperTimer);
    whisperTimer = setTimeout(() => whisperEl.classList.remove('show'), ms);
  }
  function placeWhisper(x, y) {
    const w = whisperEl.offsetWidth / 2 + 10;
    const top = live ? live.getBoundingClientRect().bottom + 10 : 70;
    whisperEl.style.left = Math.min(window.innerWidth - w, Math.max(w, x)).toFixed(1) + 'px';
    whisperEl.style.top = Math.min(tools.getBoundingClientRect().top - 60, Math.max(top, y - 46)).toFixed(1) + 'px';
  }

  // —— 一次性的手势示意：图标从托盘拖到盘面上。演三遍，一碰就收 ——
  let gestureTimer = 0;
  function gesture(kind, x, y) {
    const b = itemBtns[kind].getBoundingClientRect();
    gestureEl.innerHTML = `<span class="spot"></span><span class="go"><span class="sticker">${ITEM_ICONS[kind]}</span><span class="hand">${HAND_ICON}</span></span>`;
    const st = gestureEl.style;
    st.setProperty('--x0', (b.x + b.width / 2).toFixed(0) + 'px'); st.setProperty('--y0', (b.y + b.height / 2).toFixed(0) + 'px');
    st.setProperty('--x1', x.toFixed(0) + 'px'); st.setProperty('--y1', y.toFixed(0) + 'px');
    gestureEl.classList.remove('mb-hidden');
    clearTimeout(gestureTimer);
    gestureTimer = setTimeout(hideGesture, 7000);
    window.addEventListener('pointerdown', hideGesture, true);
  }
  function hideGesture() { clearTimeout(gestureTimer); gestureEl.classList.add('mb-hidden'); gestureEl.innerHTML = ''; window.removeEventListener('pointerdown', hideGesture, true); }
  /** 离开「自己摆」：浮条、纸签、手势示意一起收起 */
  function hideHints() { hideGesture(); setBar(null); clearTimeout(whisperTimer); whisperEl.classList.remove('show'); }


  let denyTimer = 0;
  /** 放不上：手指上方一张纸签，抖一下 */
  function deny(x, y, text) {
    denyEl.textContent = text;
    denyEl.classList.remove('show');
    const w = window.innerWidth, half = denyEl.offsetWidth / 2 + 8;
    denyEl.style.left = Math.min(w - half, Math.max(half, x)) + 'px';
    denyEl.style.top = Math.max(64, y - 30) + 'px';
    void denyEl.offsetWidth;
    denyEl.classList.add('show');
    clearTimeout(denyTimer);
    denyTimer = setTimeout(() => denyEl.classList.remove('show'), 1500);
  }

  let toastTimer = 0;
  function toast(msg, ms = 1600) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  function hintDrawer() { handle.classList.remove('shake'); void handle.offsetWidth; handle.classList.add('shake'); }

  function openSheet(kind) {
    closeJournal();
    if (kind === 'weather') { openWeather(); return; }
    const list = kind === 'songs' ? SONGS.map((s) => ({ id: s.id, name: s.name, note: s.credit })) : READY_BOXES.map((b) => ({ id: b.id, name: b.name, note: '' }));
    sheet.innerHTML = `<h3>${kind === 'songs' ? '现成曲子' : '现成盒子'}<button class="mb-x" aria-label="关">${BTN_ICONS.close}</button></h3><div class="row"></div>`;
    const row = sheet.querySelector('.row');
    for (const it of list) {
      const c = h('button', 'mb-card', `${it.name}${it.note ? `<small>${it.note}</small>` : ''}`);
      c.addEventListener('click', () => { if (kind === 'songs') app.loadSong(it.id); else app.loadReady(it.id); closeSheet(); });
      row.appendChild(c);
    }
    sheet.querySelector('.mb-x').addEventListener('click', closeSheet);
    sheet.dataset.kind = kind;
    sheet.classList.add('open');
  }
  function openWeather() {
    const cur = app.state().theme;
    setTimeout(() => app.prepareThemes(), 260);          // 等小卡滑出来再烘，免得动画卡住
    sheet.innerHTML = `<h3>天气<button class="mb-x" aria-label="关">${BTN_ICONS.close}</button></h3><div class="row four"></div>`;
    const row = sheet.querySelector('.row');
    THEMES.forEach((t, i) => {
      const c = h('button', 'mb-card sky' + (i === cur ? ' on' : ''), `<span class="pic">${THEME_ICONS[i] || ''}</span>${t.name}<small>${THEME_LINE[i] || ''}</small>`);
      c.setAttribute('aria-pressed', String(i === cur));
      c.addEventListener('click', () => {
        app.setTheme(i);
        row.querySelectorAll('.mb-card').forEach((x, k) => { x.classList.toggle('on', k === i); x.setAttribute('aria-pressed', String(k === i)); });
      });
      row.appendChild(c);
    });
    sheet.querySelector('.mb-x').addEventListener('click', closeSheet);
    sheet.dataset.kind = 'weather';
    sheet.classList.add('open');
  }
  function closeSheet() { sheet.classList.remove('open'); }

  // —— 手账三页 ——
  let focusId = null;
  const foundCell = (id, t, day, cls = '', pair = null) => `<button class="mb-stamp found ${cls}${fresh.has(id) ? ' new' : ''}${focusId === id ? ' focus' : ''}" data-id="${id}" aria-label="${t.name}，再演一遍"><span class="seal">${day}</span>${pair ? pairIcons(pair) : ''}<b>${t.name}</b><small>${t.line}</small><span class="again">${BTN_ICONS.play}再演一遍</span></button>`;
  function replay(id) {
    const r = app.replay(id);
    if (r && r.ok) {
      if (window.innerWidth < 760 || window.innerHeight > window.innerWidth) closeJournal();
      toast(r.where === 'example' ? '盘上没有，演个小例子' : '看圈出来的这一处', 2400);
    }
    return r;
  }
  function renderJournal() {
    const J = app.journal();
    const tabs = [['items', '东西'], ['reactions', '反应'], ['wonders', '奇观']]
      .map(([k, n]) => `<button class="tab${page === k ? ' on' : ''}" data-p="${k}">${n}</button>`).join('');
    let body = '';
    if (page === 'items') {
      body = '<div class="grid five">' + ITEM_ORDER.map((k) => {
        const met = J.meet[k] || [];
        const all = J.partners[k] || [];
        const dots = openItem === k
          ? `<div class="meet">${all.map((p) => (met.includes(p) ? `<span class="sticker" style="width:14px;height:14px">${ITEM_ICONS[p]}</span>` : '<i></i>')).join('')}</div>`
          : `<small>${met.filter((p) => all.includes(p)).length}/${all.length}</small>`;
        return `<div class="mb-stamp item" data-k="${k}"><span class="sticker">${ITEM_ICONS[k]}</span>${ITEMS[k].name}${dots}</div>`;
      }).join('') + '</div>';
    } else if (page === 'reactions') {
      const found = Object.keys(J.reactions).length;
      body = '<div class="grid">' + Object.keys(REACTION_TEXT).map((id) => {
        const t = REACTION_TEXT[id];
        if (J.reactions[id]) return foundCell(id, t, J.reactions[id], '', J.pairs[id]);
        // 发现 4 条露一个属性图标，6 条再浮出半句谜面
        const hint = found >= 4 ? `<span class="attr">${ATTR_ICONS[t.attrs[0]]}</span>` : '';
        const riddle = found >= 6 ? `<small>${REACTION_RIDDLE[id]}</small>` : '';
        return `<div class="mb-stamp${riddle ? ' riddle' : ''}" data-id="${id}"><span class="q">?</span>${hint}${riddle}</div>`;
      }).join('') + '</div>';
    } else {
      body = '<div class="grid two">' + Object.keys(WONDER_TEXT).map((id) => {
        const t = WONDER_TEXT[id];
        if (J.wonders[id]) return foundCell(id, t, J.wonders[id], 'wonder', J.pairs[id]);
        // 已发现它用到的任意一条反应就给谜面（评审汇总第 6 节）；流星雨不靠反应，图鉴出现即给
        const ready = !t.needs.length || t.needs.some((n) => J.reactions[n]);
        return `<div class="mb-stamp wonder" data-id="${id}"><span class="q">?</span>${ready ? `<small>${t.riddle}</small>` : ''}</div>`;
      }).join('') + '</div>';
    }
    journal.innerHTML = `<div class="tabs">${tabs}<button class="mb-x" aria-label="关">${BTN_ICONS.close}</button></div>
      <div class="page">${body}</div>
      <div class="foot">最长连锁 ${J.longest} 步　·　反应 ${Object.keys(J.reactions).length}/12<small>图鉴存在这个浏览器里，换浏览器或清数据会丢。</small></div>`;
    journal.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => { page = b.dataset.p; renderJournal(); }));
    journal.querySelector('.mb-x').addEventListener('click', closeJournal);
    journal.querySelectorAll('.mb-stamp.found').forEach((b) => b.addEventListener('click', () => { fresh.delete(b.dataset.id); replay(b.dataset.id); }));
    journal.querySelectorAll('.mb-stamp.item').forEach((b) => b.addEventListener('click', () => { openItem = openItem === b.dataset.k ? null : b.dataset.k; renderJournal(); }));
  }
  /** 打开手账；给 id 时翻到那一格并闪一下 */
  function openJournal(p, id = null) {
    if (p) page = p;
    focusId = id;
    closeSheet();
    renderJournal();
    journal.classList.add('open');
    journalB.classList.remove('has-dot');
    if (id) journal.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  function closeJournal() { if (!journal.classList.contains('open')) return; journal.classList.remove('open'); focusId = null; fresh.clear(); }

  function refresh() {
    const s = app.state();
    for (const k of ITEM_ORDER) itemBtns[k].classList.toggle('on', s.kind === k && !s.tool);
    cap.textContent = `${s.count}/${MAX_ITEMS}`;
    cap.classList.toggle('full', s.count >= MAX_ITEMS);
    undoB.disabled = !s.canUndo;
    redoB.classList.toggle('mb-hidden', !s.canRedo);
    eraseB.classList.toggle('on', s.tool === 'erase');
    listenB.classList.toggle('mb-hidden', !s.editing);
    D.wire.classList.toggle('on', s.tool === 'wire');
    D.labels.classList.toggle('on', !!s.labels);
    D.speed.querySelector('.badge').textContent = String(s.speed + 1);
    D.speed.querySelector('svg').style.transform = `rotate(${(s.speed - 1) * 22}deg)`;
    D.scale.innerHTML = (s.scale === 'hepta' ? BTN_ICONS.scale7 : BTN_ICONS.scale5) + `<span class="tip">${BUTTON_TIP.scale}</span><span class="dot"></span>`;
    journalB.classList.toggle('mb-hidden', !s.journalVisible);
    if (journal.classList.contains('open')) renderJournal();
  }

  /** 拉线纸签：屏幕坐标 x, y；text 为 null 时隐藏 */
  function setTag(x, y, text, bad = false) {
    if (text == null) { tag.classList.add('mb-hidden'); return; }
    tag.classList.remove('mb-hidden');
    tag.classList.toggle('bad', bad);
    tag.textContent = text;
    tag.style.left = x + 'px'; tag.style.top = y + 'px';
  }

  /** 盘面上的字：[{ x, y, text }]（屏幕坐标），null 清空 */
  const labelPool = [];
  function setLabels(list) {
    const n = list ? list.length : 0;
    while (labelPool.length < n) { const s = h('span'); labelLayer.appendChild(s); labelPool.push(s); }
    for (let i = 0; i < labelPool.length; i++) {
      const s = labelPool[i];
      if (i >= n) { s.style.display = 'none'; continue; }
      const L = list[i];
      s.style.display = ''; s.textContent = L.text; s.style.left = L.x + 'px'; s.style.top = L.y + 'px';
    }
  }

  function revealJournal(withDot = true) {
    if (!journalB.classList.contains('mb-hidden')) return;
    journalB.classList.remove('mb-hidden');
    journalB.classList.add('enter');
    void journalB.offsetWidth;
    journalB.classList.remove('enter');
    journalB.classList.toggle('has-dot', withDot);
  }

  refresh();
  return {
    root, refresh, showPlate, showPlates, setBar, whisper, placeWhisper, gesture, hideHints, get whispering() { return whisperEl.classList.contains('show'); }, deny, replay, toast, hintDrawer, setDrawer, setGhost, openSheet, closeSheet, openJournal, closeJournal, setTag, setLabels, revealJournal,
    /** 画面下方被托盘占掉的高度（CSS 像素），画面层据此摆盒子 */
    bottomInset() {
      const b = tray.getBoundingClientRect();
      return b.height ? Math.round(window.innerHeight - b.top + (window.innerWidth < window.innerHeight ? 14 : 2)) : 0;
    },
    get drawerOpen() { return !drawer.classList.contains('closed'); },
    get journalOpen() { return journal.classList.contains('open'); },
    /** 界面占屏（自动化验收用）：底部合计高度、各块矩形 */
    layout() {
      const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
      const vis = (el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed';
      const parts = { tray: r(tray), tools: r(tools), drawer: r(drawer), handle: r(handle), rack: r(rack), sheet: sheet.classList.contains('open') ? r(sheet) : null, journal: journal.classList.contains('open') ? r(journal) : null, undo: r(undoB), weather: r(weatherB), bar: barEl.classList.contains('mb-hidden') ? null : r(barEl), journalBtn: vis(journalB) ? r(journalB) : null };
      const H = window.innerHeight;
      // 底部合计：托盘、撤销橡皮一行、抽屉把手（抽屉打开后的竖排按钮贴右缘，不算底部条）
      const topOfBottom = Math.min(parts.tray.y, parts.tools.y, parts.handle.y);
      return { ...parts, bottomShare: +((H - topOfBottom) / H).toFixed(3), viewport: [window.innerWidth, H] };
    },
  };
}
