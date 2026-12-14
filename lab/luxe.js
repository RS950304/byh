// 精装版器物（第七轮 · 质感，lab/review/round7-质感/brief.md）：底座、钥匙、玻璃、罩外打光。
// LUXE 本身默认全关：只有 v2 壳调用 dome.js 的 setLuxe 打开（v2 默认开 env，其余按 ?ff=luxe 及子开关 luxeEnv / luxeBase / luxeGlass / luxeFoot）；
// lab 页、v1 页从不调用，画面与原来逐像素相同。
//
//   env   暖色房间反射环境图（一条长柔光箱 + 7 颗暖光斑 + 深木色地面），一次性 PMREM，运行时 0 代价
//   base  底座车削阶梯线脚 + 圆倒角 + 嵌线（真凹槽 + 黄铜 + 黄杨木浅线）+ 瘤木（GPU 一次生成）+ 底座加高到罩高 36%；
//         钥匙座改 16 瓣扇贝雕花 + 6 颗螺钉 + 拉丝黄铜（各向异性，旋压纹），钥匙杆卷草 + 领圈
//   glass 罩子屏幕空间折射（薄壳量级：罩边只错一点点）+ 轮廓轻色散 + Schlick 菲涅尔反射同一张环境图；手机不做色散
//   foot  罩脚透明厚玻璃环（掠射边缘一丝青绿）
//   caustic 台面暖色焦散贴花（第八轮美术否决：像台面上的头发；只留 ?ff=luxeCaustic 对照用）
import * as THREE from 'three';
import { WOOD_OFFLINE } from './tex/wood-offline.js';   // [p24·加载] 离线出好的木 / 漆贴图清单（tools/wood-bake.mjs 写）

export const LUXE = { env: false, base: false, glass: false, foot: false, caustic: false, low: false };
/** 精装底座高度倍数：半球罩 2.3 → 2.81（罩高 7.8 的 36%） */
export const LUXE_BH = 1.22;

