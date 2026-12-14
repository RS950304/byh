// 脚下软影场：把每样东西的软椭圆影（朝背离提灯方向拉长）和「草窝」画进一张小贴图，
// 草和地面的着色器去读它。不开实时阴影（美术圣经 3.1）。每帧两次绘制调用，没有东西时为零。
// 贴图 R：影子浓度；G：草窝（落位处草被压矮）。坐标是转盘本地 xz，覆盖 [-FIELD_E, FIELD_E]。
import * as THREE from 'three';
import { SHARED, FIELD_E } from '../shared.js';

const MAX = 64;

export function createShadowField({ quality }) {
  const size = quality === 'low' ? 256 : 512;
  const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.generateMipmaps = false;
  SHARED.uShadowField.value = rt.texture;

  const data = new Float32Array(MAX * 4);
  const mk = () => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  };
  const attr = new THREE.InstancedBufferAttribute(data, 4);
  attr.setUsage(THREE.DynamicDrawUsage);
  const uniforms = { uLampLocal: { value: new THREE.Vector2() } };
  const vs = (nest) => /* glsl */ `
    attribute vec4 aCaster;   // x, z, 占地半径, 高度
    uniform vec2 uLampLocal;
    varying vec2 vQ; varying float vR;
    void main() {
      vec2 c = aCaster.xy;
      vR = aCaster.z;
      float r = aCaster.z;
      vec2 away = c - uLampLocal;
      float dist = length(away);
      away /= max(dist, 0.001);
      vec2 side = vec2(-away.y, away.x);
      ${nest ? `
      float hw = r + 0.45;
      vec2 p = c + (side * position.x + away * position.y) * hw;
      vQ = position.xy * hw;
      ` : `
      float len = mix(0.45, 1.2, smoothstep(0.8, 8.0, dist)) * (0.35 + 0.6 * min(aCaster.w, 1.8));
      float hw = r * 1.25 + 0.1;
      // 从脚下稍靠灯的一侧起，向背灯方向拉长
      float along = mix(-hw * 0.9, hw * 0.6 + len, position.y * 0.5 + 0.5);
      vec2 p = c + side * position.x * hw + away * along;
      vQ = position.xy;
      `}
      gl_Position = vec4(p / ${FIELD_E.toFixed(1)}, 0.0, 1.0);
    }`;
  const shadowMat = new THREE.ShaderMaterial({
    uniforms, vertexShader: vs(false), side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    fragmentShader: /* glsl */ `
      varying vec2 vQ;
      void main() {
        // 近脚处实、远端虚的软椭圆
        float d = length(vec2(vQ.x, vQ.y * 0.92 + 0.08));
        float a = 1.0 - smoothstep(0.5, 1.0, d);
        a *= mix(1.0, 0.6, smoothstep(0.0, 1.0, vQ.y));
        gl_FragColor = vec4(a, 0.0, 0.0, 1.0);
      }`,
  });
  const nestMat = new THREE.ShaderMaterial({
    uniforms, vertexShader: vs(true), side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    fragmentShader: /* glsl */ `
      varying vec2 vQ; varying float vR;
      void main() {
        // 占地以内为 1（草完全收掉，扁的东西如水洼能整片露出）；占地外 0.15 以内约 0.75（草贴地）；再向外 0.25 过渡到 0
        float d = length(vQ);
        float inner = 1.0 - smoothstep(vR - 0.02, vR + 0.03, d);
        float band = 1.0 - smoothstep(vR + 0.15, vR + 0.42, d);
        gl_FragColor = vec4(0.0, max(inner, band * 0.75), 0.0, 1.0);
      }`,
  });
  const scene = new THREE.Scene();
  const cam = new THREE.Camera();
  const meshes = [shadowMat, nestMat].map((m) => {
    const g = mk();
    g.setAttribute('aCaster', attr);
    g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });
  let count = 0, cleared = false;
  const clearCol = new THREE.Color(0, 0, 0);
  const prevCol = new THREE.Color();

  return {
    texture: rt.texture,
    max: MAX,
    /** casters：[{x, z, r, h}]，转盘本地坐标；r 占地半径，h 高度（影子长短略随它变） */
    setCasters(list) {
      count = Math.min(MAX, list.length);
      for (let i = 0; i < count; i++) {
        const s = list[i];
        data[i * 4] = s.x; data[i * 4 + 1] = s.z; data[i * 4 + 2] = s.r ?? 0.25; data[i * 4 + 3] = s.h ?? 0.6;
      }
      attr.needsUpdate = true;
      for (const m of meshes) m.geometry.instanceCount = count;
      cleared = false;
    },
    /** lampLocal：提灯光斑中心在转盘本地坐标里的 xz */
    render(renderer, lampLocalX, lampLocalZ) {
      if (count === 0 && cleared) return;
      uniforms.uLampLocal.value.set(lampLocalX, lampLocalZ);
      const prevRT = renderer.getRenderTarget();
      const prevAlpha = renderer.getClearAlpha();
      renderer.getClearColor(prevCol);
      renderer.setRenderTarget(rt);
      renderer.setClearColor(clearCol, 1);
      renderer.clear();
      if (count > 0) renderer.render(scene, cam);
      renderer.setRenderTarget(prevRT);
      renderer.setClearColor(prevCol, prevAlpha);
      cleared = count === 0;
    },
    dispose() { rt.dispose(); },
  };
}
