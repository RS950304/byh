// 统一着色：光量 → 色阶（小样 A，甲）
//
// ———————————————————————— 接口（乙、丙请按这里接） ————————————————————————
// 思路：材质里不写颜色常量。每个像素先算一个标量「光量 L」（0 暗 … 1 亮），再到调色板贴图里
// 按「材质行 row」查颜色。暗部偏冷偏青、亮部偏暖，冷暖关系全在色阶里，不靠有色光。
//
//   L = 环境底 uAmb + 月光 uMoonK × 包裹漫反射 − 阴影 uShadowDrop × (1 − 阴影) + Σ灯池 + 大块起伏 + 材质修正
//   · 植被（veg=1）不乘法线：包裹漫反射换成常数；石头、立件（veg=0）乘法线。
//   · 阴影只把 L 减 uShadowDrop（约 0.22），不把颜色乘黑。
//   · 灯池：uShadeLamps[k] = (x, 地面 y, z, 强度 0..1)，main.js 每帧写；L 加 uPoolK × 强度 × exp(−d²/r²)。
//
// 1) 行号：ROW.GRASS / PINE / DRY / ROCK / SNOW / WATER / SOIL / PATH / WOOD / BARK / RED / WHITE / MOSS / IRON / BRASS / FABRIC
//    （每行 6 个色标暗→亮；想加行改 PALETTE 并 rebuildPalette()，最多 16 行）
//
// 2) 标准材质（Lambert / Phong / Standard，含实例化）：
//      import { applyRamp, ROW } from './shade.js';
//      applyRamp(material, ROW.ROCK, { veg: 0, ofs: 0, lumK: 0.6, lumRef: 0.5 });
//    - 会串在材质已有的 onBeforeCompile 之后（你原来的 color_fragment 改写照常生效）。
//    - 材质原本算出的 diffuseColor（贴图、顶点色、你的花纹）只取「明度」当 L 的偏移：
//        L += (明度 − lumRef) × lumK。所以花纹请只出灰度；lumK=0 则完全忽略。
//    - 片元里可在 color_fragment 之后改写这几个全局变量（逐像素换行、混两行）：
//        float sRow;    // 主行（默认 = 传入的 row）
//        float sOfs;    // L 偏移（默认 = opts.ofs）
//        float sRowB;   // 第二行（−1 = 不用），例如石头顶上的苔、雪帽
//        float sMixB;   // 第二行的混合量 0..1
//        float sOfsB;   // 第二行的 L 偏移
//        float sVeg;    // 0..1，1 = 不乘法线
//        float sLumK;   // 明度偏移系数
//      例：diffuseColor.rgb = vec3(纹理灰度); sRowB = 12.0; sMixB = 苔量; sOfsB = 0.1;
//    - 自发光（emissive / totalEmissiveRadiance）照常叠加在色阶颜色上，可用来做灯、闪点（>1 会进泛光）。
//    - 网格要接月光阴影就设 mesh.receiveShadow = true；投影照旧 castShadow。
//
// 3) 自写 ShaderMaterial（水、瀑布等）：
//      uniforms: { ...SHADE.uniforms, 你的 },
//      fragment 顶部拼上 SHADE_GLSL（含 shadeRamp/shadeLight/shadePools/shadePatch，无阴影版）；
//      gl_FragColor = vec4(shadeRamp(ROW_WATER, L), a);   // ROW_* 常量已在 SHADE_GLSL 里定义
//      结果是线性色，交给 OutputPass 转 sRGB；不要再乘灯光颜色。
//      需要阴影的自写材质：lights: true 并拼 three 的 shadowmap 片段，太麻烦就用 applyRamp。
//
// 4) GLSL 函数（SHADE_GLSL 里）：
//      vec3  shadeRamp(float row, float L)              // 查色阶，返回线性 RGB
//      float shadeLight(vec3 pW, vec3 nW, float sh, float veg)  // 完整光量（不含材质修正）；sh=阴影 1 亮 0 影
//      float shadeMoon(vec3 nW, float veg)              // 月光项（含 uMoonK）
//      float shadePools(vec3 pW)                        // 灯池项
//      float shadePatch(vec2 xz)                        // 大块起伏（地面、草共享）
//    applyRamp 的片元里另有 float shadeShadow()（取月光阴影贴图，1 亮 0 影）和 shadeShadowAt(vec4 coord)。
//
// 5) CPU 侧：rampColor(row, L) → THREE.Color（sRGB），给精灵、粒子、UI 取同一套颜色。
//
// 输出约定：renderer.toneMapping = NoToneMapping（main.js 设），色标就是屏幕上的颜色；
// 色阶最亮约 1.0，泛光阈值 ≈1.0，只有灯、灯尘、雪闪点（自发光 >1）过线。
// ————————————————————————————————————————————————————————————————————————
import * as THREE from 'three';

// HSV（色相°、饱和、明度，均为屏幕 sRGB 值）→ THREE.Color（sRGB）
const hsv = (h, s, v) => {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
};

export const ROW = { GRASS: 0, PINE: 1, DRY: 2, ROCK: 3, SNOW: 4, WATER: 5, SOIL: 6, PATH: 7, WOOD: 8, BARK: 9, RED: 10, WHITE: 11, MOSS: 12, IRON: 13, BRASS: 14, FABRIC: 15 };