// ———————————————————————— 暖色房间环境图 ————————————————————————
function softDiscTexture() {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(cv);
  return t;
}
/** 横向长柔光带：上下高斯软边、两头 20% 渐隐 */
function softStripTexture() {
  const Wd = 256, Ht = 32, cv = document.createElement('canvas'); cv.width = Wd; cv.height = Ht;
  const g = cv.getContext('2d'), img = g.createImageData(Wd, Ht), d = img.data;
  for (let y = 0; y < Ht; y++) for (let x = 0; x < Wd; x++) {
    const v = (y + 0.5) / Ht * 2 - 1, u = (x + 0.5) / Wd;
    const end = Math.min(1, u / 0.2, (1 - u) / 0.2);
    const a = Math.exp(-v * v * 4.5) * end * end * (3 - 2 * end);
    const i = (y * Wd + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(cv);
}
/** 盒子坐标里的方向（az：方向 = (sin az, 0, cos az)，和 camera.js 同一约定；默认机位 az = 0.32、仰角 21°） */
const dirAt = (az, el, d) => new THREE.Vector3(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d);
const ROOMS = {
  // 暖光斑背景：深暖褐色房间。左下壁炉方向一团大暖光、右上远处灯串的小光斑（和 look.js 背景同一布局）
  // 12-02 第 0 阶段：黄铜、清漆反射的是「乘」上去的环境色，环境偏橙 → 黄铜整体变红铜（线性空间里两次相乘，饱和度翻倍）。
  // 所以房间里会被反射到的光源都改成近白的暖光（约 3500 K），只有天空底色留一点暖；暖意交给背景画面和罩内灯火，不交给反射。
  warm: { top: '#141311', hor: '#1d1b19', bot: '#0a0908', floor: '#17130f', floorK: 0.5, box: '#fff8ee', boxK: 7, top2: '#fff0e0', top2K: 0.9, bokeh: '#ffe8d0', bokehK: 1.6, strip: '#ffe8d4' },
  // 深蓝背景：同一布局换成冷色、整体更暗
  deepBlue: { top: '#10142a', hor: '#1a2140', bot: '#06070f', floor: '#14100f', floorK: 0.45, box: '#e6ecff', boxK: 5.5, top2: '#9fb4ff', top2K: 0.6, bokeh: '#8fa6ff', bokehK: 1.6, strip: '#d4dcff' },
  // [fb·p3] 新背景（v2 look.js BG_CONF.env）：户外两种地面是雪（反射里下方偏亮偏冷）；圣诞桌角暖；窗台冷暖各半；工作室中性
  snowfield: { top: '#0e1430', hor: '#1c2448', bot: '#3a4462', floor: '#8a96b8', floorK: 0.5, box: '#e6ecff', boxK: 5.5, top2: '#a8bbff', top2K: 0.6, bokeh: '#cfdcff', bokehK: 1.3, strip: '#d4dcff' },
  town:      { top: '#101838', hor: '#202a52', bot: '#3c4666', floor: '#8c98ba', floorK: 0.5, box: '#f2f0ff', boxK: 6, top2: '#ffd9b0', top2K: 0.7, bokeh: '#ffd2a0', bokehK: 1.5, strip: '#e0e6ff' },
  table:     { top: '#1a1512', hor: '#2a2019', bot: '#3a332e', floor: '#b8aea4', floorK: 0.45, box: '#fff6ea', boxK: 7, top2: '#fff0e0', top2K: 0.9, bokeh: '#ffe0b8', bokehK: 1.8, strip: '#ffe8d4' },
  window:    { top: '#141a2c', hor: '#262c40', bot: '#2e3038', floor: '#b0b2ba', floorK: 0.45, box: '#f0f2ff', boxK: 6.5, top2: '#fff0e0', top2K: 0.8, bokeh: '#d8e0ff', bokehK: 1.4, strip: '#e8ecff' },
  studio:    { top: '#3a3633', hor: '#57504a', bot: '#2e2a27', floor: '#7a6a5a', floorK: 0.5, box: '#fffaf2', boxK: 7, top2: '#fff4e8', top2K: 0.9, bokeh: '#fff0e0', bokehK: 1.0, strip: '#fff0e4' },
};
// 默认机位在 21° 仰角往下看：竖直的鼓身反射视平线以下 15–30° 的方向，朝上倾的线脚、上唇圆角反射视平线以上。
// 原来在视平线以下放了 5 颗圆形橙色光斑（亮度到 8.8）：鼓身的清漆（clearcoat 1、粗糙度 0.1，近乎镜面）把它们一颗颗原样照出来，
// 竖直方向几乎不弯，圆斑还是圆斑 → 读成污渍（第八轮美术 / 协调人 12-02）。当时改成两条横向长柔光带（[p17] 又因「横条像塑料贴纸」换成竖条，见 VSTRIPS）：
// 在柱面上它们沿圆周拉成一道道横向暖高光，跟着鼓身的弧走，像漆木。视平线以上留 3 颗小光斑给玻璃和黄铜一点闪。
// 光斑：[方位 az, 仰角°, 半径, 亮度]
const BOKEH = [
  [-1.1, 22, 2.0, 2.2], [2.6, 14, 2.6, 2.0], [0.6, 32, 1.6, 2.4],
];
// [p17] 竖向柔光条：[方位 az, 中心仰角°, 宽, 高, 亮度]（左右边是软的、上下两头渐隐）。左前一条主光（鼓身左侧一道竖向漆面高光），右后一条弱轮廓光
/** [p17] 桌面暖亮的峰值亮度（× 各房间 strip 色） */
const TABLE_K = 0.38;
const VSTRIPS = [
  [-0.75, -10, 4.5, 44, 2.4],
  [1.75, -6, 3.0, 40, 1.1],
];
const _env = {};
/** 暖色房间 PMREM（按背景各一张，第一次用时生成） */
export function roomEnv(renderer, kind = 'warm') {
  if (_env[kind]) return _env[kind];
  const P = ROOMS[kind] || ROOMS.warm;
  const s = new THREE.Scene();
  const sky = new THREE.SphereGeometry(50, 48, 24);
  const col = [], p = sky.attributes.position, c = new THREE.Color();
  const cT = new THREE.Color(P.top), cH = new THREE.Color(P.hor), cB = new THREE.Color(P.bot);
  // [p17] 视平线以下是「被灯照着的桌面」：一片宽而软的暖亮（中心约 −20°、半宽约 14°，没有边）。
  //   原来这里接近全黑，只靠两条窄横光带给金属打光；窄光带有硬边，被近乎镜面的清漆鼓身原样映出 → 灰白横条（已去掉）。
  //   换成没有边的宽亮区：清漆在正对处只反 4%（F0），鼓身上只是一层看不出边的暖色；黄铜 F0 ≈ 0.9，竖直的压圈、珠线、钥匙座映出亮黄铜。
  const cTab = new THREE.Color(P.strip).multiplyScalar(TABLE_K);
  for (let k = 0; k < p.count; k++) {
    const t = p.getY(k) / 50;
    if (t > 0) c.copy(cH).lerp(cT, Math.pow(t, 0.6)); else c.copy(cH).lerp(cB, Math.min(1, -t * 4));
    if (t < 0) { const el = THREE.MathUtils.radToDeg(Math.asin(Math.max(-1, t))); const g = Math.exp(-Math.pow((el + 20) / 14, 2)); c.r += cTab.r * g; c.g += cTab.g * g; c.b += cTab.b * g; }
    col.push(c.r, c.g, c.b);
  }
  sky.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  s.add(new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  // 地面：深木色台面（漆面下缘、钥匙下沿映出一点暖褐）
  const fl = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(P.floor).multiplyScalar(P.floorK) }));
  fl.rotation.x = -Math.PI / 2; fl.position.y = -30; s.add(fl);
  const panel = (w, h, color, k, pos, map = null) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide, map, transparent: !!map, depthWrite: !map }));
    m.position.copy(pos); m.lookAt(0, 0, 0); s.add(m); return m;
  };
  // 一条长柔光箱：镜头身后偏左上，横着很长——漆面鼓身上那道连续的长高光、上唇圆角上的细亮线
  const soft = softDiscTexture();
  const el = THREE.MathUtils.degToRad(19);                                        // 竖直鼓身把仰角约 21° 的方向反射进默认机位
  panel(46, 3.0, P.box, P.boxK, dirAt(0.15, el, 30));
  panel(46, 6.0, P.box, P.boxK * 0.12, dirAt(0.15, el, 30.5), soft);          // 箱边一圈柔晕
  // [p17] 原来这里有一块「前下方白卡」（仰角 −21°，横 52 × 高 1.4）+ 下面两条横向暖光带（−17° / −27°），专门给鼓身打横向亮带。
  //   但默认机位仰角约 21°，竖直鼓身的镜面反射方向正好是视平线下 21°：清漆层（粗糙度 0.05，近乎镜面）把这块横条原样照出来，
  //   车削面上处处一样 → 鼓身正面一道等宽、两头齐的灰白横条，读成塑料贴纸（R2 工匠盲评 desktop 37/51 y≈750）。
  //   漆木产品照的高光应来自竖着的柔光箱：在柱面上是一道竖向亮带，跟着鼓身的弧弯、上下被线脚打断。所以视平线以下不再放横向光源，改成竖条（VSTRIPS）。
  // 头顶一块暖光（顶面、上唇被「房间」照暖）
  panel(16, 16, P.top2, P.top2K, new THREE.Vector3(0, 28, -4), soft);
  // 暖色光斑：和背景虚化的光斑呼应
  for (const [az, el, r, k] of BOKEH) panel(r * 2, r * 2, P.bokeh, k * P.bokehK, dirAt(az, THREE.MathUtils.degToRad(el), 32), soft);
  const strip = softStripTexture();
  for (const [az, el, w, h, k] of VSTRIPS) panel(h, w, P.strip, k, dirAt(az, THREE.MathUtils.degToRad(el), 31), strip).rotateZ(Math.PI / 2);   // 长边竖着
  const pm = new THREE.PMREMGenerator(renderer);
  _env[kind] = pm.fromScene(s, 0.015).texture;
  pm.dispose();
  s.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  soft.dispose(); strip.dispose();
  return _env[kind];
}

