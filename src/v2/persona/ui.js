// 八音盒人格 · 界面 v2（「这只盒子像你」：雪夜小镇的 16 个人物）。设计：docs/人格16型设计.html §5；判定：classify.js。
//
//   做的一侧：唱满两圈的一首放完（拧满，或拧 2–3 圈；12-14 用户定 A）→ 钥匙旁一枚小签「这只盒子像你」
//            （没怎么动：「再动一动它，它才会像你」；独立立件不到 3 件：「再摆两三样东西，盒子才认得出你」，都不出卡）
//            → 点开：一张 3:4 的卡（2D canvas 画成 PNG，显示成 <img>：电脑点「存成图片」，手机长按存），下面可以展开这个人物的小传。
//            卡先用离线句（0 等待），同时问转发服务 /api/wish；8 秒内回来且合格就淡入替换。同一只盒子的模型句存本机。
//   送礼成功页：peek() 给家族色和人物剪影（ritual/index.js 的预告小卡），点了才打开卡。
//   收的一侧：什么都没有（12-05 用户：人格只给做盒子的人看；链接里也不带）。
//
// 所有字走 textContent / canvas fillText，不拼 HTML。不读信、不读外观。
import TYPES from './types.json';
import { personaOf, typeOf, fallbackReading, modelInput, matchOf, echoOf, SUFFIX, DIMS, PERSONA_VERSION } from './classify.js';
import { captureBox, perforated } from '../ui/snap.js';   // [fb·p2b]
import { art, ART } from '../ui/dock.js';                 // 纸纹
import { copyText } from '../ui/gift-share.js';
import { createVisitor } from './visitor.js';   // [persona·visit] 来串门的小镇居民

const WISH_URL = (import.meta.env && import.meta.env.VITE_WISH_URL) || '/api/wish';   // 只是地址，不是密钥
const WISH_TIMEOUT = 8000;
const CARD_W = 1080, CARD_H = 1440;
const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", system-ui, sans-serif';
const types = TYPES.types;
/** 人物立绘（public/ui/persona/<code>.webp，600 × 800 透明底） */
export const portraitURL = (code) => new URL(`ui/persona/${code.toLowerCase()}.webp`, document.baseURI).href;

/** 字符串哈希（FNV-1a 32 位 ×2，本机缓存键用） */
function hash(s) {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x5bd1e995) >>> 0; }
  return a.toString(36) + b.toString(36);
}
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 隐私模式 */ } };

