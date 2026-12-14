# src/v2/fx：反应演出（C1）

依据：`docs/m2-contract.md` §5、`docs/第六轮设计.html` §2.4 / §3、`lab/review/round6-反应与奇观/art.md` §0（演出语法：变化从起因脚下推开，接触边留痕，同拍各闪一下、不画连线）。

## 挂载

```js
import { init } from './fx/index.js';
const m = init(ctx);          // ctx 照约定 §10；挂完 ctx.fx = m.fx（C2 用它 register）
m.update(dt, now, pos);       // 每帧（G 的 updateAll 已在调）
```

壳（G）已经按约定自动挂上（`src/v2/ui/mount.js`）。fx 只听总线两样：

| 事件 | fx 做什么 |
|---|---|
| `react:result { result, diff, prev, cause }` | cause 为 edit / undo：新增的进首演队列，删掉的退回；其余 cause（open / restore / demo / clear）一切直接落成常驻。之后每条留下的实例都再调一次 `resident(item, true)` |
| `music:event` | `prop`：调 `stage.hit`（壳挂上 fx 后不再调；`silent` 的不调），到 when 时做过线小动作 + 同拍闪；`end`：`stage.chord(when)`，8 颗铃齐亮 |

## 对 C2 的接口：`ctx.fx`

```js
ctx.fx.register(id, performer)      // id = rid 或 wid
performer = {
  premiere(item, api) → { dur, update?(u, dt), end?(), cancel?() },   // u 0..1；第一次发现时整段 ×2（manager 拉长 dur，u 照常 0..1）
  retreat(item, api, { from }) → { dur, update?(u), end?() },         // from = 被打断时首演走到的进度（反放）
  resident(item, on, api),          // on=true 每次求值后都会再调（新的 item 对象、立件可能是重建的新对象）
  cross(item, e),                   // e = prop 事件 + { role: 'anchor'|'cause', ps, api }；到 when 才调
  near(n, on, api), nearCross?(n, e), tick?(dt, t, api)
}
```

时长：反应首演夹在 `TIMING.premiere`（1–1.5 s），奇观揭晓夹在 `TIMING.wonderPremiere`（缺省 [1.5, 2.0]）；第一次发现 × `firstFoundMul`。队列上限 `queueMax`，溢出直接落常驻。**一次松手新出 ≥ `TIMING.batchFrom`（3）条反应时只首演 `batchKeep`（2）条**（先挑改地面的融雪 / 结冰，再挑第一次发现的，再按排队序），其余进同一批，排在这次首演之后、奇观之前一起落常驻，每个锚点立件同一刻闪一下；批里的不记已发现、不对焦、不揭晓音；奇观不进批（12-01 H8，总线发 `fx:batch { n }`）。排队中被删的静默丢弃；正在演的被删，从当前进度反放（`retreat` 带 `from`）。队列清空发 `fx:idle`。演出开始调 `ctx.music.reveal(item)`（有就调）。

`api`（演出拿到的工具）：`particles.soft / glow`、`decal.wave / disc / setEcho`、`ground.wave / patch`、`stage`、`propPos(id)`、`objOf(id)`、`propState(id)`、`refPos(ref)`、`flashRef(ref, color, when)`、`later(when, fn)`（音频时钟）、`after(sec, fn)`（动画时钟，音频没解锁也走）、`tween(dur, fn, end)`、`cellX / cellZ / cellsSpan`、`result / prev`、`slow`（1 或 2）、`first`。

调试：`fx.stats()`、`fx.progress()`（正在首演的 key 和 u）、`fx.cost(reset)`（fx.update 的 CPU 毫秒）、`fx.phaseOf(key)`、`fx.resetSeen()`、`fx.drawObjects()`。

## 文件

| 文件 | 内容 |
|---|---|
| `index.js` | `init` / `createFx`：首演队列、四段 + 差一点、过线分发、同拍闪、已发现（`musicbox.v2.seen`） |
| `ground.js` | 派生层驱动：shown = 已演完的实例 + 正在退回的实例；首演 / 退回经 B 的 `setWave`（2 槽），演完 `setDerived(to)` 再 `setWave(slot, null)`；两槽都忙时多出的直接落定 |
| `decal.js` | 地面贴花层（1 次绘制）：波前 6 槽（MELT 湿边亮线 / FERN 霜花蕨叶 / ECHO 声纹 / FLASH 同拍闪）、常驻 10 槽（SPRING 春天 / NEAR_MELT / WEDGE 霜停半路 / RIME / ROOT）、台地亮线。走 `applyRamp` 色阶，月光、阴影、灯池和地面一致 |
| `focus.js` | 首演对焦的原型（正式的在 main.js 的 `ctx.cameraFocus`，G 实现）。fx 首演开始 `focus`、结束 `release`；`?fxfocus=first`（默认）/ `all` / `0` |
| `particles.js` | 共用粒子池：`soft`（正常混合软雾，160 粒，1 次绘制）+ `glow`（借 stage 现有的 96 粒叠加池，0 次新增） |
| `geom.js` | 格 ↔ 坐标、过线状态色（`FOLLOW_PRIORITY` 再 `RID_ORDER`） |
| `reactions/` | 8 条：`melt` N1、`freeze` N2、`plant`（N3 滋长 / N4 挂霜 / N6 暖意）、`misc`（N12 倒影 / N17 炉边 / N18 山谷回声） |
| `test.html` + `test.js` | 自测页（真 v2 + A + B + C2 + F）；`__fxTest` 钩子 |
| `tools/shoot.mjs` | 封面、各段截图、实测 → `src/v2/shots/m2-C1/` |
| `tools/smoke.mjs`、`tools/ba.mjs` | 冒烟（跑一段表达式、截图、打印报错）；某条反应的前 / 中 / 后对比 |

