// M2 接口约定的代码版唯一来源（第六轮 day 0 冻结，2026-11-30）。说明在 docs/m2-contract.md。
//
// 规矩：
//   - 本文件只放常量和 JSDoc 类型，不放逻辑（没有函数、没有副作用）。各线 import 它，不要各自再抄一份数字。
//   - 改这里 = 改约定：先在 docs/m2-contract.md 的「变更记录」写一行，再改；只许追加，不许改已有编号的含义和顺序。
//   - 数字后面标「初值」的，归对应线调（写明在哪条线），调完回写这里；没标的是冻结值。

// ———————————————————————————————— 1 坐标 ————————————————————————————————
export const STEPS = 32;                 // 一圈 32 拍；第 k 拍方位角 θk = k·2π/32（atan2(z, x) 约定，同 M1）
export const R_Q = 0.03;                 // 半径档：rq = round(r / R_Q)，整数 0..255（= 编码里的 8 位半径）
export const GRID = 48;                  // 粗网格 48×48，格号 n = j·48 + i（i 沿 x，j 沿 z）
export const GRID_EXT = 7.0;             // 格心 x = −GRID_EXT + (i + 0.5)·CELL
export const CELL = (2 * GRID_EXT) / GRID;   // 0.29166…
export const CELLS = GRID * GRID;        // 2304
export const OUT = 255;                  // 粗网格里的岛外格（codec3 同值）

// 32 项常量角度表（求值器里禁止 Math.cos / sin / atan2 / hypot，一律查这两张表）。
// 数值是 cos(kπ/16) 的 20 位十进制，JS 解析为最近的双精度，各浏览器一致；按象限对称展开。
const C1 = 0.98078528040323044913, C2 = 0.92387953251128675613, C3 = 0.83146961230254523708, C4 = 0.70710678118654752440;
const C5 = 0.55557023301960222474, C6 = 0.38268343236508977173, C7 = 0.19509032201612826785;
export const COS32 = Object.freeze([1, C1, C2, C3, C4, C5, C6, C7, 0, -C7, -C6, -C5, -C4, -C3, -C2, -C1,
  -1, -C1, -C2, -C3, -C4, -C5, -C6, -C7, 0, C7, C6, C5, C4, C3, C2, C1]);
export const SIN32 = Object.freeze([0, C7, C6, C5, C4, C3, C2, C1, 1, C1, C2, C3, C4, C5, C6, C7,
  0, -C7, -C6, -C5, -C4, -C3, -C2, -C1, -1, -C1, -C2, -C3, -C4, -C5, -C6, -C7]);
// 立件在岛上的位置（求值器专用，运算顺序固定）：r = rq * R_Q；x = r * COS32[step]；z = r * SIN32[step]

// ———————————————————————————————— 2 立件种类 ————————————————————————————————
/** 编码里的种类号 = 下标。只许往后追加，永不重排。 */
export const PROP_KINDS = Object.freeze(['tree', 'stone', 'lamp', 'snowman', 'gift', 'star', 'lily', 'guest', 'lights', 'bird', 'squirrel', 'cottage', 'plum']);   // [scene·r2] 追加 cottage（11）小木屋、plum（12）糖梅树：主题的主角大件，不唱、不参加规则（同小松鼠，main.js 的 DECOR）   // [fb·12-06] 追加 squirrel（10）：底座台面上的松鼠搬进罩子，成了「生灵」里的一件（最多一只）   // [xA] 12-02 追加 lights（8）、bird（9）
/** 已交付（工具栏可选）的种类。D 线交付一样，G 在这里改一个 true。未交付的种类解码照常（不报错），界面不给选。 */
export const KIND_BUILT = Object.freeze({ tree: true, stone: true, lamp: true, snowman: true, gift: true, star: true, lily: true, guest: true, lights: true, bird: true, squirrel: true, cottage: true, plum: true });   // [scene·r2] 大件：编码、builder 都在；工具栏还没有按钮（v2.html 里没放），只在主题里出现   // [xA] 12-02 灯串、小鸟上工具栏；11-30 G：D1、D2 交付验收，四样新立件都上工具栏
export const KIND_NAME = Object.freeze({ tree: '小松', stone: '苔石', lamp: '小灯', snowman: '雪人', gift: '礼物盒', star: '星星', lily: '铃兰', guest: '小住客', lights: '灯串', bird: '小鸟', squirrel: '小松鼠', cottage: '小木屋', plum: '糖梅树' });
export const MAX_PROPS = 36;