const CSS = `
/* [ui·r12] 冬夜玻璃：小签 = 金边玻璃小签；卡片面板 = 墨绿暗幕 + 卡 + 金边按钮。[persona·v2] 卡下面可以展开人物小传 */
#pz-tag { position: fixed; z-index: 7; transform: translate(-50%, -100%) translateY(6px); padding: 0 18px 0 14px; height: 40px; border-radius: 20px; font-family: var(--serif, serif); font-weight: 600; font-size: 15px; letter-spacing: .16em; color: var(--ice, #EDF4ED);
  border: 1px solid var(--gold-hi, #F2D79A); background: linear-gradient(180deg, rgba(52,86,82,.96), rgba(18,44,42,.98)); box-shadow: inset 0 1px 0 rgba(255,244,214,.2), 0 0 0 3px rgba(9,27,29,.45), 0 0 0 4px rgba(201,172,112,.3), 0 8px 22px rgba(0,0,0,.4), 0 0 18px rgba(242,215,154,.22);
  cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 8px; opacity: 0; pointer-events: none; transition: opacity .6s ease, transform .6s ease; -webkit-tap-highlight-color: transparent; }
#pz-tag::before { content: ""; width: 18px; height: 22px; flex: none; background: #f4ead6; border-radius: 1px; box-shadow: 0 0 0 1.5px rgba(242,215,154,.9); transform: rotate(-6deg);
  background-image: linear-gradient(180deg, transparent 0 4px, rgba(135,61,50,.5) 4px 5px, transparent 5px 8px, rgba(58,46,34,.35) 8px 9px, transparent 9px 11px, rgba(58,46,34,.35) 11px 12px, transparent 12px); background-size: 12px 100%; background-repeat: no-repeat; background-position: 3px 2px; }
#pz-tag.on { opacity: 1; transform: translate(-50%, -100%); pointer-events: auto; }
#pz-tag.soft { cursor: default; height: 34px; padding: 0 14px; font-family: var(--sans, sans-serif); font-weight: 400; background: rgba(14,34,33,.92); border-color: rgba(201,172,112,.6); box-shadow: inset 0 1px 0 rgba(237,244,237,.18), 0 6px 18px rgba(0,0,0,.35); letter-spacing: .06em; font-size: 13px; color: var(--ice2, #B8C9C0); }
#pz-tag.soft::before { display: none; }
#pz-tag.soft.on { pointer-events: none; }
/* [persona·visit 12-07] 小签挂在来串门的小镇居民头上：签下一根细金线垂到它头顶 */
#pz-tag.visit::after { content: ""; position: absolute; left: 50%; top: 100%; width: 1px; height: 16px; background: linear-gradient(180deg, rgba(242,215,154,.9), rgba(242,215,154,0)); }
#pz-tag.visit.on { transform: translate(-50%, calc(-100% - 16px)); }
#pz-visit { position: fixed; z-index: 6; display: none; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; border-radius: 40%; }
#pz-visit.on { display: block; }
#pz-tag.visit.hot, #pz-tag.visit:hover { box-shadow: inset 0 1px 0 rgba(255,244,214,.2), 0 0 0 3px rgba(9,27,29,.45), 0 0 0 4px rgba(242,215,154,.6), 0 8px 22px rgba(0,0,0,.4), 0 0 26px rgba(242,215,154,.4); }
body.rt-busy #pz-visit, body.rt-preview #pz-visit { display: none !important; }
#pz-card { position: fixed; inset: 0; z-index: 40; display: flex; overflow-y: auto; padding: max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom));
  box-sizing: border-box; background: radial-gradient(ellipse at 50% 45%, rgba(8,20,20,.9), rgba(3,8,10,.96)); opacity: 0; pointer-events: none; transition: opacity .45s ease; touch-action: pan-y; overscroll-behavior: contain;
  --cw: 480px; --u: calc(var(--cw) / 1080); --fc: #E09A3A; }
#pz-card.on { opacity: 1; pointer-events: auto; }
#pz-card .pz-box { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 16px; }
#pz-card .pz-row { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; justify-content: center; transition: opacity .5s ease .2s; }
#pz-card.landing .pz-row, #pz-card.landing .pz-hint { opacity: 0; transition: none; }
#pz-card button, #pz-card a.pz-btn { height: 38px; padding: 0 18px; border-radius: 19px; font-family: var(--sans, sans-serif); font-size: 14px; letter-spacing: .1em; color: var(--ice, #EDF4ED); text-decoration: none; display: inline-flex; align-items: center;
  border: 1px solid rgba(201,172,112,.7); background: linear-gradient(180deg, rgba(40,72,71,.95), rgba(14,34,33,.97)); box-shadow: inset 0 1px 0 rgba(255,244,214,.12); cursor: pointer; -webkit-tap-highlight-color: transparent; white-space: nowrap; transition: transform .14s ease-out; }
#pz-card button:hover, #pz-card a.pz-btn:hover { transform: translateY(-1px); }
#pz-card .pz-save { height: 40px; padding: 0 24px; font-family: var(--serif, serif); font-weight: 600; font-size: 15px; letter-spacing: .2em; border-color: var(--gold-hi, #F2D79A); box-shadow: inset 0 1px 0 rgba(255,244,214,.2), 0 0 0 3px rgba(9,27,29,.5), 0 0 0 4px rgba(201,172,112,.35), 0 0 16px rgba(242,215,154,.16) !important; }
#pz-card .pz-hint { font-size: 12px; color: var(--ice2, #B8C9C0); letter-spacing: .06em; min-height: 1em; }
/* [fb·p2b] 手机：卡片全屏打开，左上角「‹ 返回」 */
#pz-card .pz-back { display: none; position: fixed; left: max(12px, env(safe-area-inset-left)); top: max(12px, env(safe-area-inset-top)); height: 36px !important; padding: 0 14px 0 10px !important; z-index: 3; }
@media (max-width: 640px) { #pz-card .pz-back { display: inline-flex; } #pz-card { padding-top: calc(max(14px, env(safe-area-inset-top)) + 44px); } }

/* —— 两面卡：正面揭晓「你像谁」，翻过来是「盒子怎么露馅的」+ 小传 —— */
#pz-card .pz-stage { width: var(--cw); height: calc(var(--cw) * 4 / 3); perspective: calc(var(--cw) * 3.2); transform-origin: 0 0; flex: none; }
#pz-card .pz-flip { position: relative; width: 100%; height: 100%; transform-style: preserve-3d; transition: transform .95s cubic-bezier(.33,.08,.2,1); }
#pz-card .pz-flip.turned { transform: rotateY(180deg); }
#pz-card .pz-face { position: absolute; inset: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden; border-radius: calc(var(--u) * 28); overflow: hidden; color: #2E241A;
  background: radial-gradient(ellipse at 50% 55%, #F8F0DF 10%, #ECDDBF 95%); box-shadow: 0 0 0 1px rgba(201,172,112,.65), 0 24px 70px rgba(0,0,0,.6), 0 0 40px rgba(242,215,154,.08);
  font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", system-ui, sans-serif; user-select: none; }
#pz-card .pz-face::before { content: ""; position: absolute; inset: 0; background-image: var(--paper, none); opacity: .5; pointer-events: none; }
#pz-card .pz-back-f { transform: rotateY(180deg); }
#pz-card .pz-serif { font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif; }
#pz-card .pz-strip { position: absolute; left: 0; right: 0; top: 0; height: calc(var(--u) * 86); background: #153633; box-shadow: inset 0 calc(var(--u) * -5) 0 var(--fc), inset 0 calc(var(--u) * -7) 0 rgba(0,0,0,.25); display: flex; align-items: center; gap: calc(var(--u) * 14);
  padding: 0 calc(var(--u) * 52) 0 calc(var(--u) * 30); box-sizing: border-box; color: #FFF8EC; font-size: calc(var(--u) * 31); font-weight: 600; letter-spacing: .04em; z-index: 2; }
#pz-card .pz-strip img { width: calc(var(--u) * 70); height: calc(var(--u) * 70); filter: sepia(.25) saturate(.9) brightness(1.4) drop-shadow(0 0 calc(var(--u) * 2) rgba(0,0,0,.5)); }
#pz-card .pz-strip .r { margin-left: auto; font-size: calc(var(--u) * 26); font-weight: 400; opacity: .9; letter-spacing: .3em; }
#pz-card .pz-corner { position: absolute; width: calc(var(--u) * 210); height: calc(var(--u) * 210); pointer-events: none; z-index: 3; filter: sepia(.35) saturate(.8) brightness(.8); }
#pz-card .pz-corner.tl { left: 0; top: calc(var(--u) * 86); } #pz-card .pz-corner.tr { right: 0; top: calc(var(--u) * 86); transform: scaleX(-1); }
#pz-card .pz-corner.bl { left: 0; bottom: 0; transform: scaleY(-1); } #pz-card .pz-corner.br { right: 0; bottom: 0; transform: scale(-1, -1); }
/* 正面：立绘 */
#pz-card .pz-art { position: absolute; left: calc(var(--u) * 48); top: calc(var(--u) * 112); width: calc(var(--u) * 984); height: calc(var(--u) * 586); border-radius: calc(var(--u) * 30); overflow: hidden;
  background: var(--artbg); box-shadow: 0 0 0 calc(var(--u) * 2) var(--artline); }
#pz-card .pz-art .snow { position: absolute; inset: 0; background-image: var(--snow); }
#pz-card .pz-art .halo { position: absolute; left: 50%; top: 52%; width: 70%; aspect-ratio: 1; transform: translate(-50%, -50%) scale(.3); border-radius: 50%; background: radial-gradient(circle, rgba(255,246,222,.9), rgba(255,236,190,.35) 40%, rgba(255,230,180,0) 70%); opacity: 0; }
#pz-card .pz-art .fig { position: absolute; left: 50%; bottom: calc(var(--u) * -4); height: calc(var(--u) * 570); transform: translateX(-50%); filter: drop-shadow(0 calc(var(--u) * 12) calc(var(--u) * 18) rgba(10,12,30,.35)); transition: filter 1.2s ease, opacity .6s ease; }
#pz-card .pz-art .code { position: absolute; left: calc(var(--u) * 30); top: calc(var(--u) * 22); font-size: calc(var(--u) * 30); font-weight: 600; letter-spacing: .25em; color: rgba(255,248,236,.88); transition: opacity .6s ease; }
#pz-card .pz-art .echo { position: absolute; right: calc(var(--u) * 22); bottom: calc(var(--u) * 20); padding: calc(var(--u) * 8) calc(var(--u) * 22); border-radius: 999px; font-size: calc(var(--u) * 25); background: rgba(255,248,236,.94); color: var(--fdark); box-shadow: 0 2px 8px rgba(0,0,0,.25); transition: opacity .5s ease, transform .5s cubic-bezier(.2,1.6,.4,1); }
#pz-card .pz-names { position: absolute; left: 0; right: 0; top: calc(var(--u) * 716); text-align: center; }
#pz-card .pz-title { font-size: calc(var(--u) * 76); font-weight: 700; line-height: 1.25; min-height: 1.25em; letter-spacing: .04em; }
#pz-card .pz-title i { font-style: normal; display: inline-block; animation: pzChar .45s cubic-bezier(.2,1.4,.4,1) both; }
@keyframes pzChar { from { opacity: 0; transform: translateY(.25em) scale(.7); filter: blur(4px); } to { opacity: 1; transform: none; filter: none; } }
#pz-card .pz-nick { font-size: calc(var(--u) * 29); color: #6E5D48; margin-top: calc(var(--u) * 6); transition: opacity .6s ease, transform .6s ease; }
#pz-card .pz-tagl { font-size: calc(var(--u) * 31); margin-top: calc(var(--u) * 26); transition: opacity .7s ease, transform .7s ease; }
#pz-card .pz-stamps { display: flex; justify-content: center; gap: calc(var(--u) * 14); margin-top: calc(var(--u) * 26); }
#pz-card .pz-stamps span { display: inline-flex; align-items: center; justify-content: center; height: calc(var(--u) * 62); padding: 0 calc(var(--u) * 26); font-size: calc(var(--u) * 25); color: #A8322A; letter-spacing: .08em;
  background: var(--ink, none) center / 100% 100% no-repeat; border-radius: calc(var(--u) * 8); transform: rotate(var(--r, 0deg)); transition: opacity .18s ease, transform .26s cubic-bezier(.3,1.7,.5,1); mix-blend-mode: multiply; }
#pz-card .pz-stamps span.noink { border: calc(var(--u) * 3) solid rgba(168,50,42,.75); }
/* 正面下半：这只盒子的邮票 + 「翻过来」 */
#pz-card .pz-turnbox { position: absolute; left: calc(var(--u) * 72); right: calc(var(--u) * 72); bottom: calc(var(--u) * 64); height: calc(var(--u) * 230); display: flex; align-items: center; gap: calc(var(--u) * 34); cursor: pointer;
  border-top: calc(var(--u) * 1.5) dashed rgba(110,93,72,.35); padding-top: calc(var(--u) * 18); transition: opacity .7s ease, transform .7s ease; }
#pz-card .pz-turnbox canvas { width: calc(var(--u) * 186); height: calc(var(--u) * 140); transform: rotate(-2.5deg); filter: drop-shadow(0 3px 6px rgba(60,40,20,.3)); flex: none; }
#pz-card .pz-turnbox .t1 { font-size: calc(var(--u) * 26); color: #6E5D48; }
#pz-card .pz-turnbox .t2 { font-size: calc(var(--u) * 38); font-weight: 700; margin-top: calc(var(--u) * 8); color: var(--fdark); display: flex; align-items: center; gap: calc(var(--u) * 12); }
#pz-card .pz-turnbox .t2 b { display: inline-block; font-weight: 400; animation: pzNudge 2.4s ease-in-out infinite; }
@keyframes pzNudge { 0%, 70%, 100% { transform: none; } 80% { transform: rotateY(50deg); } 90% { transform: rotateY(-20deg); } }
#pz-card .pz-small { position: absolute; left: 0; right: 0; bottom: calc(var(--u) * 14); text-align: center; font-size: calc(var(--u) * 19); color: rgba(110,93,72,.7); }
/* 揭晓前：剪影 + 名字空着 */
#pz-card .pz-front.sil .fig { filter: brightness(0) drop-shadow(0 0 calc(var(--u) * 26) var(--fc)) drop-shadow(0 0 calc(var(--u) * 6) rgba(255,240,210,.6)); opacity: .9; }
#pz-card .pz-front.sil .code, #pz-card .pz-front.sil .echo { opacity: 0; }
#pz-card .pz-front.sil .echo { transform: scale(.6); }
#pz-card .pz-front.lit .halo { animation: pzHalo 1.4s ease-out both; }
@keyframes pzHalo { 0% { opacity: 0; transform: translate(-50%, -50%) scale(.3); } 25% { opacity: .95; } 100% { opacity: 0; transform: translate(-50%, -50%) scale(1.5); } }
#pz-card .pz-front .hide { opacity: 0; transform: translateY(calc(var(--u) * 14)); }
#pz-card .pz-stamps span.hide { opacity: 0; transform: rotate(var(--r, 0deg)) scale(1.9); }
/* 背面 */
#pz-card .pz-backin { position: absolute; left: 0; right: 0; top: calc(var(--u) * 86); bottom: 0; overflow-y: auto; padding: calc(var(--u) * 54) calc(var(--u) * 72) calc(var(--u) * 40); box-sizing: border-box; font-size: calc(var(--u) * 28); line-height: 1.68; user-select: text; overscroll-behavior: contain; }
#pz-card .pz-backin::-webkit-scrollbar { width: 0; }
#pz-card .pz-h { font-size: calc(var(--u) * 24); font-weight: 600; color: var(--fdark); letter-spacing: .1em; }
#pz-card .pz-h::after { content: ""; display: block; width: calc(var(--u) * 44); height: calc(var(--u) * 3); background: var(--fc); margin-top: calc(var(--u) * 8); }
#pz-card .pz-line { font-size: calc(var(--u) * 32); margin: calc(var(--u) * 18) 0 calc(var(--u) * 10); transition: opacity .8s ease; }
#pz-card .pz-bless { font-size: calc(var(--u) * 30); color: #7A4A22; transition: opacity .8s ease; }
#pz-card .pz-sig { text-align: right; font-size: calc(var(--u) * 26); color: #7A4A22; margin-top: calc(var(--u) * 6); }
#pz-card .pz-hr { border: 0; border-top: calc(var(--u) * 1.5) dashed rgba(110,93,72,.35); margin: calc(var(--u) * 30) 0; }
#pz-card .pz-bio p { margin: calc(var(--u) * 14) 0 calc(var(--u) * 20); }
#pz-card .pz-bio dl { margin: 0; } #pz-card .pz-bio dt { float: left; width: 5.2em; color: var(--fdark); font-weight: 600; }
#pz-card .pz-bio dd { margin: 0 0 calc(var(--u) * 12) 5.2em; color: #4A3D2E; }
#pz-card .pz-match { display: flex; align-items: center; gap: calc(var(--u) * 26); }
#pz-card .pz-match img { height: calc(var(--u) * 170); flex: none; filter: drop-shadow(0 4px 6px rgba(40,30,20,.25)); }
#pz-card .pz-match .m1 { font-size: calc(var(--u) * 23); color: #6E5D48; } #pz-card .pz-match .m2 { font-size: calc(var(--u) * 40); font-weight: 700; }
#pz-card .pz-match .m3 { font-size: calc(var(--u) * 25); color: #6E5D48; } #pz-card .pz-match .m4 { font-size: calc(var(--u) * 25); color: #4A3D2E; margin-top: calc(var(--u) * 6); }
#pz-card .pz-turnback { display: block; margin: calc(var(--u) * 30) auto 0; background: none !important; border: 0 !important; box-shadow: none !important; color: var(--fdark) !important; font-family: "Noto Serif SC", serif !important; font-size: calc(var(--u) * 28) !important; height: auto !important; letter-spacing: .14em !important; }
/* 手机：存图 = 弹出成图，长按存 */
#pz-card .pz-sheet { position: fixed; inset: 0; z-index: 5; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 12px; background: rgba(3,8,10,.94); padding: 16px; }
#pz-card .pz-sheet.on { display: flex; }
#pz-card .pz-sheet img { max-width: 100%; max-height: calc(100vh - 120px); border-radius: 12px; -webkit-touch-callout: default; user-select: auto; }
`;