## 每条反应的四段

| | 首演 | 常驻 | 过线 | 退回 | 差一点 |
|---|---|---|---|---|---|
| N1 融雪 | 灯一闪 + 脚下亮池一跳 → 雪分三圈从灯脚退开（1.2 s），前沿湿边 + 琥珀亮线 + 热气；地面由 B 波前同步换成融水 | 融水 + 湿土圈（B）、3 缕热气 | 琥珀落光、两圈滴水涟漪、热气一口 | 湿边缩回灯脚 | far：离灯最近的雪边一小块时融时冻 |
| N2 结冰 | 雪人一闪 + 脚下亮池一跳 → 霜从接触点（离雪人最近的冰格）沿冰走开（1.5 s，先慢后快；B 的波前带 `reach`，顺着溪流走），接触点一圈贴花蕨叶（≤ 1.25），更远的前沿是 B 的蕨叶手指 + 霜白线，冷雾沿前沿的冰格冒（12-01 H2：冻整片连通水面）。同一次松手里别的雪人那片冰变了，也由这条首演一起带出来（`ground.silent / hold`） | 冰（B）、冰边一圈霜（贴花，盖住格子台阶）、偶尔一颗冷闪点 | 冰白落光、冰片亮一下、一串冷闪点 | 蕨叶前沿缩回 | far：扇形蕨叶从脚下爬向水、停在半路；blocked：爬一半被暖推回（3.6 s 循环），挡它的灯同拍闪 |
| N3 滋长 | 放大到 1.25（回弹）、水那侧根旁草亮、水亮一下、嫩绿光点 | grow=1、根旁草微亮 | 根旁草一亮 + 光点 | 缩回 | far：根旁朝水那侧的草半亮 |
| N4 挂霜 | frost 0→1（D2）、脚下霜圈长开、冷闪点沿树往上走 | frost=1、脚下霜圈 | 冷闪点 | 霜退 | blocked：霜爬一半被暖退回（3.2 s 循环），灯同拍闪 |
| N6 暖意 | 脚下一圈春天从 0 长到 0.6（亮草 + 小花）、2 只萤火 | 春天 + 萤火（约 1.1 s 补一只） | 萤火多 3 只、春天亮一下 | 春天收回 | — |
| N12 倒影 | 融雪带出的倒影不单独首演，跟着 N1 同一进度亮起（FOLD）；单独出现时：B 的光带强度 0→1（带一下过冲） | k=1 | k 跳到 1.7 再落 | k→0 | — |
| N17 炉边 | 雪人转头看灯（hearth 0→1，D2 有 applyState 就交给它，否则整身转 70%），灯火一跳回应 | hearth=1 | 雪人边暖光点；灯那端由同拍闪处理 | 转回 | — |
| N18 回声 | 脚下声纹圈 + 台地边缘细亮线亮起 | 亮线 0.42 | 声纹圈，0.9 s 后弱的一圈回声，亮线一跳 | 亮线熄 | — |

过线落光色：立件的状态按 `FOLLOW_PRIORITY`（N17 > N5 > N12 > N6）再按 `RID_ORDER` 取第一个有色的，落光往它染 25%（`CROSS_TINT`）。同拍闪：`pairs` 里以它为因或为果的另一端各闪一下（立件 → `stage.flash` 小动作 + 光点；格子 → 地面软圆亮一下），不画连线。

## 预算（实测见 `src/v2/shots/m2-C1/report.json`）

新增绘制调用：贴花层 1 + soft 粒子 1 = 最多 2（约定 ≤ 4）；没有演出、没有常驻贴花时为 0。不加任何 `THREE.Light`。glow 粒子借 stage 的池。不写 `SHADE.uniforms` 的 uAmb / uMoonK / uPoolK（运行时归 F）。

## 已知

- 立件本身的状态变化（frost、grow、hearth、头转向）靠 D2 的 `applyState`；没有时 grow / hearth 走兜底（子件放大 / 整身转），frost 只剩脚下霜圈和闪点。
- 封面：`tools/shoot.mjs --covers` 出两套（a 默认机位、b 首演对焦），摆法是补上示范盒里埋的差一点（`__fxTest.closeNear`），补不上才用 `COVER_SPOT`。旧说明：融雪由 `bestSpot` 按真画面像素变化挑（灯站在前景雪地中间）；结冰固定在示范盒左后的窄溪（拍 14、半径档 166），这样冻成横跨溪面的一段，下游的水照流。示范盒再改，结冰的摆位要重新挑（`tools/shoot.mjs` 里 `COVER_SPOT`）。