/** ShaderMaterial 里采样 PMREM（textureCubeUV）要的 defines，算法同 three 的 WebGLProgram.generateCubeUVSize */
export function cubeUVDefines(env) {
  const h = env.image.height, maxMip = Math.log2(h) - 2;
  return { ENVMAP_TYPE_CUBE_UV: '', CUBEUV_TEXEL_WIDTH: (1 / (3 * Math.max(Math.pow(2, maxMip), 7 * 16))).toFixed(10), CUBEUV_TEXEL_HEIGHT: (1 / h).toFixed(10), CUBEUV_MAX_MIP: maxMip.toFixed(1) };
}

// ———————————————————————— 罩子折射：每帧拷一次帧缓冲 ————————————————————————
// 在罩子（第一件要用它的玻璃）画之前，把当前渲染目标（后期的多重采样 rt）用 blitFramebuffer 解析到一张同尺寸半浮点贴图。
// 拷贝里有：背景、台面、底座、岛、立件、飞雪、经线、罩脚玻璃环；没有：罩子本身、回光、影响圈、调色片。
// 第 1 阶段（R11）薄壳玻璃：偏移小到壳厚量级，不再按深度门控 → 只拷颜色，不拷深度（原来每帧一次多重采样深度解析）
const COPY = { rt: null, U: { uScene: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uHave: { value: 0 } } };
export const GLASS_U = COPY.U;
export function grabScene(renderer) {
  const gl = renderer.getContext();
  const target = renderer.getRenderTarget();
  // 只从后期链的半浮点渲染目标拷（直接画到画布时格式不兼容：降级成原来的假玻璃）
  if (!target || target.texture.type !== THREE.HalfFloatType || !(gl instanceof WebGL2RenderingContext)) { COPY.U.uHave.value = 0; return; }
  const w = target.width, h = target.height;
  const src = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
  if (!COPY.rt) COPY.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  if (COPY.rt.width !== w || COPY.rt.height !== h) COPY.rt.setSize(w, h);
  const props = renderer.properties.get(COPY.rt);
  if (props.__webglFramebuffer === undefined) {
    renderer.initRenderTarget(COPY.rt);
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, src);   // 初始化会改 three 的帧缓冲绑定缓存：换回正在画的那个
  }
  const dst = renderer.properties.get(COPY.rt).__webglFramebuffer;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, src);                 // 与 three 的状态缓存一致（它记着 src）
  COPY.U.uScene.value = COPY.rt.texture; COPY.U.uRes.value.set(w, h); COPY.U.uHave.value = 1;
}

