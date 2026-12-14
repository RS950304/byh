// 「怎么玩」一页（G）。[ui·r12] 改成明信片语言的三步，按游戏实际：刷地面 / 摆东西 → 拧钥匙听歌 → 写信封存送人。
// 图：素材 howto_1..3.webp（Codex 画的小插画）到了就用；没到时前两张用本页以前截的游戏图（src/v2/ui/howto/），第三张用一枚信封的矢量示意。
// [perf·12-06] 图在卡片第一次打开时才去取（paper.loadArt()）：开场不下；以前还会先下一遍备用截图再被小插画盖掉。
import { makeCard, art, ART, waitImg, artUrl } from './dock.js';

const SHOT = {
  brush: new URL('./howto/2-brush.jpg', import.meta.url).href,
  key: new URL('./howto/1-key.jpg', import.meta.url).href,
};
const LETTER_SVG = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" fill="#1d3a39"/><g transform="translate(30 30)"><rect x="0" y="0" width="100" height="64" rx="4" fill="#efe2c6"/><path d="M0 4 L50 40 L100 4" fill="#e2d2b0" stroke="#b49a6a" stroke-width="1.4"/><circle cx="50" cy="40" r="11" fill="#873D32"/><path d="M50 33 V47 M44 36.5 L56 43.5 M44 43.5 L56 36.5" stroke="#e8b9a8" stroke-width="1.6" stroke-linecap="round"/></g><g fill="#f2d79a"><circle cx="26" cy="22" r="1.6"/><circle cx="138" cy="28" r="1.3"/><circle cx="130" cy="98" r="1.1"/></g></svg>`);
const STEPS = [
  { img: SHOT.brush, cap: '刷地面、摆东西', sub: '选一张卡，刷草、刷雪、刷溪流；摆上小松、小灯，拖着挪地方' },
  { img: SHOT.key, cap: '拧钥匙听歌', sub: '拧一下钥匙，盒子转着唱；挨在一起的东西还会互相改变' },
  { img: LETTER_SVG, cap: '写信封存送人', sub: '写一句话封进盒子，把链接发给 ta' },
];

/** [fb·p2a] 三步的小图 + 字（欢迎卡上排也用这一份） */
export function stepFigures(paper) {
  const figs = [];
  STEPS.forEach((s, i) => {
    const f = document.createElement('figure'); f.className = 'ht-step';
    const n = document.createElement('div'); n.className = 'ht-n'; n.textContent = String(i + 1);
    const box = document.createElement('div'); box.className = 'ht-img';
    const img = document.createElement('img'); img.alt = ''; img.decoding = 'async'; box.appendChild(img);
    const cap = document.createElement('figcaption'); cap.className = 'ht-cap'; cap.textContent = s.cap;
    const sub = document.createElement('div'); sub.className = 'ht-sub'; sub.textContent = s.sub;
    f.append(n, box, cap, sub);
    paper.appendChild(f);
    figs.push({ img, f, s, i });
  });
  let asked = false;
  paper.loadArt = () => {
    if (asked) return; asked = true;
    for (const { img, f, s, i } of figs) waitImg(img.parentElement, artUrl(ART.howto(i + 1)), (u) => { img.src = u; f.classList.add('art'); }).then((u) => { if (!u) { img.parentElement.classList.remove('img-fail'); img.src = s.img; } });   // 取不到小插画：用备用截图
  };
  return paper;
}

export function createHowto() {
  const C = makeCard({ id: 'howto', title: '怎么玩', onClose: () => close() });
  const el = C.scrim;
  const paper = document.createElement('div');
  paper.className = 'paper ht-paper';
  stepFigures(paper);
  // 纸边探出来的小人（地表那个撒雪的孩子）
  const peek = document.createElement('div'); peek.className = 'ht-peek'; peek.setAttribute('aria-hidden', 'true');
  const sil = document.querySelector('#ui .tab[data-cat="surface"] .sil svg');
  if (sil) peek.appendChild(sil.cloneNode(true));
  let peekAsked = false;
  const loadArt = () => {
    paper.loadArt();
    if (peekAsked) return; peekAsked = true;
    art(ART.sil.surface).then((u) => { if (u) { peek.replaceChildren(); const im = new Image(); im.src = u; im.alt = ''; peek.appendChild(im); } });
  };
  const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'gbtn ht-ok'; ok.textContent = '知道了';   // [gift·R5 A4] 「怎么玩」只会在布置中途从「?」打开，按钮不再叫「开始布置」
  C.card.append(peek, paper, ok);
  function close() { el.classList.remove('on'); }
  ok.addEventListener('click', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return { open() { loadArt(); el.classList.add('on'); }, close, get isOpen() { return el.classList.contains('on'); }, el };
}