// 冬夜色阶：绿色系比参考往青偏约 12°，最亮一档给暖橙（只在灯池里出现）
export const PALETTE = {
  // 草：参考量得 暗 H155/S.47 → 亮 H88，这里整体往青 + 顶档暖橙（proof/grass.js 的 RAMPS.winter）
  GRASS: [hsv(174, 0.48, 0.23), hsv(166, 0.45, 0.31), hsv(152, 0.40, 0.42), hsv(132, 0.37, 0.56), hsv(94, 0.44, 0.73), hsv(62, 0.5, 0.9)],
  // 松 / 剑叶 / 灌木：更暗更冷
  PINE: [hsv(188, 0.46, 0.17), hsv(180, 0.45, 0.24), hsv(170, 0.42, 0.33), hsv(154, 0.38, 0.45), hsv(118, 0.36, 0.62), hsv(50, 0.42, 0.90)],
  // 枯草 / 霜穗：暗处冷紫灰，亮处米白
  DRY: [hsv(246, 0.22, 0.30), hsv(255, 0.12, 0.42), hsv(36, 0.18, 0.56), hsv(40, 0.22, 0.70), hsv(42, 0.16, 0.84), hsv(38, 0.22, 0.98)],
  // 岩：底部深紫 → 过渡淡紫 → 受光粉白
  ROCK: [hsv(256, 0.38, 0.21), hsv(258, 0.30, 0.33), hsv(264, 0.20, 0.47), hsv(290, 0.10, 0.63), hsv(20, 0.10, 0.80), hsv(34, 0.20, 0.96)],
  // 雪：环境光下蓝紫（明度约 0.55–0.62），只有灯池里到暖白
  SNOW: [hsv(234, 0.36, 0.52), hsv(230, 0.30, 0.64), hsv(226, 0.22, 0.76), hsv(220, 0.13, 0.86), hsv(40, 0.10, 0.97), hsv(36, 0.22, 1.0)],
  // 水：不透明，三档横向笔触用中间三格
  WATER: [hsv(208, 0.56, 0.20), hsv(198, 0.50, 0.30), hsv(188, 0.42, 0.42), hsv(178, 0.32, 0.56), hsv(165, 0.22, 0.72), hsv(44, 0.34, 0.93)],
  // 土：石脚湿土、岛缘土带，橙褐
  SOIL: [hsv(285, 0.24, 0.16), hsv(352, 0.28, 0.24), hsv(16, 0.36, 0.34), hsv(24, 0.44, 0.48), hsv(30, 0.46, 0.66), hsv(38, 0.40, 0.86)],
  // 小路：暖沙
  PATH: [hsv(268, 0.20, 0.30), hsv(18, 0.28, 0.42), hsv(26, 0.34, 0.55), hsv(30, 0.34, 0.67), hsv(35, 0.30, 0.80), hsv(40, 0.28, 0.94)],
  // 木座：深胡桃，饱和 ≤0.45
  WOOD: [hsv(10, 0.45, 0.10), hsv(15, 0.45, 0.17), hsv(20, 0.44, 0.26), hsv(24, 0.42, 0.36), hsv(28, 0.40, 0.50), hsv(34, 0.36, 0.68)],
  // 树皮：细红褐
  BARK: [hsv(330, 0.30, 0.14), hsv(5, 0.45, 0.22), hsv(12, 0.50, 0.32), hsv(16, 0.48, 0.44), hsv(22, 0.42, 0.58), hsv(32, 0.40, 0.80)],
  // 朱红花
  RED: [hsv(345, 0.62, 0.30), hsv(352, 0.70, 0.45), hsv(2, 0.74, 0.60), hsv(6, 0.74, 0.74), hsv(10, 0.70, 0.86), hsv(20, 0.58, 0.97)],
  // 白花 / 霜白
  WHITE: [hsv(236, 0.26, 0.42), hsv(230, 0.18, 0.56), hsv(224, 0.10, 0.70), hsv(60, 0.05, 0.84), hsv(45, 0.10, 0.94), hsv(38, 0.20, 1.0)],
  // 苔：石顶软边黄绿
  MOSS: [hsv(168, 0.45, 0.25), hsv(142, 0.42, 0.36), hsv(112, 0.42, 0.48), hsv(86, 0.45, 0.62), hsv(70, 0.45, 0.76), hsv(50, 0.45, 0.92)],
  // 铁（路灯杆）
  IRON: [hsv(250, 0.25, 0.10), hsv(250, 0.22, 0.16), hsv(255, 0.18, 0.24), hsv(260, 0.12, 0.34), hsv(30, 0.15, 0.48), hsv(35, 0.25, 0.70)],
  // 铜线
  BRASS: [hsv(20, 0.52, 0.20), hsv(28, 0.55, 0.34), hsv(34, 0.52, 0.50), hsv(38, 0.48, 0.66), hsv(42, 0.40, 0.82), hsv(45, 0.30, 1.0)],
  // 布（围巾、帽、胡萝卜可借）
  FABRIC: [hsv(340, 0.55, 0.22), hsv(350, 0.66, 0.36), hsv(358, 0.72, 0.52), hsv(6, 0.72, 0.68), hsv(14, 0.62, 0.84), hsv(28, 0.48, 0.98)],
};
// —— 第二轮追加的行（行号从 16 起；贴图高度随之放到 32 行，已有行不变）——
// 岩壁 / 岛缘石块：参考 4K 量得 暗 H246/S.50 → 中 H250/S.44 → 亮 H253/S.38 → 受光 H286/S.22，比 ROCK 行饱和、偏蓝紫
ROW.CLIFF = 16; PALETTE.CLIFF = [hsv(244, 0.50, 0.22), hsv(246, 0.49, 0.35), hsv(249, 0.45, 0.48), hsv(253, 0.38, 0.60), hsv(268, 0.25, 0.74), hsv(300, 0.12, 0.90)];
// —— 第三轮追加（台地）：冬夜石，岛缘 / 台地石 / 池边石 / 跌水石共用。背光冷蓝灰 → 过渡中灰 → 受光暖灰（只学参考的质感，不学它的淡紫） ——
ROW.STONE = 17; PALETTE.STONE = [hsv(224, 0.34, 0.19), hsv(218, 0.33, 0.31), hsv(210, 0.22, 0.44), hsv(202, 0.10, 0.56), hsv(34, 0.13, 0.68), hsv(36, 0.19, 0.86)];
// 石上苔斑：偏青的黄绿（比 MOSS 行少一点黄、暗端更青）
ROW.STONEMOSS = 18; PALETTE.STONEMOSS = [hsv(172, 0.42, 0.22), hsv(152, 0.40, 0.32), hsv(124, 0.38, 0.43), hsv(100, 0.40, 0.54), hsv(84, 0.42, 0.66), hsv(66, 0.42, 0.82)];
// —— [scene·r2] 糖梅粉：糖梅树的花冠、树下开成粉色的花。暗端往紫（和冬夜的蓝紫影子接得上），亮端到奶油粉，灯池顶档暖白 ——
ROW.PINK = 19; PALETTE.PINK = [hsv(306, 0.36, 0.32), hsv(322, 0.38, 0.48), hsv(334, 0.34, 0.66), hsv(344, 0.26, 0.81), hsv(352, 0.15, 0.92), hsv(24, 0.12, 1.0)];
const ROWS = 32, W = 64;

