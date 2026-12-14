// 三段软阶材质：盒子、占位体、以及道具和主角都用它，保证和草地是同一盏灯、同一种画风。
// 不用物理材质、不做色调映射（美术圣经 3.6）。支持 InstancedMesh。
import * as THREE from 'three';
import { SHARED, GLSL_LAMP, GLSL_HASH, GLSL_OUT, tintGeo } from './shared.js';

/**
 * @param {object} o
 * @param {THREE.Color[]} [o.colors]  [亮, 中, 暗]。不给则读顶点属性（见 toneGeo）
 * @param {number} [o.night=0.6]      离灯很远时暗部向夜蓝靠拢的程度，0 关闭
 * @param {THREE.Vector3} [o.dirLight] 给了就不按提灯光斑算，而按一个固定方向的「泛光」算（木盒外壁用）
 * @param {number} [o.floor=0]        明暗取值的下限。细的东西（红绳、小铃）给 0.3 左右，保证在暗处也落在「中」级色
 * @param {number} [o.rim=1]          月光冷亮边强度
 * @param {number} [o.moonFace=0]     正对月光的面直接染冷色（盖子上缘这类大弧面用）
 * @param {boolean} [o.metal=false]   金属：加一条窄高光带，背光的弧面压到暗级色（黄铜、小金铃用）
 * @param {boolean} [o.wood=false]    木盒外壁专用：纵向木纹笔触、上沿亮边、底部压暗、靠灯一侧暖、背灯一侧冷
 * @param {THREE.Color} [o.emissive]  自发光（直接相加）
 * @param {number} [o.side]
 */
