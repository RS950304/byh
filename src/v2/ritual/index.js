// 写信与封存仪式（12-02 用户新四条之三：「神圣的仪式，盖棺定论」）。设计 docs/陪伴与封存仪式设计.html §B；接口 docs/m2-contract-changes/ritual.md。
//
//   做的一侧：工具栏「写信封存」→ 一张信纸（给谁 / 一句话 / 落款）→「封存」→ 仪式约 6.5 秒：
//     信纸收进信封 → 封口合上 → 一滴金蜡 → 黄铜印压下（印 = 这只盒子的人格花纹）→ 信封落进盒子，底座正面多一枚蜡封
//     → 钥匙最后拧半圈「咔哒」→ 小田鼠郑重鞠躬 → 一声钟，光落定 → 这一刻生成链接（带信 + 人格戳）→ 卡片和「复制链接 / 存卡片 / 录视频」。
//     封好之后只能看、听；想改要点「拆开封印」（确认一次）：蜡封碎掉、工具回来，信留作草稿。已经发出去的链接不受影响。
//   收的一侧（镜像）：盒子揭开后，顶上是一只封着同一枚印的信封，钥匙先不让拧；点封蜡（或点钥匙 / 底座上的蜡封）→ 蜡裂开、
//     底座的蜡封碎成金屑、小田鼠挥手 → 信从信封里抽出来展开 → 读完点一下，信收成顶上的信笺，钥匙邀请出来。
//   声音：这里只放占位（借现有音色 bell / thump / block / brush / drop 和 fx 'ratchet'），正式的声音规格交 E 线（ritual.md §4）。
//   所有字走 textContent，不拼 HTML。
//
//   [fb·p2b] 第二期（玩家反馈）：
//     - 邮票 = 打开写信页时截的这只盒子的定格画面（stamp.js），完成页、收礼端（本地重截）同一套；
//     - 蜡封换成西式（sigil.js）：Codex 的酒红蜡池 + 程序压纹的落款花押，处处同一枚，不看人格；
//     - 封完先到「送礼成功」页（showDone）：复制礼物链接是主按钮，人格改成「送你一个小发现」里点开才看（不再自动弹）；
//     - 页内「预览 TA 收到的样子」（enterPreview / exitPreview）：用当前没封的信和盒子，原样走一遍收礼三步；
//     - 收礼首屏重排（recvLayout）：电脑 = 球偏右、信封斜靠在左边桌上；手机 = 球上移、信封在下方前景；转屏重排。
import { sealSpec, sealChars, sealCanvas, drawSeal, buildSeal, sealDataURL, brokenDataURL, crackClip, loadSealArt, sealArt } from './sigil.js';   // [fb·p2b] 西式蜡封
import { makeStamp } from './stamp.js';                 // [fb·p2b] 自家盒子的邮票
import { captureBox, silRect } from '../ui/snap.js';    // [fb·p2b] [fb·p3] silRect：明信片贴着盒子轮廓取景
import { drawPostcard, mountPostcard } from './postcard.js';
import { revealed } from '../boot.js';                   // [perf·12-06] 蜡封素材等揭开后再取   // [fb·p3] 明信片 + 二维码
import { createReceive } from '../ui/receive.js';       // [fb·p2b] 页内预览复用收礼的信笺 / 按钮
import { encodeBox3 } from '../data/codec3.js';         // [fb·p2b] 本机封存记录：老 v3 记录按 v4 规范化再比
import { sendGift, copyText, giftText, canShare, isWeChat, giftTitle } from '../ui/gift-share.js';      // [fb·p1] 复制文案「🎁 …拆开听听：」+ 链接；触屏走系统分享
import { propMaterial } from '../../../lab/props/kit.js';
import { art, ART } from '../ui/dock.js';   // [ui·r12] 信纸上的邮票画芯
import { handLine } from '../data/hand.js';   // [gift·b5] 写信页的亲手痕迹小结

