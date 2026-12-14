// [edit·p19] 拼对比图：左「改前」（方案里的实测配图，docs/编辑交互改版方案/）、右「改后」（本目录 walk.mjs 的实拍）。
//   node src/v2/shots/p19-edit/compare.mjs   →  本目录 compare.jpg
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOC = path.resolve(HERE, '../../../../docs/编辑交互改版方案');
const url = (f) => 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64');
const doc = (n) => url(path.join(DOC, n));
const me = (n) => (fs.existsSync(path.join(HERE, n)) ? url(path.join(HERE, n)) : '');
const ROWS = [
  { t: '首开：底栏不再变灰，「拧一下钥匙」带底板、挪到罩子外面', a: [doc('fig01_手机现状_标注.jpg')], b: [me('phone_01_首开_不变灰_小签.jpg'), me('desk_01_首开_不变灰_小签.jpg')], tall: true },
  { t: '刷一笔：手指还在 / 抬手 0.3 秒（暖金余晖 + 新长的提亮）/ 抬手 3 秒', a: [doc('fig02_刷一笔_前后对比.jpg')], b: [me('phone_02a_刷前.jpg'), me('phone_02b_刷中_手指还在.jpg'), me('phone_02c_抬手0.3秒_余晖.jpg'), me('phone_02d_抬手3秒.jpg')] },
  { t: '白刷：笔刷圈变虚线、草倒伏，0.6 秒后提示「这里已经长满了」', a: [doc('fig02c_电脑刷草_前后.jpg')], b: [me('phone_03_白刷_虚线圈与提示.jpg'), me('desk_03_白刷_虚线圈与提示.jpg')], tall: true },
  { t: '放小灯：落地回弹 + 金色波纹 + 对应的铃亮一下', a: [doc('fig04_放小灯_时间线.jpg')], b: [me('phone_04a_放小灯_0.2秒_波纹与铃.jpg'), me('desk_04a_放小灯_0.2秒_波纹与铃.jpg')], tall: true },
  { t: '拿着摆件点到已有立件：改前弹出调大小卡；改后在旁边放一个新的（长按才选中，手机卡片在底部）', a: [doc('fig03_点到已有立件_弹出调大小.jpg')], b: [me('phone_05b_点已有立件_放了新的.jpg'), me('phone_06_长按_选中_调大小卡.jpg')], tall: true },
  { t: '放歌：进度环从「看」挪到播放键，歌名下面写第几圈（手机去掉「看」那一格）', a: [doc('fig05_播放底栏_手机.jpg'), doc('fig05c_播放底栏_电脑.jpg')], b: [me('phone_08_放歌_进度环在播放键.jpg'), me('desk_08_放歌_进度环在播放键.jpg')] },
  { t: '换景：提示写全，给「撤销」「留着原来的歌」', a: [doc('fig06_换景悄悄换歌.jpg')], b: [me('phone_09_换景提示_写全.jpg'), me('desk_09_换景提示_写全.jpg')], tall: true },
];
const html = `<!doctype html><meta charset="utf-8"><style>
body { margin: 0; background: #0f1a1a; color: #EDF4ED; font: 15px/1.5 "Microsoft YaHei", sans-serif; width: 1800px; }
h1 { font-size: 22px; margin: 18px 24px 4px; letter-spacing: .1em; } .sub { margin: 0 24px 14px; color: #B8C9C0; font-size: 13px; }
.row { display: grid; grid-template-columns: 560px 1fr; gap: 16px; padding: 14px 24px; border-top: 1px solid rgba(201,172,112,.3); }
.row h2 { grid-column: 1 / -1; margin: 0; font-size: 16px; color: #F2D79A; letter-spacing: .06em; }
.col { display: flex; gap: 8px; align-items: flex-start; flex-wrap: wrap; } .lab { width: 100%; font-size: 12px; color: #B8C9C0; }
.col img { max-height: 260px; max-width: 100%; border: 1px solid rgba(201,172,112,.35); border-radius: 4px; }
.row.tall .col img { max-height: 420px; }
</style><h1>编辑交互改版 · 第一到第三批 · 改前 / 改后</h1><div class="sub">改前 = 方案配图（12-08 实测）；改后 = src/v2/shots/p19-edit/walk.mjs 实拍（手机 390×844 触屏、电脑 1440×900 鼠标）</div>
${ROWS.map((r) => `<div class="row${r.tall ? ' tall' : ''}"><h2>${r.t}</h2><div class="col"><div class="lab">改前</div>${r.a.map((s) => `<img src="${s}">`).join('')}</div><div class="col"><div class="lab">改后</div>${r.b.filter(Boolean).map((s) => `<img src="${s}">`).join('')}</div></div>`).join('')}`;
const browser = await launch(1800, 1200);
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1800, height: 1200, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(HERE, 'compare.jpg'), type: 'jpeg', quality: 86, fullPage: true });
} finally { await browser.close(); }
console.log('compare.jpg');
