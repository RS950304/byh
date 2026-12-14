// v2 外观与画面（第六轮 F 线）：礼盒款、钥匙柄、背景、3D 台面 + 接触阴影、一夜四圈调色、小调霜边罩、第 3 圈回光、灯池收琥珀。
// 接口见 docs/m2-contract.md §8；常量（款式名、金属表、总线名）一律从 contract.js 取。
//
//   import { init as initLook } from './look.js';
//   const look = initLook(ctx);        // 挂载顺序：look(F) → fx(C1) → wonders(C2) → ui(G)
//   look.set({ style, handle, bg }); look.get();
//   look.setNight(lap, u);             // lap 0..3，u 0..1 = 从上一圈过渡到这一圈的进度（1 = 完全到位）。一般不用手调：look 自己听 song:lap
//   look.setMinor(on);                 // 小调盒罩脚霜边（look 也自己听 music:event 的 seg.mode）
//   look.glint({ when, color, k });    // 第 3 圈答句的回光（经线对侧的玻璃上闪一点）；C2 可在奇观接管时传奇观色
//   look.update(dt, now, pos);         // 每帧（渲染前）
//
// 画面原则（第六轮设计 §7、review1/art、fable-review）：罩内是另一个世界，罩外是你的房间——
//   背景、台面、底座反射只管罩外；一夜调色在罩内只动 shade.js 的共享光量（环境底、月光、灯池），不改色阶、不给罩子调色。
import * as THREE_ from 'three';
import { LOOK_STYLES, LOOK_HANDLES, LOOK_BGS, LOOK_DEFAULT, STYLE_METAL, METALS, BUS } from './contract.js';
import { setMetal, setWood, setKeyHandle, woodMaterial, METAL_MATS, currentMetal, setCaseEnvKind } from '../../lab/pedestal.js';
import { SHADE } from '../../lab/shade.js';
import { BASE_TOP, RD } from '../../lab/terrain.js';
import { DOME, floorY, setGlassRoom } from '../../lab/dome.js';
import { GLASS_LIGHTS } from './data/glassLights.js';   // [glass·p26] 玻璃罩映出的光源（每槽横 / 竖各一组）
import { ELEV } from '../../lab/camera.js';
const EL0 = ELEV * Math.PI / 180;   // [globe·r12]

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ———————————————————————— 一夜四圈（验收：四圈各截一帧并排，不看标注能排出先后） ————————————————————————
// 每一项都是「看得见的量」：第 1 圈入夜 = 基准；第 2 圈整盒偏冷蓝、落雪变细、闪点；第 3 圈罩外最暗、罩内灯池最亮；
// 第 4 圈罩脚和台面明显转暖（天将亮），落雪变慢变稀。
//   amb / moon / pool：shade.js 的 uAmb / uMoonK / uPoolK 的倍数（罩内光量）
//   bgK / bgTint / dawn：背景亮度、色、底部升起的晨光；tableK / leak / dawnT：台面房间光、罩内漏光、台面晨光
//   env / wood：底座清漆与金属的环境反射倍数、木色乘子；inTop/inBot/outTop/outBot：罩内 / 罩外上下两端的整体色乘子；vig：罩外暗角
//   snow*：飞雪大小、速度、显示比例、闪点；ring：罩脚雪圈闪点；motes：灯尘亮度；foot：罩脚暖光
export const NIGHT = Object.freeze([
  { name: '入夜', amb: 1.0, moon: 1.0, pool: 1.0, bgK: 1.0, bgTint: [1.0, 1.0, 1.0], dawn: 0, tableK: 1.0, leak: 1.0, dawnT: 0,
    env: 1.0, wood: [1, 1, 1], inTop: [1, 1, 1], inBot: [1, 1, 1], outTop: [0.98, 0.96, 1.04], outBot: [1, 1, 1], vig: 0.82,
    snowSize: 1.0, snowSpeed: 1.0, snowFrac: 0.8, sparkle: 0, ring: 0.3, motes: 1.0, foot: 0 },
  { name: '更冷更闪', amb: 1.1, moon: 1.22, pool: 0.75, bgK: 0.8, bgTint: [0.62, 0.8, 1.4], dawn: 0, tableK: 0.8, leak: 0.6, dawnT: 0,
    env: 0.95, wood: [0.8, 0.9, 1.15], inTop: [0.76, 0.92, 1.26], inBot: [0.8, 0.94, 1.2], outTop: [0.68, 0.84, 1.28], outBot: [0.7, 0.85, 1.24], vig: 0.74,
    snowSize: 0.7, snowSpeed: 1.2, snowFrac: 1.0, sparkle: 1.0, ring: 1.4, motes: 0.7, foot: 0 },
  { name: '夜最深', amb: 0.4, moon: 0.5, pool: 2.4, bgK: 0.34, bgTint: [0.86, 0.86, 1.0], dawn: 0, tableK: 0.4, leak: 2.2, dawnT: 0,
    env: 0.45, wood: [0.82, 0.82, 0.95], inTop: [0.68, 0.7, 0.88], inBot: [0.95, 0.92, 0.95], outTop: [0.42, 0.43, 0.58], outBot: [0.52, 0.52, 0.64], vig: 0.45,
    snowSize: 0.9, snowSpeed: 0.95, snowFrac: 0.85, sparkle: 0.4, ring: 0.6, motes: 2.2, foot: 0 },
  { name: '天将亮', amb: 1.18, moon: 0.94, pool: 0.75, bgK: 1.0, bgTint: [1.06, 0.97, 0.94], dawn: 0.8, tableK: 1.05, leak: 0.65, dawnT: 0.75,
    env: 1.1, wood: [1.16, 1.02, 0.88], inTop: [0.98, 0.96, 1.0], inBot: [1.12, 1.03, 0.92], outTop: [0.98, 0.93, 0.97], outBot: [1.16, 1.0, 0.86], vig: 0.84,
    snowSize: 1.12, snowSpeed: 0.45, snowFrac: 0.38, sparkle: 0.12, ring: 0.3, motes: 0.65, foot: 1 },
]);
const NIGHT_KEYS = Object.keys(NIGHT[0]).filter((k) => k !== 'name');
const TRANS = { lap: 2.6, back: 6.0, backDelay: 3.5, minor: 2.5 };   // 圈界过渡（秒）、歌停后回到入夜、小调霜边

/**
 * [fb·p3] 6 种背景：画面（img = 背景图 public/ui/bg/<img>_<宽>.webp，选中才下载）
 * [bg2·12-09] 背景二轮（docs/背景二轮/；原图 assets-src/bg2/cand，assets-src/bg2/export.py 导出）：六个槽各是一个不同的地方，
 *   各有主色和光（用户 12-09 拍板：上一轮六张都是同一间深绿墙书桌，太像），节日道具密度按参考图「玩具工坊」放开：
 *   warm 炉边（红墙、石砌壁炉在右）· town 小镇（玩具店橱窗外的雪夜街道）· table 工坊（玩具工坊，红绿金）·
 *   window 窗台（结霜窗台对冰湖月夜）· snowfield 雪原（木屋外的木桌、黄昏粉紫天、灯笼）· studio 素净（奶油亚麻、纸雪花）。
 *   盒子都站在一张连续的台面上（横版台面后沿在图高 60%，竖版 52%），中间留给玻璃罩、比两侧暗。槽号不变，老链接打开是同一槽的新图。
 *   v = 有竖版（<img>_v1350.webp）：手机竖屏换竖图——同一地点按竖屏单独重画（上方一条挂饰 / 窗 / 灯，下方前景道具），不是横版裁的。
 *   大图到之前垫 BG_LQ 里内联的小图（48 / 32 宽，<1 KB），不再垫程序画的散景（bgCanvas 只在小图也解不出来时兜底）。
 * cx = 竖屏只露中间一条时往哪儿挪（0–1，0.5 = 正中；只对没有竖图的槽有用）
 * + 台面（wood / surf / snow / grain，现在的摄影棚着色器不用了，留着不影响）+ 房间光色 + 玻璃和金属反射的环境（env，lab/luxe.js ROOMS）：
 *   [bg2·12-09] 按每张图的光源配：warm 炉火 → warm；town 夜蓝窗 + 两侧暖街灯 → town（冷顶、暖光斑）；table 灯串 + 吊灯 + 台灯 → table（暖、光斑多）；
 *   window 月光 + 烛火 → window（冷顶、一点暖）；snowfield 黄昏亮天 + 灯笼 → studio（四种房间里顶光最亮，玻璃边和铜跟亮天一致；deepBlue 太暗，
 *   docs/背景二轮/接入/env/ 有 deepBlue / town / studio / window 实拍对比）；studio 奶油亮底 → studio 不变（和 warm / table 实拍几乎看不出差别）。
 * [glass·p26] lights = 玻璃罩映出的光源（src/v2/data/glassLights.js，h / v 各一组）：换上背景图时连图一起交给 dome.js setGlassRoom，
 *   罩子的反射直接采这张背景图（docs/玻璃罩质感.html 方案 C 精简版）。env 仍只管底座清漆和黄铜。
 * 只换贴图和 uniform，不换着色器程序（程序数不涨）。
 */