const smoothf = (t) => t * t * (3 - 2 * t);
function rampRGB(stops, L) {
  const x = Math.min(1, Math.max(0, L)) * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2), f = smoothf(x - i);
  const a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

const palData = new Uint8Array(W * ROWS * 4);
export const paletteTexture = new THREE.DataTexture(palData, W, ROWS, THREE.RGBAFormat);
paletteTexture.colorSpace = THREE.SRGBColorSpace;      // 采样时 GPU 解成线性
paletteTexture.magFilter = THREE.LinearFilter; paletteTexture.minFilter = THREE.LinearFilter;
paletteTexture.generateMipmaps = false;
paletteTexture.wrapS = paletteTexture.wrapT = THREE.ClampToEdgeWrapping;

/** 改了 PALETTE 之后调用（换主题只换这张图） */
export function rebuildPalette() {
  for (const [name, r] of Object.entries(ROW)) {
    const stops = PALETTE[name];
    if (!stops) continue;
    for (let i = 0; i < W; i++) {
      const c = rampRGB(stops, i / (W - 1)), o = (r * W + i) * 4;
      palData[o] = Math.round(c[0] * 255); palData[o + 1] = Math.round(c[1] * 255); palData[o + 2] = Math.round(c[2] * 255); palData[o + 3] = 255;
    }
  }
  paletteTexture.needsUpdate = true;
}
rebuildPalette();

/** CPU 取色：返回 sRGB 的 THREE.Color */
export function rampColor(row, L) {
  const name = Object.keys(ROW).find((k) => ROW[k] === row);
  const c = rampRGB(PALETTE[name], L);
  return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
}

/** [scene·r2] 活着的糖梅树（lab/props/plum.js 建组时登记；组离开场景就不算）：花丛按它们把树下的花开成粉色 */
export const BLOOM = new Set();

// —— 共享 uniforms（所有用色阶的材质引用同一份对象，main.js 每帧更新） ——
export const SHADE = {
  uniforms: {
    uShadePal: { value: paletteTexture },
    uShadeLamps: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -10, 0, 0)) },
    uMoonDir: { value: new THREE.Vector3(-0.47, 0.78, 0.31).normalize() },  // 指向月亮（世界空间）
    uAmb: { value: 0.07 },
    uMoonK: { value: 0.34 },
    uShadowDrop: { value: 0.22 },
    uPoolK: { value: 0.38 },
    uPoolR: { value: 1.9 },
    uPatch: { value: 0.5 },
    uShadeTime: { value: 0 },
    // 过线亮池（v2 stage 用；默认 w=0 即关闭，lab 画面不变）：uShadeHits[k] = (x, y, z, 强度 0..1)，y 取亮池中心高度
    uShadeHits: { value: [0, 1, 2].map(() => new THREE.Vector4(0, -10, 0, 0)) },
    uHitK: { value: 0.25 },
    uHitR: { value: 1.2 },
    // 第六轮 F：灯池色相往琥珀收（0 = 关，lab 画面不变；v2 的 look.js 设）。只作用于植被行（草、松、苔、石上苔）里只有灯池才到得了的高光量段
    uPoolAmber: { value: 0 },
    // [p17] 立件落地的接触暗部（第八轮美术：摆件「悬着」）：uPropAO[k] = (x, 立件脚底 y, z, 脚印半径)，w = 0 后面不再有；L 减 uPropAOK × ao。
    //   原来地面上能压暗立件脚边的只有月光阴影：平行光的影子偏到右后方，正面那一侧脚边没有任何暗部，灯池一照就更平。
    //   这里补的是环境光遮蔽：立件挡住了脚边那一片天光，跟光从哪来无关，脚印一圈都暗。地面 / 草 / 石 / 水都走 shadePools，一起暗
    uPropAO: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, -10, 0, 0)) },
    uPropAOK: { value: 1.45 },   // [scene·r2] 0.9 → 1.45：电脑全景里摆件脚边的暗部太轻（像浮在地上）；同时把退晕收紧（见 shadePools），只压脚边一小圈，草地不发脏
    // [scene·r2] 糖梅树的「花开成粉色」范围：uBloom[k] = (x, z, 半径, 强度)，w = 0 不起作用。只有花丛着色器读（lab/foliage.js Flowers），
    //   每帧由 Flowers.update 从 BLOOM（活着的糖梅树组）重算；没有糖梅树 = 全 0，画面与原来逐像素相同
    uBloom: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) },
  },
  /** 由 DirectionalLight 设月光方向 */
  setMoon(light) { this.uniforms.uMoonDir.value.copy(light.position).sub(light.target.position).normalize(); },
};

