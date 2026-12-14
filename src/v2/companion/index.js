// 陪伴角色（12-02 用户新四条之二；12-03 用户换角色）：一只雪地松鼠（虾夷松鼠的冬毛，「魔王松鼠」）住在底座台面的左前方，一直陪着你。
// 设计：docs/陪伴与封存仪式设计.html §A；接口：docs/m2-contract-changes/ritual.md（§4c 换角色，§4d 精装 + 动作重做）。
//
//   用户原话：「转的播放的时候它就是自然的，跟着八音盒转的速度停或者跳跃，不动的时候就有些随机的动作」。
//   不再摇手轮（手轮删了）：盒子转，它就跟着岛的前景往右蹦（岛的前景在画面里从左往右走），蹦几下坐起来看看，再掉头蹦回来。
//
//   放歌：每一跳都落在拍上 —— 跳的进度 = 歌的拍位置（music.pos）的小数部分，跳多高 = 此刻的转速（music.rate）÷ 这首歌的巡航转速：
//         曲子快它蹦得快，渐慢时一跳比一跳低、慢，转速掉到一半以下就不再起跳、坐起来；停住时正好停（拍位置不走，跳也不走）。
//         节奏（按拍决定，同一个拍位置永远同一个决定）：连跳 2–4 下 → 坐 2–4 拍（坐起来、看岛 / 看你）→ 到头就掉头（原地一个转身跳）。
//         第 3 圈（高潮）：每一跳高 1.5 倍，每小节最后一拍一个大跳 + 尾巴往前甩一圈；进第 3 圈那一刻尾巴蓬一下。
//         活动范围只在台面左前方一小段弧（方位 −0.28 … −0.04；钥匙在 +1.09，默认机位在 +0.32），不挡钥匙、不挡岛的正面。
//   平时（做 / 收，没在放）：坐着，大多看着你；隔 3–9 秒（随机）做一件小事，不连着重复同一件：
//         东张西望、洗脸、捡起一颗松果捧着转着啃、甩尾巴、挠耳簇、把尾巴卷到身上打盹、歪头看你、看岛上的一样东西、偶尔一小跳换个位置（总往家的方向回）。
//   拧钥匙：站高、看钥匙、两只爪子抬到胸前（等不及）。放完：坐直、两爪合在胸前、朝你鞠一躬（'rest'）；中途停：歪头看你（'shrug'）。
//   收礼：朝收礼人挥手、鞠躬（'greet'）；封存仪式：钥匙合上时郑重鞠一躬（'bow'，ritual 调）。
//
// [sq3] 第三版（模型见 squirrel.js 头注；用户：「动态动作也要自然，比如毛，比如爪子，比如形体」）：
//   形体：所有姿态参数都是二阶弹簧（rig.js，固定子步长 1/240 s：30 帧 / 60 帧结果一样）。
//         一跳 = 蹲（四脚着地、压扁）→ 蹬（身子拉长、后脚跟先抬、脚尖最后离地）→ 空中身子放平拉长、前爪往前够、后腿往后蹬直、尾巴往后上拖成 S
//              → 前爪先着地（身子前倾往下扎）→ 后脚落地踩平 → 落地压扁（体积守恒：y 压、xz 胀）→ 尾巴冲过头再回来。跳高 0.11（坐高的 1/4）。
//         平时呼吸（胸腹的形变目标，不是整体缩放）、隔几秒换一下重心。
//   爪子：两段 IK（上臂到爪尖一根连续的蒙皮管）：捧松果（两爪夹住、一档一档地转，转的时候一只爪子松开换位）、洗脸（左右交替往下抹）、
//         收在胸前、起跳时往前伸、落地先着地；后脚支点在脚尖（蹬地脚跟先抬，脚尖不滑；坐着脚不动）。
//   毛：尾巴 = 6 个关节的弹簧链（每个关节记「绝对角」：身子一动它慢半拍），弯曲连续地分布在整条脊线上 —— 没有关节折角；
//       平时轻摆 + 很偶尔自己甩一下；耳 + 耳簇是弹簧（落地、吓一跳时抖）。
//   活的小细节：眨眼（着色器里压扁，偶尔连眨）、头一顿一顿地转（快转 + 停一下）、抽鼻子（鼻头往后缩一下）、啃的时候嚼（头的形变目标）。
//   不穿罩子：每帧（弹簧推完、蒙皮之后）量撑点离罩面（lab/dome.js 的真实轮廓）多远，贴近了整只往外让（≤ 0.4）—— 弹簧冲过头也算在里面。
//   成本：3 个网格（3 次绘制 + 3 次投影）；CPU 蒙皮只算 limbs（尾巴 + 爪 + 脚 + 松果，回索引后几千个顶点）。
//   companion.cue 只在「演一段」时非空 → 壳满帧；平时的随机小动作不占满帧（歇着时 30 帧照样演）。
import { buildSquirrel, HIP, TAIL_J, useSquirrelGeo } from './squirrel.js';
import { decodeBake } from './bake.js';   // [p24·加载] 离线烘焙的松鼠几何
import { loadN4D } from './sculpt.js';
import { attachShell } from './shell.js';   // [sq4·2w] 多层壳毛   // [sq4]
import { Spring, Springs, ik2 } from './rig.js';

const TAU = Math.PI * 2;
// 摆位：方位 az（盒子坐标，方向 = (sin, 0, cos)）、半径、缩放
//   az = 家（平时的小跳总往这儿回）；arc = 放歌时能蹦到的范围；step = 一跳的方位角
// [sq4·2w] 用户 12-04：松鼠再小点 → 电脑 3.9 → 3.3（−15%）、手机 4.37 → 4.0（手机本来就只有 ~54 像素，少缩一点）
// [fb·12-06] 松鼠搬进罩子：成了「生灵」里的一件立件（main.js 的 squirrel，最多一只）。不再坐在底座台面上：
//   attach(g) = 挂到那件立件的组下（拖、拿走、调大小、点选都走立件那一套），detach() = 停到岛下 60（照样在场景里：首帧一起编，程序数不变）。
//   跳的「方位」az 改成立件本地 x 方向上的一小段来回（±arc · TR），朝向 be 相对立件本地 +x（π/2 = 立件正面，摆下时正面朝镜头）。
export const COMPANION = Object.freeze({ az: 0, arc: [-0.12, 0.12], step: 0.06, TR: 2.4, scale: 1.6 });   // TR：az 1 rad ≈ 立件本地 2.4 单位（来回 ±0.29）
const H_HOP = 0.11, H_JOY = 0.15, H_BIG = 0.22;   // [sq3] 跳高（建模单位；坐高 ≈ 0.45）
const SIT_R = 0.1, SIT_L = Math.PI - 0.1;       // 坐着的朝向（相对切向：0 = 朝右沿台面，π/2 = 正对外面）
const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** 转身走哪条路：到 to（可加减 2π）的那条，中点背朝你（sin < 0，尾巴从外侧扫过、不扫进罩子）；小角度直接转 */
function via(from, to) {
  let best = null;
  for (let k = -2; k <= 2; k++) {
    const c = to + TAU * k, d = c - from;
    if (Math.abs(d) >= TAU - 1e-3) continue;
    if (Math.abs(d) > 0.7 && Math.sin(from + d / 2) > 0.05) continue;
    if (best == null || Math.abs(d) < Math.abs(best - from)) best = c;
  }
  return best == null ? to : best;
}