export const BG_CONF = Object.freeze({
  warm:      { proc: 'warm',     img: 'warm',      v: true, room: '#ffd2a0', wood: ['#120a08', '#2a1810'], surf: ['#cfd6e4', '#f2f5fb'], snow: 0, grain: 1,   env: 'warm', lights: GLASS_LIGHTS.warm },
  snowfield: { proc: 'deepBlue', img: 'snowfield', v: true, room: '#f4e2ea', wood: ['#120a08', '#2a1810'], surf: ['#7f8cab', '#a9b5cf'], snow: 0, grain: 1,   env: 'studio', lights: GLASS_LIGHTS.snowfield },
  town:      { proc: 'deepBlue', img: 'town',      v: true, room: '#f0eaf0', wood: ['#120a08', '#2a1810'], surf: ['#8794b2', '#b1bcd4'], snow: 0, grain: 1,   env: 'town', lights: GLASS_LIGHTS.town },
  table:     { proc: 'warm',     img: 'table',     v: true, room: '#ffd6aa', wood: ['#120a08', '#2a1810'], surf: ['#d8d2cc', '#fbf8f4'], snow: 0, grain: 1,   env: 'table', lights: GLASS_LIGHTS.table },
  window:    { proc: 'deepBlue', img: 'window',    v: true, room: '#e4e6f4', wood: ['#120a08', '#2a1810'], surf: ['#b4b8c4', '#e6e8ee'], snow: 0, grain: 1,   env: 'window', lights: GLASS_LIGHTS.window },
  studio:    { proc: 'studio',   img: 'studio',    v: true, room: '#fff0e0', wood: ['#120a08', '#2a1810'], surf: ['#cfd6e4', '#f2f5fb'], snow: 0, grain: 1,   env: 'studio', lights: GLASS_LIGHTS.studio },
});
/** [bg2·12-09] 垫底小图：[横 48 宽, 竖 32 宽]（assets-src/bg2/out/public/ui/bg/<名>_lq / _vlq.webp 的 base64，共约 5 KB） */
const BG_LQ = {
  warm: ['data:image/webp;base64,UklGRs4AAABXRUJQVlA4IMIAAACQBQCdASowACAAPqlGm0mmJCKhNVv4AMAVCWMArDv/1BgRHdqDp6/Amnxbz7joboKcPfCuUAD++RbAOT85+cjytgCEiBlisjMi45LWmZvj9vZ6WtrVyhy/PMUI6WiWyn02mv2L385RNE/jjxPpApLMxDVLRCjgkPUBD+Jn8G/4xMAT/UERcFQL/cnNPjoh2uY9NY/jN1nn0gTbxzDhCMEEMEdzad5OfvtQ9JO4dSitptfNKgw7BEudAAMYPUcRy7AAAA==', 'data:image/webp;base64,UklGRowBAABXRUJQVlA4IIABAACwCACdASogADAAPrVOn0unJCKhqrgMAOAWiWIAnTKEhTSA7lzxnSvXPENy1NNa04YyFgBALlTJ9AayYp/cH+9x9BN8MeuqgKD+uh0WIAAA/vyyuQHpQ8dSrBqebXMzrS45+GxyqsRguz35LKnTzJbQuebI32TAA/PDPBifWjj/P9vLRqHB+zjqQJuEiaDjNeHaiF7nIrTpl3WlQsciRrShtHZ7zTsQx1zrO94UuwcgeRX4BE/p7K8XSHjXkxJxPTXO453YN7ApmI39sgAuFuVCHJrU9MGzPtqMKidje/Fp2FLq5HD8l+ZEqz9CzNMnIBTglRWjIyi9B2CcYgXGWYuRufECI8gLoupZXRVR3BQnMXTbNKmdOYSlSoBYqwPRr1kKh0TcGGM+tGJGSGCs7QlfrLU0nfjilGsdmhEKCBjomcXkuAUderiSPqAXEjzs2JRZMm60r/gHuZhmYlK23JfTxsHOzRfOoNNTf6V9xhSpS8xp3Gsipu3EABChrWASAAA='],
  snowfield: ['data:image/webp;base64,UklGRioBAABXRUJQVlA4IB4BAABQBwCdASowACAAPrVKn0onJCKhqqwA4BaJZACdM1DBcCJh/gKXx+9zxN1ToKctA9baIsG7GPEdhm8ja6Q+FPDDH4sQAP71l50uOkJ0X+ZBeFw3vnhc58vayNQx0m/xqQFivYrcdQjSyXWBv+DuQJocSuaM4Ze/CbCFchrTPL7txeMerxo7mKTR2MP7fUx36FIRIBuE7h7YEy1i8TbEKbxhuXHL40zKUI2zEhV64+EWWcedojgCU+IW8I2WGI0Ee5BYKpkcgjwE+fOMn6H8nZ0cBe+DbpHwWyKtTu5HyOi8rx81eiObCfv0dr+bQn9jozAoQLUSbobWG5miMR6k/DP11eazxga9suW+ia8F947YaVuhzHTi3W/OPaj4vCAA', 'data:image/webp;base64,UklGRn4BAABXRUJQVlA4IHIBAACQCACdASogADAAPrVOoEunJCMhqqoA4BaJagCdMsD+TCljYICZWU3pF1sDA2W1ywJ8xf8freq8EwVxSwYzmnD+rdoCxicZ2SeaTgodwAD+7JsHkPlWDp8rT3naACx7Gt9Q2Z6OOeKPURa2haGqCmO2nwN7zpG13LNsrxSfLGX8UaKz3uRc5BXuhu8F7qYezJneemdXiRjunYE2pT406pJ/hWWdAHdeY9M5IBOowiWkRq0DDIamCiiUTNJIIdFCr4oHD5/yi8gFJNpsw/cSr2vOMZLgSrc5x88rAoyol7KH8VeVxdT+ks89NK6G+6GDPcwKO3hTs6FnovvjhlcAD8ZuM13r5ZZFJz+Ke2KTHcbJzVs4t9Np/1ppiBABUdLvYjdnH5gxkiyG8XkvcaTc202r8CjAY0kIfMTMFne3WebygITrxVjO+DUM6kXLBwPwjvp9dYCL9a74BWhc+XanjuceDn7/09zldN1AeWcdtosya4AA'],
  town: ['data:image/webp;base64,UklGRiIBAABXRUJQVlA4IBYBAABwBgCdASowACAAPqVAmEmmI6IhNUgAwBSJaACdMr3EW5CecXO8xoEP+037SS/D9sKeVFrzxwDNVJp+OgAA/viHivSjmB1wOQa1P0UhwFDvXrhog6zFsJjET9dqLWt5nDZzGo4/BFhZbznmzApApAkOLkAwtow0pZzX1ASvm4IW8U5+QxIpNf3lsGhbq9M3OdtfYc+5fT6kkmJQI0k4tR4QgN2JA9S7RyoxVZ87fGXjXBWxZAtD27I4gRmgzGMbxkw7AeBysBmb0f61LP8KAJnIRpTt0xXQTRq+GoKSHH0AlS5PpKf4c/RNp6BjO32gAoYAYuDy6we4pz1okG4f1pY5QW5u/y7Bbf5UvYwqYDQ+4jryvHEIAA==', 'data:image/webp;base64,UklGRkoBAABXRUJQVlA4ID4BAADQBwCdASogADAAPrVKn0qnJCKhqqwA4BaJaACsMxe+J908jhSwCirECqkG8yI0DRsZzy0kk1WdzmVkSfAilS1/SZVqaCy8AAD+9pHjzkTGzT6pHjBOrpB8PQ/E/lLwwPov7CjRRWo+V+GRY9f3O56Mr8B4FdpWR5XLUruhq6jOMSqw4Llg9A2BM8VUEJ4G2olC3p8prxOfd+Oj00YHYgR68h7fDbH7tiPqKPfkmvllIeJ4MimUBjSka3vx+T0HzIQOc3Y6iZWbuNiW1MNDxC332gULhcdpdZKy1090zuud0BBIWtq64dRHxvpyfVJDyx6VGYDZWido/TyCCGrdL903ha+yQxoZMRvHuJz6tQ6inWkLr8YQauHNxIvrcs6RcianSGY9X//CsW8I/2P0MxVICNLBPcrXejPCofmtwAA='],
  table: ['data:image/webp;base64,UklGRjoBAABXRUJQVlA4IC4BAAAQBwCdASowACAAPp02l0mloqIhOrzIALATiWYOu/H8oA4sXBjC/wKFZaJZFtVKj/hFYtq3jgtaXULg2x93+iNh+AD++Rtt1XY5dUbuX7BGQgVtk85IMCRL8vHxSPbjYigIukRVR0sceP30Kp66yjCZ3KNB8TyGho5ecG7dzYL2dCwi76FWSTL7u+OXeC+M+No60Cue5X9t1P1FvqNwuENPjfkZ+pl4jfe3ZoMOc35vq8AlDNg368s+1GB+ckxCY72whniE+/leDl+Hy9FUCMRtBClyHqxmKh9hcOLr2cfHe+Q5J8xmwB0PB56FVUldQAImIORWqe9chV6IiBAxbVfjhhPsO7YoLMBhn5uomQ5Acy9NHztp2HpcC56Uwux/18F3NOVo5aYMn77nlcgAAA==', 'data:image/webp;base64,UklGRowBAABXRUJQVlA4IIABAADQBwCdASogADAAPrVSoUwnJKMiKqgA4BaJZgCdMsI9R925+WPco24wYpEoO1OSQ9nlUFcRrZO9ce4+y1TZnXAYlxtw+j6nwAD+9pQqaaMld3pKw2C9BY5QBTZndehwQjRVvwzrL9tpApIDOMofChfwVdT1F91UZ1xHjfv0G11h8XGPXJqPRLgl8JI6KIWozoo/Kriasu695CTEZB0hUQ70B8NMWW/p4AAKJ9Egu+eh0aGmX6X5TMPZcs+gHJalxXjK2W6mbBolnsh1MztxGIxJpOfzAiXUz1sKS+9l3qXB3MBJnpoTi3f6117urHKWRdhI/AA8wixhnwlPjW7kTzX9E6jI+v36YoNAGs61Q4EcBO/sZWOczU4v/d++4QT5Lp9rL2fHGwAPWgraH/5rFdYm81zXwJigAadUerBV2RriI9nKHFEtB9M+mNbKsShFwh5+lthnmw/knPgP+3k5QbxYLVXzyvShTz2U52DFnXud2au6B58ccGC//Fi6l7/oAAA='],
  window: ['data:image/webp;base64,UklGRgYBAABXRUJQVlA4IPoAAAAwBgCdASowACAAPqFCl0mmJCIhNUwAwBQJQBOgBQ5e16/gwkC1bcJ1o8wgqh/svC/BffE5C+rntWcgAP712tR11ykFWku62VbWS76O1I9NGd2O5mp1ZiQeIZPoVDJMu+fTJsLI6CTZdtRiCiTzASECPENSvhKOznbV7Zqd4UC3Q8a4JvppZNgIh1wSzNYroRd8wQn3vEJFBmdxd9VrXE7r2cborL/+S0YopwPTuihPxPRKz4yTQolVJOHEi2Ae01zTekWfivVgaWc5pnhVtVUobDIfhxFbI6401fuvbcKgbGb8ilFNNNXFriuxvcD8l0hnNchLUOHQtSYA', 'data:image/webp;base64,UklGRogBAABXRUJQVlA4IHwBAADQCACdASogADAAPrVQoUwnJKMiKqgA4BaJQBWGWIwZswvtvMNDekPrW4NimN8+wyGDc3vnSIptzNg9GD82nj3AUQqTxjynfEEKCuoGXhygAP70MoJkbnLN8YJnNsDOWU1wbpgIE7XmpQR525PxOhC2jJg0oJLcnKcgY0M3aPNpD+ajT6ebURQciEjtfcUX2nkCON1+Q1KI+2QpxJ3isNrQwem8dcN+OICSRZuCY6uGhC3klF1XnRpk8cX31dtq1Elh9um38DmWxK3uw1gK28GtP/kf8VWIWlJvik2PYqbf0Kg9jXVAPyO3jgqrGN9MMAXlMzzbGtRGLJjK4gSnaBup2icdMn6UhBB2hnoljBVDwL8zvzvoO0hqHwR/drOrwVSjV4Y+DWF17ibV+ce7Ao6JUSmO3ql61wVW9DuVYynv/SMMIJdwCIavWCC17FXJKaSdwl7+P2vIZeLd350OWMrDu7llNa1Se+dcvmI/ES9AZ/rK+zVovaRN+AAAAA=='],
  studio: ['data:image/webp;base64,UklGRpYAAABXRUJQVlA4IIoAAABQBQCdASowACAAPq1EmkmmI6IhNVgMAMAViWcAyrQQwFm09jEI/pnMVIeApK1GmO3i92AA/rvirQcqdpuG8XhsF9zrz1SfLiY9mypUU+Atdst9Wc6qeK8Vx96qjs41EaLahGTyWtKhFSEtjNbK0Nc8/YOzL4O5fWlH0qBVBgjQ+3MIuDwQ3lugAAA=', 'data:image/webp;base64,UklGRsgAAABXRUJQVlA4ILwAAAAwBQCdASogADAAPrVIn0qnJCKhqrgN+OAWiWUAs4AIm6JRbBTOuCsgitrx36iezTmbgAD+qZVKpuTY6El1Kk5CYG0iEvvctFYCLUScZtUlYq7wFcCj5oWkdAJVihDSMbiOB+9KtKvoXGt8ig/VX1CrtVfCnV6t+ZEkwUxIwDYqlWEqk6VL4jk0paVy0juuKzX/WXYpvmj5zVXM8Fgkga+XTS82GYkX5vrG4aaBtdOSq1653b9xTOp3T5EAAA=='],
};