import { STORE, SEAL_STYLES, SEAL_DEFAULT } from '../contract.js';
import { sealSpot } from './seal-spot.js';   // [p24·加载] 3D 蜡封落点：查表（原来每次打 59 条射线）
export const SEAL_STORE = STORE.SEAL;                 // { code, plain }：本机封存记录（plain = 不盖戳的编码，用来认「还是那只盒子」）
const DRAFT_STORE = STORE.LETTER_DRAFT;
const PICK_STORE = 'mb.v2.sealPick';   // [fb·F1] 上次选的图章（本机）
const LIM = { to: 12, text: 120, from: 12 };           // 界面上的字数上限（链接上限是字节：to 127 / text 511 / from 127，见 codec3 LETTER_MAX）
const enc = new TextEncoder();
const bytes = (s) => enc.encode(s).length;
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* */ } };
const lsDel = (k) => { try { localStorage.removeItem(k); } catch (e) { /* */ } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const CSS = `
/* [ui·r12] 写信 / 封好 / 拆封印的面板改成冬夜玻璃 · 明信片语言（postcard.css 的 token）：墨绿玻璃框 + 暖白信纸（邮票齿边）+ 酒红封蜡 */
:root { --paper: #f4ead6; --paper2: #eadcbf; --ink: #3A2E22; --ink2: #7A6A55; --wax: #873D32; }
#rt-write { position: fixed; inset: 0; z-index: 30; background: radial-gradient(ellipse at 50% 55%, rgba(6,14,16,.5), rgba(4,8,12,.74)); opacity: 0; pointer-events: none; transition: opacity .45s ease; touch-action: auto; }
#rt-write.on { opacity: 1; pointer-events: auto; }
#rt-write .rt-frame { position: absolute; left: 0; top: 0; box-sizing: border-box; border-radius: 22px; border: 1px solid var(--edge, rgba(201,172,112,.65));
  background: linear-gradient(180deg, rgba(101,144,143,.12), rgba(101,144,143,0) 30%), var(--grain, none), rgba(16,38,36,.97); background-size: auto, 256px 256px, auto; background-blend-mode: normal, soft-light, normal;
  box-shadow: inset 0 1px 0 rgba(237,244,237,.24), 0 24px 60px rgba(0,0,0,.55); transition: opacity .3s ease; }
#rt-write .rt-frame::before, #rt-write .rt-frame::after { content: ""; position: absolute; top: -1px; width: 64px; height: 64px; background: var(--frost) no-repeat 0 0 / contain; pointer-events: none; opacity: .8; }
#rt-write .rt-frame::before { left: -1px; } #rt-write .rt-frame::after { right: -1px; transform: scaleX(-1); }
#rt-write .rt-frame .pcard-h { position: absolute; left: 0; right: 0; top: 14px; justify-content: center; margin: 0; }
#rt-write .rt-acts { position: absolute; left: 50%; transform: translateX(-50%); display: flex; gap: 14px; align-items: center; transition: opacity .3s ease; }
#rt-write .rt-note { position: absolute; left: 50%; transform: translateX(-50%); width: min(460px, calc(100vw - 40px)); text-align: center; font-size: 12.5px; line-height: 1.6; color: var(--ice2, #B8C9C0); letter-spacing: .04em; transition: opacity .3s ease; }
#rt-write .rt-note .rt-nl { display: block; white-space: nowrap; }   /* [fb·p1] 两行写死，不在句中断 */
/* [fb·p1] 封存心意：酒红实底 + 金细边 + 象牙字 + 小蜡封；电脑 240×52，手机满宽 52 高 */
#rt-write .rt-btn.rt-seal { width: 240px; height: 52px; padding: 0 22px; justify-content: center; gap: 10px; border-radius: 26px; border: 1px solid #E2C27E; color: #F8EEDB; font-size: 17px; letter-spacing: .26em;
  background: linear-gradient(180deg, #A24A3C, #873D32 62%, #742f26); box-shadow: inset 0 1px 0 rgba(255,226,200,.28), inset 0 -1px 0 rgba(60,14,8,.4), 0 0 0 3px rgba(9,27,29,.45), 0 8px 22px rgba(60,14,8,.45); text-shadow: 0 1px 1px rgba(60,14,8,.5); }
#rt-write .rt-btn.rt-seal span { margin-right: -.26em; }
#rt-write .rt-btn.rt-seal:hover { background: linear-gradient(180deg, #AE5242, #8F4236 62%, #7a3228); box-shadow: inset 0 1px 0 rgba(255,226,200,.32), 0 0 0 3px rgba(9,27,29,.45), 0 0 0 4px rgba(242,215,154,.45), 0 8px 24px rgba(60,14,8,.5); }
#rt-write .rt-btn.rt-seal:disabled { opacity: .5; }
#rt-write .rt-sealico { flex: none; width: 24px; height: 24px; filter: drop-shadow(0 1px 1px rgba(40,8,4,.5)); }
@media (max-width: 639px) { #rt-write .rt-acts { justify-content: center; } #rt-write .rt-btn.rt-seal { width: 100%; } }
.rt-btn { height: 40px; padding: 0 22px; border-radius: 20px; font-family: var(--serif, serif); font-weight: 600; font-size: 15px; letter-spacing: .14em; color: var(--ice, #EDF4ED); cursor: pointer; -webkit-tap-highlight-color: transparent; white-space: nowrap; display: inline-flex; align-items: center; gap: 8px;
  border: 1px solid rgba(201,172,112,.7); background: linear-gradient(180deg, rgba(40,72,71,.95), rgba(14,34,33,.97)); box-shadow: inset 0 1px 0 rgba(255,244,214,.12), 0 6px 18px rgba(0,0,0,.3); transition: transform .14s ease-out, box-shadow .2s ease; }
.rt-btn:hover { transform: translateY(-1px); }
.rt-btn:active { transform: translateY(1px) scale(.98); }
.rt-btn.main { height: 44px; padding: 0 30px; font-size: 16.5px; letter-spacing: .24em; border-color: var(--gold-hi, #F2D79A); background: linear-gradient(180deg, rgba(52,86,82,.95), rgba(18,44,42,.98));
  box-shadow: inset 0 1px 0 rgba(255,244,214,.2), 0 0 0 3px rgba(9,27,29,.5), 0 0 0 4px rgba(201,172,112,.35), 0 0 16px rgba(242,215,154,.16); }
.rt-btn:disabled { opacity: .45; cursor: default; transform: none; }
.rt-btn .rt-dot { width: 16px; height: 16px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #c46a58, #873D32 55%, #4e1d16); box-shadow: 0 1px 2px rgba(0,0,0,.4); }
.rt-link { background: none; border: 0; font: inherit; font-size: 13px; color: var(--ice2, #B8C9C0); letter-spacing: .06em; text-decoration: underline; text-decoration-color: rgba(201,172,112,.6); text-underline-offset: 3px; cursor: pointer; padding: 6px 4px; }
#rt-stage { position: fixed; inset: 0; z-index: 31; pointer-events: none; perspective: 1400px; }
#rt-stage > * { position: absolute; left: 0; top: 0; transform-origin: 50% 50%; will-change: transform, opacity; }
#rt-stage > .rt-env { perspective: 900px; will-change: auto; }
.rt-env > * { position: absolute; left: 0; top: 0; transform-origin: 50% 50%; }
.rt-env > .rt-flap { transform-origin: 50% 0; }
/* 信纸：暖白、纤维纹、邮票齿边（边框图），里面一道细线框，右上角一枚邮票 + 邮戳 */
.rt-sheet { will-change: transform, opacity; box-sizing: border-box; padding: 26px 32px 22px; color: var(--ink); pointer-events: auto; --r: 2.8px;
  background: radial-gradient(120% 90% at 50% 40%, rgba(234,220,192,0) 58%, rgba(200,170,120,.3) 100%), var(--paper-tex, none), var(--paper-tex, none), var(--paper); background-size: auto, 256px 256px, 173px 173px, auto;   /* [art·12-09] 纸纹叠两层（错开尺寸），纤维看得出来 */
  box-shadow: inset 0 0 0 9px rgba(244,234,214,.0), inset 0 0 0 10px rgba(160,124,70,.34);
  -webkit-mask: radial-gradient(var(--r), #0000 97%, #000) round calc(-1.5 * var(--r)) calc(-1.5 * var(--r)) / calc(3 * var(--r)) calc(3 * var(--r)), linear-gradient(#000 0 0) no-repeat 50% / calc(100% - 3 * var(--r)) calc(100% - 3 * var(--r));
  mask: radial-gradient(var(--r), #0000 97%, #000) round calc(-1.5 * var(--r)) calc(-1.5 * var(--r)) / calc(3 * var(--r)) calc(3 * var(--r)), linear-gradient(#000 0 0) no-repeat 50% / calc(100% - 3 * var(--r)) calc(100% - 3 * var(--r));
  font-family: "Kaiti SC", "STKaiti", "KaiTi", "楷体", "Songti SC", serif; }
.rt-sheet .rt-hd { font-family: var(--sans, sans-serif); font-size: 12px; letter-spacing: .32em; color: #9a7a4a; text-align: center; margin-bottom: 14px; }
.rt-sheet .rt-hd:empty { display: none; }
.rt-sheet .rt-post { position: absolute; right: 16px; top: 14px; width: 46px; height: 56px; pointer-events: none; }
.rt-sheet .rt-post .rt-pm { position: absolute; right: 34px; top: 6px; width: 64px; height: 40px; opacity: .14; }
.rt-sheet .rt-post .rt-stp { position: absolute; inset: 0; background: #f8f1e1; padding: 3px; box-sizing: border-box; transform: rotate(3deg); box-shadow: 0 1px 3px rgba(80,60,30,.25); --r: 1.5px;
  -webkit-mask: radial-gradient(var(--r), #0000 97%, #000) round calc(-1.5 * var(--r)) calc(-1.5 * var(--r)) / calc(3 * var(--r)) calc(3 * var(--r)), linear-gradient(#000 0 0) no-repeat 50% / calc(100% - 3 * var(--r)) calc(100% - 3 * var(--r));
  mask: radial-gradient(var(--r), #0000 97%, #000) round calc(-1.5 * var(--r)) calc(-1.5 * var(--r)) / calc(3 * var(--r)) calc(3 * var(--r)), linear-gradient(#000 0 0) no-repeat 50% / calc(100% - 3 * var(--r)) calc(100% - 3 * var(--r)); }
.rt-sheet .rt-post .rt-stp i { display: block; width: 100%; height: 100%; background: var(--stamp, radial-gradient(circle at 50% 38%, #2f5a58, #14302f)) center / cover no-repeat; }
#rt-done .rt-sealic, #rt-confirm .rt-sealic { display: block; width: 46px; height: 46px; margin: -4px auto 2px; filter: drop-shadow(0 2px 4px rgba(0,0,0,.4)); }
.rt-sheet .rt-to, .rt-sheet .rt-from { display: flex; align-items: baseline; gap: 8px; font-size: 19px; }
.rt-sheet .rt-to { padding-right: 62px; }
.rt-sheet .rt-from { justify-content: flex-end; margin-top: 12px; }
.rt-sheet input, .rt-sheet textarea { font: inherit; color: var(--ink); background: transparent; border: 0; outline: none; padding: 2px 2px; border-bottom: 1px solid rgba(107,83,56,.4); border-radius: 0; -webkit-appearance: none; }
.rt-sheet input { font-size: 19px; width: 9.5em; }
.rt-sheet .rt-from input { text-align: right; width: 7em; }
.rt-sheet textarea { display: block; width: 100%; box-sizing: border-box; resize: none; margin-top: 12px; font-size: 20px; line-height: 34px; height: 172px; border-bottom: 0;
  background-image: repeating-linear-gradient(180deg, transparent 0 33px, rgba(107,83,56,.24) 33px 34px); background-attachment: local; }
.rt-sheet ::placeholder { color: rgba(107,83,56,.45); }
.rt-sheet .rt-cnt { font-family: var(--sans, sans-serif); font-size: 11px; color: rgba(107,83,56,.6); text-align: right; margin-top: 2px; }
.rt-sheet .rt-foot { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 10px; }
.rt-sheet .rt-date { font-family: var(--sans, sans-serif); font-size: 11.5px; letter-spacing: .18em; color: #9a7a4a; }
.rt-sheet .rt-foot-l { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.rt-sheet .rt-song { border: 0; background: none; padding: 4px 0; margin: -4px 0; font: inherit; font-family: var(--serif, serif); font-size: 14px; letter-spacing: .06em; color: #6b5338; cursor: pointer; display: inline-flex; gap: 8px; align-items: baseline; -webkit-tap-highlight-color: transparent; }
.rt-sheet .rt-song .rt-sg-c { font-family: var(--sans, sans-serif); font-size: 12px; color: #9a7a4a; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(154,122,74,.55); }
.rt-sheet .rt-song:hover .rt-sg-c { color: #873D32; }
.rt-sheet .rt-hand { font-family: var(--serif, serif); font-size: 12.5px; letter-spacing: .05em; color: #7a5a2e; line-height: 1.45; }   /* [gift·b5] 亲手痕迹小结 */
.rt-sheet .rt-hand::before { content: '✦'; margin-right: 5px; font-size: 10px; color: #B8862E; }
.rt-sheet .rt-hand.soft { color: #9a8a6a; }
.rt-sheet .rt-hand.soft::before { color: #c8b48a; }
.rt-sheet .rt-sealspot { width: 58px; height: 58px; border-radius: 50%; border: 1.5px dashed rgba(135,61,50,.45); display: flex; align-items: center; justify-content: center; position: relative; }
.rt-sheet .rt-sealspot canvas { width: 48px; height: 48px; opacity: .5; }
.rt-sheet .rt-static { white-space: pre-wrap; word-break: break-word; }
.rt-sheet.read { pointer-events: auto; cursor: pointer; }
.rt-sheet.read .rt-text { font-size: 21px; line-height: 1.75; margin: 10px 0 0; min-height: 3em; }
/* 信封（后片、前袋、封口三层夹着信纸）：暖白纸 */
/* [art·12-09] 物料语言：纸要看得出纸厚、折线和信封口里的阴影（盲评：信封折面像一张平面剪纸） */
.rt-back { border-radius: 5px; background: var(--paper-tex, none), linear-gradient(180deg, #e3d4b4, #d8c6a2); background-size: 256px 256px, auto; box-shadow: 0 0 0 1px rgba(150,118,72,.55), 0 1.5px 0 1px rgba(110,84,50,.5), 0 22px 50px rgba(0,0,0,.5); }
.rt-front { background: linear-gradient(180deg, rgba(96,66,32,.2) 30%, rgba(96,66,32,0) 52%), var(--paper-tex, none), linear-gradient(180deg, #f2e7cf, #e6d6b6); background-size: auto, 256px 256px, auto; clip-path: polygon(0 34%, 50% 74%, 100% 34%, 100% 100%, 0 100%); border-radius: 0 0 5px 5px; box-shadow: inset 0 -1px 0 rgba(120,90,50,.35), inset 1px 0 0 rgba(120,90,50,.22), inset -1px 0 0 rgba(120,90,50,.22); }
.rt-front::after { content: ""; position: absolute; inset: 0; background: linear-gradient(160deg, rgba(255,255,255,.22), transparent 40%); }
.rt-flap { transform-origin: 50% 0; backface-visibility: visible; background: linear-gradient(180deg, rgba(255,250,236,.55) 0, rgba(255,250,236,0) 5%, rgba(110,80,40,.14) 5.5%, rgba(110,80,40,0) 9%), var(--paper-tex, none), linear-gradient(180deg, #ecdfc3 0%, #dccaa6 88%, #c4ad85 100%); background-size: auto, 256px 256px, auto; clip-path: polygon(0 0, 100% 0, 50% 100%); }
.rt-wax, .rt-stamp, .rt-crumb { pointer-events: none; }
.rt-wax.tap { pointer-events: auto; cursor: pointer; }
.rt-cap { font-size: 14px; letter-spacing: .16em; color: var(--ice, #EDF4ED); text-shadow: 0 1px 8px rgba(0,0,0,.7); text-align: center; white-space: nowrap; }
.rt-cap.rt-who { font-family: var(--serif, serif); font-weight: 600; font-size: 16.5px; line-height: 1.45; letter-spacing: .12em; white-space: normal; color: #F6EBD3; text-shadow: 0 1px 10px rgba(0,0,0,.75), 0 0 2px rgba(0,0,0,.5); }   /* [gift] 「阿树给你封了一只八音盒」 */
@media (max-width: 640px) { .rt-cap.rt-who { font-size: 16px; letter-spacing: .1em; } }
.rt-cap .rt-plate { display: inline-block; padding: 5px 14px; border-radius: 14px; background: rgba(9,27,29,.74); border: 1px solid rgba(201,172,112,.32); text-shadow: none; letter-spacing: .1em; }   /* [gift·R5 E2] 读信提示的底板 */
#rt-glow { position: fixed; inset: 0; z-index: 29; pointer-events: none; opacity: 0; will-change: opacity; }
/* 封好之后：工具收起（规则在 postcard.css：body.rt-sealed），只剩「看」和音乐；上面一枚小签 */
body.rt-busy #ui, body.rt-busy #pz-tag, body.rt-busy #toast { opacity: 0 !important; pointer-events: none !important; transition: opacity .35s ease; }
body.rt-closed #invite { opacity: 0 !important; }
#rt-pill { position: fixed; left: 50%; bottom: calc(max(14px, env(safe-area-inset-bottom)) + 26px); transform: translate(-50%, 8px); z-index: 6; opacity: 0; pointer-events: none; transition: opacity .5s ease, transform .5s ease; }
#rt-pill.on { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
body.performing #rt-pill, body.receiving #rt-pill { opacity: 0; pointer-events: none; }
#rt-done { position: fixed; left: 50%; bottom: calc(max(14px, env(safe-area-inset-bottom)) + 92px); transform: translate(-50%, 14px); z-index: 32; box-sizing: border-box; width: min(440px, calc(100vw - 24px));
  padding: 16px 18px 12px; border-radius: 22px; border: 1px solid var(--edge, rgba(201,172,112,.65)); background: linear-gradient(180deg, rgba(101,144,143,.12), rgba(101,144,143,0) 35%), var(--grain, none), rgba(16,38,36,.97); background-size: auto, 256px 256px, auto; background-blend-mode: normal, soft-light, normal;
  box-shadow: inset 0 1px 0 rgba(237,244,237,.24), 0 18px 50px rgba(0,0,0,.5); color: var(--ice, #EDF4ED); text-align: center; opacity: 0; pointer-events: none; transition: opacity .6s ease, transform .6s ease; touch-action: auto; }
#rt-done::before, #rt-done::after { content: ""; position: absolute; top: -1px; width: 56px; height: 56px; background: var(--frost) no-repeat 0 0 / contain; pointer-events: none; opacity: .8; }
#rt-done::before { left: -1px; } #rt-done::after { right: -1px; transform: scaleX(-1); }
#rt-done.on { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
#rt-done .rt-t { font-family: var(--serif, serif); font-weight: 600; font-size: 20px; letter-spacing: .3em; color: var(--ice, #EDF4ED); display: flex; align-items: center; justify-content: center; gap: 12px; }
#rt-done .rt-t::before, #rt-done .rt-t::after { content: ""; width: 38px; height: 1px; background: linear-gradient(90deg, rgba(201,172,112,0), var(--gold, #C9AC70)); }
#rt-done .rt-t::after { transform: scaleX(-1); }
#rt-done .rt-s { font-size: 13px; color: var(--ice2, #B8C9C0); margin: 6px 0 14px; letter-spacing: .06em; }
#rt-done .rt-row { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
#rt-done .rt-btn { height: 40px; padding: 0 18px; font-size: 14.5px; letter-spacing: .12em; }
#rt-done .rt-btn.main { padding: 0 24px; }
#rt-done .rt-x { position: absolute; right: 12px; top: 12px; width: 30px; height: 30px; border-radius: 50%; border: 1px solid rgba(201,172,112,.6); background: rgba(9,27,29,.5); color: var(--ice2, #B8C9C0); font-size: 0; cursor: pointer; }
#rt-done .rt-x::before, #rt-done .rt-x::after { content: ""; position: absolute; left: 50%; top: 50%; width: 12px; height: 1.5px; margin: -.75px 0 0 -6px; border-radius: 1px; background: currentColor; transform: rotate(45deg); }
#rt-done .rt-x::after { transform: rotate(-45deg); }
#rt-done .rt-foot2 { margin-top: 8px; }
#rt-confirm { position: fixed; inset: 0; z-index: 42; display: none; align-items: center; justify-content: center; background: rgba(4,10,12,.6); touch-action: auto; }
#rt-confirm.on { display: flex; }
#rt-confirm .rt-cc { width: min(400px, calc(100vw - 32px)); box-sizing: border-box; padding: 20px 22px 18px; border-radius: 22px; border: 1px solid var(--edge, rgba(201,172,112,.65)); background: linear-gradient(180deg, rgba(101,144,143,.12), rgba(101,144,143,0) 35%), rgba(16,38,36,.97);
  box-shadow: inset 0 1px 0 rgba(237,244,237,.24), 0 18px 50px rgba(0,0,0,.5); color: var(--ice2, #B8C9C0); text-align: center; font-size: 14px; line-height: 1.7; }
#rt-confirm h3 { margin: 0 0 8px; font-family: var(--serif, serif); font-size: 18px; letter-spacing: .2em; color: var(--ice, #EDF4ED); font-weight: 600; }
#rt-confirm .rt-row { display: flex; gap: 12px; justify-content: center; margin-top: 16px; }
@media (max-width: 640px) {
  .rt-sheet { padding: 20px 20px 16px; }
  .rt-sheet textarea { font-size: 18px; line-height: 30px; height: 152px; background-image: repeating-linear-gradient(180deg, transparent 0 29px, rgba(107,83,56,.24) 29px 30px); }
  .rt-sheet input { font-size: 17px; } .rt-sheet .rt-to, .rt-sheet .rt-from { font-size: 17px; }
  .rt-sheet .rt-to { padding-right: 52px; }
  .rt-sheet .rt-post { width: 38px; height: 46px; right: 12px; top: 10px; }
  .rt-sheet.read .rt-text { font-size: 18px; }
  #rt-pill { bottom: calc(max(10px, env(safe-area-inset-bottom)) + 66px); }
  #rt-done { bottom: calc(max(10px, env(safe-area-inset-bottom)) + 74px); }
}
body.capture #rt-done .rt-x { display: none; }
/* ———— [fb·p2b] ———— */
/* 邮票：自家盒子的定格画面（电脑 96×120 / 手机 72×90），旧画芯先垫着，新的一张像照片显影一样淡入；邮戳画在邮票上，原来那道淡邮戳不要了 */
.rt-sheet .rt-post { width: 96px; height: 120px; top: 12px; right: 14px; }
.rt-sheet .rt-post .rt-pm { display: none; }
.rt-sheet .rt-post .rt-stp { transform: rotate(2.5deg); }
.rt-sheet .rt-post .rt-snap { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(2.5deg); filter: drop-shadow(0 1px 2px rgba(80,60,30,.3)); opacity: 0; }
.rt-sheet .rt-post .rt-snap.dev { animation: rt-dev .6s ease-out forwards; }
@keyframes rt-dev { 0% { opacity: 0; filter: brightness(1.9) sepia(.6) blur(1.2px) drop-shadow(0 1px 2px rgba(80,60,30,.3)); } 100% { opacity: 1; filter: drop-shadow(0 1px 2px rgba(80,60,30,.3)); } }
.rt-sheet .rt-to { padding-right: 116px; min-height: 104px; align-items: flex-start; padding-top: 4px; box-sizing: border-box; }
.rt-sheet .rt-sealspot canvas { opacity: .92; width: 52px; height: 52px; }
.rt-sheet .rt-sealspot { border-color: rgba(135,61,50,.3); }
/* [fb·F1] 图章四选一：落款下面一排小印（星星 / 松枝 / 雪花 / 首字「燕」）；首字那枚再点 = 换落款里的下一个字 */
.rt-sheet .rt-sealpick { display: flex; justify-content: flex-end; align-items: center; gap: 4px; margin-top: 8px; font-family: var(--sans, sans-serif); }
.rt-sheet .rt-sealpick > span { font-size: 12px; color: #9a7a4a; letter-spacing: .1em; margin-right: 2px; }
.rt-sheet .rt-pk { display: inline-flex; align-items: center; gap: 2px; height: 34px; padding: 0 8px 0 2px; border-radius: 17px; border: 1px solid transparent; background: none; font: inherit; font-size: 12.5px; color: #6b5338; cursor: pointer; -webkit-tap-highlight-color: transparent; white-space: nowrap; }
.rt-sheet .rt-pk canvas { width: 30px; height: 30px; }
.rt-sheet .rt-pk.on { border-color: rgba(135,61,50,.55); background: rgba(255,246,220,.85); color: #873D32; }
.rt-sheet .rt-pk[hidden] { display: none; }
@media (max-width: 640px) { .rt-sheet .rt-sealpick { gap: 1px; margin-right: -6px; } .rt-sheet .rt-sealpick > span { display: none; } .rt-sheet .rt-pk { padding: 0 6px 0 0; font-size: 12px; } .rt-sheet .rt-pk canvas { width: 28px; height: 28px; } }
/* 写信页两颗按钮：主按钮 + 描边次按钮「预览 TA 收到的样子」（电脑并排；手机次按钮在下面满宽 44 高） */
#rt-write .rt-acts { gap: 12px; }
.rt-btn.rt-ghost { height: 52px; padding: 0 22px; border-radius: 26px; background: rgba(9,27,29,.35); border: 1px solid rgba(201,172,112,.75); color: var(--ice, #EDF4ED); font-size: 15px; letter-spacing: .12em; box-shadow: none; }
.rt-btn.rt-ghost:hover { background: rgba(40,72,71,.6); }
@media (max-width: 639px) { #rt-write .rt-acts { flex-direction: column; align-items: stretch; gap: 10px; } #rt-write .rt-btn.rt-ghost { width: 100%; height: 44px; justify-content: center; } }
/* 印（侧面，Codex 图）和那一滴蜡 */
.rt-stamp img, .rt-drip { display: block; width: 100%; height: 100%; filter: drop-shadow(0 10px 14px rgba(0,0,0,.45)); }
/* 预览：顶上一条常驻小条；工具栏、小签、钥匙旁的人格小签都收起 */
#rt-pvbar { position: fixed; left: 50%; top: max(12px, env(safe-area-inset-top)); transform: translate(-50%, -12px); z-index: 44; display: flex; align-items: center; gap: 12px; padding: 0 6px 0 18px; height: 44px; box-sizing: border-box; border-radius: 22px;
  border: 1px solid rgba(201,172,112,.7); background: linear-gradient(180deg, rgba(40,72,71,.96), rgba(14,34,33,.97)); box-shadow: inset 0 1px 0 rgba(255,244,214,.14), 0 10px 30px rgba(0,0,0,.45); color: var(--ice2, #B8C9C0); font-size: 13.5px; letter-spacing: .06em; white-space: nowrap;
  opacity: 0; pointer-events: none; transition: opacity .35s ease, transform .35s ease; touch-action: auto; }
#rt-pvbar.on { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
#rt-pvbar b { color: var(--gold-hi, #F2D79A); font-weight: 600; letter-spacing: .14em; font-family: var(--serif, serif); }
#rt-pvbar .rt-pvsep { width: 1px; height: 18px; background: rgba(201,172,112,.4); }
#rt-pvbar button { height: 32px; padding: 0 14px; border-radius: 16px; border: 1px solid var(--gold-hi, #F2D79A); background: rgba(9,27,29,.4); color: var(--ice, #EDF4ED); font: inherit; letter-spacing: .1em; cursor: pointer; }
@media (max-width: 639px) { #rt-pvbar { left: 0; right: 0; top: 0; transform: translateY(-12px); border-radius: 0; height: calc(44px + env(safe-area-inset-top)); padding: env(safe-area-inset-top) 6px 0 14px; justify-content: space-between; font-size: 12.5px; }
  #rt-pvbar.on { transform: none; } }
body.rt-preview #ui, body.rt-preview #pz-tag, body.rt-preview #rt-pill, body.rt-preview #rt-done { opacity: 0 !important; pointer-events: none !important; }
/* 收礼首屏：信封斜靠在桌上的接触阴影；读完的信笺停在左边（电脑）/ 下方（手机） */
.rt-shadow { pointer-events: none; border-radius: 50%; background: radial-gradient(closest-side, rgba(0,0,0,.5), rgba(0,0,0,.22) 55%, rgba(0,0,0,0)); }
body.rt-recv-l #letter { left: var(--rl-x, 18%); top: auto; bottom: var(--rl-b, 30%); width: min(340px, 30vw); min-width: 0; max-width: none; transform: translate(-50%, -8px) rotate(-1.5deg); }
body.rt-recv-l #letter.on { transform: translate(-50%, 0) rotate(-1.5deg); }
body.rt-recv-l #recv-end { left: var(--rl-x, 18%); bottom: auto; top: var(--re-t, 70%); flex-direction: column; align-items: stretch; }
/* [gift] 矮一点的电脑窗口（≤ 900 高）：两个按钮并排（「亲手摆的」那一行占上面一整行），整块矮一半；还放不下就把信笺和按钮一起往上提（applyRecvVars） */
@media (max-height: 900px) { body.rt-recv-l #recv-end { display: grid; grid-template-columns: auto auto; justify-content: center; gap: 10px 12px; } body.rt-recv-l #recv-end .re-hand { grid-column: 1 / -1; justify-self: center; margin-bottom: 0; } }
body.rt-recv-b #letter { top: var(--rb-t, auto); bottom: auto; }
/* 送礼成功页：电脑右侧玻璃面板 400 宽；手机底部面板 */
#rt-done.v2 { left: auto; right: max(24px, 3vw); top: 50%; bottom: auto; width: 400px; transform: translate(14px, -50%); padding: 22px 26px 18px; }
#rt-done.v2.on { transform: translate(0, -50%); }
#rt-done.v2 .rt-dhead { position: relative; height: 92px; margin: 0 auto 4px; width: 170px; }
#rt-done.v2 .rt-dstamp { position: absolute; left: 22px; top: 2px; width: 64px; height: 80px; transform: rotate(-6deg); filter: drop-shadow(0 4px 8px rgba(0,0,0,.45)); }
#rt-done.v2 .rt-dseal { position: absolute; left: 66px; top: 12px; width: 72px; height: 72px; filter: drop-shadow(0 4px 8px rgba(0,0,0,.4)); }
#rt-done.v2 .rt-dhead.nostamp .rt-dseal { left: 49px; }
#rt-done.v2 .rt-t { font-size: 21px; }
#rt-done.v2 .rt-s { margin: 6px 0 16px; font-size: 13.5px; }
#rt-done.v2 .rt-copy { width: 100%; height: 52px; justify-content: center; border-radius: 26px; border: 1px solid #E2C27E; color: #F8EEDB; font-size: 17px; letter-spacing: .2em;
  background: linear-gradient(180deg, #A24A3C, #873D32 62%, #742f26); box-shadow: inset 0 1px 0 rgba(255,226,200,.28), inset 0 -1px 0 rgba(60,14,8,.4), 0 0 0 3px rgba(9,27,29,.45), 0 8px 22px rgba(60,14,8,.45); text-shadow: 0 1px 1px rgba(60,14,8,.5); }
#rt-done.v2 .rt-copy.ok { letter-spacing: .08em; font-size: 15.5px; }
#rt-done.v2 .rt-prow { display: flex; gap: 10px; }
#rt-done.v2 .rt-prow .rt-copy { flex: 1; min-width: 0; }
#rt-done.v2 .rt-share { height: 52px; padding: 0 16px; border-radius: 26px; flex: none; }
#rt-done.v2 .rt-linkf { display: none; width: 100%; box-sizing: border-box; margin-top: 10px; height: 36px; padding: 0 12px; border-radius: 10px; border: 1px solid rgba(201,172,112,.45); background: rgba(4,12,12,.45); color: var(--ice2, #B8C9C0); font: 12px/36px ui-monospace, Menlo, Consolas, monospace; outline: none; }
#rt-done.v2 .rt-linkf.on { display: block; }
#rt-done.v2 .rt-row2 { display: flex; gap: 10px; margin-top: 12px; }
#rt-done.v2 .rt-row2 .rt-btn { flex: 1; justify-content: center; height: 42px; padding: 0 12px; font-size: 14px; letter-spacing: .08em; }
#rt-done.v2 .rt-div { display: flex; align-items: center; gap: 10px; margin: 18px 0 10px; font-size: 12px; color: rgba(184,201,192,.8); letter-spacing: .14em; white-space: nowrap; }
#rt-done.v2 .rt-div::before, #rt-done.v2 .rt-div::after { content: ""; flex: 1; height: 1px; background: linear-gradient(90deg, rgba(201,172,112,0), rgba(201,172,112,.5)); }
#rt-done.v2 .rt-div::after { transform: scaleX(-1); }
#rt-done.v2 .rt-pz { display: flex; align-items: center; gap: 12px; width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 14px; border: 1px solid rgba(201,172,112,.35); background: rgba(9,27,29,.35); color: inherit; font: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }
#rt-done.v2 .rt-pz:hover { border-color: rgba(242,215,154,.7); }
#rt-done.v2 .rt-pz .rt-pzsil { flex: none; position: relative; width: 44px; height: 44px; border-radius: 50%; overflow: hidden; background: radial-gradient(circle at 50% 40%, var(--pzc-hi), var(--pzc)); box-shadow: 0 0 0 1px rgba(242,215,154,.55); }
#rt-done.v2 .rt-pz .rt-pzsil img { position: absolute; left: 50%; bottom: -4px; height: 54px; transform: translateX(-50%); filter: brightness(0) opacity(.72); }
#rt-done.v2 .rt-pz .rt-pzt { flex: 1; min-width: 0; font-size: 12px; color: var(--ice2, #B8C9C0); line-height: 1.5; }
#rt-done.v2 .rt-pz .rt-pzt b { display: block; font-family: var(--serif, serif); font-size: 16px; font-weight: 600; letter-spacing: .1em; color: var(--gold-hi, #F2D79A); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#rt-done.v2 .rt-pz .rt-pzgo { flex: none; font-size: 12.5px; color: var(--ice, #EDF4ED); letter-spacing: .06em; }
#rt-done.v2 .rt-foot2 { margin-top: 12px; display: flex; justify-content: center; align-items: center; gap: 6px; }
#rt-done.v2 .rt-dotsep { color: rgba(201,172,112,.6); font-size: 13px; }
@media (max-width: 639px), (max-aspect-ratio: 13/10) {
  #rt-done.v2 { left: 0; right: 0; top: auto; bottom: 0; width: auto; border-radius: 22px 22px 0 0; transform: translateY(24px); padding: 14px 18px calc(12px + env(safe-area-inset-bottom)); border-bottom: 0; }
  #rt-done.v2.on { transform: none; }
  #rt-done.v2 .rt-dhead { height: 66px; width: 130px; margin-bottom: 0; }
  #rt-done.v2 .rt-dstamp { left: 16px; width: 48px; height: 60px; }
  #rt-done.v2 .rt-dseal { left: 50px; top: 6px; width: 58px; height: 58px; }
  #rt-done.v2 .rt-dhead.nostamp .rt-dseal { left: 36px; }
  #rt-done.v2 .rt-t { font-size: 19px; }
  #rt-done.v2 .rt-s { margin: 4px 0 12px; }
  #rt-done.v2 .rt-row2 { margin-top: 10px; }
  #rt-done.v2 .rt-pz { height: 64px; padding: 8px 12px; }
  #rt-done.v2 .rt-div { margin: 12px 0 8px; }
  body.rt-done-open #ui { opacity: 0 !important; pointer-events: none !important; }
}
@media (max-width: 640px) {
  .rt-sheet .rt-post { width: 72px; height: 90px; right: 10px; top: 10px; }
  .rt-sheet .rt-to { padding-right: 86px; min-height: 80px; }
}
`;

/**
 * @param o.bus / o.BUS / o.THREE
 * @param o.state()           壳的 appState（'make' | 'listen' | 'receive'）
 * @param o.letter            { get() → { to, text, from } | null, set(l | null) }（壳的 letterState，set 后壳会存盘）
 * @param o.encode()          当前盒子的编码（不盖新戳）；o.mint() 盖人格戳的编码（封存那一刻用）
 * @param o.decode            decodeBox3
 * @param o.persona           mountPersona 的返回值（openCard / peek）
 * @param o.companion         createCompanion 的返回值（play / watch），可为 null
 * @param o.key / o.base / o.caseRig / o.camera
 * @param o.audio / o.unlock  壳的 audio、unlockAudio（手势里调）
 * @param o.music()          壳的 music（可为 null）：有 music.ritual(name, { at }) 就用它出声，没有用这里的占位
 * @param o.particles()       C1 的点粒子层（ctx.fx.api.particles）或 null
 * @param o.resetView()       镜头缓回默认全景
 * @param o.selectLook()      工具切回「看」
 * @param o.toast(msg, sec)
 * @param o.record            可选：() => void（「录一段视频」，只在电脑上、有这条线时露出）
 * @param o.LOW / o.BASE_TOP
 * [fb·p2b]
 * @param o.grab() / o.frame() 截一帧盒子（同 persona：画好这一帧的 canvas / { objects, camera }）
 * @param o.settle()          Promise：镜头缓到目标机位（resetView 之后等它再截）
 * @param o.framing(mode, opt) 取景：null = 平时；'recv' = 收礼首屏（电脑球偏右）；'done' = 送礼成功页（电脑盒子偏左 / 手机盒子在上半屏）
 * @param o.stopSong() / o.autoWind() 预览里「回去接着写」停歌、「再听一遍」
 * @param o.present(dur?)        [fb·F1] 岛转到朝向 TA 的那一面（写信页邮票、预览、封存）；在唱 / 在拧就不动，返回 Promise
 * @param o.changeFace()         [cam·F2] 写信页「换一面」：信纸收起后调（壳浮出「设为 TA 的第一眼」）
 */
export function mountRitual(o) {
  // [perf·12-06] 蜡封素材（蜡池 / 高光 / 蜡滴 / 印）不在开场抢带宽：收礼页首屏就有信封 → 立刻取；做的一侧揭开后歇一会儿再取（写信页 / 封存会再 await）
  if (o.state() === 'receive') loadSealArt(); else revealed.then(() => setTimeout(loadSealArt, 1500));
  const { THREE } = o;
  ritualCss();                                         // [p21·加载] 收礼页的加载屏可能已经先插过（boot-envelope.js）
  const stage = el('div', { id: 'rt-stage' }); document.body.appendChild(stage);
  const glow = el('div', { id: 'rt-glow' }); document.body.appendChild(glow);
  let state = 'open';          // open（做，没封）| writing | sealing | sealed | recv-sealed | recv-opening | recv-open | none（收礼页没有信）
  let sealed = null;           // { code, plain, sig, stamp }（[fb·p2b] sig = sealSpec(落款)，stamp = 封存时那张邮票的 dataURL）
  // [fb·F1] 图章：{ style: 'star' | 'pine' | 'snow' | 'initial', idx? }（idx = 首字候选的序号，没点过 = 按老规则挑的那个）。新封的默认星星；本机记住上次选的
  let sealPick = (() => { try { const v = JSON.parse(lsGet(PICK_STORE) || 'null'); return v && SEAL_STYLES.includes(v.style) ? v : { style: SEAL_DEFAULT }; } catch (e) { return { style: SEAL_DEFAULT }; } })();
  const setPick = (v) => { sealPick = v; lsSet(PICK_STORE, JSON.stringify(v)); };
  /** 一枚印 → 链接里的图章字段（首字但落款里没有字 = 雪花） */
  const sealOfSpec = (sp) => (sp.mono ? { style: 'initial', idx: sp.idx ?? 0 } : { style: sp.emblem || 'snow' });
  /** 封存那一刻的编码：壳盖好人格戳、歌号，这里再写上图章（壳不认识这个字段，所以由仪式这一侧加） */
  const withSeal = (code, sp) => { const d = o.decode(code); if (!d || !d.ok) return code; const { codecV, ...b } = d.box; void codecV; return encodeBox3({ ...b, seal: sealOfSpec(sp) }); };
  let keyOff = 0, keyAnim = null;   // 钥匙额外转角（壳每帧把 rotation.x 设成 keySpin，这里在它之后加上）
  // [fb·p2b] 邮票：自家盒子的定格画面。stampURL = 最近一张（写信页打开时截、收礼端揭开后本地截）
  let stampURL = null, stampSeq = 0;
  const stampSize = () => (innerWidth <= 640 ? [72, 90] : [96, 120]);
  /** 截一张邮票（同步：这一帧画好立刻读）→ dataURL；截不到 = null */
  function snapStamp() {
    if (!o.grab) return null;
    const shot = captureBox({ grab: o.grab, frame: o.frame, aspect: 0.8, pad: 1.0, zoom: 1.3, cy: 0.46, maxW: 900 });
    if (!shot) return null;
    const [w, h] = stampSize();
    return makeStamp(shot, w, h).toDataURL('image/png');
  }
  /** 把邮票贴进一张信纸（旧画芯垫在下面，新的显影淡入） */
  function putStamp(s, url) {
    if (!s || !url) return;
    const post = s.querySelector('.rt-post'); if (!post) return;
    let im = post.querySelector('.rt-snap');
    if (!im) { im = el('img', { className: 'rt-snap', alt: '' }); post.append(im); }
    im.classList.remove('dev');
    im.onload = () => { void im.offsetWidth; im.classList.add('dev'); };
    im.src = url;
  }

  // —— 底座正面的蜡封（3D）：位置 = 从默认机位那一侧打到鼓身（默认款 / 精装款都对）——
  const sealMat = propMaterial('m2', { instance: true, term: 0.75, floor: 0.12, gain: 1.4, mottle: 0.05, bands: 0.35, brush: { tile: 0.6, jit: 0.25, stroke: 0.05, dry: 0.3, dryLift: 0.2, tintMot: 0, temper: [7, 16, 0.15, 0.2] } });
  const sealSlot = new THREE.Group(); sealSlot.name = 'ritual-seal-slot';
  o.caseRig.add(sealSlot);
  {
    // 从默认机位那一侧水平打一排射线到底座，找鼓身上最平的一段（法线水平、半径一致）放在它中间：默认款 / 精装款的线脚不一样，都不压线
    // [p24·加载] 结果只取决于底座几何：按底座的指纹查常数表（seal-spot.js），查不到才现算；开发服务下照样现算比对
    const az = 0.32, dir = new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
    const spot = sealSpot(THREE, o.caseRig, o.base, o.BASE_TOP, !!(import.meta.env && import.meta.env.DEV));
    const mid = spot.p ? new THREE.Vector3(...spot.p) : null, len = spot.len;
    const p = mid || dir.clone().multiplyScalar(8.75).setY(o.BASE_TOP - 1.3), n = mid ? new THREE.Vector3(mid.x, 0, mid.z).normalize() : dir.clone();
    sealSlot.position.copy(p).addScaledVector(n, 0.05);
    sealSlot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    sealSlot.scale.setScalar(Math.min(o.LOW ? 0.78 : 0.68, len ? len * 0.05 * 0.42 : 0.6));
    sealSlot.userData.fit = { band: len ? len * 0.05 : 0, y: +p.y.toFixed(3) };
  }
  let sealMesh = null, sealAnim = null;
  function placeSeal(sig, { pop = false, hidden = false } = {}) {   // [fb·p2b] sig = sealSpec(落款)：酒红蜡 + 花押浮雕
    removeSeal();
    sealMesh = buildSeal(sig, sealMat, { low: o.LOW });
    sealSlot.add(sealMesh);
    if (pop || hidden) sealMesh.scale.setScalar(0.001);
    if (pop) sealAnim = { t: 0, kind: 'pop' };
  }
  function removeSeal() { if (sealMesh) { sealSlot.remove(sealMesh); sealMesh.geometry.dispose(); sealMesh = null; } sealAnim = null; }
  function crumbleSeal() {
    if (!sealMesh) return;
    sealAnim = { t: 0, kind: 'crumble' };
    const P = o.particles && o.particles();
    if (P && P.soft) {
      const w = sealSlot.getWorldPosition(new THREE.Vector3());
      const out = new THREE.Vector3(0, 0, 1).applyQuaternion(sealSlot.getWorldQuaternion(new THREE.Quaternion()));
      let s = 17; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      P.soft(18, (q) => { q.p.set(w.x + (R() - 0.5) * 0.5, w.y + (R() - 0.5) * 0.5, w.z + (R() - 0.5) * 0.5); q.v.set(out.x * (0.6 + R()) + (R() - 0.5), 0.8 + R() * 1.2, out.z * (0.6 + R()) + (R() - 0.5)); q.g = -5; q.drag = 0.8; q.life = 0.8 + 0.4 * R(); q.c.setRGB(0.95, 0.72, 0.32); q.s = 0.07 + 0.05 * R(); q.a0 = 1; q.grow = 0.6; });
    }
  }
  /** 屏幕上的蜡封位置（CSS 像素） */
  function sealScreen() {
    const w = sealSlot.getWorldPosition(new THREE.Vector3()); w.project(o.camera);
    return { x: (w.x + 1) / 2 * innerWidth, y: (1 - w.y) / 2 * innerHeight };
  }

  // —— 占位声音（正式规格见 ritual.md §4，交 E）——
  function sfx(name, at = 0) {
    const a = o.audio; if (!a || !a.unlocked) return;
    const mu = o.music && o.music();
    if (mu && typeof mu.ritual === 'function') { try { if (mu.ritual(name, { at }) !== false) return; } catch (e) { /* 退回占位 */ } }   // E 线交付正式声音后走它（ritual.md §4）
    const t = a.now() + 0.01 + at;
    const tr = (voice, freq, velocity) => { try { a.trigger({ voice, freq, velocity, when: t, pan: 0 }); } catch (e) { /* */ } };
    switch (name) {
      case 'paper': tr('brush', 2400, 0.1); break;
      case 'flap': tr('brush', 1500, 0.12); tr('block', 520, 0.05); break;
      case 'drip': tr('drop', 660, 0.16); break;
      case 'press': tr('thump', 82, 0.55); tr('block', 980, 0.12); break;
      case 'drop': tr('brush', 900, 0.07); break;
      case 'settle': tr('block', 420, 0.2); break;
      case 'lock': try { a.fx('ratchet', { when: t, velocity: 0.6 }); } catch (e) { /* */ } tr('block', 300, 0.22); break;
      case 'bell': tr('bell', 196, 0.5); tr('bell', 392, 0.18); tr('glock', 1568, 0.05); break;
      case 'crack': tr('block', 1500, 0.24); tr('drop', 900, 0.1); tr('brush', 3000, 0.08); break;
      case 'unfold': tr('brush', 2000, 0.09); break;
      default: break;
    }
  }

  // —— 信纸（写 / 读同一张）——（[p24·加载] 本体挪到模块级 sheetDom：收礼加载屏上拆信用同一张）
  const sheetEl = ({ write, letter }) => sheetDom({ write, letter, song: o.song, hand: o.hand });
  /** 把信纸里的输入框换成同样位置的字（仪式开始：字定下来） */
  function freeze(s, L) {
    const f = s._f; if (!f) return;
    const stat = (inp, text, cls) => { const d = el('span', { className: 'rt-static ' + (cls || ''), text }); d.style.cssText = `display:inline-block;min-width:${inp.offsetWidth}px;border-bottom:1px solid transparent;padding:2px`; inp.replaceWith(d); return d; };
    stat(f.to, L.to || '');
    const t = el('div', { className: 'rt-static', text: L.text }); t.style.cssText = `margin-top:12px;font-size:inherit;min-height:${f.tx.offsetHeight}px;line-height:${getComputedStyle(f.tx).lineHeight};font-size:${getComputedStyle(f.tx).fontSize}`;
    f.tx.replaceWith(t);
    stat(f.fr, L.from || '');
    f.cnt.style.visibility = 'hidden';
    s.querySelector('.rt-hd').style.visibility = 'hidden';
    // [gift] 信纸进信封时，图章四选一那排（F1）和「你亲手放了…」那句都是写信时的操作 / 给自己看的话，不跟着信进信封（占的位置留着，信纸不变形）
    for (const e of s.querySelectorAll('.rt-sealpick, .rt-hand')) e.style.visibility = 'hidden';
  }

  // —— 信封（相对舞台定位；四层：后片 / [信纸] / 前袋 / 封口；蜡和印另外两层）——
  function envelope(cx, cy, W) {
    const H = Math.round(W * 0.64);
    const x = cx - W / 2, y = cy - H / 2;
    // 容器只用 left/top 定位、不设 transform / z-index：里面各层的 z-index 和舞台上的信纸交错（信纸夹在后片和前袋之间）
    const D = envelopeDom(W);                          // [p21·加载] 拆成模块级的 envelopeDom：收礼页加载屏上先出的那只信封用同一份
    Object.assign(D.box.style, { left: `${x}px`, top: `${y}px` });
    stage.appendChild(D.box);
    return { ...D, x, y, cx, cy };
  }
  // [fb·p2b] 西式蜡封：press / rim / sheen 见 sigil.js drawSeal
  const waxDraw = (E, sig, press, o2 = {}) => { const g = E.wax.getContext('2d'); g.clearRect(0, 0, E.wax.width, E.wax.height); drawSeal(g, E.wax.width / 2, E.wax.height / 2, E.wax.width / 3.45, sig, { press, ...o2 }); };
  const anim = (e, kf, ms, ease = 'cubic-bezier(.3,.7,.2,1)', fill = 'forwards') => e.animate(kf, { duration: REDUCED ? Math.min(ms, 120) : ms, easing: ease, fill }).finished.catch(() => {});

  // —— 工具栏入口：「复制链接」换成「写信封存」 ——
  const ui = document.getElementById('ui');
  let btn = ui && ui.querySelector('[data-act="seal"]');
  if (btn) btn.addEventListener('click', (e) => { e.stopPropagation(); if (o.state() === 'make') (state === 'sealed' ? showDone(true) : openWrite()); });

  // —— 写信面板 ——
  const write = el('div', { id: 'rt-write' }); document.body.appendChild(write);
  // [ui·r12] 信纸外面一圈墨绿玻璃框：标题「写信封存」+ 右上角关闭；按钮落在框的下沿里
  const frame = el('div', { className: 'rt-frame' });
  const fh = el('div', { className: 'pcard-h' }); fh.append(el('span', { text: '写信封存' }));
  const fx = el('button', { className: 'pcard-x', type: 'button', title: '先放着' }); fx.setAttribute('aria-label', '先放着');
  frame.append(fh, fx);
  write.append(frame);
  const acts = el('div', { className: 'rt-acts' });
  // [fb·p1] 「封存心意」加重：酒红实底 + 金细边 + 象牙字 + 左边一枚小蜡封；「先放着」删掉（右上角 × 和点空白处一样能关）
  const sealBtn = el('button', { className: 'rt-btn main rt-seal', type: 'button' });
  const sealIco = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sealIco.setAttribute('viewBox', '0 0 24 24'); sealIco.setAttribute('class', 'rt-sealico'); sealIco.setAttribute('aria-hidden', 'true');
  sealIco.innerHTML = '<path d="M12 2.6c1.3 0 2 .9 3.1 1.1 1.2.2 2.2-.3 3 .6.8.8.4 1.9.8 3 .4 1.1 1.4 1.7 1.4 2.9s-.9 1.8-1.2 2.9c-.3 1.2.2 2.2-.6 3.1-.8.8-2 .5-3.1.9-1.1.4-1.7 1.6-3.1 1.6s-2-1.1-3.1-1.5c-1.1-.4-2.3-.1-3.1-.9-.8-.9-.3-2-.6-3.1-.3-1.1-1.3-1.8-1.3-3s1-1.7 1.4-2.8c.4-1.1 0-2.3.8-3.1.8-.8 1.9-.3 3-.6C10 3.5 10.7 2.6 12 2.6Z" fill="#5c1f17" stroke="#F2D79A" stroke-width="1.1"/>'
    + '<circle cx="12" cy="11.6" r="4.6" fill="none" stroke="rgba(242,215,154,.75)" stroke-width=".9"/><path d="M12 8.4l.9 2.3 2.4.1-1.9 1.5.7 2.3-2.1-1.4-2.1 1.4.7-2.3-1.9-1.5 2.4-.1Z" fill="#F2D79A"/>';
  sealBtn.append(sealIco, el('span', { text: '封存心意' }));
  acts.append(sealBtn);
  // [fb·p2b] 描边次按钮：页内预览 TA 收到的样子（用这封还没封的信）
  const pvBtn = el('button', { className: 'rt-btn rt-ghost', type: 'button', text: '预览 TA 收到的样子' });
  acts.append(pvBtn);
  pvBtn.addEventListener('click', () => { if (state === 'writing' && !pvBtn.disabled) enterPreview('write'); });
  // [fb·p1] 提示语写死两行（手机 390 / 电脑都不在句中断行）
  const note = el('div', { className: 'rt-note' });
  note.append(el('span', { className: 'rt-nl', text: '封存后，盒子和信会一起定下来，并生成礼物链接。' }), el('span', { className: 'rt-nl', text: '还想改？随时可以拆开封印，再封一次。' }));
  write.append(acts, note);
  stop(write); stop(stage);
  let sheet = null;
  function layoutWrite() {
    if (!sheet) return;
    const W = Math.min(520, innerWidth - 32);
    sheet.style.width = `${W}px`;
    const h = sheet.offsetHeight, top = Math.max(66, Math.min(innerHeight * 0.1 + 50, innerHeight - h - 150));   // [ui·r12] 上面让出玻璃框的标题
    sheet.style.transform = `translate(${(innerWidth - W) / 2}px, ${top}px)`;
    sheet._box = { x: (innerWidth - W) / 2, y: top, w: W, h };
    acts.style.top = `${top + h + 16}px`;
    acts.style.width = innerWidth < 640 ? `${W}px` : '';   // [fb·p1] 手机：主按钮满宽
    const ah = acts.offsetHeight || 52;                    // [fb·p2b] 手机两颗按钮竖排（52 + 10 + 44）
    note.style.top = `${top + h + 16 + ah + 12}px`;      // [fb·p1] 按钮 52 高
    // [ui·r12] 玻璃框：上面留标题，下面包住按钮和那句说明
    const pad = innerWidth < 560 ? 10 : 22;
    note.style.width = `${Math.min(460, W - 12)}px`;
    Object.assign(frame.style, { left: `${(innerWidth - W) / 2 - pad}px`, top: `${top - 56}px`, width: `${W + pad * 2}px`, height: `${h + 56 + 28 + ah + note.offsetHeight + 14}px` });
  }
  if (o.song) o.bus.on('song:pick', () => { if (sheet && sheet._paintSong) sheet._paintSong(); });   // [edit·b1] 写信页上换了歌：那一行跟着变
  function openWrite() {
    if (state !== 'open' || o.state() !== 'make') return;
    o.selectLook();
    const draft = (() => { try { return JSON.parse(lsGet(DRAFT_STORE) || 'null'); } catch (e) { return null; } })();
    const L = o.letter.get() || draft || { to: '', text: '', from: '' };
    o.unlock && o.unlock();                               // 打开信纸就是一次手势：先把音频 / 曲子建好（第一次建要 0.2 秒左右），别等到仪式里卡一下
    sheet = sheetEl({ write: true, letter: L });
    sheet.style.zIndex = 2;
    stage.style.zIndex = 31;
    stage.appendChild(sheet);
    // [fb·p2b] 角上的蜡封预览 = 真要盖的那一枚（按落款现画，改落款就跟着变）
    const prev = el('canvas'); prev.width = prev.height = 104; sheet._spot.append(prev);
    let prevKey = null;
    const NAME = { star: '星星', pine: '松枝', snow: '雪花' };
    const drawPrev = () => {
      const from = String(sheet && sheet._f ? sheet._f.fr.value : L.from || '').trim();
      const sp = sealSpec(from, sealPick);
      // [fb·F1] 四枚小印跟着落款重画；首字那枚写出用哪个字，落款里没有可用的字就藏起来（选着它时退回星星）
      if (sheet && sheet._pick) {
        const ch = sealChars(from);
        for (const k of sheet._pick) {
          const on = k.st === sealPick.style;
          const ksp = sealSpec(from, k.st === 'initial' ? { style: 'initial', idx: on ? sealPick.idx : undefined } : { style: k.st });
          k.b.hidden = k.st === 'initial' && !ch.list.length;
          k.b.classList.toggle('on', on);
          k.t.textContent = k.st === 'initial' ? (ksp.mono ? `「${ksp.mono.chars.join('')}」` : '首字') : NAME[k.st];
          k.b.title = k.st === 'initial' ? (ch.list.length > 1 ? '落款里的一个字（再点一下换一个字）' : '落款的首字') : `${NAME[k.st]}图章`;
          const kk = `${ksp.key}|${!!sealArt.pools[ksp.pool]}`;
          if (k.c._k !== kk) { k.c._k = kk; const g = k.c.getContext('2d'); g.clearRect(0, 0, 64, 64); drawSeal(g, 32, 32, 64 / 3.45, ksp, { press: 1, shadow: false }); }
        }
        if (sealPick.style === 'initial' && !ch.list.length) { setPick({ style: SEAL_DEFAULT }); return drawPrev(); }
      }
      if (sp.key === prevKey && sealArt.pools[sp.pool]) return;
      prevKey = sp.key; const g = prev.getContext('2d'); g.clearRect(0, 0, 104, 104); drawSeal(g, 52, 52, 104 / 3.45, sp, { press: 1 });
    };
    for (const k of sheet._pick || []) k.b.addEventListener('click', (e) => {
      e.stopPropagation();
      const from = String(sheet && sheet._f ? sheet._f.fr.value : '').trim();
      if (k.st === 'initial') {
        const ch = sealChars(from);
        const cur = sealPick.style === 'initial' ? sealSpec(from, sealPick).idx : null;
        setPick({ style: 'initial', idx: cur == null ? ch.def : (cur + 1) % Math.max(1, ch.list.length) });
      } else setPick({ style: k.st });
      drawPrev();
    });
    drawPrev(); loadSealArt().then(() => { prevKey = null; if (sheet) drawPrev(); });
    if (stampURL) putStamp(sheet, stampURL);
    if (o.changeFace) {   // [cam·F2] 邮票下面一行「换一面」：回到布置，浮出「设为 TA 的第一眼」
      const fb = el('button', { className: 'rt-face', type: 'button', text: '换一面' }); fb.title = '回到布置，转到你想让 TA 先看到的那一面';
      fb.addEventListener('click', (e) => { e.stopPropagation(); closeWrite(); o.changeFace(); });
      const post = sheet.querySelector('.rt-post'); if (post) post.append(fb);
    }
    const f = sheet._f;
    const upd = () => {
      for (const [inp, lim] of [[f.to, 127], [f.tx, 511], [f.fr, 127]]) while (bytes(inp.value) > lim) inp.value = [...inp.value].slice(0, -1).join('');
      f.cnt.textContent = `${[...f.tx.value].length} / ${LIM.text}`;
      sealBtn.disabled = !f.tx.value.trim();
      pvBtn.disabled = sealBtn.disabled;                  // [fb·p2b]
      lsSet(DRAFT_STORE, JSON.stringify(read()));
      drawPrev();
    };
    for (const i of [f.to, f.tx, f.fr]) i.addEventListener('input', upd);
    upd();
    state = 'writing';
    write.classList.add('on');
    layoutWrite();
    requestAnimationFrame(() => { layoutWrite(); prepEnvelope(); if (!matchMedia('(pointer: coarse)').matches) f.tx.focus(); });
    // [fb·p2b] 邮票：镜头缓回全景、停稳后截这只盒子（约 30 ms），像照片显影一样换上
    const seq = ++stampSeq, mine = sheet;
    o.resetView && o.resetView();
    Promise.all([o.settle ? o.settle() : null, o.present ? o.present() : null]).then(() => requestAnimationFrame(() => {   // [fb·F1] 邮票截朝向 TA 的那一面
      if (seq !== stampSeq || sheet !== mine || state !== 'writing') return;
      const u = snapStamp();
      if (u) { stampURL = u; putStamp(mine, u); }
    }));
  }
  // 信封在写信时就先建好（几乎透明地画着）：渐变、裁切的几层第一次栅格化要 0.1 秒上下，别让它落在仪式里
  let preEnv = null;
  function prepEnvelope() {
    if (preEnv) { preEnv.box.remove(); preEnv = null; }
    if (!sheet || !sheet._box) return;
    const box = sheet._box, W = Math.min(340, innerWidth * 0.8), cx = innerWidth / 2, cy = Math.min(innerHeight * 0.5, box.y + box.h * 0.55);
    preEnv = envelope(cx, cy, W);
    preEnv.box.style.opacity = '0.001';
    preEnv.flap.style.transform = 'rotateX(180deg)';
  }
  const read = () => { const f = sheet._f; return { to: f.to.value.trim(), text: f.tx.value.trim(), from: f.fr.value.trim() }; };
  function closeWrite() {
    if (state !== 'writing') return;
    if (preEnv) { preEnv.box.remove(); preEnv = null; }
    write.classList.remove('on');
    if (sheet) { const s = sheet; sheet = null; anim(s, [{ opacity: 1 }, { opacity: 0 }], 300).then(() => s.remove()); }
    state = 'open';
  }
  fx.addEventListener('click', closeWrite);
  write.addEventListener('click', (e) => { if (e.target === write) closeWrite(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && state === 'writing') closeWrite(); else if (e.key === 'Escape' && pv) exitPreview(); });
  addEventListener('resize', () => { if (state === 'writing') { layoutWrite(); prepEnvelope(); } });
  sealBtn.addEventListener('click', () => { if (state === 'writing' && !sealBtn.disabled) seal(); });

  /** [fb·p2b] 这封信的印：只看落款（人格只给做的人看，蜡封不再按人格画） */
  function currentSig(L) {
    const from = L ? L.from : sheet && sheet._f ? sheet._f.fr.value : (o.letter.get() || {}).from;
    return sealSpec(String(from || '').trim(), sealPick);   // [fb·F1] 选的图章
  }

  // —— 封存仪式 ——
  const T = {};   // 自测：各拍实际发生的时刻（ms，从按下「封存」起）
  async function seal() {
    const L = read();
    o.unlock && o.unlock();
    state = 'sealing';
    o.bus.emit('ritual:sealing', {});   // [blind·12-08 守盒人] 桌上的小镇居民这时住进罩子里，随礼物一起封起来
    const t0 = performance.now(), mark = (k) => { T[k] = Math.round(performance.now() - t0); };
    document.body.classList.add('rt-busy');
    o.resetView && o.resetView();
    o.present && o.present(0.6);                          // [fb·F1] 封存时盒子也摆在朝向 TA 的那一面（送礼成功页、明信片就是这一面）
    o.letter.set(L);                                      // 信进盒子（壳存盘）
    const sig = currentSig(L);
    stampSeq++;                                           // [fb·p2b] 还没截到的邮票不要了（镜头这就要动）
    const stampNow = stampURL;
    const box = sheet._box;
    placeSeal(sig, { hidden: true });                     // 蜡封先建好、缩成一点藏着（几何在这时上传），落进盒子那一刻只是放大
    freeze(sheet, L);
    acts.style.opacity = '0'; note.style.opacity = '0'; frame.style.opacity = '0';   // [ui·r12] 玻璃框也淡走，只剩信纸进信封
    write.style.opacity = '0.55';                         // 暗幕淡一半，盒子透出来（只改合成透明度，不重画）
    sfx('paper'); mark('freeze');
    await sleep(380);
    // 1 信纸缩小，信封从下面升起来，信纸滑进信封
    const W = Math.min(340, innerWidth * 0.8), cx = innerWidth / 2, cy = Math.min(innerHeight * 0.5, box.y + box.h * 0.55);
    let E = preEnv;
    preEnv = null;
    if (!E || E.cx !== cx || E.cy !== cy || E.W !== W) { if (E) E.box.remove(); E = envelope(cx, cy, W); }
    E.box.style.opacity = '';
    E.flap.style.zIndex = 0;
    E.flap.style.transform = 'rotateX(180deg)';
    waxDraw(E, sig, 0); E.wax.style.opacity = '0';
    for (const e of [E.back, E.front, E.flap]) anim(e, [{ opacity: 0, translate: '0 60px' }, { opacity: 1, translate: '0 0' }], 520);
    // 信纸先缩到信封宽、停在信封口上方 → 对折（竖向压扁）→ 滑进信封
    const s = 0.86 * W / box.w, fold = 0.4;
    const tx = cx - box.w / 2;
    const yA = E.y - box.h * s * 0.75 - box.h * (1 - s) / 2;
    const yB = E.y - box.h * s * fold * 0.55 - box.h * (1 - s * fold) / 2;
    const yC = E.y + E.H * 0.1 - box.h * (1 - s * fold) / 2;
    await anim(sheet, [{ transform: `translate(${box.x}px, ${box.y}px) scale(1)` }, { transform: `translate(${tx}px, ${yA}px) scale(${s})` }], 620);
    mark('envelope');
    sfx('paper');
    await anim(sheet, [{ transform: `translate(${tx}px, ${yA}px) scale(${s})` }, { transform: `translate(${tx}px, ${yB}px) scale(${s}, ${s * fold})` }], 300, 'cubic-bezier(.5,0,.3,1)');
    await anim(sheet, [{ transform: `translate(${tx}px, ${yB}px) scale(${s}, ${s * fold})` }, { transform: `translate(${tx}px, ${yC}px) scale(${s}, ${s * fold})` }], 360, 'cubic-bezier(.5,0,.6,1)');
    mark('tucked');
    // 2 封口合上
    sfx('flap');
    await anim(E.flap, [{ transform: 'rotateX(180deg)' }, { transform: 'rotateX(90deg)' }], 200, 'ease-in');
    E.flap.style.zIndex = 4;
    await anim(E.flap, [{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }], 240, 'cubic-bezier(.2,.8,.3,1.2)');
    sheet.style.visibility = 'hidden';
    mark('flap');
    // 3 一滴蜡（[fb·p2b] Codex 的熔蜡滴落下，摊开成一摊）
    await loadSealArt();
    waxDraw(E, sig, 0);
    if (sealArt.url.drip) {
      const dw = Math.round(E.px * 0.2), dh = Math.round(dw * 256 / 186);
      const drip = el('img', { className: 'rt-drip', src: sealArt.url.drip, alt: '' });
      Object.assign(drip.style, { position: 'absolute', width: `${dw}px`, height: `${dh}px`, zIndex: 6 });
      stage.appendChild(drip);
      const dx = E.cx - dw / 2, dy = E.y + E.wy + E.px / 2 - dh * 0.9;
      await anim(drip, [{ transform: `translate(${dx}px, ${dy - 150}px) scaleY(1.25)`, opacity: 0 }, { transform: `translate(${dx}px, ${dy - 60}px) scaleY(1.2)`, opacity: 1, offset: 0.4 }, { transform: `translate(${dx}px, ${dy}px) scaleY(.9)`, opacity: 1 }], 300, 'cubic-bezier(.5,0,.9,.6)');
      drip.remove();
    }
    sfx('drip');
    E.wax.style.opacity = '1';
    await anim(E.wax, [{ transform: 'scale(0.2)' }, { transform: 'scale(1.04)', offset: 0.75 }, { transform: 'scale(1)' }], 380, 'cubic-bezier(.2,.7,.3,1)');
    mark('wax');
    // 4 黄铜印落下、压住、抬起
    const stamp = stampEl(E.px);
    stage.appendChild(stamp);
    const sx = E.cx - stamp._w * 0.5, sy = E.y + E.wy + E.px * 0.5 - stamp._h + stamp._w * 0.06;
    await anim(stamp, [{ transform: `translate(${sx}px, ${sy - 140}px)`, opacity: 0 }, { transform: `translate(${sx}px, ${sy}px)`, opacity: 1 }], 420, 'cubic-bezier(.55,0,.9,.6)');
    sfx('press'); mark('press');
    // [fb·p2b] 压下：花押压出来、外圈挤出一道蜡边（1 → 1.06）、高光跟着挪
    {
      const t0p = performance.now(), D = REDUCED ? 60 : 260;
      await new Promise((res) => { const f = () => { const u = Math.min(1, (performance.now() - t0p) / D), e = 1 - Math.pow(1 - u, 3); waxDraw(E, sig, e, { rim: e, sheen: e }); if (u < 1) requestAnimationFrame(f); else res(); }; f(); });
    }
    await anim(stamp, [{ transform: `translate(${sx}px, ${sy}px)` }, { transform: `translate(${sx}px, ${sy + 5}px) scaleY(.97)` }], 300, 'ease-out');
    await anim(stamp, [{ transform: `translate(${sx}px, ${sy + 5}px)`, opacity: 1 }, { transform: `translate(${sx}px, ${sy - 150}px)`, opacity: 0 }], 420, 'cubic-bezier(.3,.6,.4,1)');
    stamp.remove();
    mark('lifted');
    // 5 信封落进盒子：缩小、飞向底座正面，那里长出一枚同样的蜡封
    await sleep(160);
    const sp = sealScreen();
    sfx('drop');
    if (o.companion) o.companion.watch(sealSlot.getWorldPosition(new THREE.Vector3()), 1.6);
    E.box.style.willChange = 'transform, opacity';
    await anim(E.box, [{ transform: 'translate(0, 0) scale(1)', opacity: 1 }, { transform: `translate(${sp.x - E.cx}px, ${sp.y - E.cy}px) scale(.08)`, opacity: 0 }], 760, 'cubic-bezier(.6,0,.4,1)');
    E.box.remove();
    if (sheet) { sheet.remove(); sheet = null; }
    write.classList.remove('on'); write.style.opacity = '';
    setTimeout(() => { acts.style.opacity = ''; note.style.opacity = ''; frame.style.opacity = ''; }, 600);   // 等面板淡完再复原（不然按钮闪一下）
    if (sealMesh) sealAnim = { t: 0, kind: 'pop' };
    sfx('settle'); mark('seal3d');
    // 6 钥匙最后拧半圈，咔哒；小田鼠郑重鞠躬
    await sleep(300);
    keyAnim = { t: 0, dur: 0.62, from: 0, to: Math.PI };
    sfx('lock'); mark('lock');
    if (o.companion) o.companion.play('bow');
    await sleep(700);
    // 7 一声钟，光落定 —— 这一刻生成链接
    sfx('bell'); mark('bell');
    pulseGlow(sp);
    const code = withSeal(o.mint(), sig);                 // [fb·F1] 图章进链接
    const plain = o.encode();
    sealed = { code, plain, sig, stamp: stampNow };
    lsSet(SEAL_STORE, JSON.stringify({ code, plain, stamp: stampNow || null }));   // [fb·p2b] 邮票一起存（完成页 / 重新载入还是这一张）
    lsDel(DRAFT_STORE);
    o.bus.emit('ritual:sealed', { code, letter: L, persona: (o.decode(code).box || {}).persona || null });
    await sleep(1100);
    state = 'sealed';
    document.body.classList.remove('rt-busy');
    document.body.classList.add('rt-sealed');
    mark('done');
    showDone(false);
    // 8 [fb·p2b] 人格卡不再自动弹（送礼的主线不被打断）：完成页里「送你一个小发现」点开才看
  }
  function stampEl(px) {
    // [fb·p2b] 木柄黄铜印（侧面，Codex 图）；图没到就退回原来那张 SVG
    const w = Math.round(px * 0.62), h = Math.round(w * 400 / 123);
    const d = el('div', { className: 'rt-stamp' });
    d.style.zIndex = 6; d.style.width = `${w}px`; d.style.height = `${h}px`;
    d._w = w; d._h = h;
    if (sealArt.url.stamp) { d.appendChild(el('img', { src: sealArt.url.stamp, alt: '' })); return d; }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 140'); svg.setAttribute('width', w); svg.setAttribute('height', h); svg.setAttribute('preserveAspectRatio', 'none');
    svg.innerHTML = '<defs><linearGradient id="rtb" x1="0" x2="1"><stop offset="0" stop-color="#7a5016"/><stop offset=".35" stop-color="#f0c46a"/><stop offset=".6" stop-color="#c8963c"/><stop offset="1" stop-color="#6a4410"/></linearGradient>'
      + '<linearGradient id="rtw" x1="0" x2="1"><stop offset="0" stop-color="#2a1a10"/><stop offset=".4" stop-color="#6b4528"/><stop offset="1" stop-color="#22150c"/></linearGradient></defs>'
      + '<ellipse cx="50" cy="22" rx="17" ry="20" fill="url(#rtw)"/><rect x="40" y="36" width="20" height="44" rx="5" fill="url(#rtw)"/>'
      + '<rect x="34" y="78" width="32" height="9" rx="3" fill="url(#rtb)"/><path d="M38 87 H62 L66 112 H34 Z" fill="url(#rtb)"/>'
      + '<rect x="22" y="110" width="56" height="16" rx="4" fill="url(#rtb)"/><rect x="22" y="124" width="56" height="4" rx="2" fill="#5a3a10" opacity=".7"/>';
    d.appendChild(svg);
    return d;
  }
  let glowUntil = 0;
  function pulseGlow(sp) {
    glowUntil = performance.now() + 2700;
    glow.style.background = `radial-gradient(circle at ${sp.x}px ${sp.y - innerHeight * 0.25}px, rgba(255,214,140,.32), rgba(255,190,110,.1) 32%, rgba(255,190,110,0) 62%)`;   // 普通透明叠加（不用混合模式：整屏 screen 混合每帧都要重合成）
    anim(glow, [{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0 }], 2600, 'ease-out', 'none');
  }

  // —— [fb·p2b] 封好之后：送礼成功页（电脑右侧 400 宽玻璃面板，盒子缓到左边；手机底部面板，盒子在上半屏）——
  //   印 + 「封 好 了」+「给 X 的礼物 · 二〇二六 圣诞」→ 主按钮「复制礼物链接」（手机有系统分享时旁边加「分享给…」）
  //   → 「预览 TA 收到的样子」「录一段视频」→ 「送你一个小发现」人格预告（点开才看）→ 「拆开封印，再改一改」。可收成一枚小签。
  const done = el('div', { id: 'rt-done', className: 'v2' }); document.body.appendChild(done); stop(done);
  const pill = el('button', { id: 'rt-pill', className: 'rt-btn main', type: 'button' }); pill.append(el('span', { className: 'rt-dot' }), el('span', { text: '已封存 · 送出' })); document.body.appendChild(pill); stop(pill);
  pill.addEventListener('click', () => showDone(true));
  function linkOf(code) { const q = new URLSearchParams(location.search); q.delete('edit'); q.delete('capture'); const s = q.toString(); return `${location.origin}${location.pathname}${s ? '?' + s : ''}#${code}`; }
  /** 走一遍送出（系统分享 / 剪贴板）：返回 url（老接口：自测、壳的复制都用它） */
  async function copy() {
    if (!sealed) return null;
    const url = linkOf(sealed.code);
    const L = o.letter.get() || {};
    const r = await sendGift(L, url);                    // [fb·p1] 「🎁 阿森给你封了一只八音盒，拆开听听：」+ 换行 + 链接
    if (r === 'failed') { try { prompt('复制这个链接：', url); } catch (e) { /* */ } }
    if (r !== 'cancelled' && r !== 'shared') o.toast(r === 'copied' ? (L.to ? `已复制，发给 ${L.to} 吧` : '已复制，发给 ta 吧') : '链接在上面，长按复制', 2.4);
    return url;
  }
  /** 人格预告：够格才有（家族色 + 人物剪影，不给型名：点开卡片才看） */
  function personaTeaser() {
    if (!o.persona || !o.persona.peek) return null;
    try { return o.persona.peek(); } catch (e) { return null; }
  }
  const narrowDone = () => !isWide();
  let doneLayoutAt = 0;
  function showDone(again) {
    if (!sealed) return;
    done.replaceChildren();
    const L = o.letter.get() || {};
    const to = (L.to || '').trim();
    const head = el('div', { className: 'rt-dhead' + (sealed.stamp ? '' : ' nostamp') });
    if (sealed.stamp) head.append(el('img', { className: 'rt-dstamp', src: sealed.stamp, alt: '' }));
    const sealIm = el('img', { className: 'rt-dseal', alt: '' }); head.append(sealIm);
    sealDataURL(sealed.sig, 160).then((u) => { sealIm.src = u; });
    done.append(head);
    done.append(el('div', { className: 'rt-t', text: '封 好 了' }));
    done.append(el('div', { className: 'rt-s', text: to ? `给 ${to} 的礼物 · 二〇二六 圣诞` : '一份礼物 · 二〇二六 圣诞' }));
    // 主按钮：复制礼物链接（复制后变「已复制 ✓ 发给 X 吧」+ 一条只读的链接）
    const prow = el('div', { className: 'rt-prow' });
    const cp = el('button', { className: 'rt-btn rt-copy', type: 'button', text: '复制礼物链接' });
    const lf = el('input', { className: 'rt-linkf', readOnly: true, type: 'text' });
    lf.setAttribute('aria-label', '礼物链接');
    lf.addEventListener('focus', () => lf.select());
    cp.addEventListener('click', async () => {
      const url = linkOf(sealed.code);
      lf.value = url;
      const ok = await copyText(giftText(L, url));
      cp.textContent = ok ? `已复制 ✓ 发给 ${to || 'ta'} 吧` : '长按下面的链接复制';
      cp.classList.add('ok'); lf.classList.add('on');
      if (!ok) { lf.focus(); lf.select(); }
      o.bus.emit('ritual:copied', { ok });
    });
    prow.append(cp);
    if (canShare()) {                                     // 手机、不在微信里、有系统分享
      const sh = el('button', { className: 'rt-btn rt-share', type: 'button', text: '分享给…' });
      sh.addEventListener('click', () => copy());
      prow.append(sh);
    }
    done.append(prow, lf);
    const row2 = el('div', { className: 'rt-row2' });
    const pvb = el('button', { className: 'rt-btn rt-ghost', type: 'button', text: '预览 TA 收到的样子' });
    pvb.addEventListener('click', () => enterPreview('done'));
    const pcb = el('button', { className: 'rt-btn rt-ghost rt-pcb', type: 'button', text: '存成明信片' });   // [fb·p3] 带二维码的图：微信里长按图片就能发
    pcb.addEventListener('click', () => openPostcard());
    row2.append(pvb, pcb);
    done.append(row2);
    const pzk = personaTeaser();
    if (pzk) {
      done.append(el('div', { className: 'rt-div', text: '送你一个小发现' }));
      const pz = el('button', { className: 'rt-pz', type: 'button' });
      const sil = el('span', { className: 'rt-pzsil' });
      sil.style.setProperty('--pzc', pzk.family.color); sil.style.setProperty('--pzc-hi', pzk.family.color + 'AA');
      sil.append(el('img', { src: pzk.art, alt: '' }));
      const t = el('span', { className: 'rt-pzt' });
      if (pzk.seen && pzk.title) t.append('你的盒子像小镇上的', el('b', { text: `「${pzk.title}」` }));   // [gift·R5 D3] 这一回已经看过那张卡：不再当没揭晓的谜底
      else t.append('小镇上有个人，和你的盒子很像', el('b', { text: `${pzk.family.name}的某一位` }));
      pz.append(sil, t, el('span', { className: 'rt-pzgo', text: pzk.seen ? '再看一眼 ›' : '点开看看 ›' }));
      pz.addEventListener('click', () => o.persona.openCard());
      done.append(pz);
    }
    const f2 = el('div', { className: 'rt-foot2' });
    const br = el('button', { className: 'rt-link', type: 'button', text: '拆开封印，再改一改' }); br.addEventListener('click', askBreak);
    if (o.record && !matchMedia('(pointer: coarse)').matches) {   // [fb·p3] 录视频挪到底栏（第二排让给明信片）
      const b3 = el('button', { className: 'rt-link', type: 'button', text: '录一段视频' }); b3.addEventListener('click', () => o.record());
      f2.append(b3, el('span', { className: 'rt-dotsep', text: '·' }));
    }
    f2.append(br); done.append(f2);
    const x = el('button', { className: 'rt-x', type: 'button', text: '×', title: '收起' }); x.addEventListener('click', hideDone); done.append(x);
    pill.classList.remove('on');
    document.body.classList.add('rt-done-open');
    requestAnimationFrame(() => { done.classList.add('on'); frameDone(); });
    void again;
  }
  // —— [fb·p3] 明信片：点的那一刻现截一帧盒子（封好的样子，底座上的蜡封也在），画成卡 ——
  let pcPaper = null;
  const pcPaperP = art(ART.paper).then((u) => new Promise((res) => { if (!u) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; })).then((im) => { pcPaper = im; });
  const postcard = mountPostcard({
    wechat: isWeChat,
    name: () => giftTitle(o.letter.get() || {}),
    async render() {
      if (!sealed) return null;
      // [fb·F1] 照片满版：竖一点（1080 × 约 900），贴着盒子取。手机的送礼成功页把盒子推到屏幕最上沿，罩顶会被屏幕切掉：
      //   这时先换回平常的取景（明信片面板盖着，看不见镜头动）、停稳再截，截完放回送礼成功页的取景
      let rect = o.frame ? silRect(o.frame) : null;
      const clipped = rect && (rect.y0 < innerHeight * 0.015 || rect.x0 < 0 || rect.x1 > innerWidth);
      if (clipped && o.framing) { o.framing(null); await (o.settle ? o.settle() : sleep(900)); await new Promise((r) => requestAnimationFrame(() => r())); rect = silRect(o.frame); }
      // [gift] F1 遗留：手机按屏幕分辨率截，放到 1080 宽会略软 → 照片那一块不到 1080 像素宽时，按需要的倍数（≤ 2）画一帧再截
      const pcOpt = { rect, aspect: 1080 / 900, pad: 1.08, maxW: 1600, keep: true };
      const need = rect ? 1080 / Math.max(1, (rect.x1 - rect.x0) * pcOpt.pad * (o.pixelScale ? o.pixelScale() : devicePixelRatio)) : 1;
      const shot = o.grabHi && need > 1.05 ? o.grabHi((cv) => captureBox({ grab: () => cv, ...pcOpt }), Math.min(2, need))
        : o.grab ? captureBox({ grab: o.grab, ...pcOpt }) : null;
      if (clipped && done.classList.contains('on')) frameDone();
      const sealIm = await sealDataURL(sealed.sig, 240).then((u) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; })).catch(() => null);
      await Promise.all([pcPaperP, document.fonts && document.fonts.ready]);
      return drawPostcard({ shot, seal: sealIm, letter: o.letter.get() || {}, url: linkOf(sealed.code), paper: pcPaper });
    },
    onToggle(on) { o.bus.emit('ritual:postcard', { open: on }); },
  });
  async function openPostcard() { const ok = await postcard.open(); return ok; }
  /** 取景让出面板：电脑面板在右 → 盒子缓到左边约 40%；手机底部面板 → 盒子在上半屏 */
  function frameDone() {
    if (!o.framing) return;
    doneLayoutAt = performance.now();
    o.framing('done', narrowDone() ? { bottomPx: done.offsetHeight + 10 } : { rightPx: done.offsetWidth + 48 });
  }
  function hideDone() {
    const was = done.classList.contains('on');
    done.classList.remove('on'); document.body.classList.remove('rt-done-open');
    if (state === 'sealed') pill.classList.add('on');
    if (was && o.framing) o.framing(null);
  }
  addEventListener('resize', () => { if (done.classList.contains('on') && !pv) requestAnimationFrame(frameDone); });
  o.bus.on('app:state', ({ state: s }) => { if (pv) return; if (s === 'listen') { if (done.classList.contains('on')) hideDone(); pill.classList.remove('on'); } else if (s === 'make' && state === 'sealed' && !done.classList.contains('on')) pill.classList.add('on'); });

  // —— 拆开封印（确认一次）——
  const conf = el('div', { id: 'rt-confirm' }); document.body.appendChild(conf); stop(conf);
  const confIm = el('img', { className: 'rt-sealic', alt: '' });   // [fb·p2b] 裂开的，就是这一枚
  {
    const cc = el('div', { className: 'rt-cc' });
    cc.append(confIm);
    cc.append(el('h3', { text: '拆开封印？' }), el('div', { text: '拆开后可以接着改，信会留着。已经发出去的链接还是封存时的样子；改好了记得重新封一次。' }));
    const row = el('div', { className: 'rt-row' });
    const no = el('button', { className: 'rt-btn', type: 'button', text: '不拆' }), yes = el('button', { className: 'rt-btn main', type: 'button', text: '拆开' });
    no.addEventListener('click', () => conf.classList.remove('on'));
    yes.addEventListener('click', () => { conf.classList.remove('on'); breakSeal(); });
    row.append(no, yes); cc.append(row); conf.append(cc);
    conf.addEventListener('click', (e) => { if (e.target === conf) conf.classList.remove('on'); });
  }
  function askBreak() { if (sealed) brokenDataURL(sealed.sig, 160).then((u) => { confIm.src = u; }); conf.classList.add('on'); }
  function breakSeal() {
    if (state !== 'sealed') return;
    o.unlock && o.unlock();
    sfx('crack');
    crumbleSeal();
    if (o.companion) o.companion.play('startle');
    sealed = null; lsDel(SEAL_STORE);
    const L = o.letter.get(); if (L) lsSet(DRAFT_STORE, JSON.stringify(L));
    state = 'open';
    const was = done.classList.contains('on');
    done.classList.remove('on'); pill.classList.remove('on'); document.body.classList.remove('rt-done-open');
    document.body.classList.remove('rt-sealed');
    if (was && o.framing) o.framing(null);
    o.bus.emit('ritual:broken', {});
    o.toast('封印拆开了，可以接着改', 2.4);
  }

  // —— 收礼：封着的信封（镜像）——
  let recvE = null, recvLetter = null, recvGate = null, recvOpenRes = null;
  let recvStampRes = null;
  const recvStamp = new Promise((res) => { recvStampRes = res; });   // [fb·p2b] 收礼端本地截的邮票（壳传给 receive.js 的信笺）
  function mountReceive() {
    const d = o.decode(o.encode());
    const L = o.letter.get();
    if (!d || !d.ok || !L || !(L.text || L.to || L.from)) { state = 'none'; return; }
    recvLetter = L;
    const dh = o.decode(String(location.hash || '').replace(/^#/, ''));   // [fb·F1] 图章在链接里（壳不认识这个字段，直接读地址栏里的原链接）
    const sig = sealSpec(String(L.from || '').trim(), dh && dh.ok ? dh.box.seal : null);   // [fb·p2b] 落款在链接里：收礼端重画出同一枚；没有图章字段 = 老规则
    placeSeal(sig);
    state = 'recv-sealed';
    document.body.classList.add('rt-closed');
    recvGate = new Promise((res) => { recvOpenRes = res; });
    o.recvSig = sig;
  }

  // —— [fb·p2b] 收礼首屏的位置：都从场景投影出来（底座的桌面线、玻璃下沿），转屏时重算 ——
  /** 场景里几处锚点在屏幕上的位置 */
  function anchors() {
    o.camera.updateMatrixWorld(); o.caseRig.updateMatrixWorld(true);
    const bb = new THREE.Box3();
    o.base.traverse((m) => { if (m.isMesh && m.visible) bb.expandByObject(m); });
    const c = bb.getCenter(new THREE.Vector3());
    const R = Math.min(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2;   // 底座是圆的；钥匙只往一边伸，取窄的那一向
    const right = new THREE.Vector3().setFromMatrixColumn(o.camera.matrixWorld, 0); right.y = 0; right.normalize();
    const toward = o.camera.position.clone().sub(c); toward.y = 0; toward.normalize();
    const P = (p) => { const q = p.clone().project(o.camera); return { x: (q.x + 1) / 2 * innerWidth, y: (1 - q.y) / 2 * innerHeight }; };
    return {
      baseL: P(c.clone().addScaledVector(right, -R).setY((bb.min.y + bb.max.y) / 2)).x,
      table: (k, f = 0) => P(c.clone().addScaledVector(right, -R * k).addScaledVector(toward, R * f).setY(bb.min.y)),
      baseBot: P(c.clone().addScaledVector(toward, R).setY(bb.min.y)).y,
      glassBot: P(c.clone().addScaledVector(toward, R * 0.86).setY(bb.max.y)).y,
      key: (() => { if (!o.key) return null; const kb = new THREE.Box3().setFromObject(o.key); if (kb.isEmpty()) return null; const r = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }; for (let i = 0; i < 8; i++) { const q = P(new THREE.Vector3(i & 1 ? kb.max.x : kb.min.x, i & 2 ? kb.max.y : kb.min.y, i & 4 ? kb.max.z : kb.min.z)); r.x0 = Math.min(r.x0, q.x); r.x1 = Math.max(r.x1, q.x); r.y0 = Math.min(r.y0, q.y); r.y1 = Math.max(r.y1, q.y); } return r; })(),
    };
  }
  const SAFE_B = () => Math.max(12, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sab')) || 12);
  /** 信封放哪：电脑 = 左边桌上（底边落在桌面线上）；手机 = 下方前景（上沿压住底座木头约 20px，不压玻璃） */
  function recvLayout() {
    const a = anchors();
    if (isWide()) {
      const W = 280, H = Math.round(W * 0.64);
      const room = Math.min(a.baseL, innerWidth * 0.42);
      const cx = Math.max(W / 2 + 28, Math.min(room - W / 2 - 20, room * 0.52));
      const t = a.table(1.75, 0.35);
      const bottom = Math.min(innerHeight - 90, Math.max(H + 40, t.y));
      return { wide: true, W, H, cx, cy: bottom - H / 2, bottom, tilt: 'rotate(-4deg) rotateX(12deg)', capY: bottom + 26 };
    }
    // 手机：信封宽 = recvEnvW()（壳的取景按同一个宽度把「球 + 信封 + 提示字」当一组居中）；上沿压住底座前沿、不压玻璃；右边让开钥匙
    let top = Math.max(a.baseBot - 20, a.glassBot + 6);
    let W = recvEnvW();
    const k = a.key;
    let right = innerWidth - 14;
    if (k && k.y1 > top - 4) right = Math.min(right, k.x0 - 10);   // 钥匙往下伸到信封这一带：信封右沿让开它
    W = Math.min(W, right - 22);   // 左边留 22px（信封斜 2.5°，转过去的角不贴屏幕边）
    const H = Math.round(W * 0.64);
    const cx = Math.round(Math.max(22 + W / 2, Math.min(right - W / 2, innerWidth * 0.47)));
    top = Math.min(top, innerHeight - SAFE_B() - 62 - H);   // [gift] 信封下面两行字（「阿树给你封了一只八音盒」+「轻点封蜡，拆开」），原来留 36
    return { wide: false, W, H, cx, cy: top + H / 2, bottom: top + H, tilt: 'rotate(-2.5deg)', capY: top + H + 12 };
  }
  /** 读完的信笺（receive.js #letter）停在哪：电脑 = 信封原来的地方（左边桌上）；手机 = 底部（给「再听一遍」留一行） */
  function applyRecvVars(G) {
    const b = document.body, r = document.documentElement.style;
    b.classList.toggle('rt-recv-l', G.wide); b.classList.toggle('rt-recv-b', !G.wide);
    if (G.wide) {
      // [gift] 听完后的按钮（和「亲手摆的」那一行）在信笺下面放不下（矮窗口）：信笺和按钮一起往上提，按钮底边留 14px；信笺顶不出屏
      const end = document.getElementById('recv-end'), lt = document.getElementById('letter');
      const eh = end ? Math.max(end.offsetHeight, 44) : 100, lh = lt ? lt.offsetHeight : 160;
      const lift = Math.max(0, Math.min(G.bottom - lh - 12, G.bottom + 18 + eh + 14 - innerHeight));
      document.documentElement.dataset.reLift = Math.round(lift);   // 自测读
      r.setProperty('--rl-x', `${G.cx}px`); r.setProperty('--rl-b', `${Math.round(innerHeight - G.bottom + lift)}px`); r.setProperty('--re-t', `${Math.round(G.bottom - lift + 18)}px`);
    }
    else { r.setProperty('--rb-t', `${Math.round(G.cy - G.H / 2)}px`); r.setProperty('--rb-b', `${Math.round(SAFE_B() + 62)}px`); }   // 手机：信笺落在信封原来的位置（压住底座前沿），「再听一遍」在最下面
    lastG = G;
  }
  let lastG = null;
  // [gift] 听完后按钮那一块才定高（「亲手摆的」那一行是 song:over 之后才插进去的）：再排一次
  const relayEnd = () => setTimeout(() => { if (lastG && lastG.wide && (o.state() === 'receive' || pv) && state === 'recv-done') applyRecvVars(lastG); }, 80);
  o.bus.on('song:over', relayEnd); o.bus.on('hand:line', relayEnd);
  // [blind·12-08] 读信不挡球（收礼评审：「我想先看盒子」）：
  //   电脑：信展开在球左边的空桌面上（右沿让开底座左沿），竖向居中；放不下才回到正中。
  //   手机：信落在球下方的空桌面上（上沿不压玻璃，最多压住一点底座木头），提示字放在信下面，放不下就放到信上面；还放不下才回到原来的顶部。
  //   返回 hintY：提示字的 y（null = 默认放在信下面 14px）
  /** 读信时信纸多宽：电脑上球左边的空桌面放不下 480 时缩一点（不小于 360），好让它不压到球 */
  function readW() {
    const base = Math.min(480, innerWidth - 32);
    if (!isWide()) return base;
    try { const room = anchors().baseL - 30; return room >= 360 ? Math.min(base, room) : base; } catch (e) { return base; }
  }
  function readPos(W, h) {
    const top0 = pv && innerWidth <= 640 ? 58 : 14;
    const old = { x: (innerWidth - W) / 2, y: Math.max(top0, Math.min(innerHeight * 0.12, innerHeight - h - 90)), hintY: null };
    let a = null; try { a = anchors(); } catch (e) { return old; }
    if (isWide()) {
      const xr = Math.max(16, Math.min((a.baseL - W) / 2, a.baseL - 14 - W));
      if (xr + W > a.baseL - 8) return old;
      return { x: xr, y: Math.max(top0, Math.min((innerHeight - h) / 2 - 10, innerHeight - h - 90)), hintY: null };
    }
    const floor = innerHeight - SAFE_B() - 10;
    let y = Math.max(a.glassBot - 4, Math.min(a.baseBot - 16, floor - h - 34));
    if (y + h + 34 <= floor) return { x: old.x, y, hintY: y + h + 12 };
    y = Math.max(a.glassBot - 4, floor - h);
    if (y + h <= floor && y - 30 > a.glassBot - 60) return { x: old.x, y, hintY: y - 30 };
    return old;
  }
  /** 收礼端（和预览）邮票：预览用做的人截的那张；真收礼本地现截一张（同一只盒子 → 同一张） */
  function recvStampURL() {
    if (pv) return pv.stamp;
    if (!stampURL) { stampURL = snapStamp(); if (recvStampRes) recvStampRes(stampURL); }
    return stampURL;
  }
  function showRecvEnvelope(fade = true) {
    if (state !== 'recv-sealed') return;
    const G = recvLayout(); applyRecvVars(G);
    const E = envelope(G.cx, G.cy, G.W);
    E.G = G;
    E.box.style.transformOrigin = '50% 100%';
    E.box.style.transform = G.tilt;
    const shadow = el('div', { className: 'rt-shadow' });
    Object.assign(shadow.style, { width: `${Math.round(G.W * 1.12)}px`, height: `${G.wide ? 30 : 22}px`, transform: `translate(${Math.round(G.cx - G.W * 0.56)}px, ${Math.round(G.bottom - (G.wide ? 16 : 12))}px)`, zIndex: 0 });
    stage.insertBefore(shadow, E.box);
    E.shadow = shadow;
    waxDraw(E, o.recvSig, 1);
    loadSealArt().then(() => { if (recvE === E && state === 'recv-sealed') waxDraw(E, o.recvSig, 1); });
    E.wax.classList.add('tap');
    const cap = el('div', { className: 'rt-cap', text: '轻点封蜡，拆开' });
    cap.style.zIndex = 6; stage.appendChild(cap);
    E.box.style.pointerEvents = 'auto';
    // [gift] 信封下面先一行「阿树给你封了一只八音盒」（电脑、手机一样；没落款 = 有人），「轻点封蜡，拆开」挪到它下面
    const from = String((recvLetter && recvLetter.from) || '').trim();
    const who = el('div', { className: 'rt-cap rt-who', text: `${from || '有人'}给你封了一只八音盒` });
    const ww = Math.min(G.wide ? 340 : 320, innerWidth - 28);
    who.style.zIndex = 6; who.style.width = `${ww}px`; stage.appendChild(who);
    who.style.transform = `translate(${Math.round(Math.max(14, Math.min(innerWidth - 14 - ww, G.cx - ww / 2)))}px, ${G.capY}px)`;
    E.who = who;
    cap.style.transform = `translate(${G.cx - 90}px, ${G.capY + who.offsetHeight + 6}px)`; cap.style.width = '180px';
    E.cap = cap;
    recvE = E;
    if (fade) for (const e of [E.box, who, cap, shadow]) anim(e, [{ opacity: 0 }, { opacity: 1 }], 900);
    E.wax.addEventListener('click', (ev) => { ev.stopPropagation(); unseal(); });
    for (const e of [E.back, E.front, E.flap]) { e.style.pointerEvents = 'auto'; e.style.cursor = 'pointer'; e.addEventListener('click', (ev) => { ev.stopPropagation(); unseal(); }); }
    // 呼吸：蜡封轻轻一亮一暗
    E.breath = E.wax.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.2) drop-shadow(0 0 10px rgba(255,200,110,.55))' }, { filter: 'brightness(1)' }], { duration: 2600, iterations: Infinity });
    if (fade && o.companion) setTimeout(() => o.companion.play('greet'), 400);
    // 要展开的那张信纸也先建好、几乎透明地放在读信的位置（第一次栅格化不落在拆封动画里）
    const s = readSheetDom(recvLetter, o.recvSig);       // [p24·加载] 和加载屏上拆的那张同一个函数建
    const Wr = readW();
    s.style.width = `${Wr}px`; s.style.zIndex = 2; s.style.opacity = '0.001'; s.style.pointerEvents = 'none';
    stage.appendChild(s);
    putStamp(s, recvStampURL());
    s.style.transform = `translate(${(innerWidth - Wr) / 2}px, ${Math.max(14, innerHeight * 0.12)}px)`;
    E.readSheet = s;
  }
  /**
   * [p24·加载] 收礼人在加载屏上就拆开读完了（boot-envelope.js）：揭开时不再在桌上出一只封着的信封，直接到「读完、收好」那一步
   *   （和桌上拆、读、putAway 之后一样：信笺落在信封原来的地方、钥匙邀请、底座上的蜡封不在了）。
   *   加载屏上那只拆过的信封照旧一路滑到桌上信封的位置（这里建一只同位置、没有蜡的接住它），落定后淡出、信笺在同一处淡入。
   */
  function bootOpened() { if (state === 'recv-sealed') removeSeal(); }   // 壳在揭开之前调（首帧之后、加载屏还盖着）：底座上的蜡封拿掉（同一枚，信封上的已经碎了）
  function openedOnBoot() {
    if (state !== 'recv-sealed') return null;
    removeSeal();
    const G = recvLayout(); applyRecvVars(G);
    const E = envelope(G.cx, G.cy, G.W);
    E.G = G;
    E.box.style.transformOrigin = '50% 100%';
    E.box.style.transform = G.tilt;
    E.wax.remove();
    const shadow = el('div', { className: 'rt-shadow' });
    Object.assign(shadow.style, { width: `${Math.round(G.W * 1.12)}px`, height: `${G.wide ? 30 : 22}px`, transform: `translate(${Math.round(G.cx - G.W * 0.56)}px, ${Math.round(G.bottom - (G.wide ? 16 : 12))}px)`, zIndex: 0 });
    stage.insertBefore(shadow, E.box);
    E.shadow = shadow;
    recvStampURL();                                    // 信笺角上的邮票（本地截一张盒子）
    state = 'recv-done';
    document.body.classList.remove('rt-closed');
    if (o.companion) setTimeout(() => o.companion.play('greet'), 400);
    E.afterSlide = () => {                             // 信封落定：淡出，信笺在同一处淡入（同 putAway 的收尾）
      sfx('paper');
      for (const e of [E.box, shadow]) anim(e, [{ opacity: 1 }, { opacity: 0 }], 560).then(() => e.remove());
      if (recvOpenRes) recvOpenRes();
    };
    return E;
  }
  /** 收礼首屏的东西全拿掉（转屏重排 / 退出预览） */
  function dropRecvEnvelope(E) {
    if (!E) return;
    if (E.breath) E.breath.cancel();
    for (const n of [E.box, E.cap, E.who, E.shadow, E.readSheet]) if (n) n.remove();   // [gift] who
  }
  async function unseal() {
    if (state !== 'recv-sealed' || !recvE) return;
    state = 'recv-opening';
    o.unlock && o.unlock();
    const E = recvE, G = E.G;
    if (E.breath) E.breath.cancel();
    anim(E.cap, [{ opacity: 1 }, { opacity: 0 }], 300);
    if (E.who) anim(E.who, [{ opacity: 1 }, { opacity: 0 }], 300).then(() => E.who.remove());   // [gift]
    for (const e of [E.back, E.front, E.flap]) e.style.pointerEvents = 'none';
    // 1 蜡裂开：一分为二往两边落（[fb·p2b] 就是这一枚：同一张画布沿锯齿裂缝切开）
    sfx('crack');
    crumbleSeal();
    const half = (dir) => { const c = el('canvas', { className: 'rt-crumb' }); c.width = E.wax.width; c.height = E.wax.height; const g = c.getContext('2d'); g.save(); crackClip(g, c.width, dir); g.drawImage(E.wax, 0, 0); g.restore(); c.style.width = c.style.height = `${E.px}px`; c.style.zIndex = 6; c.style.left = `${E.wx}px`; c.style.top = `${E.wy}px`; E.box.appendChild(c); return c; };
    const hl = half(-1), hr = half(1);
    E.wax.remove();
    anim(hl, [{ transform: 'none', opacity: 1 }, { transform: 'translate(-26px, 70px) rotate(-38deg)', opacity: 0 }], 820, 'cubic-bezier(.4,0,.8,.6)');
    anim(hr, [{ transform: 'none', opacity: 1 }, { transform: 'translate(30px, 64px) rotate(42deg)', opacity: 0 }], 820, 'cubic-bezier(.4,0,.8,.6)');
    if (o.companion) o.companion.play('cheer');
    await sleep(380);
    if (recvE !== E) return;                              // 预览中途退出
    // 2 封口掀开
    sfx('flap');
    await anim(E.flap, [{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(90deg)' }], 220, 'ease-in');
    E.flap.style.zIndex = 0;
    await anim(E.flap, [{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(180deg)' }], 260, 'ease-out');
    hl.remove(); hr.remove();
    if (recvE !== E) return;
    // 3 信从信封里升起来、放大到正中读（手机：升到球上面读）
    const s = E.readSheet;
    const W = readW();
    s.style.width = `${W}px`; s.style.visibility = 'hidden'; s.style.opacity = ''; s.style.pointerEvents = '';
    const h = s.offsetHeight, sc = (E.W * 0.86) / W;
    const x0 = E.cx - W / 2, y0 = E.y + E.H * 0.6 - h / 2;
    const { x: xr, y: yr, hintY } = readPos(W, h);
    s.style.visibility = '';
    sfx('unfold');
    await anim(s, [{ transform: `translate(${x0}px, ${y0}px) scale(${sc})` }, { transform: `translate(${x0}px, ${E.y - h * sc * 0.55}px) scale(${sc})` }], 520, 'cubic-bezier(.3,.6,.4,1)');
    s.style.zIndex = 7;
    anim(E.box, [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 50px' }], 500);
    if (E.shadow) anim(E.shadow, [{ opacity: 1 }, { opacity: 0 }], 500);
    await anim(s, [{ transform: `translate(${x0}px, ${E.y - h * sc * 0.55}px) scale(${sc})` }, { transform: `translate(${xr}px, ${yr}px) scale(1)` }], 640, 'cubic-bezier(.25,.8,.3,1)');
    E.box.remove(); if (E.shadow) E.shadow.remove();
    if (recvE !== E) { s.remove(); return; }
    s.style.transform = `translate(${xr}px, ${yr}px)`;
    const hint = el('div', { className: 'rt-cap' });   // [gift·R5 E2] 原来一句里塞三个动作、白字直接压在罩子上：只说这一步，加一块底板（收起后钥匙旁的小签会接着请 TA 拧）
    hint.append(el('span', { className: 'rt-plate', text: '读完点一下信纸，收起来' }));
    hint.style.zIndex = 7; hint.style.width = '260px'; hint.style.transform = `translate(${xr + W / 2 - 130}px, ${hintY ?? yr + h + 14}px)`;
    stage.appendChild(hint); anim(hint, [{ opacity: 0 }, { opacity: 1 }], 700);
    state = 'recv-open';
    recvE = { sheet: s, hint, G };
    s.addEventListener('click', (ev) => { ev.stopPropagation(); putAway(); });
  }
  /** 信收起：折成信笺，落回信封原来的地方（电脑 = 左边桌上；手机 = 下方），钥匙邀请出来 */
  function putAway() {
    if (state !== 'recv-open' || !recvE) return;
    const { sheet: s, hint } = recvE; recvE = null;
    sfx('paper');
    anim(hint, [{ opacity: 1 }, { opacity: 0 }], 300).then(() => hint.remove());
    const G = lastG || recvLayout();
    const W = s.offsetWidth, h = s.offsetHeight, k = 0.5;
    const tx = G.cx - W / 2, ty = (G.wide ? G.bottom - h * 0.75 : G.bottom - G.H - h * 0.2);
    const tr = s.style.transform || 'none';
    anim(s, [{ opacity: 1, transform: tr }, { opacity: 0, transform: `translate(${tx}px, ${ty}px) scale(${k}, ${k * 0.6})` }], 560, 'cubic-bezier(.4,0,.3,1)').then(() => s.remove());
    document.body.classList.remove('rt-closed');
    state = 'recv-done';
    if (recvOpenRes) recvOpenRes();
  }
  // 转屏 / 改窗口：首屏信封整个重建（不再淡入）；读信时把信挪回正中；读完了只更新信笺的位置
  let relayT = 0;
  addEventListener('resize', () => {
    clearTimeout(relayT);
    relayT = setTimeout(() => {
      if (!(o.state() === 'receive' || pv)) return;
      if (state === 'recv-sealed' && recvE) { const E = recvE; recvE = null; dropRecvEnvelope(E); showRecvEnvelope(false); }
      else if (state === 'recv-open' && recvE) {
        const s = recvE.sheet, W = readW(); s.style.width = `${W}px`;
        const p = readPos(W, s.offsetHeight); s.style.transform = `translate(${p.x}px, ${p.y}px)`;
        recvE.hint.style.transform = `translate(${p.x + W / 2 - 130}px, ${p.hintY ?? p.y + s.offsetHeight + 14}px)`;
        applyRecvVars(recvLayout());
      } else if (state === 'recv-done' || state === 'recv-opening') applyRecvVars(recvLayout());
    }, 120);   // 等壳的相机 onResize 重新取景之后再投影
  });

  // —— [fb·p2b] 页内预览 TA 收到的样子：用当前没封的信（写信页）或已封的信（完成页），原样走一遍收礼 ——
  //   工具栏收起 → 底座蜡封 → 信封「轻点封蜡，拆开」→ 读信 → 收成信笺 → 拧钥匙听歌 → 「再听一遍 / 回去接着写」。
  //   顶上常驻一条「预览中 · TA 打开链接会看到这些 ｜ 回去接着写」。退出 = 写信 / 完成页原样回来，不留 receiving / performing / rt-* 类。
  let pv = null;
  const pvbar = el('div', { id: 'rt-pvbar' });
  {
    const t = el('span'); t.append(el('b', { text: '预览中' }), ' · TA 打开链接会看到这些');
    const back = el('button', { type: 'button', text: '回去接着写' });
    back.addEventListener('click', () => exitPreview());
    pvbar.append(t, el('i', { className: 'rt-pvsep' }), back);
    document.body.appendChild(pvbar); stop(pvbar);
  }
  o.bus.on(o.BUS.SONG_START, () => { if (pv && pv.recv) pv.recv.songStart(); });
  o.bus.on('song:over', (e) => { if (pv && pv.recv) pv.recv.songOver(e && e.why); });
  async function enterPreview(from) {
    if (pv || (from === 'write' && state !== 'writing') || (from === 'done' && state !== 'sealed')) return;
    const L0 = from === 'write' ? read() : (o.letter.get() || {});
    const L = { to: L0.to || '', text: L0.text || '', from: L0.from || '' };
    if (!(L.text || L.to || L.from)) return;
    o.unlock && o.unlock();
    o.selectLook && o.selectLook();
    const spec = currentSig(L);
    pv = { from, prevState: state, prevSig: o.recvSig, stamp: (from === 'done' && sealed && sealed.stamp) || stampURL, seq: (pvSeq += 1) };
    if (from === 'write') { write.classList.remove('on'); if (sheet) sheet.style.visibility = 'hidden'; if (preEnv) preEnv.box.style.visibility = 'hidden'; }
    else { done.classList.remove('on'); pill.classList.remove('on'); document.body.classList.remove('rt-done-open'); conf.classList.remove('on'); }
    document.body.classList.add('rt-preview', 'rt-closed');
    pvbar.classList.add('on');
    o.recvSig = spec; recvLetter = L;
    placeSeal(spec, { pop: from === 'write' });
    state = 'recv-sealed';
    recvGate = new Promise((res) => { recvOpenRes = res; });
    pv.recv = createReceive({ letter: L, labels: { again: '再听一遍', make: '回去接着写' }, stamp: pv.stamp,
      onReplay: () => o.autoWind && o.autoWind(), onMake: () => exitPreview(), showAfter: recvGate });
    o.bus.emit('ritual:preview', { on: true, from });
    if (o.framing) o.framing('recv', { topPx: isWide() ? 0 : 44 });   // 手机：顶条占 44px
    const seq = pv.seq;
    await Promise.all([o.settle ? o.settle() : sleep(600), o.present ? o.present() : null]);   // [fb·F1] 预览 = TA 打开时的那一面
    if (!pv || pv.seq !== seq) return;
    showRecvEnvelope(true);
  }
  let pvSeq = 0;
  function exitPreview() {
    if (!pv) return;
    const P = pv; pv = null;
    if (o.stopSong) o.stopSong();                          // 在放 = 停下；还在上弦 = 拧完就收（不出声）
    if (recvE) { if (recvE.sheet) { recvE.sheet.remove(); recvE.hint && recvE.hint.remove(); } else dropRecvEnvelope(recvE); }
    for (const c of [...stage.children]) if (c !== sheet && !(preEnv && c === preEnv.box)) c.remove();   // 信封、碎蜡、提示字、读的信
    P.recv.destroy();
    document.body.classList.remove('rt-preview', 'rt-closed', 'rt-recv-l', 'rt-recv-b');
    pvbar.classList.remove('on');
    recvE = null; recvLetter = null; recvGate = null; recvOpenRes = null; lastG = null;
    o.recvSig = P.prevSig;
    state = P.prevState;
    if (P.from === 'done' && sealed) { placeSeal(sealed.sig); showDone(true); }
    else {
      removeSeal();
      write.classList.add('on'); if (sheet) sheet.style.visibility = ''; if (preEnv) preEnv.box.style.visibility = '';
      if (o.framing) o.framing(null);
    }
    o.bus.emit('ritual:preview', { on: false });
  }

  /** [fb·p2b] 一段编码按 v4 规范重写（解不开 = 原样） */
  function canon(c) { const d = o.decode(c); if (!d || !d.ok) return c; const { codecV, ...b } = d.box; void codecV; return encodeBox3(b); }
  // —— 启动：做 = 认本机的封存记录；收 = 有信就封着 ——
  if (o.state() === 'receive') mountReceive();
  else {
    try {
      const rec = JSON.parse(lsGet(SEAL_STORE) || 'null');
      const now = o.encode();
      if (rec && rec.plain && rec.code && (rec.plain === now || canon(rec.plain) === now)) {   // [fb·p2b] 升 v4 之前封的记录（v3）：规范化成 v4 再比
        const d = o.decode(rec.code);
        sealed = { code: rec.code, plain: now, sig: sealSpec(String((d.ok && d.box.letter && d.box.letter.from) || '').trim(), d.ok ? d.box.seal : null), stamp: rec.stamp || null };   // [fb·p2b] 印只看落款   // [fb·F1] + 链接里的图章
        if (d.ok && d.box.seal) setPick(d.box.seal);   // 拆开封印再写时，图章还是这一枚
        placeSeal(sealed.sig);
        state = 'sealed';
        document.body.classList.add('rt-sealed');
        pill.classList.add('on');
      }
    } catch (e) { /* 坏记录：当没封 */ }
  }

  return {
    get state() { return state; },
    /** 帧节奏（perf 线 pacer）要不要满帧：仪式 / 拆封进行中、钥匙半圈、蜡封弹出 / 碎掉、暖光还在 */
    get busy() { return state === 'sealing' || state === 'recv-opening' || !!keyAnim || !!sealAnim || performance.now() < glowUntil; },
    get sealed() { return sealed ? { code: sealed.code, sig: sealed.sig, stamp: !!sealed.stamp } : null; },
    timeline: T,
    openWrite, closeWrite, seal: () => (state === 'writing' ? seal() : null), breakSeal, askBreak, showDone, hideDone, copy, unseal, putAway, linkOf, bootOpened,   // [p24·加载] bootOpened
    postcard: { open: openPostcard, close: () => postcard.close(), get isOpen() { return postcard.isOpen; }, get img() { return postcard.img; } },   // [fb·p3]
    /** 收礼页的信笺（receive.js showAfter）：盒子揭开后先出信封；拆开、读完收起后才放信笺 */
    gate(revealed, early = null) {
      if (state !== 'recv-sealed') return revealed;
      // [p21·加载] 加载屏上已经先出了信封（boot-envelope.js）：揭开那一刻在终点直接建好这一只（不淡入），由加载屏那只滑过来接上
      if (early && early.take((opened) => {
        if (opened) return openedOnBoot();               // [p24·加载] 加载屏上已经拆开、读完、收好了
        showRecvEnvelope(false); if (o.companion) setTimeout(() => o.companion.play('greet'), 400); return recvE;
      })) return recvGate;
      revealed.then(() => setTimeout(showRecvEnvelope, 500));
      return recvGate;
    },
    /** 壳的 keyDown 先问：收礼页信还封着 → 拧钥匙 = 先拆信，不放歌；信展开着 → 收起信，接着拧 */
    blockKey() {
      if (state === 'recv-sealed') { if (recvE) unseal(); return true; }
      if (state === 'recv-opening') return true;
      if (state === 'recv-open') { putAway(); return false; }
      return state === 'sealing' || state === 'writing';
    },
    /** 每帧（壳的 updateWind 之后）：钥匙半圈、蜡封弹出 / 碎掉 */
    update(dt) {
      if (keyAnim) {
        keyAnim.t += dt;
        const u = Math.min(1, keyAnim.t / keyAnim.dur), e = u < 1 ? 1 - Math.pow(1 - u, 3) : 1;
        keyOff = keyAnim.from + (keyAnim.to - keyAnim.from) * (e + 0.04 * Math.sin(Math.PI * u) * (1 - u));
        if (u >= 1) { keyAnim = null; keyOff = 0; }   // 两环钥匙转 180° 和原样一模一样：落定时清零看不出跳
      }
      if (keyOff) o.key.rotation.x += keyOff;
      if (sealAnim && sealMesh) {
        sealAnim.t += dt;
        if (sealAnim.kind === 'pop') { const u = Math.min(1, sealAnim.t / 0.42); sealMesh.scale.setScalar(Math.max(0.001, 1 + 0.25 * Math.sin(Math.PI * u) * (1 - u) * 2 - (1 - u) * (1 - u))); if (u >= 1) { sealMesh.scale.setScalar(1); sealAnim = null; } }
        else if (sealAnim.kind === 'crumble') { const u = Math.min(1, sealAnim.t / 0.5); sealMesh.scale.set(1 + 0.2 * u, 1 + 0.2 * u, Math.max(0.01, 1 - u)); sealMesh.rotation.z = 0.4 * u; if (u >= 1) removeSeal(); }
      }
    },
    sealScreen,
    get sealVisible() { return !!sealMesh; },
    /** [fb·F1] 自测：收礼端 / 预览的印是什么（'star' | 'pine' | 'snow' | 花押字） */
    get recvSeal() { const sp = o.recvSig; return sp ? (sp.mono ? sp.mono.chars.join('') : sp.emblem) : null; },
    get sealPick() { return { ...sealPick }; },
    get recvSigName() { return o.recvSig ? (o.recvSig.mono ? o.recvSig.mono.chars.join('') : '') : null; },   // [fb·p2b] 自测：收礼端蜡印的花押（空 = 雪花）
    // [fb·p2b]
    enterPreview, exitPreview,
    get preview() { return pv ? { from: pv.from } : null; },
    /** 人格小签 / 「怎么玩」要不要让一让：预览中、送礼成功页开着 */
    get quiet() { return !!pv || done.classList.contains('on'); },
    get stampURL() { return stampURL; },
    recvStamp,
    get doneOpen() { return done.classList.contains('on'); },
    recvLayout: () => (lastG ? { ...lastG } : null),
  };
}

/** [fb·p2b] 手机收礼首屏的信封宽（壳的取景、ritual 的布局用同一个数） */
export const recvEnvW = () => Math.round(Math.min(300, innerWidth * 0.68));   // 0.68：右边要让开钥匙（钥匙约在 0.76 宽处），再宽就会被钥匙挤小，和壳取景按的高度对不上
/** [fb·p2b] 横屏宽桌面（宽高比 ≥ 1.3 且够宽）：收礼 / 完成页走左右布局；窄桌面、平板竖屏、手机走上下布局（壳的取景同一个判断） */
function sheetDom({ write, letter, song = null, hand = null }) {
  const s = el('div', { className: 'rt-sheet' });
  s.append(el('div', { className: 'rt-hd', text: '' }));   // [ui·r12] 标题挪到外面的玻璃框上（「写信封存」）
  // [ui·r12] 右上角一枚八音盒邮票 + 一道淡邮戳（装饰，不压字）
  const post = el('div', { className: 'rt-post' });
  post.innerHTML = '<svg class="rt-pm" viewBox="0 0 64 40" fill="none" stroke="#3A2E22" stroke-width="1.4" stroke-linecap="round"><path d="M40 4 A16 16 0 1 0 40 36"/><path d="M2 14 q8 -4 16 0 t16 0 M2 20 q8 -4 16 0 t16 0 M2 26 q8 -4 16 0 t16 0"/></svg><span class="rt-stp"><i></i></span>';
  s.append(post);
  art(ART.stamp).then((u) => { if (u) post.querySelector('.rt-stp i').style.setProperty('--stamp', `url("${u}")`); });
  if (write) {
    const to = el('input', { maxLength: LIM.to, placeholder: '称呼（可以不写）', value: letter.to || '' });
    const tx = el('textarea', { maxLength: LIM.text, placeholder: '想对 ta 说的一句话……', value: letter.text || '' });
    const fr = el('input', { maxLength: LIM.from, placeholder: '你的名字', value: letter.from || '' });
    const cnt = el('div', { className: 'rt-cnt' });
    const r1 = el('div', { className: 'rt-to' }); r1.append(el('span', { text: '给' }), to);
    const r3 = el('div', { className: 'rt-from' }); r3.append(el('span', { text: '——' }), fr);
    s.append(r1, tx, cnt, r3);
    s._f = { to, tx, fr, cnt };
  } else {
    s.append(el('div', { className: 'rt-to rt-static', text: letter.to ? `给 ${letter.to}` : '' }));   // [fb·p2b] 没称呼也留这一行：右边是邮票
    s.append(el('div', { className: 'rt-text rt-static', text: letter.text || '' }));
    if (letter.from) s.append(el('div', { className: 'rt-from rt-static', text: `—— ${letter.from}` }));
  }
  const foot = el('div', { className: 'rt-foot' });
  if (write && song) {   // [edit·b1] 写信页：日期下面写这只盒子唱哪首，点开能改（R5 D1；封存时歌号本来就写死进链接，这里只是让送的人看得见）
    const left = el('div', { className: 'rt-foot-l' });
    const sg = el('button', { className: 'rt-song', type: 'button' });
    s._paintSong = () => { sg.textContent = ''; sg.append(el('span', { className: 'rt-sg-n', text: `♪ 唱《${song.name()}》` }), el('span', { className: 'rt-sg-c', text: '换一首' })); };
    s._paintSong();
    sg.addEventListener('click', (e) => { e.stopPropagation(); song.open(); });
    left.append(el('div', { className: 'rt-date', text: '二〇二六 · 圣诞' }), sg);
    // [gift·b5] 亲手痕迹：「这只盒子里，你亲手放了 4 件、刷了 3 处」（和起步盒比对）；一处没动 = 一句轻的邀请
    const hs = hand ? hand() : null;
    if (hs) { const hl = handLine(hs.props, hs.spots); left.append(el('div', { className: 'rt-hand' + (hl.soft ? ' soft' : ''), text: hl.text })); }
    foot.append(left);
  } else foot.append(el('div', { className: 'rt-date', text: '二〇二六 · 圣诞' }));
  const spot = el('div', { className: 'rt-sealspot' });
  foot.append(spot);
  s.append(foot);
  s._spot = spot;
  if (write) {   // [fb·F1] 图章四选一
    const row = el('div', { className: 'rt-sealpick' });
    row.append(el('span', { text: '印' }));
    s._pick = ['star', 'pine', 'snow', 'initial'].map((st) => {
      const b = el('button', { className: 'rt-pk', type: 'button' });
      const c = el('canvas'); c.width = c.height = 64;
      const t = el('span');
      b.append(c, t); b.dataset.seal = st;
      row.append(b);
      return { st, b, c, t };
    });
    s.append(row);
  }
  return s;
}
/**
 * [p24·加载] 收礼读信的那张信纸（还没定位、没挂上去）：信、落款处一枚蜡印（spot）。桌上拆（ritual.showRecvEnvelope）和加载屏上拆（boot-envelope.js）共用。
 *   sig = sealSpec(落款, 图章)。邮票画芯（盒子的定格画面）由调用方另贴（加载屏上拆时盒子还没建好：只有邮票底图）。
 */
export function readSheetDom(letter, sig) {
  const s = sheetDom({ write: false, letter });
  s.classList.add('read');
  const spot = el('canvas'); spot.width = spot.height = 104; s._spot.append(spot);
  const drawSpot = () => { const g = spot.getContext('2d'); g.clearRect(0, 0, 104, 104); drawSeal(g, 52, 52, 104 / 3.45, sig, { press: 1 }); };
  drawSpot(); loadSealArt().then(drawSpot);
  return s;
}
export function isWide() { return innerWidth / innerHeight >= 1.3 && innerWidth >= 760; }

function el(tag, p = {}) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(p)) { if (k === 'text') e.textContent = v; else if (k === 'className') e.className = v; else e[k] = v; }
  return e;
}
function stop(e) { for (const t of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'touchstart']) e.addEventListener(t, (ev) => ev.stopPropagation(), { passive: true }); }

/** [p21·加载] 本模块的样式（收礼页加载屏可能在 mountRitual 之前就要用信封那几层的样式），只插一次 */
let cssOn = false;
export function ritualCss() { if (cssOn) return; cssOn = true; const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style); }
/** [p21·加载] 信封的 DOM（四层：后片 / [信纸] / 前袋 / 封口；蜡一层），宽 W，还没定位、没挂上去。mountRitual 里的 envelope() 和收礼加载屏共用 */
export function envelopeDom(W) {
  const H = Math.round(W * 0.64);
  // 容器只用 left/top 定位、不设 transform / z-index：里面各层的 z-index 和舞台上的信纸交错（信纸夹在后片和前袋之间）
  const box = el('div', { className: 'rt-env' });
  Object.assign(box.style, { width: `${W}px`, height: `${H}px` });
  const back = el('div', { className: 'rt-back' }), front = el('div', { className: 'rt-front' }), flap = el('div', { className: 'rt-flap' });
  const px = Math.round(W * 0.46);   // [fb·p2b] 蜡池画布（整摊蜡 + 挤出来的边），印面约占 0.58
  const wax = el('canvas', { className: 'rt-wax' }); wax.width = wax.height = px * 2; wax.style.width = wax.style.height = `${px}px`;
  for (const [e, z] of [[back, 1], [front, 3], [flap, 4], [wax, 5]]) { e.style.zIndex = z; box.appendChild(e); }
  for (const e of [back, front]) Object.assign(e.style, { width: `${W}px`, height: `${H}px` });
  Object.assign(flap.style, { width: `${W}px`, height: `${Math.round(H * 0.56)}px`, transform: 'rotateX(0deg)' });
  const wx = W / 2 - px / 2, wy = H * 0.56 - px / 2;   // 容器内
  Object.assign(wax.style, { left: `${wx}px`, top: `${wy}px` });
  return { box, back, front, flap, wax, W, H, wx, wy, px };
}