// ———————————————————————————————— 3 属性、地面、状态 ————————————————————————————————
/** 基础属性（§2.2）。派生属性只有一条：被点亮的植物带 light。小住客、苔石没有属性（苔石只参加 N18、作礼物邻居）。 */
export const ATTR = Object.freeze({ LIGHT: 'light', WARM: 'warm', COLD: 'cold', LIFE: 'life', HIDE: 'hide' });
export const KIND_ATTRS = Object.freeze({
  lamp: ['light', 'warm'], star: ['light'], tree: ['life'], lily: ['life'], snowman: ['cold'], gift: ['hide'], stone: [], guest: [],
  lights: [], bird: [], squirrel: [], cottage: [], plum: [],   // [scene·r2] 小木屋、糖梅树同小松鼠   // [fb·12-06] 小松鼠：跟着曲子跳、演封存的几段，不唱、不参加任何规则、不进人格（main.js 在求值 / 编曲 / 人格的入口滤掉）。[xA] 12-02：灯串不是光源（不化雪、不点亮植物、不映冰、不算节日树的光）；小鸟同小住客，什么都不参加。只参加「挂上」
});
/** 光的色调：小灯 = 暖、星星 = 冷；被点亮的植物继承点亮它的那一路的色调 */
export const LIGHT_TONE = Object.freeze({ lamp: 'warm', star: 'cold' });
export const PLANTS = Object.freeze(['tree', 'lily']);
/**
 * 挂上（12-02 R6；xA 扩）：挂件和宿主 (step, rq) 完全相同 = 挂上，只看坐标，链接不加字段。值 = 能当它宿主的种类；
 * 同一处有几件宿主时取规范序第一件（小松 < 小灯 < 雪人）。宿主一方的状态：星 → 树 crowned、灯串 → 树 strung；小鸟不给宿主加状态。
 */
export const HANG_HOSTS = Object.freeze({ star: ['tree'], lights: ['tree'], bird: ['tree', 'lamp', 'snowman'] });
/** 只能挂着放的种类（界面上没有宿主就放不下；求值器照样容忍没宿主的——拿走树后剩下的灯串 = 地上一小圈） */
export const HANG_ONLY = Object.freeze(['lights']);

/** 底层地面（粗网格符号的种类部分，codec3 KINDS 原样；snowgrass 对外算雪） */
export const BASE_KINDS = Object.freeze(['none', 'grass', 'snow', 'water', 'flower', 'path', 'snowgrass']);
export const LEVELS = Object.freeze(['flat', 'terrace', 'dig']);
/** 派生层（只由求值器写）：每格一个字节 */
export const DERIVED = Object.freeze({ NONE: 0, MELT: 1, ICE: 2 });   // MELT = 融水（由雪化来）；ICE = 冰（由水冻来）
/** 合成后的有效地面（result.ground 每格一个字节；音乐、珠子、拆礼物都读它） */
export const GT = Object.freeze(['none', 'grass', 'snow', 'water', 'flower', 'path', 'melt', 'ice']);
/** 读层时「算水」的有效地面：滋长、倒影把冰也算水；融水本来就是水 */
export const GT_WATERY = Object.freeze(['water', 'melt', 'ice']);