// ———————————————————————— 背景画布（屏幕空间，重度虚化，没有任何硬边） ————————————————————————
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function seeded(seed) { let r = seed; return () => { r = (r * 16807) % 2147483647; return r / 2147483647; }; }
/** kind: 'warm' 壁炉暖光斑（默认）| 'deepBlue' 深蓝（画好的冷色背景图到之前的垫底）| 'studio' 素净工作室（暖灰渐变）。都压暗 + 径向暗角 */
function bgCanvas(kind, W, H) {
  const [c, g] = mkCanvas(W, H), rnd = seeded(kind === 'warm' ? 41 : 43);
  const S = W / 1024;
  const radial = (x, y, r0, r1, stops) => { const gr = g.createRadialGradient(x, y, r0, x, y, r1); stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, W, H); };
  // 光斑层先画在另一张画布上，整体模糊后叠上（真的「虚」，没有边）
  const [bc, bg] = mkCanvas(W, H);
  const bokeh = (n, x0, x1, y0, y1, rmin, rmax, rgb, amin, amax) => {
    for (let k = 0; k < n; k++) {
      const x = (x0 + (x1 - x0) * rnd()) * W, y = (y0 + (y1 - y0) * rnd()) * H, rr = (rmin + (rmax - rmin) * rnd()) * S, a = amin + (amax - amin) * rnd();
      const gr = bg.createRadialGradient(x, y, rr * 0.55, x, y, rr);
      gr.addColorStop(0, `rgba(${rgb},${a.toFixed(3)})`); gr.addColorStop(0.8, `rgba(${rgb},${(a * 0.8).toFixed(3)})`); gr.addColorStop(1, `rgba(${rgb},0)`);
      bg.fillStyle = gr; bg.beginPath(); bg.arc(x, y, rr, 0, 7); bg.fill();
    }
  };
  if (kind === 'warm') {   // [fb·p3] 比原来亮一档、光斑多一些（参考图的方向：更亮、更节日）
    radial(W * 0.5, H * 0.4, 10 * S, W * 0.78, [[0, '#36242a'], [0.45, '#251920'], [1, '#0d090d']]);
    // 左下：壁炉方向的一大团暖光（不画炉子，只有光）
    radial(W * 0.1, H * 1.05, 10 * S, W * 0.62, [[0, 'rgba(255,140,64,0.26)'], [0.5, 'rgba(200,90,50,0.09)'], [1, 'rgba(0,0,0,0)']]);
    bokeh(24, 0.0, 0.34, 0.45, 1.0, 26, 78, '255,150,72', 0.07, 0.21);    // 左下大光斑
    bokeh(22, 0.66, 1.0, 0.06, 0.55, 14, 42, '255,196,128', 0.07, 0.19);  // 右上小光斑（远处的灯串）
    bokeh(10, 0.0, 1.0, 0.0, 0.3, 18, 50, '255,170,110', 0.03, 0.08);     // 顶部几颗很淡的
    // [fb·12-06] 桌面画进背景图里（背景投到 3D 摄影棚上，图下半截就是地面）：深胡桃木，远处一道接住暖光的桌沿，木纹横向、虚化
    const y0 = H * 0.56;
    const tg = g.createLinearGradient(0, y0, 0, H);
    tg.addColorStop(0, '#2a1a14'); tg.addColorStop(0.06, '#3a2318'); tg.addColorStop(0.35, '#26160f'); tg.addColorStop(1, '#120a07');
    g.fillStyle = tg; g.fillRect(0, y0, W, H - y0);
    const [wc, wg] = mkCanvas(W, H);
    for (let k = 0; k < 90; k++) {                       // 木纹：横向细长条，越近越疏越粗
      const u = rnd(), y = y0 + (H - y0) * u * u, hh = (1 + 5 * u) * S, a = 0.03 + 0.05 * rnd();
      wg.fillStyle = rnd() < 0.5 ? `rgba(70,40,24,${a.toFixed(3)})` : `rgba(8,4,3,${a.toFixed(3)})`;
      wg.fillRect(-20, y, W + 40, hh);
    }
    const eg = wg.createLinearGradient(0, y0 - 6 * S, 0, y0 + 14 * S);   // 远处桌沿接住的一道暖光
    eg.addColorStop(0, 'rgba(255,170,100,0)'); eg.addColorStop(0.5, 'rgba(255,170,100,0.16)'); eg.addColorStop(1, 'rgba(255,170,100,0)');
    wg.fillStyle = eg; wg.fillRect(0, y0 - 6 * S, W, 20 * S);
    g.save(); g.filter = `blur(${Math.round(2.5 * S)}px)`; g.drawImage(wc, 0, 0); g.restore();
    radial(W * 0.08, H * 0.98, 10 * S, W * 0.5, [[0, 'rgba(255,140,64,0.14)'], [1, 'rgba(0,0,0,0)']]);   // 壁炉那边照到桌面上
    bokeh(10, 0.0, 0.45, 0.62, 0.95, 20, 54, '255,150,72', 0.03, 0.08);  // 桌面上映出来的光斑（淡）
  } else if (kind === 'studio') {   // 素净工作室：暖灰渐变，像产品摄影棚，只突出盒子
    const lg = g.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, '#4a4440'); lg.addColorStop(0.62, '#6b625a'); lg.addColorStop(1, '#3a3430');
    g.fillStyle = lg; g.fillRect(0, 0, W, H);
    radial(W * 0.5, H * 0.45, 10 * S, W * 0.55, [[0, 'rgba(255,236,214,0.22)'], [1, 'rgba(0,0,0,0)']]);
  } else {
    radial(W * 0.5, H * 0.42, 10 * S, W * 0.78, [[0, '#1d2444'], [0.5, '#141a33'], [1, '#07091a']]);
    bokeh(14, 0.0, 1.0, 0.05, 0.6, 14, 50, '150,175,255', 0.03, 0.08);
    bokeh(6, 0.0, 0.3, 0.6, 1.0, 30, 70, '120,150,240', 0.03, 0.06);
  }
  g.save(); g.filter = `blur(${Math.round(7 * S)}px)`; g.drawImage(bc, 0, 0); g.restore();
  // 底部收暗（和 3D 台面远处接上）+ 径向暗角（工作室淡一些）
  const vk = kind === 'studio' ? 0.5 : 1;
  const vg = g.createLinearGradient(0, H * 0.55, 0, H); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(4,3,6,${0.55 * vk})`); g.fillStyle = vg; g.fillRect(0, 0, W, H);
  radial(W * 0.5, H * 0.46, W * 0.22, W * 0.72, [[0, 'rgba(0,0,0,0)'], [1, `rgba(0,0,0,${0.62 * vk})`]]);
  const t = new THREE_.CanvasTexture(c);
  t.colorSpace = THREE_.SRGBColorSpace; t.minFilter = THREE_.LinearFilter; t.generateMipmaps = false;
  return t;
}

// 背景取色（背景片和台面共用：台面远处淡进的就是同一张背景，接缝看不出来）
const BG_GLSL = /* glsl */ `
uniform sampler2D uBgTex; uniform float uAspect, uTexAspect, uBgK, uDawn, uBgCx; uniform vec2 uPar; uniform vec3 uBgTint, uDawnC;
vec3 bgCol(vec2 s){
  vec2 uv = s - 0.5;
  float ra = uAspect / uTexAspect;
  if (ra > 1.0) uv.y /= ra; else uv.x *= ra;          // 铺满（cover），不拉伸
  uv = uv * 0.9 + 0.5 + uPar;                         // 留一点余量给视差
  if (ra < 1.0) uv.x += (uBgCx - 0.5) * (1.0 - ra) * 0.85;   // [fb·p3] 竖屏只看得到中间一条：往这张图的看点那边挪（房子、树）
  vec3 c = texture2D(uBgTex, uv).rgb * uBgK * uBgTint;
  float dw = smoothstep(0.75, 0.0, s.y) * (0.65 + 0.35 * smoothstep(1.0, 0.0, abs(s.x - 0.5) * 2.0));
  c += uDawnC * uDawn * dw * dw;                      // 天将亮：从画面底部（台面那边）升起的暖光
  return c;
}`;

const NOISE_GLSL = /* glsl */ `
float lk_h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float lk_vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(lk_h(i), lk_h(i+vec2(1,0)), u.x), mix(lk_h(i+vec2(0,1)), lk_h(i+vec2(1,1)), u.x), u.y); }
float lk_fbm(vec2 p){ return lk_vn(p)*.55 + lk_vn(p*2.03+5.3)*.28 + lk_vn(p*4.11+9.1)*.17; }`;

/** 回光：四芒小星 + 柔核（加色） */
function glintTexture() {
  const S = 128, [c, g] = mkCanvas(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,240,210,0.7)'); gr.addColorStop(0.4, 'rgba(255,220,170,0.12)'); gr.addColorStop(1, 'rgba(255,200,150,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[S, 3], [3, S]]) {
    const lg = w > h ? g.createLinearGradient(0, 0, S, 0) : g.createLinearGradient(0, 0, 0, S);
    lg.addColorStop(0, 'rgba(255,235,200,0)'); lg.addColorStop(0.5, 'rgba(255,245,225,0.9)'); lg.addColorStop(1, 'rgba(255,235,200,0)');
    g.fillStyle = lg; g.fillRect((S - w) / 2, (S - h) / 2, w, h);
  }
  const t = new THREE_.CanvasTexture(c); t.colorSpace = THREE_.SRGBColorSpace;
  return t;
}

/**
 * @param ctx  见 docs/m2-contract.md §10。用到：THREE、scene、camera、caseRig、stage（可选：登记经线材质跟金属）、bus（可选）、
 *             now()（音频时钟；没有就用自己的时钟）、music（取值器，可选：歌停了没）、LOW / mobile、look（初始外观，可选）
 */
export function init(ctx) {
  const THREE = ctx.THREE || THREE_;
  const { scene, camera, caseRig } = ctx;
  const LOW = !!(ctx.LOW || ctx.mobile);
  const BH = DOME.BH, BR = DOME.BR, FLOOR_Y = floorY();   // 台面高度和 dome.js 钥匙避让用同一个数
  let clock = 0;
  const now = () => (typeof ctx.now === 'function' ? ctx.now() : clock);

  // —— 找到要动的现成东西（都在 F 自己的文件里建，按名字 / userData 找，不改 main.js） ——
  const find = (pred) => { let o = null; scene.traverse((x) => { if (!o && pred(x)) o = x; }); return o; };
  const snowfall = find((o) => o.name === 'snowfall');
  const snowRing = find((o) => o.name === 'snowRing');
  const motes = find((o) => o.name === 'lampMotes');
  const domeG = find((o) => o.userData && o.userData.U && o.userData.U.uFrost);
  const key = ctx.key || (() => { let k = null; caseRig.traverse((o) => { if (!k && o.userData && o.userData.key) k = o.userData.key; }); return k; })();
  const contactDisc = []; caseRig.traverse((o) => { if (o.userData && o.userData.contactShadow) contactDisc.push(o); });
  for (const o of contactDisc) o.visible = false;                         // 台面自带接触阴影
  const wood = woodMaterial();
  const woodEnv0 = wood.envMapIntensity;
  // 经线（C1 的 stage.arc）跟礼盒款金属：只登记它的材质，参数由 pedestal.setMetal 统一改
  if (ctx.stage && ctx.stage.arc && ctx.stage.arc.material && ctx.stage.arc.material.color) METAL_MATS.main.add(ctx.stage.arc.material);

  // 罩内光量的基准（day 0 的值；夜色只乘倍数）
  const SU = SHADE.uniforms;
  const base = { amb: SU.uAmb.value, moon: SU.uMoonK.value, pool: SU.uPoolK.value };
  const motesC0 = motes ? motes.material.uniforms.uC.value.clone() : null;
  if (SU.uPoolAmber) SU.uPoolAmber.value = 0.62;                          // 灯池收琥珀（美术：从柠檬绿往琥珀收、限饱和）

  // —— 背景（全屏片，最先画；深度不写） ——
  const TW = LOW ? 640 : 1280, TH = LOW ? 360 : 720;
  const BGTEX = {};
  const bgTex = (name) => (BGTEX[name] ||= bgCanvas(name, TW, TH));
  // [art·12-09] 开场不再先画一张程序散景（1280×720 画布 + 模糊，白花开场时间）：先放一个 1×1 的深色，内联小图一两帧后就解出来
  const FLAT = new THREE.DataTexture(new Uint8Array([26, 20, 18, 255]), 1, 1);
  FLAT.colorSpace = THREE.SRGBColorSpace; FLAT.needsUpdate = true;
  const BGU = {
    uBgTex: { value: FLAT }, uAspect: { value: camera.aspect }, uTexAspect: { value: TW / TH },
    uBgK: { value: 1 }, uBgTint: { value: new THREE.Color(1, 1, 1) }, uDawn: { value: 0 }, uDawnC: { value: new THREE.Color(0.55, 0.22, 0.09) },
    uPar: { value: new THREE.Vector2() }, uBgCx: { value: 0.5 },
  };
  const bgMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: BGU, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vS; void main(){ vS = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.99999, 1.0); }',
    fragmentShader: `${BG_GLSL}\nvarying vec2 vS; void main(){ gl_FragColor = vec4(bgCol(vS), 1.0); }`,
  }));
  bgMesh.name = 'look-bg'; bgMesh.frustumCulled = false; bgMesh.renderOrder = -1e6;
  scene.add(bgMesh);
  // [fb·p3] 画好的背景图：选中才下载（电脑 1600 宽、手机 1200 宽），到了就换上
  // [blind·12-08] 下载失败不再「这次打开永远用程序背景」：隔 1.5 / 5 / 15 秒重试三次；还不行就清掉记录，下次选到它（或网络恢复）再取
  // [art·12-09] 横 / 竖两套：竖屏（camera.aspect < 1）且该槽有竖图（BG_CONF.v）就取 <img>_v1350.webp；缓存键 = 'warm' / 'warm|v'。
  //   大图没到之前垫内联小图（BG_LQ）；小图也解不出来才用程序背景。转屏跨过横竖时（updateDomeEllipse 里判断）重新 showBg。
  const IMG = {}, LQ = {}, IMG_W = LOW ? 1200 : 1600, RETRY = [1500, 5000, 15000];
  const portrait = () => camera.aspect < 1;
  const keyOf = (C, p) => (C.img ? C.img + (C.v && p ? '|v' : '') : null);
  const cxOf = (key) => (key.endsWith('|v') ? 0.5 : (Object.values(BG_CONF).find((c) => c.img === key) || {}).cx ?? 0.5);
  const prep = (t) => { t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; return t; };
  const lightsOf = (key) => { const [file, v] = key.split('|'), C = Object.values(BG_CONF).find((c) => c.img === file); return (C && C.lights && C.lights[v ? 'v' : 'h']) || []; };
  const useTex = (t, key) => {
    BGU.uBgTex.value = t; BGU.uTexAspect.value = t.image.width / t.image.height; BGU.uBgCx.value = cxOf(key);
    setGlassRoom(t.image, lightsOf(key));                                   // [glass·p26] 罩子映出这张图（小图先垫，大图到了再换；同一张不重做）
  };
  function loadImg(key, k) {
    const [file, v] = key.split('|');
    const url = new URL(`ui/bg/${v ? `${file}_v1350` : `${file}_${IMG_W}`}.webp${k ? `?r=${k}` : ''}`, document.baseURI).href;
    new THREE.TextureLoader().load(url, (t) => {
      IMG[key] = prep(t);
      if (wantBg === key) useTex(t, key);
    }, undefined, () => {
      if (k < RETRY.length) setTimeout(() => loadImg(key, k + 1), RETRY[k]);
      else delete IMG[key];
    });
  }
  function imgTex(key) {
    if (IMG[key] !== undefined) return IMG[key];
    IMG[key] = null;
    loadImg(key, 0);
    return null;
  }
  function lqTex(key) {
    if (LQ[key] !== undefined) return LQ[key];
    LQ[key] = null;
    const [file, v] = key.split('|'), src = (BG_LQ[file] || [])[v ? 1 : 0];
    const fallback = () => { if (wantBg === key && !IMG[key] && curC) { BGU.uBgTex.value = bgTex(curC.proc); BGU.uTexAspect.value = TW / TH; BGU.uBgCx.value = 0.5; setGlassRoom(null); } };
    if (!src) { fallback(); return null; }
    new THREE.TextureLoader().load(src, (t) => { LQ[key] = prep(t); if (wantBg === key && !IMG[key]) useTex(t, key); }, undefined, fallback);
    return null;
  }
  if (typeof addEventListener === 'function') addEventListener('online', () => { if (wantBg && IMG[wantBg] === undefined) imgTex(wantBg); });
  let wantBg = null, curC = null, curP = false;
  function showBg(bg, C) {
    curC = C; curP = portrait();
    wantBg = keyOf(C, curP);
    const t = wantBg ? imgTex(wantBg) : null;
    if (t) { useTex(t, wantBg); return; }
    const q = wantBg ? lqTex(wantBg) : null;
    if (q) useTex(q, wantBg);
    else if (!wantBg) { BGU.uBgTex.value = bgTex(C.proc); BGU.uTexAspect.value = TW / TH; BGU.uBgCx.value = 0.5; setGlassRoom(null); }   // 程序背景：罩子回到原来的环境图反射
  }
  const prevBackground = scene.background;
  scene.background = null;

  // —— [fb·12-06] 背景进 3D（用户：每个背景的透视都跟八音盒一起，不要单独一块模糊底盘）——
  //   原来：屏幕空间的背景图 + 盒子底下一块会淡进背景的 3D 圆台面（台面透视和图里的地面对不上，看着像单独一块底盘）。
  //   现在：一个大「摄影棚」（地面 + 一个大球面当远景），背景图从「参照机位」投影上去：参照机位 = 默认全景机位，
  //   方位跟着当前机位转（一张图只画了一个方向）。所以默认全景下画面和原来那张图一模一样；俯仰、推近拉远时，
  //   地面按真的透视变，盒子就站在图里的地上。地面上只剩接触阴影和罩内灯漏出来的一点暖光（没有另画的桌面）。
  const TU = {
    ...BGU,
    uR: { value: BR - 0.02 }, uFade: { value: new THREE.Vector2(BR + 3.5, BR + 17) },
    uTableK: { value: 1 }, uLeak: { value: 1 }, uDawnT: { value: 0 },
    uWood0: { value: new THREE.Color('#120a08') }, uWood1: { value: new THREE.Color('#2a1810') },
    uSurf0: { value: new THREE.Color('#cfd6e4') }, uSurf1: { value: new THREE.Color('#f2f5fb') }, uSnow: { value: 0 }, uGrain: { value: 1 },
    uRoomC: { value: new THREE.Color('#ffd2a0') }, uLeakC: { value: new THREE.Color('#ffb060') }, uDawnTC: { value: new THREE.Color('#e8957a') },
    uKeyDir: { value: new THREE.Vector2(-0.6, -0.8) },
    uVP0: { value: new THREE.Matrix4() },
  };
  const CYC_R = 400;                                   // 摄影棚半径：手机竖屏视角窄，全景机位就在 ~105 远、缩放能拉到 ~120（main.js 远平面 1000）
  const cycMat = new THREE.ShaderMaterial({
    uniforms: TU,
    vertexShader: /* glsl */ `
      varying vec3 vP; varying vec3 vW;
      void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      ${BG_GLSL}
      uniform float uR, uLeak; uniform vec2 uKeyDir; uniform vec3 uLeakC; uniform mat4 uVP0;
      varying vec3 vP; varying vec3 vW;
      void main(){
        // 从参照机位投回去：这一点在参照画面上的位置 → 取背景图
        vec4 c0 = uVP0 * vec4(vW, 1.0);
        vec2 s = c0.xy / max(c0.w, 1e-3) * 0.5 + 0.5;
        vec3 col = bgCol(s);
        // 地面（几何里 y = 0 的那一片，盒子坐标）：接触阴影 + 罩内的灯漏到地上的一点暖光
        float fl = 1.0 - step(0.01, abs(vP.y));
        vec2 p = vP.xz; float r = length(p);
        float d = max(r - uR, 0.0);
        vec2 po = p - uKeyDir * 0.45;
        float dd = max(length(po) - uR, 0.0);
        float ao = 1.0 - 0.85 * exp(-dd / 0.22) - 0.4 * exp(-dd / 1.9);
        if (r < uR) ao = 0.05;
        float leak = uLeak * exp(-d / 2.4) * 0.5;
        col = mix(col, col * ao + uLeakC * leak * 0.1 * (col + 0.04) * 6.0 * ao, fl);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const floorGeo = new THREE.CircleGeometry(CYC_R, LOW ? 72 : 120); floorGeo.rotateX(-Math.PI / 2);
  const wallGeo = new THREE.SphereGeometry(CYC_R, LOW ? 48 : 72, LOW ? 24 : 36);
  const table = new THREE.Group(); table.name = 'look-table';
  const floorM = new THREE.Mesh(floorGeo, cycMat), wallM = new THREE.Mesh(wallGeo, cycMat);
  wallM.material = cycMat; cycMat.side = THREE.DoubleSide;
  floorM.renderOrder = -10; wallM.renderOrder = -11; floorM.frustumCulled = wallM.frustumCulled = false;
  table.add(wallM, floorM);
  table.position.y = FLOOR_Y;
  caseRig.add(table);
  // 参照机位：默认全景机位（盒子坐标，main.js 给 ctx.view），方位换成当前的；没给就用当前相机（= 原来的屏幕空间背景）
  const cam0 = new THREE.PerspectiveCamera();
  const _t0 = new THREE.Vector3(), _p0 = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0);
  function updateRef() {
    const v = typeof ctx.view === 'function' ? ctx.view() : null;
    cam0.fov = camera.fov; cam0.aspect = camera.aspect; cam0.near = camera.near; cam0.far = camera.far; cam0.updateProjectionMatrix();
    if (v && v.wide && v.cam) {
      const W = v.wide, daz = v.cam.az - W.az, sp = Math.sin(W.pol);
      _t0.copy(W.target).applyAxisAngle(_UP, daz);
      _p0.set(_t0.x + W.dist * sp * Math.sin(v.cam.az), _t0.y + W.dist * Math.cos(W.pol), _t0.z + W.dist * sp * Math.cos(v.cam.az));
      caseRig.localToWorld(_t0); caseRig.localToWorld(_p0);
      cam0.position.copy(_p0); cam0.up.set(0, 1, 0); cam0.lookAt(_t0);
    } else { cam0.position.copy(camera.position); cam0.quaternion.copy(camera.quaternion); }
    cam0.updateMatrixWorld();
    TU.uVP0.value.multiplyMatrices(cam0.projectionMatrix, cam0.matrixWorldInverse);
  }

  // —— 整体调色片（最后画，乘法混合）：罩内 / 罩外上下两端各一个色乘子 + 罩外暗角；罩子范围按投影的椭圆算 ——
  const GU = {
    uTopIn: { value: new THREE.Color(1, 1, 1) }, uBotIn: { value: new THREE.Color(1, 1, 1) },
    uTopOut: { value: new THREE.Color(1, 1, 1) }, uBotOut: { value: new THREE.Color(1, 1, 1) },
    uDomeC: { value: new THREE.Vector2(0, 0) }, uDomeR: { value: new THREE.Vector2(0.5, 0.6) }, uVig: { value: 1 }, uAspect: BGU.uAspect,
  };
  const grade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: GU, depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: 'varying vec2 vS; void main(){ vS = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uTopIn, uBotIn, uTopOut, uBotOut; uniform vec2 uDomeC, uDomeR; uniform float uVig, uAspect;
      varying vec2 vS;
      void main(){
        vec2 n = vS * 2.0 - 1.0;
        float inside = 1.0 - smoothstep(0.86, 1.1, length((n - uDomeC) / uDomeR));
        float yi = clamp((n.y - uDomeC.y) / uDomeR.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 t = mix(mix(uBotOut, uTopOut, vS.y), mix(uBotIn, uTopIn, yi), inside);
        float v = length((vS - 0.5) * vec2(uAspect, 1.0));
        t *= mix(1.0, uVig, smoothstep(0.42, 1.05, v) * (1.0 - inside));
        gl_FragColor = vec4(t, 1.0);
      }`,
  }));
  grade.name = 'look-grade'; grade.frustumCulled = false; grade.renderOrder = 1e6;
  scene.add(grade);

  // —— 第 3 圈回光：经线对侧的玻璃上一颗小星（加色精灵，平时不画） ——
  const glintMat = new THREE.SpriteMaterial({ map: glintTexture(), color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const glintSpr = new THREE.Sprite(glintMat);
  glintSpr.name = 'look-glint'; glintSpr.visible = false; glintSpr.renderOrder = 11;
  {
    const ka = key ? Math.atan2(key.position.x, key.position.z) : 1.09;   // 钥匙 / 经线方位（dome 约定：方向 = (sin a, 0, cos a)）
    // 「对侧」按默认机位看：经线在画面右边，回光落在画面左边那片前玻璃上（以默认机位方位 0.32 为轴把经线镜像过去），约 40° 高。
    // 盒子和相机一起转，所以播放时它在画面上不动；放在前玻璃外表面，不会被罩内的树挡住
    // [globe·r12] 罩面上的点按统一的罩形参数取（水晶球：球面上仰角 0.7 → 约 40° 高，在左上那片玻璃上）
    const a = 2 * 0.32 - ka, el = 0.7;
    const rr = DOME.rx * Math.cos(el) * 1.01, yy = DOME.cy + DOME.ry * Math.sin(el);
    glintSpr.position.set(Math.sin(a) * rr, BASE_TOP + yy, Math.cos(a) * rr);
  }
  caseRig.add(glintSpr);
  const glints = [];   // { when, k, color }

  // —— 状态 ——
  let look = { ...LOOK_DEFAULT };
  const cur = {}; for (const k of NIGHT_KEYS) cur[k] = Array.isArray(NIGHT[0][k]) ? [...NIGHT[0][k]] : NIGHT[0][k];
  let from = snapshot(), toLap = 0, tStart = -1, tDur = 0, pendingLap = null;   // 过渡：从 from 到 NIGHT[toLap]
  let lapNow = 0, songOn = false, idleSince = null;
  let frost = 0, frostTarget = 0;
  let snowOfs = 0;
  let lastPropGlint = -9, answerSeen = false;

  /** 音频时钟上的时刻 → 本模块自己的时钟（音频上下文没解锁 / 挂起时音频时钟不走，包络全靠 dt 推进） */
  function toLocal(when) { return clock + (when == null ? 0 : Math.max(0, when - now())); }
  function snapshot() { const o = {}; for (const k of NIGHT_KEYS) o[k] = Array.isArray(cur[k]) ? [...cur[k]] : cur[k]; return o; }
  function blendInto(a, b, t) {
    for (const k of NIGHT_KEYS) {
      if (Array.isArray(b[k])) for (let i = 0; i < b[k].length; i++) cur[k][i] = lerp(a[k][i], b[k][i], t);
      else cur[k] = lerp(a[k], b[k], t);
    }
  }
  /** 从当前画面过渡到第 lap 圈：at = 开始时刻（音频时钟），dur 秒 */
  function goLap(lap, at = clock, dur = TRANS.lap) {
    lap = Math.max(0, Math.min(3, lap | 0));
    from = snapshot(); toLap = lap; tStart = at; tDur = Math.max(0.001, dur);
  }

  // —— 外观 ——
  const name = (arr, i) => arr[i] ?? arr[0];
  function applyLook() {
    const style = name(LOOK_STYLES, look.style);
    setWood(style);
    setMetal(METALS[STYLE_METAL[style]] || METALS.brass);
    if (key) setKeyHandle(key, name(LOOK_HANDLES, look.handle));
    const bg = name(LOOK_BGS, look.bg), C = BG_CONF[bg] || BG_CONF.warm;
    showBg(bg, C);
    setCaseEnvKind(C.env);                                                 // 精装环境图跟背景（没开精装时不做事）
    TU.uRoomC.value.set(C.room); TU.uWood0.value.set(C.wood[0]); TU.uWood1.value.set(C.wood[1]);
    TU.uSurf0.value.set(C.surf[0]); TU.uSurf1.value.set(C.surf[1]); TU.uSnow.value = C.snow; TU.uGrain.value = C.grain;
  }
  /** 不认识的下标按默认（链接里以后的新款，见 contract §9 LOOK_UNKNOWN） */
  function norm(l = {}) {
    const ok = (v, arr, d) => (Number.isInteger(v) && v >= 0 && v < arr.length ? v : d);
    return { style: ok(l.style, LOOK_STYLES, 0), handle: ok(l.handle, LOOK_HANDLES, 0), bg: ok(l.bg, LOOK_BGS, 0) };
  }

  // —— 每帧把当前夜色写到各处 ——
  const _v = new THREE.Vector3(), _r = new THREE.Vector3(), _c = new THREE.Vector3();
  function applyNight(dt) {
    const N = cur;
    SU.uAmb.value = base.amb * N.amb; SU.uMoonK.value = base.moon * N.moon; SU.uPoolK.value = base.pool * N.pool;
    BGU.uBgK.value = N.bgK; BGU.uBgTint.value.setRGB(...N.bgTint); BGU.uDawn.value = N.dawn;
    TU.uTableK.value = N.tableK; TU.uLeak.value = N.leak; TU.uDawnT.value = N.dawnT;
    GU.uTopIn.value.setRGB(...N.inTop); GU.uBotIn.value.setRGB(...N.inBot); GU.uTopOut.value.setRGB(...N.outTop); GU.uBotOut.value.setRGB(...N.outBot); GU.uVig.value = N.vig;
    wood.color.setRGB(...N.wood); wood.envMapIntensity = woodEnv0 * N.env;
    const m = currentMetal();
    if (m) { for (const x of METAL_MATS.main) x.envMapIntensity = m.env * N.env * (x.userData.envMul ?? 1); for (const x of METAL_MATS.dark) x.envMapIntensity = m.env * 0.375 * N.env * (x.userData.envMul ?? 1); }   // envMul：精装拉丝件（pedestal.js luxeKeyMats）
    if (snowfall) {
      const F = snowfall.userData.FX;
      snowOfs += dt * (N.snowSpeed - 1);
      F.uTimeOfs.value = snowOfs; F.uSizeK.value = N.snowSize; F.uFrac.value = N.snowFrac; F.uSparkle.value = N.sparkle;
    }
    if (snowRing) snowRing.userData.uRingSpark.value = N.ring;
    if (motes && motesC0) motes.material.uniforms.uC.value.copy(motesC0).multiplyScalar(N.motes);
    if (domeG) { const U = domeG.userData.U; U.uFootWarm.value.w = N.foot * 0.9; U.uFrost.value = frost; U.uSTime.value = clock; if (U.uEnvK) U.uEnvK.value = N.env; }
    const LX = domeG && domeG.userData.luxe;                               // 精装：绿环反射、台面焦散跟夜色（焦散随房间光、罩内漏光）
    if (LX) { if (LX.foot) LX.foot.uEnvK.value = N.env; if (LX.caustic) LX.caustic.uK.value = 0.55 * N.tableK + 0.45 * N.leak; }
  }
  function updateDomeEllipse() {
    // 罩心投影 + 半径（屏幕右方向量出横半径、罩顶量出竖半径）
    caseRig.updateMatrixWorld();
    _c.set(0, BASE_TOP + (DOME.globe ? DOME.c : DOME.H * 0.42), 0).applyMatrix4(caseRig.matrixWorld);   // [globe·r12] 水晶球：球心、球半径
    _v.copy(_c).project(camera);
    _r.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar((DOME.Req || RD) * 1.01).add(_c).project(camera);
    const top = new THREE.Vector3(0, BASE_TOP + DOME.H, 0).applyMatrix4(caseRig.matrixWorld).project(camera);
    GU.uDomeC.value.set(_v.x, _v.y);
    GU.uDomeR.value.set(Math.max(0.05, Math.abs(_r.x - _v.x)), Math.max(0.05, Math.abs(top.y - _v.y) * 1.05));
    // [fb·12-06] 背景不再按屏幕挪视差：摄影棚是真 3D 的，参照机位每帧跟着当前方位（updateRef）
    BGU.uAspect.value = camera.aspect;
    if (curC && curC.v && portrait() !== curP) showBg(null, curC);   // [art·12-09] 转屏跨过横竖：换另一套图
    updateRef();
  }

  // —— 总线 ——
  const offs = [];
  const on = (ev, fn) => { if (ctx.bus && ev) { ctx.bus.on(ev, fn); offs.push(() => ctx.bus.off(ev, fn)); } };
  on(BUS.LAP, (e) => {
    songOn = true; idleSince = null;
    const lap = (e && e.laps === 1) ? 0 : (e ? e.stage ?? e.lap : 0);   // [声音重做] 拧 2 / 3 圈：按这一圈用的是四圈里的哪一圈（stage）走「一首歌像一天」
    pendingLap = { lap, at: toLocal(e && e.when) };
  });
  on(BUS.SONG_START, () => { songOn = true; idleSince = null; });
  on(BUS.SONG_END, (e) => { songOn = false; pendingLap = { lap: 0, at: toLocal(e && e.when) + TRANS.backDelay, dur: TRANS.back }; });
  on(BUS.LOOK, (e) => { if (e && e.look) api.set(e.look); });
  on(BUS.MUSIC, (e) => {
    if (!e) return;
    if (e.type === 'seg' && e.mode) api.setMinor(e.mode === 'minor');
    else if (e.type === 'answer') { answerSeen = true; if (lapNow === 2) api.glint({ when: e.when }); }
    else if (e.type === 'prop' && lapNow === 2 && !answerSeen && !e.silent) {
      // E 还没发 answer 事件时的替补：第 3 圈每件立件唱完后约半拍回光一下（至少隔 0.8 秒）
      const w = (e.when ?? now()) + 0.25;
      if (w - lastPropGlint > 0.8) { lastPropGlint = w; api.glint({ when: w, k: 0.8 }); }
    }
  });

  const api = {
    NIGHT,
    set(l) { look = norm({ ...look, ...l }); applyLook(); return look; },
    get() { return { ...look }; },
    /** 手动定夜色：lap 0..3；u 0..1 是从上一圈过渡过来的进度（u = 1 直接到位） */
    setNight(lap, u = 1) {
      lap = Math.max(0, Math.min(3, lap | 0)); lapNow = lap;
      const prev = NIGHT[Math.max(0, lap - 1)];
      blendInto(prev, NIGHT[lap], clamp01(u));
      from = snapshot(); toLap = lap; tStart = -1; pendingLap = null;
    },
    setMinor(on) { frostTarget = on ? 1 : 0; },
    /** 第 3 圈答句的回光：when 音频时钟（省略 = 立刻）、k 强度 0..1、color 回光色（默认暖白；C2 接管时可传奇观色） */
    glint({ when = null, k = 1, color = null } = {}) { glints.push({ when: toLocal(when), k, color }); },
    /** 当前夜色（调试） */
    get night() { return { lap: lapNow, ...snapshot() }; },
    update(dt) {
      clock += dt;
      const t = clock;
      // 歌停了（没有 song:end 的情况，比如中途停下）：2 秒后回到入夜
      const m = typeof ctx.music === 'function' ? ctx.music() : ctx.music;
      if (m && m.state === 'idle' && lapNow !== 0 && !pendingLap) { if (idleSince == null) idleSince = clock; else if (clock - idleSince > 2) { pendingLap = { lap: 0, at: t, dur: TRANS.back }; idleSince = null; } }
      else if (!m || m.state !== 'idle') idleSince = null;
      if (pendingLap && t >= pendingLap.at - 1e-3) { lapNow = pendingLap.lap; goLap(pendingLap.lap, t, pendingLap.dur || TRANS.lap); pendingLap = null; }
      if (tStart >= 0) {
        const k = smooth((t - tStart) / tDur);
        blendInto(from, NIGHT[toLap], k);
        if (k >= 1) tStart = -1;
      }
      frost += (frostTarget - frost) * (1 - Math.exp(-dt * 3 / TRANS.minor));
      if (Math.abs(frostTarget - frost) < 1e-3) frost = frostTarget;
      applyNight(dt);
      updateDomeEllipse();
      // 回光
      let gk = 0, gc = null;
      for (let i = glints.length - 1; i >= 0; i--) {
        const g = glints[i], a = t - g.when;
        if (a < 0) continue;
        if (a > 1.2) { glints.splice(i, 1); continue; }
        const e = g.k * (a < 0.05 ? a / 0.05 : Math.exp(-(a - 0.05) / 0.28));
        if (e > gk) { gk = e; gc = g.color; }
      }
      glintSpr.visible = gk > 0.004;
      if (glintSpr.visible) {
        glintMat.opacity = Math.min(1, gk);
        glintMat.color.set(gc || '#fff1dc').multiplyScalar(1.6);
        glintSpr.scale.setScalar(0.9 + 0.7 * gk);
      }
    },
    dispose() {
      for (const f of offs) f();
      scene.remove(bgMesh); scene.remove(grade); caseRig.remove(table); caseRig.remove(glintSpr);
      for (const o of [bgMesh, grade, floorM, wallM]) { o.geometry.dispose(); o.material.dispose(); }
      for (const t of Object.values(BGTEX)) t.dispose();
      for (const t of [...Object.values(IMG), ...Object.values(LQ)]) if (t) t.dispose();
      FLAT.dispose();
      setGlassRoom(null);                                                   // [glass·p26] 罩子回到原来的环境图反射
      glintMat.map.dispose(); glintMat.dispose();
      scene.background = prevBackground;
      for (const o of contactDisc) o.visible = true;
      SU.uAmb.value = base.amb; SU.uMoonK.value = base.moon; SU.uPoolK.value = base.pool;
      if (SU.uPoolAmber) SU.uPoolAmber.value = 0;
    },
  };
  api.set(ctx.look && typeof ctx.look === 'object' && !ctx.look.set ? ctx.look : LOOK_DEFAULT);
  applyNight(0);
  updateDomeEllipse();
  return api;
}
