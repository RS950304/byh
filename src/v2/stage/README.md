# src/v2/stage：铜经线与过线反馈

本模块的规格来自 `lab/review/round5-线与音/art.md` 第 2–5 节，接口约定见 `docs/m1-brief.md` 的「stage 接口」。

## 用法
```js
import { createStage } from './stage/index.js';
const stage = createStage({ scene, camera, renderer, rig, keyAzimuth, groundAtWorld, BASE_TOP, RD });
// 每帧（渲染前）调一次：
stage.update(dt, audio.now(), camera);
```

| 调用 | 作用 |
|---|---|
| `windTick(i, n)` | 上弦。i 从 0 开始，共 n 下。第 i 下点亮从下往上数的前 ⌈(i+1)/n·8⌉ 颗珠子，被点亮的珠子会「冒一下」 |
| `windDone()` | 一道光从罩顶顺着经线流到罩脚（0.4 秒），到底时罩脚溅出一圈光点。光头经过的珠子，在播放态下会换成地面色 |
| `setState(s)` | `'idle'`：珠子退回铜色（暗），清掉上弦状态。`'playing'`：珠子显示脚下地面色，经线常亮。`'editing'`：同 playing，但整体暗一半 |
| `hit({ obj, kind, band, when, tint? })` | 在 `when`（音频时钟）到点时触发：铃闪 + 摆、落光（从铃舌垂下，按 tint 染色）、亮池、立件做小动作、粒子。可以提前调用，模块内部排队。M2 起由 fx 调（壳挂上 fx 后不再调） |
| `segment({ ground, when })` | 到点时 8 颗珠子的亮度一起轻轻鼓一下（+30%，0.5 秒），同时立即重采样地面 |
| `preview(band \| null)` | 拿着立件时，让对应的珠子预亮并缓慢呼吸 |
| `flash({ obj, kind, when?, color? })` | **M2（C1）**：同拍闪。只做立件小动作 + 一小撮光点，不闪铃、不落光、不占亮池 |
| `setTintResolver(fn)` | **M2（C1）**：fx 装上，`hit` 没带 `tint` 时按立件问状态色；落光往状态色染 `k`（默认 25%） |
| `emit(n, fn)` | **M2（C1）**：共用的叠加发光粒子池（96 粒），fx / C2 的闪点都走它 |
| `chord(when)` | **M2（F 的铜铃）**：发条走完最后一拍，8 颗铃从下往上 60 ms 一颗齐亮再退回（fx 收到 music `end` 事件时调） |
| `setGroundSampler(fn)` | **M2（C1）**：换铃舌脚下的地面采样。fx 装上求值结果的有效地面（`ctx.sampleGround`），所以冰、融水会反映到铃色；`GROUND_COL.ice = #e4fdff`（淡青白，不回落成水色） |
| `bells` | **M2**：F 的 `createBeads` 实例（`src/v2/stage/beads.js`）。look 按礼盒款给铃换金属 |
| `update(dt, audioNow, camera)` | 每帧调用：处理事件到点、各种包络、正对经线时淡出 |
| `stats()` / `dispose()` | 返回当前活动量（落光、亮池、粒子、动作、队列）/ 拆除本模块 |

## 坐标与转向
- 经线、罩脚铜座和 8 颗珠子挂在 `rig` 下面，在 rig 本地坐标里位置固定。落光、亮池、粒子放在 scene 里的 `stage-fx` 组，按立件和珠子每帧的**世界坐标**计算。
- `keyAzimuth` 沿用 dome.js 的约定：方向为 `(sin a, 0, cos a)`，默认值是 0.32 + 0.77 = 1.09。不传时，从 rig 里带 `userData.key` 的节点的位置推出来。
- 珠子 b（0 为最外圈、最低音，7 为最内圈、最高音）位于半径 `bandR(b) = 6.6 − (b+0.5)·0.7` 的正上方，高度 `BASE_TOP + √(RM² − r²)`，其中 RM = RD − 0.1。这与 brief 里的 band 公式一致。
- **转向（自测页的实现，供 shell 参考）**：`rig.rotation.y = −pos·2π/32`，相机方位角加上同样的量。等效于岛在 dome 约定下方位角递增，即前景从左往右走向经线。
  - 换成 brief 的 `atan2(z, x)` 约定：经线在岛坐标里的方位角是 `θline = θkey0 + pos·2π/32`，其中 θkey0 = π/2 − 1.09 ≈ 0.481。
  - 所以符号是 **+**，与 brief 示例写的 − 相反。brief 已说明符号由 shell 定，这里照实写明。
  - 某立件过线的拍位：`pos* = ((keyAz − atan2(x, z)) / (2π/32)) mod 32`，这里用的是 dome 约定的角。

