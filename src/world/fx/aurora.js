// 极光的公共画法：盘面上的光帘（wonders.js）和盖子夜空（box.js）共用一套笔触与配色。
// 手绘感的来源：每一笔有自己的高矮，颜色和透明度都收成三级软阶，底边齐、顶边散。
import * as THREE from 'three';

export const AURORA = {
  mint: new THREE.Color('#7CE8B8'),
  cyan: new THREE.Color('#6EC8F2'),
  rose: new THREE.Color('#F2A0C0'),
};

/** 用法：先引 GLSL_HASH（vn），再引它；需要 uniform vec3 uMint, uCyan, uRose */
export const GLSL_AURORA = /* glsl */ `
uniform vec3 uMint, uCyan, uRose;
float aurSteps(float a) {
  return 0.30 * smoothstep(0.08, 0.18, a) + 0.34 * smoothstep(0.30, 0.42, a) + 0.36 * smoothstep(0.56, 0.70, a);
}
vec3 auroraColor(float h) {
  vec3 c = mix(uMint, uCyan, smoothstep(0.22, 0.42, h));
  return mix(c, uRose, smoothstep(0.46, 0.66, h));
}
// s 沿帘子方向（约等于场景单位），h 0 底 1 顶。返回 x 不透明度，y 这一笔的高度
vec2 auroraBody(float s, float h, float t, float seed) {
  float w = s + 0.42 * sin(s * 1.1 + t * 0.26 + h * 0.8) + 0.30 * (vn(vec2(s * 0.8 + seed, t * 0.14)) - 0.5) * 2.0;
  float fold = vn(vec2(w * 1.25 + seed, t * 0.10));
  float stroke = vn(vec2(w * 4.2 - t * 0.12, h * 0.5 + seed));
#ifdef LOW
  float fine = stroke;
#else
  float fine = vn(vec2(w * 10.5 + t * 0.18, h * 0.9 + seed * 2.0));
#endif
  float top = (0.34 + 0.66 * fold) * (0.62 + 0.60 * stroke);
  float hh = max(h, 0.0);
  float a = 1.0 - smoothstep(0.0, top, hh);
  a = a * a * (0.30 + 0.40 * stroke + 0.30 * fine) + a * (0.10 + 0.34 * fine);
  a += 0.30 * (1.0 - smoothstep(0.0, 0.10, hh)) * (0.4 + 0.6 * fold);          // 底边一道亮沿
  a *= smoothstep(-0.015, 0.02, h);
  return vec2(mix(aurSteps(a), a, 0.30), top);
}
`;
