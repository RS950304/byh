// [resize·r12] 选中立件 · 调大小（整体 / 宽 / 高）：脚下一圈细金线 + 三个控制柄 + 旁边一张小明信片（三条滑条 + 还原）。
//   全是 DOM 叠层（不新增着色程序）；几何、罩内上限、撤销由 main.js 的 host 给：
//     host.frame(p)    → { F, T, M, S, ring } 屏幕点（像素）：F 脚心、T 顶、M 半高、S 半高处朝屏幕右的外缘；ring = [[x, y, front], …] 脚下一圈
//     host.size(p)     → { s, w, h }               host.limits(p) → { s, w, h } 各项此刻能到的上限（罩边 / 范围，取较小）
//     host.apply(p, z) 实时改（拖动中连续值）      host.begin(p) / host.end(p, changed) 一步撤销的开头 / 结尾（end 里存盘）
//     host.editable() / host.shown(p)（拖着挪的时候藏起来）/ host.alive(p) / host.name(p)
//   手感：
//     - 拖柄是比例映射：柄一直在手指下面。斜角 = 整体等比，侧边 = 宽（水平两个方向一起），顶上 = 高。
//     - 越过上限：立件停在上限，柄带阻尼再跟出去一点；松手弹回。刚碰到上限那一下金圈一亮（手机轻震一下）。
//     - 拖动中取连续值（顺），松手吸到 0.04 一档（链接里存的就是档，见 codec3.js）。
//     - 一次拖拽 / 一次滑条 / 一次捏合 / 还原，各算一步撤销。
//   prefers-reduced-motion：不弹、不亮、过渡缩到 0.1 秒（样式在 postcard.css 的 [resize·r12] 段）。
import { PROP_SIZE } from '../contract.js';

const AX = ['s', 'w', 'h'];
const AX_NAME = { s: '整体', w: '宽', h: '高' };
const RANGE = { s: PROP_SIZE.s, w: PROP_SIZE.w, h: PROP_SIZE.h };
const STEP = PROP_SIZE.step;
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const TOP_MIN = 64, SIDE_MIN = 36, GAP = 16;     // 控制柄离立件的最小外伸（像素）：立件在屏上很小时三个柄也不挤在一起（热区 44px）
const RUB = 26, RUB_K = 80;                      // 越过上限后柄的阻尼：最多再跟出去 26 像素
const q2 = (v) => Math.round(v * 100) / 100;
const lvl = (v) => q2(Math.round(v / STEP) * STEP);
const fmt = (v) => { const t = q2(v).toFixed(2).replace(/0$/, ''); return `${t}×`; };

function el(tag, cls, attrs = {}) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}
const SVGNS = 'http://www.w3.org/2000/svg';

