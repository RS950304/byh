// 《八音盒》新版入口：lab 的刷 + 摆 + 半球罩，接上转动、钥匙上弦、音乐、经线、第三版编码（M1）；
// M2 起是各线的集成壳（G）：松手求值 → diff → 总线 react:result → 演出 / 音乐；各线模块按 docs/m2-contract.md §10 挂进来，缺了就降级。
//
// 转动的做法（见 README「转动」）：地形和立件永远不动（岛坐标 = 世界坐标），
// 把「相机 + 底座 / 罩子 / 钥匙 / 经线（caseRig）+ 月光 + 落雪 + 底座环境反射」一起绕 y 轴转 α，等效成岛在罩里转 −α。
//   α(pos) = KEY_THETA − pos·2π/32      KEY_THETA = 钥匙在盒子坐标里的方位角 atan2(z, x)
//   ⇒ 经线在岛坐标里的方位角 θline(pos) = pos·2π/32，pos = k 时第 k 拍（θk = k·2π/32）正好在线上。
//   ⇒ 岛相对盒子的 rotation.y = −α 随 pos 增大：前景从左往右走向钥匙一侧的经线。
import * as boot from './boot.js';                // [P2 启动] 加载屏进度 / 打点 / 退路；放第一个：它最先执行
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Terrain, RI, BASE_TOP, RD } from '../../lab/terrain.js';
import { GrowField, Grass, Flowers, Bushes } from '../../lab/foliage.js';
import { BankStones, CliffRocks, RimStones } from '../../lab/cliff.js';
import { makeTree, makeMossStone, makeLamp, makeSnowman, PropPreview, propProfile, propFits } from '../../lab/props.js';
import { initCaseEnv } from '../../lab/pedestal.js';
import { makeBase, makeDome, makeSnowRing, makeSnowfall, makeLampMotes, setLuxe, DOME, glassR, floorY, hitCase } from '../../lab/dome.js';   // [resize·r12] glassR；[scene·r2] hitCase（罩子 / 底座的解析拾取）
import { luxeBakes } from '../../lab/luxe.js';   // [P2 启动]
import { CameraRig, propBounds, SHOTS } from '../../lab/camera.js';
import { makeFlowerAtlas, makeWoodTexture, makeGlowTexture, makeBackground } from '../../lab/textures.js';
import { PAL, easeOutBack, clamp } from '../../lab/util.js';
import { runRandom, RANDOM_KINDS } from '../../lab/demo.js';
import { runDemo2, DEMO2_NOTES } from './demo2.js';
import { AutoDeco } from '../../lab/autodeco.js';
import { SHADE, rampGround, BRUSH, loadBrush } from '../../lab/shade.js';
import { createAudio, IS_IOS } from '../audio/index.js';
import { createStubMusic, createStubStage } from './stubs.js';
import { quantize, rebuild, groundAt } from './data/grid.js';
import { encodeBox3, decodeBox3, R_Q, YAW_N, STEPS, PROP_KINDS, MAX_PROPS, quantSize } from './data/codec3.js';   // [resize·r12] quantSize
import { KIND_BUILT, KIND_NAME, BUS, STORE, LOOK_DEFAULT, LOOK_STYLES, PROP_SIZE } from './contract.js';   // [resize·r12] KIND_NAME、PROP_SIZE
import { createResize } from './ui/resize.js';   // [resize·r12] 选中立件 · 调大小（控制柄 + 小明信片）
import { createBus, readFlags, loadLines, mountAll, updateAll } from './ui/mount.js';
import * as reactStub from './ui/react-stub.js';
import { createRings } from './ui/rings.js';
import { createSnowFx } from './ui/snowfx.js';
import { initOnboard } from './ui/onboard.js';
import { initEggs } from './ui/eggs.js';
import { createHowto } from './ui/howto.js';
import { createWelcome } from './ui/welcome.js';   // [fb·p2a] 欢迎卡 / 换景（取代「更多」里的示范；选款并进「外观」「背景」页签，picker.js 退役）
import { PRESETS } from './data/presets.js';       // [fb·p2a] 现成盒（礼物编码）
import { initGuests } from './ui/guest.js';
import { createToolbar } from './ui/toolbar.js';
import { createDock } from './ui/dock.js';   // [ui·r12] 冬夜玻璃 · 明信片界面：页签、横排明信片、气泡、给相机量界面占位
import { createReceive } from './ui/receive.js';
import { createSongUi } from './ui/song.js';   // [melody] 选歌 + 放下试听（E 旋律版 §8.2 / §7.1）
import { mountPersona } from './persona/ui.js';   // [persona]
import { createHang } from './ui/hang.js';   // [hang] S-p1：星星挂树顶
import { createXA } from './ui/xa.js';       // [xA] 扩展线 A：放下轻弹 + 粒子、小鸟的动作、灯串提示
import { createTouch } from './fx/touch.js';  // [edit·b3] 动手反馈：笔迹余晖、白刷、落定音、落地波纹 + 铃、放不下的小签、震动
import { createCamDir } from './camdir.js';    // [cam·B4/F3] 镜头调度：手机拿起工具凑近、收礼四圈四镜（同一套相机过渡）
import { createFaceChip } from './ui/facechip.js';   // [cam·F2]「设为 TA 的第一眼」小签
import { mountHand } from './ui/hand.js';      // [gift·b5] 亲手痕迹：金粉圈、写信页小结、收礼端暖金落光和「亲手摆的」一行
import { handMarks } from './data/hand.js';    // [gift·b5]
import { createWarmup, createEarlyCompile } from './warmup.js';      // [P2 启动] 首帧编译 + 后台编译
import { earlyEnvelope } from './boot-envelope.js';   // [p21·加载] 收礼页：信封先出在加载屏上，揭开时滑到桌上
import { createCompanion, preloadCompanion, squirrelShape } from './companion/index.js';   // [companion] 底座台面上跟着盒子转速蹦跳的雪地松鼠（陪伴与封存仪式设计 §A；ritual.md §4c）
import { mountRitual, isWide, recvEnvW } from './ritual/index.js';   // [fb·p2b] isWide：收礼 / 完成页左右布局的判断，取景同一个
import { giftText, giftTitle } from './ui/gift-share.js';   // [fb·p1] 复制文案 / 页面标题          // [ritual] 写信 + 封存仪式 + 收礼拆封（同上 §B）
import { readPerf, BloomDeferred, FinalPass, createPacer, releaseGroup, legacyChain } from './perf.js';   // [perf] 性能线：后期链合并、帧节奏、动态分辨率（?perf=off 全关）

const qs = new URLSearchParams(location.search);
const CAPTURE = qs.has('capture');
BRUSH.defer = true;                                    // [perf·12-06] 笔触贴图等叶片、松鼠到了再取（见下面「贴图」）
const coarse = matchMedia('(pointer: coarse)').matches;
const LOW = qs.get('q') === 'low' || (qs.get('q') !== 'high' && (coarse || Math.min(innerWidth, innerHeight) < 600 || (navigator.hardwareConcurrency || 8) <= 4));
preloadCompanion(LOW);                                 // [p24·加载] 松鼠几何（烘焙好的那一款，或 N4D 雕刻件）现在就开始下，和其余资源并行
const TAU = Math.PI * 2, BEAT_A = TAU / STEPS, Y = new THREE.Vector3(0, 1, 0);
const STORE_KEY = STORE.BOX;
const FLAGS = readFlags(qs, CAPTURE);
const PERF = readPerf(qs);                             // [perf]
// [p24·加载] 真机测速浮层：?perf=show（可和别的 perf 开关并写，如 ?perf=show,-post）才动态加载 perf-overlay.js；不带参数的正常用户一行都不执行
const perfRef = { renderer: null };
if ((qs.get('perf') || '').split(',').map((x) => x.trim()).includes('show')) import('./perf-overlay.js').then((m) => m.mountPerfOverlay({ getRenderer: () => perfRef.renderer })).catch((e) => console.warn('[perf] 浮层没加载上', e));
GrowField.local = PERF.brush;                          // [perf] lab/foliage.js GrowField local recompute
const MIN_CAM_DIST = 10.5;                             // 相机最近距离（原 6，滚轮能推进灌木里；Fable 评审）
const TREE_SCALE = 0.8;                                // 小松缩到 0.8 倍（设计稿 §5、§7.1；D2 的 makeTree opts.scale）
const TREE_SNOWTOP = 0.75;                             // 小松雪顶：F 给正式值之前的占位（协调人 11-30）
// —— 三态（第一阶段，12-02 用户拍板 R2/R3/R4/R15）——
//   make    做：工具栏在，默认工具「看」（拖 = 转视角，什么都不改）；选了刷子 / 立件才编辑。只在停着的时候能改。
//   listen  听：拧了钥匙（拧满整首、轻拧一圈都算，12-02 用户改判）= 演出。锁编辑、工具栏收成只剩「看」（带进度环）；
//           放完或按住钥匙 0.4 秒停下 → 回到 make。
//   receive 收：打开礼物链接。没有工具栏，署名 + 一句话，只能看、转、拧钥匙；听完出「我也做一个」。不存盘、不弹「怎么玩」。
const KEY_STOP_MS = 400;
const WELCOME_ONCE = 'musicbox.v2.welcomeOnce';          // [fb·p2a] 收礼人点「我也做一个」→ 下一页出一次欢迎卡                               // R15：放歌中按住钥匙 0.4 秒才停，点一下不停

