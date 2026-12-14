// [melody] 选歌（E 旋律版，docs/m2-contract-changes/E-melody-spec.md §8.2、§7.1）：壳这一侧。
//
//   状态：pick = null（跟着盒子推荐）| 1..6（用户选过 / 链接里带来的）。没碰过选歌控件之前一直是 null，每次求值后按推荐放；
//         碰过就固定，和速度、外观一样跟着盒子存盘（codec3 的 SONG 字段，null 不写，老链接逐字节不变）。
//   resolve()：实际要放的歌（pick ?? 推荐），壳在 buildScore 里传给 music.setScore({ song })。
//   forLink(share)：写进链接的歌号。分享（复制链接 / 封存）时 null 先解析成推荐值，送出去的链接一定带歌号；存盘时 null 不写。
//   控件：速度旁边「♪ 歌名」，点开一排 6 首，推荐的那首带「推荐」；点一首 = 选中 + 试听（music.previewSong）。
//         只在「做」里出现：演出时跟着整行工具收起（body.performing），收礼页没有工具栏。
//   放下 / 挪动立件（停着时）：试听它那一小节的旋律 + 它的花样（music.preview(kind, band, step)）。
//
// 推荐：优先用引擎的 songs.js（suggestSong / SONGS，E 线搬进 src/v2/music/songs.js 后自动接上），没有就用 §8.1 的同一张表（下面 SUGGEST）。
import { SONG_KNOWN } from '../contract.js';
import { makeCard, art, ART } from './dock.js';   // [ui·r12]

// E 线的歌数据（还没交付时为空对象：import.meta.glob 找不到文件不报错）
const ENGINE = Object.values(import.meta.glob('../music/songs.js', { eager: true }))[0] || null;

/** 歌号 → 名字（引擎的 SONGS 有就用它的；顺序 = 歌号） */
const FALLBACK_NAMES = ['平安夜', '铃儿响叮当', '我们祝你圣诞快乐', '糖梅仙子之舞', '钟声颂', '绿袖子'];
function songNames() {
  const out = FALLBACK_NAMES.slice(0, SONG_KNOWN);
  const S = ENGINE && ENGINE.SONGS;
  if (S) for (const s of Object.values(S)) if (s && Number.isInteger(s.id) && s.id >= 1 && s.id <= SONG_KNOWN && s.name) out[s.id - 1] = s.name;
  return out;
}

// —— §8.1 推荐 ——
const SILENT = new Set(['guest', 'lights', 'bird', 'squirrel', 'cottage', 'plum']);   // [scene·r2] 主题大件     // 不出声的立件不算件数（小住客、灯串、小鸟）
// react 求值结果 ground[] 的编码（react/evaluate.js）：0 无 1 草 2 雪 3 水 4 花 5 路 6 融水 7 冰
const G = { GRASS: 1, SNOW: 2, WATER: 3, FLOWER: 4, PATH: 5, MELT: 6, ICE: 7 };
/** 盒子 → 推荐特征：各地面占刷过格子的比例（花算草、融水算水）、发声件数、各种类件数、奇观 */
export function songFeatures(result) {
  const f = { snow: 0, grass: 0, water: 0, path: 0, ice: 0, flower: 0, flowerShare: 0, n: 0, k: {}, top: (result && result.top) || null, brushed: 0 };
  if (!result) return f;
  const c = new Array(8).fill(0);
  if (result.ground) for (let i = 0; i < result.ground.length; i++) c[result.ground[i]]++;
  const tot = c[G.GRASS] + c[G.SNOW] + c[G.WATER] + c[G.FLOWER] + c[G.PATH] + c[G.MELT] + c[G.ICE];
  f.brushed = tot;
  if (tot) {
    f.snow = c[G.SNOW] / tot; f.grass = (c[G.GRASS] + c[G.FLOWER]) / tot; f.water = (c[G.WATER] + c[G.MELT]) / tot;
    f.path = c[G.PATH] / tot; f.ice = c[G.ICE] / tot; f.flower = c[G.FLOWER] / tot;   // flower = 花占刷过格子的比例（引擎 suggestSong 的口径）
    f.flowerShare = c[G.GRASS] + c[G.FLOWER] ? c[G.FLOWER] / (c[G.GRASS] + c[G.FLOWER]) : 0;
  }
  for (const s of Object.values(result.propStates || {})) {
    f.k[s.kind] = (f.k[s.kind] || 0) + 1;
    if (!SILENT.has(s.kind) && !(s.states || []).includes('hung')) f.n++;   // 挂在树顶的星不单独出声
  }
  f.k.bridge = (result.bridges || []).length;           // 小桥是派生的（xB），不是立件
  return f;
}
const SUGGEST = [   // §8.1，平分取靠前的
  [1, (f, k) => 2 * f.snow + (f.n <= 8 ? 1 : 0) + 0.3 * k('lamp') + 0.5 * k('star')],
  [2, (f, k) => 2 * f.path + 0.4 * (k('stone') + k('bridge')) + (f.n >= 14 ? 1 : 0) + 0.5 * f.grass],
  [3, (f, k) => 1.2 * f.grass + 0.5 * k('gift') + 0.2 * k('tree') + (f.n >= 10 ? 0.5 : 0)],
  [4, (f, k) => 1.5 * f.ice + 0.6 * k('lily') + 0.3 * k('star') + (f.grass > 0 && f.flower >= 0.5 * f.grass ? 0.8 : 0)],
  [5, (f, k) => 1.5 * f.snow + 0.4 * k('snowman') + (f.n >= 14 ? 1 : 0)],
  [6, (f, k) => 2.2 * f.water + 0.4 * k('bird') + (f.n <= 12 ? 0.8 : 0)],
];
function suggestLocal(f) {
  if (f.top === 'eve') return 1;
  if (f.top === 'aurora') return 5;
  if (f.top === 'festive') return 2;
  if (!f.brushed && !f.n) return 1;                      // 空盒子 = 平安夜
  const k = (x) => f.k[x] || 0;
  let best = 1, bs = -Infinity;
  for (const [id, fn] of SUGGEST) { const s = fn(f, k); if (s > bs + 1e-9) { bs = s; best = id; } }
  return best;
}
const validId = (id) => Number.isInteger(id) && id >= 1 && id <= SONG_KNOWN;