/** 立件状态名（result.propStates[id].states 里的字符串）。画面、声音都按名字查。 */
export const STATE = Object.freeze({
  MELTING: 'melting',     // N1 起因：这盏灯化了雪
  FREEZING: 'freezing',   // N2 起因：这个雪人冻了水
  GROWN: 'grown',         // N3 植物长大
  FROST: 'frost',         // N4 植物挂霜
  LIT: 'lit',             // N5 植物被点亮（色调见 light）
  WARMTH: 'warmth',       // N6 植物脚下一小圈春天（只是画面）
  REFLECT: 'reflect',     // N12 光源在水边，有倒影
  HEARTH: 'hearth',       // N17 雪人挨着灯（雪人一方）
  HEARTH_LAMP: 'hearthLamp', // N17 灯一方（回两声的那盏）
  ECHO: 'echo',           // N18 站在台地上
  GLINT: 'glint',         // 映光：这个光源映亮了一片冰（极光的前一步）
  FESTIVE: 'festive',     // 这棵小松是节日树（变体见 wonders）
  HUNG: 'hung',           // 12-02 R6：星星挂在小松树顶（星星一方；同 (step, rq) 即挂上，partner.host = 树）
  CROWNED: 'crowned',     // 12-02 R6：这棵小松树顶挂着星星（树一方；partner.crown = 星，音乐据此给树的乐句加高八度「叮」收尾）
  // 12-02 R9（扩展线 xB，docs/m2-contract-changes/X-B.md）：三种「关系」状态，只看立件之间的距离，不写地面
  GAZE: 'gaze',           // N19 对望：两个雪人挨着（都不在炉边），互相转头；partner.gaze = 对面那个雪人
  DOZE: 'doze',           // N20 靠灯睡：小住客挨着小灯，蜷着睡；partner.doze = 那盏灯（优先于 watch）
  WATCH: 'watch',         // N21 看雪人：小住客挨着雪人、身边没有灯，坐着看它；partner.watch = 那个雪人
  // 12-02 xA（扩展线 A，docs/m2-contract-changes/X-A.md）：「挂上」扩到灯串、小鸟（它们一方照旧是 hung + partner.host）
  STRUNG: 'strung',       // 这棵小松缠着灯串（树一方；partner.string = 灯串，同一棵树上不止一串时取规范序第一串）
});
/** 状态在列表里的固定顺序（states 数组按它排） */
export const STATE_ORDER = Object.freeze(['melting', 'freezing', 'grown', 'frost', 'lit', 'warmth', 'reflect', 'hearth', 'hearthLamp', 'echo', 'glint', 'festive', 'hung', 'crowned', 'gaze', 'doze', 'watch', 'strung']);

// ———————————————————————————————— 4 反应与奇观 ————————————————————————————————
/** 首发 10 条反应，编号、名字照 §3；layer 是 §2.2 的求值顺序（1 暖区 2 融雪/暖意 3 结冰 4 地面给立件加状态 5 光 6 奇观） */
export const REACTIONS = Object.freeze([
  { rid: 'N1', name: '融雪', layer: 2, cover: true, line: 'C1' },
  { rid: 'N2', name: '结冰', layer: 3, cover: true, line: 'C1' },
  { rid: 'N3', name: '滋长', layer: 4, cover: false, line: 'C1' },
  { rid: 'N4', name: '挂霜', layer: 4, cover: false, line: 'C1' },
  { rid: 'N5', name: '点亮', layer: 5, cover: true, line: 'C2' },
  { rid: 'N6', name: '暖意', layer: 2, cover: false, line: 'C1' },
  { rid: 'N10', name: '拆礼物', layer: 4, cover: true, line: 'C2' },
  { rid: 'N12', name: '倒影', layer: 4, cover: false, line: 'C1' },
  { rid: 'N17', name: '炉边', layer: 4, cover: false, line: 'C1' },
  { rid: 'N18', name: '山谷回声', layer: 4, cover: false, line: 'C1' },
  // 12-02 R9 扩展（xB）：编号按设计稿「新加的顺延到 N16 以后」；只看立件距离，排在光之后（第 5 层）
  { rid: 'N19', name: '雪人对望', layer: 5, cover: false, line: 'xB' },
  { rid: 'N20', name: '靠灯睡', layer: 5, cover: false, line: 'xB' },
  { rid: 'N21', name: '看雪人', layer: 5, cover: false, line: 'xB' },
]);
export const RID_ORDER = Object.freeze(['N1', 'N6', 'N2', 'N3', 'N4', 'N10', 'N12', 'N17', 'N18', 'N5', 'N19', 'N20', 'N21']);   // 层序，同层按编号；首演排队按它
/** 奇观。rank 越小越优先（§4：平安夜 > 极光 > 节日树 > 温泉 > 流星雨）。built=false 的求值器不产出 */
export const WONDERS = Object.freeze([
  { wid: 'eve', name: '平安夜', rank: 0, built: true },   // 12-02 R7：节日树 + 星挂在它树顶 + 礼物盒挨着它（S-p1 打开）
  { wid: 'aurora', name: '极光', rank: 1, built: true },
  { wid: 'festive', name: '节日树', rank: 2, built: true },
  { wid: 'hotspring', name: '温泉', rank: 3, built: false, due: '扩展' },
  { wid: 'meteor', name: '流星雨', rank: 4, built: false, due: '扩展' },
]);
export const FESTIVE_VARIANTS = Object.freeze(['lamp', 'star', 'cedar']);   // 灯点亮 / 星星点亮 / 雪松（挂了霜）
/** 礼物盒蹦出物（W7） */
export const GIFT_CONTENTS = Object.freeze(['boat', 'sprout', 'snowman', 'confetti']);   // 纸船、嫩芽、小雪人、彩纸
/** 拆礼物先看最近的邻居（≤ R_ADJ，跳过礼物盒、小住客），没有就看脚下有效地面 */
export const GIFT_BY_NEIGHBOR = Object.freeze({ tree: 'sprout', lily: 'sprout', stone: 'sprout', snowman: 'snowman', lamp: 'confetti', star: 'confetti' });
/**
 * 小桥跨溪（12-02 用户拍板，扩展线 xB）：画出来的路被水截断、对岸接着是路 → 自动架一座小木桥（派生，不是立件：链接、存盘、撤销都不碰它）。
 * 跨度按水面宽（格）：≤ SPAN 架桥；(SPAN, STONES] 铺踏石；更宽不架。WIDE = 桥头路面横向最多几格（再宽就是沿岸平行的路，不是过河）。
 * 结冰：桥下的水过半结冰 → frozen（桥面积雪）。只读粗网格底层 + 派生层的冰，所以收礼的人看到的是同一座桥。
 */