## 过线反馈的规格
| 项 | 值 |
|---|---|
| 珠子击中 | 0.06 秒冲到 #fff2d0 ×3（进泛光），约 0.6 秒衰减；放大到 1.7 倍 |
| 落光 | 开口圆台，从珠子垂到立件脚下。0.1 秒从上往下展开，停 0.15 秒，0.45 秒淡出。透明度系数为 `vF*vF`（ANGLE 上 `pow(0, 1.5)` 会出 NaN，泛光把它放大成黑块） |
| 亮池 | `lab/shade.js` 新增的 `uShadeHits[3]`，中心在立件脚下 +0.5，半径 `uHitR` = 1.2，强度 `uHitK` = 0.25；0.06 秒冲击，约 0.7 秒衰减 |
| 上限 | 落光 2 束：同一帧到点的多件，按离镜头远近分配，满了就抢最旧的一束。亮池 3 个，满了覆盖最旧的。粒子池 96 粒，每次击中 ≤12 粒 |
| 小灯 | 本身就是光源，不落光、不出亮池；光晕一跳（亮度 ×1.6、放大 1.25 倍），灯身微摆，喷出灯尘 |
| 小松 | 整棵以树根为轴阻尼一抖（5.5 Hz，约 0.9 秒），树冠抖落雪粉 |
| 苔石 | 大石下沉 0.04 后回弹，两块小石先后轻跳，地面出一圈尘环 |
| 雪人 | 原地一蹦（0.12），落地压扁再回弹，身子扭一下，头顶掉一点雪 |
| 其他种类 | 子件整体弹一下（×1.08） |
| 地面色 | 草 #bfe58a、雪 #cfe4ff、水 #7fe0ff、花丛 #ffb0d0、小路 #ffc98a；`'none'` 用铜色 ×0.7。每 0.1 秒采样一次，0.35 秒交叉渐变 |
| 正对淡出 | 镜头水平方向与经线方向的点积 d：经线透明度 = 1 − 0.75·smoothstep(0.75, 0.95, d)。珠子不淡出 |

立件的小动作只改**立件根节点下的子节点**。根节点的位置、缩放归主程序管（放下时的弹出、贴地），所以两边不会打架。动作结束后，子节点恢复原样。

## 与约定的差异
1. `segment({ ground })` 里的 `ground` 目前**不使用**。珠子颜色由本模块用 `groundAtWorld` 直接采样各自正下方的地面，segment 只负责「鼓一下」和触发立即重采样。这样每颗珠子能显示各自脚下的地面，不会 8 颗一个色。
2. `hit` 的 `kind === 'lamp'` 时不落光、不出亮池（见 art.md）。
3. `keyAzimuth` 可以省略（见上）。另外导出了 `BANDS`、`bandR`、`GROUND_COL`，以及 `stage.group`、`stage.world`、`stats()`、`dispose()`。
4. **给 shell 的提醒**：`groundAtWorld` 必须让雪、水等压过草。刷雪不会减少草层（见 `terrain.stamp`），草和雪常常都是 1，按「最大的一层」取会一律判成草。自测页的做法：从低到高按 grass < flower < path < snow < water 排，相等时取后者。

## lab/shade.js 的增量修改
- 只新增了 uniform `uShadeHits`（vec4[3]，默认 w=0）、`uHitK`、`uHitR`，并在 `shadePools()` 末尾加上 `+ uHitK * h`。w=0 时这一项严格为 0。
- 像素对比：用 `tools/shade-diff.mjs` 在假时钟、定种子、第 150 帧的条件下截图，结果放在 `shots/shade-diff/`。
  - 未修改时连截两次（before1 对 before2）：3 个像素差 1 级，这是 GPU 的底噪。
  - 修改后（after 对 before1、before2）：分别是 3 个和 4 个像素差 1 级，与底噪相同，即画面没有变化。
  - 比对命令：`python tools/diff.py a.png b.png`

## 自测
- 页面：`http://127.0.0.1:5210/src/v2/stage/test.html`。它借用 `lab/brush.html` 的样板场景（地形、4 样立件、底座、罩子），把底座和罩子放进 rig。按空格拧钥匙或停止；P 进入或退出编辑暂停；数字 1–8 预亮对应的珠子，0 取消。
- 截图：`node src/v2/stage/tools/shoot-test.mjs`，输出到 `shots/`：`01_上弦.jpg`、`02_过线落光.jpg`、`03_正对淡出.jpg`。同时打印绘制调用、帧率和事件日志。

## 性能（1920×1080，自测页，无头 Chrome + D3D11）
| 状态 | 新增绘制调用 |
|---|---|
| 静止 | +2（经线与铜座合成 1 次；8 颗珠子实例化 1 次） |
| 播放 | +3（多一根经线光管） |
| 一件过线 | +5（再加 1 束落光、1 次粒子） |
| 峰值 | +6（2 束落光） |

播放中整页 143 fps。亮池只在色阶材质里多一个 3 次的循环，w=0 的槽直接跳过。

## 已知问题
- 雪人是一个合并网格，帽子不是单独的子件，所以做不了「帽子跳起来」，改成全身一蹦。小松同理，做成整棵一抖。要做帽子动作，得在 `lab/props/snowman.js` 里把帽子拆成单独的网格（多 1 次绘制）。
- 台地光环（art.md 的 M2 项）、地面粒子、手机低档时减少粒子，都还没做。
- 落光和事件的对齐精度是一帧（60 fps 时 ≤17 ms）：`update` 里 `audioNow ≥ when` 的事件当帧触发。
- 自测页控制台有 1 个 404，来自 lab 原有的资源请求，在 `brush.html` 上同样出现，与本模块无关。

## M2 变更（C1，2026-11-30）
- 8 颗平涂珠子换成 F 的铜铃（`beads.js` 的 `createBeads`，仍 1 次绘制）：颜色每帧 `setColor`；击中改为 `bells.flash`（闪 + 摆），**不再放大 1.7 倍**；上弦、预亮只微鼓（≤ 1.15）；`bells.update(dt, audioNow, rig.rotation.y)`。F 的过渡垫片 `adoptStage` 不再需要（它看到 `stage.bells` 就不垫）。
- 经线管换成 `meridianGeometry`（罩脚粗、往上渐细）；材质对象仍挂在 `api.arc`。
- 落光起点改为铃舌（`bells.tip`）。
- 新增 `flash`、`setTintResolver`、`emit`、`chord`，见上表。
