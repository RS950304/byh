// 收礼（G，第一阶段三态之「收」）：打开别人的礼物链接。
//   - 没有工具栏；顶上一张信笺：给谁（可省）、一句话、署名。链接里没有信（codec3 扩展 LETTER 没写）时给一句占位，不出署名。
//   - 只能看、转、拧钥匙（壳负责：receive 状态下任何按下都进不了编辑）。
//   - 拧了：信笺淡下去，让一夜干净地放完；放完 / 按住钥匙停下：信笺回来，底下出「再听一遍」「我也做一个」。
//   - 写信的界面（雾上写信 / 信卡）是第二阶段，这里只读链接里的字段。字一律走 textContent，不拼 HTML。
import { art, ART } from './dock.js';   // [ui·r12]
const PLACEHOLDER = '有人为你拧好了一只八音盒';
// [blind·12-08] 歌名：和 ui/song.js 一样按「有就用」取 songs.js（音乐模块可能是桩）
const SONG_BY_ID = (Object.values(import.meta.glob('../music/songs.js', { eager: true }))[0] || {}).songById || null;

// showAfter（P2 启动线）：一个 Promise；给了就等它兑现（加载屏退掉、盒子揭开）再让信笺淡入，不给 = 下一帧就出（原行为）。
// [fb·p2b] labels：底下两个按钮的字（页内预览用「再听一遍 / 回去接着写」）；stamp：信笺角上的邮票（盒子定格画面的 dataURL，到了就换上）；
//   destroy()：拿掉信笺、按钮和 body.receiving（页内预览退出时用，收礼页本身不调）。
export function createReceive({ letter = null, onReplay, onMake, showAfter = null, labels = null, stamp = null, onStop = null } = {}) {   // [cam·F3] onStop
  document.body.classList.add('receiving');
  const card = document.createElement('div');
  card.id = 'letter';
  // [ui·r12] 信笺 = 墨绿玻璃框里一张暖白明信片（字在纸上）；人格那一行（persona/ui.js 追加到 card）落在纸下面的玻璃上
  const paper = document.createElement('div'); paper.className = 'paper lt-paper'; card.appendChild(paper);
  const stampIm = new Image(); stampIm.alt = ''; stampIm.className = 'lt-stamp';
  let gotStamp = false;
  art(ART.stamp).then((u) => { if (!u || gotStamp) return; stampIm.src = u; paper.appendChild(stampIm); paper.classList.add('has-stamp'); });
  const setStamp = (u) => { if (!u) return; gotStamp = true; stampIm.src = u; stampIm.classList.add('snap'); if (!stampIm.parentNode) paper.appendChild(stampIm); paper.classList.add('has-stamp'); };   // [fb·p2b]
  if (stamp) Promise.resolve(stamp).then(setStamp);
  const add = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; paper.appendChild(d); return d; };
  const has = (s) => typeof s === 'string' && s.trim().length > 0;
  if (letter && has(letter.to)) add('lt-to', `给 ${letter.to.trim()}`);
  add('lt-text', letter && has(letter.text) ? letter.text.trim() : PLACEHOLDER);
  if (letter && has(letter.from)) add('lt-from', `—— ${letter.from.trim()}`);
  document.body.appendChild(card);

  const end = document.createElement('div');
  end.id = 'recv-end';
  const mk = (cls, text, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = text; b.addEventListener('click', (e) => { e.stopPropagation(); fn && fn(); }); end.appendChild(b); return b; };
  mk('re-again', (labels && labels.again) || '再听一遍', () => onReplay && onReplay());
  mk('re-make', (labels && labels.make) || '我也做一个', () => onMake && onMake());
  document.body.appendChild(end);

  // [blind·12-08] 放歌时底部一枚「正在唱」：歌名 + 每圈一个点 + 一条细进度（收礼评审：听的时候不知道唱的是什么、还有多久）
  const now = document.createElement('div'); now.id = 'recv-now';
  const nmEl = document.createElement('span'); nmEl.className = 'rn-nm';
  const dots = document.createElement('span'); dots.className = 'rn-dots';
  const bar = document.createElement('i'); bar.className = 'rn-bar';
  now.append(nmEl, dots, bar);
  // [cam·F3] 停止键：收礼运镜凑近、钥匙出了画面（「按住钥匙停」够不着）时才出（main.js 调 setNear）
  if (onStop) {
    const st = document.createElement('button'); st.type = 'button'; st.className = 'rn-stop'; st.setAttribute('aria-label', '停下'); st.title = '停下';
    st.appendChild(document.createElement('i'));
    st.addEventListener('click', (e) => { e.stopPropagation(); onStop(); });
    for (const t of ['pointerdown', 'pointerup']) st.addEventListener(t, (e) => e.stopPropagation());
    now.insertBefore(st, bar);
  }
  document.body.appendChild(now);
  let nowKey = null;
  function progress(song, pos) {
    if (!song) { if (nowKey) { nowKey = null; now.classList.remove('on'); } return; }
    const key = `${song.id}:${song.from}:${song.end}`;
    if (key !== nowKey) {
      nowKey = key;
      const s = SONG_BY_ID && SONG_BY_ID(song.id);
      nmEl.textContent = s ? s.name : '八音盒';
      dots.textContent = '';
      for (let j = 0; j < (song.laps || 0); j++) dots.appendChild(document.createElement('b'));
      now.classList.add('on');
    }
    const f = Math.max(0, Math.min(1, (pos - song.from) / Math.max(1, song.end - song.from)));
    bar.style.transform = `scaleX(${f.toFixed(4)})`;
    const lap = Math.floor((pos - song.lapStart) / 32);
    [...dots.children].forEach((d, j) => d.classList.toggle('lit', j <= lap && pos >= song.lapStart));
  }
  // [blind·12-08] 听完后桌角的信笺：点一下放大到正中读，再点（或点别处）放回去
  const setBig = (on) => card.classList.toggle('big', on);
  card.addEventListener('click', (e) => { if (!card.classList.contains('on') || card.classList.contains('dim')) return; e.stopPropagation(); setBig(!card.classList.contains('big')); });
  addEventListener('pointerdown', (e) => { if (card.classList.contains('big') && !card.contains(e.target)) setBig(false); }, true);
  card.title = '点一下放大';

  let listened = false;
  const show = () => requestAnimationFrame(() => card.classList.add('on'));
  if (showAfter) showAfter.then(show); else show();
  return {
    songStart() { setBig(false); card.classList.add('dim'); end.classList.remove('on'); },
    songOver() { listened = true; card.classList.remove('dim'); end.classList.add('on'); now.classList.remove('on', 'near'); nowKey = null; },
    progress,
    setNear(on) { now.classList.toggle('near', !!on && !!onStop); },   // [cam·F3]
    get listened() { return listened; },
    get endShown() { return end.classList.contains('on'); },
    card, end, setStamp,
    destroy() { card.remove(); end.remove(); now.remove(); document.body.classList.remove('receiving'); },   // [fb·p2b]
  };
}