export const BRIDGE = Object.freeze({ SPAN: 4, STONES: 7, WIDE: 6 });
export const GIFT_BY_GROUND = Object.freeze({ water: 'boat', melt: 'boat', ice: 'snowman', snow: 'snowman', grass: 'sprout', flower: 'sprout', path: 'confetti', none: 'confetti' });

// ———————————————————————————————— 5 半径与门槛（距离一律在 xz 平面上比平方，≤ 算数） ————————————————————————————————
export const R2 = Object.freeze({
  ADJ: 3.24,        // 「挨着」中心距 ≤ 1.8（东西 × 东西；光源 → 植物；光源 → 冰格）
  MELT: 1.44,       // 融雪圈 1.2（= 暖区的单个圈）
  FREEZE: 1.0,      // 结冰圈 1.0
  WATER: 0.81,      // 「在水边」0.9（滋长、倒影）
  SPRING: 0.36,     // 暖意的一小圈春天 0.6（只是画面，C1 用）
});
export const NEAR_D = 0.6;               // 「差一点」：距离在 (门槛, 门槛 + 0.6] 内
// H2（硬停点 2 用户拍板，12-01）：雪人冻的是它挨着的整片连通水面，每个雪人最多 FREEZE_CAP 格（挨着几片水就按片平分）；
// 同一片水上的雪人上限相加。极光门槛随之上调：一个雪人冻不到，两个雪人 + 像样的池子才到。
export const FREEZE_CAP = 48;            // 一个雪人最多冻 48 格（R2.FREEZE 只决定「挨着水」）
export const AURORA_MIN_ICE = 64;        // 极光：一片 4 连通的冰 ≥ 64 格（原 40；12-01 H2）
export const AURORA_NEAR_ICE = 32;       // 映亮的冰 32–63 格算「差一点」（原 20；12-01 H2）
/** 拿着立件 / 刷子悬停时画的影响圈（G 画，半径不是平方） */
export const HOLD_RINGS = Object.freeze({
  lamp: [1.2, 1.8], snowman: [1.0, 1.8], tree: [0.9, 1.8], lily: [0.9, 1.8], star: [0.9, 1.8], gift: [1.8], stone: [], guest: [], lights: [], bird: [], squirrel: [], cottage: [], plum: [],   // [xA]
});