// [ui·r12] 样式搬到 postcard.css（选歌 = 墨绿玻璃框里一张信纸列表）；这里只留按钮跟推荐换歌时亮一下的那段
const NOTE_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.6 6.4v10.8c0 .7.8 1.1 1.4.7l8.2-5.4a.85.85 0 0 0 0-1.4L10 5.7c-.6-.4-1.4 0-1.4.7Z"/></svg>';
const GLYPH = ['夜', '铃', '乐', '梅', '钟', '袖'];
const PREVIEW_SEC = 5;                                 // 选歌试听大约 5 秒（music.previewSong）

/**
 * deps：
 *   bus, BUS
 *   getResult()      当前求值结果（推荐的依据）
 *   state()          'make' | 'listen' | 'receive'
 *   music()          music 对象或 null（第一次手势之前是 null）
 *   unlock()         手势里解锁音频（壳的 unlockAudio）
 *   withMusic(fn)    music 建好后执行
 *   rescore()        换谱并存盘（壳的 rescore(true)）
 *   speed            [fb·p1] { get() → 0..2, set(i) }：转速（原「更多 · 速度」），选歌卡底部一行「转速：慢 · 中 · 快」
 */
const SPEED_NAMES = ['慢', '中', '快'];   // [fb·p1]
// [edit·b1] 用户 12-08 拍板（第六节 5 = A + B）：没听过整首之前歌跟着推荐走，但每次换都说清楚（歌名旁 4 秒小签「这样摆更配《X》· 换回去」）；
//   听过一整首（拧满、放完）或亲手选过歌（选歌卡、小签上的「换回去」「留着原来的歌」）之后锁定，不再自动换。
//   锁定 = pick 固定成那一首（进存盘 / 链接），另在本机记一笔锁的是哪一首：本机还原 / 撤销回来还是这一首时仍算锁着。
const LOCK_KEY = 'mb.v2.songLock';
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* 隐私模式 */ } };
export function createSongUi({ bus, BUS, getResult, state, music, unlock, withMusic, rescore, speed = null }) {
  const names = songNames();
  let pick = null, locked = false;
  let memo = { result: undefined, id: 1 };
  function suggested() {
    const r = getResult();
    if (memo.result === r) return memo.id;
    const f = songFeatures(r);
    let id = null;
    try {
      if (ENGINE && typeof ENGINE.suggestSong === 'function') id = ENGINE.suggestSong(f);
      else { const m = music(); if (m && typeof m.suggest === 'function') id = m.suggest(f); }
    } catch (e) { console.warn('[melody] suggest 出错，改用壳的推荐表：', e); id = null; }
    if (!validId(id)) id = suggestLocal(f);
    memo = { result: r, id };
    return id;
  }
  // ?song=0：老的生成式音乐（自测 / 回归用，界面上不出选歌控件；规格 §8.2）
  const GENERATIVE = new URLSearchParams(location.search).get('song') === '0';
  const resolve = () => (GENERATIVE ? 0 : pick ?? suggested());

  // —— 控件 ——（[ui·r12] 按钮在 v2.html 音乐区 #songbtn；列表是一张弹出卡片）
  let btn = document.getElementById('songbtn');
  if (!btn) {
    btn = document.createElement('button'); btn.type = 'button'; btn.className = 'songname'; btn.id = 'songbtn'; btn.title = '选一首曲子';
    btn.innerHTML = '<span class="sg-nm"></span>';
    (document.querySelector('#ui .nowsong') || document.body).appendChild(btn);
  }
  if (GENERATIVE) btn.hidden = true;
  const origs = {};
  if (ENGINE && ENGINE.SONGS) for (const x of Object.values(ENGINE.SONGS)) if (x && x.id && x.orig) origs[x.id] = x.orig;
  const C = makeCard({ id: 'songs', title: '选一首歌', onClose: () => setOpen(false) });
  const pop = C.scrim;
  const paper = document.createElement('div'); paper.className = 'paper sg-list';
  paper.innerHTML = names.map((n, i) => `<button type="button" class="sg-it" data-song="${i + 1}"><span class="sg-thumb"><i>${GLYPH[i] || ''}</i></span><span class="sg-txt"><span class="sg-nm2"></span><span class="sg-sub"></span><span class="sg-wave">${'<i></i>'.repeat(14)}</span></span><span class="sg-play">${NOTE_SVG}</span><span class="sg-ck"></span></button>`).join('');
  for (const b of paper.querySelectorAll('.sg-it')) {
    const id = +b.dataset.song;
    b.querySelector('.sg-nm2').textContent = names[id - 1];
    b.querySelector('.sg-sub').textContent = origs[id] || '';
    b.setAttribute('aria-label', `${names[id - 1]}，点一下试听`);
  }
  // [perf·12-06] 六张曲子小图：列表第一次打开才取（开场不下）
  let thumbsAsked = false;
  function loadThumbs() {
    if (thumbsAsked) return; thumbsAsked = true;
    for (const b of paper.querySelectorAll('.sg-it')) art(ART.song(+b.dataset.song)).then((u) => { if (!u) return; const t = b.querySelector('.sg-thumb'); t.style.setProperty('--thumb', `url("${u}")`); t.classList.add('has-art'); });
  }
  const foot = document.createElement('div'); foot.className = 'sg-foot';
  const okBtn = document.createElement('button'); okBtn.type = 'button'; okBtn.className = 'gbtn'; okBtn.textContent = '就选这首';
  okBtn.addEventListener('click', () => setOpen(false));
  foot.appendChild(okBtn);
  const note = document.createElement('div'); note.className = 'sg-note'; note.textContent = '点一首先试听 · 拧钥匙听整首';
  // [fb·p1] 转速：曲子快慢（岛转速跟着变，存进链接）。切换 = 顺手试听当前这首
  const spRow = document.createElement('div'); spRow.className = 'sg-speed'; spRow.setAttribute('role', 'radiogroup'); spRow.setAttribute('aria-label', '转速');
  const spLb = document.createElement('span'); spLb.className = 'sg-sp-lb'; spLb.textContent = '转速：';
  spRow.appendChild(spLb);
  SPEED_NAMES.forEach((n, i) => {
    if (i) { const d = document.createElement('i'); d.className = 'sg-sp-dot'; d.textContent = '·'; d.setAttribute('aria-hidden', 'true'); spRow.appendChild(d); }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sg-sp'; b.dataset.speed = String(i); b.textContent = n; b.setAttribute('role', 'radio');
    spRow.appendChild(b);
  });
  spRow.addEventListener('click', (e) => {
    const b = e.target.closest('.sg-sp');
    if (!b || !speed || state() !== 'make') return;
    unlock();
    speed.set(+b.dataset.speed);
    const id = resolve();
    withMusic((m) => { if (typeof m.previewSong === 'function' && validId(id)) { try { m.previewSong(id); } catch (err) { console.warn('[melody] previewSong 出错：', err); } } });
  });
  if (!speed) spRow.hidden = true;
  C.card.append(paper, note, spRow, foot);
  let shownId = null, pvT = 0;
  function paint() {
    const cur = resolve(), sug = suggested();
    if (GENERATIVE) return;
    const sp = speed ? speed.get() : 1;                 // [fb·p1] 非「中」：歌名后带「· 快」
    btn.querySelector('.sg-nm').textContent = names[cur - 1];
    let spd = btn.querySelector('.sg-spd');            // 单独一个不收缩的小标：歌名长了被省略号截掉，「· 快」还在
    if (!spd) { spd = document.createElement('span'); spd.className = 'sg-spd'; btn.querySelector('.sg-nm').after(spd); }
    spd.textContent = sp !== 1 ? `· ${SPEED_NAMES[sp]}` : '';
    spd.hidden = sp === 1;
    btn.setAttribute('aria-label', `曲子：${names[cur - 1]}，转速${SPEED_NAMES[sp]}`);
    for (const b of spRow.querySelectorAll('.sg-sp')) { const on = +b.dataset.speed === sp; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
    for (const b of paper.querySelectorAll('.sg-it')) {
      const id = +b.dataset.song;
      b.classList.toggle('on', id === cur);
      if (id !== cur) b.classList.remove('previewing');
      const nm = b.querySelector('.sg-nm2');
      let tag = nm.querySelector('.sg-tag');
      if (id === sug && !tag) { tag = document.createElement('span'); tag.className = 'sg-tag'; tag.textContent = '推荐'; nm.appendChild(tag); }
      else if (id !== sug && tag) tag.remove();
    }
    if (shownId != null && shownId !== cur && pick == null) {   // 跟推荐换了歌：按钮亮一下，[edit·b1] 再出一枚 4 秒小签说清楚为什么换、给「换回去」
      btn.classList.remove('pulse'); void btn.offsetWidth; btn.classList.add('pulse');
      if (state() === 'make') showTip(cur, shownId);
    }
    shownId = cur;
  }
  // —— [edit·b1] 推荐换歌的小签：「这样摆更配《X》· 换回去」，4 秒 ——
  const tip = document.createElement('div'); tip.id = 'sgtip'; tip.setAttribute('role', 'status');
  const tipTx = document.createElement('span'), tipBack = document.createElement('button');
  tipBack.type = 'button'; tipBack.className = 'tst-act'; tipBack.textContent = '换回去';
  tip.append(tipTx, ' · ', tipBack);
  document.body.appendChild(tip);
  for (const t of ['pointerdown', 'pointerup']) tip.addEventListener(t, (e) => e.stopPropagation());
  let tipT = 0, tipPrev = null;
  function placeTip() {
    const r = btn.getBoundingClientRect(), host = innerWidth <= 1000 ? document.getElementById('ui') : btn.closest('.pnl');
    const top = host ? host.getBoundingClientRect().top : r.top;
    const w = tip.offsetWidth || 200, x = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    tip.style.left = `${Math.round(x)}px`; tip.style.top = `${Math.round(top - (tip.offsetHeight || 32) - 10)}px`;
  }
  function showTip(cur, prev) {
    tipPrev = prev;
    tipTx.textContent = `这样摆更配《${names[cur - 1]}》`;
    tip.classList.add('on'); placeTip();
    clearTimeout(tipT); tipT = setTimeout(hideTip, 4000);
  }
  function hideTip() { tip.classList.remove('on'); clearTimeout(tipT); }
  tipBack.addEventListener('click', () => { if (tipPrev != null && state() === 'make') keep(tipPrev); hideTip(); });
  bus.on(BUS.EDIT_BEGIN, (e) => { if (e && e.source !== 'brush' && e.source !== 'prop') hideTip(); });
  bus.on('app:state', ({ state: s }) => { if (s !== 'make') hideTip(); });
  const open = () => pop.classList.contains('on');
  function setOpen(on) {
    pop.classList.toggle('on', on); btn.classList.toggle('on', on);
    if (on) { loadThumbs(); paint(); const sel = paper.querySelector('.sg-it.on'); if (sel) requestAnimationFrame(() => sel.scrollIntoView({ block: 'nearest' })); }
  }
  btn.addEventListener('click', () => { if (state() !== 'make') return; setOpen(!open()); });
  paper.addEventListener('click', (e) => {
    const b = e.target.closest('.sg-it');
    if (!b || state() !== 'make') return;
    choose(+b.dataset.song);
    b.classList.add('previewing'); clearTimeout(pvT); pvT = setTimeout(() => b.classList.remove('previewing'), PREVIEW_SEC * 1000);
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && open()) setOpen(false); });
  bus.on('app:state', ({ state: s }) => { if (s !== 'make') setOpen(false); });

  /** [edit·b1] 锁定在这一首（听过整首 / 亲手选过）：pick 固定、进存盘，本机记一笔 */
  function lockTo(id) { pick = id; locked = true; lsSet(LOCK_KEY, String(id)); }
  /** [edit·b1] 不试听、直接定在这一首（「留着原来的歌」「换回去」） */
  function keep(id) {
    if (!validId(id)) return;
    lockTo(id); shownId = id; hideTip();
    paint(); rescore();
    bus.emit('song:pick', { song: id, keep: true });
  }
  /** 用户选了一首：固定下来、换谱存盘、试听 */
  function choose(id) {
    if (!validId(id)) return;
    unlock();                                           // 点选是手势：顺手解锁音频
    lockTo(id); hideTip();                              // [edit·b1] 亲手选过 = 锁定
    paint();
    rescore();
    withMusic((m) => { if (typeof m.previewSong === 'function') { try { m.previewSong(id); } catch (e) { console.warn('[melody] previewSong 出错：', e); } } });
    bus.emit('song:pick', { song: id });
  }

  // —— 放下 / 挪动后试听（§7.1）：记下这一下放的 / 挪的那件，等这次松手的求值（cause = edit）出来再响 ——
  let placed = null, auditionN = 0;
  bus.on(BUS.PROP_ADD, (m) => { if (placed == null && m) placed = m.id; });
  bus.on('prop:move', (m) => { if (placed == null && m) placed = m.id; });
  bus.on(BUS.RESULT, ({ result, cause }) => {
    const id = placed; placed = null;
    paint();                                            // 推荐可能变了
    if (cause !== 'edit' || id == null || state() !== 'make') return;
    const m = music();
    if (!m || typeof m.preview !== 'function' || (typeof m.previewSong !== 'function' && !m.tune)) return;   // 旋律版引擎还没接上：老引擎拖动时已试听过花样，不重复
    if (m.state !== 'idle') return;
    const s = result && result.propStates && result.propStates[id];
    if (!s || SILENT.has(s.kind) || (s.states || []).includes('hung')) return;   // 不出声的、挂上的（挂件自己有声音）不试听
    try { m.preview(s.kind, s.band, s.step); auditionN++; } catch (e) { console.warn('[melody] preview 出错：', e); }
  });

  // [edit·b1] 听过一整首（拧满、放到底）= 锁定在这一首（收礼页不算：那是别人的盒子）
  let lapsNow = 0;
  bus.on(BUS.SONG_START, (e) => { lapsNow = (e && e.laps) || 0; });
  bus.on('song:over', (e) => {
    if (!e || e.why !== 'end' || lapsNow !== 4 || state() === 'receive' || GENERATIVE || locked) return;
    lockTo(resolve()); paint(); rescore();
    bus.emit('song:lock', { song: pick });
  });

  paint();
  return {
    resolve, suggested, keep,
    get locked() { return locked; },
    get pick() { return pick; },
    get names() { return names.slice(); },
    nameOf: (id) => names[id - 1] || '',
    /** 写进链接 / 存盘的歌号：share = 分享（null 解析成推荐），否则只写用户选过的 */
    forLink(share = false) { return pick ?? (share && !GENERATIVE ? suggested() : null); },
    /** 还原一个盒子（打开链接 / 本机还原）：链接里的歌号；没有 = 跟推荐 */
    fromBox(box) { pick = box && validId(box.song) ? box.song : null; locked = pick != null && lsGet(LOCK_KEY) === String(pick); shownId = null; hideTip(); paint(); },   // [edit·b1] 本机锁过的就是这一首：仍算锁着
    /** [edit·b1] 换景时：锁着就保住原来那一首（不进撤销以外的路径；调用方负责换谱存盘） */
    relock(id) { if (validId(id)) { pick = id; locked = true; shownId = id; paint(); } },
    choose, setOpen, paint,
    get open() { return open(); },
    get auditions() { return auditionN; },
    get engine() { return { songs: !!ENGINE, suggest: !!(ENGINE && ENGINE.suggestSong) }; },
  };
}