const ROW_DEFINES = Object.entries(ROW).map(([k, v]) => `#define ROW_${k} ${v.toFixed(1)}`).join('\n');

/** 不依赖 three 内置片段的公共 GLSL：可放进任意 ShaderMaterial（顶点或片元） */
export const SHADE_GLSL = /* glsl */ `
${ROW_DEFINES}
uniform sampler2D uShadePal;
uniform vec4 uShadeLamps[4];
uniform vec3 uMoonDir;
uniform float uAmb, uMoonK, uShadowDrop, uPoolK, uPoolR, uPatch, uShadeTime;
uniform vec4 uShadeHits[3];
uniform float uHitK, uHitR;
uniform float uPoolAmber;
uniform vec4 uPropAO[12];
uniform float uPropAOK;
float sh_h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float sh_vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(sh_h12(i), sh_h12(i+vec2(1,0)), u.x), mix(sh_h12(i+vec2(0,1)), sh_h12(i+vec2(1,1)), u.x), u.y); }
float sh_fbm(vec2 p){ return sh_vn(p)*.55 + sh_vn(p*2.07+5.3)*.28 + sh_vn(p*4.13+9.1)*.17; }
vec3 shadeRamp(float row, float L){
  vec3 c = texture2D(uShadePal, vec2(clamp(L, 0.0, 1.0) * ${((W - 1) / W).toFixed(6)} + ${(0.5 / W).toFixed(6)}, (row + 0.5) / ${ROWS.toFixed(1)})).rgb;
  if (uPoolAmber > 0.0) {
    // 草、松的色阶顶端是柠檬黄绿，只在灯池里出现：按明度不变换成琥珀，量随光量往上走
    float veg = step(row, 1.5) + step(abs(row - ${ROW.MOSS.toFixed(1)}), 0.5) + step(abs(row - ${ROW.STONEMOSS.toFixed(1)}), 0.5);
    float k = uPoolAmber * veg * smoothstep(0.6, 0.9, L);
    vec3 am = vec3(1.0, 0.52, 0.2);
    c = mix(c, min(am * (dot(c, vec3(0.2126, 0.7152, 0.0722)) / 0.5989), vec3(1.25)), k);
  }
  return c;
}
// 大块起伏：低频噪声拉开对比（成片的亮草坡与暗草窝），幅度 ±uPatch/2
float shadePatch(vec2 p){ return (smoothstep(0.28, 0.72, sh_fbm(p * 0.34 + 3.0)) - 0.5) * uPatch; }
float shadeMoon(vec3 nW, float veg){
  float w = clamp((dot(nW, uMoonDir) + 0.45) / 1.45, 0.0, 1.0);
  return uMoonK * mix(w, 0.66, veg);
}
float shadePools(vec3 pW){
  float s = 0.0;
  for (int k = 0; k < 4; k++) {
    vec4 L = uShadeLamps[k];
    if (L.w <= 0.0) continue;
    vec3 d = pW - vec3(L.x, L.y + 0.9, L.z);
    float d2 = dot(d.xz, d.xz) + 0.45 * d.y * d.y;
    s += L.w * exp(-d2 / (uPoolR * uPoolR));
  }
  float h = 0.0;
  for (int k = 0; k < 3; k++) {
    vec4 Hk = uShadeHits[k];
    if (Hk.w <= 0.0) continue;
    vec3 d = pW - Hk.xyz;
    h += Hk.w * exp(-(dot(d.xz, d.xz) + 0.6 * d.y * d.y) / (uHitR * uHitR));
  }
  // [p17] 立件脚边的接触暗部：脚印（半径 a）以内全暗，往外按 w = 0.3a + 0.08 的高斯退掉（露在立件外面的就是这一圈）；
  //   离脚底越高越淡（立件自己的上半身、树冠不跟着暗）；几件挨着取最暗的一件，不叠成黑洞
  float ao = 0.0;
  for (int k = 0; k < 12; k++) {
    vec4 A = uPropAO[k];
    if (A.w <= 0.0) break;
    float w = 0.2 * A.w + 0.06, e = max(length(pW.xz - A.xz) - 0.85 * A.w, 0.0);   // [scene·r2] 退晕 0.3a + 0.08 → 0.2a + 0.06：深而窄
    if (e > 2.5 * w) continue;
    float hh = max(pW.y - A.y, 0.0);
    ao = max(ao, exp(-e * e / (w * w)) * clamp(1.0 - hh / (0.5 * A.w + 0.2), 0.0, 1.0));
  }
  return uPoolK * s + uHitK * h - uPropAOK * ao;
}
float shadeLight(vec3 pW, vec3 nW, float sh, float veg){
  return uAmb + shadeMoon(nW, veg) - uShadowDrop * (1.0 - sh) + shadePools(pW) + shadePatch(pW.xz);
}
`;

