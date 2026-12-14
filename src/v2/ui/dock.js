// [ui·r12] 底部界面（冬夜玻璃 · 明信片）：分类页签、横排明信片、笔刷大小气泡、素材挂载、给相机量界面的实际占位。
//   [fb·p2a] 「更多」取消；页签加「外观」「背景」（卡片点了马上换，不改手里的工具，由 main.js 处理 data-pick）；只有选中的页签带剪影；窄屏页签横滑。
//   结构在 v2.html（#ui 里三块 .pnl），样式在 postcard.css。按钮的点击仍由 main.js 的 #ui 点击处理（data-tool / data-act）。
//   - 页签：只露当前类别的明信片（.pc.off = 不在本类）；选中别的类的工具（Esc、代码里 selectTool）时页签自动跟过去。
//   - 解锁：按钮上的 hidden 照旧由 main.js 管；一类全藏着时，这一类的页签也藏。
//   - 相机：inset() 给出各块面板的屏幕矩形，camera.js 把它们当障碍让开；演出 / 封存过程中用演出前量的那一份，界面收起不会让盒子跳。
//   - 素材：public/ui/postcard/ 里的位图到了就挂上（ART 表），没有就用 CSS / SVG 占位。

const ART_BASE = 'ui/postcard/';
/** 素材清单（Codex 出图，见 design_notes.md §11）。ready = false 时一张都不去取（避免 404 刷控制台）
 *  [perf·12-06] 全部用 WebP（同名 .png 是原图，留作底稿、不上线）：开场那批 2.5MB → 约 0.4MB，画面看不出差别 */
export const ART = {
  ready: true,                                         // 12-04 素材已到（public/ui/postcard/manifest.json，42 张）
  bg: { surface: 'bg_ground.webp', terrain: 'bg_terrain.webp', decor: 'bg_props.webp', life: 'bg_life.webp', look: 'bg_props.webp', bg: 'bg_terrain.webp' },   // [fb·p2a] 外观 / 背景两页借用摆件 / 地形的底纸
  sil: { surface: 'sil_ground.webp', terrain: 'sil_terrain.webp', decor: 'sil_props.webp', life: 'sil_life.webp', look: 'sil_look.webp', bg: 'sil_bg.webp' },
  /** [fb·p2a] 外观卡、背景卡（data-pick / data-v）：礼盒款、钥匙柄是 Codex 画的小图；背景卡是真实背景的虚化缩略图 */
  look: { style: ['look_walnut.webp', 'look_ebony.webp', 'look_peacock.webp'], handle: ['key_ring.webp', 'key_heart.webp'], bg: ['bg_warm.webp', 'bg_snowfield.webp', 'bg_town.webp', 'bg_table.webp', 'bg_window.webp', 'bg_studio.webp'] },   // [fb·p3] 按链接下标
  it: (tool) => `it_${tool === 'lights' ? 'garland' : tool}.webp`,
  frost: 'frost_corner.webp', paper: 'paper.webp', grain: 'glass_grain.webp',
  sealWhole: 'seal_whole.webp', sealBroken: 'seal_broken.webp', stamp: 'stamp_musicbox.webp',
  song: (i) => `song_${i}.webp`, howto: (i) => `howto_${i}.webp`, persona: 'persona_frame.webp',
};
const artCache = new Map();
/** 取一张素材：成功 → 可用的 url，失败 / 还没到 → null */
export function art(file) {
  if (!ART.ready || !file) return Promise.resolve(null);
  if (artCache.has(file)) return artCache.get(file);
  const url = new URL(ART_BASE + file, document.baseURI).href;
  const p = new Promise((res) => { const im = new Image(); im.onload = () => res(url); im.onerror = () => res(null); im.src = url; });
  artCache.set(file, p);
  return p;
}
export const artUrl = (file) => new URL(ART_BASE + file, document.baseURI).href;
/**
 * [fb·12-07] 图在路上时给个样子（.img-wait：扫光 + 落雪），到了淡入（apply(url) 由调用方挂：背景图或 img.src），
 * 没取到隔 1.5 秒再试一次，还不行就写一句 failText（.img-fail）。返回 Promise<url | null>
 */