// ———————————————————————————————— 6 演出 ————————————————————————————————
export const PHASE = Object.freeze({ PREMIERE: 'premiere', RESIDENT: 'resident', CROSS: 'cross', RETREAT: 'retreat', NEAR: 'near' });
/** 哪些求值来源演首演 / 退回；其余（打开链接、本机还原、示范、清空）直接落成常驻 */
export const RESULT_CAUSE = Object.freeze(['edit', 'undo', 'open', 'restore', 'demo', 'clear']);
export const PREMIERE_CAUSES = Object.freeze(['edit', 'undo']);
export const TIMING = Object.freeze({
  premiere: [1.0, 1.5],   // 首演时长范围（秒），第一次发现 ×2
  firstFoundMul: 2,
  retreat: 0.5,           // 退回：波前反向，无声，不排队
  cross: 0.6,             // 过线小动作上限
  giftSwap: 0.3,          // 拆开的礼物换装：关盖再开
  queueMax: 6,            // 首演队列上限；溢出的直接落成常驻
  wonderPremiere: [1.5, 2.0],   // 奇观揭晓时长（C2.md 第 2 条，协调人 11-30 裁定接受）
  batchFrom: 3,           // H8（12-01）：一次松手新出 ≥ 3 条反应时，只首演 batchKeep 条，其余一起落成常驻 + 一次共用的闪
  batchKeep: 2,
});
export const CROSS_TINT = 0.25;          // 过线时落光带 25% 的状态色
/** 过线状态色（初值，C1 调）。key = rid 或 'N5warm' / 'N5cold' */
export const STATE_COLOR = Object.freeze({
  N1: '#ffb35a', N2: '#eef6ff', N3: '#7fd0ff', N4: '#bfe2ff', N5warm: '#ffc27a', N5cold: '#b8ccff',
  N6: '#ffb35a', N10: '#ffd36a', N17: '#ffb35a', N12: null /* 取光源色 */, N18: null,
});
/** 奇观强度：第 1–4 圈；未播放（编辑、停住）按第 1 圈。只有排第一的奇观在第 3 圈到 1，其余封顶 SECOND_CAP */
export const WONDER_LAP_LEVEL = Object.freeze([0.5, 0.8, 1.0, 0.5]);
export const WONDER_SECOND_CAP = 0.8;
export const AURORA_UNDER_EVE = 0.5;     // 平安夜在场时极光降到 0.5，只留青色
export const BUDGET = Object.freeze({
  fxCallsC1: 4, fxCallsC2: 4,            // 特效新增绘制调用，合计 ≤ 8（不含 stage 现有的 +6）
  fxLights: 0,                           // 特效不加任何 THREE.Light；点光源固定 4 个（小灯槽），超出的小灯不发光
  hitPools: 3, lampSlots: 4,             // shade.js 的亮池槽 / 灯池槽（已有）
  callsAt36: 230, fpsDesktop: 55,
  evaluateMs: 3,                         // 36 件时一次求值（node，桌面）
});

// ———————————————————————————————— 7 音乐 ————————————————————————————————
/** 每件立件最多一个跟随音，按这个优先级取（§2.5） */
export const FOLLOW_PRIORITY = Object.freeze(['N17', 'N5', 'N12', 'N6']);
export const FOLLOW_SHIFT_BEATS = 1.5;   // 跟随音那一拍被占了，挪到 1.5 拍后
export const DECOR_MAX = 3;              // 装饰发声池同时最多 3 个（手机上比伴奏先让位）
export const MODE_HYSTERESIS = 0.03;     // 雪与草（含花）覆盖率差超过 3% 才换调式，只在圈界换

// ———————————————————————————————— 8 外观与链接扩展 ————————————————————————————————
export const LOOK_STYLES = Object.freeze(['walnut', 'ebony', 'peacock']);   // 3 位，0 = 默认；3..7 留给扩展
export const LOOK_HANDLES = Object.freeze(['doubleRing', 'heart']);         // 3 位，0 = 默认
// [fb·p3] 背景 6 种（参考图：户外雪夜小镇 / 毛毡圣诞桌）。链接里 2 位：0–2 直接写，3 = 扩展位、后面再跟 2 位（3 + v，最多到 6）。
//   老链接只有 0（暖光）/ 1（原「深蓝」：现在是同一色系的「星夜雪原」），逐字节不变。下标就是链接里的值，界面顺序另排（v2.html）
export const LOOK_BGS = Object.freeze(['warm', 'snowfield', 'town', 'table', 'window', 'studio']);
export const LOOK_DEFAULT = Object.freeze({ style: 0, handle: 0, bg: 0 });
export const STYLE_METAL = Object.freeze({ walnut: 'brass', ebony: 'redGold', peacock: 'gold' });
/** 金属参数表（初值，F 定稿后回写）：主色 / 暗部色 / 粗糙度 / 暗部粗糙度 / 环境反射强度 */
export const METALS = Object.freeze({
  brass:   { color: '#e8b65a', dark: '#8a6428', rough: 0.26, roughDark: 0.45, env: 2.4 },
  redGold: { color: '#f0a878', dark: '#8c4a30', rough: 0.24, roughDark: 0.42, env: 2.4 },
  gold:    { color: '#f0c46a', dark: '#9a7030', rough: 0.24, roughDark: 0.42, env: 2.4 },
});
/** 第三版编码头部 4 位保留位：最高位 = 有扩展；次高位 = 有立件大小（[resize·r12]）；其余 2 位必须为 0，否则 UNKNOWN_VERSION */
export const HDR_FLAG_EXT = 0b1000;
export const HDR_FLAG_SIZE = 0b0100;   // [resize·r12] 立件大小块（见 codec3.js 文件头）；全是 1× 的盒子不写，链接逐字节不变
export const HDR_FLAG_EXT2 = 0b0010;   // [fb·F1] 第二扩展块（朝向、图章；见 codec3.js 文件头）；全是默认值不写，链接逐字节不变
export const HDR_FLAG_KNOWN = 0b1110;   // 最低位仍保留：非 0 → UNKNOWN_VERSION
/**
 * [resize·r12] 立件大小（只是外观：不进求值、不进编曲、不进人格判定）。
 *   整体 s ∈ [0.6, 1.8]；宽 w、高 h 在整体之上再乘，各 ∈ [0.6, 1.6]。一档 0.04，每项 5 位档号（值 = min + 档号 × 0.04，1× = 档 10）。
 *   立件组的缩放 = 罩内净空缩放 fitScale ×（s·w, s·h, s·w）；滋长（小松 ×1.25）在组里面的子件上，三者相乘。
 */