// [sq4] N4D 雕刻件（public/companion/squirrel-n4d.bin，约 100 KB）：模块一加载就开始下（和场景的其它贴图并行），
//   main.js 在 createCompanion 之前 await preloadCompanion() → 首帧就是新松鼠，收礼页不会先出旧的再换（没有 pop-in）；下载失败 = 第三版代码松鼠。
//   ?sq=3 强制用第三版（对比 / 拍「之前」用）。
const SQ3 = typeof location !== 'undefined' && new URLSearchParams(location.search).get('sq') === '3';
// [p24·加载] 松鼠几何离线烘焙（bake.js、tools/squirrel-bake.mjs）：先取 public/companion/squirrel-bake-{hi,lo}.bin（构建时烘好的、和现算逐字节相同），
//   文件头的版本 = 本包源码指纹（__SQ_BAKE_VER__，vite.config.js 的 squirrelBake 插件定）才用；取不到 / 版本不符 / 解析出错 → 照旧下 N4D 雕刻件现算。
//   用烘焙数据时不再下 N4D 雕刻件（squirrel-n4d.bin）。?sqbake=0 强制现算（对比用）；?tail=ready（另一条尾巴）、?sq=3 不用烘焙。
//   手机 / 电脑两款几何不同（LOW 减面）：main.js 一开始就按 LOW 调 preloadCompanion(LOW)，只取那一款。
const QS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const BAKE_VER = typeof __SQ_BAKE_VER__ !== 'undefined' ? __SQ_BAKE_VER__ : null;   // eslint-disable-line no-undef
const BAKE_URL = { false: 'companion/squirrel-bake-hi.bin', true: 'companion/squirrel-bake-lo.bin' };
const BAKED = Object.freeze({ baked: true });          // 用烘焙数据时传给 buildSquirrel 的 n4d（只用来判「是 N4D 版」；几何从 squirrelGeo 的缓存取）
let n4dP = null;
let n4dData = null;
function bootNote(s) { if (typeof window !== 'undefined') { const B = (window.__boot = window.__boot || { marks: {} }); B.sqBake = s; } }
function loadBaked(low) {
  if (!BAKE_VER || QS.get('sqbake') === '0' || QS.get('tail') === 'ready') { bootNote(BAKE_VER ? '现算（参数关掉了烘焙）' : '现算（这个包没带烘焙版本）'); return loadN4D(); }
  const t0 = performance.now();
  return fetch(BAKE_URL[!!low]).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then((buf) => {
      const b = decodeBake(buf);
      if ((BAKE_VER !== 'dev' && b.ver !== BAKE_VER) || b.low !== !!low) throw new Error(`版本不符（文件 ${b.ver}，本包 ${BAKE_VER}）`);   // 开发服务（'dev'）：中间件取的时候已按此刻源码重烘过
      useSquirrelGeo(BAKED, !!low, b.data);
      bootNote(`烘焙（${(buf.byteLength / 1024).toFixed(0)} KB 解开，${Math.round(performance.now() - t0)} ms）`);
      return BAKED;
    })
    .catch((e) => { console.info('[companion] 松鼠烘焙文件用不了，改为现算：', e.message); bootNote('现算（烘焙文件用不了：' + e.message + '）'); return loadN4D(); });
}
/** 开始取（同一页只取一次）。low = 手机档（main.js 的 LOW）：第一次调用时定下取哪一款 */
export function preloadCompanion(low = false) {
  if (!n4dP) n4dP = SQ3 || typeof fetch === 'undefined' ? Promise.resolve(null) : loadBaked(low);
  return n4dP.then((d) => { n4dData = d; return d; });
}
let shapeTpl = null;
/**
 * [fb·12-06] 立件「小松鼠」的静态外形：放置虚影、预热、量「放不放得下」用（真正会动的那只由 attach 挂上去）。
 * 一份模板，克隆共享几何和材质（同一套程序）。要在 preloadCompanion() 之后调（不然是第三版代码松鼠）。
 */
export function squirrelShape(THREE, low) {
  if (!shapeTpl) { const sq = buildSquirrel({ low, n4d: n4dData }); sq.root.scale.setScalar(COMPANION.scale); shapeTpl = sq.root; }
  const g = new THREE.Group();
  const c = shapeTpl.clone(true); c.rotation.y = Math.PI / 2 - 0.1;   // 和真松鼠坐着的朝向一样（SIT_R）
  c.userData.sqShape = true;
  g.add(c);
  g.userData.height = 1.2;
  return g;
}