// —— 卡片：2D canvas 画成 PNG ——
const NO_START = '，。、；：！？」』）》…—,.;:!?)';
/** 按字折行（行首不放标点：挤回上一行） */
function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const ch of text) {
    if (line && ctx.measureText(line + ch).width > width && !NO_START.includes(ch)) { lines.push(line); line = ch; }
    else line += ch;
  }
  if (line) lines.push(line);
  return lines;
}
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
const SERIF = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif';
const PC = { ink: '#2E241A', ink2: '#6E5D48', bless: '#7A4A22', paper0: '#F8F0DF', paper1: '#ECDDBF' };
let paperImg = null;
const loadImg = (u) => new Promise((res) => { if (!u) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; });
art(ART.paper).then(loadImg).then((im) => { paperImg = im; });
const imgCache = new Map();
/** 立绘（缓存 Promise；失败 = null，卡照画、只是少一张图） */
const portrait = (code) => { if (!imgCache.has(code)) imgCache.set(code, loadImg(portraitURL(code))); return imgCache.get(code); };

/** #RRGGBB 和另一色按 k 混合 → rgba() */
function mix(c, d, k, a = 1) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r1, g1, b1] = p(c), [r2, g2, b2] = p(d);
  return `rgba(${Math.round(r1 + (r2 - r1) * k)},${Math.round(g1 + (g2 - g1) * k)},${Math.round(b1 + (b2 - b1) * k)},${a})`;
}
/** 固定的「随机」（雪花位置跟着型走：同一型的卡逐像素相同） */
function lcg(seed) { let a = (seed * 2654435761) >>> 0 || 1; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; }

/**
 * 画卡（1080 × 1440，手机优先的 3:4 竖卡）。从上到下：家族色顶条 → 立绘（家族色光晕 + 细雪；有签名物彩蛋就贴一枚小标）→ 称号 + 昵称
 * → 标语 + 五个形容词 → 「你的盒子露馅了」一句 + 角色口吻的祝福和落款 → 盒子截图邮票 + 最合拍 → 小字。
 * @param shot 盒子截图 canvas（可为 null）  t 型（types.json）  fam 家族（types.json families）  suffix 'F' | 'S'
 * @param text { line, blessing }  echo 签名物彩蛋（字或 null）  art / matchArt 立绘 Image（可为 null）  match 最合拍那一型
 */
/** [art·12-09] 守盒人卡肖像底：深绿绒 + 上方一束暖光 */
const ART_BG = 'radial-gradient(ellipse 50% 58% at 50% 38%, rgba(255,214,160,.22), rgba(255,214,160,0)), #153633';