// 片元专用：月光阴影（需在 three 的 shadowmap_pars_fragment 之后）
const SHADOW_GLSL = /* glsl */ `
float shadeShadowAt(vec4 sc){
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow ds = directionalLightShadows[0];
    return getShadow(directionalShadowMap[0], ds.shadowMapSize, 1.0, ds.shadowBias, ds.shadowRadius, sc);
  #else
    return 1.0;
  #endif
}
float shadeShadow(){
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    return receiveShadow ? shadeShadowAt(vDirectionalShadowCoord[0]) : 1.0;
  #else
    return 1.0;
  #endif
}
`;
export const SHADE_SHADOW_GLSL = SHADOW_GLSL;

/**
 * 包装前材质的程序缓存键。three 的默认键是 onBeforeCompile.toString()，包装之后它会变成包装函数的源码（人人相同），
 * 所以默认键要在包装前取下来；显式键（材质自己写的 customProgramCacheKey）照常延后调用。
 */
function prevCacheKey(material) {
  const own = material.customProgramCacheKey;
  if (!own || own === THREE.Material.prototype.customProgramCacheKey) { const s = String(material.onBeforeCompile); return () => s; }
  return own.bind(material);
}

/**
 * 把标准材质（Lambert/Phong/Standard，可实例化）改成「光量 → 色阶」。
 * 程序缓存键由「前一层的键 + 烘进着色器的全部参数」确定：参数相同的材质共用一份着色器程序（每棵小松不再各编一次，
 * 第六轮 day 0 修首帧卡顿）；参数不同的才各编各的。参数必须按着色器里的同一格式（toFixed）写进键，二者一一对应。
 * opts: veg 0..1（1 = 植被，不乘法线）、ofs L 偏移、lumK/lumRef 材质明度当偏移、
 *       noPatch（立件不要地面大块起伏时 true）
 *       surface：GLSL，接在查色阶之后，可读 L0（不含 sOfs 的光量）、nW、vShadeW、sLum，改写 vec3 sc（多行混合用）
 *       fragPars：GLSL，放在片元 common 之后（声明 surface 里用的函数/变量）
 */