export function createCompanion({ THREE, caseRig, base, key, camera, LOW, bus, BUS, music, props, BASE_TOP, renderer = null }) {
  // 开发用：?cmp=方位,半径,缩放（比方案用；不写 = 定稿值）
  const P0 = { ...COMPANION };
  const S = P0.scale;
  const V = () => new THREE.Vector3();
  const sq = buildSquirrel({ low: LOW, n4d: n4dData });   // [sq4]
  const group = new THREE.Group(); group.name = 'companion';
  group.add(sq.root);
  const shell = attachShell(sq, { low: LOW });   // [sq4·2w] 壳层挂在本体网格下（warmup 之前就在场景里：首帧一起编）
  caseRig.add(group);
  let host = null;                                     // [fb·12-06] 挂在哪件立件的组下；null = 停在岛下（看不见，不更新）
  const PARK_Y = -60;
  group.position.set(0, PARK_Y, 0);
  const root = sq.root, P = sq.parts, SU = sq.SU, skin = sq.skin;
  // [sq4·2] 骨架尺寸随模型（第三版 / 第四版不同）：肩、上臂 / 前臂长、后脚支点、爪子收在胸前的位置、脸上的几个点、平时看你时头最多转多少
  const RG = sq.rig, SHOULDER = RG.shoulder, ARM = { L1: RG.L1, L2: RG.L2 }, FEET_PIVOT = RG.feetPivot, FACE_PT = RG.face;
  root.scale.setScalar(S);

  /** 朝向：be = 相对立件本地 +x 的角（0 朝右，π 朝左，π/2 朝立件正面）→ root.rotation.y（立件组本地） */
  const yawOf = (be) => Math.PI / 2 - be;
  let yawDev = 0;   // [sq3] 自测用：整只多转一点（拍和参考同样受光的近景）；平时 0
  // [sq4·2f] 大转身中点面朝罩子（sin be < 0）：先往外（离开玻璃）跳一小步再转，转完回座位。按朝向算、连续，不另记状态；
  //   转身本来就在空中（放歌的转身跳）就叠在那一跳上，坐着原地转（只改朝向）的那种由 turnK 给一个小跳，不是平移
  let turnK = 0;
  function place(a, lift, be) {
    // 转身中点面朝后（sin be < 0）：往前（立件正面那边）让一小步再转，转完回原处（[sq4·2f] 原来是离开玻璃）
    root.position.set((a - P0.az) * P0.TR, lift * S, RG.turnStep * turnK);
    root.rotation.y = yawOf(be) + yawDev;
  }

  // —— 姿态参数：每帧算目标 G，弹簧 C 去追 ——
  //   pitch 臀部前倾（−0.1 坐直 … 1.2 四脚着地 … 1.4 空中放平）、rise 臀部抬高、roll 重心左右、hp / hr 头点 / 歪（看向之外的叠加）、
  //   t1x / t2x / t3x 尾巴根 / 中 / 梢的弯（+ 往前卷；各分给两个关节）、ts 尾巴侧摆（+ 往外）、fluff 尾巴蓬、sq 身子压扁（−）/ 拉长（+）、
  //   fx 后脚跟抬起（绕脚尖）、fz / fy 后脚往后 / 往上（空中蹬直、收脚）、ear 耳朵往后贴（0 竖 … 1 贴）
  const G0 = { pitch: -0.06, rise: 0, roll: 0, hp: 0, hr: 0, t1x: 0, t2x: 0, t3x: 0, ts: 0, fluff: 0, sq: 0, fx: 0, fz: 0, fy: 0, ear: 0 };
  const G = { ...G0 };
  const SP = { pitch: [12, 0.82], rise: [13, 0.85], roll: [5, 0.9], hp: [15, 0.8], hr: [10, 0.75], t1x: [1, 1], t2x: [1, 1], t3x: [1, 1], ts: [1, 1], fluff: [9, 0.6], sq: [28, 0.4], fx: [22, 0.8], fz: [16, 0.85], fy: [16, 0.85], ear: [14, 0.7] };
  const C = new Springs(G0, SP);
  // [sq3] 尾巴链：6 个关节（绝对角：bend 相对 root、side 相对世界朝向）；越往梢越软、越慢 → 甩起来是一条连续的波
  const TB = [12, 10.5, 9, 7.6, 6.4, 5.4].map((w, i) => new Spring(0, w, 0.42 - 0.025 * i));
  const TS = [9, 8, 7, 6, 5.2, 4.5].map((w, i) => new Spring(0, w, 0.45 - 0.03 * i));
  const TUFT = new Spring(0, 24, 0.22);   // 耳 + 耳簇
  const HY = new Spring(0, 18, 0.9), HPt = new Spring(0, 18, 0.9);
  const pawSp = [0, 1].map(() => [0, 1, 2].map(() => new Spring(0, 26, 0.85)));   // 爪子目标（臀部本地 x / y / z 各一个弹簧）
  const EYE = new Spring(1, 40, 1);   // 睁眼量（uSt2.x：1 睁 … 0.3 闭）

  let az = P0.az, be = SIT_R, beG = SIT_R, lift = 0, liftPrev = 0, vPrev = 0;
  let t = 0, blinkT = 2 + Math.random() * 3, blink = 0, blinkLen = 0.14, cue = null, act = null, actWait = 2.5 + Math.random() * 3, eyes = 'open';
  let sacT = 0.5, sacY = 0, sacP = 0, noseT = 2 + Math.random() * 3, noseK = 0, shiftT = 3, shiftR = 0, shiftP = 0, flickT = 8 + Math.random() * 8;
  let landT = -9, landK = 0, wasAir = false, startleK = 0, hPeak = 0, chew = 0, breathPh = 0;
  const recent = [];
  let lookAt = null, lookUntil = 0;   // 临时看某处（世界坐标）
  let lap = -1, laps = 0, lastKey = key.rotation.x, keyMove = 0, wasPlaying = false;
  // 放歌的跳：按拍决定（plan = 这一拍做什么），baseAz / baseBe = 上一拍落定的位置、朝向
  let plan = null, lastB = null, baseAz = az, baseBe = be, dir = 1, hopLeft = 0, sitLeft = 0, cruise = 0, amp = 0, songId = 0, flourish = 0, nutSpin = 0, nutStep = 0;
  const pawL = V(), pawR = V(), _l = V(), _n = V(), _p = V();
  const POLE = [new THREE.Vector3(0.45, -0.55, -0.7), new THREE.Vector3(-0.45, -0.55, -0.7)], PALM = [V(), V()];

  const camW = () => camera.getWorldPosition(V());
  const caseW = (x, y, z) => caseRig.localToWorld(new THREE.Vector3(x, y, z));
  const islandW = () => caseW(0, BASE_TOP + 1.6, 0);
  /** root 本地 → 臀部本地 */
  const rootToHip = (x, y, z, out) => { root.localToWorld(out.set(x, y, z)); return P.hip.worldToLocal(out); };
  /** 颈本地 → 臀部本地（嘴、耳朵这些随头走的点） */
  const neckToHip = (x, y, z, out) => { P.neck.localToWorld(out.set(x, y, z)); return P.hip.worldToLocal(out); };
  /** 头看向世界坐标 w：在 root（水平的）坐标里算转角和俯仰 —— 头的「上」永远朝上，身子趴着、跳着时也不歪（耳簇不往罩子那边倒） */
  function lookYP(w, lim) {
    root.worldToLocal(_l.copy(w)); root.worldToLocal(P.neck.getWorldPosition(_n)); _l.sub(_n);
    return [clamp(Math.atan2(_l.x, _l.z), -lim, lim), clamp(-Math.atan2(_l.y, Math.hypot(_l.x, _l.z)), -0.9, 0.7)];
  }
  const _qh = new THREE.Quaternion(), _qn = new THREE.Quaternion(), _e = new THREE.Euler();

  /** 演一段（ritual / 壳调用）：'greet' 挥手 + 鞠躬、'bow' 郑重鞠躬、'rest' 放完鞠躬、'shrug' 歪头、'startle' 吓一跳、'cheer' 欢呼 */
  const CUES = { greet: 3.2, bow: 2.0, rest: 3.0, shrug: 1.5, startle: 1.0, cheer: 1.6 };
  function play(name) {
    if (!CUES[name]) return;
    cue = { name, t: 0, dur: CUES[name] };
    if (act && act.name !== 'hop') endAct();
    if (name === 'startle') { startleK = 1; TUFT.kick(-14); TB[4].kick(4); TB[5].kick(6); }   // 吓一跳：耳簇一抖、尾巴一炸
  }
  /** 看某处一会儿（世界坐标） */
  function watch(w, sec = 2) { lookAt = w ? w.clone() : null; lookUntil = t + sec; }

  // —— 平时的随机小动作 ——
  const ACTS = { look: [3, 3.0], wash: [2, 2.8], nibble: [2, 5.4], flick: [2, 1.6], scratch: [1.5, 2.0], curl: [1, 5.0], glance: [2.5, 2.0], island: [2, 2.2], hop: [1.6, 1.6] };
  function startAct(force = null) {
    const names = Object.keys(ACTS).filter((n) => !recent.includes(n));
    let sum = 0; for (const n of names) sum += ACTS[n][0];
    let r = Math.random() * sum, name = names[0];
    for (const n of names) { r -= ACTS[n][0]; if (r <= 0) { name = n; break; } }
    if (force && ACTS[force]) name = force;
    recent.push(name); if (recent.length > 2) recent.shift();
    act = { name, t: 0, dur: ACTS[name][1], k: 0 };
    if (name === 'island') { const list = (props.list ? props.list() : []).filter((q) => q.g !== host); const p = list.length ? list[(Math.random() * list.length) | 0] : null; act.w = p ? p.g.getWorldPosition(V()).add(new THREE.Vector3(0, 0.4, 0)) : islandW(); }
    if (name === 'look') act.side = Math.random() < 0.5 ? 1 : -1;
    if (name === 'scratch') act.side = Math.random() < 0.5 ? 1 : -1;
    if (name === 'hop') {
      const home = P0.az, d = home - az;
      let to = Math.abs(d) > 0.04 ? az + Math.sign(d) * Math.min(Math.abs(d), P0.step) : az + (Math.random() < 0.5 ? -1 : 1) * P0.step;
      to = clamp(to, P0.arc[0], P0.arc[1]);
      act.az0 = az; act.az1 = to; act.be0 = be; act.beHop = via(be, to > az ? 0 : Math.PI);
    }
  }
  function endAct() { act = null; actWait = 3 + Math.random() * 6; P.nut.visible = false; }

  // —— 放歌：这一拍做什么（只看拍号 b、此刻的转速比 e、第几圈）——
  function decide(b, e, joy) {
    baseAz = az;   // 从此刻真实的位置起算（上一跳被停住在半路也接得上，不跳位）
    const p = { b, kind: 'sit', az0: baseAz, az1: baseAz, be0: baseBe, be1: baseBe, H: 0 };
    const sitBe = () => (Math.cos(baseBe) >= 0 ? via(baseBe, SIT_R) : via(baseBe, SIT_L));
    if (e < 0.5) { hopLeft = 0; sitLeft = 0; p.be1 = sitBe(); }            // 转慢了（渐慢 / 要停）：不起跳，坐起来
    else if (joy && ((b % 8) + 8) % 8 === 7) { p.kind = 'big'; p.H = H_BIG; p.be1 = Math.cos(baseBe) >= 0 ? via(baseBe, SIT_R) : via(baseBe, SIT_L); }   // 高潮：每小节最后一拍原地大跳
    else if (sitLeft > 0) { sitLeft--; p.be1 = sitBe(); }
    else {
      if (hopLeft <= 0) {
        const lo = baseAz <= P0.arc[0] + 1e-3, hi = baseAz >= P0.arc[1] - 1e-3;
        dir = hi ? -1 : lo ? 1 : hash(b + songId * 13.1) < 0.25 ? -dir : dir;
        hopLeft = 2 + Math.floor(hash(b * 1.7 + 0.5) * 3);
      }
      const travel = via(baseBe, dir > 0 ? 0 : Math.PI);
      if (Math.abs(travel - baseBe) > 0.3) { p.kind = 'turn'; p.be1 = travel; p.H = (joy ? H_JOY : H_HOP) * 0.6; }   // 先原地转身跳
      else {
        const to = clamp(baseAz + dir * P0.step, P0.arc[0], P0.arc[1]);
        if (Math.abs(to - baseAz) < 1e-4) { hopLeft = 0; sitLeft = 2; p.be1 = sitBe(); }
        else {
          p.kind = 'hop'; p.az1 = to; p.be1 = travel; p.H = joy ? H_JOY : H_HOP; hopLeft--;
          if (hopLeft <= 0) sitLeft = 2 + Math.floor(hash(b * 2.3 + 0.7) * 3);
        }
      }
    }
    baseAz = p.az1; baseBe = p.be1;
    return p;
  }

  // —— 总线 ——
  bus.on(BUS.SONG_START, (e) => { laps = (e && e.laps) || 1; lap = -1; cue = null; if (act) endAct(); cruise = 0; plan = null; lastB = null; baseAz = az; baseBe = be; hopLeft = 0; sitLeft = 0; songId++; });
  bus.on(BUS.LAP, (e) => { lap = e.lap; if (lap === 2 && laps >= 3) flourish = 1.2; });
  bus.on('song:over', (e) => { lap = -1; play(e && e.why === 'end' ? 'rest' : 'shrug'); });
  bus.on(BUS.GIFT_OPEN, (e) => { const p = e && props.byId(e.id); if (p) watch(p.g.getWorldPosition(V()).add(new THREE.Vector3(0, 0.6, 0)), 2.2); });
  bus.on(BUS.MUSIC, (e) => { if (e && e.type === 'answer') watch(caseW(0, 9, 0), 2.6); });
  bus.on(BUS.TAP_PROP, (e) => { const p = e && props.byId(e.id); if (p) watch(p.g.getWorldPosition(V()), 1.4); });
  bus.on('touch:land', (e) => { const p = e && props.byId(e.id); if (p && host && p.g === host) watch(camera.position, 1.4); });   // [edit·b3] 刚放下（或挪到新地方）落地后朝镜头看一眼（fx/touch.js 发）

  // 爪子目标的约定（都在臀部本地）：坐着收在胸前；crouch > 0 时往「root 本地的地面点」靠（趴着 / 跳的时候前爪撑地、往前伸）
  const CHEST = (sx) => [sx * RG.chest[0], RG.chest[1] + sx * RG.chestAsym, RG.chest[2]];   // [sq4·2g] 左右高低差一点
  /**
   * [sq3] 一跳的姿态（放歌的每一跳、平时的小跳共用）：k = 空中进度 0..1（< 0 = 还没起跳），pre = 起跳前蹲 0..1，H = 这一跳多高（已乘幅度），kind
   * 写 G、lift；返回前爪在 root 本地的目标（左爪，右爪取 x 镜像）
   *   地上（蹲）：四脚着地，身子前倾 1.15、压扁，后脚跟略起；
   *   蹬（k 0 … 0.15）：脚跟抬到最高（脚尖还在地上）、身子拉长、往前放平；
   *   空中：身子放平（1.35）拉长，前爪往前够、后腿往后蹬直；尾巴往后上拖（弹簧慢半拍 = S 形）；
   *   下落（k > 0.62）：身子往前下扎（1.5），前爪先够到地面；后腿收回来、落地踩平。
   */
  function hopPose(k, pre, H, kind) {
    const air = k >= 0 && k <= 1, big = kind === 'big', turn = kind === 'turn';
    lift = air ? H * 4 * k * (1 - k) : 0;
    if (turn) {   // 原地转身跳：半蹲着蹦一下
      G.pitch = 0.35 + 0.25 * pre + (air ? 0.1 * Math.sin(Math.PI * k) : 0); G.rise = 0.01;
      G.sq = -0.12 * pre + (air ? 0.1 * Math.sin(Math.PI * k) : 0);
      G.fx = 0.25 * pre + (air ? 0.6 * (1 - smooth(k / 0.8)) : 0);
      G.t1x = -G.pitch - 0.1; G.t2x = 0.15; G.t3x = 0.4; G.ear = 0.3;
      return null;
    }
    const pitchAir = big ? 0.95 : 1.36;
    G.pitch = !air ? 1.0 + 0.18 * pre
      : k < 0.18 ? 1.18 + (pitchAir - 1.18) * smooth(k / 0.18)
        : k < 0.6 ? pitchAir : pitchAir + (1.52 - pitchAir) * smooth((k - 0.6) / 0.35);
    G.rise = !air ? -0.006 * pre : 0.0;
    // 压扁 / 拉长（体积守恒在 apply 里）：蹲压扁 → 蹬出去最长 → 空中略收 → 下落前再拉一点（扎向地面）
    G.sq = -0.16 * pre + (air ? 0.2 * smooth(k / 0.08) * (1 - 0.45 * smooth((k - 0.15) / 0.35)) + 0.04 * smooth((k - 0.65) / 0.25) : 0);
    // 后脚：蹲时脚跟略起；蹬出去那一下脚跟抬到最高（脚尖还在地上）、空中往后蹬直、往上收；下落时放平
    const ext = air ? Math.sin(Math.PI * Math.min(1, k * 1.35)) : 0;   // 空中后腿往后蹬直（脚尖朝后），下落前收回来
    G.fx = 0.35 * pre + (air ? 1.15 * (1 - smooth((k - 0.1) / 0.6)) + 0.5 * ext : 0);
    G.fz = -0.11 * ext;
    G.fy = 0.045 * ext;
    // 尾巴（t1x 相对臀部：身子放平多少尾根就往回抬多少 → 尾巴绝对方向往后上拖；梢往上卷）
    // 空中：尾根往回放平（绝对方向朝后、略往上），中段继续往后，梢往上卷 —— 拖在身后的 S
    G.t1x = air ? -G.pitch - 1.15 : -G.pitch - 0.45 + 0.2 * pre; G.t2x = air ? -0.3 : 0.15; G.t3x = air ? 1.15 : 0.5;
    if (big && air) { const f = Math.sin(Math.PI * k); G.t1x = -G.pitch + 0.2 * f; G.t2x = 0.5 * f; G.t3x = 0.6 + 0.3 * f; G.fluff = 0.25; }
    G.ear = air ? 0.35 : 0.1 * pre;   // 空中耳朵略往后贴
    // 头：蹲的时候就抬下巴看前面；下落时略低头看落点
    G.hp = -0.1 * pre + (air ? -0.12 * (1 - k) + 0.12 * smooth((k - 0.6) / 0.4) + RG.hopTuck * Math.sin(Math.PI * k) : 0);   // [sq4·2e] 空中收下巴
    // 前爪（root 本地）：蹲 = 撑在胸下的地上；起跳 = 往前伸；后半程 = 往前下方的地面够（先着地）
    if (!air) return [0.03, 0.012, 0.2];
    if (k < 0.5) return [0.03, 0.03 + 0.06 * smooth(k / 0.3), 0.27];
    return [0.03, -lift + 0.012 + 0.05 * (1 - smooth((k - 0.5) / 0.38)), 0.28];
  }

  function update(dt, now, pos, force = false) {
    if (!host && !force) return;                      // 没摆：不动（CPU 蒙皮也省了）
    t += dt;
    caseRig.updateWorldMatrix(true, false);   // 盒子这一帧刚转过（applySpin）：看向、落点都按这一帧算
    const mu = music();
    const st = mu ? mu.state : 'idle';
    const song = mu && mu.song && !mu.song.aborted ? mu.song : null;
    const playing = !!song && (st === 'playing' || st === 'stopping' || st === 'pausing');
    // 钥匙在动（拧 / 封存时那半圈）而没在放：站起来看钥匙
    const kd = Math.abs(key.rotation.x - lastKey); lastKey = key.rotation.x;
    keyMove = !playing && kd > 1e-4 ? 0.6 : Math.max(0, keyMove - dt);
    const winding = keyMove > 0 || st === 'winding';
    const joy = playing && laps >= 3 && lap === 2;

    // —— 默认目标：坐着（骄傲地挺胸、下巴微抬） ——
    Object.assign(G, G0);
    G.t1x = 0.05 * Math.sin(t * 0.9); G.t2x = 0.04 * Math.sin(t * 1.1 + 0.6); G.t3x = 0.09 * Math.sin(t * 1.3 + 1); G.ts = 0.06 * Math.sin(t * 0.7);   // 尾巴平时轻摆
    G.hp = -0.06;
    let lookW = camW(), lookLim = RG.idleYaw, crouch = 0, groundPaw = null, idleSit = false, nibble = false;
    const paws = (x, y, z) => { pawL.set(x, y, z); pawR.set(-x, y, z); };
    paws(...CHEST(1));
    PALM[0].set(-0.5, -0.3, 1); PALM[1].set(0.5, -0.3, 1);
    eyes = 'open';
    lift = 0;
    let airNow = false;

    if (playing) {
      if (act) endAct();
      // 转速：此刻的拍 / 秒 ÷ 这首歌到现在的最快（巡航）
      const r = mu.rate ? mu.rate(now) : 0;
      cruise = Math.max(cruise, r);
      const e = cruise > 1e-3 ? r / cruise : 0;
      amp += (smooth((e - 0.3) / 0.45) - amp) * (1 - Math.exp(-dt * 5));
      const b = Math.floor(pos), u = pos - b;   // 拍号 = 盒子转到的整拍（第 1 圈起点 ≡ 0 mod 32，所以 b mod 8 就是小节里第几拍）；前奏里盒子已经在转，也跟着跳
      if (lastB == null || b < lastB) { lastB = b - 1; }
      while (lastB < b) { lastB++; plan = decide(lastB, e, joy); }   // 一帧跨过几拍（卡顿）也按顺序决定
      if (!plan) plan = decide(b, 0, false);
      // 跳：起跳在拍的后段、正好落在下一拍上；飞多久 = 0.36 秒（按此刻转速换成拍的比例）
      const p = plan, big = p.kind === 'big';
      const d = clamp((big ? 0.52 : 0.36) * Math.max(r, 0.5), 0.3, big ? 0.9 : 0.75), u0 = 1 - d;
      const hopping = p.kind !== 'sit' && amp > 0.25;   // 转得太慢：这一跳不跳了（停在半路就地坐下）
      if (hopping) {
        const k = u > u0 ? clamp((u - u0) / d, 0, 1) : -1;
        const pre = smooth((u - (u0 - 0.26)) / 0.26) * (k < 0 ? 1 : 1 - smooth(k / 0.15));
        if (k >= 0) { az = p.az0 + (p.az1 - p.az0) * smooth(k); beG = p.be0 + (p.be1 - p.be0) * smooth(Math.min(1, k * 1.25)); airNow = k > 0.02 && k < 0.98; }
        else { az = p.az0; beG = p.be0; }
        groundPaw = hopPose(k, pre, p.H * amp, p.kind);
        crouch = groundPaw ? 1 : 0;
        lookW = null;
      } else {
        if (p.kind === 'sit') { az = p.az1; beG = p.be1; } else beG = via(be, Math.cos(be) >= 0 ? SIT_R : SIT_L);
        // 坐着的拍：每拍点一下头、尾巴尖跟拍点一下；坐的这一段看岛（hash 决定）或看你
        const pulse = Math.sin(Math.PI * u);
        G.hp = -0.04 + 0.07 * pulse * amp; G.t3x = 0.2 * pulse;
        lookW = hash(Math.floor(b / 2) + songId) < 0.5 ? islandW() : camW();
        if (amp < 0.2) lookW = camW();
      }
      if (joy) { eyes = hopping ? 'open' : 'happy'; G.fluff = Math.max(G.fluff, 0.12); }
    } else {
      if (wasPlaying) { plan = null; lastB = null; }
      if (winding) {
        G.pitch = -0.16; G.rise = 0.02;
        paws(0.036, 0.15, 0.125);
        lookW = key.getWorldPosition(V()); lookLim = 1.3;
        G.t1x = 0.1 + 0.05 * Math.sin(t * 9); G.fluff = 0.08;
        beG = via(be, SIT_R);
        if (act) endAct();
      } else if (!cue) {
        // 平时：坐着，隔一会儿做一件小事
        if (!act) { actWait -= dt; if (actWait <= 0) startAct(); }
        if (!act) { beG = via(be, Math.cos(be) >= 0 || Math.abs(az - P0.az) < 0.05 ? SIT_R : SIT_L); idleSit = true; }
      }
    }
    if (wasPlaying && !playing) { beG = via(be, SIT_R); }
    wasPlaying = playing;

    // —— 平时的一件小事 ——
    if (act && !playing) {
      act.t += dt;
      const a = act, u = a.t / a.dur, env = Math.sin(Math.PI * Math.min(1, u)), in_ = smooth(a.t / 0.35) * smooth((a.dur - a.t) / 0.35);
      switch (a.name) {
        case 'look': {     // 坐高、往一边看 → 另一边 → 回来看你（头一顿一顿地转：头的弹簧快、目标跳着换）
          G.pitch = -0.16; G.rise = 0.015; G.hp = -0.1;
          const k = a.t < 0.9 ? 0 : a.t < 1.9 ? 1 : 2;
          lookW = k === 0 ? group.localToWorld(V().set(a.side * 3, 0.8, 1.6)) : k === 1 ? group.localToWorld(V().set(-a.side * 3.5, 1.4, 2.6)) : camW();   // [fb·12-06] 往立件左右两边看（原来是沿台面看）
          break;
        }
        case 'wash': {     // 两爪在脸前左右交替一下一下往下抹（从眼角抹到嘴边），闭眼，头跟着点、略歪
          const w = 11, ph = a.t * w;
          const sL = Math.sin(ph), sR = Math.sin(ph + Math.PI);
          const m = neckToHip(...FACE_PT.wash, _p);
          // 每只爪：下抹（sin 从 1 → −1）时贴着脸、抬回去（−1 → 1）时离开一点
          const stroke = (s, c) => [0.026 * s, -0.006 * Math.max(0, -c)];
          const [yL, zL] = stroke(sL, Math.cos(ph)), [yR, zR] = stroke(sR, Math.cos(ph + Math.PI));
          pawL.set(m.x + 0.024, m.y + 0.006 + yL, m.z - 0.014 + zL).lerp(_l.set(...CHEST(1)), 1 - in_);
          pawR.set(m.x - 0.024, m.y + 0.006 + yR, m.z - 0.014 + zR).lerp(_l.set(...CHEST(-1)), 1 - in_);
          PALM[0].set(-1, 0.4, 0.3); PALM[1].set(1, 0.4, 0.3);
          G.hp = 0.42 * env + 0.06 * Math.sin(ph * 2); G.hr = 0.1 * Math.sin(ph * 0.5) * env; eyes = in_ > 0.5 ? 'shut' : 'open'; lookW = null; G.pitch = 0.1 * env;
          break;
        }
        case 'nibble': {   // 弯腰捡起松果 → 两爪捧到嘴边，一档一档地转着啃（转的时候一只爪子松开换位；头一点一点、嚼、鼻子一直抽）→ 放回去
          const down = a.t < 0.65 || a.t > a.dur - 0.6;
          nibble = !down;
          if (down) { G.pitch = 0.75; groundPaw = [0.022, 0.012, 0.19]; crouch = 1; lookW = null; G.hp = 0.4; G.sq = -0.04; }
          else {
            G.pitch = -0.02; lookW = null;
            G.hp = 0.22 + 0.04 * Math.max(0, Math.sin(a.t * 15));
            eyes = Math.sin(a.t * 1.3) > 0.75 ? 'happy' : 'open';
          }
          P.nut.visible = a.t > 0.55 && a.t < a.dur - 0.5;
          break;
        }
        case 'flick': {    // 尾巴甩几下（往外侧）、蓬起来：给尾巴链冲量，弹簧自己甩回来（一条波从根传到梢）
          const kk = [0.05, 0.5, 0.95];
          for (const tk of kk) if (a.t - dt < tk && a.t >= tk) { TB[1].kick(2.5); TB[3].kick(3.5); TB[5].kick(5); TS[4].kick(2.5); }
          G.fluff = 0.2 * env; G.ts = 0.15 * env;
          break;
        }
        case 'scratch': {  // 一只爪子举到耳簇根挠（快速小幅）、歪头、眯眼
          const s = a.side, q = 0.009 * Math.sin(a.t * 32);
          const ear = neckToHip(s * FACE_PT.scratch[0], FACE_PT.scratch[1], FACE_PT.scratch[2], _p);   // 腮后、耳根下（头往这边歪着凑过来）
          const tgt = _l.set(ear.x + s * 0.01 + q, ear.y + q * 0.6, ear.z + 0.012);
          if (s > 0) { pawL.lerp(tgt, in_); PALM[0].set(-0.5, 0.6, 0.2); } else { pawR.lerp(tgt, in_); PALM[1].set(0.5, 0.6, 0.2); }
          G.hr = s * 0.45 * env; G.hp = 0.15 * env; G.roll = s * 0.05 * env; eyes = env > 0.4 ? 'happy' : 'open'; lookW = null;
          if (Math.sin(a.t * 32) > 0.95) TUFT.kick(-1.2);
          break;
        }
        case 'curl': {     // 尾巴往前卷、搭到背上（梢到头后面）、缩一缩，打个盹
          G.t1x = 0.2 * env; G.t2x = 0.28 * env; G.t3x = 0.5 * env; G.ts = 0.95 * env; G.fluff = 0.12 * env; G.rise = -0.012 * env; G.pitch = 0.12 * env; G.sq = -0.05 * env;
          if (a.t > 1.3 && a.t < a.dur - 1.0) eyes = 'shut';
          G.hp = 0.2 * env; G.ear = 0.25 * env; lookW = null;
          break;
        }
        case 'glance': G.hr = 0.3 * env; lookW = camW(); lookLim = 1.4; break;   // 歪头看你
        case 'island': lookW = a.w; G.pitch = -0.1; break;
        case 'hop': {      // 换个位置：转向 → 一小跳 → 转回来坐
          const T0 = 0.48, FL = 0.42;
          if (a.t < T0) { beG = a.beHop; const pre = smooth((a.t - 0.14) / (T0 - 0.14)); groundPaw = hopPose(-1, pre, 0, 'hop'); crouch = smooth(a.t / 0.25); lookW = null; }
          else if (a.t < T0 + FL) {
            const k = (a.t - T0) / FL;
            az = a.az0 + (a.az1 - a.az0) * smooth(k); beG = a.beHop;
            groundPaw = hopPose(k, 0, H_HOP * 0.85, 'hop'); crouch = 1; lookW = null; airNow = k > 0.02 && k < 0.98;
          } else { az = a.az1; beG = via(be, SIT_R); }
          break;
        }
        default: break;
      }
      if (a.t >= a.dur) endAct();
    }

    // —— 一段一段的动作（cue）盖在上面 ——
    if (cue) {
      cue.t += dt;
      const u = cue.t / cue.dur, k = Math.sin(Math.PI * Math.min(1, u));
      if (!playing) beG = via(be, SIT_R);
      switch (cue.name) {
        case 'rest': {    // 放完：坐直、两爪合起、朝你鞠一躬
          if (cue.t < 0.8) { G.pitch = -0.14; eyes = 'open'; }
          else { const b = Math.sin(Math.PI * Math.min(1, (cue.t - 0.8) / 1.7)); G.pitch = -0.1 + 0.7 * b; G.hp = 0.6 * b; eyes = b > 0.4 ? 'happy' : 'open'; G.t3x = 0.3 * b; if (b > 0.3) lookW = null; }
          paws(0.016, 0.118, 0.118);
          break;
        }
        case 'bow': { const b = Math.sin(Math.PI * Math.min(1, u)); G.pitch = -0.1 + 0.75 * b; G.hp = 0.65 * b; if (b > 0.3) lookW = null; paws(0.016, 0.115, 0.118); eyes = b > 0.4 ? 'shut' : 'open'; G.t1x = 0.2 * b; G.ear = 0.2 * b; break; }
        case 'greet': {   // 一只爪子挥 3 下 → 鞠躬
          if (cue.t < 1.9) { G.pitch = -0.16; G.rise = 0.02; const w = smooth(cue.t / 0.3); pawL.lerp(_l.set(0.085 + 0.03 * Math.sin(cue.t * 11), 0.26, 0.09), w); PALM[0].set(0.2, 0.2, 1); eyes = 'happy'; G.hr = 0.12 * Math.sin(cue.t * 5.5); G.t3x = 0.25 * Math.sin(cue.t * 5.5); }
          else { const b = Math.sin(Math.PI * Math.min(1, (cue.t - 1.9) / 1.3)); G.pitch = -0.1 + 0.65 * b; G.hp = 0.6 * b; if (b > 0.3) lookW = null; }
          break;
        }
        case 'shrug': G.hr = 0.3 * k; paws(0.05 + 0.035 * k, 0.11 + 0.02 * k, 0.12); PALM[0].set(-0.2, 0.6, 1); PALM[1].set(0.2, 0.6, 1); break;
        case 'startle': { lift = Math.max(lift, 0.1 * Math.sin(Math.PI * Math.min(1, u * 2.2))); airNow = u < 0.45; G.pitch = -0.2; G.fluff = 0.35 * k; G.t1x = 0.25 * k; G.sq = 0.1 * Math.sin(Math.PI * Math.min(1, u * 2.2)); G.ear = 0.5 * k; eyes = 'open'; break; }
        case 'cheer': {
          if (!playing) { lift = Math.max(lift, 0.09 * Math.max(0, Math.sin(cue.t * 7.8)) * (1 - u)); airNow = lift > 0.002; paws(0.055, 0.21, 0.12); G.pitch = -0.15; eyes = 'happy'; }
          G.fluff = Math.max(G.fluff, 0.2 * k); G.t1x += 0.3 * k * Math.sin(cue.t * 8);
          break;
        }
        default: break;
      }
      if (cue.t >= cue.dur) cue = null;
    }
    // 进第 3 圈：尾巴往前甩一大圈、蓬一下（盖在跳上）
    if (flourish > 0) { flourish = Math.max(0, flourish - dt); const f = Math.sin(Math.PI * (1 - flourish / 1.2)); G.t1x += 0.7 * f; G.t3x += 0.6 * f; G.fluff = Math.max(G.fluff, 0.3 * f); G.ts = Math.max(G.ts, 0.2 * f); }
    if (lookAt && t < lookUntil) { lookW = lookAt; lookLim = 1.3; }

    // —— 活的小细节 ——
    // 换重心：平时坐着隔 3–7 秒左右歪一点、前后靠一点（弹簧慢慢过去）
    shiftT -= dt;
    if (shiftT <= 0) { shiftT = 3 + Math.random() * 4; shiftR = (Math.random() - 0.5) * 0.08; shiftP = (Math.random() - 0.5) * 0.06; }
    if (idleSit) { G.roll += shiftR; G.pitch += shiftP; }
    // 很偶尔自己甩一下尾巴（冲量从梢给：一条波往回传）
    if (idleSit) { flickT -= dt; if (flickT <= 0) { flickT = 7 + Math.random() * 9; TB[5].kick(2.5 + Math.random() * 2); TB[3].kick(1.2); TS[5].kick((Math.random() < 0.5 ? 1 : 0.4) * 1.5); } }
    // 抽鼻子：隔 1.5–5 秒一下（0.25 秒的小抖）；啃的时候一直抽
    noseT -= dt;
    if (noseT <= 0) { noseT = 1.5 + Math.random() * 3.5; noseK = 0.25; }
    noseK = Math.max(0, noseK - dt);
    // 头一顿一顿的：平时隔 0.35–1.2 秒换一个小偏移（快转过去、停住）
    sacT -= dt;
    if (sacT <= 0) { sacT = 0.35 + Math.random() * 0.85; const k = idleSit || (!playing && !act) ? 1 : 0.4; sacY = (Math.random() - 0.5) * 0.24 * k; sacP = (Math.random() - 0.5) * 0.1 * k; }
    // 呼吸（形变目标：胸腹往外鼓）；打盹时慢一点
    breathPh += dt * TAU * (eyes === 'shut' && act && act.name === 'curl' ? 0.45 : 0.75);

    // —— 眨眼 ——
    blinkT -= dt;
    if (blinkT <= 0) { blink = blinkLen = 0.14; blinkT = 1.8 + Math.random() * 4.2 + (Math.random() < 0.15 ? -1.4 : 0); }   // 偶尔连眨两下
    let eyeTarget = eyes === 'open' ? 1 : 0.28;
    if (blink > 0) { blink -= dt; if (eyes === 'open') eyeTarget = 1 - 0.75 * Math.sin(Math.PI * clamp(1 - blink / blinkLen, 0, 1)); }

    // —— 落地：这一帧从空中落回地面 → 压扁一下、耳簇抖 ——
    if (airNow) hPeak = Math.max(hPeak, lift);
    if (wasAir && !airNow) { landT = t; landK = clamp(hPeak / H_HOP, 0.3, 1.8); hPeak = 0; TUFT.kick(-7 * landK); }
    wasAir = airNow;
    const tl = t - landT;
    if (tl < 0.4) { G.sq += -0.15 * landK * Math.exp(-Math.pow(tl / 0.055, 2)); G.pitch += 0.08 * landK * Math.exp(-Math.pow(tl / 0.08, 2)); }
    if (startleK > 0) startleK = Math.max(0, startleK - dt * 2);

    // —— 弹簧 → 写变换 ——
    C.step(G, dt);
    const cP = C.get('pitch'), sqv = clamp(C.get('sq'), -0.3, 0.3);
    be += (beG - be) * (1 - Math.exp(-dt * (playing ? 16 : 7)));
    turnK = smooth((-Math.sin(be) - 0.15) / 0.55);   // [sq4·2f] 面朝玻璃的程度 0..1
    if (RG.turnHop && !airNow) lift = Math.max(lift, RG.turnHop * turnK);
    place(az, lift, be);
    // 身子：压扁 / 拉长（体积守恒：y 拉长时 x、z 收）；颈、肩跟着挪
    const sy = 1 + sqv, sxz = 1 / Math.sqrt(sy);
    P.hip.position.set(0, HIP.y + C.get('rise'), HIP.z);
    P.hip.rotation.set(cP, 0, C.get('roll'), 'YXZ');
    P.body.scale.set(sxz, sy, sxz);
    P.body.morphTargetInfluences[0] = 0.5 + 0.5 * Math.sin(breathPh) * (airNow ? 0 : 1);
    P.neck.position.set(0, sq.neck0.y * sy, sq.neck0.z * sxz);   // [sq4] 颈的位置随模型（N4D 头的支点和第三版不同）
    for (const [a, sx] of [[P.armL, 1], [P.armR, -1]]) a.position.set(sx * SHOULDER.x * sxz, SHOULDER.y * sy, SHOULDER.z * sxz);
    // 后脚：支点在脚尖；脚跟抬起（fx）、空中往后（fz）往上（fy）
    P.feet.position.set(0, C.get('fy'), FEET_PIVOT + C.get('fz'));
    P.feet.rotation.set(C.get('fx'), 0, 0);
    // 尾巴链：6 个关节的绝对角；目标 = 臀部前倾 + 各段的弯（t1x/t2x/t3x 各分两个关节）；起跳 / 落地给冲量（身子速度突变 → 尾巴慢半拍）
    const v = dt > 1e-4 ? (lift - liftPrev) / dt : 0, dv = clamp(v - vPrev, -2, 2);
    liftPrev = lift; vPrev = v;
    if (Math.abs(dv) > 0.05) { for (let j = 0; j < TAIL_J; j++) TB[j].kick(-(1.6 + 0.9 * j) * dv); TUFT.kick(-5 * dv); }
    const yawRoot = root.rotation.y, out = Math.cos(be) >= 0 ? 1 : -1;   // 朝右时身体 −x 是罩子外侧
    const inc = [G.t1x, G.t1x, G.t2x, G.t2x, G.t3x, G.t3x].map((x) => x * 0.5);
    let aPrev = cP, sPrev = yawRoot, bendAcc = cP;
    for (let j = 0; j < TAIL_J; j++) {
      bendAcc += inc[j];
      const A = TB[j].step(bendAcc, dt);
      const Sd = TS[j].step(yawRoot + out * G.ts * (j + 1) * 0.25, dt);
      tBend[j] = clamp(A - aPrev, -1.6, 1.6);
      let side = Sd - sPrev; side = Math.atan2(Math.sin(side), Math.cos(side));
      tSide[j] = -out * clamp(side * out, -RG.tailSideIn, 0.28);   // [sq4·2d] 往罩子那边的上限随模型   // 侧摆：往外（朝右时 = 身体 −x）最多 0.28 / 关节，往罩子那边最多 0.08
      aPrev = A; sPrev = Sd;
    }
    skin.setTail(tBend, tSide, C.get('fluff') * RG.tailFluff);   // [sq4·2d] 蓬起的幅度随模型
    // [sq4·2d] 尾巴的面转向罩子外侧：朝右坐（cos be > 0）往 −x、朝左坐往 +x，转身时跟着朝向平滑过去。
    //   尾巴往前卷（高潮大跳、进第 3 圈那一甩）时淡掉：整根绕尾根转，往前卷过来的那截会被转到罩子那边（往外让一下顶到 0.25）
    let fwd = 0; for (let j = 0; j < TAIL_J; j++) fwd += Math.max(0, tBend[j]);
    skin.restYaw = RG.tailYaw * Math.cos(be) * (1 - smooth((fwd - 0.4) / 1.0));
    // 耳 + 耳簇：弹簧（落地、吓一跳时抖）+ 姿态（空中、打盹时往后贴一点）
    const ex = TUFT.step(-0.12 * startleK, dt);
    SU.uSt2.value.y = clamp(1 - C.get('ear') * 0.55 + ex * 1.6, 0.35, 1.45);
    // 眼：睁眼量（着色器里压扁）
    SU.uSt2.value.x = EYE.step(eyeTarget, dt);
    // 鼻子：鼻头往后缩一下（GROW：k = grow / 0.7）；啃的时候一直抽
    const nz = nibble ? 0.5 + 0.5 * Math.sin(t * 38) : noseK > 0 ? Math.abs(Math.sin(noseK * 50)) : 0;
    SU.uSt0.value.x = 0.7 * (1 - 0.16 * nz);
    // 嚼：啃的时候下颌一上一下（头的形变目标）
    chew = nibble ? 0.5 + 0.5 * Math.sin(t * 16) : Math.max(0, chew - dt * 4);
    P.head.morphTargetInfluences[0] = chew;
    // 头：看向（root 坐标，水平）+ 一顿一顿的小偏移 + 点头 / 歪头叠加；再除掉臀部的前倾 → 颈的本地转动
    group.updateWorldMatrix(false, true);
    let yG = 0, pG = 0;
    if (lookW) {
      [yG, pG] = lookYP(lookW, lookLim); pG *= 0.6;   // 抬头只抬六成（机位在上方：仰着脖子看你，耳簇会往后倒向罩子）
      yG += sacY; pG += sacP;
      yG = Math.cos(be) >= 0 ? Math.min(yG, 0.5) : Math.max(yG, -0.5);   // 往罩子那一侧转头最多 0.5 rad（脸、耳簇不凑到玻璃上；朝右时身体 +x 是罩子那侧）
    }
    const hy = HY.step(yG, dt), hp = HPt.step(pG, dt);
    _qh.setFromEuler(_e.set(cP, 0, C.get('roll'), 'YXZ')).invert();
    P.neck.quaternion.copy(_qh.multiply(_qn.setFromEuler(_e.set(hp + C.get('hp'), hy, C.get('hr'), 'YXZ'))));
    P.neck.updateMatrixWorld(true);
    // 前爪：目标（臀部本地）→ 地面目标按 crouch 混进去 → 弹簧 → 两段 IK
    if (nibble) {
      // 松果在嘴下面，两爪一左一右夹着；一档一档地转（每档 0.55 s：0.18 s 转 + 啃），转的时候上面那只爪子松开往上挪一点再夹
      const m = neckToHip(...FACE_PT.nibble, _p);   // 松果在嘴前下方（大一点的松果，两爪捧着露出来）
      const per = 0.55, ph = (t % per) / per, turning = ph < 0.33;
      if (turning && nutStep !== Math.floor(t / per)) nutStep = Math.floor(t / per);
      const spin = (nutStep + smooth(Math.min(1, ph / 0.33))) * 0.9;
      nutSpin += (spin - nutSpin) * (1 - Math.exp(-dt * 30));
      const re = turning ? Math.sin(Math.PI * ph / 0.33) : 0, sideUp = nutStep % 2 ? 1 : -1;
      pawL.set(m.x + 0.026 + 0.005 * re * (sideUp > 0 ? 1 : 0), m.y - 0.012 + 0.008 * re * (sideUp > 0 ? 1 : 0), m.z - 0.006);
      pawR.set(m.x - 0.026 - 0.005 * re * (sideUp < 0 ? 1 : 0), m.y - 0.012 + 0.008 * re * (sideUp < 0 ? 1 : 0), m.z - 0.006);
      PALM[0].set(-1, 0.1, 0.25); PALM[1].set(1, 0.1, 0.25);
    }
    if (crouch > 0 && groundPaw) {
      rootToHip(groundPaw[0], groundPaw[1], groundPaw[2], _l); pawL.lerp(_l, crouch);
      rootToHip(-groundPaw[0], groundPaw[1], groundPaw[2], _l); pawR.lerp(_l, crouch);
      PALM[0].set(0, -1, 0.4); PALM[1].set(0, -1, 0.4);
    }
    const tg = [pawL, pawR];
    for (let i = 0; i < 2; i++) {
      const s = pawSp[i], T = tg[i];
      _p.set(s[0].step(T.x, dt), s[1].step(T.y, dt), s[2].step(T.z, dt));
      ik2(i ? P.armR : P.armL, i ? P.elbowR : P.elbowL, ARM.L1, ARM.L2, _p, POLE[i], PALM[i]);
    }
    // 松果：在两只爪子中间（世界 → root 本地），跟着爪子；绕自己的长轴一档一档地转，略往嘴那边倾
    P.nut.scale.setScalar(P.nut.visible ? 1 : 1e-4);
    if (P.nut.visible) {
      P.hip.updateMatrixWorld(true);
      const a = P.elbowL.localToWorld(V().set(0, -ARM.L2, 0.008)), b = P.elbowR.localToWorld(V().set(0, -ARM.L2, 0.008));
      P.nut.position.copy(root.worldToLocal(a.add(b).multiplyScalar(0.5)));
      P.nut.rotation.set(0.45, nutSpin, 0.12, 'XYZ');
    }
    // CPU 蒙皮（尾巴 + 爪 + 脚 + 松果）
    skin.update();
  }
  const tBend = new Float32Array(TAIL_J), tSide = new Float32Array(TAIL_J);
  // 首帧之前摆一次姿势（停在岛下也照样提交、编译）
  place(az, 0, be); update(0, 0, 0, true); group.updateMatrixWorld(true);
  /** [fb·12-06] 挂到立件组 g 下（g 已在场景里）。换宿主 = 从原来那件上摘下来再挂 */
  function attach(g) {
    if (host === g) return;
    host = g;
    group.visible = true;
    group.position.set(0, 0, 0); group.rotation.set(0, 0, 0); group.scale.setScalar(1);
    g.add(group);
    az = P0.az; baseAz = az; be = beG = SIT_R; baseBe = be; plan = null; lastB = null; act = null; actWait = 1.5 + Math.random() * 2;
    place(az, 0, be); update(0, 0, 0, true); group.updateMatrixWorld(true);
  }
  /** 立件被拿走（组要被丢掉之前调）：停回岛下 */
  function detach(g = null) {
    if (g && host !== g) return;
    host = null;
    caseRig.add(group); group.position.set(0, PARK_Y, 0);
    group.visible = !compiled;                         // 首帧编译之前要在场景里（程序一起编）；之后停着就不画
  }
  let compiled = false;
  return {
    group, squirrel: sq, shell, update, play: (n) => { if (host) play(n); }, watch, attach, detach,
    hideIfParked() { compiled = true; if (!host) group.visible = false; },
    /** 挂在哪件立件上（null = 没摆） */
    get host() { return host; },
    /** 正在演的一段（壳的 pacer 只在它非空时满帧；平时的随机小动作不算） */
    get cue() { return cue ? cue.name : null; },
    /** 平时正在做的小事（自测用） */
    get act() { return act ? act.name : null; },
    /** [sq3] 自测：整只多转 v rad（只给拍照用，平时 0） */
    set yawDev(v) { yawDev = +v || 0; },
    /** 自测：马上做某件平时的小事（look / wash / nibble / flick / scratch / curl / glance / island / hop） */
    doAct(name) { if (ACTS[name]) { if (act) endAct(); startAct(name); } },
    /** 自测：脸在屏幕上的位置（CSS 像素） */
    screen() { const w = P.head.getWorldPosition(V()); w.project(camera); return { x: (w.x + 1) / 2 * innerWidth, y: (1 - w.y) / 2 * innerHeight }; },
    /** 自测：跳的状态 { az 来回位置, lift 离地（建模单位）, kind 这一拍做什么, beat 拍号, amp 跳高系数, be 朝向, sq 压扁 / 拉长 } */
    get hop() { return { az: +az.toFixed(4), lift: +lift.toFixed(4), kind: plan ? plan.kind : null, beat: plan ? plan.b : null, amp: +amp.toFixed(3), be: +be.toFixed(3), sq: +C.get('sq').toFixed(3) }; },
  };
}