export function drawCard({ shot, t, fam, suffix, text, echo, art: im, match, matchArt }) {
  const cv = document.createElement('canvas');
  cv.width = CARD_W; cv.height = CARD_H;
  const g = cv.getContext('2d');
  const W = CARD_W, C = fam.color, deep = mix(C, '#1B1F33', 0.5), dark = mix(C, '#2E241A', 0.45);
  // 纸
  const pg = g.createRadialGradient(W / 2, CARD_H * 0.55, 100, W / 2, CARD_H * 0.55, CARD_H * 0.8);
  pg.addColorStop(0, PC.paper0); pg.addColorStop(1, PC.paper1);
  g.fillStyle = pg; g.fillRect(0, 0, W, CARD_H);
  if (paperImg) { g.globalAlpha = 0.5; g.fillStyle = g.createPattern(paperImg, 'repeat'); g.fillRect(0, 0, W, CARD_H); g.globalAlpha = 1; }
  // 顶条：[art·12-09] 深绿 + 底下一道家族色细线（原来整条家族色）+ 家族名 · 四字 + 右边「拧给你听」
  g.fillStyle = '#153633'; g.fillRect(0, 0, W, 86);
  g.fillStyle = C; g.fillRect(0, 81, W, 5);
  g.textBaseline = 'alphabetic'; g.fillStyle = '#FFF8EC';
  g.font = `600 31px ${SERIF}`; g.textAlign = 'left'; g.fillText(`${fam.name} · ${t.zh}`, 56, 55);
  g.font = `26px ${SERIF}`; g.textAlign = 'right'; g.globalAlpha = 0.9; g.fillText('拧 给 你 听', W - 56, 54); g.globalAlpha = 1;

  // 立绘：深一点的家族色光晕底 + 细雪
  const AX = 48, AY = 112, AW = W - 96, AH = 586;
  g.save(); roundRect(g, AX, AY, AW, AH, 30); g.clip();
  // [art·12-09] 深绿绒 + 上方一束暖光（和屏幕上的 ART_BG 一致）
  g.fillStyle = '#153633'; g.fillRect(AX, AY, AW, AH);
  const rg = g.createRadialGradient(W / 2, AY + AH * 0.38, 20, W / 2, AY + AH * 0.38, AW * 0.5);
  rg.addColorStop(0, 'rgba(255,214,160,0.22)'); rg.addColorStop(0.58, 'rgba(255,214,160,0)');
  g.fillStyle = rg; g.fillRect(AX, AY, AW, AH);
  const R = lcg(t.index + 7);
  for (let i = 0; i < 70; i++) {
    const x = AX + R() * AW, y = AY + R() * AH, r = 1.4 + R() * R() * 4.2;
    g.globalAlpha = 0.35 + R() * 0.5; g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  if (im) {
    const h = AH - 16, w = (h * im.width) / im.height;
    g.save(); g.shadowColor = 'rgba(10,12,30,.35)'; g.shadowBlur = 30; g.shadowOffsetY = 12;
    g.drawImage(im, W / 2 - w / 2, AY + AH - h + 4, w, h); g.restore();
  }
  g.restore();
  g.strokeStyle = mix(C, '#FFF4E0', 0.35, 0.8); g.lineWidth = 2; roundRect(g, AX, AY, AW, AH, 30); g.stroke();
  // [blind·12-08] 左上的拉丁代号（WDOK 这类）去掉：评审看不懂，像乱码
  // 右下：签名物彩蛋
  if (echo) {
    g.font = `25px ${FONT}`;
    const tw = g.measureText(echo).width, bw = tw + 44, bx = AX + AW - bw - 22, by = AY + AH - 66;
    g.save(); g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = 10; g.shadowOffsetY = 3; g.fillStyle = 'rgba(255,248,236,.94)'; roundRect(g, bx, by, bw, 46, 23); g.fill(); g.restore();
    g.fillStyle = dark; g.textAlign = 'center'; g.fillText(echo, bx + bw / 2, by + 32);
  }

  // 称号 + 「清清爽爽的灯老头」
  let y = AY + AH;
  g.textAlign = 'center'; g.fillStyle = PC.ink; g.font = `700 76px ${SERIF}`;
  g.fillText(t.title, W / 2, y + 96);
  g.fillStyle = PC.ink2; g.font = `29px ${FONT}`;
  g.fillText(`${SUFFIX[suffix].word}的「${t.nickname}」`, W / 2, y + 146);
  // 标语 + 五个形容词
  g.fillStyle = PC.ink; g.font = `31px ${SERIF}`;
  g.fillText(`「${t.tagline}」`, W / 2, y + 204);
  {
    g.font = `24px ${FONT}`;
    const ws = t.adjectives.map((a) => g.measureText(a).width + 40), gap = 14;
    let x = W / 2 - (ws.reduce((a, b) => a + b, 0) + gap * (ws.length - 1)) / 2;
    const py = y + 228;
    t.adjectives.forEach((a, i) => {
      g.fillStyle = mix(C, '#FFFFFF', 0.82); roundRect(g, x, py, ws[i], 44, 22); g.fill();
      g.strokeStyle = mix(C, '#FFFFFF', 0.35); g.lineWidth = 1.5; g.stroke();
      g.fillStyle = dark; g.fillText(a, x + ws[i] / 2, py + 31);
      x += ws[i] + gap;
    });
  }
  y += 300;                                             // ≈ 998

  // 「你的盒子露馅了」+ 那一句 + 祝福 + 落款（字多就缩一点）
  const TX = 72, TW = W - 144, END = 1222;
  let fs = 32, lines, bl;
  for (;;) {
    g.font = `${fs}px ${FONT}`; lines = wrap(g, text.line, TW);
    g.font = `${fs - 1}px ${SERIF}`; bl = wrap(g, text.blessing, TW);
    const lh = Math.round(fs * 1.5);
    if (y + 44 + (lines.length + bl.length) * lh + 14 + 40 <= END || fs <= 25) break;
    fs -= 1;
  }
  const lh = Math.round(fs * 1.5);
  g.textAlign = 'left'; g.font = `600 24px ${FONT}`; g.fillStyle = dark;
  g.fillText('你的盒子露馅了', TX, y + 26);
  g.fillStyle = C; g.fillRect(TX, y + 38, 44, 3);
  y += 50;
  g.font = `${fs}px ${FONT}`; g.fillStyle = PC.ink;
  for (const l of lines) { g.fillText(l, TX, y + fs); y += lh; }
  y += 14;
  g.font = `${fs - 1}px ${SERIF}`; g.fillStyle = PC.bless;
  for (const l of bl) { g.fillText(l, TX, y + fs); y += lh; }
  g.textAlign = 'right'; g.font = `26px ${SERIF}`; g.fillText(`—— ${t.nickname}`, W - TX, y + 30);

  // 底栏：左边邮票（这只盒子的截图），右边最合拍
  const BY = 1242;
  g.strokeStyle = 'rgba(110,93,72,.35)'; g.lineWidth = 1.5; g.setLineDash([6, 8]); g.beginPath(); g.moveTo(TX, BY - 12); g.lineTo(W - TX, BY - 12); g.stroke(); g.setLineDash([]);
  {
    const sw = 186, sh = 140;
    const stamp = perforated(sw, sh, 4.5, 14, (q, w, h) => {
      q.fillStyle = '#FBF5E7'; q.fillRect(0, 0, w, h);
      const ix = 9, iy = 9, iw = w - 18, ih = h - 18;
      if (shot && shot.width > 0) {
        const a = iw / ih, sa = shot.width / shot.height;
        let cw = shot.width, ch = shot.height, cx = 0, cy = 0;
        if (sa > a) { cw = ch * a; cx = (shot.width - cw) / 2; } else { ch = cw / a; cy = (shot.height - ch) / 2; }
        q.drawImage(shot, cx, cy, cw, ch, ix, iy, iw, ih);
      } else { q.fillStyle = deep; q.fillRect(ix, iy, iw, ih); }
    });
    g.save(); g.translate(TX + sw / 2, BY + 18 + sh / 2); g.rotate(-0.04); g.shadowColor = 'rgba(60,40,20,.3)'; g.shadowBlur = 8; g.shadowOffsetY = 3; g.drawImage(stamp, -sw / 2, -sh / 2); g.restore();
  }
  if (match) {
    const MX = TX + 226;
    g.textAlign = 'left'; g.fillStyle = PC.ink2; g.font = `23px ${FONT}`; g.fillText('最合拍的小镇邻居', MX, BY + 48);
    g.fillStyle = PC.ink; g.font = `700 38px ${SERIF}`; g.fillText(match.title, MX, BY + 94);
    g.fillStyle = PC.ink2; g.font = `24px ${FONT}`; g.fillText(`「${match.nickname}」`, MX - 10, BY + 132);
    if (matchArt) { const h = 146, w = (h * matchArt.width) / matchArt.height; g.drawImage(matchArt, W - TX - w + 14, BY + 6, w, h); }
  }
  g.textAlign = 'center'; g.fillStyle = 'rgba(110,93,72,.7)'; g.font = `19px ${FONT}`;
  g.fillText('根据你摆的盒子算出 · 图个乐', W / 2, CARD_H - 14);
  return cv;
}

/** 问转发服务：{ line, blessing } | null（任何失败、超时、不合格都给 null → 用离线句） */
async function askWish(input) {
  const key = `mb.persona2.wish.${hash(JSON.stringify(input))}`;
  const hit = lsGet(key);
  if (hit) { try { const j = JSON.parse(hit); if (j && j.line && j.blessing) return j; } catch (e) { /* 坏缓存：重问 */ } }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), WISH_TIMEOUT);
  try {
    const r = await fetch(WISH_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal: ac.signal });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j || !j.ok || typeof j.line !== 'string' || typeof j.blessing !== 'string') return null;
    const out = { line: j.line, blessing: j.blessing };
    lsSet(key, JSON.stringify(out));
    return out;
  } catch (e) { return null; } finally { clearTimeout(timer); }
}