export const PROP_SIZE = Object.freeze({ step: 0.04, bits: 5, s: Object.freeze([0.6, 1.8]), w: Object.freeze([0.6, 1.6]), h: Object.freeze([0.6, 1.6]) });
/** 扩展块（紧跟立件位之后、补齐整字节之前）：4 位字段掩码 + 各字段 */
// [persona] 12-02 追加 PERSONA（0b0010）：分享时盖上的人格戳 = 判定版本 3 位 + 型号 5 位（types.json 的下标）。以后调门槛，已送出的盒子显示的型不变。
// [melody] 12-02 追加 SONG（0b0001，掩码最后一位）：歌号 4 位（1..15，0 = INVALID_BOX；> SONG_KNOWN = UNKNOWN_VERSION）+ 编曲规则版本 3 位（1..7，0 = INVALID_BOX）+ 续位 1 位（现在必须是 0，非 0 = UNKNOWN_VERSION；留给以后再接一个掩码）。见 docs/m2-contract-changes/E-melody-link.md
export const EXT_FIELD = Object.freeze({ LOOK: 0b1000, LETTER: 0b0100, PERSONA: 0b0010, SONG: 0b0001 });
export const EXT_FIELD_KNOWN = 0b1111;
export const EXT_BITS = Object.freeze({ mask: 4, style: 3, handle: 3, bg: 2, bgMore: 2, toLen: 7, textLen: 9, fromLen: 7, personaV: 3, personaType: 5, song: 4, songV: 3, songMore: 1 });
/**
 * [fb·F1] 第二扩展块（头部标志 HDR_FLAG_EXT2，紧跟第一扩展块之后）：4 位字段掩码 + 各字段。docs/反馈五条方案.html 第六节。
 *   FACE（0b1000）朝向 5 位：1..31（0 = 默认朝向，不写；写了 0 → INVALID_BOX）。TA 打开时先看到的那一面 = 拍位 face 那一面（每档 11.25°）。
 *   SEAL（0b0100）图章 2 位：SEAL_STYLES 的下标；是「署名首字」时再跟 2 位：落款里第几个候选字（sigil.js sealChars）。没写 = 老规则（落款猜字，没落款 = 雪花）。
 *   HAND（0b0010）[gift·b5] 亲手痕迹：每件立件 1 位（按链接里立件的顺序），1 = 送的人亲手放的（和起步盒比对：起步盒里没有的同种、同拍、同半径的那件）。
 *     至少一位是 1 才写（一件都不是 = 不写；写了却全 0 → INVALID_BOX）；没写 = 老链接 / 不知道（收礼端不区分）。docs/编辑交互改版方案.html 2.2 节。
 *   最低位保留：非 0 → UNKNOWN_VERSION；掩码 0 → INVALID_BOX。
 */