// 构建目标是 es2020（不支持顶层 await），整个启动过程放进 main()
async function main() {
  // —— 音乐 / 经线模块：目录里同时有 index.js 和 README.md 才算交付，否则用桩（?stub=all|music|stage 强制用桩） ——
  const MOD_JS = import.meta.glob(['./music/index.js', './stage/index.js']);
  const MOD_MD = import.meta.glob(['./music/README.md', './stage/README.md'], { query: '?raw', import: 'default' });
  const FORCE_STUB = qs.get('stub') || '';
  async function loadModule(name) {
    if (FORCE_STUB === 'all' || FORCE_STUB === name) return null;
    const js = MOD_JS[`./${name}/index.js`], md = MOD_MD[`./${name}/README.md`];
    if (!js || !md) return null;
    try { return await js(); } catch (e) { console.info(`[v2] ${name} 模块加载失败，改用桩：`, e); return null; }
  }
  const [musicMod, stageMod, lines] = await Promise.all([loadModule('music'), loadModule('stage'), loadLines(qs)]);
  boot.mark('lines'); boot.stage('scene', 0.1);
  const react = lines.react || reactStub;               // A 线求值器；没交付时用壳的桩（只有 N1 N2 N4 N10 N17 和两类差一点）
  const bus = createBus();
  // 打开的是礼物链接 → 收礼状态（?edit 强制做：开发 / 送礼人自己接着改）
  const fromHash = location.hash.length > 1 ? decodeBox3(location.hash) : null;
  let appState = fromHash && fromHash.ok && !qs.has('edit') ? 'receive' : 'make';
  const editable = () => appState === 'make';
  // [p24·加载] 收礼页建场景时，几段长的同步计算之间让主线程走一帧（加载屏上的信封可以拆、可以读：拆信动画、点击要跟手）。
  //   只是让一帧（boot.breathe：rAF + setTimeout），不改任何计算、不改顺序；做礼物那一侧返回 null，照旧连着建
  const yieldR = () => (appState === 'receive' ? boot.breathe() : null);
  let letterState = null;                              // 链接里的信（codec3 扩展 LETTER：{ to, text, from }）；原样带回再编码，链接逐字节不变
  const earlyEnv = appState === 'receive' ? earlyEnvelope({ letter: fromHash.box.letter || null, seal: fromHash.box.seal || null }) : null;   // [p21·加载]

  // —— 渲染器 ——
  // [p21·加载] 上下文多半已经在 v2.html 的内联脚本里建好（模块下载期间）：three 对同一块画布 getContext 拿到的就是它，参数两边要一致。
  //   还没建（模块来得比加载屏第一帧还快）：先让加载屏画出来再建——建上下文是一整段同步阻塞，以前加载屏的第一帧要等它 1–2 秒
  if (earlyEnv) await earlyEnv.ready;                  // [p21·加载] 收礼页：先让信封出来（纸纹、蜡池图到了、淡入那一帧交出去），再去做下面那段阻塞的
  await boot.breathe();
  const canvas = document.getElementById('c');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE }); }
  catch (e) { boot.fail(window.WebGL2RenderingContext ? 'noctx' : 'nogl', e); return; }   // [P2 启动] 没有 WebGL 2 / 建不出上下文：给一句话，不黑屏
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); boot.fail('lost'); }, false);
  perfRef.renderer = renderer;                         // [p24·加载] 测速浮层读 WebGL 版本、显卡、扩展、程序数
  // 后期链要渲染到半浮点目标（EXT_color_buffer_half_float / _float）；没有就退到 8 位、关泛光（画面略平，但不黑屏）
  const HALF_OK = !!(renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
  renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  if (!lines.look) scene.background = makeBackground();   // 背景归 F 的 look（暖光斑 / 深蓝）；look 不在时才用 lab 的旧背景
  const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.5, 1000);   // [fb·12-07] 远平面 200 → 1000：背景摄影棚半径 400（手机机位 ~105 远也在棚里）

  // —— 跟着盒子转的一组：底座（含钥匙）、罩子、罩脚雪圈、飞雪、经线（stage 挂进来） ——
  const caseRig = new THREE.Group();
  caseRig.name = 'caseRig';
  scene.add(caseRig);

  // —— 光 ——
  const hemi = new THREE.HemisphereLight('#8a9ad6', '#3a3450', 2.3);
  scene.add(hemi);
  const MOON_CASE = new THREE.Vector3(-9, 15, 6);   // 月光在盒子坐标里的位置（与 lab 相同）
  const moon = new THREE.DirectionalLight('#c3d0f5', 2.4);
  moon.position.copy(MOON_CASE);
  moon.castShadow = true;
  moon.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
  const sc = moon.shadow.camera; sc.left = -9.5; sc.right = 9.5; sc.top = 9.5; sc.bottom = -9.5; sc.near = 2; sc.far = 40;
  moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.03; moon.shadow.radius = 3;
  scene.add(moon);
  SHADE.setMoon(moon);
  const lampLights = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight(PAL.lamp, 0, 6.5, 1.5); l.position.set(0, -20, 0); scene.add(l); return l; });

  // —— 贴图（lab/tex 下的手绘叶片） ——
  boot.mark('renderer');
  const early = createEarlyCompile(renderer, camera);   // [p21·加载] 边建边编：建场景的几个节点上，把已建好的材质先发出去并行编（warmup.js）
  const atlas = makeFlowerAtlas(), woodTex = makeWoodTexture(), glowTex = makeGlowTexture();
  boot.mark('canvasTex');
  // [perf·12-06] WebP（RGB q90 + 无损透明通道）：1k 两张 1.9MB → 0.3MB，开场首屏要等它们。
  //   电脑：先用手机那套 512（两张 0.13MB）揭开，揭开后后台取 1k、到了原地换上（同一个贴图对象，材质、程序都不动）；
  //   取到过一次就记一笔（多半已在浏览器缓存里），下次直接用 1k，不再先糊后清。手机只用 512。
  const TEX = {
    pine: new URL('../../lab/tex/leaf_pine_512.webp', import.meta.url).href, bush: new URL('../../lab/tex/leaf_bush_512.webp', import.meta.url).href,
    pineHi: new URL('../../lab/tex/leaf_pine_1k.webp', import.meta.url).href, bushHi: new URL('../../lab/tex/leaf_bush_1k.webp', import.meta.url).href,
  };
  const HI_KEY = 'mb.leaf1k';
  let hiSeen = false; try { hiSeen = localStorage.getItem(HI_KEY) === '1'; } catch (e) { /* 隐私模式 */ }
  const hiFirst = !LOW && hiSeen;
  const texLoader = new THREE.TextureLoader();
  const loadTex = (url) => texLoader.loadAsync(url).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; });
  const [leafTex, bushTex] = await Promise.all([loadTex(hiFirst ? TEX.pineHi : TEX.pine), loadTex(hiFirst ? TEX.bushHi : TEX.bush)]);
  boot.mark('textures'); boot.stage('scene', 0.3);
  preloadCompanion().finally(loadBrush);               // [perf·12-06] 叶片到了、松鼠也到了 → 才取笔触贴图（揭开前还有好几秒编译，来得及）
  if (!LOW && !hiFirst) {
    const ld = new THREE.ImageLoader();
    const swap = (tex, url) => ld.loadAsync(url).then((img) => { tex.dispose(); tex.image = img; tex.needsUpdate = true; });   // 尺寸变了：先放掉旧的显存再传
    boot.revealed.then(() => Promise.all([swap(leafTex, TEX.pineHi), swap(bushTex, TEX.bushHi)]))
      .then(() => { try { localStorage.setItem(HI_KEY, '1'); } catch (e) { /* 无 */ } boot.mark('leafHi'); })
      .catch((e) => console.warn('[perf] 1k 叶片没取到，继续用 512：', e));
  }

  // —— [p24·加载 ⑤ D1] 精装开关 + 环境图：原在「底座、罩子、雪」那段开头，原样挪到地形之前 ——
  //   环境图（PMREM）要同步编、同步画：先在大程序发出去之前做完（免得排在它们后面等）；挪上来之后，地形、散布层一建好就能立刻把
  //   统一着色、地面这两个最慢的程序发出去（以前要等环境图、底座、罩子都建完）。setLuxe 只改底座高度 DOME.BH，地形、散布层不读它
  // 精装器物（第七轮）：?ff=luxe 全开，子开关 luxeEnv / luxeBase / luxeGlass / luxeFoot 可单开单关（写明的子开关优先）；
  // 没写时取 FLAG_DEFAULTS（R11：环境 / 底座钥匙 / 罩脚环默认开；玻璃桌面开、手机关；焦散关）。必须在建底座、罩子之前
  const lx = (k) => (FLAGS._forced.has(k) ? FLAGS[k] : FLAGS.luxe || FLAGS[k]);
  const glassOn = FLAGS._forced.has('luxeGlass') || FLAGS.luxe ? lx('luxeGlass') : FLAGS.luxeGlass && !LOW;
  const LUXE_ON = setLuxe({ env: lx('luxeEnv'), base: lx('luxeBase'), glass: glassOn, foot: lx('luxeFoot'), caustic: FLAGS.luxeCaustic, low: LOW });
  initCaseEnv(renderer);
  boot.mark('env');
  await yieldR();                                      // [p24·加载] 收礼页：环境图之后让一帧
  // —— 地形与散布层 ——
  const terrain = new Terrain();
  scene.add(terrain.ground, terrain.water, terrain.skirt);
  rampGround(terrain.ground.material);
  const field = new GrowField(terrain);
  await yieldR();                                      // [p24·加载] 收礼页：地形建完让一帧
  const grass = new Grass(terrain, field, LOW ? 0.42 : 1, { ...(LOW ? { blades: 8, segments: 2, widthMul: 1.6 } : {}), tier: FLAGS.grassB ? 'B' : FLAGS.grassOld ? 'old' : 'A' });
  // [p24·加载] 收礼页：散布层一层一层建，每层之间让主线程走一帧（yieldR 见上）
  await yieldR();
  const flowers = new Flowers(terrain, field, atlas, LOW ? 0.6 : 1);
  await yieldR();
  const bank = new BankStones(terrain, LOW ? 0.6 : 1);
  await yieldR();
  const cliff = new CliffRocks(terrain, LOW ? 0.6 : 1);
  await yieldR();
  const rim = new RimStones(terrain);
  await yieldR();
  const bushes = new Bushes(terrain, bushTex, LOW ? 0.6 : 1);
  await yieldR();
  const deco = new AutoDeco(terrain);
  const layers = [deco, grass, flowers, bank, cliff, rim, bushes];
  for (const l of layers) scene.add(l.mesh);
  boot.mark('layers'); boot.stage('scene', 0.6);
  early(scene);                                        // [p24·加载 ⑤ D1] 地面、水、草花石头（统一着色）这几个最慢的程序一建好就发出去编
  await boot.breathe();                                // [p21·加载] 让加载屏走一帧（边建边编从下面的环境图之后开始：PMREM 要同步编、同步画，别让它排在大程序后面等）

  // —— 底座、罩子、雪 ——（[p24·加载] 精装开关、环境图挪到了地形之前，见那里）
  const base = makeBase(woodTex); caseRig.add(base);
  await yieldR();
  const snowRing = makeSnowRing(); caseRig.add(snowRing);
  const dome = makeDome(); caseRig.add(dome);
  const snowfall = makeSnowfall(LOW ? 90 : 200); caseRig.add(snowfall);
  const motes = makeLampMotes(LOW ? 40 : 72); scene.add(motes);
  boot.mark('case'); boot.stage('scene', 0.7);
  early(scene); await boot.breathe();                  // [p21·加载] 地面、水、草、底座、罩子这几个大程序先发出去编
  const key = base.userData.key;
  key.rotation.order = 'YXZ';                          // 先绕钥匙自己的轴（局部 x）转，再按方位摆
  const KEY_AZ = Math.atan2(key.position.x, key.position.z);   // 钥匙方位（camera.js / art.md 的 az 约定：方向 = (sin, 0, cos)），≈1.09
  const KEY_THETA = Math.PI / 2 - KEY_AZ;                      // 同一方位的 atan2(z, x)，≈0.481
  // 底座、钥匙的清漆 / 黄铜反射影棚环境图：环境也属于「盒子外的世界」，跟着转，底座看起来才是静止的
  const envMats = new Set();
  base.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.envMap) envMats.add(m); });   // 精装钥匙座是材质数组

  // —— 立件 ——
  await preloadCompanion();                            // [fb·12-06] 小松鼠的立件外形要 N4D 形体（和叶片一起在下，这里通常早到了）
  const PROP_MAKERS = {
    tree: () => makeTree(leafTex, 3, { density: LOW ? 0.6 : 1, scale: TREE_SCALE, snowTop: TREE_SNOWTOP }),
    stone: () => makeMossStone(5),
    lamp: () => makeLamp(glowTex),
    snowman: () => makeSnowman(),
    squirrel: () => squirrelShape(THREE, LOW),         // [fb·12-06] 小松鼠：这里只是静态外形，摆下后由 companion 挂上真的那只（bindSquirrel）
  };
  // D1 / D2 的 builder（约定 §7）：文件和导出名都在才登记；o = { palette }（礼物盒配色 = (拍 + 音高带) % 3，由壳给）
  const D_BUILDERS = { gift: ['gift', 'buildGift'], star: ['star', 'buildStar'], lily: ['lily', 'buildLily'], guest: ['guest', 'buildGuest'], lights: ['lights', 'buildLights'], bird: ['bird', 'buildBird'], cottage: ['cottage', 'buildCottage'], plum: ['plum', 'buildPlum'] };   // [xA] 灯串、小鸟；[scene·r2] 小木屋、糖梅树（主题大件）
  for (const [kind, [file, fn]] of Object.entries(D_BUILDERS)) {
    const b = lines.props[file] && lines.props[file][fn];
    if (typeof b === 'function') PROP_MAKERS[kind] = (o = {}) => b({ seed: 1, low: LOW, palette: o.palette ?? 0, glowTex });
  }
  /** 链接里有、但本页没有 builder 的种类：放一个空组占位（不显示），保证再编码逐字节不变 */
  const PLACEHOLDER = () => { const g = new THREE.Group(); g.userData.height = 0.3; g.userData.placeholder = true; return g; };
  /** 工具栏能不能选：有 builder、编码认识、约定标了已交付（?ff=kinds 跳过最后一条，给 D 线自测） */
  const canPick = (kind) => !!PROP_MAKERS[kind] && PROP_KINDS.includes(kind) && (KIND_BUILT[kind] || FLAGS.kinds);
  /** 音高带（任务书约定）：0 最外圈最低，7 最里圈最高 */
  const bandOf = (r) => clamp(Math.floor(((6.6 - r) / (6.6 - 1.0)) * 8), 0, 7);
  /** 放下时的吸附：角度到最近的拍 θk = k·2π/32，半径只按编码精度 R_Q 取整（≤0.015，看不出来） */
  function snapPlace(x, z) {
    const r = Math.round(Math.hypot(x, z) / R_Q) * R_Q, k = Math.round(Math.atan2(z, x) / BEAT_A), th = k * BEAT_A;
    return { x: r * Math.cos(th), z: r * Math.sin(th), r, step: ((k % STEPS) + STEPS) % STEPS, band: bandOf(r) };
  }
  const quantYaw = (y) => (Math.round((y / TAU) * YAW_N) / YAW_N) * TAU;
  const props = [];
  let nextId = 1;
  /**
   * [p21·加载] 量尺寸用的那一件不再白建：放置检查（preview.profile）和埋地那截（belowProf）以前各自另建一件只为读顶点，
   *   摆示范盒时每种立件因此多建一到两件（手机 4× 降速合计约 1.2 秒）。现在两处共用一件「量具」，量完它就是下一件真放下去的那件
   *   （builder 都是固定种子，建出来逐顶点相同；礼物盒按位置换配色，只有配色 0 的位置才拿它）。拿走后再要量就另建一件，结果不变。
   */
  const _measure = new Map();
  const measureObj = (kind) => { if (!_measure.has(kind)) _measure.set(kind, PROP_MAKERS[kind]()); return _measure.get(kind); };
  const makeGroup = (type, s) => {
    const palette = (s.step + s.band) % 3, spare = _measure.get(type);
    if (spare && (palette === 0 || !D_BUILDERS[type])) { _measure.delete(type); return spare; }
    return (PROP_MAKERS[type] || PLACEHOLDER)({ palette });
  };
  // [resize·r12] 立件大小（只是外观：不进求值 / 编曲 / 人格）。p.size = { s 整体, w 宽, h 高 }，p.uw = s·w、p.uh = s·h；
  //   组缩放 = 罩内净空 fitScale × 弹出 / 消失的 k ×（uw, uh, uw）。滋长 ×1.25 在组里面的子件上（lab/props.js），三者相乘、互不覆盖。
  const ONE_SIZE = Object.freeze({ s: 1, w: 1, h: 1 });
  let resizeUi = null;                                 // 选中 + 控制柄 + 小卡（工具与 UI 段里建）
  const isOneSize = (z) => !z || (z.s === 1 && z.w === 1 && z.h === 1);
  function setSizeOf(p, z) { p.size = isOneSize(z) ? ONE_SIZE : Object.freeze({ s: z.s ?? 1, w: z.w ?? 1, h: z.h ?? 1 }); p.uw = p.size.s * p.size.w; p.uh = p.size.s * p.size.h; }
  function setPropScale(p, k = 1) { const f = p.fitScale * k; p.g.scale.set(f * p.uw, f * p.uh, f * p.uw); }
  /** 灯晕 / 星芒是精灵：组缩放不等比时会被拉成椭圆。画之前把它世界矩阵 x、y 两列的长度换成两者的几何平均（等比时不动） */
  function roundSprites(g) {
    g.traverse((o) => {
      if (!o.isSprite || o.userData.rzRound) return;
      o.userData.rzRound = true;
      const prev = o.onBeforeRender;
      o.onBeforeRender = function (...a) {
        prev.apply(this, a);
        const e = this.matrixWorld.elements, lx = Math.hypot(e[0], e[1], e[2]), ly = Math.hypot(e[4], e[5], e[6]);
        if (!(lx > 0 && ly > 0) || Math.abs(lx - ly) < 1e-5 * (lx + ly)) return;
        const m = Math.sqrt(lx * ly);
        for (let i = 0; i < 3; i++) { e[i] *= m / lx; e[4 + i] *= m / ly; }
      };
    });
  }
  function addProp(type, x, z, yaw = null, pop = true, id = null, size = null) {   // [resize·r12] size
    const s = snapPlace(x, z);
    const g = makeGroup(type, s);
    g.userData.type = type;
    g.rotation.y = quantYaw(yaw ?? (type === 'snowman' || type === 'gift' || type === 'squirrel' || type === 'cottage' ? Math.atan2(camera.position.x - s.x, camera.position.z - s.z) : Math.random() * TAU));
    g.position.set(s.x, terrain.height(s.x, s.z), s.z);
    const p = { id: id ?? nextId++, type, kind: type, g, x: s.x, z: s.z, r: s.r, step: s.step, band: s.band, yaw: g.rotation.y, t: pop ? 0 : 1, dying: false, breath: 0, fitScale: 1, growMax: 1 };
    if (id != null) nextId = Math.max(nextId, id + 1);
    setSizeOf(p, size);                                // [resize·r12]
    roundSprites(g);
    applyGrowFit(p);
    if (pop) g.scale.setScalar(0.001); else setPropScale(p);
    scene.add(g);
    props.push(p);
    if (type === 'squirrel') bindSquirrel();
    bus.emit(BUS.PROP_ADD, { id: p.id, kind: type });
    return p;
  }
  /**
   * [fb·12-06] 小松鼠最多一只：companion（会跳、会演封存那几段的那只）挂到第一件活着的 squirrel 立件上，那件的静态外形藏起来。
   * 加 / 拿走 / 撤销之后、以及 companion 建好时调一次。链接里万一有第二只：它只显示静态外形。
   */
  let compRef = null;
  function bindSquirrel() {
    if (!compRef) return;
    const p = props.find((q) => q.type === 'squirrel' && !q.dying);
    if (!p) { compRef.detach(); return; }
    if (compRef.host === p.g) return;
    compRef.detach();
    for (const c of p.g.children) if (c.userData.sqShape) c.visible = false;
    compRef.attach(p.g);
  }
  /** 拖着换地方：同一件（id、朝向不变），落到 s（已吸附 / 让位过）。礼物盒配色跟位置走，要换一个组 */
  function relocate(p, s) {
    const riders = hang.ridersOf(p);                   // [hang] 挪树：挂在它树顶的星一起挪（同一次撤销）
    Object.assign(p, { x: s.x, z: s.z, r: s.r, step: s.step, band: s.band });
    if (p.type === 'gift') {
      const g = makeGroup(p.type, s);
      g.userData.type = p.type; g.rotation.y = p.yaw; g.scale.copy(p.g.scale);
      roundSprites(g);                                 // [resize·r12]
      dropGroup(p.g); scene.add(g); p.g = g;
    }
    p.g.position.set(s.x, terrain.height(s.x, s.z), s.z);
    applyGrowFit(p);
    if (p.t >= 1) setPropScale(p);
    clampSize(p);                                      // [resize·r12] 调大的立件挪到靠边处：大小夹到那里放得下的最大值（不挪位置；撤销能回到原来的大小）
    bus.emit('prop:move', { id: p.id, kind: p.type });
    for (const q of riders) relocate(q, s);            // [hang]
  }
  /**
   * 放不下时自动让位（设计稿 §6）：拍位永远不改。先在同一拍、同一音高带里调半径（离原处最近的先试），
   * 不行就试相邻的两个音高带（同样按离原处的远近），再不行返回 null（调用方弹回原处）。不出任何文字。
   */
  const bandRange = (b) => [6.6 - 0.7 * (b + 1), 6.6 - 0.7 * b];
  function fitsSnap(kind, s) {
    if (!PROP_MAKERS[kind]) return true;
    if (hang.only(kind)) return false;                                // [xA] 灯串只能缠在小松上（hang.aim），地上放不下
    if (GROW_KINDS.has(kind)) return !!growFit(kind, s.x, s.z);       // 松、铃兰：缩一点也算放得下
    return preview.fits(kind, s.x, s.z, terrain.height(s.x, s.z));
  }
  function yieldPlace(kind, x, z) {
    const s0 = snapPlace(x, z);
    if (fitsSnap(kind, s0)) return s0;
    if (!FLAGS.yield) return null;
    const th = s0.step * BEAT_A, cands = [];
    for (const b of [s0.band, s0.band - 1, s0.band + 1]) {
      if (b < 0 || b > 7) continue;
      const [lo, hi] = bandRange(b);
      for (let rq = Math.ceil(Math.max(lo, 0.3) / R_Q); rq * R_Q <= Math.min(hi, RI); rq++) {
        const r = rq * R_Q;
        if (bandOf(r) !== b) continue;
        cands.push({ r, b, d: Math.abs(r - s0.r) + (b === s0.band ? 0 : 0.001) });
      }
    }
    cands.sort((a, c) => a.d - c.d);
    for (const c of cands) {
      const s = snapPlace(c.r * Math.cos(th), c.r * Math.sin(th));
      if (s.step === s0.step && fitsSnap(kind, s)) return s;
    }
    return null;
  }
  /** lab/demo.js 放不下时会把立件往中间挪：挪完重新吸附一次，保证 { step, band } 与位置一致 */
  function resnap(p) {
    const s = snapPlace(p.x, p.z);
    Object.assign(p, { x: s.x, z: s.z, r: s.r, step: s.step, band: s.band });
    p.g.position.set(s.x, terrain.height(s.x, s.z), s.z);
  }
  const dropGroup = (g) => {
    if (compRef && compRef.host === g) { compRef.detach(g); requestAnimationFrame(bindSquirrel); }   // [fb·12-06] 松鼠先摘下来（不然它的几何会跟着被放掉）
    scene.remove(g); if (PERF.free) releaseGroup(g, scene);
  };   // [perf] 拿走的立件：只有它在用的几何放掉（以前撤销一次漏约 30 份）
  function removeProp(p, anim = true) {
    if (p.dying) return;
    if (resizeUi && resizeUi.sel === p) resizeUi.clear();   // [resize·r12] 拿走的正是选中的那件
    bus.emit(BUS.PROP_REMOVE, { id: p.id, kind: p.type });
    if (!anim) { dropGroup(p.g); props.splice(props.indexOf(p), 1); return; }
    p.dying = true; p.t = 1;
  }
  const liveProps = () => props.filter((p) => !p.dying);
  /** [fb·12-06] 小松鼠只是陪着跳：不进求值（规则）、不进编曲（求值和编曲的入口都滤掉；编码照常带上它） */
  //   [scene·r2] 主题大件（小木屋、糖梅树）同：只是画面，不唱、不参加规则、不进人格
  const DECOR = new Set(['squirrel', 'cottage', 'plum']);
  const notSq = (p) => !DECOR.has(p.type);
  let clockT = 0;
  const breathK = (p) => (p.breath > 0 ? Math.sin(Math.PI * 2 * (1 - p.breath / 2.4)) ** 2 : 0);
  const hearthsNow = [];                              // [scene·r2]
  function updateProps(dt) {
    const lamps = [];
    for (const p of [...props]) {
      { const h = terrain.height(p.x, p.z), dk = ctx.deckAt ? ctx.deckAt(p.x, p.z) : null; p.g.position.y = dk != null && dk > h ? dk : h; }   // [xB] 站在小桥桥面上
      // [fixlight] 脚下的地面高度变了（还原 / 撤销时地形下一帧才落定、抬高 / 挖低、台地升降动画、溪流、桥面）→ 按这时的地面重算罩内净空
      if (!p.dying && !(Math.abs(p.g.position.y - p.fitY) < FIT_DY)) applyGrowFit(p, p.g.position.y);
      if (p.dying) {
        p.t -= dt / 0.22;
        setPropScale(p, Math.max(0.001, p.t));         // [resize·r12] 带上用户调的宽 / 高
        if (p.t <= 0) { dropGroup(p.g); props.splice(props.indexOf(p), 1); }
      } else if (p.t < 1) {
        p.t = Math.min(1, p.t + dt / 0.45);
        const e = easeOutBack(p.t);
        setPropScale(p, Math.max(0.001, p.tight ? Math.min(1, e) : e));   // [fixlight] 顶着罩的不过冲
      }
      if (p.type === 'lamp' && !p.dying) lamps.push(p);
      else if (p.type === 'cottage' && !p.dying) hearthsNow.push(p);   // [scene·r2] 小木屋：灯位有空时，窗里的炉火也在门前照出一圈灯池
      if (p.ringT > 0) p.ringT -= dt;
      if (p.breath > 0) {                              // 60 秒提示：灯呼吸两下（2.4 秒两个起伏）
        p.breath = Math.max(0, p.breath - dt);
        const halo = p.halo || (p.halo = p.g.children.find((o) => o.isSprite) || null);
        if (halo) { if (!p.halo0) p.halo0 = { s: halo.scale.clone(), o: halo.material.opacity }; const b = breathK(p); halo.scale.copy(p.halo0.s).multiplyScalar(1 + 0.45 * b); halo.material.opacity = p.halo0.o * (1 + 1.2 * b); }
      }
    }
    for (const h of hearthsNow) if (lamps.length < lampLights.length) lamps.push(h);
    hearthsNow.length = 0;
    lampLights.forEach((l, k) => {
      const p = lamps[k];
      if (!p) { l.intensity = 0; terrain.lampU.value[k].set(0, -10, 0, 0); SHADE.uniforms.uShadeLamps.value[k].w = 0; return; }
      // [resize·r12] 灯调了大小：灯芯高度跟着组的 y 缩放走；光的强度、照到的距离、地上的灯池按「灯的个头」（净空 × √(宽·高)）变。
      //   s = 弹出 / 消失的进度（≤ 1，和原来一样不过冲）；没调过大小时 ks = 1，强度 / 距离 / 灯池和原来相同（灯池封顶 1.5：大灯不把地面照成一片白）
      const ks = p.fitScale * Math.sqrt(p.uw * p.uh), s = Math.min(1, p.g.scale.x / Math.max(1e-6, p.fitScale * p.uw));
      const kL = s * ks;
      l.position.set(p.x, p.g.position.y + p.g.userData.lightY * Math.min(p.g.scale.y, p.fitScale * p.uh), p.z);
      if (p.type === 'cottage') { const f = (p.g.userData.lightFwd || 1) * p.g.scale.x; l.position.x += Math.sin(p.g.rotation.y) * f; l.position.z += Math.cos(p.g.rotation.y) * f; }   // [scene·r2] 光从门窗往外照：光心挪到门前
      l.distance = 6.5 * Math.max(0.6, ks);
      const flick = 1 + Math.sin(clockT * 7.3 + k) * 0.015 + Math.sin(clockT * 13.1) * 0.01;
      l.intensity = 9.5 * kL * flick * (1 + 1.1 * breathK(p));
      const pool = Math.min(1.5, kL);
      const hk = p.type === 'cottage' ? 0.75 : 1, px = p.type === 'cottage' ? l.position.x : p.x, pz = p.type === 'cottage' ? l.position.z : p.z;   // [scene·r2] 小木屋的灯池在门前、弱一档
      if (hk !== 1) l.intensity *= hk;
      terrain.lampU.value[k].set(px, p.g.position.y, pz, pool * hk);
      SHADE.uniforms.uShadeLamps.value[k].set(px, p.g.position.y + 0.9 * (p.fitScale * p.uh - 1), pz, pool * flick * hk);   // 灯池中心（脚上 0.9）跟着灯高走
    });
  }

  // —— 后期（与 lab 同一条链） ——
  const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: HALF_OK ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: LOW ? 2 : 4 });   // [P2 启动] 半浮点退路
  if (PERF.post) rt.resolveDepthBuffer = false;        // [perf] 多重采样解析只解析颜色：没有谁读解析后的深度（罩子折射也只拷颜色），省掉每帧一次整屏 4 倍深度解析
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(new RenderPass(scene, camera));
  // [perf] post：泛光只算不叠（BloomDeferred），叠加 + 输出转换 + 暗角并进最后一遍（FinalPass）；?perf=-post 回到原来的四遍
  const bloom = new (PERF.post && PERF.bloom ? BloomDeferred : UnrealBloomPass)(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.55, 1.02);
  composer.addPass(bloom);
  if (!HALF_OK) bloom.enabled = false;                 // [P2 启动] 泛光的中间目标是半浮点
  if (!PERF.post) composer.addPass(new OutputPass());
  const grade = PERF.post ? new FinalPass(PERF.bloom ? bloom : null) : new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform vec2 uRes; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        vec2 d = vUv - 0.5; d.x *= uRes.x / uRes.y;
        c *= mix(0.86, 1.0, smoothstep(1.05, 0.35, length(d)));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  if (PERF.post) grade.uniforms.uRes.value.set(innerWidth, innerHeight);   // [perf]
  composer.addPass(grade);

  // —— 相机：camera.js 的参数都在「盒子坐标」里，摆好后整体绕 y 转 α ——
  // 钥匙包围点（盒子坐标，常量；钥匙自转时包围盒会变，外扩 0.35 兜住）
  const _keyPts = new Map();
  function keyBounds(pad = 0.35) {                     // [ui·r12] pad 可调：和界面比挡没挡时用不放宽的（0.05）
    if (!_keyPts.has(pad)) {
      caseRig.updateMatrixWorld(true);
      const bx = new THREE.Box3().setFromObject(key).expandByScalar(pad);
      const inv = caseRig.matrixWorld.clone().invert();
      const pts = [];
      for (const x of [bx.min.x, bx.max.x]) for (const y of [bx.min.y, bx.max.y]) for (const z of [bx.min.z, bx.max.z]) pts.push(new THREE.Vector3(x, y, z).applyMatrix4(inv));
      _keyPts.set(pad, pts);
    }
    return _keyPts.get(pad).map((p) => p.clone());
  }
  let alpha = KEY_THETA;                               // 当前盒子组的转角（pos = 0 时 = KEY_THETA）
  // [fb·F1] 朝向 TA（docs/反馈五条方案.html 第二节）：faceStep = 链接里的朝向（0..31，拍位那一面）。给 TA 看的画面（写信页邮票、预览、送礼成功页、
  //   明信片、收礼首屏）一律摆到这一面：壳加一个「呈现偏移」presOff（拍），α = KEY_THETA −（拍位 + presOff）× 11.25°，不碰音乐时钟。
  //   拧发条时偏移缓回 0（音乐本来就在拧的过程中把岛带回起唱线），唱歌时经线和拍位照旧对齐。设置朝向的界面、唱完缓回这一面是 F2 / F3。
  let faceStep = 0, presOff = 0, presTw = null;       // presTw = { from, to, t, dur, res }
  const _v = new THREE.Vector3();
  // [ui·r12] 底部界面先建好：相机取景要量它的实际占位（面板当障碍让开，窗口 / 界面变了重算）
  let camDir = null;                                   // [cam·B4/F3] 镜头调度（camRig 建好后建）
  // [cam·B4] 界面高度变了：手机布置时由镜头调度缓过去（托盘升降、放歌收成一条），其余照旧整体重算；托盘升降 → 要不要凑近
  const dock = createDock({ onLayout: () => { if (!(camDir && camDir.relayout())) resize(); }, onTray: (open, c) => { if (camDir) camDir.onTray(open, c); } });
  const visitPts = { f: () => [] };                    // [persona·visit] 人格挂上后换成 personaUi.visitorPts（camRig 比它先建）
  const camRig = new CameraRig(camera, {
    extraBounds: () => propBounds(props).map((p) => p.applyAxisAngle(Y, -alpha)).concat(keyBounds(), visitPts.f()),   // [persona·visit] 来串门的居民（手机上放不下时，镜头退一点把它框进来）   // 立件包围点换到盒子坐标；钥匙是播放键，必须整个在画面里
    uiInset: () => dock.inset(),
    obstacleBounds: () => propBounds(props).map((p) => p.applyAxisAngle(Y, -alpha)).concat(keyBounds(0.05), visitPts.f()),
  });
  const { cam, goal: camGoal } = camRig;
  const POL_MAX = Math.max(1.32, SHOTS.wide.pol + 0.1);   // [globe·r12] 默认机位压低到 14° 仰角（pol 1.33）：转视角的下限跟着放到比默认再低约 6°
  { const clamp0 = camRig.clampDist.bind(camRig), dMin = Math.max(MIN_CAM_DIST, (DOME.Req || 0) + 1.4); camRig.clampDist = (d) => Math.max(dMin, clamp0(d)); }   // [globe·r12] 水晶球更大：最近距离至少比球半径远 1.4   // 最近距离：相机留在罩外
  // [cam·B4/F3] 镜头调度（src/v2/camdir.js）：手机拿起工具凑近 / 放下退回、收礼四圈四镜，共用一套机位缓动
  const FLOAT_PX = 52;                                 // 手机界面上沿那一排浮钮（撤销 / 凑近）占的高度
  camDir = createCamDir({
    THREE, rig: camRig, cam, goal: camGoal, keyAz: KEY_AZ, RI,
    sphere: { c: new THREE.Vector3(0, BASE_TOP + ((DOME.sphere && DOME.sphere.cy) || 0), 0), R: (DOME.sphere && DOME.sphere.R) || DOME.Req || RD },
    phone: () => dock.phone, state: () => appState, framing: () => framing, pointers: () => pointers.size,
    music: () => music, now: () => audio.now(), pos: () => lastPos, bus, BUS, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    nearReserve: () => dock.trayReserve() + FLOAT_PX + 6,
    onNear: (on) => { const b = document.querySelector('#ui .fl-near'); if (!b) return; b.classList.toggle('on', on); b.querySelector('.lb').textContent = on ? '退后' : '凑近'; },
    present: (dur) => { if (!songBusy()) presTo(presFor(), dur); },
    keyOff: () => { const k = keyScreen(); return k.x < 0 || k.x > innerWidth || k.y < 0 || k.y > innerHeight; },
    setStop: (on) => { if (recv) recv.setNear(on); },
  });
  const _tgt = new THREE.Vector3();
  function applyCamera() {
    camRig.apply(cam);                                 // 盒子坐标里的机位
    camera.position.applyAxisAngle(Y, alpha);
    _tgt.copy(cam.target).applyAxisAngle(Y, alpha);
    camera.lookAt(_tgt);
    // lookAt 开头会按「新位置 + 旧朝向」刷新 matrixWorld，之后不再刷；同一帧里的拾取（悬停 / 刷笔）用的就是这个半新半旧的矩阵，
    // 盒子一转射线就偏到岛外 → 笔刷圈时有时无、刷不动。这里立刻补一次。
    camera.updateMatrixWorld();
  }
  function setShot(name) { camRig.setShot(name); applyCamera(); }
  const preview = new PropPreview(scene, PROP_MAKERS);
  const hang = createHang({ THREE, liveProps, pickProp, camera, preview, R_Q });   // [hang] 拿着星星指到小松 = 树顶虚影，松手挂上
  preview.el.style.display = 'none';                   // 「往中间挪 0.4 格」那句提示不要了：放不下就自动让位，让不了就弹回
  // 礼物盒：拆开后蹦出物站在盒子旁边，彩纸最远离盒心约 1.2（D1 的 userData.openReach），靠罩边放的盒子要把这一圈也算进放置检查。
  // propProfile 按种类缓存：先用「多一根量杆」的版本量一次，之后虚影仍用原样的 builder。
  // [p21·加载] 用到才量（以前一启动就建一只礼物盒去量，手机上约 0.6 秒）：preview.profile 换成先走这里——礼物盒用带量杆的那件，其余种类用共用的量具（measureObj）
  const giftProbe = () => { const probe = PROP_MAKERS.gift(), reach = probe.userData.openReach || 1.2; const w = new THREE.Group(); w.add(probe); const m = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, 0.04)); m.position.set(reach, 0.15, 0); w.add(m); return w; };
  preview.profile = (type) => propProfile(type, type === 'gift' && PROP_MAKERS.gift ? giftProbe : () => measureObj(type));
  /**
   * 会长大的立件（小松、铃兰：userData.grownScale = 1.25）：每个音高带都能放（不弹回，松的低音区不能丢——协调人 11-30）。
   * 放下时按这一点的罩内净空算两件事：
   *   growMax  滋长能长到多少（0..1，对应 ×1 … ×1.25），C1 / 谁调 applyState({ grow }) 都被夹到它；
   *   fitScale 连不长的原尺寸都顶罩时（最外一带），整件按比例缩小到刚好放得下（下限 0.6）。
   */
  // [p21·加载] 以前这里一启动就把每种立件都建一遍（只为读这个标记，建完就扔）：电脑约 1.2 秒、手机 4× 降速约 4.5 秒，
  //   其中小松鼠一只就占一半。改成第一次问到某一种时才知道：放下的那一件自己带着标记（applyGrowFit 传 p.g），没有现成的才建一件看。结果和原来一样
  const GROW_KINDS = (() => {
    const known = new Map();
    return { has(kind, g = null) {
      if (!known.has(kind)) { const make = PROP_MAKERS[kind]; known.set(kind, !!make && (((g && PROP_MAKERS[kind] ? g : make()).userData.grownScale || 1) > 1)); }
      return known.get(kind);
    } };
  })();
  const scaledProf = (prof, k, kh = k) => ({ ...prof, r: prof.r.map((v) => v * k), y: prof.y.map((v) => v * kh), h: prof.h * kh, foot: prof.foot * k });   // [resize·r12] 宽 k、高 kh 分开（轮廓是绕竖轴的，宽只放大半径）
  // [fixlight] 12-03 树顶穿罩的根因：growFit 原来自己读 terrain.height，而 applyBox / undo 先 rebuild / restore 地形再 addProp，
  //   这时 terrain.disp（height 读的那张）要等下一帧 recompute 才换成新地形 → fitScale / growMax 是按「上一个盒子的地面」算的，
  //   之后立件每帧被摆到新地面（台地上抬 1.0）却再没人重算；抬高 / 挖低 / 台地升降 / 桥面同理。
  //   现在：growFit 收调用方给的地面高度；updateProps 发现脚下高度变了就按新地面重算（所有种类都记 fitY / tight）。
  //   最外一带连 0.6 都顶罩时（地面后来被抬高、或旧链接）不再停在 0.6 穿出去，继续缩到放得下为止（FIT_MIN）。
  //   过线一抖（rotation ≤ 0.035 rad）、滋长、挂件在内，整首实测离玻璃最近仍 ≥ 0.17（src/v2/shots/fix-light/gap_*.json），轮廓不另外扩。
  const FIT_MIN = 0.3, FIT_DY = 0.004;
  function growFit(kind, x, z, y = terrain.height(x, z), floor = 0.6, uw = 1, uh = 1) {   // [resize·r12] uw / uh = 用户调的宽 / 高（整体已乘进去）
    const prof = preview.profile(kind), ok = (k) => propFits(scaledProf(prof, k * uw, k * uh), x, z, y).ok;
    if (ok(1.25)) return { fitScale: 1, growMax: 1 };
    if (ok(1)) { let a = 0, b = 1; for (let i = 0; i < 10; i++) { const m = (a + b) / 2; if (ok(1 + 0.25 * m)) a = m; else b = m; } return { fitScale: 1, growMax: +a.toFixed(3) }; }
    let a = floor, b = 1;
    if (!ok(a)) return null;
    for (let i = 0; i < 10; i++) { const m = (a + b) / 2; if (ok(m)) a = m; else b = m; }
    return { fitScale: +a.toFixed(3), growMax: 0 };
  }
  /**
   * 把罩内净空装到这件上（y = 它此刻脚下的地面 / 桥面；省略 = 地形高度）：
   *   会长大的：缩放记在 p.fitScale（updateProps 乘进去），applyState 里的 grow 夹到 growMax（想要的 grow 记着，净空回来了再长回去）；
   *   所有种类：p.tight = 再大 8% 就顶罩（放下轻弹的拉长、弹出的过冲都不许往上冲，ui/xa.js 读）。
   */
  function applyGrowFit(p, y = terrain.height(p.x, p.z)) {
    p.fitY = y;
    const uw = p.uw || 1, uh = p.uh || 1;              // [resize·r12] 用户调的大小也算进净空（放大的不穿罩）
    if (!GROW_KINDS.has(p.type, p.g)) {
      const prof = PROP_MAKERS[p.type] ? preview.profile(p.type) : null;
      // [resize·r12] 不会长大的立件原来不缩（fitScale 恒 1）。调大了以后挪到靠边处 / 脚下被抬高、顶到罩了：缩回到刚好放得下，
      //   最多缩到「没调大时」那么大（调小的、没调过的照旧不缩，和原来一样）
      let fit = 1;
      if (prof && (uw > 1 || uh > 1)) {
        const ok = (k) => propFits(scaledProf(prof, k * uw, k * uh), p.x, p.z, y).ok;
        if (!ok(1)) { let a = Math.min(1, 1 / Math.max(uw, uh)), b = 1; if (ok(a)) { for (let i = 0; i < 10; i++) { const m = (a + b) / 2; if (ok(m)) a = m; else b = m; } } fit = +a.toFixed(3); }
      }
      const changed = fit !== p.fitScale;
      p.fitScale = fit;
      p.tight = !!prof && !propFits(scaledProf(prof, 1.08 * fit * uw, 1.08 * fit * uh), p.x, p.z, y).ok;
      if (changed && p.t >= 1 && !p.dying) setPropScale(p);
      return;
    }
    const f = growFit(p.type, p.x, p.z, y, 0.6, uw, uh) || growFit(p.type, p.x, p.z, y, FIT_MIN, uw, uh) || { fitScale: FIT_MIN, growMax: 0 };
    const changed = f.fitScale !== p.fitScale;
    p.fitScale = f.fitScale; p.growMax = f.growMax;
    const gk = p.fitScale * (1 + 0.25 * p.growMax) * 1.08;
    p.tight = !propFits(scaledProf(preview.profile(p.type), gk * uw, gk * uh), p.x, p.z, y).ok;
    if (changed && p.t >= 1 && !p.dying) setPropScale(p);   // 放好了的立件：地面变了当场换尺寸（放下轻弹进行中时它下一帧按新的 fitScale 接着弹）
    const u = p.g.userData;
    if (!u.applyState) return;
    if (!u._applyRaw) {
      u._applyRaw = u.applyState;
      u.applyState = (part = {}) => { if (part && part.grow != null) p.growWant = part.grow; return u._applyRaw(part && part.grow != null ? { ...part, grow: Math.min(part.grow, p.growMax) } : part); };
    }
    if (u.state) {   // 挪到更靠边 / 脚下抬高：已经长大的松退回到这里的上限；挪回来 / 地面落下：长回它本来要的大小
      const want = p.growWant ?? u.state.grow, g = Math.min(want, p.growMax);
      if (Math.abs(u.state.grow - g) > 1e-4) u._applyRaw({ grow: g });
    }
  }

  // —— [resize·r12] 选中件：能调到多大、屏幕上的锚点（控制柄 / 金圈 / 小卡由 ui/resize.js 摆） ——
  const growNow = (p) => (GROW_KINDS.has(p.type) && p.g.userData.state ? Math.min(p.g.userData.state.grow || 0, p.growMax ?? 1) : 0);
  /**
   * 各项此刻能到的上限（另两项不动）：按脚下此刻的地面、眼下已经长到的大小（小松 ×1.25 的那部分），整件要装进罩里；
   * 此刻就已经顶罩（例：最外一带缩着放的小松）= 只能往小调。挂着的星 / 小鸟按挂点查岛沿（罩顶由 hang.js 按它的个头让开），见 sizeFitsP。
   */
  /**
   * 放大后放不放得下（按真实顶点，不按中心点 / 名义半径）：
   *   ① 罩：lab/props.js 的轮廓（立件所有顶点按高度分 14 档、每档离中轴最远的那个顶点）按宽 kw、高 kh 缩放后，每一档都在
   *      这一档上下沿处玻璃半径的较小者 − 0.12 以内（propFits）；轮廓不含埋进地里的那截，另把它按它最低处的玻璃半径查一遍。
   *   ② 岛沿：整件最外的顶点离岛心不超过 max(地块半径 RI, 同一处 1× 时最外的顶点)——放大不许比 1× 更伸出岛沿
   *      （现有放置规则允许 1× 的立件在最外一圈压到岛沿外一点，这部分不算调大小造成的，见 bounds.mjs）。
   *   滋长：gk = 1 + 0.25 × 已长到的程度，两条都按长大后的尺寸算。
   */
  const DOME_PAD = 0.12;                               // 同 lab/props.js 放置检查留的缝
  const _below = new Map();
  /** 埋进地里那截（立件本地 y < 0）的最低点和最远半径（真实顶点，按种类量一次） */
  function belowProf(kind) {
    if (_below.has(kind)) return _below.get(kind);
    const g = measureObj(kind), v = new THREE.Vector3();   // [p21·加载] 共用量具（见 makeGroup 上的说明）
    g.updateMatrixWorld(true);
    let ymin = 0, r = 0;
    g.traverse((o) => {
      if (!o.geometry || o.isSprite || !o.geometry.attributes.position) return;
      const a = o.geometry.attributes.position;
      for (let k = 0; k < a.count; k++) { v.fromBufferAttribute(a, k).applyMatrix4(o.matrixWorld); if (v.y < 0) { ymin = Math.min(ymin, v.y); r = Math.max(r, Math.hypot(v.x, v.z)); } }
    });
    const f = { ymin, r };
    _below.set(kind, f);
    return f;
  }
  function sizeFitsAt(kind, x, z, y, kw, kh, gk = 1) {   // kw / kh 已含滋长 gk；岛沿的「1×」也按同样的滋长比
    const prof = preview.profile(kind);
    if (!propFits(scaledProf(prof, kw, kh), x, z, y).ok) return false;
    const d = Math.hypot(x, z), bp = belowProf(kind);
    if (bp.ymin < 0 && d + bp.r * kw > glassR(y + bp.ymin * kh - BASE_TOP) - DOME_PAD) return false;
    const R1 = Math.max(bp.r, ...prof.r);                // 1× 时最外的顶点（含地下那截）
    return d + R1 * kw <= Math.max(RI, d + R1 * gk) + 1e-6;
  }
  /** 当前这件按 z 放不放得下（脚下此刻的地面；会长大的按眼下已长到的大小） */
  const _sv = new THREE.Vector3();
  function sizeFitsP(p, z) {
    if (hang.isHung(p)) {                              // 挂着的星 / 小鸟：身子以挂点为心缩放，罩顶由 hang.js 按它的个头让开；这里只查岛沿
      const host = hang.hostOf(p);
      if (!host || (p.type !== 'star' && p.type !== 'bird')) return true;
      if (p.type === 'star') hang.seatWorld(host, _sv); else hang.birdSeatWorld(host, _sv);
      const sr = Math.hypot(_sv.x, _sv.z), rb = Math.max(...preview.profile(p.type).r);
      return sr + rb * z.s * z.w <= Math.max(RI, sr + rb) + 1e-6;
    }
    const gk = 1 + 0.25 * growNow(p), y = p.fitY ?? terrain.height(p.x, p.z);
    return sizeFitsAt(p.type, p.x, p.z, y, gk * z.s * z.w, gk * z.s * z.h, gk);
  }
  /**
   * 打开链接 / 挪到新地方后：链接里（或原来）的大小在这里放不下 → 夹到放得下的最大值（档上、往下取），不挪位置。
   *   沿「原值 → 各项不超过 1×」这条线找最大的；连各项 ≤ 1× 都放不下（现有放置规则本身允许的情形）就停在那里。
   */
  function clampSize(p) {
    if (!PROP_MAKERS[p.type] || isOneSize(p.size) || sizeFitsP(p, p.size)) return false;
    const z = p.size, z0 = { s: Math.min(1, z.s), w: Math.min(1, z.w), h: Math.min(1, z.h) };
    const at = (t) => ({ s: z0.s + (z.s - z0.s) * t, w: z0.w + (z.w - z0.w) * t, h: z0.h + (z.h - z0.h) * t });
    let best = z0;
    if (sizeFitsP(p, z0)) {
      let a = 0, b = 1;
      for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (sizeFitsP(p, at(m))) a = m; else b = m; }
      const q = at(a), fl = (v) => Math.floor(v * 25 + 1e-6) / 25;
      best = { s: Math.max(z0.s, fl(q.s)), w: Math.max(z0.w, fl(q.w)), h: Math.max(z0.h, fl(q.h)) };
      for (const ax of ['h', 's', 'w']) {              // 再一项一项往回加（例：靠边处宽不能再加，高还能保留）
        if (best[ax] >= z[ax]) continue;
        let lo = best[ax], hi = z[ax];
        if (sizeFitsP(p, { ...best, [ax]: hi })) { best = { ...best, [ax]: hi }; continue; }
        for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (sizeFitsP(p, { ...best, [ax]: m })) lo = m; else hi = m; }
        best = { ...best, [ax]: Math.max(best[ax], fl(lo)) };
      }
    }
    setSizeOf(p, quantSize(best));
    applyGrowFit(p, p.fitY);
    if (p.t >= 1 && !p.dying) setPropScale(p);
    return true;
  }
  function sizeLimits(p) {
    const out = { s: PROP_SIZE.s[1], w: PROP_SIZE.w[1], h: PROP_SIZE.h[1] };
    if (!PROP_MAKERS[p.type]) return out;
    const z = p.size;
    const fits = (q) => sizeFitsP(p, q);
    for (const ax of ['s', 'w', 'h']) {
      const v0 = z[ax], top = PROP_SIZE[ax][1];
      if (!fits(z)) { out[ax] = Math.min(top, v0); continue; }
      if (fits({ ...z, [ax]: top })) continue;
      let a = v0, b = top;
      for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (fits({ ...z, [ax]: m })) a = m; else b = m; }
      out[ax] = a;
    }
    return out;
  }
  const _fb = new THREE.Box3(), _fm = new THREE.Matrix4(), _fv = new THREE.Vector3(), _fr = new THREE.Vector3(), _fc = new THREE.Vector3();
  const scr = (v) => { _fv.copy(v).project(camera); return { x: (_fv.x + 1) / 2 * innerWidth, y: (1 - _fv.y) / 2 * innerHeight }; };
  /** 选中件的屏幕锚点：F 脚心、T 顶、M 半高、S 半高处朝屏幕右的外缘（都按立件实体网格在它自己坐标里的外框，跟着大小 / 滋长 / 朝向走）+ 脚下一圈 */
  function selFrame(p) {
    const g = p.g;
    if (!g.parent || !g.visible) return null;
    g.updateWorldMatrix(true, true);
    _fm.copy(g.matrixWorld).invert();
    _fb.makeEmpty();
    g.traverseVisible((o) => {
      if (!isSolid(o)) return;
      let b;
      if (o.isInstancedMesh) { if (!o.boundingBox) o.computeBoundingBox(); b = o.boundingBox; }
      else { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); b = o.geometry.boundingBox; }
      if (!b || b.isEmpty()) return;
      for (let k = 0; k < 8; k++) { _fv.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).applyMatrix4(o.matrixWorld).applyMatrix4(_fm); _fb.expandByPoint(_fv); }
    });
    if (_fb.isEmpty()) return null;
    const hung = hang.isHung(p);
    const cx = hung ? (_fb.min.x + _fb.max.x) / 2 : 0, cz = hung ? (_fb.min.z + _fb.max.z) / 2 : 0;
    const base = hung ? _fb.min.y : 0, top = Math.max(base + 0.05, _fb.max.y);
    const R = Math.max(0.12, Math.abs(_fb.min.x - cx), Math.abs(_fb.max.x - cx), Math.abs(_fb.min.z - cz), Math.abs(_fb.max.z - cz));
    _fr.setFromMatrixColumn(camera.matrixWorld, 0); _fr.y = 0;
    if (_fr.lengthSq() < 1e-8) _fr.set(1, 0, 0);
    _fr.normalize().applyAxisAngle(Y, -g.rotation.y);   // 屏幕右 → 立件自己的坐标（组只绕 y 转；宽在 x、z 上一样，所以只转不缩）
    const W = (x, y, z) => _fc.set(x, y, z).applyMatrix4(g.matrixWorld);
    const F = scr(W(cx, base, cz)), T = scr(W(cx, top, cz)), M = scr(W(cx, (base + top) / 2, cz)), S = scr(W(cx + _fr.x * R, (base + top) / 2, cz + _fr.z * R));
    // 脚下一圈：贴着地面（挂着的就在它自己脚下）；离镜头比圈心远的是后半圈
    const ring = [], RR = R * 0.82 + 0.06, N = 56;
    const c0 = W(cx, base, cz).clone(), dc = camera.position.distanceTo(c0);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU;
      W(cx + Math.cos(a) * RR, base, cz + Math.sin(a) * RR);
      if (!hung) { const h = terrain.height(_fc.x, _fc.z), dk = ctx.deckAt ? ctx.deckAt(_fc.x, _fc.z) : null; _fc.y = (dk != null && dk > h ? dk : h) + 0.03; }   // 同 updateProps：桥面上就贴桥面
      const front = camera.position.distanceTo(_fc) <= dc;
      const q = scr(_fc);
      ring.push([q.x, q.y, front]);
    }
    return { F, T, M, S, ring };
  }

  /**
   * 首演聚焦（C1 调，协调人 11-30）：ctx.camera.focus(target, amount 0..1, dur) / ctx.camera.release(dur)。
   *   - 叠加在用户当前的机位目标上：机位目标往 target 挪 amount、距离缩 amount（0.3 ≈ 推近三成），dur 秒缓入；release 缓回。
   *   - 任何按下 / 滚轮立刻取消（控制权还给用户）；打开链接、本机还原、示范、清空之后不生效（只跟 edit / undo 的首演）。
   *   - 推近时钥匙出框就自动少推一点。target 是岛坐标（= 世界坐标，岛不动）；每帧换到盒子坐标（盒子在转）。
   */
  let focus = null, lastCause = null;
  const FOCUS_TARGET_K = 0.45;
  const _fg = { az: 0, pol: 0, dist: 0, target: new THREE.Vector3() }, _ft = new THREE.Vector3();
  const smooth01 = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
  function focusGoal(dt) {
    if (!focus) return camGoal;
    focus.t += dt;
    const u = smooth01(focus.t / Math.max(0.05, focus.dur));
    focus.w = focus.out ? focus.w0 * (1 - u) : focus.w0 + (1 - focus.w0) * u;
    if (focus.out && u >= 1) { focus = null; return camGoal; }
    _ft.copy(focus.target).applyAxisAngle(Y, -alpha);           // 岛坐标 → 盒子坐标
    const at = (s) => {
      _fg.az = camGoal.az; _fg.pol = camGoal.pol; _fg.dist = camRig.clampDist(camGoal.dist * (1 - focus.amount * focus.w * s));
      _fg.target.copy(camGoal.target).lerp(_ft, FOCUS_TARGET_K * focus.w * s);   // 机位目标只往起因挪一部分（和 C1 原型 fx/focus.js 一样 0.45），钥匙尽量留在画面里
      return _fg;
    };
    // [fb·p2a] 手机竖屏：推近不许把水晶球左右两边推出画面（原来推近三成，球两侧被裁）。按球的左右切线算，超了就少推一点（二分，每帧几次投影）
    if (innerWidth < innerHeight) {
      const lim = Math.max(0.985, domeSpan(camGoal.az, camGoal.pol, camGoal.dist, camGoal.target));
      if (domeSpan(at(1).az, _fg.pol, _fg.dist, _fg.target) > lim) {
        let a = 0, b = 1;
        for (let i = 0; i < 7; i++) { const m = (a + b) / 2; at(m); if (domeSpan(_fg.az, _fg.pol, _fg.dist, _fg.target) > lim) b = m; else a = m; }
        focus.cap = a;
        return at(a);
      }
      focus.cap = 1;
    }
    return at(1);
  }
  /** [fb·p2a] 水晶球（罩子外接球）在画面上横向占到哪：返回左右两条切线的最大 |NDC x|（> 1 = 出框）。盒子坐标里算（球心在转轴上，不随 α 变） */
  const _dP = new THREE.Vector3(), _dF = new THREE.Vector3(), _dR = new THREE.Vector3(), _dC = new THREE.Vector3();
  function domeSpan(az, pol, dist, tgt) {
    const sp = Math.sin(pol);
    _dP.set(tgt.x + dist * sp * Math.sin(az), tgt.y + dist * Math.cos(pol), tgt.z + dist * sp * Math.cos(az));
    _dF.copy(tgt).sub(_dP).normalize(); _dR.crossVectors(_dF, Y).normalize();
    const R = (DOME.sphere && DOME.sphere.R) || DOME.Req || RD, cy = BASE_TOP + ((DOME.sphere && DOME.sphere.cy) || 0);
    _dC.set(0, cy, 0).sub(_dP);
    const cx = _dC.dot(_dR), cz = _dC.dot(_dF), L = Math.hypot(cx, cz);
    if (cz <= 0 || L <= R) return 9;
    const a = Math.atan2(Math.abs(cx), cz) + Math.asin(R / L), th = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    return a >= Math.PI / 2 ? 9 : Math.tan(a) / th;
  }
  const cameraFocus = {
    focus(target, amount = 0.3, dur = 0.8) {
      if (!target || lastCause === 'open' || lastCause === 'restore' || lastCause === 'demo' || lastCause === 'clear' || pointers.size) return false;
      if (appState === 'make' && !FLAGS.focusMake) return false;   // 做的时候镜头不自己动（12-02 用户：选工具不跳镜头；?ff=focusMake 打开对比）
      focus = { target: new THREE.Vector3(target.x, target.y, target.z), amount: clamp(amount, 0, 1), dur, t: 0, w: focus ? focus.w : 0, w0: focus ? focus.w : 0, out: false };
      return true;
    },
    release(dur = 0.8) { if (focus && !focus.out) Object.assign(focus, { out: true, t: 0, dur, w0: focus.w }); },
    /** 取消：镜头停在此刻的位置（不再缓回原机位），按下去的那一点不会在过渡里漂走 */
    cancel() {
      if (!focus) return;
      focus = null;
      camGoal.az = cam.az; camGoal.pol = cam.pol; camGoal.dist = cam.dist; camGoal.target.copy(cam.target);
    },
    update() { /* 壳每帧自己推进（frame 里的 focusGoal）；留着给 C1 原型的调用，不做事 */ },
    get active() { return !!focus; },
  };

  /** 每帧：按播放位置摆盒子组、月光、环境反射、相机 */
  /** [fb·F1] 让看到的那一面 = 朝向 faceStep 所需的偏移（离现在的偏移最近的那个，最多转半圈） */
  function presFor() {
    const p = music ? music.pos(audio.now()) : lastPos;
    const d = ((((faceStep - (p + presOff)) % STEPS) + STEPS * 1.5) % STEPS) - STEPS / 2;
    return presOff + d;
  }
  /** [fb·F1] 呈现偏移缓到 to（dur 秒；0 = 立刻）。返回到位的 Promise */
  function presTo(to, dur = 0.9) {
    if (presTw && presTw.res) presTw.res();
    if (!dur || Math.abs(to - presOff) < 1e-4) { presOff = to; presTw = null; return Promise.resolve(); }
    return new Promise((res) => { presTw = { from: presOff, to, t: 0, dur: matchMedia('(prefers-reduced-motion: reduce)').matches ? Math.min(dur, 0.15) : dur, res }; });
  }
  /** [fb·F1] 给 TA 看的画面：岛转到朝向那一面（在唱 / 在拧就不动：唱完再说） */
  function presentFace(dur = 0.9) {
    if (wind || (music && music.state !== 'idle')) return Promise.resolve(false);
    return presTo(presFor(), dur).then(() => true);
  }
  function applySpin(pos) {
    alpha = KEY_THETA - (pos + presOff) * BEAT_A;      // [fb·F1] + 呈现偏移
    caseRig.rotation.y = alpha;
    moon.position.copy(MOON_CASE).applyAxisAngle(Y, alpha);
    SHADE.setMoon(moon);
    for (const m of envMats) m.envMapRotation.set(0, alpha, 0);
  }

  // —— 声音、音乐、经线 ——
  const audio = createAudio();
  const stageArgs = {
    scene, camera, renderer, rig: caseRig, keyAzimuth: KEY_AZ, keyTheta: KEY_THETA,
    groundAtWorld: (x, z) => (sgCur ? sgCur(x, z) : groundAt(curGrid, x, z)), BASE_TOP, RD, DB: DOME.b || 1,   // 有求值结果时按有效地面（融水报水，冰报 'ice'）
  };
  const stage = stageMod ? stageMod.createStage(stageArgs) : createStubStage(stageArgs);
  boot.mark('stage');
  await boot.breathe();                                // [p21·加载]
  let music = null, musicWait = [];
  const eventLog = [];
  function withMusic(fn) { if (music) fn(music); else musicWait.push(fn); }
  let unlocking = null;
  /** 必须在手势里调用（第一次点钥匙）：同步建好音频上下文，解锁后再建 music */
  function unlockAudio() {
    if (unlocking) return unlocking;
    unlocking = audio.unlock().then((ok) => {
      boot.soundHint(audio, IS_IOS);                   // [P2 启动] iPhone 静音键：绕不开时轻轻提示一句
      audio.setBeat(12 / 32);
      music = musicMod ? musicMod.createMusic(audio, { mobile: coarse || LOW, fusion: qs.get('fusion') }) : createStubMusic(audio);   // ?fusion=0/1/12/123：音色融合试玩（E，默认全关）
      music.setScore(buildScore());
      music.setSpeed(speed);
      if (music.setBody) music.setBody(LOOK_STYLES[lookState.style] || 'walnut');   // 音箱跟着底座款式（E 音色融合 ①）
      music.onEvent(onMusicEvent);
      for (const f of musicWait) f(music);
      musicWait = [];
      return ok;
    });
    return unlocking;
  }
  /** 手势之外要出声（午夜钟等）：已经解锁才响 */
  const whenAudio = (fn) => { if (unlocking) unlocking.then(() => fn(audio)); };
  function onMusicEvent(e) {
    eventLog.push({ ...e, at: audio.now() });
    if (eventLog.length > 400) eventLog.splice(0, eventLog.length - 400);
    if (e.type === 'prop') {
      // 过线：C1（fx）挂上后由它调 stage.hit（带状态色），壳不再重复调
      const p = props.find((q) => q.id === e.id && !q.dying);
      if (p && !fxMounted()) stage.hit({ obj: p.g, kind: e.kind, band: e.band, when: e.when });
    } else if (e.type === 'seg') stage.segment({ ground: e.ground, when: e.when });
    else if (e.type === 'end') { songEndAt = e.when; bus.emit(BUS.SONG_END, { when: e.when }); }   // 发条走完：到点后经线珠子回到铜色（frame 里判断）
    else if (e.type === 'lap') bus.emit(BUS.LAP, { lap: e.lap, laps: e.laps, stage: e.stage ?? e.lap, when: e.when });
    bus.emit(BUS.MUSIC, e);
  }
  let songEndAt = null;

  // —— 求值、谱、存盘 ——
  // 每次松手（以及撤销、清空、示范、打开链接、本机还原）走一遍 commit：quantize → evaluate → diff → 总线 react:result → music.setScore → 存盘。
  // 拖动中只发 prop:hold / brush:hover，不求值（约定 §10）。
  let curGrid = quantize(terrain);
  let speed = 1, prevResult = null, curResult = null, sgCur = null, evalMs = 0;
  let lookState = { ...LOOK_DEFAULT };
  const isDefaultLook = (l) => l.style === LOOK_DEFAULT.style && l.handle === LOOK_DEFAULT.handle && l.bg === LOOK_DEFAULT.bg;
  function getBase() {
    return { grid: curGrid, props: liveProps().filter(notSq).map((p) => ({ id: p.id, kind: p.type, step: p.step, rq: Math.round(p.r / R_Q), yaw: p.yaw })) };
  }
  function buildScore() {
    const grid = curGrid, sg = curResult ? react.sampleGround(curResult) : null;
    return {
      ground: { sample: sg ? (r, th) => sg(r * Math.cos(th), r * Math.sin(th)) : (r, th) => groundAt(grid, r * Math.cos(th), r * Math.sin(th)) },
      props: liveProps().filter(notSq).map((p) => ({ id: p.id, kind: p.type, step: p.step, band: p.band })),
      speed,
      react: curResult,
      song: songUi ? songUi.resolve() : 0,   // [melody] 实际要放的歌（null = 跟推荐，由 songUi 解析成 1..6）；?song=0 = 老的生成式
      grid,   // [melody] 粗网格：旋律版按挖低的水量算整首移调（keyShift），没有它只看台地
    };
  }
  function encodeCurrent(stamp = false) {
    // [gift·b5] 亲手痕迹：封存（stamp）那一刻和起步盒比对，逐件盖进链接；平时（存盘、收礼页自己解码）只原样带回链接里本来的（没改过盒子才带）
    const lp = liveProps();
    const hd = stamp ? handMarks(lp.map((p) => ({ kind: p.type, step: p.step, r: p.r })), startBox()) : linkHand ? lp.map((p) => !!p.linkHand) : null;
    const box = { grid: curGrid, props: lp.map((p, i) => ({ kind: p.type, step: p.step, r: p.r, yaw: p.yaw, ...(isOneSize(p.size) ? {} : { size: p.size }), ...(hd && hd[i] ? { hand: true } : {}) })), speed };   // [resize·r12] 调过大小的才带 size（全 1× 的盒子链接逐字节不变）
    if (!isDefaultLook(lookState)) box.look = { ...lookState };   // 默认外观不写扩展：链接逐字节不变（约定 §9）
    if (letterState) box.letter = { ...letterState };            // 信原样带回（收礼页再复制 / 存盘不丢信）
    // [blind·12-08 守盒人] 12-08 用户改判（推翻 12-05「人格只给做的人」）：封存 / 分享那一刻盖上人格戳，收礼端听完歌，这位居民从盒子里出来当「守盒人」。
    //   起步盒只在做的人本机，收礼端算不出同一型，所以必须靠戳。不够格（没动过 / 太空）就不盖，收礼端也就没有守盒人。
    //   其余时候（存盘、收礼页自己解码）照旧只原样带回链接里本来的戳（没改过盒子才带）。收礼端的蜡印花纹本地现算（ritual/index.js）
    const ps = stamp ? (personaUi && personaUi.stampNow ? personaUi.stampNow() : null) : linkStamp;
    if (ps) box.persona = ps;
    if (faceStep) box.face = faceStep;                 // [fb·F1] 朝向（0 = 默认，不写）
    { const sg = songUi && songUi.forLink(stamp); if (sg) box.song = sg; }   // [melody] 选过的歌进链接 / 存盘；分享（stamp）时没选过 = 写推荐值，送出去的链接一定带歌号
    return encodeBox3(box);
  }
  let linkStamp = null, personaUi = null;                       // [persona]
  let songUi = null;                                            // [melody] 工具栏建好后创建（见 createToolbar 下面）
  bus.on(BUS.EDIT_BEGIN, () => { linkStamp = null; linkHand = false; });   // [persona] 动手改了盒子：链接里带来的戳作废（溪流淌完的补算不算改）；[gift·b5] 亲手痕迹同理
  let linkHand = false;                                         // [gift·b5] 链接里带了 HAND（立件上的 linkHand 有效）
  function store() { if (appState === 'receive') return; try { localStorage.setItem(STORE_KEY, encodeCurrent()); } catch (e) { /* 隐私模式等：不存 */ } }
  let scoreDirty = false;
  /** 求值并广播。cause ∈ edit | undo | open | restore | demo | clear（约定 RESULT_CAUSE） */
  function commit(cause, save = true) {
    curGrid = quantize(terrain);
    const t0 = performance.now();
    lastCause = cause;
    if (cause !== 'edit' && cause !== 'undo') cameraFocus.cancel();
    let result = null, d = null;
    try { result = react.evaluate(getBase()); d = react.diff(prevResult, result); } catch (e) { console.error('[v2] 求值出错：', e); }
    evalMs = performance.now() - t0;
    const prev = prevResult;
    if (result) { prevResult = curResult = result; sgCur = react.sampleGround(result); }
    // 先换谱再广播：C1 收到 react:result 调 music.reveal() 时，music 已经是新计划（协调人 11-30，E 线）
    if (music) music.setScore(buildScore());
    if (result) {
      if (!fxMounted() && terrain.setDerived) terrain.setDerived(result.derived);   // 没有演出线：派生层直接落定
      // [fb·p2a] 撤销回到的那一步里本来就有的反应 / 奇观 / 桥（known）：不是新发现，fx 直接落成常驻，不首演、不推镜头
      const known = cause === 'undo' && undoKnown ? undoKnown : null;
      bus.emit(BUS.RESULT, { result, diff: d, prev, cause, known });
    }
    undoKnown = null;
    scoreDirty = terrain.flowQ.length > 0;            // 溪流还在往下坡淌：淌完再求一次
    if (save) store();
  }
  /** 只换谱和存盘（换速度、换外观：不用重新求值） */
  function rescore(save = true) { if (music) music.setScore(buildScore()); if (save) store(); }
  /** 还原一个盒子（粗网格 → 精细图层 + 立件 + 速度 + 外观） */
  // [p24·加载] applyBox 拆成一串步骤（生成器）：平时一口气跑完（applyBox，和原来一字不差）；收礼页启动时每一步之间让主线程走一帧
  //   （applyBoxPaced：加载屏上的信封可能正在被拆、读，整段 3–4 秒的同步任务会让拆信的动画卡在半路）。做的事、顺序完全一样
  function applyBox(box, cause) { for (const _ of applyBoxSteps(box, cause)) { /* 同步跑完 */ } }   // eslint-disable-line no-unused-vars
  async function applyBoxPaced(box, cause, pause) { for (const _ of applyBoxSteps(box, cause)) await pause(); }   // eslint-disable-line no-unused-vars
  function* applyBoxSteps(box, cause) {
    rebuild(terrain, box.grid);
    yield;
    for (const p of [...props]) removeProp(p, false);
    for (const q of box.props) { const p = addProp(q.kind, q.r * Math.cos(q.step * BEAT_A), q.r * Math.sin(q.step * BEAT_A), q.yaw, false, null, q.size || null); if (q.hand) p.linkHand = true; yield; }   // [resize·r12] 链接 / 存盘里的大小；[gift·b5] 链接里的亲手痕迹
    linkHand = box.props.some((q) => q.hand);          // [gift·b5]
    setSpeed(box.speed, false);
    setLook(box.look || { ...LOOK_DEFAULT }, false);
    letterState = box.letter || null;
    faceStep = box.face || 0;                          // [fb·F1] 朝向：收礼页一打开就是这一面（不缓动）
    presTo(appState === 'receive' || !songBusy() ? presFor() : 0, 0);   // [cam·F2] 布置时也从 TA 的那一面开始（回正 = 回到这一面）
    linkStamp = box.persona || null;                   // [persona]
    if (songUi) songUi.fromBox(box);                   // [melody] 链接 / 存盘里的歌号（没有 = 跟推荐）
    settle();
    yield;
    for (const p of liveProps()) clampSize(p);         // [resize·r12] 链接里的大小在这只罩里放不下（以后罩形变了 / 地面不同）：再夹一次（地面在 settle 里才落定）
    commit(cause, false);
  }

  // —— 工具与 UI ——
  const TOOLS = {
    look: { kind: 'look' },                            // 看（默认）：拖 = 转视角，点立件唱一声，什么都不改
    grass: { kind: 'brush', rate: 1.1, move: 0.34 }, flower: { kind: 'brush', rate: 0.9, move: 0.3 }, snow: { kind: 'brush', rate: 1.1, move: 0.34 },
    water: { kind: 'brush', rate: 0.8, move: 0.3, rmul: 0.75 }, path: { kind: 'brush', rate: 1.0, move: 0.32, rmul: 0.65 },
    raise: { kind: 'brush', rate: 0.75, move: 0.04 }, dig: { kind: 'brush', rate: 0.6, move: 0.04 }, erase: { kind: 'brush', rate: 1.2, move: 0.4 },
    tree: { kind: 'prop' }, stone: { kind: 'prop' }, lamp: { kind: 'prop' }, snowman: { kind: 'prop' },
    gift: { kind: 'prop' }, star: { kind: 'prop' }, lily: { kind: 'prop' }, guest: { kind: 'prop' }, lights: { kind: 'prop' }, bird: { kind: 'prop' },   // [xA]
    squirrel: { kind: 'prop' },                        // [fb·12-06]
  };
  // 新种类的按钮：约定 KIND_BUILT 标了已交付、且 builder 和编码都在，才露出来
  for (const b of document.querySelectorAll('#ui [data-tool]')) if (TOOLS[b.dataset.tool].kind === 'prop') b.hidden = !canPick(b.dataset.tool);
  const state = { tool: 'look', size: 1.0 };
  const brushR = () => state.size * (TOOLS[state.tool].rmul ?? 1);
  const ui = document.getElementById('ui');
  const toastEl = document.getElementById('toast');
  let toastT = 0;
  let toastAct = null;                                 // [fb·p1] 带可点的字（「已清空 · 撤销」）；[edit·b1] 可以带几个（「撤销 · 留着原来的歌」）
  function toast(msg, sec = 2.4, act = null) {
    const acts = act ? [].concat(act) : [];
    toastAct = acts.length ? acts : null;
    toastEl.textContent = msg;
    acts.forEach((a, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'tst-act'; b.dataset.i = String(i); b.textContent = a.label; toastEl.append(' · ', b); });
    toastEl.classList.toggle('act', acts.length > 0);
    toastEl.classList.add('on'); clearTimeout(toastT);
    toastT = setTimeout(hideToast, sec * 1000);
  }
  function hideToast() { toastEl.classList.remove('on', 'act'); toastAct = null; }
  toastEl.addEventListener('click', (e) => { const b = e.target.closest('.tst-act'); if (!b || !toastAct) return; const a = toastAct[+b.dataset.i || 0]; hideToast(); if (a) a.fn(); });
  for (const t of ['pointerdown', 'pointerup']) toastEl.addEventListener(t, (e) => e.stopPropagation());
  /** 选工具：只换手里的东西。电脑上镜头一动不动（12-02 用户 R4）；[cam·B4] 手机上拿起工具镜头凑近、放下退回（12-08 用户拍板 1A）。演出 / 收礼时只能是「看」 */
  function selectTool(t) {
    if (!TOOLS[t] || (!editable() && t !== 'look')) return;
    if (resizeUi) resizeUi.clear();                    // [resize·r12] 切工具（含 Esc、封存前切回「看」）= 取消选中
    state.tool = t;
    for (const b of ui.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
    dock.sync(t);                                      // [ui·r12] 页签跟到这件工具所在的类、滚进视野
    camDir.onTool(t);                                  // [cam·B4]
    ring.visible = false;
    if (t === 'look') hover = null;
    if (!mode) canvas.style.cursor = t === 'look' ? 'grab' : '';
  }
  const isLook = () => state.tool === 'look' || !editable();
  // [fb·p1] 「速度」改名「转速」，挪进选歌卡底部（ui/song.js）；非「中」时歌名后带「· 快」
  function setSpeed(i, save = true) {
    speed = i;
    if (music) music.setSpeed(i);
    if (songUi) songUi.paint();
    if (save) rescore(true);
  }
  const howto = createHowto();
  const toolbar = createToolbar(ui);
  // [resize·r12] 选中立件 · 调大小：几何 / 上限 / 撤销在这里，DOM 和手感在 ui/resize.js
  const canResize = () => appState === 'make' && !wind && !(music && music.state !== 'idle') && !document.body.classList.contains('rt-busy') && !document.body.classList.contains('rt-sealed');
  resizeUi = createResize({
    host: {
      editable: canResize,
      alive: (p) => !p.dying && props.includes(p),
      shown: (p) => p.g.visible && p.t >= 1 && !(mode === 'move' && moving && moving.p === p),
      name: (p) => KIND_NAME[p.type] || '立件',
      size: (p) => p.size,
      limits: sizeLimits,
      growKey: (p) => growNow(p).toFixed(3),
      frame: selFrame,
      apply(p, z) {                                    // 拖动中连续值；松手时 resize.js 已经吸到档上
        setSizeOf(p, z);
        applyGrowFit(p, p.fitY);
        if (p.t >= 1 && !p.dying) setPropScale(p);
        if (p.type === 'lamp') p.halo0 = null;         // 60 秒提示的呼吸按新尺寸重新取光晕的底
      },
      begin() { pushUndo(); },
      end(p, changed) {
        if (!changed) { undoStack.pop(); return; }
        store();
        bus.emit('prop:resize', { id: p.id, kind: p.type, size: { ...p.size } });
      },
      dockTop: () => { const m = dock.inset(); return m && m.rects.length ? Math.min(...m.rects.map((r) => r.top)) : innerHeight; },
      remove(p) {                                      // [edit·b2] 调大小卡上的「拿走」：一步撤销
        if (!canResize() || p.dying || !props.includes(p)) return;
        editBegin('prop'); pushUndo();
        bus.emit('prop:dropout', { kind: p.type, x: p.x, y: p.g.position.y, z: p.z });
        removeProp(p); editEnd(true);
      },
      safeTop: () => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0; return v; },
    },
  });
  songUi = createSongUi({ bus, BUS, getResult: () => curResult, state: () => appState, music: () => music, unlock: unlockAudio, withMusic, rescore: () => rescore(true),   // [melody]
    speed: { get: () => speed, set: (i) => setSpeed(i) } });   // [fb·p1] 转速在选歌卡里
  // [edit·b1] C2：第一次听完整首（拧满、放到底）→「写信封存」变实心金色，上面一句「封起来，送给 ta」，停 6 秒（本机只出一次）
  {
    const SEEN = 'mb.v2.sealCta', sealBtn = ui.querySelector('.cbtn.seal');
    const cta = document.createElement('div'); cta.id = 'sealcta'; cta.textContent = '封起来，送给 ta'; document.body.appendChild(cta);
    let laps = 0, offT = 0;
    const off = () => { clearTimeout(offT); if (sealBtn) sealBtn.classList.remove('cta'); cta.classList.remove('on'); };
    const place = () => {
      const r = sealBtn.getBoundingClientRect(), host = innerWidth <= 1000 ? ui : sealBtn.closest('.pnl');
      const top = (host || sealBtn).getBoundingClientRect().top, w = cta.offsetWidth || 130, cx = r.left + r.width / 2;
      const x = Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2));
      cta.style.left = `${Math.round(x)}px`; cta.style.top = `${Math.round(top - (cta.offsetHeight || 30) - 12)}px`; cta.style.setProperty('--ax', `${Math.round(cx - x)}px`);
    };
    bus.on(BUS.SONG_START, (e) => { laps = (e && e.laps) || 0; off(); });
    bus.on('song:over', (e) => {
      if (!sealBtn || !e || e.why !== 'end' || laps < 2 ||   /* [fb·12-14 A] 唱满两圈就算，和人格小签一致 */ appState !== 'make' || document.body.classList.contains('rt-sealed')) return;
      try { if (localStorage.getItem(SEEN)) return; localStorage.setItem(SEEN, '1'); } catch (er) { /* 隐私模式：照样出一次 */ }
      setTimeout(() => { if (appState !== 'make') return; sealBtn.classList.add('cta'); place(); cta.classList.add('on'); clearTimeout(offT); offT = setTimeout(off, 6000); }, 450);   // 等工具栏放回来
    });
    if (sealBtn) sealBtn.addEventListener('click', off);
    bus.on(BUS.EDIT_BEGIN, off);
    bus.on('app:state', ({ state: s }) => { if (s !== 'make') off(); });
  }
  // [edit·b1] C5：人格小签说「亲手放一件、刷一笔」时，「摆件」页签亮一下
  bus.on('persona:soft', () => { const t = ui.querySelector('.tab[data-cat="decor"]'); if (!t || t.hidden) return; t.classList.remove('nudge'); void t.offsetWidth; t.classList.add('nudge'); setTimeout(() => t.classList.remove('nudge'), 2400); });
  let recv = null;                                     // 收礼页的信笺和「我也做一个」（启动时按 appState 建）
  let touch = null;                                    // [edit·b3] 动手反馈（挂载段里建）
  ui.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const act = b.dataset.act;
    if (!editable() && (act === 'undo' || act === 'demo' || act === 'clear' || act === 'speed' || act === 'scene' || b.dataset.pick)) return;   // 演出 / 收礼：不改盒子
    if (b.dataset.pick) { pickLook(b.dataset.pick, +b.dataset.v); return; }   // [fb·p2a] 外观 / 背景卡：点了马上换（单选），不改手里的工具
    if (act === 'scene') { if (welcome) welcome.open('scene'); return; }    // [fb·p2a] 换景：打开现成盒那一页
    if (b.dataset.tool) selectTool(b.dataset.tool === state.tool && b.dataset.tool !== 'look' ? 'look' : b.dataset.tool);   // [ui·r12] 再点一次手里的工具 = 放下，回到「看」
    if (act === 'play') {                              // [ui·r12] 音乐区的播放 / 停：停着 = 拧满放整首；在放 = 停下（和按住钥匙一样）
      let st = music ? music.state : 'idle';
      if (wind) return;
      if (st === 'stopping' && music.settle) { music.settle(); st = music.state; }   // [fb·12-06] 刚停下、曲子还在滑停：直接接着拧，不再点了没反应
      if (st === 'stopping') return;
      if (st === 'idle') autoWind(); else stopSong();
      return;
    }
    if (act === 'back') { backToEdit(); return; }      // [fb·p1] 「回到布置」= ■ 停下：停下、解锁、工具栏放回来
    if (act === 'drop') { selectTool('look'); return; }   // [cam·B4] 手机手持条「放下」
    if (act === 'near') { if (editable()) camDir.toggleNear(); return; }   // [cam·B4] 手机浮钮「凑近 / 退后」
    if (act === 'undo') { bus.emit(BUS.EDIT_BEGIN, { source: 'undo' }); undo(); bus.emit(BUS.EDIT_END, {}); commit('undo'); }
    if (act === 'clear') clearNow();                   // [fb·p1] 不弹确认：立刻清空 + 5 秒「已清空 · 撤销」
    if (act === 'link') copyLink();
    if (act === 'howto') howto.open();
  });
  // —— 外观（F 线 look.js 真正换；这里管选、存、进链接） ——
  function setLook(l, save = true) {
    lookState = { style: l.style | 0, handle: l.handle | 0, bg: l.bg | 0 };
    if (ctx.look && ctx.look.set) { try { ctx.look.set({ ...lookState }); } catch (e) { console.error('[v2] look.set 出错：', e); } }
    if (music && music.setBody) music.setBody(LOOK_STYLES[lookState.style] || 'walnut');   // 音箱跟着底座款式（E 音色融合 ①）
    bus.emit(BUS.LOOK, { look: { ...lookState } });
    paintLook();                                       // [fb·p2a] 外观 / 背景卡的勾跟着走（撤销、换景、打开链接也一样）
    if (save) store();
  }
  /** [fb·p2a] 外观 / 背景页签：每组一个勾（礼盒款、钥匙柄、背景各一组） */
  const lookCards = [...ui.querySelectorAll('.pc[data-pick]')];
  function paintLook() {
    for (const c of lookCards) { const on = lookState[c.dataset.pick] === +c.dataset.v; c.classList.toggle('on', on); c.setAttribute('aria-checked', on ? 'true' : 'false'); }
  }
  function pickLook(k, v) {
    if (lookState[k] === v) return;
    setLook({ ...lookState, [k]: v });
    bus.emit('look:pick', { k, v });                   // [edit·b3] 木质的一声轻敲
    const c = lookCards.find((x) => x.dataset.pick === k && +x.dataset.v === v);
    if (c) { c.classList.remove('pop-sel'); void c.offsetWidth; c.classList.add('pop-sel'); }
  }
  const sizeEl = document.getElementById('size');
  sizeEl.addEventListener('input', () => { state.size = +sizeEl.value; });
  state.size = +sizeEl.value;

  async function copyLink() {
    const code = encodeCurrent(true);                  // [fb·p1] 分享这一刻：歌号写死（人格戳不再盖）
    const url = `${location.origin}${location.pathname}${location.search}#${code}`;
    let ok = false;
    try { await navigator.clipboard.writeText(giftText(letterState, url)); ok = true; } catch (e) { /* 剪贴板不可用 */ }   // [fb·p1] 复制的是「🎁 …拆开听听：」+ 链接
    if (!ok) { try { prompt('复制这个链接：', url); } catch (e) { /* 无 */ } }
    toast(ok ? `链接已复制（${url.length} 字符，其中盒子数据 ${code.length}）` : `链接 ${url.length} 字符`);
    return url;
  }

  // —— 撤销（立件带 id：撤销回来还是同一件，音乐那边的 id 不乱） ——
  // [fb·p2a] 快照还记着：这一刻已有的反应 / 奇观 / 桥（keys：撤销回来不当新发现），以及外观、歌、转速、是哪个现成盒。
  //   whole = 整盒换（清空、换景、从空景开始）：撤销时外观 / 歌 / 转速一起回去；平常一笔的撤销不动它们（之后换的款式、选的歌不被连带撤掉）
  const undoStack = [];
  let undoKnown = null;                                // 撤销那一次 commit 要带给 fx 的 known（commit 用完清掉）
  let curScene = null;                                 // 现在这只是哪个现成盒（第一次来的示范 = hearth；动过手就不算）
  let welcome = null;                                  // [fb·p2a] 欢迎卡 / 换景（挂载段里建）
  // [persona·v2] 起步盒：玩家从哪只现成盒 / 空景开始做的（人格「离起点多远」量的就是它）。只记在本机，不进链接；整盒换时跟着换、撤销时跟着回去
  const REF_KEY = 'mb.v2.startRef';
  const startRef = () => { try { return localStorage.getItem(REF_KEY); } catch (e) { return null; } };
  const setStartRef = (code) => { try { if (code) localStorage.setItem(REF_KEY, code); else localStorage.removeItem(REF_KEY); } catch (e) { /* 隐私模式 */ } };
  /** [gift·b5] 起步盒（解码后的 box，按编码缓存）；本机没记（隐私模式、很早的存盘）= 示范的炉边小夜（同人格的 demoRef 口径） */
  let startBoxC = null;
  const startBox = () => {
    const c = startRef() || (PRESETS.find((q) => q.id === 'hearth') || {}).code || null;
    if (!c) return null;
    if (!startBoxC || startBoxC.c !== c) { const d = decodeBox3(c); startBoxC = { c, box: d.ok ? d.box : null }; }
    return startBoxC.box;
  };
  const resultKeys = (r) => (r ? [...r.reactions, ...r.wonders, ...(r.bridges || [])].map((x) => x.key) : []);
  function pushUndo(whole = false) {
    undoStack.push({ t: terrain.snapshot(), props: liveProps().map((p) => ({ id: p.id, type: p.type, x: p.x, z: p.z, yaw: p.yaw, size: p.size })),   // [resize·r12] size
      keys: resultKeys(curResult), whole, look: { ...lookState }, speed, song: songUi ? songUi.forLink(false) : null, scene: curScene, ref: startRef() });
    if (undoStack.length > 40) undoStack.shift();
  }
  function undo() {
    const s = undoStack.pop();
    if (!s) return;
    const selId = resizeUi && resizeUi.sel ? resizeUi.sel.id : null;   // [resize·r12] 撤销后还选着同一件（id 不变；撤销的是放下它那一步就没了）
    { const key = (q) => `${q.id}:${q.x.toFixed(3)}:${q.z.toFixed(3)}`, was = new Set(s.props.map(key)), now = liveProps();   // [edit·b3] 被撤回的位置（拿掉的、挪回来的）闪一圈冷白光
      const spots = [...now.filter((p) => !was.has(key(p))), ...s.props.filter((q) => !now.some((p) => key(p) === key(q)))].map((q) => ({ x: q.x, y: terrain.height(q.x, q.z), z: q.z }));
      if (!s.whole) bus.emit('undo:spots', { spots }); }
    terrain.restore(s.t);
    for (const p of [...props]) removeProp(p, false);
    for (const q of s.props) addProp(q.type, q.x, q.z, q.yaw, false, q.id, q.size);
    if (selId != null) { const p = props.find((q) => q.id === selId && !q.dying); if (p && resizeUi) resizeUi.select(p); }
    undoKnown = new Set(s.keys || []);
    if (s.whole) {                                     // [fb·p2a] 整盒换的撤销：外观、歌、转速也回去
      setLook(s.look, false); setSpeed(s.speed, false);
      if (songUi) songUi.fromBox({ song: s.song });
      curScene = s.scene;
      if (welcome) welcome.current = curScene;
      setStartRef(s.ref);                              // [persona·v2]
    }
  }
  function clearAll() { terrain.clear(); for (const p of [...props]) removeProp(p, true); }
  /** 带「撤销」的提示：只撤这一步（之后又动过手就不再管用）；[edit·b1] more = 后面再跟几个可点的字 */
  function undoToast(msg, more = []) {
    const snap = undoStack[undoStack.length - 1];
    toast(msg, more.length ? 7 : 5, [{ label: '撤销', fn: () => { if (undoStack[undoStack.length - 1] !== snap || !editable()) return; bus.emit(BUS.EDIT_BEGIN, { source: 'undo' }); undo(); bus.emit(BUS.EDIT_END, {}); commit('undo'); } }, ...more]);
  }
  /** [fb·p1] 清空：一步撤销；不弹确认，立刻清空 + 5 秒「已清空 · 撤销」。[fb·p2a] 从空景开始也走这里 */
  function clearNow(msg = '已清空') {
    bus.emit(BUS.EDIT_BEGIN, { source: 'clear' }); pushUndo(true); clearAll(); bus.emit(BUS.EDIT_END, {}); commit('clear');
    curScene = null; if (welcome) welcome.current = null;
    setStartRef(encodeCurrent());                      // [persona·v2] 从空景开始
    undoToast(msg);
  }
  /** [fb·p2a] 换景：整盒换成一个现成盒（走打开链接的还原路径 applyBox）。信留着；人格戳作废；一步撤销 */
  function applyPreset(p) {
    if (!editable() || !p) return false;
    const d = decodeBox3(p.code);
    if (!d.ok) { console.error('[v2] 现成盒解不开：', p.id, d.error); return false; }
    if (resizeUi) resizeUi.clear();
    bus.emit(BUS.EDIT_BEGIN, { source: 'demo' }); pushUndo(true);
    const keepLetter = letterState;
    const song0 = songUi ? songUi.resolve() : 0, locked0 = !!(songUi && songUi.locked);   // [edit·b1] 换景前的歌、锁没锁
    applyBox(d.box, 'demo');                           // demo：不首演、不推镜头（现成盒里的东西不算你新发现的）
    letterState = keepLetter; linkStamp = null;
    // [edit·b1] 换景提示写全：歌也换了要说出来，并给「留着原来的歌」；已经锁定（听过整首 / 亲手选过）就不换，给「换成它配的那首」
    const more = [];
    let msg = `已换成「${p.name}」`;
    if (songUi && song0) {
      const song1 = songUi.resolve(), n0 = songUi.nameOf(song0), n1 = songUi.nameOf(song1);
      if (song1 !== song0 && locked0) { songUi.relock(song0); rescore(false); msg += `，歌还是《${n0}》`; more.push({ label: `换成《${n1}》`, fn: () => { if (editable()) songUi.keep(song1); } }); }
      else if (song1 !== song0) { msg += `，歌也换成了《${n1}》`; more.push({ label: '留着原来的歌', fn: () => { if (editable()) { songUi.keep(song0); toast(`好的，还唱《${n0}》`, 2); } } }); }
    }
    bus.emit(BUS.EDIT_END, {});
    store();
    curScene = p.id; if (welcome) welcome.current = p.id;
    setStartRef(p.code);                               // [persona·v2] 从这只现成盒开始
    resetView();
    undoToast(msg, more);
    bus.emit('scene:apply', { id: p.id });
    return true;
  }
  bus.on(BUS.EDIT_BEGIN, (e) => { if (e && (e.source === 'brush' || e.source === 'prop')) { curScene = null; if (welcome) welcome.current = null; } });
  bus.on(BUS.EDIT_BEGIN, (e) => { if (toastAct && (!e || (e.source !== 'clear' && e.source !== 'undo'))) hideToast(); });   // [fb·p1] 又动手了：那条撤销提示收掉

  // —— 笔刷光圈（与 lab 相同） ——
  const RING_N = 72;
  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RING_N + 1) * 2 * 3 + 12 * 3), 3));
  const ringIdx = [];
  for (let k = 0; k < RING_N; k++) { const a = k * 2; ringIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  const cb = (RING_N + 1) * 2;
  ringIdx.push(cb, cb + 1, cb + 2, cb + 2, cb + 1, cb + 3, cb + 4, cb + 5, cb + 6, cb + 6, cb + 5, cb + 7);
  ringGeo.setIndex(ringIdx);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#fff6e6', transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.renderOrder = 999; ring.frustumCulled = false; ring.visible = false;
  scene.add(ring);
  function updateRing(p, r) {
    const a = ringGeo.attributes.position.array;
    const w = Math.max(0.025, r * 0.022) * (camera.position.distanceTo(p) / 14);
    const dashed = !!(touch && touch.whiteK > 0.5);        // [edit·b3] 白刷：笔刷圈变虚线（同一张网格，空段收成零宽）
    for (let k = 0; k <= RING_N; k++) {
      const t = (k / RING_N) * TAU, cx = Math.cos(t), cz = Math.sin(t), ww = dashed && Math.floor(k / 3) % 2 ? 0 : w;
      for (const [s, rr] of [[0, r - ww], [1, r + ww]]) { const x = p.x + cx * rr, z = p.z + cz * rr; a.set([x, terrain.height(x, z) + 0.04, z], (k * 2 + s) * 3); }
    }
    const L = Math.min(0.22, r * 0.22), y = terrain.height(p.x, p.z) + 0.05, o = cb * 3;
    a.set([p.x - L, y, p.z - w, p.x - L, y, p.z + w, p.x + L, y, p.z - w, p.x + L, y, p.z + w,
      p.x - w, y, p.z - L, p.x + w, y, p.z - L, p.x - w, y, p.z + L, p.x + w, y, p.z + L], o);
    ringGeo.attributes.position.needsUpdate = true;
    ringMat.color.set(terrain.capHit > 0 && state.tool === 'raise' ? '#ffb15a' : '#fff6e6');
    ring.visible = true;
  }

  // —— 编辑只在停着的时候（12-02 用户：放的时候一律锁编辑），所以这里不再管暂停 / 恢复 ——
  function editBegin(source) {
    stage.setState('editing');
    bus.emit(BUS.EDIT_BEGIN, { source });
  }
  /** 松手：changed = 这一下真的改了东西（没放成、弹回原处时不求值） */
  function editEnd(changed = true) {
    bus.emit(BUS.EDIT_END, {});
    if (changed) commit('edit');
    stage.setState(music && music.state !== 'idle' ? 'playing' : 'idle');
  }

  // —— 钥匙：点一下自动上弦（约 1.2 秒 8/3 圈，每 1/3 圈一咔，共 8 咔 = 8 颗珠）= 拧满，放整首（4 圈 + 收尾）；
  //    按住拖动手动拧 = 拧几圈唱几圈：2 咔一圈，向上取整（1–2 咔 = 1 圈，3–4 咔 = 2 圈，5–6 咔 = 3 圈；拧到 7 咔松手 = 替你拧满 8 咔 = 4 圈），
  //    没拧满时是「发条走完」的收尾（唱完这几圈，走进下一句，越走越慢，停在乐句中间）；拖满 8 咔或没拖动就松手 = 拧满；播放中按住 0.4 秒 = 停（R15，点一下不停）。
  //    一开始拧就进「听」：锁编辑，放完 / 停下才解锁。
  //    放的时候钥匙按歌的进度倒转回去（拧了几圈就倒几圈），渐慢时跟着慢下来，停住时正好转完 ——
  const WIND_CLICKS = 8, WIND_TURNS = WIND_CLICKS / 3, WIND_SEC = 1.2;
  let keySpin = 0, wind = null, keySong = null;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function setRay(cx, cy) { ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); }
  // 钥匙是播放键：射线直接碰到网格算中；没碰到再在周围 KEY_TOL 像素一圈补 8 条（钥匙按台面高度缩小后，手指按环洞、环边也能拧到）
  const KEY_TOL = coarse ? 12 : 6;
  function hitKey(cx, cy) {
    setRay(cx, cy);
    if (ray.intersectObject(key, true).length > 0) return true;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; setRay(cx + Math.cos(a) * KEY_TOL, cy + Math.sin(a) * KEY_TOL); if (ray.intersectObject(key, true).length > 0) { setRay(cx, cy); return true; } }
    setRay(cx, cy);
    return false;
  }
  // R15：放歌中点钥匙不停（容易手滑把整首停掉），按住 0.4 秒才停；停了就解锁
  let keyStop = null;                                  // { at, done } 放歌中按着钥匙
  let ritualRef = null;                                // [ritual] 启动后才建（见挂载段）
  function keyDown() {
    unlockAudio();                                     // 手势里同步建音频上下文
    if (ritualRef && ritualRef.blockKey()) return;     // [ritual] 收礼页信还封着：拧钥匙 = 先拆信
    if (wind) return;
    const st = music ? music.state : 'idle';
    if (st === 'playing' || st === 'pausing' || st === 'paused') { keyStop = { at: performance.now(), done: false, x: last.x, y: last.y }; return; }
    if (st === 'stopping' && music.settle) music.settle();   // [fb·12-06] 同上：滑停途中拧钥匙 = 马上收住、开始拧
    if (music && music.state === 'stopping') return;
    wind = { turned: 0, clicks: 0, manual: true, spin0: keySpin };
    presTo(0, WIND_SEC);                               // [fb·F1] 呈现偏移随上弦缓回 0
    if (appState === 'make') setAppState('listen');   // 一碰钥匙开始拧就锁编辑（拧满、轻拧一样，12-02 用户改判）
  }
  function keyUp() {
    if (keyStop) {
      if (!keyStop.done) toast('按住钥匙，就能让它停下', 1.8);   // 点一下：不停，只提示怎么停
      keyStop = null;
      return;
    }
    if (!wind || !wind.manual) return;
    if (wind.clicks >= 1 && wind.clicks < WIND_CLICKS - 1) { finishWind(lapsOfClicks(wind.clicks)); return; }   // 没拧满：停在拧到的地方，拧几圈唱几圈（7 咔往下走：替你拧满）
    const rem = WIND_TURNS - wind.turned;
    Object.assign(wind, { manual: false, t: 0, from: wind.turned, dur: Math.max(0.25, WIND_SEC * rem / WIND_TURNS), fill: wind.clicks >= 1 });   // [gift] fill：手拧到 7 咔松手，剩下的替你拧满（没拖动就松手 = 点一下，不算）
  }
  function keyStopTick() {
    if (!keyStop || keyStop.done || mode !== 'key' || performance.now() - keyStop.at < KEY_STOP_MS) return;
    keyStop.done = true;
    stopSong();
  }
  /** [fb·p1] 「回到布置」：在放 = 停下；还在上弦 = 拧完就收（不出声）；和 ■ 停下同一个结果：解锁、工具栏放回来 */
  let backPending = false;
  function backToEdit() {
    const st = music ? music.state : 'idle';
    if (wind) { backPending = true; return; }
    if (st === 'stopping') return;
    if (st !== 'idle') stopSong();
    else if (appState === 'listen') songOver('stop');
  }
  /** 中途停（按住钥匙）：曲子 2 拍滑停；演出马上解锁 */
  function stopSong() {
    if (music) music.stop();
    stage.setState('idle');
    songOver('stop');
  }
  const easeInOut = (u) => u * u * (3 - 2 * u);
  /** 不用手拧、直接上满弦（收礼页「再听一遍」）：和点一下钥匙一样，整首 */
  function autoWind() {
    unlockAudio();
    if (wind || (music && music.state !== 'idle')) return;
    wind = { turned: 0, clicks: 0, manual: false, t: 0, from: 0, dur: WIND_SEC, spin0: keySpin };
    presTo(0, WIND_SEC);                               // [fb·F1]
    if (appState === 'make') setAppState('listen');
  }
  let songSeen = false;                                // 这一首真的转起来过（解锁音频是异步的：拧完那一刻 music 可能还没建好）
  /** 拧了几咔 → 唱几圈：2 咔一圈，向上取整，1–4 圈 */
  const lapsOfClicks = (n) => Math.max(1, Math.min(4, Math.ceil(n / 2)));
  /** laps：1–4（拧满 = 4，或 false / 不给 = 4） */
  function finishWind(lapsArg) {
    const laps = typeof lapsArg === 'number' ? lapsArg : 4;
    const turns = wind.turned;
    wind = null;
    stage.windDone();
    if (backPending) { backPending = false; stage.setState('idle'); songOver('stop'); return; }   // [fb·p1] 上弦时点了「回到布置」
    keySong = { k0: keySpin, turns };
    songSeen = false;
    withMusic((m) => { m.setScore(buildScore()); m.start({ laps }); });
    stage.setState('playing');
    bus.emit(BUS.SONG_START, { laps });
    if (recv) recv.songStart();
  }
  /** 一首放完 / 被停下：演出解锁回到做；收礼出「我也做一个」 */
  function songOver(why) {
    songSeen = false;
    if (appState === 'listen') setAppState('make');
    if (recv) recv.songOver(why);
    bus.emit('song:over', { why });
  }
  function setAppState(s) {
    if (appState === s) return;
    const prev = appState;
    appState = s;
    if (s !== 'make') { selectTool('look'); ring.visible = false; }
    if (resizeUi) resizeUi.clear();                    // [resize·r12] 开始演奏 / 收礼：取消选中
    toolbar.setPerforming(s === 'listen');
    camDir.onState(s);                                 // [cam·B4] 放歌：凑近着就退回全景
    bus.emit('app:state', { state: s, prev });
  }
  function updateWind(dt, dpos, pos) {
    if (!wind) {
      const sg = music && music.song;
      if (sg && keySong) keySpin = keySong.k0 - keySong.turns * TAU * (sg.gliding ? 0 : clamp((pos - sg.from) / Math.max(1, sg.end - sg.from), 0, 1));   // 按歌的进度倒转；[gift] 起步补齐那 0.25 秒（位置往回滑到起唱线）不算唱过：钥匙不回跳
      else if (!keySong && music && music.state !== 'idle' && music.state !== 'winding') keySpin -= dpos * BEAT_A * 0.35;   // 旧桩：播放时慢慢倒转
      key.rotation.x = keySpin;
      return;
    }
    let done = false;
    if (!wind.manual) {
      wind.t += dt;
      const u = Math.min(1, wind.t / wind.dur);
      wind.turned = wind.from + (WIND_TURNS - wind.from) * easeInOut(u);
      done = u >= 1;
    }
    const n = Math.min(WIND_CLICKS, Math.floor(wind.turned * 3 + 1e-6));
    while (wind.clicks < n) {
      const i = wind.clicks++;
      stage.windTick(i, WIND_CLICKS);
      const fillLast = wind.fill && i === WIND_CLICKS - 1;   // [gift] 替你补满的那一咔：重一点的咔哒 + 手机一次 22 ms 重震（和手拧满一样）
      withMusic((m) => m.windUp(1, null, fillLast ? { accent: 1.8 } : undefined));
      if ((wind.manual || fillLast) && coarse && navigator.vibrate) try { navigator.vibrate(i === WIND_CLICKS - 1 ? 22 : 9); } catch (e) { /* 不支持就算了 */ }   // [blind·12-08] 手拧时每一咔轻震一下，拧满重一点
      if (fillLast) wind.hold = 0.22;                  // [gift] 这一咔先单独响完，前奏再起（不然被前奏盖住）
    }
    keySpin = wind.spin0 + wind.turned * TAU;
    key.rotation.x = keySpin;
    if (wind.hold > 0) { wind.hold -= dt; if (wind.hold > 0) return; }   // [gift] 补满那一咔之后停一拍再开唱
    if (done || wind.turned >= WIND_TURNS) finishWind(false);
  }

  // —— 输入 ——
  // 按下时按顺序判定：钥匙 → 立件（等松手或拖动再定：没动 = 点它唱一声；拖动 = 拿着换地方，拖出岛 = 拿走；不管当前是刷子还是立件工具）
  //   → 岛面（立件工具：拿着虚影，松手放下；刷子：刷）→ 其余是转视角（没动就松手且点在罩子上 = 点罩子；来回晃 = 摇一摇）。
  const pointers = new Map();
  let mode = null, last = null, hover = null, gesture = null, lastPtr = null, press = null, moving = null, hoverProp = null;
  const TAP_PX = 7, TAP_MS = 550;
  function pick(cx, cy) { setRay(cx, cy); return terrain.raycast(ray.ray); }
  /**
   * 按到了哪件立件（硬停点 2 · H1）。不取「射线碰到的第一件」：灯杆细、灯晕大，站在雪人前面时按雪人会拿起灯。
   *   1. 候选：指针这条射线穿过的所有立件（只算实体网格，不算灯晕 / 光点这类加色发光片）；一件都没碰到时，
   *      再在指针周围 PICK_TOL 像素一圈补 8 条射线（灯杆、小石头不用按得很准）。
   *   2. 每个候选算它实体部分在屏幕上的外框，取「指针离外框中心最近」（按外框半宽 / 半高归一）的那件；
   *      射线上越靠后的、只被周围那一圈碰到的，各加一点距离，挡在前面且按得正的仍然优先。
   */
  const PICK_TOL = coarse ? 14 : 8;
  const _pv = new THREE.Vector3(), _pb = new THREE.Box3();
  const isSolid = (o) => {
    if (!o.isMesh || o.isSprite) return false;
    const m = o.material;
    if (!m || (Array.isArray(m) ? m.every((x) => !x.visible || x.blending === THREE.AdditiveBlending) : (!m.visible || m.blending === THREE.AdditiveBlending))) return false;
    for (let q = o; q; q = q.parent) if (!q.visible) return false;
    return true;
  };
  const ownerOf = (o) => { while (o && !o.userData.type) o = o.parent; return o ? props.find((p) => p.g === o && !p.dying) || null : null; };
  /** 立件实体部分的屏幕外框（像素） */
  function footprint(p) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    p.g.updateWorldMatrix(true, true);
    p.g.traverseVisible((o) => {
      if (!isSolid(o)) return;
      let b;
      if (o.isInstancedMesh) { if (!o.boundingBox) o.computeBoundingBox(); b = o.boundingBox; }
      else { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); b = o.geometry.boundingBox; }
      if (!b || b.isEmpty()) return;
      _pb.copy(b);
      for (let k = 0; k < 8; k++) {
        _pv.set(k & 1 ? _pb.max.x : _pb.min.x, k & 2 ? _pb.max.y : _pb.min.y, k & 4 ? _pb.max.z : _pb.min.z).applyMatrix4(o.matrixWorld).project(camera);
        const sx = (_pv.x + 1) / 2 * innerWidth, sy = (1 - _pv.y) / 2 * innerHeight;
        if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy;
      }
    });
    return x0 <= x1 ? { x0, y0, x1, y1 } : null;
  }
  function pickProp(cx, cy) {
    const live = liveProps();
    if (!live.length) return null;
    const groups = live.map((p) => p.g);
    const cand = new Map();                              // 立件 → 额外距离（射线上的先后 / 只被周围一圈碰到）
    const cast = (x, y, extra) => {
      setRay(x, y);
      let rank = 0;
      for (const h of ray.intersectObjects(groups, true)) {
        if (!isSolid(h.object)) continue;
        const p = ownerOf(h.object);
        if (!p || cand.has(p)) continue;
        cand.set(p, extra + 0.15 * rank++);
      }
    };
    cast(cx, cy, 0);
    if (!cand.size) for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; cast(cx + Math.cos(a) * PICK_TOL, cy + Math.sin(a) * PICK_TOL, 0.5); }
    setRay(cx, cy);                                       // 别的拾取（地面、罩子）接着用指针这条射线
    let best = null, bestS = Infinity;
    for (const [p, extra] of cand) {
      const f = footprint(p);
      if (!f) continue;
      const hw = (f.x1 - f.x0) / 2 + PICK_TOL, hh = (f.y1 - f.y0) / 2 + PICK_TOL;
      const s = Math.hypot((cx - (f.x0 + f.x1) / 2) / hw, (cy - (f.y0 + f.y1) / 2) / hh) + extra;
      if (s < bestS) { bestS = s; best = p; }
    }
    return best;
  }
  /** 点在罩子玻璃上（不是岛、不是底座）：返回世界坐标的落点 */
  //   [scene·r2] 解析判定（lab/dome.js hitCase）：原来对罩子 + 底座整组网格 raycast（约 11.5 万三角面），每次按下 / 悬停多 ≈ 23 ms
  const _hcRay = new THREE.Ray(), _hcM = new THREE.Matrix4();
  function hitDome(cx, cy) {
    setRay(cx, cy);
    _hcM.copy(dome.matrixWorld).invert();
    const h = hitCase(_hcRay.copy(ray.ray).applyMatrix4(_hcM));
    return h && h.what === 'dome' ? h.point.applyMatrix4(dome.matrixWorld) : null;
  }
  /** 拿起：记下「按下点 → 立件脚」的屏幕偏移，拖的时候脚跟着走（按在灯头上拖，灯不会一下跳到灯头后面的地上） */
  function startMove(p, px, py) {
    editBegin('prop'); pushUndo();
    const v = new THREE.Vector3(p.x, terrain.height(p.x, p.z), p.z).project(camera);
    moving = { p, dx: (v.x + 1) / 2 * innerWidth - px, dy: (1 - v.y) / 2 * innerHeight - py }; p.g.visible = false; mode = 'move';
    bus.emit('prop:pickup', { id: p.id, kind: p.type, x: p.x, z: p.z });   // [edit·b3] 拿起：原地淡脚印 + 上行音
    if (hang.isHung(p)) { moving.dx = 0; moving.dy = 0; }   // [hang] 从树顶拿下的星：脚在树下好几百像素，不能按「按下点 → 脚」的偏移拖，直接跟着指针
  }
  function finishMove() {
    const p = moving.p; moving = null;
    p.g.visible = true;
    const aimed = hang.aim(p.type, lastPtr, p);                    // [hang] 拖一颗星到小松上 = 挂上
    if (!hover && !aimed) { bus.emit('prop:dropout', { kind: p.type, x: p.x, y: p.g.position.y, z: p.z }); removeProp(p); editEnd(true); return; }   // 拖出岛：拿走（[edit·b3] 散成雪尘）
    const s = aimed ? aimed.s : yieldPlace(p.type, hover.x, hover.z);
    if (s && (s.step !== p.step || Math.abs(s.r - p.r) > 1e-6)) { relocate(p, s); editEnd(true); return; }
    if (!s) { const q = snapPlace(hover.x, hover.z); if (q.step !== p.step || Math.abs(q.r - p.r) > 0.3) { preview.reject(p.type, { x: q.x, y: hover.y, z: q.z }, terrain); bus.emit('place:bounce', { kind: p.type, x: hover.x, z: hover.z, sx: lastPtr ? lastPtr.x : null, sy: lastPtr ? lastPtr.y : null, reason: 'move' }); } }   // [edit·b2] 挪到放不下的地方：弹回原处 + 一句话（没挪动就不说）
    undoStack.pop(); editEnd(false);                               // 让不了 / 没挪：弹回原处
  }
  /** 一盒最多 MAX_PROPS 件：链接（codec3）只装得下这么多，多出来的会在复制链接时被丢掉，所以界面上就到此为止 */
  const boxFull = () => liveProps().length >= MAX_PROPS;
  /** [edit·b2] 点到已有立件时放新的：先照常让位（同一拍调半径），还不行就试相邻的拍（±1、±2），离点下去的地方最近的先 */
  function besidePlace(kind, x, z) {
    for (const d of [1, -1, 2, -2]) {
      const c = Math.cos(d * BEAT_A), sn = Math.sin(d * BEAT_A);
      const s = yieldPlace(kind, x * c - z * sn, x * sn + z * c);
      if (s) return s;
    }
    return null;
  }
  function finishPlace(opt = {}) {
    const sx = lastPtr ? lastPtr.x : null, sy = lastPtr ? lastPtr.y : null;   // [edit·b2] 放不下的小签出在手指旁边
    if (boxFull()) {                                               // 满了：红影弹回 + 一句轻提示（不放）
      if (hover) { const q = snapPlace(hover.x, hover.z); preview.reject(state.tool, { x: q.x, y: hover.y, z: q.z }, terrain); }
      toast(`盒子装满了：最多 ${MAX_PROPS} 件。拖一件出岛就能腾出位置`, 3);
      bus.emit('place:bounce', { kind: state.tool, x: hover ? hover.x : null, z: hover ? hover.z : null, sx, sy, reason: 'full' });
      editEnd(false);
      return;
    }
    const aimed = opt.beside ? null : hang.aim(state.tool, lastPtr);   // [hang]（[edit·b2] 点在已有立件上放新的：不当成挂）
    let s = aimed ? aimed.s : hover ? yieldPlace(state.tool, hover.x, hover.z) : null;
    if (!s && hover && opt.beside && !hang.only(state.tool)) s = besidePlace(state.tool, hover.x, hover.z);
    const sqOld = state.tool === 'squirrel' ? liveProps().find((q) => q.type === 'squirrel') : null;   // [fb·12-06] 只有一只：再放 = 搬过去
    if (s && sqOld) { pushUndo(); relocate(sqOld, s); editEnd(true); return; }
    if (s) { pushUndo(); addProp(state.tool, s.x, s.z); editEnd(true); return; }
    if (hover) { const q = snapPlace(hover.x, hover.z); preview.reject(state.tool, { x: q.x, y: hover.y, z: q.z }, terrain); }   // 红影闪一下；[edit·b2] 手指旁出一句「这里放不下」（fx/touch.js）
    bus.emit('place:bounce', { kind: state.tool, x: hover ? hover.x : null, z: hover ? hover.z : null, sx, sy });
    editEnd(false);
  }
  /**
   * [edit·b2] 拿着摆件点到已有立件（用户 12-08 拍板 6A）：一律在旁边放一个新的。落点 = 手指下的地面（射线穿过立件打到的那一点），
   *   离被点的立件太远（打到它后面老远的地上）就用它脚下；之后走 finishPlace 的让位。选中 / 调大小改成长按（LONG_MS），或先放下工具再点。
   */
  const LONG_MS = 480;
  function placeBeside(pr) {
    const q = pr.p, g = pick(pr.x, pr.y);
    const foot = new THREE.Vector3(q.x, terrain.height(q.x, q.z), q.z);
    if (resizeUi) resizeUi.clear();
    editBegin('prop');
    hover = g && Math.hypot(g.x - q.x, g.z - q.z) < 1.4 ? g : foot;
    finishPlace({ beside: true });
  }
  function cancelHold() {
    if (mode === 'move' && moving) { moving.p.g.visible = true; moving = null; undoStack.pop(); editEnd(false); }
    else if (mode === 'place') editEnd(false);
  }
  /** 点立件：做一下过线时的小动作，唱一声（设计稿 §6） */
  // [fb·p1] 放歌中（上弦 / playing / pausing / paused / stopping）点立件、点罩子一律不出声，只留画面（弹一下、松鼠看过去、扬雪）：
  //   乱点的音不对拍、和弦不对，会搅乱主旋律（p7 分析 recv_tap.json）。收礼人、做的人自己试听都一样。拧之前 / 放完照常出声。
  const songBusy = () => !!wind || !!(music && music.state !== 'idle');
  function tapProp(p) {
    if (!FLAGS.tapProp || p.dying) return;
    unlockAudio();
    if (p.type === 'squirrel') { if (compRef) compRef.play('cheer'); bus.emit(BUS.TAP_PROP, { id: p.id }); return; }   // [fb·12-06] 点松鼠：它欢呼一下（不唱）
    stage.hit({ obj: p.g, kind: p.type, band: p.band, when: audio.now() });
    if (!songBusy()) withMusic((m) => { if (m.state === 'idle') m.preview(p.type, p.band); });
    bus.emit(BUS.TAP_PROP, { id: p.id });
  }
  /** [fb·p1] 玻璃声的音高：原来固定 D7（MIDI 98），和 B 调等不合；改取当前曲子调式音阶里离 D7 最近的音（生成式 / 还没建好 = D7） */
  const PC_OF = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
  function glassFreq() {
    let midi = 98;
    const t = music && music.tune, m = t && /^([A-G][#b]?)(m?)$/.exec(t.key || '');
    if (m && PC_OF[m[1]] != null) {
      const tonic = PC_OF[m[1]], scale = m[2] ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
      for (let d = 0; d <= 6; d++) { if (scale.includes((((98 + d - tonic) % 12) + 12) % 12)) { midi = 98 + d; break; } if (scale.includes((((98 - d - tonic) % 12) + 12) % 12)) { midi = 98 - d; break; } }
    }
    return 440 * Math.pow(2, (midi - 69) / 12);
  }
  /** 点罩子：扬起一团雪，玻璃轻响一声 */
  function tapDome(pt) {
    unlockAudio();
    snow.puff(pt);
    const pan = Math.max(-0.6, Math.min(0.6, (lastPtr ? lastPtr.x / innerWidth - 0.5 : 0) * 1.2));
    if (!songBusy()) whenAudio((a) => { if (!songBusy()) a.trigger({ voice: 'glass', freq: glassFreq(), velocity: 0.3, pan }); });   // [fb·p1] 放歌中不响；音高取当前曲调里离 D7 最近的音
    bus.emit(BUS.TAP_DOME, {});
  }
  /** 开始转视角（从 (x, y) 起算）；press0 给了就是「可能是点一下」：点罩子扬雪、双击回正 */
  function beginOrbit(x, y, press0 = null) {
    mode = 'orbit'; last = { x, y }; press = press0;
    if (lastPtr && lastPtr.type === 'mouse') canvas.style.cursor = 'grabbing';
    eggs.orbitStart(x, performance.now());
  }
  let spaceDown = false, lastTap = null, orbitMoved = false;   // [cam·F2] orbitMoved：这一下真的拖过视角
  canvas.addEventListener('pointerdown', (e) => {
    cameraFocus.cancel();                              // 用户一碰就把机位还给用户（停在此刻，不缓回）
    unlockAudio();                                     // 任何一次按下都是手势：第一次就解锁（刷地手感声、点立件唱，不必等拧钥匙）
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    lastPtr = { x: e.clientX, y: e.clientY, type: e.pointerType };
    if (pointers.size === 1) orbitMoved = false;
    camDir.touch('hold');                              // [cam·B4] 凑近 / 退后的缓动：手指在屏上时停住（落点不漂），抬手接着走
    if (!isLook()) dock.collapse();                    // [cam·B4] 手机：拿着东西碰画面 = 托盘收成手持条
    if (pointers.size === 2) {
      // [resize·r12] 手机：第一指按在选中的立件上（按着 / 正拖着它），或两指中点落在它身上 = 双指捏合调整体，不转视角
      const sp = resizeUi && resizeUi.sel, [a0, b0] = [...pointers.values()];
      const onSel = !!sp && canResize() && ((mode === 'press' && press && press.p === sp) || (mode === 'move' && moving && moving.p === sp) || pickProp((a0.x + b0.x) / 2, (a0.y + b0.y) / 2) === sp);
      if (mode === 'paint') { terrain.endStroke(); strokeEnd(); editEnd(); }
      if (mode === 'place' || mode === 'move') cancelHold();
      if (mode === 'key') keyUp();
      if (onSel && resizeUi.pinchBegin()) { mode = 'pinch'; press = null; gesture = { d0: Math.max(10, Math.hypot(a0.x - b0.x, a0.y - b0.y)) }; ring.visible = false; return; }
      mode = 'gesture'; press = null;
      const [a, b] = [...pointers.values()];
      gesture = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      ring.visible = false;
      return;
    }
    if (pointers.size > 2) return;
    // 鼠标右键 / 中键、按着空格：一律转视角（不刷、不放、不拧钥匙、不拿立件）
    if ((e.pointerType === 'mouse' && e.button !== 0) || spaceDown) { beginOrbit(e.clientX, e.clientY); return; }
    if (hitKey(e.clientX, e.clientY)) { mode = 'key'; last = { x: e.clientX, y: e.clientY }; keyDown(); return; }
    // 立件：等松手或拖动再定。没动 = 点它唱一声；拖动 = 做（非「看」）的时候挪它，「看」/ 演出 / 收礼时转视角
    const hp = hang.prefer(pickProp(e.clientX, e.clientY), state.tool);   // [xA] 拿着灯串 / 小鸟按在挂着它的宿主上 = 拿起挂件
    const hangAim = !isLook() && TOOLS[state.tool].kind === 'prop' ? hang.aim(state.tool, { x: e.clientX, y: e.clientY }) : null;   // [hang] 拿着星星按在小松上 = 放（挂），不是拿起树
    if (hp && !hangAim) { mode = 'press'; press = { p: hp, x: e.clientX, y: e.clientY, t: performance.now(), place: !isLook() && TOOLS[state.tool].kind === 'prop' && canResize() }; return; }   // [edit·b2] place：拿着摆件 → 松手放新的，长按才选中
    const p = isLook() ? null : pick(e.clientX, e.clientY) || (hangAim && new THREE.Vector3(hangAim.s.x, terrain.height(hangAim.s.x, hangAim.s.z), hangAim.s.z));
    if (p) {
      if (resizeUi) resizeUi.clear();                  // [resize·r12] 去刷别处 / 放新的：取消选中
      if (TOOLS[state.tool].kind === 'prop') { editBegin('prop'); mode = 'place'; hover = p; return; }
      editBegin('brush'); pushUndo(); mode = 'paint'; last = p; hover = p; feelStarted = false;
      bus.emit('brush:stroke', { phase: 'start', tool: state.tool, x: p.x, y: p.y, z: p.z, r: brushR() });   // [edit·b3]
      return;
    }
    // 其余（「看」下包括岛面）：转视角。没动就松手 = 点：点在罩子玻璃上（不是透过玻璃点岛）扬一团雪；连点两下回正
    const onIsland = isLook() && !!pick(e.clientX, e.clientY);
    beginOrbit(e.clientX, e.clientY, { x: e.clientX, y: e.clientY, t: performance.now(), dome: FLAGS.tapDome && !onIsland ? hitDome(e.clientX, e.clientY) : null });
  });
  canvas.addEventListener('pointermove', (e) => {
    const pt = pointers.get(e.pointerId);
    if (pt) { pt.x = e.clientX; pt.y = e.clientY; }
    lastPtr = { x: e.clientX, y: e.clientY, type: e.pointerType };
    if (mode === 'pinch' && pointers.size >= 2) {      // [resize·r12] 捏合：两指距离之比 = 整体的倍数
      const [a, b] = [...pointers.values()];
      resizeUi.pinchMove(Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)) / gesture.d0);
      return;
    }
    if (mode === 'gesture' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (!orbitMoved) { orbitMoved = true; camDir.touch('orbit'); }   // [cam·B4/F3] 捏合 / 双指转：镜头交还给用户
      camGoal.dist = camRig.clampDist(camGoal.dist * gesture.d / Math.max(10, d));
      camGoal.az -= (mx - gesture.mx) * 0.006; camGoal.pol = clamp(camGoal.pol - (my - gesture.my) * 0.004, 0.25, POL_MAX);
      gesture = { d, mx, my };
      return;
    }
    if (mode === 'key') {
      // 放歌中按在钥匙上又拖开了：是想转视角，不是按住停（手机上手指常落在钥匙边上）
      if (keyStop && !keyStop.done && Math.hypot(e.clientX - keyStop.x, e.clientY - keyStop.y) > TAP_PX * 2) { const k0 = keyStop; keyStop = null; beginOrbit(k0.x, k0.y); return; }
      if (wind && wind.manual) {
        // [blind·12-08] 绕着钥匙画圈 = 转钥匙（画一圈 = 钥匙转一圈）；离钥匙中心太近（角度不稳）时按拖动距离算（原来的手感）
        if (!wind.c) wind.c = keyScreen();
        const ax = last.x - wind.c.x, ay = last.y - wind.c.y, bx = e.clientX - wind.c.x, by = e.clientY - wind.c.y;
        const r = Math.min(Math.hypot(ax, ay), Math.hypot(bx, by));
        const d = r > 26 ? Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) / TAU : Math.hypot(bx - ax, by - ay) / 240;
        wind.turned = Math.min(WIND_TURNS, wind.turned + d);
      }
      last = { x: e.clientX, y: e.clientY };
      return;
    }
    if (mode === 'press') {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) <= TAP_PX) return;
      const hp = press.p;
      const px0 = press.x, py0 = press.y; press = null;
      if (isLook()) { beginOrbit(px0, py0); return; }               // 「看」：按在立件上拖也是转视角，盒子一点不改
      startMove(hp, px0, py0);                                     // 按在立件上拖 = 挪它，不管手里是哪种刷子 / 立件（H1：默认选着「草」时拖灯会刷出草）
      return;
    }
    if (mode === 'orbit') {
      if (!orbitMoved && (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_PX)) { orbitMoved = true; camDir.touch('orbit'); }   // [cam·B4/F3] 拖视角：镜头交还给用户
      camGoal.az -= (e.clientX - last.x) * 0.006;
      camGoal.pol = clamp(camGoal.pol - (e.clientY - last.y) * 0.004, 0.25, POL_MAX);
      last = { x: e.clientX, y: e.clientY };
      eggs.orbitMove(e.clientX, performance.now());
      return;
    }
    if (!mode && e.pointerType === 'mouse') {
      const onKey = hitKey(e.clientX, e.clientY);
      hoverProp = onKey ? null : pickProp(e.clientX, e.clientY);
      canvas.style.cursor = onKey ? 'pointer' : hoverProp ? (isLook() ? 'pointer' : 'grab') : isLook() || spaceDown ? 'grab' : '';
    } else if (mode === 'move') canvas.style.cursor = 'grabbing';
  });
  const endPointer = (e, cancel = false) => {
    pointers.delete(e.pointerId);
    if (mode === 'paint') { terrain.endStroke(); strokeEnd(); editEnd(); }
    else if (mode === 'place') { if (cancel) cancelHold(); else finishPlace(); }
    else if (mode === 'move') { if (cancel) cancelHold(); else finishMove(); }
    else if (mode === 'press') { if (!cancel && !press.long) { if (press.place) placeBeside(press); else { tapProp(press.p); selectByTap(press.p); } } }   // [resize·r12] 点一下：唱一声，同时选中；[edit·b2] 拿着摆件 = 在旁边放新的（长按已在 frame 里选中）
    else if (mode === 'pinch') resizeUi.pinchEnd();
    else if (mode === 'orbit') {
      const tap = !cancel && press && Math.hypot(e.clientX - press.x, e.clientY - press.y) <= TAP_PX && performance.now() - press.t < TAP_MS;
      if (tap && press.dome) tapDome(press.dome);
      if (tap && resizeUi) resizeUi.clear();           // [resize·r12] 点空白处（罩子、岛面、底座、空中）= 取消选中
      if (tap) {                                                   // 连点两下（空处 / 底座 / 罩子，「看」下含岛面）= 回正
        const now = performance.now();
        if (lastTap && now - lastTap.t < 340 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { resetView(); lastTap = null; }
        else lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
    } else if (mode === 'key') keyUp();
    if (mode !== 'gesture') press = null;
    if (pointers.size === 0) { if (orbitMoved && faceChip) faceChip.dragged(); orbitMoved = false; }   // [cam·F2] 拖过视角、停手 1 秒：浮出「设为 TA 的第一眼」
    if (pointers.size === 0) { mode = null; press = null; canvas.style.cursor = isLook() ? 'grab' : ''; if (e.pointerType === 'touch') { hover = null; lastPtr = null; ring.visible = false; } }
    else if ((mode === 'gesture' || mode === 'pinch') && pointers.size === 1) mode = 'none';   // [resize·r12] pinch
  };
  /** [resize·r12] 点到的立件 → 选中（灯串是小松身上的：选它挂着的那棵树；没挂在树上的灯串不调） */
  function selectByTap(p) {
    if (!resizeUi || !canResize() || !p || p.dying) return;
    const t = p.type === 'lights' ? hang.hostOf(p) : p;
    if (t && PROP_MAKERS[t.type]) resizeUi.select(t); else resizeUi.clear();
  }
  canvas.addEventListener('pointerup', (e) => endPointer(e));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());   // 右键拖 = 转视角，不弹浏览器菜单
  canvas.addEventListener('pointercancel', (e) => endPointer(e, true));
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' && !pointers.size) { hover = null; hoverProp = null; lastPtr = null; ring.visible = false; } });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); cameraFocus.cancel(); camDir.touch('orbit'); camGoal.dist = camRig.clampDist(camGoal.dist * Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  // 空格 + 拖 = 转视角（任何工具下）；Esc = 放下手里的工具，回到「看」
  addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space') { spaceDown = true; if (!mode) canvas.style.cursor = 'grab'; e.preventDefault(); }
    if (e.key === 'Escape' && !howto.isOpen && !(welcome && welcome.isOpen)) { if (resizeUi) resizeUi.clear(); selectTool('look'); }   // [resize·r12] Esc 也取消选中
  });
  addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; if (!mode) canvas.style.cursor = isLook() ? 'grab' : ''; } });
  /** 回正：缓回默认全景（不跳）；[cam·F2] 岛也转回朝向 TA 的那一面（在唱 / 在拧就不动） */
  function resetView() {
    camDir.markWide();                                 // [cam·B4/F3] 停掉镜头调度的缓动（凑近着 = 记成用户要全景；收礼运镜 = 这一首交还给用户）
    presentFace(0.9);
    const w = camRig.fitWide();
    camRig.wideDist = w.dist; camRig.setWideRef(w);
    const d = (((w.az - cam.az) % TAU) + TAU * 1.5) % TAU - TAU / 2;   // 走近的那一边
    camGoal.az = cam.az + d; camGoal.pol = w.pol; camGoal.dist = w.dist; camGoal.target.copy(w.target);
    bus.emit('view:reset', {});
  }

  function applyBrush(dt) {
    if (mode !== 'paint' || !hover) return;
    const T = TOOLS[state.tool], r = brushR();
    const from = last || hover, to = hover;
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    const sp = r * 0.25, n = Math.max(1, Math.ceil(dist / sp));
    const g0 = brushSample(to.x, to.z, r);                 // [edit·b3] 这一下底层改了多少（0 = 白刷：刷的东西这里已经满了）
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      terrain.stamp(state.tool, from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t, r, (T.rate * dt) / n + (dist > 0.001 ? T.move * Math.min(sp, dist) / r : 0));
    }
    last = to;
    { const g1 = brushSample(to.x, to.z, r); let gain = 0; for (let i = 0; i < g0.length; i++) gain += Math.abs(g1[i] - g0[i]);
      bus.emit('brush:stroke', { phase: 'move', tool: state.tool, x: to.x, y: terrain.height(to.x, to.z), z: to.z, r, gain, dt, cap: state.tool === 'raise' && terrain.capHit > 0 }); }
    // 刷地手感声（E 线 brushFeel：不进曲子；music 自己限 ≥ 70 ms 一下）：一笔开头响一下，之后动起来才响
    if (music && music.brushFeel && (dist > 0.004 || !feelStarted)) { feelStarted = true; music.brushFeel(state.tool, { speed: Math.min(1, dist / Math.max(dt, 1e-3) / 6) }); }
  }
  let feelStarted = false;
  /** [edit·b3] 笔下 9 个采样点的底层（五层 + 高度），前后一比就知道这一下改没改东西 */
  function brushSample(x, z, r) {
    const out = new Float32Array(54), L = terrain.L0;
    for (let k = 0; k < 9; k++) {
      const a = (k / 8) * TAU, rr = k === 8 ? 0 : r * 0.5, n = terrain.nearest(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
      out[k * 6] = L.grass[n]; out[k * 6 + 1] = L.snow[n]; out[k * 6 + 2] = L.water[n]; out[k * 6 + 3] = L.flower[n]; out[k * 6 + 4] = L.path[n]; out[k * 6 + 5] = terrain.H[n];
    }
    return out;
  }
  function strokeEnd() { const h = hover || last; bus.emit('brush:stroke', { phase: 'end', tool: state.tool, x: h ? h.x : 0, y: h ? terrain.height(h.x, h.z) : 0, z: h ? h.z : 0 }); }

  // —— 示范、整理 ——
  // v2 用自己的示范（demo2.js：一个主景 + 两处差一点 + 礼物盒，和弦进行与拍位照旧）；lab/demo.js 的 runDemo 留给 lab/brush.html，不改
  function doDemo(animate = false) {
    clearAll();
    for (const p of [...props]) removeProp(p, false);
    const fits = (t, x, z) => { const s = snapPlace(x, z); return !PROP_MAKERS[t] || preview.fits(t, s.x, s.z, terrain.height(s.x, s.z)); };
    return runDemo2({ terrain, addProp, settle, fits, animate, has: canPick, place: yieldPlace }).then(() => { for (const p of liveProps()) resnap(p); });
  }
  function settle() {
    for (let k = 0; k < 4; k++) terrain.update(0, true);
    for (const l of layers) l.update(0, true);
    for (const p of props) { if (!p.dying) { p.t = 1; setPropScale(p); } }   // [resize·r12]
    updateProps(0);
  }

  // —— 主循环 ——
  const clock = new THREE.Clock();
  let frames = 0, fpsT = 0, fps = 0, ftAcc = 0, ftN = 0, lastPos = 0, prevBand = null, lastPrevSound = 0, prevKey = '', lastHoldKey = '', lastHovKey = '', snowT = 0, snowRate = 1;
  const chip = document.createElement('div');
  chip.id = 'dragchip'; chip.textContent = '松手就拿走';
  document.body.appendChild(chip);
  function dragChip(p) { chip.classList.toggle('on', !!p); if (p) chip.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`; }
  let frameN = 0;
  function frame() {
    if (frameN === 0) boot.mark('frame1');           // [P2 启动] 第一帧（含后期链小程序、阴影深度材质的同步编译和上传）
    const dt = Math.min(0.05, clock.getDelta());
    clockT = clock.elapsedTime;
    renderer.info.reset();
    // 播放位置 → 盒子组转角
    const pos = music ? music.pos(audio.now()) : lastPos;
    const dpos = pos - lastPos; lastPos = pos;
    if (presTw) {                                      // [fb·F1] 呈现偏移的缓动（平滑起止）
      presTw.t += dt;
      const u = presTw.dur > 0 ? Math.min(1, presTw.t / presTw.dur) : 1, e = u * u * (3 - 2 * u);
      presOff = presTw.from + (presTw.to - presTw.from) * e;
      if (u >= 1) { const r = presTw.res; presTw = null; if (r) r(); }
    }
    applySpin(pos);
    updateWind(dt, dpos, pos);
    if (songEndAt != null && audio.now() >= songEndAt) {   // 一首歌放完：岛停住，经线珠子回到铜色，再点钥匙重新拧
      if (wind || !music || music.state === 'winding') songEndAt = null;                 // 已经又在拧了
      else if (music.state === 'idle') { songEndAt = null; stage.setState('idle'); if (songSeen || appState !== 'make') songOver('end'); }
      // 否则 music 的调度还没翻到 idle（最多晚 25 ms），下一帧再看
    }
    if (music && music.state === 'playing') songSeen = true;
    else if (songSeen && !wind && music && music.state === 'idle' && songEndAt == null) songOver('end');   // 兜底：没收到 end 事件也解锁
    keyStopTick();                                     // R15：放歌中按住钥匙 0.4 秒才停
    if (mode === 'press' && press && press.place && !press.long && performance.now() - press.t > LONG_MS) {   // [edit·b2] 拿着摆件长按已有立件 = 选中它（唱一声 + 调大小）
      press.long = true; tapProp(press.p); selectByTap(press.p);
      if (coarse && navigator.vibrate) try { navigator.vibrate(10); } catch (er) { /* 无 */ }
    }
    { const sg = music && music.song; toolbar.progress(sg && !sg.aborted ? sg : null, pos); if (recv) recv.progress(sg && !sg.aborted && music.state !== 'idle' ? sg : null, pos); }   // [blind·12-08] 收礼页：底部「正在唱」
    ui.classList.toggle('is-playing', !!wind || !!(music && music.state !== 'idle' && music.state !== 'stopping'));   // [ui·r12] 播放键 / 声波
    // 相机缓动（盒子坐标），再整体转 α
    camDir.update(dt);                                 // [cam·B4/F3] 镜头调度在缓动：直接写 cam 和 goal（下面的跟随就不再拖尾）
    const k = 1 - Math.exp(-dt * 12);
    const G = focusGoal(dt);                           // 首演聚焦（C1）：在用户的机位目标上叠一点推近；没有就是 camGoal
    cam.az += (G.az - cam.az) * k; cam.pol += (G.pol - cam.pol) * k; cam.dist += (G.dist - cam.dist) * k;
    cam.target.lerp(G.target, k);
    applyCamera();
    if (focus && focus.w > 0.01) {                     // 钥匙要留在画面里：出框就把推近量往回收
      const ks = keyScreen();
      if (ks.x < 0 || ks.x > innerWidth || ks.y < 0 || ks.y > innerHeight - 40) focus.amount *= 0.96;   // 钥匙中心出框（底下留出工具栏一截）才收
    }
    // 岛在转：光标下的落点每帧重新拾取（鼠标悬停 / 正在刷 / 拿着立件）
    if (lastPtr && mode === 'move') hover = pick(lastPtr.x + moving.dx, lastPtr.y + moving.dy);
    else if (lastPtr && (mode === 'paint' || mode === 'place' || (!mode && lastPtr.type !== 'touch' && !isLook()))) hover = pick(lastPtr.x, lastPtr.y);
    else if (!mode && isLook()) hover = null;
    applyBrush(dt);
    { // 笔刷经过把草和花推开
      const ub = field.uniforms.uBrush.value, on = hover && TOOLS[state.tool].kind === 'brush';
      const g = on ? (mode === 'paint' ? 1 + 0.8 * (touch ? touch.whiteK : 0) : 0.3) : 0;   // [edit·b3] 白刷：已有的草和花倒伏得更开
      if (on) { ub.x += (hover.x - ub.x) * (ub.w > 0.02 ? 0.5 : 1); ub.y += (hover.z - ub.y) * (ub.w > 0.02 ? 0.5 : 1); ub.z = brushR(); }
      ub.w += (g - ub.w) * (1 - Math.exp(-dt * 10));
    }
    terrain.update(dt);
    for (const l of layers) l.update(dt);
    updateProps(dt);
    if (scoreDirty && !terrain.flowQ.length) commit('edit');
    // 鼠标停在立件上时不画笔刷光圈（按下去是拿起它，不是刷；光标是手形）
    const brushing = hover && TOOLS[state.tool].kind === 'brush' && (mode === 'paint' || (!mode && !hoverProp));
    if (brushing) updateRing(hover, brushR()); else ring.visible = false;
    // 拿着立件（悬停、按住拖、拖着已有的一件）：虚影放在吸附 + 让位后的位置；对应珠子预亮 + 试听（换带或换种类时才响，至少隔 0.18 秒）
    const holdKind = mode === 'move' ? moving.p.type : TOOLS[state.tool].kind === 'prop' && (mode === 'place' || !mode) ? state.tool : null;
    const aimed = hang.aim(holdKind, lastPtr, mode === 'move' ? moving.p : null);   // [hang] 指到小松：吸到树顶
    const snapped = aimed ? aimed.s : holdKind && hover ? yieldPlace(holdKind, hover.x, hover.z) : null;
    preview.update(holdKind && (hover || aimed) ? holdKind : null, snapped || (holdKind && hover ? snapPlace(hover.x, hover.z) : null), terrain, dt);
    hang.ghost(aimed);                                 // [hang] 虚影挪到树顶
    if (holdKind && preview.ghosts[holdKind]) {
      // [resize·r12] 拖着一件调过大小的：虚影也按它的大小（和到了那里要缩到的净空）画；手里拿的新立件 = 1×
      const G = preview.ghosts[holdKind], mv = mode === 'move' && moving ? moving.p : null, uw = mv ? mv.uw : 1, uh = mv ? mv.uh : 1;
      if (GROW_KINDS.has(holdKind)) {   // 松、铃兰在最外一带会缩小放下：虚影跟着缩，能放就是白影
        const f = snapped ? growFit(holdKind, snapped.x, snapped.z, undefined, 0.6, uw, uh) : null;
        const k = f ? f.fitScale : 1;
        G.g.scale.set(k * uw, k * uh, k * uw);
        if (f && preview.hold <= 0) for (const m of G.mats) { m.color.set('#fff6e6'); m.opacity = 0.26; }
      } else if (mv && (uw !== 1 || uh !== 1) && snapped) {
        const q = { type: holdKind, x: snapped.x, z: snapped.z, uw, uh, fitScale: 1, t: 0, g: { userData: {} } };
        applyGrowFit(q, terrain.height(snapped.x, snapped.z));   // 只借它算 fitScale（q 不是真立件，不碰场景）
        G.g.scale.set(q.fitScale * uw, q.fitScale * uh, q.fitScale * uw);
      } else G.g.scale.setScalar(1);
    }
    dragChip(mode === 'move' && !hover && lastPtr);
    const band = snapped ? snapped.band : null;
    if (band !== prevBand) { stage.preview(band); prevBand = band; }
    if (band != null && music && `${holdKind}:${band}` !== prevKey && performance.now() - lastPrevSound > 180) {
      prevKey = `${holdKind}:${band}`; lastPrevSound = performance.now();
      music.preview(holdKind, band);
    }
    if (band == null) prevKey = '';
    // 影响圈 + 总线（拖动中只发 hold / hover，不求值）
    // 鼠标停在一件立件上 / 60 秒提示正在点名它：画它自己的圈（灯的 1.2 圈正好碰到雪边，一看就知道往哪挪）
    const ringProp = !mode && hoverProp && !hoverProp.dying ? hoverProp : props.find((p) => p.ringT > 0 && !p.dying);
    if (FLAGS.rings && holdKind && snapped && !(ringProp && !mode && hoverProp)) rings.hold(holdKind, snapped.x, snapped.z);
    else if (FLAGS.rings && ringProp) rings.hold(ringProp.type, ringProp.x, ringProp.z);
    else if (FLAGS.rings && brushing) rings.brush(state.tool, hover.x, hover.z, brushR(), liveProps().filter((p) => !(moving && moving.p === p)));
    else rings.clear();
    rings.update(camera);
    const holdKey = holdKind && snapped ? `${holdKind}:${snapped.step}:${Math.round(snapped.r / R_Q)}` : '';
    if (holdKey !== lastHoldKey) { lastHoldKey = holdKey; bus.emit(BUS.HOLD, snapped && holdKind ? { kind: holdKind, x: snapped.x, z: snapped.z, step: snapped.step, rq: Math.round(snapped.r / R_Q), band: snapped.band } : null); }
    const hovKey = brushing ? `${state.tool}:${hover.x.toFixed(1)}:${hover.z.toFixed(1)}:${brushR().toFixed(2)}` : '';
    if (hovKey !== lastHovKey) { lastHovKey = hovKey; bus.emit(BUS.BRUSH_HOVER, brushing ? { x: hover.x, z: hover.z, r: brushR(), tool: state.tool } : null); }
    stage.update(dt, audio.now(), camera);
    updateAll(mounted, dt, audio.now(), pos);
    snow.update(dt, camera, renderer);
    terrain.uTime.value = clock.elapsedTime;
    snowRate += (1 + 2.2 * snow.windK - snowRate) * (1 - Math.exp(-dt * 2));   // 暴风雪：常驻落雪也跟着变急
    snowT += dt * snowRate;
    snowfall.userData.uTime.value = snowT;
    motes.userData.update(clock.elapsedTime, snowfall.material.uniforms.uScale.value, terrain.lampU.value);
    snowfall.material.uniforms.uScale.value = innerHeight * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    SHADE.uniforms.uShadeTime.value = clock.elapsedTime;
    if (resizeUi) resizeUi.update(dt);                 // [resize·r12] 选中件的金圈 / 控制柄 / 小卡跟着它（在立件、挂件都摆好之后）
    const t0 = performance.now();
    composer.render(dt);
    ftAcc += performance.now() - t0; ftN++;
    if (frameN++ === 0) { boot.mark('frame1Done'); window.__boot.programsAfterFrame1 = renderer.info.programs.length; }
    warmup.update();                                   // [P2 启动] 后台编译：查就绪（不阻塞），放开门控
    if (warmFrames >= 0 && --warmFrames < 0) scene.remove(warmGroup);   // [P2 启动] 预热件画过一帧就拿掉（不 dispose，见 queueBackground）
    if (warmOne) { warmGroup.remove(warmOne); warmOne = null; }   // [P2 启动] 后台：编好的预热件一帧挂一件（几何上传摊开，不挤在同一帧）
    if (warmQueue.length) { warmOne = warmQueue.shift(); warmGroup.add(warmOne); }
    frames++; fpsT += dt;
    if (fpsT > 1) { fps = frames / fpsT; frames = 0; fpsT = 0; }
  }

  function resize() {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    camRig.onResize(); camDir.onResize(); applyCamera();   // [cam·B4] 凑近着：直接摆到新尺寸下的近景
    grade.uniforms.uRes.value.set(innerWidth, innerHeight);
  }
  addEventListener('resize', resize);

  // —— 各线挂载（约定 §10）：look(F) → fx(C1) → wonders(C2) → ui(G) ——
  const ctx = {
    THREE, renderer, scene, camera, rt, caseRig, terrain, stage, audio,
    get music() { return music; },
    whenMusic: withMusic,
    props: { list: liveProps, byId: (id) => props.find((p) => p.id === id && !p.dying) || null },
    bus, look: null, LOW, mobile: coarse || LOW, capture: CAPTURE, key,
    getBase, getResult: () => curResult, sampleGround: (x, z) => (sgCur ? sgCur(x, z) : groundAt(curGrid, x, z)),
    now: () => audio.now(), pos: () => lastPos,
    flags: FLAGS,
    view: () => ({ cam: camRig.cam, wide: camRig.wideRef || null }),   // [fb·12-06] 背景摄影棚的参照机位（look.js）
  };
  // 约定里 ctx.camera 是 three 的相机；聚焦钩子挂在它上面（协调人定的名字）。PerspectiveCamera 自带一个数值属性 focus（立体相机用，本项目不用），这里覆盖成函数；
  // 同一组函数另在 ctx.cameraFocus 给一份，不想碰相机对象的线用它。
  camera.focus = cameraFocus.focus; camera.release = cameraFocus.release;
  ctx.cameraFocus = cameraFocus;
  const mounted = mountAll([['look', lines.look], ['fx', lines.fx], ['wonders', lines.wonders]], ctx);
  boot.mark('mounted'); boot.stage('scene', 0.8);
  early(scene); await boot.breathe();                  // [p21·加载] 外观、贴花层（最慢的程序）、奇观先编
  function fxMounted() { return mounted.some((m) => m.name === 'fx'); }
  // G 自己的 ui：影响圈、扬雪、上手、彩蛋、选款
  const rings = createRings(scene, terrain);
  const snow = createSnowFx({ scene, terrain, RD, BASE_TOP, LOW });
  function keyScreen() { const v = new THREE.Vector3(); key.updateWorldMatrix(true, true); new THREE.Box3().setFromObject(key).getCenter(v); v.project(camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; }
  /** 60 秒提示：让这件「差一点」的立件呼吸两下（灯：光和光晕；别的：做两下过线小动作） */
  function breathe(id) {
    const p = props.find((q) => q.id === id && !q.dying);
    if (!p) return;
    p.ringT = 4;                                       // 提示期间画它的影响圈
    if (p.type === 'lamp') { p.breath = 2.4; return; }
    stage.hit({ obj: p.g, kind: p.type, band: p.band, when: audio.now() });
    setTimeout(() => stage.hit({ obj: p.g, kind: p.type, band: p.band, when: audio.now() }), 1100);
  }
  caseRig.updateMatrixWorld(true);
  /** [edit·b1] 罩子在屏幕上占的矩形（外接框的 8 个角投影，偏大一点，提示字躲开它用） */
  const _drB = new THREE.Box3(), _drV = new THREE.Vector3();
  function domeRect() {
    dome.updateWorldMatrix(true, true); _drB.setFromObject(dome);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < 8; k++) {
      _drV.set(k & 1 ? _drB.max.x : _drB.min.x, k & 2 ? _drB.max.y : _drB.min.y, k & 4 ? _drB.max.z : _drB.min.z).project(camera);
      const x = (_drV.x + 1) / 2 * innerWidth, y = (1 - _drV.y) / 2 * innerHeight;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // 玻璃球的屏幕轮廓（圆）+ 前沿罩脚的屏幕高度（再往下就是底座，不是玻璃了）
    const R = (DOME.sphere && DOME.sphere.R) || DOME.Req || RD, cyw = BASE_TOP + ((DOME.sphere && DOME.sphere.cy) || 0);
    _drV.set(0, cyw, 0).project(camera); const cx = (_drV.x + 1) / 2 * innerWidth, cy = (1 - _drV.y) / 2 * innerHeight;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    _drV.set(0, cyw, 0).addScaledVector(right, R).project(camera); const r = Math.hypot((_drV.x + 1) / 2 * innerWidth - cx, (1 - _drV.y) / 2 * innerHeight - cy);
    const toCam = new THREE.Vector3(camera.position.x, 0, camera.position.z).normalize(), rim = Math.sqrt(Math.max(0, R * R - (BASE_TOP - cyw) ** 2));
    _drV.set(toCam.x * rim, BASE_TOP, toCam.z * rim).project(camera);
    return { x0, y0, x1, y1, cx, cy, r, yCut: (1 - _drV.y) / 2 * innerHeight };
  }
  const shell = {
    flags: FLAGS, key, glowTex, keyScreen, breathe, snow, whenAudio, openHowto: () => howto.open(), domeRect,
    /** 正在拧 / 在放（含起转、渐慢）/ 手还按着：「怎么玩」不能这时弹 */
    busy: () => !!wind || !!(music && music.state !== 'idle') || pointers.size > 0,
    /** 收礼页：不弹「怎么玩」、不做 60 秒提示，钥匙邀请每次都说 */
    receive: () => appState === 'receive',
    holdHowto: () => !!(personaUi && personaUi.holding()) || !!(ritualRef && ritualRef.quiet),   // [persona] 「怎么玩」排在人格小签 / 卡片之后（onboard.js）；[fb·p2b] 预览中、送礼成功页开着也等
  };
  const onboard = initOnboard(ctx, shell);
  const eggs = initEggs(ctx, shell);
  const guests = initGuests(ctx);
  touch = createTouch({ THREE, ctx, BUS, toast, busy: songBusy, coarse, field });   // [edit·b3] 要在 xa 之前挂：它靠 p.t < 1 认出「刚放下的」
  const xa = createXA({ THREE, ctx, hang, preview });   // [xA]
  mounted.push({ name: 'ui', api: { update(dt, now) { onboard.update(dt); eggs.update(dt); guests.update(dt, now); hang.update(dt); xa.update(dt, now, lastPos); touch.update(dt); } } });   // [xA] xa；[edit·b3] touch
  // —— [cam·F2] 朝向 TA（docs/反馈五条方案.html 2.3）：看到的这一面 = 世界里相机的方位（盒子坐标方位 + α）；TA 的那一面 = 默认方位、呈现偏移到朝向 faceStep 时的方位 ——
  const faceDiff = () => { const w = cam.az + alpha, f = SHOTS.wide.az + KEY_THETA - faceStep * BEAT_A; return ((((w - f) % TAU) + TAU * 1.5) % TAU) - TAU / 2; };
  /** 「设为 TA 的第一眼」：记下此刻看到的这一面；镜头缓回默认方位、岛同时反向转同样的角度（花园不动，钥匙回到老位置） */
  function setFaceHere() {
    if (!editable() || songBusy()) return;
    const p = music ? music.pos(audio.now()) : lastPos;
    const da = ((((SHOTS.wide.az - cam.az) % TAU) + TAU * 1.5) % TAU) - TAU / 2, azEnd = cam.az + da;
    const kc = p + presOff + da / BEAT_A, kr = Math.round(kc), was = faceStep;
    faceStep = ((kr % STEPS) + STEPS) % STEPS;
    presTo(presOff + da / BEAT_A + (kr - kc), 0.9);
    camDir.go({ az: azEnd, pol: cam.pol, dist: cam.dist, target: cam.target.clone() }, 0.9, { tag: 'face' });
    store();
    toast('TA 打开时，先看到这一面', 5, [{ label: '撤销', fn: () => { if (!editable()) return; faceStep = was; store(); presentFace(0.9); } }]);
    bus.emit('face:set', { face: faceStep, was });
  }
  const faceChip = createFaceChip({
    diff: faceDiff, rect: domeRect, onSet: setFaceHere,
    can: () => appState === 'make' && !songBusy() && mode == null && !(ritualRef && ritualRef.state !== 'open') && !(welcome && welcome.isOpen) && !document.body.classList.contains('rt-sealed') && !document.body.classList.contains('rt-busy'),
    floor: () => { const r = dock.inset(), top = r && r.rects.length ? Math.min(...r.rects.map((q) => q.top)) : innerHeight; return top - (dock.phone ? FLOAT_PX : 0); },
  });
  mounted.push({ name: 'facechip', api: { update() { faceChip.update(); } } });
  // [fb·p2a] 外观 / 背景页签：look 模块不在时整类藏起（页签跟着藏，dock.syncTabs）；+picker 强制显示
  const pickerOn = FLAGS.picker && (lines.look || FLAGS._forced.has('picker'));
  for (const c of lookCards) c.hidden = !pickerOn;
  paintLook();
  // [fb·p2a] 右上角「?」= 怎么玩；左侧「换景」= 现成盒那一页
  const helpBtn = document.getElementById('helpbtn');
  if (helpBtn) { helpBtn.hidden = !FLAGS.howto || appState === 'receive'; helpBtn.addEventListener('click', () => howto.open()); }
  welcome = appState === 'receive' ? null : createWelcome({
    presets: PRESETS,
    onPick: (p) => applyPreset(p),
    onEmpty: () => { if (editable()) clearNow('已换成空景'); },
    onClose: () => { onboard.quiet = 0; },             // 关卡之后：钥匙呼吸 +「拧一下钥匙」照常（先听到它唱）；60 秒提示从这时起算
  });

  // —— 启动：链接 → 本机存盘 → 示范 ——
  // 收礼页没有工具栏：全景不再给底下留工具栏那一截，上面让出信笺（手机竖屏原来盒子压在下半屏、上面空一大块，P4）
  // [fb·p2b] 取景模式（ritual 用 framing(mode) 切）：null = 平时；'recv' = 收礼首屏 / 页内预览；'done' = 送礼成功页
  //   recv：宽桌面 = 左右不对称（左 34% 让给斜靠在桌上的信封，球偏右完整露出）；手机 / 窄桌面 = 球上移（顶 0.05），下面让出信封
  //   done：宽桌面 = 右边让出 400 宽的面板（盒子缓到左边约 40%）；手机 = 底部面板，盒子在上半屏
  let framing = appState === 'receive' ? 'recv' : null, framingOpt = {};
  {
    const m0 = camRig.margins.bind(camRig);
    camRig.margins = () => {
      if (!framing && dock.phone && appState !== 'receive') {   // [cam·B4] 手机布置 / 放歌：底部界面（连浮钮那一排）当下边距，球在上面那段里按 45:55 上下留白（放歌时居中）
        const r = dock.inset(), H = innerHeight;
        if (r && r.rects.length) {
          const top = Math.min(...r.rects.map((q) => q.top)), fl = appState === 'make' && !document.body.classList.contains('rt-sealed') ? FLOAT_PX : 10;
          return { top: Math.max(0.06, 56 / H), side: 0.04, bottom: Math.min(0.6, (H - top + fl) / H), vFrac: appState === 'make' ? 0.45 : 0.5 };
        }
      }
      if (!framing) return m0();
      const H = innerHeight, wide = isWide();
      if (framing === 'recv') {
        if (wide) return { top: 0.1, bottom: 0.08, side: 0.04, sideL: 0.34, sideR: 0.04 };
        // 手机：球 + 信封 + 提示字当一组，在安全区里竖向居中；左右各留约 16px（和布置页差不多宽），球尽量大
        const envH = Math.round(recvEnvW() * 0.64);
        return { top: ((framingOpt.topPx || 0) + 16) / H, side: 16 / innerWidth, bottom: 16 / H, below: envH - 20 + 12 + 30 };
      }
      if (framing === 'done') {
        if (wide) return { ...m0(), top: 0.06, side: 0.04, sideL: 0.04, sideR: Math.min(0.45, (framingOpt.rightPx || 448) / innerWidth) };
        return { top: 0.04, side: 0.04, bottom: Math.min(0.62, (framingOpt.bottomPx || 470) / H), vAlign: 'top' };
      }
      return m0();
    };
  }
  function setFraming(mode, opt = {}) { framing = mode || null; framingOpt = opt; resetView(); }
  /** 镜头缓到目标机位（或 1.6 秒到点） */
  const camSettled = () => new Promise((res) => {
    const t0 = performance.now();
    const f = () => {
      const d = Math.abs(cam.az - camGoal.az) + Math.abs(cam.pol - camGoal.pol) + Math.abs(cam.dist - camGoal.dist) * 0.05 + cam.target.distanceTo(camGoal.target) * 0.05;
      if (d < 0.003 || performance.now() - t0 > 1600) res(); else requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  boot.mark('ui');
  applySpin(0);
  setShot('wide');
  let origin = 'demo';
  if (fromHash && fromHash.ok) { if (appState === 'receive') await applyBoxPaced(fromHash.box, 'open', yieldR); else applyBox(fromHash.box, 'open'); origin = 'hash'; }   // [p24·加载] 收礼：一步一让
  else {
    if (fromHash) toast(`链接打不开：${fromHash.error.message}`, 4);
    let saved = null;
    try { saved = localStorage.getItem(STORE_KEY); } catch (e) { /* 无 */ }
    const d = saved ? decodeBox3(saved) : null;
    if (d && d.ok) { applyBox(d.box, 'restore'); origin = 'local'; }
    else {   // [fb·p2a] 示范盒 = 现成盒「炉边小夜」（歌也用它的：我们祝你圣诞快乐）
      await doDemo(false); settle();
      { const h = PRESETS.find((q) => q.id === 'hearth'), d = h && decodeBox3(h.code); if (d && d.ok && songUi) songUi.fromBox(d.box); }
      commit('demo', false); curScene = 'hearth';
      setStartRef(encodeCurrent());                    // [persona·v2] 第一次来：起点 = 示范的炉边小夜
    }
  }
  boot.mark('box');
  early(scene); await boot.breathe();                  // [p21·加载] 盒子里的立件
  const warn = (fromHash && fromHash.ok && fromHash.warn) || null;
  if (warn === 'LOOK_UNKNOWN') toast('这个盒子用了新款外观，这里先按默认样子显示', 4);
  // [companion] 雪地松鼠：首帧之前进场景（和礼物盒 / 星星同一份 'm2' 程序，不新增程序；收礼页也在）
  // [p24·加载] A7（陪伴松鼠提前建、壳毛程序早发）试过又退回：对象 / 材质的创建顺序一变，透明的粒子层和罩子折射的先后跟着变，
  //   逐像素对比里有几十个像素的雪点不一样（docs/加载速度分析_Fable.html 第 8 节）；电脑上也没量到它让编译变早。这里仍在原来的时刻建
  await yieldR();                                      // [p24·加载] 收礼页：让一帧
  const companion = createCompanion({ THREE, caseRig, base, key, camera, LOW, bus, BUS, music: () => music, props: ctx.props, BASE_TOP, renderer });
  compRef = companion; bindSquirrel();                 // [fb·12-06] 链接 / 存盘里已有的那只（立件比 companion 先建）
  // [ritual] 写信 / 封存 / 收礼拆封；收礼页的信笺等拆开、读完再出（gate）
  /**
   * [gift] 明信片的照片（F1 遗留第 4 条）：手机上按屏幕分辨率截，放到 1080 宽会略软。这里把渲染分辨率临时调到 k 倍（≤ 2，总像素 ≤ 4.2M），
   *   画一帧交给 fn(canvas) 截下来，马上换回原分辨率再画一帧 —— 同一个任务里做完，屏幕上看不到大的那一帧。返回 fn 的结果。
   */
  let handUi = null;                                   // [gift·b5] 亲手痕迹（mountHand，见下面 persona 之后）
  function grabHi(fn, k = 2) {
    const pr = renderer.getPixelRatio();
    const kk = Math.max(1, Math.min(k, Math.sqrt(4.2e6 / Math.max(1, innerWidth * innerHeight * pr * pr))));
    if (kk <= 1.01) { composer.render(0.016); return fn(renderer.domElement); }
    try {
      renderer.setPixelRatio(pr * kk); composer.setPixelRatio(pr * kk);
      composer.render(0.016);
      return fn(renderer.domElement);
    } finally {
      renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
      composer.render(0.016);
    }
  }
  const ritual = mountRitual({
    THREE, bus, BUS, state: () => appState, decode: decodeBox3, key, base, caseRig, camera, audio, unlock: unlockAudio, music: () => music, LOW, BASE_TOP,
    letter: { get: () => letterState, set: (l) => { letterState = l && (l.to || l.text || l.from) ? { to: l.to || '', text: l.text || '', from: l.from || '' } : null; store(); } },
    encode: () => encodeCurrent(), mint: () => encodeCurrent(true),
    get persona() { return personaUi; }, companion,
    particles: () => (ctx.fx && ctx.fx.api && ctx.fx.api.particles) || null,
    resetView, selectLook: () => selectTool('look'), toast,
    grab: () => { composer.render(0.016); return renderer.domElement; }, frame: () => ({ objects: [dome, base], camera }),   // [fb·p2b] 邮票截图
    settle: camSettled, framing: setFraming, stopSong: () => backToEdit(), autoWind,   // [fb·p2b] 取景、页内预览
    present: presentFace,                              // [fb·F1] 邮票 / 预览 / 送礼成功页 / 明信片：岛转到朝向 TA 的那一面
    changeFace: () => faceChip.hint(),                 // [cam·F2] 写信页「换一面」：回到布置，浮出小签
    song: { name: () => (songUi ? songUi.nameOf(songUi.resolve()) : ''), open: () => { if (songUi) songUi.setOpen(true); } },   // [edit·b1] 写信页显示歌名，点开能改
    grabHi, pixelScale: () => renderer.domElement.width / innerWidth,   // [gift] 明信片照片按 2× 画一帧再截（照片那块不够 1080 像素宽时）
    hand: () => (handUi ? handUi.summary() : null),    // [gift·b5] 写信页：「你亲手放了 4 件、刷了 3 处」
  });
  ritualRef = ritual;
  mounted.push({ name: 'companion', api: { update(dt, now, pos) { companion.update(dt, now, pos); ritual.update(dt); } } });   // [companion][ritual] 在 updateWind 之后：钥匙那半圈叠在壳的转角上
  if (appState === 'receive') {
    recv = createReceive({
      letter: letterState, onReplay: autoWind, showAfter: ritual.gate(boot.revealed, earlyEnv), stamp: ritual.recvStamp,   // [fb·p2b] 信笺角上 = 本地截的邮票
      onStop: () => stopSong(),                        // [cam·F3] 运镜凑近、钥匙出画时「正在唱」条上的停止键
        // [P2 启动] 盒子揭开之后信笺再出来；[ritual] 有信时先拆封、读完再出
      onMake: () => { try { sessionStorage.setItem(WELCOME_ONCE, '1'); } catch (e) { /* 无 */ } const q = new URLSearchParams(location.search); q.delete('edit'); location.href = location.pathname + (q.toString() ? `?${q}` : ''); },   // 不带链接 = 自己的盒子（本机存的，没有就是示范）
    });
  }
  // [fb·p1] 页面标题：收礼页、封好之后 =「给小雨的八音盒」（微信内转发卡片用它）；拆开封印回到原标题
  const TITLE0 = document.title;
  if (appState === 'receive') document.title = giftTitle(letterState);
  else if (ritual.state === 'sealed') document.title = giftTitle(letterState);
  bus.on('ritual:sealed', ({ letter }) => { document.title = giftTitle(letter || letterState); });
  bus.on('ritual:broken', () => { document.title = TITLE0; });
  personaUi = mountPersona({ bus, BUS, state: () => appState, encode: () => encodeCurrent(), decode: decodeBox3, anchor: keyScreen,   // [persona]
    ref: () => { const c = startRef(), d = c ? decodeBox3(c) : null; return d && d.ok ? d.box : null; },   // [persona·v2] 起步盒
    grab: () => { composer.render(0.016); return renderer.domElement; }, frame: () => ({ objects: [dome, base], camera }),
    quiet: () => !!(ritualRef && ritualRef.quiet),
    // [persona·visit] 来串门的小镇居民：站在背景摄影棚的地面上（盒子坐标），粒子借 fx 的池
    THREE, caseRig, camera, view: () => ({ cam: camRig.cam }), floorY: floorY(), BR: DOME.BR, domeH: DOME.H, domeR: DOME.Req || RD,
    particles: () => (ctx.fx && ctx.fx.api && ctx.fx.api.particles) || null,
    rects: () => {   // [blind·12-08 守盒人] 收礼页：躲开桌上的信笺和「再听一遍」按钮（整块，带上下沿）
      if (appState === 'receive') return ['#letter', '#recv-end', '#recv-end .re-hand'].map((s) => document.querySelector(s)).filter((e) => e && e.classList.contains('on')).map((e) => { const r = e.getBoundingClientRect(); return { x0: r.left, x1: r.right, top: r.top, y1: r.bottom }; });   // [gift·b5] 加上「亲手摆的」那一行（手机上浮在按钮上方）
      const r = dock.inset(); return (r && r.rects) || [];
    },
    reframe: () => resetView(), linkStamp: () => linkStamp, letter: () => letterState });
  mounted.push({ name: 'persona', api: { update(dt) { personaUi.update(dt); } } });
  // [gift·b5] 亲手痕迹（ui/hand.js）：制作端金粉圈；收礼端暖金落光 +「里面有 4 样，是阿树亲手摆的」（等守盒人站稳，走总线）
  handUi = mountHand({ THREE, bus, BUS, stage, camera, terrain, LOW, props: liveProps, state: () => appState,
    preview: () => !!(ritualRef && ritualRef.preview), ref: startBox, grid: () => curGrid, letter: () => letterState,
    hasGuard: () => !!linkStamp, tap: (p) => tapProp(p), audioNow: () => audio.now() });
  handUi.refresh();
  mounted.push({ name: 'hand', api: { update(dt) { handUi.update(dt); } } });
  visitPts.f = personaUi.visitorPts;   // [fb·p2b] 预览中 / 送礼成功页开着：不在钥匙旁冒小签
  bus.emit('app:state', { state: appState, prev: null });
  selectTool('look');
  setShot('wide');
  boot.mark('sceneBuilt'); boot.stage('scene', 1);
  // —— [P2 启动] 编译：首帧要画的先编（并行，报真实进度），揭开；首帧用不着的揭开之后后台编（src/v2/warmup.js） ——
  const warmup = createWarmup({ renderer, scene, camera, rt });
  const PAR = warmup.hasParallel;                      // 没有 KHR_parallel_shader_compile：后台编 = 主线程卡住，退回「全部首帧前编完」（原做法）
  /** 立件预热件：每种一件，放在岛下 60（主相机、月光阴影相机都裁在外面，看不见），但照样提交一次 → 阴影深度材质、贴图、几何也上传 */
  const warmGroup = new THREE.Group(); warmGroup.name = 'precompile';
  let warmFrames = -1;                                 // ≥ 0：预热件挂在场景里，再画这么多帧后拿掉
  const warmQueue = []; let warmOne = null;            // 后台：编好的预热件排队，一帧挂一件
  function makeWarm(kind) {
    const g = PROP_MAKERS[kind](); g.position.set(0, -60, 0);
    if (kind === 'gift' && g.userData.applyState) g.userData.applyState({ open: 1, content: 'boat', appear: 1 });   // 蹦出物的顶点也上传（D1）
    g.traverse((o) => { o.frustumCulled = false; });
    warmGroup.add(g);
    return g;
  }
  const kinds = appState === 'receive' ? [] : Object.keys(PROP_MAKERS).filter((k) => k !== 'squirrel');   // [fb·12-06] 小松鼠：真的那只（companion）本来就在场景里，不另预热静态外形（那份着色不带壳毛，会多编一个程序）   // 收礼页没有工具栏、不放立件：预热件和虚影都不编（手机上省一截 GPU）
  // 门控对象（userData.deferCompile：true 或返回 true 的函数 = 此刻用不着）：首帧不等它，后台编好之前不画
  const deferred = [];
  if (PAR) scene.traverse((o) => { const d = o.userData && o.userData.deferCompile; if (d && (typeof d !== 'function' || d())) deferred.push(o); });
  else { for (const k of kinds) { makeWarm(k); preview._ghost(k); } scene.add(warmGroup); warmFrames = 1; }
  const nFirst = await warmup.firstFrame((done, total) => boot.compileProgress(done, total), deferred, composer);
  await luxeBakes();                                   // 瘤木贴图：烘焙着色器和场景一起并行编，编好就烘（lab/luxe.js）
  boot.mark('compiled'); window.__boot.programsCompiled = renderer.info.programs.length;
  companion.hideIfParked();                            // [fb·12-06] 没摆小松鼠：首帧一起编完之后就藏起来（停在岛下也不再每帧画）
  window.__v2precompileMs = window.__boot.marks.compiled - window.__boot.marks.sceneBuilt;
  // [perf] 帧节奏：高刷屏分频、歇着 30 帧、显卡跟不上才降分辨率（src/v2/perf.js）。busy = 这一刻有东西在动（放歌 / 上弦 / 手上有动作 / 扬雪）
  const PR0 = renderer.getPixelRatio();
  const pacer = createPacer({
    renderer, perf: PERF, capture: CAPTURE,
    busy: () => (wind ? 'wind' : mode != null ? 'mode' : resizeUi && resizeUi.busy ? 'resize' /* [resize·r12] 拖柄 / 捏合 / 回弹：满帧 */ : music && music.state !== 'idle' ? 'music' : songEndAt != null ? 'songEnd' : snow.active > 0 ? 'snow' : frameN < 600 ? 'start' : ritual.busy ? 'ritual' : companion.cue ? 'cue' : false),   // [perf] 返回原因；'cue'（松鼠演的一段：鞠躬 / 挥手等）只在演的时候满帧，不重新计 30 秒   // [ritual][companion] 封存 / 拆封动画、小田鼠的一段动作：照满帧走
    onScale: (k) => { renderer.setPixelRatio(PR0 * k); composer.setPixelRatio(PR0 * k); },
  });
  { const emit = bus.emit; bus.emit = (n, p) => { pacer.poke('bus:' + n); return emit(n, p); }; }   // 总线上有事 = 有动静

  // [p21·加载] 门控对象（贴花层）在第一帧之前就关掉：贴花层现在首帧一律不等（它一个程序在电脑上要编 5–8 秒），在演也不画，编好后淡入（fx/decal.js）。
  //   排在后台队列最前面（它是此刻画面上真缺的东西；程序多半在建场景时已经边建边编了）
  if (PAR) for (const o of deferred) warmup.later(o.name || 'deferred', o, { gate: true });
  const loop = pacer.wrap(frame);
  renderer.setAnimationLoop(loop);                     // 第一帧：后期链的几个小程序、阴影深度材质、贴图 / 几何上传在这一帧同步完成，加载屏还盖着
  // [p24·加载] 收礼先拆信：收礼人在加载屏上点开了信封（boot-envelope.js）→ 盒子好了也不打断，等读完、收好再揭开；
  //   没点过 = 此刻锁住（不再能点），照旧揭开、信封滑到桌上。拆过的：底座上的蜡封先拿掉（同一枚，已经碎了），揭开时直接到「读完、收好」
  if (earlyEnv) {
    boot.mark('boxReady');
    await earlyEnv.settled();
    if (earlyEnv.opened) ritual.bootOpened();
  }
  await boot.reveal();
  // [fb·p2a] 第一次来（没有存盘、不是礼物链接）或收礼人点了「我也做一个」：揭开之后出欢迎卡（用户自己关）
  {
    let once = false;
    try { once = sessionStorage.getItem(WELCOME_ONCE) === '1'; sessionStorage.removeItem(WELCOME_ONCE); } catch (e) { /* 无 */ }
    if (welcome) { welcome.current = curScene; if (FLAGS.welcome && appState === 'make' && (origin === 'demo' || once)) welcome.open('first'); }
  }
  if (PAR) { queueBackground(); warmup.start(); }

  /**
   * 后台编译（揭开之后，空闲时一件一件发出去）。见 docs/m2-contract-changes/startup.md。
   *   1 做的状态才要（先排：用户随时可能拿起一件）：每种立件一件预热件（第六轮 day 0 修「每放一棵小松首帧卡约 80 ms」的那套，从首帧前挪到这里）、拖动时的放置虚影
   *     （PropPreview 第一次拖时才建，以前要现编 2 个程序，卡 0.1–0.16 秒）。
   *   2 门控对象（没在演的贴花层）：编好之前不画，排最后。
   * 预热件 / 虚影的材质故意不 dispose：three 按 dispose 计数回收程序，不 dispose，程序就一直在（即使盒子里一棵树都不剩）。
   * 新立件只要登记进 PROP_MAKERS 就自动预热；状态只改 uniform，不换材质、不换几何。
   */
  function queueBackground() {
    if (kinds.length) scene.add(warmGroup);
    for (const k of kinds) { let g = null; warmup.later(`prop:${k}`, () => (g = makeWarm(k), warmGroup.remove(g), g), { onReady: () => warmQueue.push(g) }); }
    // 虚影（连同放置检查用的轮廓，第一次拿起时要现造一件量尺寸）：编好后用它的一个浅拷贝（共用几何和材质）在岛下画一帧，几何也先传上去（虚影本身平时藏着，第一次拖时才画）
    for (const k of kinds) { let g = null; warmup.later(`ghost:${k}`, () => (preview.profile(k), g = preview._ghost(k).g), { onReady: () => { const c = g.clone(); c.visible = true; c.position.set(0, -60, 0); c.traverse((o) => { o.frustumCulled = false; }); warmQueue.push(c); } }); }
    // [p21·加载] 门控对象（贴花层）挪到第一帧之前就排进队列（见上）
    // 后台还没编完就放下的立件：程序没就绪就晚一点出现（门控），不让整页等它
    bus.on(BUS.PROP_ADD, ({ id }) => { const p = props.find((q) => q.id === id); if (p) warmup.guard(p.g); });
  }

  // —— 调试 / 自测接口 ——
  window.__v2 = {
    ready: true, LOW, origin, luxe: LUXE_ON, composer, warmup, halfFloat: HALF_OK, firstFramePrograms: nFirst,
    perf: { flags: PERF, pacer, loop, GrowField, legacyChain: () => legacyChain(renderer, scene, camera, { samples: rt.samples, half: HALF_OK, bloomOn: bloom.enabled }), get state() { return { ...pacer.state, pixelRatio: renderer.getPixelRatio() }; } },   // [perf]
    modules: {
      music: musicMod ? 'real' : 'stub', stage: stageMod ? 'real' : 'stub', react: lines.react ? 'real' : 'stub',
      mounted: mounted.map((m) => m.name), props: Object.keys(PROP_MAKERS), pickable: Object.keys(TOOLS).filter((k) => TOOLS[k].kind === 'prop' && canPick(k)),
    },
    bus, flags: FLAGS, ctx, rings, snow, eggs, onboard, howto, welcome, presets: PRESETS, applyPreset, get curScene() { return curScene; },
    touch, domeRect,                                   // [edit·b1][edit·b3] 自测
    domeSpan: () => domeSpan(cam.az, cam.pol, cam.dist, cam.target), get focusInfo() { return focus ? { amount: focus.amount, w: +focus.w.toFixed(3), cap: focus.cap ?? 1, out: focus.out } : null; },   // [fb·p2a] 自测：球的横向占幅、推近状态   // [fb·p2a] picker 退役
    getResult: () => curResult, commit, getBase, buildScore, get evalMs() { return evalMs; },
    get mode() { return mode; },
    // 三态（第一阶段）
    get appState() { return appState; }, get tool() { return state.tool; }, editable, toolbar, get recv() { return recv; },
    autoWind, stopSong, resetView,
    get companion() { return compRef; },                // [fb·12-06] 自测：小松鼠（host = 挂在哪件立件上）
    /** 自测 / 截图：给当前盒子写一封信（第二阶段的写信界面之前，只能这样写进链接） */
    setLetter(l) { letterState = l ? { to: l.to || '', text: l.text || '', from: l.from || '' } : null; return encodeCurrent(); },
    get look() { return { ...lookState }; }, setLook,
    camDir, faceChip, setFaceHere, faceDiff,           // [cam·B4/F2/F3] 自测
    yieldPlace, snapPlace, canPick, growFit, tapProp: (id) => { const p = props.find((q) => q.id === id); if (p) tapProp(p); }, tapDome: (pt) => tapDome(pt || new THREE.Vector3(2, 4, 3)),
    hitTest(cx, cy) { const g = pick(cx, cy); return { key: hitKey(cx, cy), prop: (pickProp(cx, cy) || {}).id ?? null, ground: !!g, gx: g ? g.x : null, gz: g ? g.z : null, dome: !!hitDome(cx, cy) }; },
    worldScreen(x, y, z) { const v = new THREE.Vector3(x, y, z).project(camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; },
    get music() { return music; }, stage, audio, terrain, props, camRig, cam, camGoal, camera, scene, caseRig, key, KEY_AZ, KEY_THETA,
    eventLog, demoNotes: DEMO2_NOTES,
    setShot, settle, selectTool, setSize(s) { state.size = s; sizeEl.value = s; dock.paintSize(); }, dock,
    get alpha() { return alpha; },
    get face() { return faceStep; }, get presOff() { return presOff; }, present: presentFace,   // [fb·F1] 自测
    /** [fb·F1] 自测 / F2 设置界面之前：直接设朝向（0..31） */
    setFace(k) { faceStep = ((Math.round(+k || 0) % STEPS) + STEPS) % STEPS; return faceStep; },
    /** 不经过音乐、直接把盒子转到某个拍位置（静帧对比用） */
    spinTo(pos) { lastPos = pos; applySpin(pos); applyCamera(); },
    keyScreen,
    propScreen(id) { const p = props.find((q) => q.id === id); if (!p) return null; const v = p.g.position.clone(); v.y += 0.3; v.project(camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; },
    encode: encodeCurrent,
    decode: decodeBox3,
    // [resize·r12] 自测：选中、直接设大小（走和拖柄同一条路：一步撤销 + 存盘）、读大小 / 上限 / 锚点
    resize: resizeUi,
    select(id) { const p = props.find((q) => q.id === id && !q.dying); if (p) selectByTap(p); else resizeUi.clear(); return resizeUi.sel ? resizeUi.sel.id : null; },
    setPropSize(id, z, undoable = true) {
      const p = props.find((q) => q.id === id && !q.dying); if (!p) return null;
      if (undoable) pushUndo();
      const z0 = p.size;
      setSizeOf(p, quantSize(z)); applyGrowFit(p, p.fitY); if (p.t >= 1) setPropScale(p);
      if (undoable && isOneSize(z0) === isOneSize(p.size) && z0.s === p.size.s && z0.w === p.size.w && z0.h === p.size.h) undoStack.pop(); else store();
      return { ...p.size };
    },
    propSize(id) { const p = props.find((q) => q.id === id && !q.dying); return p ? { ...p.size, fit: p.fitScale, scale: p.g.scale.toArray(), grow: growNow(p), tight: !!p.tight } : null; },
    sizeLimits(id) { const p = props.find((q) => q.id === id && !q.dying); return p ? sizeLimits(p) : null; },
    selFrame(id) { const p = props.find((q) => q.id === id && !q.dying); return p ? selFrame(p) : null; },
    get undoDepth() { return undoStack.length; },
    undo() { bus.emit(BUS.EDIT_BEGIN, { source: 'undo' }); undo(); bus.emit(BUS.EDIT_END, {}); commit('undo'); },
    persona: personaUi, copyLink,                      // [persona] 自测：卡片状态、复制链接（盖戳）
    companion, ritual,                                 // [companion][ritual] 自测
    get hand() { return handUi; }, grabHi, boxFrame: () => ({ objects: [dome, base], camera }),   // [gift·b5][gift] 自测：亲手痕迹、明信片 2× 截图
    get song() { return songUi; },                     // [melody] 自测：选歌状态 / 推荐 / 试听次数
    quantize: () => quantize(terrain),
    applyCode(code) { const d = decodeBox3(code); if (d.ok) applyBox(d.box, 'restore'); return d.ok ? null : d.error; },
    paintDemo(animate = false) { return doDemo(animate).then(() => { settle(); commit('demo', false); }); },
    paintRandom(kind, seed) {
      clearAll(); for (const p of [...props]) removeProp(p, false);
      runRandom({ terrain, addProp, settle, fits: (t, x, z) => { const s = snapPlace(x, z); return preview.fits(t, s.x, s.z, terrain.height(s.x, s.z)); }, kind, seed });
      for (const p of liveProps()) resnap(p);
      settle(); commit('demo', false);
    },
    RANDOM_KINDS, PROP_KINDS,
    clear() { clearAll(); for (const p of [...props]) removeProp(p, false); settle(); commit('clear', false); },
    grab(q = 0.92) { composer.render(0.016); return renderer.domElement.toDataURL('image/jpeg', q); },
    stats() {
      renderer.info.reset();
      renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
      return { fps: +fps.toFixed(1), cpuRenderMs: +(ftAcc / Math.max(1, ftN)).toFixed(2), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, low: LOW, pixelRatio: renderer.getPixelRatio(), size: [innerWidth, innerHeight], props: liveProps().length };
    },
    resetPerf() { ftAcc = 0; ftN = 0; },
  };
}
main().catch((e) => boot.fail('error', e));