export function applyRamp(material, row, opts = {}) {
  const { veg = 0, ofs = 0, lumK = 0.6, lumRef = 0.5, noPatch = false, surface = '', fragPars = '' } = opts;
  const prev = material.onBeforeCompile;
  const prevKey = prevCacheKey(material);
  const key = `|ramp:${row.toFixed(1)}:${veg.toFixed(3)}:${ofs.toFixed(4)}:${lumK.toFixed(4)}:${lumRef.toFixed(4)}:${noPatch ? 1 : 0}:${surface}:${fragPars}`;
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    Object.assign(sh.uniforms, SHADE.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShadeW; varying vec3 vShadeN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 swp = vec4(transformed, 1.0);
          vec3 swn = objectNormal;
          #ifdef USE_INSTANCING
            swp = instanceMatrix * swp;
            swn = mat3(instanceMatrix) * swn;
          #endif
          vShadeW = (modelMatrix * swp).xyz;
          // [resize·r12] 立件调了宽 / 高（组缩放不等比）：法线要用模型矩阵的逆转置，不然侧面的明暗、顶面的雪会歪。
          //   等比缩放（地面、草、石、没调过的立件）走原来那条，结果和以前一样；判断只看 modelMatrix（整次绘制同一个值）
          mat3 sm = mat3(modelMatrix);
          vec3 sc2 = vec3(dot(sm[0], sm[0]), dot(sm[1], sm[1]), dot(sm[2], sm[2]));
          vShadeN = normalize(abs(sc2.x - sc2.y) + abs(sc2.y - sc2.z) > 1e-4 * (sc2.x + sc2.y + sc2.z) ? transpose(inverse(sm)) * swn : sm * swn);
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vShadeW; varying vec3 vShadeN;
        ${SHADE_GLSL}
        ${fragPars}
        float sRow = ${row.toFixed(1)}, sOfs = ${ofs.toFixed(4)}, sRowB = -1.0, sMixB = 0.0, sOfsB = 0.0, sVeg = ${veg.toFixed(3)}, sLumK = ${lumK.toFixed(4)};
        float sShadowV = 1.0, sPoolsV = 0.0;   // 本像素的月光阴影、灯池：L0 里算一次，后面的段落（地面的补色）直接读，不再各算一遍`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SHADOW_GLSL}`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 nW = normalize(vShadeN);
          #ifdef DOUBLE_SIDED
            nW *= gl_FrontFacing ? 1.0 : -1.0;
          #endif
          float sLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          sShadowV = shadeShadow(); sPoolsV = shadePools(vShadeW);
          float L0 = uAmb + shadeMoon(nW, sVeg) - uShadowDrop * (1.0 - sShadowV) + sPoolsV ${noPatch ? '' : '+ shadePatch(vShadeW.xz)'}
                   + (sLum - ${lumRef.toFixed(4)}) * sLumK;
          vec3 sc = shadeRamp(sRow, L0 + sOfs);
          if (sRowB >= 0.0) sc = mix(sc, shadeRamp(sRowB, L0 + sOfsB), clamp(sMixB, 0.0, 1.0));
          ${surface}
          outgoingLight = sc + totalEmissiveRadiance;
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + key;
  material.needsUpdate = true;
  return material;
}

/**
 * 地面（terrain.ground）接管：串在 terrain.js 的材质之后，按遮罩分区各查一行色阶。
 * 需要 terrain.js 片元里已有 maskAt(vec2)（GLSL_MASK）；岩面段取 terrain.js 算出颜色的明度当岩行偏移，
 * 所以乙在 terrain.js 里画的岩层花纹会保留（只保留明暗）。其余分区（土、草地、小路、河床、雪）颜色全在这里。
 */
// [p17] 接触暗部的脚印：地面每帧画之前，从场景里找立件（场景直接子节点、userData.type、可见），
//   按离镜头远近取最近的 12 件（光晕、粒子这类 Sprite 不算）
let _aoFrame = -1;
function propFootR(g) {
  if (g.userData._aoR0 == null) {
    // 立件自己的坐标里量一次（几何不变，之后只乘缩放）：顶点里取离脚底不到全高三成的那些，取水平跨度的平均半宽。
    //   不用整体包围盒：立件多半合成一个网格，雪人的树枝手、松树上半截的枝叶会把脚印撑得很大
    g.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), m = new THREE.Matrix4(), v = new THREE.Vector3(), pts = [];
    let y0 = Infinity, y1 = -Infinity;
    g.traverseVisible((o) => {
      if (!o.isMesh || o.isSprite || !o.geometry || !o.geometry.attributes.position) return;
      m.multiplyMatrices(inv, o.matrixWorld);
      const a = o.geometry.attributes.position, st = Math.max(1, Math.floor(a.count / 3000));
      for (let k = 0; k < a.count; k += st) { v.fromBufferAttribute(a, k).applyMatrix4(m); pts.push(v.x, v.y, v.z); if (v.y < y0) y0 = v.y; if (v.y > y1) y1 = v.y; }
    });
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < pts.length; k += 3) if (pts[k + 1] <= y0 + 0.3 * (y1 - y0)) { x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); z0 = Math.min(z0, pts[k + 2]); z1 = Math.max(z1, pts[k + 2]); }
    g.userData._aoR0 = x1 > x0 ? 0.25 * ((x1 - x0) + (z1 - z0)) : 0;   // 平均半宽
  }
  const r = g.userData._aoR0 * g.scale.x;
  return r > 0 ? Math.min(1.2, Math.max(0.12, r)) : 0;
}
export function updatePropAO(scene, camera) {
  const A = SHADE.uniforms.uPropAO.value, list = [];
  for (const g of scene.children) if (g.userData && g.userData.type && g.visible) list.push(g);
  if (camera) { const c = camera.position; list.sort((a, b) => a.position.distanceToSquared(c) - b.position.distanceToSquared(c)); }
  let n = 0;
  for (const g of list) { if (n >= A.length) break; const r = propFootR(g); if (r > 0) A[n++].set(g.position.x, g.position.y, g.position.z, r); }
  for (; n < A.length; n++) A[n].set(0, -10, 0, 0);
}
export function rampGround(material) {
  material.onBeforeRender = (renderer, scene, camera) => {
    const f = renderer.info.render.frame;
    if (f !== _aoFrame) { _aoFrame = f; updatePropAO(scene, camera); }
  };
  return applyRamp(material, ROW.SOIL, {
    veg: 0.35, lumK: 0, surface: /* glsl */ `
      {
        vec2 gp = vShadeW.xz;
        #ifdef TERRAIN_GMASK
        vec4 gm = gMaskV;                 // terrain.js 在 color_fragment 里已经算过同一点的遮罩（含波前合成），不再算第二遍
        #else
        vec4 gm = maskAt(gp);
        #endif
        float gn = sh_fbm(gp * 1.1 + 7.0);
        float gSlope = 1.0 - nW.y;
        float Lg = L0;
        vec3 gc = shadeRamp(ROW_SOIL, Lg * 0.6 - 0.02 + (gn - 0.5) * 0.1);
        // 草地：同一行色阶压一档（草缝里露出来的就是草的暗部色）
        float gw = smoothstep(0.12, 0.5, gm.a + (gn - 0.5) * 0.3);
        gc = mix(gc, shadeRamp(ROW_GRASS, Lg * 0.62 - 0.08 + (gn - 0.5) * 0.06), gw);
        // 小路
        float pe = gm.b + (sh_fbm(gp * 4.0) - 0.5) * 0.3;
        gc = mix(gc, shadeRamp(ROW_PATH, Lg * 0.9 - 0.02 + (gn - 0.5) * 0.08), smoothstep(0.32, 0.5, pe));
        // 陡面：岩行，明度取 terrain.js 原色（岩层花纹）
        float rk = smoothstep(0.2, 0.42, gSlope);
        gc = mix(gc, shadeRamp(ROW_ROCK, Lg * 0.85 + (sLum - 0.4) * 0.7), rk);
        // 河床
        gc = mix(gc, shadeRamp(ROW_WATER, Lg * 0.6 - 0.1), smoothstep(0.2, 0.5, gm.g));
        // 雪：环境光下蓝紫，灯池里暖白；风吹的长条起伏只调明度
        float sn = smoothstep(0.36, 0.5, gm.r + (sh_fbm(gp * 2.2 + 11.0) - 0.5) * 0.34);
        sn *= 1.0 - smoothstep(0.3, 0.6, gSlope) * 0.85;
        sn *= 1.0 - smoothstep(0.25, 0.5, gm.g);
        vec2 dr = vec2(gp.x * 0.92 - gp.y * 0.39, gp.x * 0.39 + gp.y * 0.92);
        float drift = sh_fbm(dr * vec2(0.9, 2.6));
        gc = mix(gc, shadeRamp(ROW_SNOW, Lg * 1.0 - 0.10 + (drift - 0.5) * 0.22 + (nW.y - 0.9) * 0.6), sn);
        sc = gc;
        // 雪闪点：少量、进泛光
        vec2 cell = floor(gp * 44.0);
        float sp = step(0.9965, sh_h12(cell)) * (0.5 + 0.5 * sin(uShadeTime * 2.3 + sh_h12(cell + 3.1) * 40.0));
        sc += vec3(1.3, 1.4, 1.6) * sp * sn * smoothstep(0.25, 0.6, L0);
      }` });
}