export const EXT2_FIELD = Object.freeze({ FACE: 0b1000, SEAL: 0b0100, HAND: 0b0010 });   // [gift·b5] HAND
export const EXT2_FIELD_KNOWN = 0b1110;
export const EXT2_BITS = Object.freeze({ mask: 4, face: 5, sealStyle: 2, sealIdx: 2 });
export const FACE_STEPS = 32;
/** [fb·F1] 火漆图章：星星（新封的默认）/ 松枝 / 雪花 / 署名首字。下标即链接里的值，只许往后追加（2 位：已满） */
export const SEAL_STYLES = Object.freeze(['star', 'pine', 'snow', 'initial']);
export const SEAL_DEFAULT = 'star';
/** [melody] 本页认识的歌（1..SONG_KNOWN：平安夜、铃儿响叮当、我们祝你圣诞快乐、糖梅仙子之舞、钟声颂、绿袖子）；编曲规则版本（写进链接，现在 = 1） */
export const SONG_KNOWN = 6;
export const SONG_ARR_V = 1;

// ———————————————————————————————— 9 壳：事件总线名、存储键 ————————————————————————————————
export const BUS = Object.freeze({
  EDIT_BEGIN: 'edit:begin',     // { source: 'brush'|'prop'|'undo'|'clear'|'demo' }
  EDIT_END: 'edit:end',         // {}（松手；紧接着会有 react:result）
  RESULT: 'react:result',       // { result, diff, prev, cause }  cause ∈ RESULT_CAUSE
  MUSIC: 'music:event',         // music.onEvent 的原样转发（prop/seg/lap/end/wind/stream/tick）
  LAP: 'song:lap',              // { lap: 0..laps−1, laps, stage, when }；stage = 这一圈用的是四圈里哪一圈的织体（0..3；拧满 = lap，拧 2 圈 = 0、2 …，轻拧 = 0），画面的光照 / 奇观强度按它
  SONG_START: 'song:start',     // { laps: 1..4 }（拧几圈唱几圈：2 咔一圈，点钥匙 / 播放键 = 拧满 4 圈）
  SONG_END: 'song:end',         // { when }
  PROP_ADD: 'prop:add',         // { id, kind }
  PROP_REMOVE: 'prop:remove',   // { id, kind }
  HOLD: 'prop:hold',            // { kind, x, z, step, rq, band } | null（拿着立件悬停）
  BRUSH_HOVER: 'brush:hover',   // { x, z, r, tool } | null
  TAP_PROP: 'tap:prop',         // { id }
  TAP_DOME: 'tap:dome',         // {}
  SHAKE: 'shake',               // {}
  LOOK: 'look:change',          // { look }
  GIFT_OPEN: 'gift:open',       // { id, content, when }（由 C2 在 prop 事件 open:true 时发）
  FX_IDLE: 'fx:idle',           // {}（首演队列清空）
  GAZE_BEAT: 'gaze:beat',       // 12-02 xB：{ id 唱的雪人, other 对面听的, when 唱的时刻, answer 对面歪帽回应的时刻 }（N19 对望的一问一答；小住客看雪人跟着它转头）
});
export const STORE = Object.freeze({ BOX: 'musicbox.v2.box', SEEN: 'musicbox.v2.seen', DEX: 'musicbox.v2.dex',
  SEAL: 'musicbox.v2.seal', LETTER_DRAFT: 'musicbox.v2.letterDraft' });   // [ritual] 本机封存记录 { code, plain }、没封的信稿（docs/m2-contract-changes/ritual.md）
export const RESULT_VERSION = 1;