export function waitImg(el, url, apply, failText = '图没加载出来') {
  el.classList.add('img-wait');
  const once = (u) => new Promise((res) => { const im = new Image(); im.onload = () => res(u); im.onerror = () => res(null); im.src = u; });
  return once(url).then((u) => u || new Promise((r) => setTimeout(r, 1500)).then(() => once(url + (url.includes('?') ? '&' : '?') + 'r=1'))).then((u) => {
    el.classList.remove('img-wait');
    if (u) { apply(u); el.classList.add('img-in'); } else { el.dataset.fail = failText; el.classList.add('img-fail'); }
    return u;
  });
}

const SIZE_NAMES = [[0.8, '小'], [1.4, '中'], [9, '大']];
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createDock({ onLayout, onTray } = {}) {   // [cam·B4] onTray(open, cat)：手机托盘升起 / 收起
  const ui = document.getElementById('ui');
  const tabs = [...ui.querySelectorAll('.tab')];
  const cards = [...ui.querySelectorAll('.pc')];
  const track = ui.querySelector('.track'), wrap = ui.querySelector('.trackwrap');
  const cats = tabs.map((t) => t.dataset.cat);
  let cat = cats[0];

  // —— 页签 ——
  function visibleCards(c = cat) { return cards.filter((b) => b.dataset.cat === c && !b.hidden); }
  function setCat(c, { animate = true, dir = 0 } = {}) {
    if (!cats.includes(c)) return;
    const prev = cat; cat = c;
    for (const t of tabs) { const on = t.dataset.cat === c; t.classList.toggle('on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); }
    { const t = tabs.find((x) => x.dataset.cat === c), box = t && t.parentElement; if (box) requestAnimationFrame(() => { if (!(box.scrollWidth > box.clientWidth + 2)) return; const l = t.offsetLeft - box.offsetLeft, r = l + t.offsetWidth; if (l < box.scrollLeft) box.scrollLeft = l - 8; else if (r > box.scrollLeft + box.clientWidth) box.scrollLeft = r - box.clientWidth + 24; }); }   // [fb·p2a] 横滑的页签：选中的滚进来（[p24·加载] 量宽也挪进那一帧：不在这里强制排版）
    const d = dir || (cats.indexOf(c) >= cats.indexOf(prev) ? 1 : -1);
    let i = 0;
    for (const b of cards) {
      const on = b.dataset.cat === c;
      b.classList.toggle('off', !on);
      b.classList.remove('in');
      if (on && animate && prev !== c && !REDUCED) { b.style.setProperty('--i', i++); b.style.setProperty('--dx', `${d * 6}px`); void b.offsetWidth; b.classList.add('in'); }
    }
    track.scrollLeft = 0;
    const sel = cards.find((b) => b.dataset.cat === c && b.classList.contains('on'));
    if (sel) requestAnimationFrame(() => reveal(sel, false));
    requestAnimationFrame(overflow);
    requestAnimationFrame(() => tabsOvf());   // [fb·p2a]
  }
  // [cam·B4] 手机：页签行常驻，明信片那一排是按需的托盘——点一个页签托盘升起来，再点同一个收起；电脑照旧只换类
  for (const t of tabs) t.addEventListener('click', () => {
    if (!stacked.matches) { setCat(t.dataset.cat); return; }
    if (trayOpen && cat === t.dataset.cat) { setTray(false); return; }
    setCat(t.dataset.cat); setTray(true);
  });
  /** 一类里的按钮全藏着（还没解锁）：页签也藏 */
  function syncTabs() {
    for (const t of tabs) t.hidden = !cards.some((b) => b.dataset.cat === t.dataset.cat && !b.hidden);
    if (tabs.find((t) => t.dataset.cat === cat)?.hidden) { const f = tabs.find((t) => !t.hidden); if (f) setCat(f.dataset.cat, { animate: false }); }
    overflowSoon();
  }
  new MutationObserver(syncTabs).observe(track, { attributes: true, subtree: true, attributeFilter: ['hidden'] });

  // —— 横排：超出就露箭头（电脑）/ 尾部渐隐（手机） ——
  // [p24·加载] 读 scrollWidth 会强制整页排版。启动时各线一张张改卡片的 hidden（每改一批 MutationObserver 就回调一次），
  //   以前每次都当场量一遍（手机 4× 降速合计约 0.8 秒）。改成合到下一帧量一次：箭头 / 渐隐的类名晚一帧落定（此时加载屏还盖着），结果一样
  let ovfQ = 0;
  function overflowSoon() { if (!ovfQ) ovfQ = requestAnimationFrame(() => { ovfQ = 0; overflow(); }); }
  function overflow() {
    const ovf = track.scrollWidth > track.clientWidth + 2;
    wrap.classList.toggle('ovf', ovf);
    wrap.classList.toggle('at-start', track.scrollLeft <= 2);
    wrap.classList.toggle('at-end', !ovf || track.scrollLeft >= track.scrollWidth - track.clientWidth - 2);
  }
  track.addEventListener('scroll', overflow, { passive: true });
  const step = () => { const b = visibleCards()[0]; return b ? (b.offsetWidth + 8) * 2 : 150; };
  ui.querySelector('.arr.l').addEventListener('click', () => track.scrollBy({ left: -step() }));
  ui.querySelector('.arr.r').addEventListener('click', () => track.scrollBy({ left: step() }));
  // 横滑只在轨道里生效，不传给场景（main.js 的画布拖动挂在 canvas 上；这里挡掉滚轮缩放）
  track.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && wrap.classList.contains('ovf')) { track.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  /** 选中的那张滚进可视范围 */
  function reveal(b, smooth = true) {
    const l = b.offsetLeft - track.offsetLeft, r = l + b.offsetWidth, vl = track.scrollLeft, vr = vl + track.clientWidth;
    if (l < vl + 6) track.scrollTo({ left: l - 12, behavior: smooth ? 'smooth' : 'auto' });
    else if (r > vr - 6) track.scrollTo({ left: r - track.clientWidth + 28, behavior: smooth ? 'smooth' : 'auto' });
  }

  /** main.js 选了工具之后调：页签跟过去、滚进视野、勾选弹一下 */
  let lastTool = 'look';
  function sync(tool) {
    const b = cards.find((x) => x.dataset.tool === tool);
    if (b && tool !== 'erase' && b.dataset.cat !== cat) setCat(b.dataset.cat);   // 橡皮左边常用里也有：留在当前页
    if (b && b.dataset.cat === cat) { reveal(b); if (tool !== lastTool && !REDUCED) { b.classList.remove('pop-sel'); void b.offsetWidth; b.classList.add('pop-sel'); } }
    lastTool = tool;
    closePops();
    paintHand(tool);                                   // [cam·B4] 手持条：手里是什么
    if (tool === 'look') setTray(false);               // 放下了（含放歌、写信、Esc）：托盘收起
  }

  // —— 气泡：笔刷大小（[fb·p2a]「更多」已取消） ——
  const pops = { brush: [ui.querySelector('#brushbtn'), ui.querySelector('#brushpop')] };
  function setPop(name, on) {
    for (const [k, [btn, pop]] of Object.entries(pops)) { const o = k === name ? on : false; pop.classList.toggle('open', o); btn.setAttribute('aria-expanded', o ? 'true' : 'false'); }
  }
  function closePops() { setPop(null, false); }
  for (const [k, [btn, pop]] of Object.entries(pops)) btn.addEventListener('click', () => setPop(k, !pop.classList.contains('open')));
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#brushpop, #brushbtn')) closePops(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closePops(); });

  // —— 笔刷大小：标签上写「小 / 中 / 大」，滑条金色填充 ——
  const size = ui.querySelector('#size'), sizeLb = ui.querySelector('#brushsz');
  function paintSize() {
    const v = +size.value, p = (v - size.min) / (size.max - size.min) * 100;
    size.style.backgroundSize = `${p}% 100%`;
    sizeLb.textContent = SIZE_NAMES.find(([lim]) => v < lim)[1];
    for (const d of handDots) d.classList.toggle('on', SIZE_NAMES.find(([lim]) => v < lim)[1] === d.dataset.nm);   // [cam·B4] 手持条三档
  }
  // —— [cam·B4] 手机：托盘（明信片那一排）按需升起；手里有东西、托盘收着时是一条「手持条」：手里是什么、笔刷三档、橡皮、放下 ——
  //   主题（换景）挪进页签行最左一格；看、笔刷气泡、清空（并进主题里的「从空景开始」）不再单独占位；撤销、凑近是界面上沿的两颗浮钮
  const hand = ui.querySelector('.hand');
  const handDots = hand ? [...hand.querySelectorAll('.hd-dot')] : [];
  const handNm = hand && hand.querySelector('.hd-nm'), handIc = hand && hand.querySelector('.hd-ic');
  let trayOpen = false, trayH = 0;
  function setTray(on) {
    on = !!on && stacked.matches;
    if (on === trayOpen) return;
    trayOpen = on;
    ui.classList.toggle('tray-open', on);
    if (on) requestAnimationFrame(() => { overflow(); const r = measure(); if (r && trayOpen) trayH = innerHeight - Math.min(...r.rects.map((q) => q.top)); });
    if (onTray) onTray(on, cat);
  }
  function paintHand(tool) {
    const holding = tool !== 'look';
    ui.classList.toggle('holding', holding);
    if (!hand || !holding) return;
    const b = cards.find((x) => x.dataset.tool === tool);
    hand.classList.toggle('brush', !!b && (b.dataset.cat === 'surface' || b.dataset.cat === 'terrain'));
    if (handNm) handNm.textContent = b ? b.querySelector('.lb').textContent : '';
    if (handIc && b) { const src = b.querySelector('.pc-ic'); handIc.innerHTML = src ? src.innerHTML : ''; }
  }
  for (const d of handDots) d.addEventListener('click', () => { size.value = d.dataset.v; size.dispatchEvent(new Event('input', { bubbles: true })); });
  size.addEventListener('input', paintSize); paintSize();
  // 主题：手机在页签行最左；电脑回到左面板原位
  const sceneBtn = ui.querySelector('[data-act="scene"]'), sceneHome = sceneBtn && sceneBtn.parentElement, sceneNext = sceneBtn && sceneBtn.nextElementSibling;
  function placeScene() {
    if (!sceneBtn) return;
    const box = ui.querySelector('.tabs');
    if (stacked.matches) { if (sceneBtn.parentElement !== box) box.prepend(sceneBtn); sceneBtn.classList.add('tabx'); }
    else { if (sceneBtn.parentElement !== sceneHome) sceneHome.insertBefore(sceneBtn, sceneNext && sceneNext.parentElement === sceneHome ? sceneNext : null); sceneBtn.classList.remove('tabx'); }
  }

  // —— 相机用：界面的实际占位 ——
  const stacked = matchMedia('(max-width: 1000px)');
  placeScene();
  stacked.addEventListener('change', () => { placeScene(); if (!stacked.matches) setTray(false); });
  let cache = null, lastSig = '';
  // [cam·B4] 手机放歌时界面收成一条，球要缓缓落到居中（相机按实测走，不再用演出前那一份）；电脑照旧冻住
  const frozen = () => { const c = document.body.classList; return (!stacked.matches && (c.contains('performing') || c.contains('performed'))) || c.contains('rt-busy') || c.contains('rt-sealed'); };
  function measure() {
    if (getComputedStyle(ui).display === 'none') return null;
    const rects = [];
    const add = (el) => { const r = el.getBoundingClientRect(); if (r.width > 1 && r.height > 1) rects.push({ x0: Math.round(r.left), x1: Math.round(r.right), top: Math.round(r.top) }); };
    if (stacked.matches) add(ui);
    else for (const p of ui.querySelectorAll(':scope > .pnl')) add(p);
    return rects.length ? { rects } : null;
  }
  /** camera.js 要的：{ rects } | null。演出 / 封存时用之前量好的（界面收起不让盒子跳） */
  function inset() {
    if (frozen() && cache) return cache;
    const m = measure();
    if (m) cache = m;
    return m || cache;
  }
  function dockH() { const r = measure(); return r ? Math.max(...r.rects.map((q) => innerHeight - q.top)) : 0; }
  function check() {
    if (!frozen()) {
      const m = measure();
      const sig = m ? JSON.stringify(m.rects) : '';
      if (sig !== lastSig) { const first = !lastSig; lastSig = sig; cache = m; if (!first && onLayout) onLayout(); }
    }
    const h = dockH();
    if (h) document.documentElement.style.setProperty('--dock-h', `${Math.round(h)}px`);
    overflow();
  }
  new ResizeObserver(() => requestAnimationFrame(check)).observe(ui);
  addEventListener('resize', () => requestAnimationFrame(check));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => requestAnimationFrame(check));
  check();

  // —— 素材：到了就挂 ——
  const root = document.documentElement.style;
  for (const c of cats) art(ART.bg[c]).then((u) => { if (u) root.setProperty(`--pc-art-${c}`, `url("${u}")`); });
  for (const t of tabs) art(ART.sil[t.dataset.cat]).then((u) => { if (!u) return; const im = new Image(); im.src = u; im.alt = ''; t.querySelector('.sil').appendChild(im); t.classList.add('has-art'); });
  for (const b of cards) {
    const f = b.dataset.tool ? ART.it(b.dataset.tool) : b.dataset.pick ? (ART.look[b.dataset.pick] || [])[+b.dataset.v] : null;   // [fb·p2a] 外观 / 背景卡
    art(f).then((u) => { if (!u) return; const ic = b.querySelector('.pc-ic'); if (b.dataset.pick === 'bg') { ic.style.backgroundImage = `url("${u}")`; b.classList.add('has-art'); return; } const im = new Image(); im.src = u; im.alt = ''; im.draggable = false; ic.appendChild(im); b.classList.add('has-art'); });
  }
  // [fb·p2a] 页签横滑（≤ 370 宽放不下 6 个时）：右缘渐隐只在还能往右滑时出
  const tabsBox = ui.querySelector('.tabs');
  const tabsOvf = () => { const o = tabsBox.scrollWidth > tabsBox.clientWidth + 2; tabsBox.classList.toggle('ovf', o); tabsBox.classList.toggle('at-end', !o || tabsBox.scrollLeft >= tabsBox.scrollWidth - tabsBox.clientWidth - 2); };
  tabsBox.addEventListener('scroll', tabsOvf, { passive: true });
  addEventListener('resize', () => requestAnimationFrame(tabsOvf));
  requestAnimationFrame(tabsOvf);
  art(ART.frost).then((u) => { if (u) root.setProperty('--frost', `url("${u}")`); });
  art(ART.paper).then((u) => { if (u) root.setProperty('--paper-tex', `url("${u}")`); });
  art(ART.grain).then((u) => { if (u) root.setProperty('--grain', `url("${u}")`); });

  setCat(cat, { animate: false });
  syncTabs();
  return { setCat, sync, inset, measure, closePops, get cat() { return cat; }, check, paintSize,
    // [cam·B4] 手机：托盘、手持条
    get phone() { return stacked.matches; }, get tray() { return trayOpen; }, setTray,
    /** 手指碰了画面（刷、放、转）：托盘收成手持条 */
    collapse() { if (trayOpen) setTray(false); },
    /** 布置近景要从底下让出的高度：托盘升起时的整块界面（没量过就按「现在 + 一排明信片」估） */
    trayReserve() { const r = measure(); const now = r ? innerHeight - Math.min(...r.rects.map((q) => q.top)) : 120; return Math.max(now, trayH || now + (trayOpen ? 0 : 92)); },
  };
}

/** 弹出卡片的外框（墨绿玻璃 + 标题 + 关闭）：返回 { scrim, card, body, close } —— 选歌、外观、怎么玩、人格说明共用 */
export function makeCard({ id, title, onClose, cls = '' }) {
  const scrim = document.createElement('div');
  scrim.className = 'pcard-scrim'; if (id) scrim.id = id;
  scrim.setAttribute('role', 'dialog'); scrim.setAttribute('aria-label', title);
  const card = document.createElement('div'); card.className = `pcard ${cls}`.trim();
  const h = document.createElement('div'); h.className = 'pcard-h'; const hs = document.createElement('span'); hs.textContent = title; h.appendChild(hs);
  const x = document.createElement('button'); x.type = 'button'; x.className = 'pcard-x'; x.setAttribute('aria-label', '关闭');
  card.append(h, x);
  scrim.appendChild(card);
  document.body.appendChild(scrim);
  const close = () => { if (onClose) onClose(); else scrim.classList.remove('on'); };
  x.addEventListener('click', close);
  scrim.addEventListener('click', (e) => { if (e.target === scrim) close(); });
  for (const t of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'touchstart']) scrim.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
  return { scrim, card, title: h, x, close };
}