/**
 * 挂到壳上。
 * @param o.bus / o.BUS  壳的总线 / 事件名表
 * @param o.state    () => appState（'make' | 'listen' | 'receive'）
 * @param o.encode   () => 当前盒子的编码
 * @param o.decode   decodeBox3
 * @param o.ref      () => 起步盒（decodeBox3 的 box）或 null（= 示范盒）：玩家从哪只现成盒 / 空景开始做的（壳记在本机，不进链接）
 * @param o.grab     () => 刚画完一帧的 WebGL canvas
 * @param o.frame    () => { objects: [罩子, 底座], camera }（截图只留盒子那一块）
 * @param o.anchor   () => { x, y } 小签贴在哪（钥匙在屏幕上的位置）
 * @param o.quiet    () => 预览 / 送礼成功页开着时不冒小签
 */
export function mountPersona(o) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  let shot = null;            // 第 3 圈截的一帧（canvas）
  let lastLaps = 0, shotTimer = 0;
  // [persona·visit] 来串门的小镇居民（3D 摆件，visitor.js）；没给 THREE / caseRig 就不来（只有小签，老样子）
  // [blind·12-08 守盒人] 收礼页也建（链接里有人格戳时，听完歌它从盒子里出来）；deferCompile：揭开后后台编，不进首帧
  const visitor = o.THREE && o.caseRig ? createVisitor({ THREE: o.THREE, caseRig: o.caseRig, camera: o.camera, view: o.view, floorY: o.floorY, BR: o.BR, domeH: o.domeH, particles: o.particles, rects: o.rects, reframe: o.reframe, domeR: o.domeR, url: portraitURL }) : null;
  const hit = document.createElement('button');
  hit.type = 'button'; hit.id = 'pz-visit'; hit.setAttribute('aria-label', '这只盒子像你：点开看看');
  document.body.appendChild(hit);
  const tag = document.createElement('button');
  tag.type = 'button'; tag.id = 'pz-tag';
  document.body.appendChild(tag);
  let tagTimer = 0, tagAt = -1e9, closedAt = -1e9;
  const hideTag = () => { tag.classList.remove('on'); clearTimeout(tagTimer); };
  // 和「怎么玩」排先后（onboard.js 问 shell.holdHowto）：小签先出；卡开着、刚收起 3 秒内、小签露面不到 8 秒（没点它）时，「怎么玩」等着
  const TAG_FIRST = 8000, AFTER_CLOSE = 3000;
  /** 小签贴哪儿：有来串门的居民 = 它头顶；没有 = 钥匙旁 */
  function placeTag() {
    const v = visitor && visitor.on ? visitor.top() : null;
    tag.classList.toggle('visit', !!v);
    const a = v || (o.anchor && o.anchor()) || { x: innerWidth / 2, y: innerHeight * 0.8 };
    const w = tag.offsetWidth || 160;
    tag.style.left = `${Math.max(16 + w / 2, Math.min(innerWidth - 16 - w / 2, a.x))}px`;
    tag.style.top = `${Math.max(70, Math.min(innerHeight - 90, v ? a.y : a.y - 34))}px`;
  }
  function showTag(text = '这只盒子像你') {
    tag.textContent = text; tag.className = '';
    placeTag(); tagAt = performance.now();
    requestAnimationFrame(() => { placeTag(); tag.classList.add('on'); });
  }

  /** 截一帧：只留盒子那一块（外扩一点、按 4:3 补齐，邮票用），缩到 ≤ 1400 宽 */
  function capture() { const c = captureBox({ grab: o.grab, frame: o.frame, aspect: 4 / 3 }); if (c) shot = c; }

  // —— 做的一侧 ——
  const SOFT = { still: '亲手放一件、刷一笔，它才会像你', few: '再摆两三样东西，盒子才认得出你' };   // [edit·b1] C5：原句「再动一动它」太含糊
  let maxLap = -1;             // 这一首放到了第几圈（0 起）
  o.bus.on(o.BUS.SONG_START, (e) => { lastLaps = (e && e.laps) || 0; maxLap = -1; hideTag(); clearTimeout(shotTimer); });
  o.bus.on(o.BUS.LAP, (e) => { if (e && typeof e.lap === 'number') maxLap = Math.max(maxLap, e.lap); if (e && e.stage === 2 && lastLaps >= 2) { clearTimeout(shotTimer); shotTimer = setTimeout(capture, 1800); } });   // [fb·12-14 A] 截「第 3 圈织体」那一圈：拧满 = 第 3 圈，拧 2 圈 = 第 2 圈（stage 2）
  o.bus.on(o.BUS.EDIT_BEGIN, () => { hideTag(); shot = null; if (visitor) visitor.leave(); });   // 改盒子了：不一定还像它，居民化成雪走掉
  o.bus.on('ritual:sealing', () => { hideTag(); if (visitor) visitor.moveIn(); });   // [blind·12-08 守盒人] 封存：它住进罩子里，随礼物一起封起来
  o.bus.on('song:over', (e) => {
    // [fb·12-14 A] 唱满两圈就算（原来只认拧满 4 圈：手机上手指绕钥匙一圈只拧到 2–3 咔 = 唱 2 圈，唱完什么都不出、也没提示）。轻拧只唱 1 圈的照旧不出
    if (!e) return;
    if (!((e.why === 'end' && lastLaps >= 2) || (e.why === 'stop' && maxLap >= 2))) return;   // 放完（≥ 2 圈），或者听满两圈之后停下（[fb·12-06] 用户：停下也该出）
    if (o.state() === 'receive') {   // [blind·12-08 守盒人] 收礼页：链接里有戳 → 它从盒子里出来，小签「这只盒子的守盒人」
      const g = guardOf();
      if (g && visitor) visitor.show(g.code, () => { if (!state.open && o.state() === 'receive') showTag(GUARD_TAG); o.bus.emit('guard:shown', { code: g.code }); });   // [gift·b5] guard:shown：守盒人站稳了（ui/hand.js 等它再出「亲手摆的」那一行）
      return;
    }
    if (o.state() !== 'make') return;
    if (o.quiet && o.quiet()) return;   // [fb·p2b] 预览 TA 收到的样子 / 封好了的面板开着：不出小签
    const p = current();
    if (!p) return;
    if (p.cls.eligible) {
      // [persona·visit] 雪往盒子旁边聚 → 聚成这只盒子像的那位居民 → 站稳了，小签挂到它头上
      if (visitor) visitor.show(p.cls.code, () => { if (!state.open && o.state() === 'make') showTag(); });
      else showTag();
    } else { tag.textContent = SOFT[p.cls.why] || SOFT.still; tag.className = 'soft'; o.bus.emit('persona:soft', { why: p.cls.why || 'still' }); tagTimer = setTimeout(hideTag, 6000); placeTag(); tagAt = performance.now(); requestAnimationFrame(() => { placeTag(); tag.classList.add('on'); }); }
  });
  tag.addEventListener('click', (ev) => { ev.stopPropagation(); if (!tag.classList.contains('soft')) openCard(); });
  hit.addEventListener('click', (ev) => { ev.stopPropagation(); openCard(); });
  for (const el of [tag, hit]) for (const t of ['pointerdown', 'pointerup']) el.addEventListener(t, (ev) => ev.stopPropagation());
  hit.addEventListener('pointerenter', () => tag.classList.add('hot')); hit.addEventListener('pointerleave', () => tag.classList.remove('hot'));

  // —— [blind·12-08 守盒人] 收礼端：型号来自链接里的人格戳（起步盒只在做的人本机，收礼端算不出同一型） ——
  const GUARD_TAG = '这只盒子的守盒人';
  function codeOfIndex(i) { return DIMS.map((d, k) => ((i >> (DIMS.length - 1 - k)) & 1 ? d.b.key : d.a.key)).join(''); }
  function guardOf() {
    const s = o.linkStamp && o.linkStamp();
    if (!s || s.v !== PERSONA_VERSION || !Number.isInteger(s.index) || s.index < 0 || s.index >= 1 << DIMS.length) return null;
    const code = codeOfIndex(s.index);
    if (!typeOf(types, code)) return null;
    const L = (o.letter && o.letter()) || null;
    const from = L && typeof L.from === 'string' && L.from.trim() ? L.from.trim() : 'TA';
    return { code, from };
  }
  /** 封存 / 分享那一刻要盖的戳：够格才盖 */
  function stampNow() {
    try { const p = current(); return p && p.cls.eligible ? { v: p.cls.v, index: p.cls.index } : null; } catch (e) { return null; }
  }

  /** 当前盒子（按链接解码后的样子算，相对起步盒） */
  function current() {
    const d = o.decode(o.encode());
    if (!d || !d.ok) return null;
    let ref = null;
    try { ref = (o.ref && o.ref()) || null; } catch (e) { ref = null; }
    return { box: d.box, ...personaOf(d.box, ref) };
  }

  // —— 卡片面板：两面卡（DOM，按 1080 宽的设计尺寸 × --u 缩放）；「存成图片」导出 drawCard 那张完整的卡 ——
  const panel = document.createElement('div');
  panel.id = 'pz-card';
  const el = (tag0, cls, txt) => { const e = document.createElement(tag0); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const boxEl = el('div', 'pz-box');
  const stage = el('div', 'pz-stage'), flip = el('div', 'pz-flip');
  const front = el('div', 'pz-face pz-front'), backF = el('div', 'pz-face pz-back-f');
  flip.append(front, backF); stage.appendChild(flip);
  const row = el('div', 'pz-row');
  const save = el('a', 'pz-btn pz-save', '存成图片');
  const cp = el('button', null, '复制卡上这段话'); cp.type = 'button';   // [gift·R5 C3] 原来「复制这句话」没说是哪一句
  const close = el('button', null, '收起'); close.type = 'button';
  // [gift·R5 C3] 人格卡是条支线：做礼物时多一个回到送礼主线的入口（关卡 → 点工具栏「写信封存」：没封 = 写信页，封好了 = 送礼成功页）
  const toGift = el('button', null, '写信送给 TA'); toGift.type = 'button';
  toGift.addEventListener('click', () => { closeCard(); const b = document.querySelector('#ui [data-act="seal"]'); if (b) setTimeout(() => b.click(), 320); });
  const coarse = matchMedia('(pointer: coarse)').matches;
  const hint = el('div', 'pz-hint');
  row.append(save, cp, toGift, close);
  const back = el('button', 'pz-back', '‹ 返回'); back.type = 'button';   // [fb·p2b]
  back.addEventListener('click', () => closeCard());
  const sheet = el('div', 'pz-sheet'), sheetImg = el('img'), sheetHint = el('div', 'pz-hint', '长按图片，存到相册'), sheetClose = el('button', null, '好了'); sheetClose.type = 'button';
  sheet.append(sheetImg, sheetHint, sheetClose);
  sheetClose.addEventListener('click', (ev) => { ev.stopPropagation(); sheet.classList.remove('on'); });
  boxEl.append(stage, row, hint);
  panel.append(back, boxEl, sheet);
  document.body.appendChild(panel);
  const stop = (ev) => ev.stopPropagation();
  for (const t of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'click', 'touchstart']) panel.addEventListener(t, stop, { passive: true });
  panel.addEventListener('click', (ev) => { if (ev.target === panel || ev.target === boxEl) closeCard(); });
  close.addEventListener('click', () => closeCard());
  cp.addEventListener('click', async () => {
    if (!state.t || !state.text) return;
    const ok = await copyText(`这只盒子像雪夜小镇的${state.t.title}「${state.t.nickname}」。${state.text.line}${state.text.blessing}——${state.t.nickname}`);
    cp.textContent = ok ? '已复制 ✓' : '没复制上';
    setTimeout(() => { cp.textContent = '复制卡上这段话'; }, 1800);
  });
  // 存成图片：电脑 = 直接下载（a[download]）；手机 = 弹出成图，长按存（微信里只能这样）
  save.addEventListener('click', (ev) => { if (!coarse) { if (!save.href || save.dataset.pending) ev.preventDefault(); return; } ev.preventDefault(); if (exportUrl) { sheetImg.src = exportUrl; sheet.classList.add('on'); } });
  function sizeCard() {
    const cw = Math.floor(Math.min((innerHeight - (innerWidth <= 640 ? 150 : 118)) * 0.75, innerWidth - 28, 720));
    panel.style.setProperty('--cw', `${Math.max(240, cw)}px`);
  }

  // 素材（Codex 画的金色家族徽记、卡角、印章；没到 = 不挂，卡照样能看）
  const DECO = 'ui/persona/deco/';
  const decoUrl = (f) => new URL(DECO + f, document.baseURI).href;
  const decoOk = {};
  for (const f of ['emblem_hearth.webp', 'emblem_fire.webp', 'emblem_cedar.webp', 'emblem_aurora.webp', 'corner_gold.webp', 'stamp_ink.webp']) loadImg(decoUrl(f)).then((im) => { decoOk[f] = !!im; });
  art(ART.paper).then((u) => { if (u) panel.style.setProperty('--paper', `url("${u}")`); });

  /** 卡角四枚 */
  function corners(face) { if (!decoOk['corner_gold.webp']) return; for (const k of ['tl', 'tr', 'bl', 'br']) { const im = el('img', `pz-corner ${k}`); im.alt = ''; im.src = decoUrl('corner_gold.webp'); face.appendChild(im); } }
  function strip(t, fam, right) {
    const s = el('div', 'pz-strip pz-serif');
    const ef = `emblem_${t.family}.webp`;
    if (decoOk[ef]) { const im = el('img'); im.alt = ''; im.src = decoUrl(ef); s.appendChild(im); }
    s.append(el('span', null, `${fam.name} · ${t.zh}`), el('span', 'r', right));
    return s;
  }
  /** 立绘框里的细雪（同一型固定） */
  function snowBg(t) {
    const R = lcg(t.index + 7), dots = [];
    for (let i = 0; i < 46; i++) { const x = (R() * 100).toFixed(1), y = (R() * 100).toFixed(1), r = (1.2 + R() * R() * 3.6).toFixed(1), a = (0.35 + R() * 0.5).toFixed(2); dots.push(`radial-gradient(circle at ${x}% ${y}%, rgba(255,255,255,${a}) 0, rgba(255,255,255,${a}) ${r}px, rgba(255,255,255,0) ${(+r + 0.8).toFixed(1)}px)`); }
    return dots.join(',');
  }
  const refs = {};
  function build(t, fam, m, echo) {
    const C = fam.color;
    panel.style.setProperty('--fc', C);
    panel.style.setProperty('--fdark', mix(C, '#2E241A', 0.45));
    // [art·12-09] 肖像底：家族色影棚渐变 → 深绿绒 + 上方一束暖光（物料语言方案一：小人站在盒子的世界里，不像商品图）
    panel.style.setProperty('--artbg', ART_BG);
    panel.style.setProperty('--artline', 'rgba(201,165,107,.6)');
    panel.style.setProperty('--ink', decoOk['stamp_ink.webp'] ? `url("${decoUrl('stamp_ink.webp')}")` : 'none');
    // 正面
    const art0 = el('div', 'pz-art'), snow = el('div', 'snow'), halo = el('div', 'halo'), fig = el('img', 'fig');
    snow.style.setProperty('--snow', snowBg(t)); fig.alt = t.title; fig.src = portraitURL(t.code);
    art0.append(snow, halo, fig);   // [blind·12-08] 不再挂拉丁代号
    if (echo) art0.appendChild(el('div', 'echo', echo));
    const names = el('div', 'pz-names');
    const title = el('div', 'pz-title pz-serif'), nick = el('div', 'pz-nick', `${SUFFIX[state.cls.suffix].word}的「${t.nickname}」`), tagl = el('div', 'pz-tagl pz-serif', `「${t.tagline}」`);
    const stamps = el('div', 'pz-stamps');
    const rs = lcg(t.index + 31);
    for (const a of t.adjectives) { const sp = el('span', decoOk['stamp_ink.webp'] ? '' : 'noink', a); sp.style.setProperty('--r', `${((rs() - 0.5) * 9).toFixed(1)}deg`); stamps.appendChild(sp); }
    names.append(title, nick, tagl, stamps);
    const turnbox = el('div', 'pz-turnbox');
    const st = stampCanvas(fam);
    const G = state.guard;   // [blind·12-08 守盒人] 收礼端：写给收礼的人
    const tb = el('div'); tb.append(el('div', 't1', G ? `它住在这只盒子里，替${G.from}陪着你` : '这只盒子是你摆的，它悄悄露了馅'), (() => { const d = el('div', 't2 pz-serif', '翻过来看看 '); d.appendChild(el('b', null, '↻')); return d; })());
    turnbox.append(st, tb);
    turnbox.addEventListener('click', (ev) => { ev.stopPropagation(); turn(true); });
    front.replaceChildren(strip(t, fam, G ? '守 盒 人' : '拧 给 你 听'), art0, names, turnbox, el('div', 'pz-small', G ? `${G.from}摆这只盒子的样子，请来了它 · 图个乐` : '根据你摆的盒子算出 · 图个乐'));
    corners(front);
    // 背面
    const inner = el('div', 'pz-backin');
    const line = el('div', 'pz-line', state.text.line), bless = el('div', 'pz-bless pz-serif', state.text.blessing);
    if (G) line.style.display = 'none';   // 「露馅」那句是说给做的人的，收礼端不出
    const bio = el('div', 'pz-bio');
    const bp = el('p', null, t.portrait), dl = el('dl');
    for (const [k, v] of [['长处', t.strengths], ['小软肋', t.soft], ['圣诞这样过', t.christmas]]) dl.append(el('dt', 'pz-serif', k), el('dd', null, v));
    bio.append(el('div', 'pz-h', `${t.nickname}的小传`), bp, dl);
    const match = el('div', 'pz-match');
    if (m) { const mi = el('img'); mi.alt = m.title; mi.src = portraitURL(m.code); const mt = el('div'); mt.append(el('div', 'm1', '最合拍的小镇邻居'), el('div', 'm2 pz-serif', m.title), el('div', 'm3', `「${m.nickname}」`), el('div', 'm4', t.match.line)); match.append(mi, mt); }
    const tbk = el('button', 'pz-turnback', '↺ 翻回正面'); tbk.type = 'button';
    tbk.addEventListener('click', (ev) => { ev.stopPropagation(); turn(false); });
    inner.append(el('div', 'pz-h', G ? `${t.nickname}想对你说` : '你的盒子露馅了'), line, bless, el('div', 'pz-sig pz-serif', `—— ${t.nickname}`), el('hr', 'pz-hr'), bio, el('hr', 'pz-hr'), match, tbk);
    backF.replaceChildren(strip(t, fam, '小 传'), inner);
    corners(backF);
    Object.assign(refs, { fig, title, nick, tagl, stamps: [...stamps.children], turnbox, line, bless, inner });
  }
  /** 正面下半那枚邮票：这只盒子的截图 */
  function stampCanvas(fam) {
    const sw = 186 * 2, sh = 140 * 2;
    return perforated(sw, sh, 9, 28, (q, w, h) => {
      q.fillStyle = '#FBF5E7'; q.fillRect(0, 0, w, h);
      const ix = 18, iy = 18, iw = w - 36, ih = h - 36;
      if (shot && shot.width > 0) {
        const a = iw / ih, sa = shot.width / shot.height;
        let cw = shot.width, ch = shot.height, cx = 0, cy = 0;
        if (sa > a) { cw = ch * a; cx = (shot.width - cw) / 2; } else { ch = cw / a; cy = (shot.height - ch) / 2; }
        q.drawImage(shot, cx, cy, cw, ch, ix, iy, iw, ih);
      } else { q.fillStyle = mix(fam.color, '#1B1F33', 0.5); q.fillRect(ix, iy, iw, ih); }
    });
  }
  let turned = false;
  function turn(on) { finishReveal(); turned = on; flip.classList.toggle('turned', on); if (on) refs.inner.scrollTop = 0; }
  front.addEventListener('click', (ev) => { if (revealing) { ev.stopPropagation(); finishReveal(); } });

  // —— 揭晓：剪影 → 上色（一圈光）→ 名字一个字一个字出来 → 外号、台词 → 五枚印章一枚枚盖上 → 「翻过来看看」 ——
  let revealing = false, timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  const seen = new Set();        // 这一回打开过的型：再打开不再从剪影演一遍
  function typeTitle(text, step = 95) { refs.title.replaceChildren(); [...text].forEach((ch, i) => later(i * step, () => { const s = el('i', null, ch); refs.title.appendChild(s); })); return text.length * step; }
  function startReveal(t, full) {
    for (const x of timers) clearTimeout(x); timers = [];
    const { nick, tagl, stamps, turnbox } = refs;
    if (!full) { revealing = false; front.className = 'pz-face pz-front'; refs.title.textContent = t.title; return; }
    revealing = true;
    front.className = 'pz-face pz-front sil';
    refs.title.textContent = ''; for (const x of [nick, tagl, turnbox]) x.classList.add('hide'); for (const s of stamps) s.classList.add('hide');
    const T0 = 650;
    later(T0, () => { front.classList.remove('sil'); front.classList.add('lit'); });
    later(T0 + 900, () => { const d = typeTitle(t.title); later(d + 120, () => nick.classList.remove('hide')); later(d + 520, () => tagl.classList.remove('hide'));
      stamps.forEach((s, i) => later(d + 900 + i * 170, () => s.classList.remove('hide')));
      later(d + 900 + stamps.length * 170 + 250, () => { turnbox.classList.remove('hide'); revealing = false; }); });
  }
  function finishReveal() {
    if (!revealing) return;
    for (const x of timers) clearTimeout(x); timers = [];
    revealing = false;
    front.className = 'pz-face pz-front';
    refs.title.textContent = state.t ? state.t.title : '';
    for (const x of [refs.nick, refs.tagl, refs.turnbox, ...refs.stamps]) x.classList.remove('hide');
  }

  // —— 导出：drawCard 画完整的一张（正反面的内容都在上面）——
  let exportUrl = null, exportSeq = 0;
  async function renderExport(t, fam, m, echo, im, mim) {
    const my = ++exportSeq;
    save.dataset.pending = '1';
    const cv = drawCard({ shot, t, fam, suffix: state.cls.suffix, text: state.text, echo, art: im, match: m, matchArt: mim });
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    if (my !== exportSeq || !blob) return;
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    exportUrl = URL.createObjectURL(blob);
    save.href = exportUrl; delete save.dataset.pending;
    if (sheet.classList.contains('on')) sheetImg.src = exportUrl;
  }

  let openSeq = 0;
  const state = { open: false, source: null, t: null, cls: null, text: null, echo: null };
  /** 打开卡。from = 屏幕上从哪儿飞出来（来串门的居民 / 小签），没有 = 原地淡入 */
  async function openCard() {
    toGift.hidden = o.state() !== 'make' || !!(o.quiet && o.quiet());   // [gift·R5 C3] 只在布置中露出（收礼页、预览、送礼成功页里不要）
    // [blind·12-08 守盒人] 收礼端：型号用链接里的戳；满 / 简、签名物彩蛋按这只盒子本身算（不依赖起步盒）
    const g = o.state() === 'receive' ? guardOf() : null;
    let p;
    if (g) {
      const d = o.decode(o.encode());
      if (!d || !d.ok) return;
      const q = personaOf(d.box, null);
      p = { box: d.box, ...q, cls: { ...q.cls, code: g.code, eligible: true } };
    } else {
      p = current();
      if (!p || !p.cls.eligible) return;
    }
    hideTag();
    const seq = ++openSeq;
    const t = typeOf(types, p.cls.code), m = typeOf(types, matchOf(p.cls.code));
    const fam = TYPES.families[t.family];
    const fb = fallbackReading(t, p.features, p.cls);
    if (!shot) capture();
    const echo = g ? null : echoOf(t.code, p.features);   // [blind·12-08 守盒人] 彩蛋「你也请来了…」是说给摆盒子的人的，收礼端不出
    Object.assign(state, { open: true, source: 'offline', t, cls: p.cls, text: { line: fb.line, blessing: fb.blessing }, echo, guard: g });
    save.style.display = cp.style.display = g ? 'none' : '';   // 收礼端只看、不导出（那张图是写给做的人的）
    save.download = `这只盒子像${t.title}.png`;
    save.removeAttribute('href');
    hint.textContent = coarse && !g ? '点「存成图片」，长按就能存到相册' : '';
    const [im, mim] = await Promise.all([portrait(t.code), portrait(m.code), document.fonts && document.fonts.ready]);
    if (seq !== openSeq) return;
    sizeCard();
    build(t, fam, m, echo);
    turned = false; flip.classList.remove('turned');
    const full = !seen.has(t.code); seen.add(t.code);
    startReveal(t, full);
    // 从居民身上飞出来：先把卡缩到它的屏幕外框上，再放开
    const from = (visitor && visitor.rect()) || null;
    panel.scrollTop = 0;
    panel.classList.add('on', 'landing');
    if (from) {
      stage.style.transition = 'none';
      const r = stage.getBoundingClientRect();
      const k = Math.max(0.08, Math.min((from.x1 - from.x0) / r.width, (from.y1 - from.y0) / r.height));
      stage.style.transform = `translate(${from.x0 + (from.x1 - from.x0) / 2 - (r.left + r.width * k / 2)}px, ${from.y0 + (from.y1 - from.y0) / 2 - (r.top + r.height * k / 2)}px) scale(${k})`;
      stage.style.opacity = '0.3';
      void stage.offsetWidth;
      stage.style.transition = 'transform .75s cubic-bezier(.2,.85,.25,1), opacity .35s ease';
      stage.style.transform = ''; stage.style.opacity = '';
    } else { stage.style.transition = 'none'; stage.style.transform = 'translateY(14px) scale(.96)'; void stage.offsetWidth; stage.style.transition = 'transform .55s cubic-bezier(.2,.8,.3,1)'; stage.style.transform = ''; }
    setTimeout(() => panel.classList.remove('landing'), 500);
    o.bus.emit('persona:card', { open: true, code: p.cls.code });
    if (g) return;   // 收礼端：不导出、不问模型
    renderExport(t, fam, m, echo, im, mim);
    const w = await askWish(modelInput(p.features, p.cls));
    if (!w || seq !== openSeq || !state.open) return;
    state.source = 'model'; state.text = w;
    // 模型句回来了：背面那两句淡出淡入换掉，导出图重画
    for (const x of [refs.line, refs.bless]) x.style.opacity = '0';
    setTimeout(() => { if (seq !== openSeq) return; refs.line.textContent = w.line; refs.bless.textContent = w.blessing; for (const x of [refs.line, refs.bless]) x.style.opacity = '1'; }, 800);
    renderExport(t, fam, m, echo, im, mim);
  }
  function closeCard() {
    if (!state.open) return;
    state.open = false; openSeq++; closedAt = performance.now();
    finishReveal();
    panel.classList.remove('on'); sheet.classList.remove('on');
    o.bus.emit('persona:card', { open: false });
    if (o.state() === 'make' && !(o.quiet && o.quiet())) showTag();   // 收起后小签还在（居民头上 / 钥匙旁），可以再打开
    else if (o.state() === 'receive' && visitor && visitor.on) showTag(GUARD_TAG);
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (sheet.classList.contains('on')) sheet.classList.remove('on'); else closeCard(); } });
  addEventListener('resize', () => { if (tag.classList.contains('on')) placeTag(); if (state.open) sizeCard(); });

  /** 每帧：居民的动画 + 小签 / 点击区跟着它（收礼、预览、送礼成功页开着时藏起来） */
  function update(dt) {
    if (!visitor) return;
    const hide = !!(o.quiet && o.quiet());   // [blind·12-08 守盒人] 收礼页不再藏（守盒人）
    visitor.root.visible = visitor.on && !hide;
    visitor.update(dt);
    const r = !hide && visitor.ready ? visitor.rect() : null;
    hit.classList.toggle('on', !!r && !state.open);
    if (r) { hit.style.left = `${r.x0}px`; hit.style.top = `${r.y0}px`; hit.style.width = `${r.x1 - r.x0}px`; hit.style.height = `${r.y1 - r.y0}px`; }
    if (tag.classList.contains('on') && tag.classList.contains('visit')) placeTag();
    if (hide && tag.classList.contains('visit')) hideTag();
  }

  return {
    openCard, closeCard, capture, update, stampNow,
    /** 取景要多包住的点（来串门的居民；盒子坐标） */
    visitorPts: () => (visitor ? visitor.points() : []),
    /** 送礼成功页的预告：够格 → { family:{name,color}, art（立绘地址，预告里做成剪影） }；不够格 → null。不给型名（点开才看） */
    peek() {
      try {
        const p = current();
        if (!p || !p.cls.eligible) return null;
        const t = typeOf(types, p.cls.code);
        portrait(t.code);                                // 先把立绘拉下来，点开时就不用等
        return { family: TYPES.families[t.family], art: portraitURL(t.code), seen: seen.has(t.code), title: t.title };   // [gift·R5 D3] 看过了就别再当谜底
      } catch (e) { return null; }
    },
    /** 「怎么玩」要不要再等等（onboard.js 经 shell.holdHowto 问） */
    holding() {
      const now = performance.now();
      return state.open || now - closedAt < AFTER_CLOSE || (tag.classList.contains('on') && now - tagAt < TAG_FIRST);
    },
    /** 自测：导出图的地址、翻面、来串门的居民 */
    get exportUrl() { return exportUrl; }, turn, finishReveal,
    get visitor() { return visitor ? { on: visitor.on, ready: visitor.ready, code: visitor.code, rect: visitor.rect(), top: visitor.top() } : null; },
    get state() { return { open: state.open, source: state.source, code: state.cls && state.cls.code, suffix: state.cls && state.cls.suffix, title: state.t && state.t.title, echo: state.echo, text: state.text, hasShot: !!shot, tag: tag.classList.contains('on') ? tag.textContent : null, turned, revealing }; },
  };
}