// ———————————————————————— 底座木 / 漆贴图（GPU 一次生成，带 mipmap） ————————————————————————
// 颜色贴图（sRGB 8 位）+ 遮罩贴图（g = 粗糙度，b = 金属度：孔雀绿漆上的描金卷草、黑檀上的赤金细线）
// layout：沿车削轮廓的 v 分带（drum 鼓身瘤木 / frieze 上檐 / lines 浅色嵌线），tileW 一块贴图横向覆盖的长度（单位），L 轮廓弧长
const WOOD_GLSL = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uKind, uMode, uTileW, uL, uLineW;
uniform vec2 uDrum, uFrieze; uniform vec4 uLines;
uniform vec3 uDark, uMid, uLight, uLineC, uGold;
uniform sampler2D uVeneer; uniform float uVen; uniform vec3 uVenS;   // [p17] 胡桃贴皮照片（x = 一块贴图横向重复几次（整数）、y = 一张照片对应的轮廓长度、z = 亮度）
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float pn(vec2 p, float P){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  float x0 = mod(i.x, P), x1 = mod(i.x + 1., P);
  return mix(mix(h12(vec2(x0, i.y)), h12(vec2(x1, i.y)), u.x), mix(h12(vec2(x0, i.y + 1.)), h12(vec2(x1, i.y + 1.)), u.x), u.y); }
float fbm(vec2 p, float P){ return pn(p, P) * .5 + pn(p * 2. + vec2(0., 7.1), P * 2.) * .27 + pn(p * 4. + vec2(0., 3.7), P * 4.) * .15 + pn(p * 8. + vec2(0., 1.3), P * 8.) * .08; }
float worley(vec2 p, float P){ vec2 i = floor(p), f = fract(p); float m = 9.;
  for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) { vec2 c = vec2(float(j), float(k)); vec2 h = h22(vec2(mod(i.x + c.x, P), i.y + c.y)); m = min(m, length(c + h - f)); }
  return m; }
