// [fb·p2a] 欢迎卡 / 换景（docs/玩家反馈优化方案.html 二·1、二·2）：
//   first（第一次来、没有存盘；收礼人点「我也做一个」进来）：上排三步怎么玩，下排现成盒明信片（实拍缩略图 + 名字 + 一句话），末尾「从空景开始」。
//     手机分两页：第 1 页三步 +「挑一个盒子 →」/「就用这个」；第 2 页 2×3 现成盒（第 6 格 = 从空景开始）。
//   scene（左侧常驻「主题」，[fb·F1] 原「换景」）：只有现成盒那一页。
//   × / 「就用这个」= 留着现在的盒子。套用现成盒、从空景开始都交给壳（onPick / onEmpty：整盒换 + 「已换成「X」· 撤销」）。
import { makeCard, waitImg } from './dock.js';
import { stepFigures } from './howto.js';

const THUMB = (id) => new URL(`ui/presets/${id}.webp`, document.baseURI).href;
const phoneMQ = matchMedia('(max-width: 640px)');

export function createWelcome({ presets, onPick, onEmpty, onClose = null }) {
  let mode = 'first', current = null, page = 1;
  const C = makeCard({ id: 'welcome', title: '做一只八音盒', onClose: () => close() });
  const el = C.scrim, card = C.card;
  const back = document.createElement('button'); back.type = 'button'; back.className = 'wc-back'; back.textContent = '‹ 怎么玩';
  back.addEventListener('click', () => setPage(1));
  // —— 第 1 页：三步 ——
  const p1 = document.createElement('div'); p1.className = 'wc-page wc-p1';
  const steps = stepFigures(Object.assign(document.createElement('div'), { className: 'paper ht-paper wc-steps' }));
  const btns = document.createElement('div'); btns.className = 'wc-btns';
  const go = document.createElement('button'); go.type = 'button'; go.className = 'gbtn'; go.textContent = '挑一个盒子 →';
  const keep = document.createElement('button'); keep.type = 'button'; keep.className = 'gbtn sub'; keep.textContent = '就用这个';
  go.addEventListener('click', () => setPage(2));
  keep.addEventListener('click', () => close());
  btns.append(go, keep);
  p1.append(steps, btns);
  // —— 第 2 页：现成盒 ——
  const p2 = document.createElement('div'); p2.className = 'wc-page wc-p2';
  const h2 = document.createElement('div'); h2.className = 'wc-h2'; h2.textContent = '挑一个盒子开始';
  const grid = document.createElement('div'); grid.className = 'wc-grid';
  const cells = presets.map((p) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'wc-pc'; b.dataset.preset = p.id;
    const th = document.createElement('i'); th.className = 'wc-th';
    waitImg(th, THUMB(p.id), (u) => { th.style.backgroundImage = `url("${u}")`; }, '图没加载出来' + String.fromCharCode(10) + '点它照样能换');
    const nm = document.createElement('span'); nm.className = 'wc-nm'; nm.textContent = p.name;
    const ln = document.createElement('span'); ln.className = 'wc-ln'; ln.textContent = p.line;
    const now = document.createElement('span'); now.className = 'wc-now'; now.textContent = '现在这只'; now.hidden = true;
    b.append(th, nm, ln, now);
    b.addEventListener('click', () => pick(p));
    grid.appendChild(b);
    return { p, b, now };
  });
  const emptyCell = document.createElement('button'); emptyCell.type = 'button'; emptyCell.className = 'wc-pc wc-cell-empty';
  emptyCell.innerHTML = '<span>从空景开始</span>';
  emptyCell.addEventListener('click', () => empty());
  grid.appendChild(emptyCell);
  const foot = document.createElement('div'); foot.className = 'wc-foot';
  const emptyBtn = document.createElement('button'); emptyBtn.type = 'button'; emptyBtn.className = 'wc-empty'; emptyBtn.textContent = '从空景开始 →';
  emptyBtn.addEventListener('click', () => empty());
  // [edit·b1] A3：电脑上也有「就用这个」（手机第 1 页本来就有）：第一次来时留着现在这只
  const keepD = document.createElement('button'); keepD.type = 'button'; keepD.className = 'gbtn sub wc-keep'; keepD.textContent = '就用这个';
  keepD.addEventListener('click', () => close());
  foot.append(keepD, emptyBtn);
  p2.append(h2, grid, foot);
  card.append(back, p1, p2);

  function setPage(n) {
    page = n;
    p1.classList.toggle('on', n === 1); p2.classList.toggle('on', n === 2);
    el.classList.toggle('p2', n === 2);
    const t = C.title.querySelector('span');
    if (t) t.textContent = mode === 'scene' ? '主题' :   // [fb·F1] 「换景」改叫「主题」
      n === 2 && phoneMQ.matches ? '挑一个盒子' : '做一只八音盒';
  }
  function paint() {
    for (const c of cells) { const on = c.p.id === current; c.now.hidden = !on; c.b.classList.toggle('cur', on); }
  }
  function pick(p) {
    close(true);
    if (mode === 'first' && p.id === current) return;   // 第一次来点「炉边小夜」= 就用现在这只
    onPick(p);
    current = p.id;
  }
  function empty() { close(true); onEmpty(); current = null; }
  function open(m = 'first') {
    mode = m;
    el.classList.toggle('first', m === 'first'); el.classList.toggle('scene', m === 'scene');
    p1.hidden = m === 'scene';
    setPage(m === 'scene' || !phoneMQ.matches ? 2 : 1);
    p1.classList.toggle('on', m === 'first' && (page === 1 || !phoneMQ.matches));   // 电脑：两页同屏
    paint();
    if (m === 'first') steps.loadArt();               // [perf·12-06] 三步小图：第一次打开才取
    el.classList.add('on');
  }
  function close(picked = false) {
    if (!el.classList.contains('on')) return;
    el.classList.remove('on');
    if (onClose) onClose({ picked, mode });
  }
  phoneMQ.addEventListener?.('change', () => { if (el.classList.contains('on')) open(mode); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return {
    open, close, el,
    get isOpen() { return el.classList.contains('on'); },
    get page() { return page; },
    /** 现在这只是哪个现成盒（套用后记下；动过手 / 清空后由壳设成 null） */
    set current(id) { current = id; paint(); }, get current() { return current; },
  };
}