// ———————————————————— 第三轮追加（立件笔触）：笔触调制 ————————————————————
// 贴图库 lab/tex/brush/（gen_brush.py 生成，512²、可平铺、同一笔触尺度）：
//   brush_pack.webp（无损：三个通道各是一种数据，有损压缩会串色）  R = 大块水彩斑驳（块内平、块边清楚）  G = 短笔触（方向性，沿 u ±11°）  B = 干笔擦边（沿 u 的断续刷丝）
// 三张都只表示「明度偏移」，颜色仍全走色阶：笔触改的是光量 L、交界位置，冷暖只「借」别的行的色相、明度不变。
// 尺度按世界尺寸：tile = 一张贴图覆盖的世界长度。立件默认 1.2（雪人底球宽 0.84 → 一块斑驳 ≈ 立件宽 1/3，一笔 ≈ 0.12）。
//
// GLSL（BRUSH_GLSL，需放在 SHADE_GLSL 之后；applyRamp 的 fragPars 正好在其后）：
//   vec3  brushTri(vec3 p, vec3 n, float tile, float ang)   三平面投影采样，p/n 同一空间（物体或世界）；ang = 竖直面上笔的走向（0 横、1.57 竖）
//   float brushTerm(float nd, vec3 b, float amt, float w)  明暗交界由笔触决定：nd = 法线·月光；amt 交界推移幅度 0.2–0.4；w 过渡半宽 ≈0.04
//   float brushMottle(vec3 b, float blotch, float stroke)  光量斑驳：大块水彩 + 短笔触（各自幅度）
//   vec3  brushTemper(vec3 sc, float L, float lit, vec3 b, vec4 t)  冷暖：t = (暖行, 冷行, 暖量, 冷量)；受光面偶尔借暖行色相、背光面偶尔借冷行
//   vec3  brushDry(vec3 sc, vec3 toward, float ndv, vec3 b, float k, float width)  干笔擦边：轮廓带内断续拖向 toward（软化硬边）
// JS：
//   BRUSH.uniforms 合进材质 uniforms（立件 kit.js 已接）；BRUSH.uniforms.uBrushOn 0/1 全局开关（对比用；贴图到位前为 0）
//   addBrush(material, opts)：给「已经 applyRamp 过」的材质追加笔触（树、石头这类不走 kit 的）。见函数注释。
//   loadBrush()：去取贴图（只取一次）。[perf·12-06] 默认模块加载完的下一拍自己取；设了 BRUSH.defer = true 的页面（v2）自己挑时候调，
//   v2 在叶片贴图、松鼠到了之后才取：揭开不等它，但以前它和这两样同时下、慢网下抢带宽。
export const BRUSH = { uniforms: { uBrushTex: { value: null }, uBrushOn: { value: 0 } }, defer: false };
{
  const t = new THREE.Texture();
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  BRUSH.uniforms.uBrushTex.value = t;
  if (typeof document !== 'undefined') setTimeout(() => { if (!BRUSH.defer) loadBrush(); }, 0);   // node（生成器 / 测试）里不取
}
let brushAsked = false;
export function loadBrush() {
  if (brushAsked) return; brushAsked = true;
  const t = BRUSH.uniforms.uBrushTex.value;
  new THREE.ImageLoader().load(new URL('./tex/brush/brush_pack.webp', import.meta.url).href, (img) => { t.image = img; t.needsUpdate = true; BRUSH.uniforms.uBrushOn.value = 1; });
}
export const BRUSH_GLSL = /* glsl */ `
uniform sampler2D uBrushTex; uniform float uBrushOn;
vec3 brushTri(vec3 p, vec3 n, float tile, float ang){
  vec3 w = abs(n); w = w * w; w = w * w; w /= max(w.x + w.y + w.z, 1e-4);
  float ca = cos(ang), sa = sin(ang);
  vec2 ux = vec2(p.z, p.y), uz = vec2(p.x, p.y);
  ux = vec2(ca * ux.x + sa * ux.y, -sa * ux.x + ca * ux.y);
  uz = vec2(ca * uz.x + sa * uz.y, -sa * uz.x + ca * uz.y);
  vec3 b = texture2D(uBrushTex, ux / tile + vec2(0.13, 0.57)).rgb * w.x
         + texture2D(uBrushTex, p.xz / tile + vec2(0.71, 0.29)).rgb * w.y
         + texture2D(uBrushTex, uz / tile + vec2(0.37, 0.83)).rgb * w.z;
  return mix(vec3(0.5, 0.5, 0.0), b, uBrushOn);
}
float brushTerm(float nd, vec3 b, float amt, float w){
  float j = (b.g - 0.5) * 0.9 + (b.r - 0.5) * 0.7;
  return smoothstep(-w, w, nd + j * amt);
}
float brushMottle(vec3 b, float blotch, float stroke){ return (b.r - 0.5) * blotch + (b.g - 0.5) * stroke; }
vec3 brushHue(vec3 sc, float row, float L){
  vec3 c = shadeRamp(row, L);
  const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
  return min(c * (dot(sc, LW) / max(dot(c, LW), 1e-3)), vec3(1.2));
}
vec3 brushTemper(vec3 sc, float L, float lit, vec3 b, vec4 t){
  float pw = smoothstep(0.56, 0.7, b.r * 0.6 + b.g * 0.4) * lit;
  float pc = smoothstep(0.56, 0.7, (1.0 - b.r) * 0.5 + b.g * 0.5) * (1.0 - lit);
  if (t.z > 0.0) sc = mix(sc, brushHue(sc, t.x, L), pw * t.z);
  if (t.w > 0.0) sc = mix(sc, brushHue(sc, t.y, L), pc * t.w);
  return sc;
}
vec3 brushDry(vec3 sc, vec3 toward, float ndv, vec3 b, float k, float width){
  float rim = 1.0 - smoothstep(0.0, width, ndv);
  float m = smoothstep(0.3, 0.6, b.b + rim * 0.6 - 0.25) * rim;
  return mix(sc, toward, m * k);
}
`;