export function createToonMaterial(o = {}) {
  const vertexTones = !o.colors;
  const uniforms = {
    ...SHARED,
    uLt: { value: o.colors ? o.colors[0] : new THREE.Color(1, 1, 1) },
    uMd: { value: o.colors ? o.colors[1] : new THREE.Color(0.5, 0.5, 0.5) },
    uDk: { value: o.colors ? o.colors[2] : new THREE.Color(0.1, 0.1, 0.2) },
    uNightAmt: { value: o.night ?? 0.6 },
    uDir: { value: (o.dirLight || new THREE.Vector3(0, 1, 0)).clone().normalize() },
    uFloor: { value: o.floor ?? 0 },
    uRim: { value: o.rim ?? 1 },
    uMoonFace: { value: o.moonFace ?? 0 },
    uLift: { value: o.lift ?? (o.dirLight || o.metal || o.wood ? 0 : 1) },   // 暗处把道具从草里托出来：朝上的面停在「中」级，轮廓加一圈月光
    uEmissive: { value: o.emissive || new THREE.Color(0, 0, 0) },
    uFlash: { value: 0 },      // 0 到 1：整体向亮级色提亮（灯扫到时由道具自己驱动）
  };
  const defines = {};
  if (vertexTones) defines.VERTEX_TONES = 1;
  if (o.dirLight) defines.DIR_LIGHT = 1;
  if (o.metal) defines.METAL = 1;
  if (o.wood) defines.WOOD = 1;
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: o.side ?? THREE.FrontSide,
    defines,
    vertexShader: /* glsl */ `
      varying vec3 vWp; varying vec3 vN;
      #ifdef VERTEX_TONES
      attribute vec3 color; attribute vec3 colorL; attribute vec3 colorD;
      varying vec3 vLt; varying vec3 vMd; varying vec3 vDk;
      #endif
      void main() {
        vec4 p = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
        p = instanceMatrix * p;
        n = mat3(instanceMatrix) * n;
        #endif
        vec4 wp = modelMatrix * p;
        vWp = wp.xyz;
        vN = normalize(mat3(modelMatrix) * n);
        #ifdef VERTEX_TONES
        vLt = colorL; vMd = color; vDk = colorD;
        #endif
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWp; varying vec3 vN;
      #ifdef VERTEX_TONES
      varying vec3 vLt; varying vec3 vMd; varying vec3 vDk;
      #else
      uniform vec3 uLt, uMd, uDk;
      #endif
      uniform float uNightAmt, uFloor, uRim, uFlash, uMoonFace, uLift;
      uniform vec3 uDir, uEmissive;
      ${GLSL_HASH}
      ${GLSL_LAMP}
      void main() {
        #ifdef VERTEX_TONES
        vec3 lt = vLt, md = vMd, dk = vDk;
        #else
        vec3 lt = uLt, md = uMd, dk = uDk;
        #endif
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        vec3 V = normalize(cameraPosition - vWp);
        float a = lampAtten(vWp.xz);
        #ifdef DIR_LIGHT
        float hl = dot(n, uDir) * 0.5 + 0.5;
        float v = hl * hl * 0.62 * mix(0.3, 1.0, uLampLevel);
        v = max(v, a * 0.9 * step(0.5, n.y));
        float far = 0.0;
        float fpl = 0.8;
        #else
        vec3 L = normalize(uLampPos - vWp);
        float f = dot(n, L) * 0.5 + 0.5;
        float v = a * (0.42 + 0.58 * f);
        float far = 1.0 - smoothstep(0.0, 0.32, a);
        float fpl = 0.5 + 0.5 * n.y * 0.4 + 0.3;
        #endif
        // 摆在地上的小光源
        vec4 pl = pointLights(toLocal(vWp.xz));
        pl.a *= 1.0 - smoothstep(0.6, 2.2, vWp.y);
        v = max(v, pl.a * fpl);
        far *= 1.0 - pl.a;
        #ifdef WOOD
        // 手绘木纹：沿弧长密、沿高度疏的噪声，叠在明暗取值上，色阶的边就成了一道道竖向笔触
        float arc = atan(vWp.x, vWp.z) * 8.2;
        float wall = 1.0 - step(0.5, n.y);
        float g1 = vn(vec2(arc * 4.6, vWp.y * 0.24));
        float g2 = vn(vec2(arc * 8.5 + 7.0, vWp.y * 0.7 + 3.0));
        float g3 = vn(vec2(arc * 22.0 + 1.7, vWp.y * 1.6));
        float grain = (g1 - 0.5) * 0.17 + (g2 - 0.5) * 0.14 + (g3 - 0.5) * 0.08;
        v += grain * wall * (0.55 + 0.45 * uLampLevel);
        // 底部压暗、上沿一道亮边
        v *= mix(1.0, mix(0.5, 1.0, smoothstep(-3.05, -1.0, vWp.y)), wall);
        float topEdge = smoothstep(-0.34, -0.2, vWp.y) * wall;
        v = mix(v, max(v, 0.66 * mix(0.35, 1.0, uLampLevel)), topEdge * (0.55 + 0.45 * hl));
        #endif
        v = max(v, uFloor);
        float lift = uLift * smoothstep(-0.25, 0.6, n.y);
        v = max(v, 0.3 * lift);
        v += uAmbLift * lift * (1.0 - v);
        vec3 col = tone3(dk, md, lt, v);
        col = mix(col, mix(dk, uNight, 0.5), far * uNightAmt * (1.0 - smoothstep(0.14, 0.3, uFloor)) * (1.0 - 0.75 * lift));
        #ifdef WOOD
        // 板缝与深色木筋
        float seam = smoothstep(0.455, 0.5, abs(fract(arc * 0.42 + 0.13) - 0.5)) * wall;
        float vein = smoothstep(0.62, 0.8, g2) * smoothstep(0.4, 0.7, g3) * wall;
        col = mix(col, dk, seam * 0.55 + vein * 0.35);
        // 靠灯一侧受暖光，背灯一侧转冷蓝
        float side = dot(normalize(n.xz + vec2(1e-4)), uSpot.zw) * wall;
        col = mix(col, mix(lt, uLampCol, 0.35), smoothstep(0.35, 1.0, side) * 0.30 * uLampLevel * (0.6 + 0.8 * g1));
        col = mix(col, mix(dk, uNight, 0.62), smoothstep(0.15, -0.75, side) * 0.72 * wall);
        col = mix(col, dk * 0.82, (1.0 - smoothstep(-3.02, -2.72, vWp.y)) * wall * 0.8);
        #endif
        #ifdef METAL
        vec3 Rf = reflect(-V, n);
        float sp = smoothstep(0.80, 0.92, dot(Rf, normalize(vec3(-0.35, 0.86, 0.36))));
        col = mix(col, dk, smoothstep(0.30, -0.05, Rf.y) * 0.75);
        col = mix(col, lt * 1.06 + 0.04, sp * (0.35 + 0.65 * uLampLevel));
        #endif
        col += pl.rgb * pl.a * 0.10;
        col *= mix(uAmbTint, uLitTint, smoothstep(0.05, 0.6, max(a, pl.a)));
        col = mix(col, lt, uFlash * 0.6);
        col = mix(col, uMoonCol, smoothstep(0.45, 0.85, 1.0 - max(dot(n, V), 0.0)) * far * uLift * min(uRim, 1.0) * 0.38);
        col = mix(col, uMoonCol, moonRim(n, V) * uRim * 0.7);
        col = mix(col, uMoonCol, smoothstep(0.55, 0.85, dot(n, uMoonDir)) * uMoonFace * 0.6);
        col += uEmissive;
        gl_FragColor = vec4(col, 1.0);
        ${GLSL_OUT}
      }`,
  });
  return mat;
}

/** 给几何体刷三级顶点色（[亮, 中, 暗]），用于把不同颜色的部件合并成一个批次 */
export function toneGeo(geo, tones) {
  tintGeo(geo, tones[1], 'color');
  tintGeo(geo, tones[0], 'colorL');
  tintGeo(geo, tones[2], 'colorD');
  return geo;
}

/** 发光体的径向光晕贴图（手机上「柔光」的来源）。全局共用一张 */
let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const S = 128;
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.2, 'rgba(255,255,255,0.5)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.13)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  _glowTex = new THREE.CanvasTexture(cv);
  return _glowTex;
}

/** 一张加色混合的光晕贴片。diameter 约为发光本体的 3.5 倍，中心不透明度 55% */
export function createGlowSprite(color, diameter, opacity = 0.55) {
  const m = new THREE.SpriteMaterial({ map: glowTexture(), color, opacity, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(diameter);
  return s;
}