vec3 ramp(float t){ t = clamp(t, 0., 1.); return t < .5 ? mix(uDark, uMid, t * 2.) : mix(uMid, uLight, t * 2. - 1.); }
// 直纹（封边、线脚）：沿圆周的长纹
float straight(vec2 q, float P){
  float w = fbm(vec2(q.x * .125, q.y * 2.5), P * .125);
  float r = sin((q.y * 9. + w * 3.) * 3.14159);
  return .42 + .22 * pow(abs(r), .7) + (fbm(vec2(q.x * .5, q.y * 22.), P * .5) - .5) * .3;
}
// 瘤木：域扭曲后的 fbm 等值线 = 漩涡，Worley 胞心 = 成团的「眼」
float burl(vec2 q, float P, out float eye){
  // q：40 格一周期（格宽约 0.45 单位）。两级域扭曲 → 高频等值线 = 密而卷的瘤纹；Worley 小胞心 = 成团的「眼」
  vec2 w1 = vec2(fbm(q * .25, P * .25), fbm(q * .25 + vec2(0., 17.3), P * .25));
  vec2 q1 = q + 3.0 * (w1 - .5);
  vec2 w2 = vec2(fbm(q1 * .75, P * .75), fbm(q1 * .75 + vec2(0., 5.7), P * .75));
  vec2 q2 = q1 + 1.4 * (w2 - .5);
  float n = fbm(q2 * .5, P * .5);
  float c = sin(n * 46.);                                                   // 卷纹
  float line = smoothstep(.55, 1., c) * .6 + smoothstep(.85, 1., -c) * .25;
  float area = fbm(q * .25 + vec2(0., 31.), P * .25);                        // 大块明暗（瘤木的「云」）
  float t = .5 + (area - .5) * .5 - line * .28 + (fbm(q2 * 3., P * 3.) - .5) * .14;
  float cl = smoothstep(.48, .68, fbm(q * .5 + vec2(0., 40.), P * .5));      // 眼成团出现
  float F = worley(q2 * 2., P * 2.);
  float core = smoothstep(.11, .03, F) * cl;
  float halo = (smoothstep(.28, .14, F) - smoothstep(.11, .03, F)) * cl;
  eye = core;
  // 第 1 阶段（第八轮美术「瘤木在全景下像迷彩，太花太碎」）：明暗起伏对中间值压到 0.7（实测压一半在全景里瘤木几乎看不见，只剩素色漆面）；纹理放大 1.5 倍在 pedestal.js 的 repeat 3 → 2）
  return mix(.47, t - core * .45 + halo * .08, .7);
}
// 描金卷草：沿上檐带一条波浪主茎 + 交替的涡卷
float scroll(vec2 b){   // b.x 沿圆周（单位），b.y 带内 0..1
  float per = 1.6;
  float ph = b.x / per * 6.28318;
  float stem = abs(b.y - (.5 + .22 * sin(ph)));
  float m = smoothstep(.06, .02, stem);
  float k = floor(b.x / (per * .5));
  float side = mod(k, 2.) < .5 ? 1. : -1.;
  vec2 c = vec2((k + .5) * per * .5, .5 + side * .02);
  vec2 d = vec2((b.x - c.x) / (per * .5) * 1.25, (b.y - c.y) * 1.0 * side);
  float r = length(d), a = atan(d.y, d.x);
  float sp = abs(fract((r / .07 - a / 6.28318) + .5) - .5) * .07;            // 阿基米德螺线到线距离
  m = max(m, smoothstep(.016, .006, sp) * smoothstep(.4, .3, r) * step(.04, r));
  return m;
}
void main(){
  vec2 q = vec2(vUv.x * 40., vUv.y * uL * 40. / uTileW);                    // 40 格一周期（横向无缝）
  float v = vUv.y;
  float inDrum = step(uDrum.x, v) * step(v, uDrum.y);
  float inFrieze = step(uFrieze.x, v) * step(v, uFrieze.y);
  float eye = 0.;
  float t; vec3 c;
  float rough = .58, metal = 0.;
  if (uKind < .5 && uVen > .5) {          // [p17] 胡桃贴皮（照片，顺圆周走的直纹带一点丝光；纵向镜像平铺，横向无缝）
    c = texture2D(uVeneer, vec2(vUv.x * uVenS.x, v * uL / uVenS.y)).rgb * uVenS.z;
    if (inDrum < .5) c *= .9;            // 线脚、上檐（另一块料，略深）
  } else if (uKind < .5) {                // 胡桃瘤木（鼓身）+ 直纹封边（贴皮照片到之前垫着）
    t = inDrum > .5 ? burl(q, 40., eye) : straight(q, 40.);
    c = ramp(t);
    c = mix(c, c * vec3(1.04, .96, .93), eye);
  } else if (uKind < 1.5) {               // 黑檀：极密直纹，近黑带一点红褐
    float g = fbm(vec2(q.x * .125, q.y * 6.), 5.);
    float r = sin((q.y * 30. + g * 6.) * 3.14159);
    t = .35 + .2 * pow(abs(r), 3.) + (fbm(vec2(q.x * .5, q.y * 30.), 20.) - .5) * .25;
    c = ramp(t); rough = .5;
  } else {                                // 孔雀绿漆：极淡刷痕 + 上檐描金卷草
    t = .5 + (fbm(vec2(q.x * .25, q.y * 1.5), 10.) - .5) * .18 + (fbm(vec2(q.x, q.y * 16.), 40.) - .5) * .05;
    c = ramp(t); rough = .42;
    if (inFrieze > .5) {
      vec2 b = vec2(vUv.x * uTileW, (v - uFrieze.x) / (uFrieze.y - uFrieze.x));
      float s = scroll(b) * smoothstep(0., .12, b.y) * smoothstep(1., .88, b.y);
      c = mix(c, uGold, s); metal = max(metal, s); rough = mix(rough, .3, s);
    }
  }
  // 浅色嵌线（胡桃：黄杨木；黑檀 / 孔雀：金属细线，跟礼盒款金属色）
  float ln = 0.;
  for (int i = 0; i < 4; i++) { float lv = uLines[i]; if (lv > 0.) ln = max(ln, smoothstep(uLineW, uLineW * .4, abs(v - lv))); }
  if (ln > 0.) {
    float lt = uKind < .5 ? .85 + (fbm(vec2(q.x * 2., v * 400.), 80.) - .5) * .25 : 1.;
    c = mix(c, uLineC * lt, ln);
    if (uKind > .5) { metal = max(metal, ln); rough = mix(rough, .28, ln); }
  }
  gl_FragColor = uMode < .5 ? vec4(c, 1.) : vec4(0., rough, metal, 1.);
}`;
// 色值（sRGB 0..255，进着色器前转线性）
export const LUXE_WOODS = {
  walnut: { kind: 0, dark: [24, 9, 5], mid: [76, 33, 15], light: [140, 72, 34], line: [214, 186, 128], gold: [240, 196, 106], rough: 0.58, coat: 0.05 },
  ebony: { kind: 1, dark: [6, 5, 6], mid: [16, 11, 11], light: [44, 28, 24], line: [240, 168, 120], gold: [240, 168, 120], rough: 0.5, coat: 0.03 },
  peacock: { kind: 2, dark: [10, 46, 50], mid: [22, 84, 86], light: [46, 118, 114], line: [240, 196, 106], gold: [240, 196, 106], rough: 0.42, coat: 0.04 },
};
const _woodLuxe = {};
const lin = (rgb) => new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
// 烘焙用的一份共享材质 + 全屏片：不 dispose，程序一直留着（换木款再烘不用重编；以前每次烘完 dispose，换一次木款在 D3D 上重编约 3 秒）
let _bake = null;
function bakeRig() {
  if (_bake) return _bake;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uKind: { value: 0 }, uMode: { value: 0 }, uTileW: { value: 1 }, uL: { value: 1 }, uLineW: { value: 0 },
      uDrum: { value: new THREE.Vector2() }, uFrieze: { value: new THREE.Vector2() }, uLines: { value: new THREE.Vector4() },
      uDark: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uLight: { value: new THREE.Color() }, uLineC: { value: new THREE.Color() }, uGold: { value: new THREE.Color() },
      uVeneer: { value: VENEER.blank }, uVen: { value: 0 }, uVenS: { value: new THREE.Vector3(1, 1, 1) },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: WOOD_GLSL, depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const sc = new THREE.Scene(); sc.add(quad);
  return (_bake = { mat, sc, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), compiled: null });
}
const _bakePending = new Set();
const _woodTargets = {};
/** [p24·加载] 出图工具用：每款最近一次的两张渲染目标 + 布局 */
export function luxeWoodTargets() { return _woodTargets; }
/**
 * [p17] 胡桃贴皮照片（Codex 画的原图在 assets-src/pedestal/，网页用 public/ui/pedestal/walnut_veneer_{1k,512}.webp，30KB / 6KB，手机取 512）。
 * 第一次烘胡桃贴图时就去取，烘焙等它（和烘焙着色器的并行编译一起等，v2 在首帧之前 await luxeBakes()）：首帧直接是贴皮，没有「先程序木纹、再跳成贴皮」。
 * 取失败（或 VEN_WAIT 毫秒还没到）就先用程序瘤木烘；之后才到的，原地重烘一次（同一张渲染目标、同一份程序）。
 * VEN_H = 一张照片对应的轮廓长度（世界单位），横向按整数次重复保证一圈无缝
 */
const VEN_W = 6.5, VEN_H = 1.6, VEN_K = 1.0, VEN_WAIT = 6000;
const VENEER = { tex: null, promise: null, blank: new THREE.DataTexture(new Uint8Array([90, 45, 25, 255]), 1, 1), rebake: [] };
VENEER.blank.needsUpdate = true;
function loadVeneer() {
  if (VENEER.promise || typeof document === 'undefined') return VENEER.promise || Promise.resolve(null);
  const url = new URL(`ui/pedestal/walnut_veneer_${LUXE.low ? 512 : '1k'}.webp`, document.baseURI).href;
  const got = new Promise((res) => new THREE.TextureLoader().load(url, (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = 4;
    VENEER.tex = t;
    res(t);
  }, undefined, () => res(null)));
  let late = false;
  got.then((t) => { if (t && late) for (const f of VENEER.rebake) f(); });
  VENEER.promise = Promise.race([got, new Promise((res) => setTimeout(() => { late = true; res(null); }, VEN_WAIT))]);
  return VENEER.promise;
}
/**
 * 瘤木贴图都烘完了（P2 启动线）。烘焙用的着色器在 Windows / D3D 上要编约 3 秒：以前在建场景时同步编、同步烘，整页卡住；
 * 现在 luxeWoodTextures 立刻返回贴图（渲染目标，内容稍后填），着色器并行编，编好再烘。v2 壳在首帧之前 await 它。
 */
export function luxeBakes() { return Promise.all([..._bakePending]); }
/**
 * [p24·加载] 木 / 漆贴图离线出图（tools/wood-bake.mjs）：烘焙着色器在 Windows / D3D 上要编 5–6 秒，只为画这两张固定的图。
 *   离线用同一份着色器、同一组参数烘好，把渲染目标里的字节原样读回来（sRGB 那张存的就是 sRGB 字节），存成无损 WebP（public/ui/pedestal/wood/）。
 *   运行时贴图对象照旧是那两张渲染目标（材质、程序参数一点不变），只是不再编那个着色器去画：把图解成位图（不做色彩转换、不预乘），
 *   原样拷进渲染目标（texSubImage2D），mipmap 照样交给 GPU 生成 —— 和运行时烘出来的逐字节相同（同一台机器、同一块显卡；换显卡时运行时烘本来就略有不同，离线图是本机那一版）。
 *   签名对得上才用（woodSig = 着色器源码 + 这一款的颜色参数 + 分带布局 + 尺寸 + 贴皮参数）：代码一改就对不上，回到运行时烘；
 *   图取不到 / 解不开，也回到运行时烘。贴皮照片本身换了签名看不出来：tests/wood-offline.test.js 按文件哈希锁住。?woodbake=1 强制运行时烘。
 */
const fnv = (str) => { let h = 0x811c9dc5 | 0; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36); };
export function woodSig(kind, layout, low = LUXE.low) {
  const P = LUXE_WOODS[kind] || LUXE_WOODS.walnut;
  return fnv([WOOD_GLSL, JSON.stringify(P), kind, JSON.stringify(layout), low ? '1024x256' : '2048x512', VEN_W, VEN_H, VEN_K, `walnut_veneer_${low ? 512 : '1k'}`].join('|'));
}
const OFFLINE_OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).get('woodbake') === '1';
/** 离线图（这一款、这一档、签名对得上）→ Promise<{ map: ImageBitmap, mask: ImageBitmap }> | null */
function offlineWood(kind, layout) {
  const e = !OFFLINE_OFF && typeof document !== 'undefined' && typeof createImageBitmap === 'function' && WOOD_OFFLINE[`${kind}|${LUXE.low ? 'lo' : 'hi'}`];
  if (!e || e.sig !== woodSig(kind, layout)) return null;
  const get = (file) => fetch(new URL(`ui/pedestal/wood/${file}`, document.baseURI).href).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
    .then((b) => createImageBitmap(b, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  return Promise.all([get(e.map), get(e.mask)]).then(([map, mask]) => ({ map, mask }));
}
/** 位图原样拷进渲染目标的贴图（级 0），再让 GPU 生成 mipmap（同运行时烘完那一步） */
function copyInto(renderer, rt, bmp) {
  if (bmp.width !== rt.width || bmp.height !== rt.height) throw new Error('离线木纹贴图尺寸不对');
  if (renderer.initRenderTarget) renderer.initRenderTarget(rt);
  else { const prev = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.setRenderTarget(prev); }
  const src = new THREE.Texture(bmp);
  src.flipY = false; src.premultiplyAlpha = false;
  renderer.copyTextureToTexture(src, rt.texture);
  if (bmp.close) bmp.close();
}
/** { map, mask }：map = 颜色（sRGB），mask = g 粗糙度 / b 金属度 */
export function luxeWoodTextures(renderer, kind, layout) {
  const key = `${kind}|${JSON.stringify(layout)}`;
  if (_woodLuxe[key]) return _woodLuxe[key];
  const P = LUXE_WOODS[kind] || LUXE_WOODS.walnut;
  const W = LUXE.low ? 1024 : 2048, H = LUXE.low ? 256 : 512;
  const mk = (srgb) => {
    const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping, anisotropy: 8 });
    rt.texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    rt.texture.repeat.set(layout.repeat, 1);
    return rt;
  };
  const lines = [...layout.lines, 0, 0, 0, 0].slice(0, 4);
  const targets = { map: mk(true), mask: mk(false) };
  _woodTargets[kind] = { targets, layout };            // [p24·加载] tools/wood-bake.mjs 读回像素用
  const out = { map: targets.map.texture, mask: targets.mask.texture };
  _woodLuxe[key] = out;
  const R = bakeRig();
  const bake = () => {
    const U = R.mat.uniforms;
    U.uKind.value = P.kind; U.uTileW.value = layout.tileW; U.uL.value = layout.L; U.uLineW.value = layout.lineW;
    U.uDrum.value.set(...layout.drum); U.uFrieze.value.set(...layout.frieze); U.uLines.value.set(...lines);
    const ven = P.kind === 0 && !!VENEER.tex;
    U.uVen.value = ven ? 1 : 0; U.uVeneer.value = ven ? VENEER.tex : VENEER.blank;
    if (P.kind === 0 && typeof window !== 'undefined' && window.__veneerAtBake == null) window.__veneerAtBake = ven;   // 自测：第一次烘胡桃时贴皮在不在
    U.uVenS.value.set(Math.max(1, Math.round(layout.tileW / VEN_W)), VEN_H, VEN_K);
    U.uDark.value.copy(lin(P.dark)); U.uMid.value.copy(lin(P.mid)); U.uLight.value.copy(lin(P.light)); U.uLineC.value.copy(lin(P.line)); U.uGold.value.copy(lin(P.gold));
    const prev = renderer.getRenderTarget();
    for (const [name, mode] of [['map', 0], ['mask', 1]]) {
      U.uMode.value = mode;
      renderer.setRenderTarget(targets[name]); renderer.render(R.sc, R.cam);
    }
    renderer.setRenderTarget(prev);
  };
  // 第一次：并行编（对着烘焙目标编：渲染到目标时输出色彩空间是线性，程序参数和真烘时一致），编好再烘；之后：程序已在，下一个微任务就烘
  const compile = () => {
    if (!R.compiled) {
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(targets.map);
      R.compiled = renderer.compileAsync(R.sc, R.cam);
      renderer.setRenderTarget(prev);
    }
    return R.compiled;
  };
  const runtime = () => {
    const j = (P.kind === 0 ? Promise.all([compile(), loadVeneer()]) : compile()).then(bake);   // [p17] 胡桃：等贴皮（或超时）再烘
    if (P.kind === 0) VENEER.rebake.push(() => compile().then(bake));   // [p17] 贴皮晚到了重烘
    return j;
  };
  // [p24·加载] 有离线图：拷进去（不编烘焙着色器、不取贴皮照片）；取不到 / 解不开 → 照旧运行时烘
  const off = offlineWood(kind, layout);
  const job = off
    ? off.then((b) => { copyInto(renderer, targets.map, b.map); copyInto(renderer, targets.mask, b.mask); if (typeof window !== 'undefined') window.__woodOffline = (window.__woodOffline || 0) + 1; })
      .catch((e) => { console.warn('[luxe] 离线木纹贴图用不了，改为运行时烘：', e && e.message); return runtime(); })
    : runtime();
  _bakePending.add(job);
  job.finally(() => _bakePending.delete(job));
  return out;
}

// ———————————————————————— 钥匙座：旋压纹各向异性方向图 + 雕花凹凸 ————————————————————————
/** 各向异性方向贴图（r,g = 切向方向 0..1，b = 强度）：绕盘心的同心圆旋压纹。UV 范围 0..1 对应盘面 */
export function spunAnisoTexture() {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x + 0.5) / S - 0.5, dy = 0.5 - (y + 0.5) / S, r = Math.hypot(dx, dy) || 1e-4;
    const i = (y * S + x) * 4;
    d[i] = (-dy / r * 0.5 + 0.5) * 255; d[i + 1] = (dx / r * 0.5 + 0.5) * 255; d[i + 2] = 255 * Math.min(1, r * 6); d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; t.flipY = false;
  return t;
}
/** 钥匙座面上的手刻花纹（凹凸）：外圈一道刻线 + 一圈 12 片卷叶 + 内圈细珠纹。UV 0..1 对应盘面 */
export function escutcheonBump() {
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  const R = S / 2 / 0.92;                                     // 盘半径 0.92（含扇贝）→ 像素
  g.lineCap = 'round';
  for (const [lw, col, o] of [[6, '#3a3a3a', 0], [3, '#d8d8d8', -1.2]]) {
    g.lineWidth = lw; g.strokeStyle = col;
    g.beginPath(); g.arc(o, o, R * 0.74, 0, Math.PI * 2); g.stroke();       // 外圈刻线
    g.beginPath(); g.arc(o, o, R * 0.46, 0, Math.PI * 2); g.stroke();       // 内圈刻线
    for (let k = 0; k < 12; k++) {                                           // 卷叶：每片一道 S 形 + 一个小涡
      const a0 = (k / 12) * Math.PI * 2;
      g.beginPath();
      for (let s = 0; s <= 24; s++) {
        const t = s / 24, a = a0 + t * 0.42, r = R * (0.5 + 0.2 * t + 0.03 * Math.sin(t * Math.PI * 2));
        const x = Math.cos(a) * r + o, y = Math.sin(a) * r + o; s ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      const ca = a0 + 0.42, cr = R * 0.68;
      g.beginPath();
      for (let s = 0; s <= 30; s++) { const t = s / 30, a = t * Math.PI * 3, r = R * 0.045 * (1 - 0.7 * t); const x = Math.cos(ca) * cr + Math.cos(a + ca) * r + o, y = Math.sin(ca) * cr + Math.sin(a + ca) * r + o; s ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
  }
  for (let k = 0; k < 48; k++) { const a = (k / 48) * Math.PI * 2; g.fillStyle = '#c8c8c8'; g.beginPath(); g.arc(Math.cos(a) * R * 0.405, Math.sin(a) * R * 0.405, 3.2, 0, 7); g.fill(); }   // 珠纹
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; t.flipY = false;
  return t;
}

// ———————————————————————— 台面焦散贴花 ————————————————————————
/** 一圈暖色焦散：底座外一圈亮环 + 细碎慢漂的亮纹，偏向「光透过罩子落下」的一侧（背离房间主光）。加色混合 */
export function causticMaterial({ r0, r1, dir = new THREE.Vector2(0.45, 0.9) } = {}) {
  const U = { uTime: { value: 0 }, uK: { value: 1 }, uR0: { value: r0 }, uR1: { value: r1 }, uDir: { value: dir.normalize() }, uC: { value: new THREE.Color('#ffb46e') } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uK, uR0, uR1; uniform vec2 uDir; uniform vec3 uC; varying vec2 vP;
      float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f); return mix(mix(h12(i), h12(i+vec2(1,0)), u.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), u.x), u.y); }
      void main(){
        vec2 p = vec2(vP.x, -vP.y);               // 平面转到台面后 y → -z
        float r = length(p);
        if (r < uR0 || r > uR1) discard;
        float a = atan(p.y, p.x);
        float sd = dot(p / r, uDir);
        float side = smoothstep(0.15, 0.95, sd); side *= side;                  // 只在背光一侧（房间主光的对面）
        float rn = (r - uR0) / (uR1 - uR0);
        // 罩脚厚玻璃聚的光：贴着底座的一道柔亮弧 + 外面一道更淡的
        float ring = exp(-pow((rn - 0.06) / 0.05, 2.0)) + exp(-pow((rn - 0.2) / 0.06, 2.0)) * 0.45;
        // 细碎焦散纹：沿弧向拉长、慢漂的扭曲同心纹（取 |sin| 的尖）
        vec2 q = vec2(a * 7.0, r * 1.6);
        float w = vn(q * vec2(0.6, 1.2) + uTime * 0.04) * 1.6 + vn(q * 1.9 - uTime * 0.03) * 0.6;
        float fine = pow(1.0 - abs(sin(r * 4.2 + w * 1.8)), 10.0) * (0.5 + 0.5 * vn(q * 1.3 + 4.0));
        float fade = smoothstep(0.0, 0.04, rn) * exp(-rn * 4.5);
        float k = (ring * 0.7 + fine * 0.9) * side * fade * uK;
        gl_FragColor = vec4(uC * k * 0.16, 1.0);
      }`,
  });
  return { mat, U };
}