/**
 * 给已 applyRamp 的材质追加笔触（世界空间三平面）：交界由笔触决定 + 斑驳 + 冷暖 + 干笔擦边。
 * opts: tile 1.2（世界尺寸）、ang 0.5、term 0.7（月光包裹漫反射换成笔触两档的比例；植被自动按 sVeg 减弱）、jit 0.3、
 *       blotch 0.1、stroke 0.05、temper [暖行, 冷行, 暖量, 冷量]、dry 0（擦边量）、dryW 0.4
 * 必须在 applyRamp 之后调用（它改写 applyRamp 生成的「outgoingLight = sc + …」那一行之前的位置）。
 */
export function addBrush(material, opts = {}) {
  const { tile = 1.2, ang = 0.5, term = 0.7, jit = 0.3, blotch = 0.1, stroke = 0.05, temper = [ROW.PATH, ROW.CLIFF, 0.0, 0.0], dry = 0, dryW = 0.4 } = opts;
  const f = (x) => Number(x).toFixed(4);
  const prev = material.onBeforeCompile;
  const prevKey = prevCacheKey(material);
  const key = `|brush:${[tile, ang, term, jit, blotch, stroke, ...temper, dry, dryW].map(f).join(':')}`;
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    Object.assign(sh.uniforms, BRUSH.uniforms);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${BRUSH_GLSL}`)
      .replace('outgoingLight = sc + totalEmissiveRadiance;', `{
          vec3 bb = brushTri(vShadeW, nW, ${f(tile)}, ${f(ang)});
          float bnd = dot(nW, uMoonDir);
          float bwrap = clamp((bnd + 0.45) / 1.45, 0.0, 1.0);
          float blit = brushTerm(bnd, bb, ${f(jit)}, 0.045);
          float bstep = mix(0.1, 0.62 + 0.38 * clamp(bnd, 0.0, 1.0), blit);
          float bL = L0 + sOfs;
          float bdL = uMoonK * (1.0 - sVeg) * ${f(term)} * (bstep - bwrap) + brushMottle(bb, ${f(blotch)}, ${f(stroke)});
          sc += shadeRamp(sRow, bL + bdL) - shadeRamp(sRow, bL);
          sc = brushTemper(sc, bL + bdL, mix(blit, 0.5, sVeg), bb, vec4(${f(temper[0])}, ${f(temper[1])}, ${f(temper[2])}, ${f(temper[3])}));
          ${dry > 0 ? `sc = brushDry(sc, shadeRamp(sRow, bL + bdL + 0.2), abs(dot(nW, normalize(cameraPosition - vShadeW))), bb, ${f(dry)}, ${f(dryW)});` : ''}
        }
        outgoingLight = sc + totalEmissiveRadiance;`);
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + key;
  material.needsUpdate = true;
  return material;
}
