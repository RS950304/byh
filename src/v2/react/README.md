# src/v2/react：规则求值器（A 线）

纯 JS，不依赖 three / DOM，node 和浏览器结果逐字相同。依据 `docs/m2-contract.md` §2.1、§3、§9；常量全部取自 `src/v2/contract.js`。

```js
import { evaluate, diff, validate, sampleGround } from './react/index.js';
const result = evaluate(base);            // base = { grid: Uint8Array(2304), props: [{ id, kind, step, rq, yaw }] }
const d = diff(prevResult | null, result);
const ground = sampleGround(result);      // (x, z) => { type, terrace, melt }
```

自测：`node src/v2/react/selftest.mjs`（`--update` 重写命名场景快照 `fixtures/snapshots.json`）。

## 文件

| 文件 | 内容 |
|---|---|
| `index.js` | 对外入口 |
| `geom.js` | 查表几何：格心表、立件位置表（32 拍 × 256 半径档）、音高带表、`forCells` |
| `rules.js` | `RULE_TABLE`（层序、读写什么）、`READ_LAYERS`（设计稿 §2.2 读层表）、`validate()` |
| `evaluate.js` | `evaluate`、`sampleGround`、`checkResult`（结果不变量） |
| `diff.js` | `diff`、`isEmptyDiff` |
| `selftest.mjs` | 自测 |
| `fixtures/boxes.json` | 示范盒 + 8 种随机刷法的真链接（M1 编码器产出，用来验「默认外观逐字节不变」） |
| `fixtures/snapshots.json` | 命名场景快照 |

## G 怎么调

```js
const base = { grid: quantize(terrain), props: liveProps().map((p) => ({ id: p.id, kind: p.type, step: p.step, rq: Math.round(p.r / R_Q), yaw: p.yaw })) };
const result = evaluate(base);   // 36 件中位 < 1 ms
const d = diff(prev, result);
```

`evaluate` 不改 `base`。未知种类、id 重复会抛 `TypeError`（编程错误）；`step`、`rq` 不是整数时按约定取整。

## 约定之外定下的细节（已写进 docs/m2-contract-changes/A.md）

- **片号**：`IceComp.idx` = 片里最小的格号；`ice.label[n]` 存的也是片号；`Ref { comp }` 指片号。
- **反应排序**：按 `RID_ORDER`，再按锚点立件的规范序（就是首演排队的顺序）。
- **光**：`propStates[id].light` 对小灯、星星是自己的光调，`litHop = 0`；被点亮的植物 `litHop ≥ 1`；其余 `light = null, litHop = −1`。
- **极光的 variant**：`'star'`（有星星直接映）或 `'relay'`（只靠被点亮的植物）。节日树 `lamp / star / cedar`。
- **top**：`result.top` 是排第一的 wid；同 wid 的所有实例 `top = true`。
- **差一点**：
  - key = `${rid 或 wid}:${anchor}:${kind}`；极光是 `aurora:c<片号>:missing`。
  - 被挡、缺一样的 `gap = 0`。
  - N2 被挡：只要雪人 1.0 圈里有被暖区挡住的水就报，哪怕同时冻了别的格。
  - 极光缺 size 的 anchor = 映它的最小立件 id；缺 light 的 anchor = 冻它的最小雪人 id。
  - 极光缺 size 时多一个 `need`：`'snowman'`（这片冰所在的水还有没冻的格）或 `'water'`（整片都冻了还不够大）。
  - 节日树缺的是 `'water'`（12-01 起代替 `'grown'`：融水只给 N3，不算节日树的水）或 `'lit'`。
- **结冰（12-01 H2）**：`freezeBodies()`。能冻 = 底层是水且不在暖区；雪人 1.0 圈里有能冻格 = 挨着水，那些格是起点。
  每片 4 连通能冻水面的预算 = 挨着它的雪人各自的 `FREEZE_CAP`（一个雪人挨着几片就按片平分）。多起点整数倒角距离（横竖 2、斜 3，
  斜走要有一个横竖邻居也能冻），按桶推进，取 (距离, 到归属雪人的距离平方, 格号) 最小的那么多格；每格归最近的雪人。
  挨着水的雪人至少拿到自己最近的一格（站在别的雪人身后时也有自己的 N2）。冰格只有一个主人（N2 实例的 cells 不再重叠）。
- **挂上**（12-02 S-p1）：星与小松同 `(step, rq)` = 挂在树顶，星 `hung` + `partner.host`，树 `crowned` + `partner.crown`。只看坐标，链接不改。
- **平安夜**（12-02 S-p1）：节日树 + 星挂在它树顶 + 礼物盒挨着它；默认跟 `WONDERS.eve.built`（true），`evaluate(base, { eve: false })` 可关。差一点：缺星（星只挨着时 `need: 'hang'`、`other` = 那颗星）/ 缺礼物；缺两样不报。

## 链接扩展（`src/v2/data/codec3.js`）

- `encodeBox3(box)`：`box.look`、`box.letter` 可选。外观全默认、信三段都空时不写扩展，链接与 M1 逐字节一致。
- `decodeBox3(code)` → `{ ok, box: { grid, props: [{ kind, step, r, rq, yaw }], speed, look, letter | null }, warn: null | 'LOOK_UNKNOWN' }`。
- 信按字节上限（称呼 127、正文 511、落款 127）在字符边界截断：`utf8Truncate`、`clampLetter`、`LETTER_MAX`。
- `PROP_KINDS` 改为取 contract 的 8 种；种类号 ≥ 8、未知标志位、未知掩码位都报 `UNKNOWN_VERSION`；掩码为 0 报 `INVALID_BOX`。