// ———————————————————————————————— 类型（JSDoc） ————————————————————————————————
/**
 * @typedef {{ id:number, kind:string, step:number, rq:number, yaw?:number }} BaseProp   step 0..31，rq 0..255 整数
 * @typedef {{ grid:Uint8Array, props:BaseProp[] }} Base   grid = 粗网格底层（codec3 符号，岛外 OUT）
 * @typedef {{ prop:number } | { cells:number[] } | { comp:number }} Ref
 * @typedef {{ from:Ref, to:Ref }} Pair   因 → 果（同拍各闪一下用）
 * @typedef {{ rid:string, key:string, layer:number, anchor:number, cause:number[], cells:number[], pairs:Pair[] }} ReactionInst
 *   key = `${rid}:${anchor}`；anchor = 这条反应「挂」的立件（N1 灯、N2 雪人、N3/N4/N5/N6 植物、N10 礼物、N12 光源、N17 雪人、N18 立件）
 *   cause = 起因立件 id（升序）；cells = 被改写的格（N1 融化的、N2 冻上的，升序；其余为空）
 * @typedef {{ wid:string, key:string, rank:number, anchor:Ref, variant:string|null, members:number[], top:boolean }} WonderInst
 *   key = `${wid}:${p<id>|c<comp>}`
 * @typedef {{ key:string, rid?:string, wid?:string, kind:'far'|'blocked'|'missing', anchor:number, other:Ref|null, gap:number, blocker:number|null, missing:string|null, need?:string }} NearMiss
 *   missing：节日树 'water' | 'lit'（12-01 H8：'grown' 改为 'water'——融水不算）；极光 'size' | 'light'；平安夜 'gift' | 'star'（12-02 R7）。
 *   need（极光缺 size）：'snowman' = 这片水还有没冻的，再放一个雪人；'water' = 整片水都冻了还不够，池子要再大
 *   need（平安夜缺 star，12-02 R7）：'hang' = 星星就在树旁边、只是没挂上树顶（other = 那颗星）
 * @typedef {{ kind:string, step:number, rq:number, band:number, cell:number, ground:string, terrace:boolean,
 *             attrs:string[], states:string[], light:'warm'|'cold'|null, litBy:number|null, litHop:number,
 *             partner:{ hearth?:number, reflect?:number[], host?:number, crown?:number, gaze?:number, doze?:number, watch?:number, string?:number } }} PropState
 *   partner.host（12-02 xA 起也给灯串、小鸟）= 挂着它的宿主；partner.string（小松）= 缠在它身上的灯串
 *   partner.host（星星，12-02 R6）= 挂着它的小松；partner.crown（小松）= 挂在它树顶的星星（同一棵树上不止一颗时取规范序第一颗）
 * @typedef {{ idx:number, size:number, cells:number[], lit:boolean, litBy:number[], cx:number, cz:number }} IceComp
 * @typedef {{ id:number, content:string, from:Ref|{ ground:string } }} GiftInfo
 * @typedef {{ version:number, derived:Uint8Array, warm:Uint8Array, ground:Uint8Array, terrace:Uint8Array,
 *             ice:{ label:Int16Array, comps:IceComp[] }, propStates:Object<number,PropState>,
 *             reactions:ReactionInst[], wonders:WonderInst[], top:string|null, near:NearMiss[], gifts:GiftInfo[], bridges:Bridge[] }} Result
 *   partner.gaze / doze / watch（12-02 xB）：对望的另一个雪人 / 小住客靠着睡的灯 / 小住客看着的雪人
 * @typedef {{ bid:'bridge', key:string, kind:'bridge'|'stones', ax:number, az:number, bx:number, bz:number, len:number, span:number,
 *             width:number, step:number, cells:number[], banks:number[], frozen:boolean, terrace:boolean }} Bridge
 *   12-02 xB 小桥：key = `br:<桥中点所在格>`；(ax, az) → (bx, bz) = 两岸桥头（岸上路格的形心），len = 两头距离；span = 水面宽（格）；
 *   width = 桥头路面横向宽（世界单位）；step = 桥中点最近的拍（E 的木声用）；cells = 桥下的水格（升序）；banks = 两岸桥头路格（升序）；
 *   frozen = 桥下的水过半结冰（桥面积雪）；terrace = 两岸都在台地上。数组按 key 的格号升序
 * @typedef {{ initial:boolean, props:{ added:number[], removed:number[] },
 *             reactions:{ added:ReactionInst[], removed:ReactionInst[], kept:string[], grew:{ key:string, cells:number[] }[], shrank:{ key:string, cells:number[] }[] },
 *             cells:{ melt:{ added:number[], removed:number[] }, ice:{ added:number[], removed:number[] }, warm:{ added:number[], removed:number[] } },
 *             states:{ id:number, added:string[], removed:string[] }[], light:{ id:number, from:string|null, to:string|null }[],
 *             wonders:{ added:WonderInst[], removed:WonderInst[], top:{ from:string|null, to:string|null } },
 *             near:{ added:NearMiss[], removed:NearMiss[] }, gifts:{ id:number, from:string|null, to:string|null }[],
 *             bridges:{ added:Bridge[], removed:Bridge[], kept:{ from:string, to:string, bridge:Bridge, changed:boolean }[] } }} Diff
 *   bridges.kept（12-02 xB）：同一座桥（key 相同，或同种、中点挪了不到 2 格——把路刷宽一点不算新桥）；from/to = 旧 / 新 key，changed = 位置或冻没冻变了
 * @typedef {{ style:number, handle:number, bg:number }} Look
 * @typedef {{ to:string, text:string, from:string }} Letter
 */