export function createResize({ host }) {
  // —— DOM ——
  const root = el('div', 'rz', { id: 'rz', 'aria-hidden': 'true' });
  const svg = document.createElementNS(SVGNS, 'svg'); svg.setAttribute('class', 'rz-svg');
  const mk = (cls) => { const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('class', cls); svg.appendChild(p); return p; };
  const ringBackGlow = mk('rz-ring-glow back'), ringBack = mk('rz-ring back'), ringGlow = mk('rz-ring-glow'), ringFront = mk('rz-ring'), frame = mk('rz-frame');
  root.appendChild(svg);
  const H = {};
  for (const [ax, cls, label] of [['s', 'rz-c', '拖动调整体大小'], ['w', 'rz-w', '拖动调宽'], ['h', 'rz-t', '拖动调高']]) {
    const b = el('button', `rz-h ${cls}`, { type: 'button', 'aria-label': label, title: `${AX_NAME[ax]}（拖动）`, 'data-ax': ax });
    b.appendChild(el('i'));
    root.appendChild(b);
    H[ax] = b;
  }
  const chip = el('div', 'rz-chip');
  root.appendChild(chip);
  document.body.appendChild(root);

  const card = el('div', 'rz-card', { id: 'sizecard', role: 'group', 'aria-label': '调大小' });
  const hd = el('div', 'rz-hd');
  const title = el('b', 'rz-tt');
  hd.appendChild(title);
  // [edit·b2] 手机：卡片挪到底部手持条的位置，一行「小灯　整体 / 宽 / 高」+ 一条滑条，旁边「还原」「拿走」（电脑照旧三条滑条）
  const seg = el('div', 'rz-seg', { role: 'tablist' });
  let axSel = 's';
  const segB = {};
  for (const ax of AX) { const b = el('button', 'rz-sg', { type: 'button', 'data-ax': ax, role: 'tab' }); b.textContent = AX_NAME[ax]; b.addEventListener('click', () => { axSel = ax; paintSeg(); }); seg.appendChild(b); segB[ax] = b; }
  hd.appendChild(seg);
  card.appendChild(hd);
  const rows = {};
  for (const ax of AX) {
    const row = el('label', 'rz-row', { 'data-ax': ax });
    const lb = el('span', 'rz-lb'); lb.textContent = AX_NAME[ax];
    const trk = el('span', 'rz-trk');
    const inp = el('input', '', { type: 'range', min: String(RANGE[ax][0]), max: String(RANGE[ax][1]), step: String(STEP), 'aria-label': AX_NAME[ax] });
    const cap = el('i', 'rz-cap', { title: '再大就出边了（玻璃罩 / 岛沿）' });
    trk.append(inp, cap);
    const out = el('output', 'rz-val');
    row.append(lb, trk, out);
    card.appendChild(row);
    rows[ax] = { row, inp, cap, out };
  }
  const ft = el('div', 'rz-ft');
  const reset = el('button', 'rz-reset', { type: 'button' });
  reset.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5" /><path d="M2.6 2.6v2.9h2.9" /></svg><span>还原</span>';
  ft.appendChild(reset);
  const take = el('button', 'rz-take', { type: 'button' });   // [edit·b2] 拿走（一步撤销）
  take.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.4 4.5V3h3.2v1.5M4.6 4.5l.6 8.5h5.6l.6-8.5" /></svg><span>拿走</span>';
  take.hidden = !host.remove;
  take.addEventListener('click', () => { if (!sel || !host.remove) return; const p = sel; clear(); host.remove(p); });
  ft.appendChild(take);
  card.appendChild(ft);
  function paintSeg() { for (const ax of AX) { segB[ax].classList.toggle('on', ax === axSel); segB[ax].setAttribute('aria-selected', String(ax === axSel)); rows[ax].row.classList.toggle('act', ax === axSel); } }
  document.body.appendChild(card);
  // 卡片和柄上的按下不给场景（画布的拖动在 canvas 上；这里只是保险，挡掉滚轮缩放）
  for (const t of ['wheel', 'touchstart']) card.addEventListener(t, (e) => e.stopPropagation(), { passive: true });

  // —— 状态 ——
  let sel = null, drag = null, slide = null, pinch = null, side = 1, popT = 0, limHit = false, springT = 0;
  let lim = { s: RANGE.s[1], w: RANGE.w[1], h: RANGE.h[1] }, limKey = '';
  const cur = () => host.size(sel);
  const atOne = (z) => z.s === 1 && z.w === 1 && z.h === 1;
  function limits(force = false) {
    const z = cur(), k = `${sel.id}:${sel.x}:${sel.z}:${sel.fitY}:${z.s}:${z.w}:${z.h}:${host.growKey ? host.growKey(sel) : ''}`;
    if (force || k !== limKey) { limKey = k; lim = host.limits(sel); }
    return lim;
  }
  /** 吸到档上；吸上去超了上限就退一档（不吸进玻璃里） */
  function snapAx(ax, v, hi) {
    let q = lvl(v);
    if (q > hi + 1e-9) q = q2(q - STEP);
    return Math.max(RANGE[ax][0], Math.min(RANGE[ax][1], q));
  }

  function select(p) {
    if (!p || p === sel) { if (p) popT = 0; return; }
    endAll();
    sel = p; limKey = ''; popT = REDUCED ? 0 : 0.42;
    title.textContent = host.name(p);
    axSel = 's'; paintSeg();                           // [edit·b2]
    root.classList.add('on'); card.classList.add('on');
    root.classList.remove('pop'); void root.offsetWidth; if (!REDUCED) root.classList.add('pop');
    syncCard(true);
  }
  function clear() {
    if (!sel) return;
    endAll();
    sel = null;
    root.classList.remove('on', 'pop', 'lim', 'dragging'); card.classList.remove('on');
    chip.classList.remove('on');
  }
  /** 正在拖 / 滑 / 捏的那一下：收尾（撤销一步） */
  function endAll() {
    if (drag) finishDrag(true);
    if (slide) { host.end(sel, changedFrom(slide.z0)); slide = null; }
    if (pinch) pinchEnd();
  }
  const changedFrom = (z0) => { const z = cur(); return z.s !== z0.s || z.w !== z0.w || z.h !== z0.h; };

  // —— 拖柄 ——
  let geo = null;                                   // 这一帧的屏幕几何（layout 算；拖的时候按下那一刻的冻住）
  function onDown(e) {
    const ax = e.currentTarget.dataset.ax;
    if (!sel || !geo || e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    endAll();
    e.currentTarget.setPointerCapture(e.pointerId);
    host.begin(sel);
    const z0 = { ...cur() };
    drag = { ax, id: e.pointerId, z0, g: { ...geo }, rub: 0, k: 1, hit: false };
    limits(true);
    root.classList.add('dragging');
    H[ax].classList.add('act');
    showChip(ax);
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const g = drag.g, ax = drag.ax;
    const P = { x: e.clientX, y: e.clientY };
    let k, L;                                       // k = 新值 / 按下时的值；L = 这条轴上「值翻倍」走多少像素
    if (ax === 'h') { L = g.hpx; k = (dot(sub(P, g.F), g.a) - g.oT) / L; }
    else if (ax === 'w') { L = g.wpx; k = (dot(sub(P, g.M), g.b) - g.oS) / L; }
    else { const d = add(mul(g.a, g.hpx), mul(g.b, g.wpx)); L = len(d); k = dot(sub(sub(sub(P, g.F), mul(g.a, g.oT)), mul(g.b, g.oS)), d) / (L * L); }
    const v0 = drag.z0[ax], raw = v0 * k;
    const lo = RANGE[ax][0], hi = Math.max(lo, Math.min(RANGE[ax][1], lim[ax]));
    const v = Math.max(lo, Math.min(hi, raw));
    // 越界的部分（像素）→ 阻尼：最多再跟出去 RUB
    const overPx = (raw - v) / v0 * L;
    drag.rub = overPx ? Math.sign(overPx) * RUB * Math.tanh(Math.abs(overPx) / RUB_K) : 0;
    const hitNow = raw > hi + 1e-6 && hi < RANGE[ax][1] - 1e-6;      // 碰到的是边（玻璃罩 / 岛沿），不是范围的头
    if (hitNow && !drag.hit) { buzz(); }
    drag.hit = hitNow;
    root.classList.toggle('lim', hitNow && !REDUCED);
    host.apply(sel, { ...drag.z0, [ax]: v });
    showChip(ax, hitNow);
  }
  function onUp(e) { if (drag && e.pointerId === drag.id) finishDrag(e.type === 'pointercancel'); }
  function finishDrag(cancel) {
    const d = drag; drag = null;
    if (!d) return;
    H[d.ax].classList.remove('act');
    root.classList.remove('dragging', 'lim');
    if (cancel) host.apply(sel, d.z0);
    else { const z = cur(); host.apply(sel, { ...z, [d.ax]: snapAx(d.ax, z[d.ax], lim[d.ax]) }); }
    host.end(sel, changedFrom(d.z0));
    if (d.rub && !REDUCED) { springT = 0.32; root.classList.add('spring'); }
    chip.classList.remove('on');
    syncCard();
  }
  for (const ax of AX) {
    H[ax].addEventListener('pointerdown', onDown);
    H[ax].addEventListener('pointermove', onMove);
    H[ax].addEventListener('pointerup', onUp);
    H[ax].addEventListener('pointercancel', onUp);
    H[ax].addEventListener('lostpointercapture', (e) => onUp({ pointerId: e.pointerId, type: 'pointerup' }));
    H[ax].addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function buzz() {
    if (!REDUCED) { ringFront.classList.remove('flash'); void ringFront.getBoundingClientRect(); ringFront.classList.add('flash'); }
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) { /* 没有就算了 */ }
  }
  function showChip(ax, hit = false) {
    const z = cur();
    chip.textContent = `${AX_NAME[ax]} ${fmt(z[ax])}${hit ? ' · 到边了' : ''}`;   // 边 = 玻璃罩，或岛沿（放大不许比 1× 更伸出地块）
    chip.classList.add('on');
    chip.classList.toggle('hit', hit);
    chip.dataset.ax = ax;
  }

  // —— 手机：在选中的立件上双指捏合 = 整体（main.js 判定按在它身上，调 pinchBegin / pinchMove / pinchEnd） ——
  function pinchBegin() {
    if (!sel) return false;
    endAll();
    host.begin(sel);
    pinch = { z0: { ...cur() } };
    limits(true);
    root.classList.add('dragging');
    showChip('s');
    return true;
  }
  function pinchMove(ratio) {
    if (!pinch) return;
    const lo = RANGE.s[0], hi = Math.max(lo, Math.min(RANGE.s[1], lim.s));
    const raw = pinch.z0.s * ratio, v = Math.max(lo, Math.min(hi, raw));
    const hit = raw > hi + 1e-6 && hi < RANGE.s[1] - 1e-6;
    if (hit && !pinch.hit) buzz();
    pinch.hit = hit;
    root.classList.toggle('lim', hit && !REDUCED);
    host.apply(sel, { ...pinch.z0, s: v });
    showChip('s', hit);
  }
  function pinchEnd() {
    const pz = pinch; pinch = null;
    if (!pz || !sel) return;
    const z = cur();
    host.apply(sel, { ...z, s: snapAx('s', z.s, lim.s) });
    host.end(sel, changedFrom(pz.z0));
    root.classList.remove('dragging', 'lim');
    chip.classList.remove('on');
    syncCard();
  }

  // —— 小明信片：滑条 ——
  for (const ax of AX) {
    const { inp, cap } = rows[ax];
    inp.addEventListener('input', () => {
      if (!sel) return;
      if (!slide) { endAll(); host.begin(sel); slide = { z0: { ...cur() } }; limits(true); }
      let v = q2(+inp.value);
      const hi = lim[ax];
      if (v > hi + 1e-9) {                           // 拖过了边：停在边上（滑条也弹回去），那道刻痕亮一下
        v = snapAx(ax, hi, hi); inp.value = String(v);
        if (!REDUCED) { cap.classList.remove('bump'); void cap.offsetWidth; cap.classList.add('bump'); }
      }
      host.apply(sel, { ...cur(), [ax]: v });
      paintRow(ax);
    });
    inp.addEventListener('change', () => { if (slide && sel) { host.end(sel, changedFrom(slide.z0)); slide = null; limits(true); syncCard(); } });
  }
  reset.addEventListener('click', () => {
    if (!sel || atOne(cur())) return;
    endAll();
    host.begin(sel);
    const z0 = { ...cur() };
    host.apply(sel, { s: 1, w: 1, h: 1 });
    host.end(sel, changedFrom(z0));
    if (!REDUCED) { root.classList.remove('pop'); void root.offsetWidth; root.classList.add('pop'); popT = 0.42; }
    syncCard(true);
  });
  card.addEventListener('keydown', (e) => { if (e.key === 'Escape') { clear(); e.stopPropagation(); } });

  function paintRow(ax) {
    const { inp, cap, out } = rows[ax];
    const [lo, hi] = RANGE[ax], v = sel ? cur()[ax] : +inp.value;   // 显示实际值（拖柄时是连续值；滑条自己会吸到档上）
    const fv = (v - lo) / (hi - lo), fc = (Math.min(hi, Math.max(lo, lim[ax])) - lo) / (hi - lo);
    inp.style.setProperty('--vf', fv.toFixed(4));    // 金色填到滑块中心；罩边以外的一截画成淡斜纹（postcard.css）
    inp.style.setProperty('--cf', fc.toFixed(4));
    cap.style.setProperty('--cf', fc.toFixed(4));
    cap.hidden = lim[ax] >= hi - 1e-6;
    out.textContent = fmt(v);
  }
  function syncCard(force = false, keepLim = false) {
    if (!sel) return;
    if (!keepLim) limits(force);                     // 拖柄 / 捏合中：上限用按下那一刻的（夹的就是它）
    const z = cur();
    for (const ax of AX) {
      const { inp } = rows[ax];
      if (!(slide && document.activeElement === inp) && Math.abs(+inp.value - z[ax]) > 1e-6) inp.value = String(q2(z[ax]));
      paintRow(ax);
    }
    reset.disabled = atOne(z);
  }

  // —— 每帧：跟着立件摆金圈、柄、小卡 ——
  function layout(dt) {
    const fr = host.frame(sel);
    if (!fr) { root.classList.add('hide'); card.classList.add('hide'); geo = null; return; }
    root.classList.remove('hide'); card.classList.remove('hide');
    const F = fr.F, T = fr.T, M = fr.M, S = fr.S;
    let a = sub(T, F), hpx = len(a); a = hpx > 0.5 ? mul(a, 1 / hpx) : { x: 0, y: -1 }; hpx = Math.max(hpx, 1);
    let b = sub(S, M), wpx = len(b); b = wpx > 0.5 ? mul(b, 1 / wpx) : { x: 1, y: 0 }; wpx = Math.max(wpx, 1);
    const oT = drag ? drag.g.oT : Math.max(GAP, TOP_MIN - hpx), oS = drag ? drag.g.oS : Math.max(GAP, SIDE_MIN - wpx);
    geo = { F, M, a, b, hpx, wpx, oT, oS };
    const top = add(F, mul(a, hpx + oT)), sideP = add(M, mul(b, wpx + oS)), corner = add(top, mul(b, wpx + oS));
    const pos = { h: top, w: sideP, s: corner };
    if (drag && drag.rub) {                          // 阻尼：越界那一截让柄带着跟出去一点
      const dir = drag.ax === 'h' ? a : drag.ax === 'w' ? b : norm(add(mul(a, hpx), mul(b, wpx)));
      pos[drag.ax] = add(pos[drag.ax], mul(dir, drag.rub));
    }
    for (const ax of AX) H[ax].style.transform = `translate(${pos[ax].x.toFixed(1)}px, ${pos[ax].y.toFixed(1)}px)`;
    // 金圈（后半淡、前半亮）+ 柄之间一道细框（顶 → 斜角 → 侧边）
    const ring = fr.ring || [];
    const runs = { true: '', false: '' };
    let lastF = null;
    for (let i = 0; i < ring.length; i++) {             // 连成折线：前后交界处断开（一段一个子路径）
      const p = ring[i], q = ring[(i + 1) % ring.length], f = p[2] && q[2] ? 'true' : 'false';
      if (f !== lastF) runs[f] += `M${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
      runs[f] += `L${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
      lastF = f;
    }
    ringFront.setAttribute('d', runs.true); ringGlow.setAttribute('d', runs.true);
    ringBack.setAttribute('d', runs.false); ringBackGlow.setAttribute('d', runs.false);
    frame.setAttribute('d', `M${top.x.toFixed(1)} ${top.y.toFixed(1)}L${corner.x.toFixed(1)} ${corner.y.toFixed(1)}L${sideP.x.toFixed(1)} ${sideP.y.toFixed(1)}`);
    if (drag) { const P = pos[drag.ax]; chip.style.transform = `translate(${(P.x + 18).toFixed(0)}px, ${(P.y - 34).toFixed(0)}px)`; }
    else if (pinch) chip.style.transform = `translate(${(top.x - 40).toFixed(0)}px, ${(top.y - 40).toFixed(0)}px)`;
    placeCard([top, corner, sideP, F, ...ring.map((r) => ({ x: r[0], y: r[1] }))]);
    if (springT > 0) { springT -= dt; if (springT <= 0) root.classList.remove('spring'); }
    if (popT > 0) { popT -= dt; if (popT <= 0) root.classList.remove('pop'); }
  }
  function placeCard(pts) {
    const cw = card.offsetWidth || 220, ch = card.offsetHeight || 160;
    const phone = innerWidth < 640;
    let x, y;
    const dockTop = host.dockTop ? host.dockTop() : innerHeight;
    card.classList.toggle('phone', phone);
    if (phone) {                                     // [edit·b2] 手机：底部手持条的位置（原来在顶上，212 高，盖住罩子上半）
      const w = Math.min(560, innerWidth - 16);
      card.style.width = `${w}px`;
      x = (innerWidth - w) / 2;
      y = innerHeight - (card.offsetHeight || ch) - Math.max(8, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sab')) || 0);
    } else {
      card.style.width = '';
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
      const fitR = x1 + 28 + cw <= innerWidth - 12, fitL = x0 - 28 - cw >= 12;
      if (side > 0 && !fitR && fitL) side = -1; else if (side < 0 && !fitL && fitR) side = 1;   // 有回差：不在两边来回跳
      x = side > 0 ? x1 + 28 : x0 - 28 - cw;
      x = Math.max(12, Math.min(innerWidth - 12 - cw, x));
      y = (y0 + y1) / 2 - ch / 2;
      y = Math.max(12, Math.min(dockTop - 14 - ch, y));
    }
    card.style.left = `${Math.round(x)}px`; card.style.top = `${Math.round(y)}px`;
  }

  function update(dt = 0.016) {
    if (!sel) return;
    if (!host.alive(sel) || !host.editable()) { clear(); return; }
    if (!host.shown(sel)) { root.classList.add('hide'); card.classList.add('hide'); geo = null; return; }   // 拖着挪：藏起来，放下了再出来
    if (!slide) syncCard(false, !!(drag || pinch));   // 拖柄 / 捏合时小卡上的数跟着走
    layout(dt);
  }

  return {
    select, clear, update, pinchBegin, pinchMove, pinchEnd,
    get sel() { return sel; },
    get busy() { return !!(drag || slide || pinch || springT > 0 || popT > 0); },
    get dragging() { return !!(drag || pinch); },
    /** 自测：控制柄此刻的屏幕位置 */
    handles() { const o = {}; for (const ax of AX) { const r = H[ax].getBoundingClientRect(); o[ax] = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; } return o; },
    get limits() { return sel ? { ...limits(true) } : null; },
    root, card,
  };
}

const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
const add = (p, q) => ({ x: p.x + q.x, y: p.y + q.y });
const mul = (p, k) => ({ x: p.x * k, y: p.y * k });
const dot = (p, q) => p.x * q.x + p.y * q.y;
const len = (p) => Math.hypot(p.x, p.y);
const norm = (p) => { const l = len(p) || 1; return { x: p.x / l, y: p.y / l }; };
