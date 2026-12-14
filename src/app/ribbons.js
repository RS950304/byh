// 屏幕上宽度恒定的带子：因果连线与拉线工具里加粗的红绳，全部装在一个网格里，一个绘制调用；没有线时不画。
// 永远画在最上面（不被草和东西挡住），芯是属性色、边是同色的深色，雪上草上都看得清。
import * as THREE from 'three';

const SEG = 16;                  // 每条带 SEG+1 个截面，外加箭头三个
const ROW = SEG + 4;

export function createRibbons(max) {
  const cap = max * ROW * 2;
  const g = new THREE.BufferGeometry();
  const dyn = (k, n) => { const a = new THREE.BufferAttribute(new Float32Array(cap * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; };
  const aP = dyn('position', 3), aD = dyn('aDir', 3), aS = dyn('aSide', 2), aC = dyn('aCol', 4), aE = dyn('aEdge', 3);
  const idx = [];
  for (let r = 0; r < max; r++) for (let i = 0; i < ROW - 1; i++) { const b = (r * ROW + i) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uH: { value: 800 } },
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aDir; attribute vec2 aSide; attribute vec4 aCol; attribute vec3 aEdge;
      uniform float uH; varying vec4 vCol; varying vec3 vEdge; varying float vS;
      void main() {
        vCol = aCol; vEdge = aEdge; vS = aSide.x;
        vec4 a = modelViewMatrix * vec4(position, 1.0);
        vec4 b = modelViewMatrix * vec4(position + aDir * 0.04, 1.0);
        vec2 d = b.xy / -b.z - a.xy / -a.z;
        d /= max(length(d), 1e-6);
        float px = 2.0 * -a.z / (projectionMatrix[1][1] * uH);      // 一个 CSS 像素在这个深度有多大
        a.xy += vec2(-d.y, d.x) * aSide.x * aSide.y * px;
        gl_Position = projectionMatrix * a;
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vCol; varying vec3 vEdge; varying float vS;
      void main() {
        float e = abs(vS);
        vec3 c = mix(vCol.rgb, vEdge, smoothstep(0.5, 0.64, e));
        float a = vCol.a * (1.0 - smoothstep(0.86, 1.0, e));
        if (a < 0.01) discard;
        gl_FragColor = vec4(c, a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 21; mesh.visible = false;
  let n = 0;
  const p0 = [0, 0, 0], p1 = [0, 0, 0], d = [0, 0, 0];
  function vert(i, side, w, c, e, a) {
    aP.setXYZ(i, p0[0], p0[1], p0[2]); aD.setXYZ(i, d[0], d[1], d[2]);
    aS.setXY(i, side, w); aC.setXYZW(i, c.r, c.g, c.b, a); aE.setXYZ(i, e.r, e.g, e.b);
  }
  return {
    mesh,
    begin() { n = 0; },
    /** at(u, out) 为曲线（转盘本地）；从 u0 画到 u1；w 半宽（CSS 像素）；head 箭头占多长（u，0 为不要） */
    add(at, u0, u1, w, core, edge, alpha, head = 0) {
      if (n >= max || u1 - u0 < 1e-3 || alpha <= 0.01) return;
      const neck = Math.max(u0, u1 - head);
      for (let i = 0; i < ROW; i++) {
        let u, ww = w;
        if (i <= SEG) u = u0 + ((neck - u0) * i) / SEG;
        else if (i === SEG + 1) { u = neck; ww = head ? w * 2.5 : w; }
        else if (i === SEG + 2) { u = neck + (u1 - neck) * 0.5; ww = head ? w * 1.35 : w; }
        else { u = u1; ww = head ? w * 0.15 : w; }
        at(u, p0);
        const ahead = u + 0.02 <= 1;
        at(ahead ? u + 0.02 : u - 0.02, p1);
        for (let k = 0; k < 3; k++) d[k] = ahead ? p1[k] - p0[k] : p0[k] - p1[k];
        const L = Math.hypot(d[0], d[1], d[2]) || 1;
        d[0] /= L; d[1] /= L; d[2] /= L;
        const b = (n * ROW + i) * 2;
        vert(b, 1, ww, core, edge, alpha); vert(b + 1, -1, ww, core, edge, alpha);
      }
      n++;
    },
    end() {
      mesh.visible = n > 0;
      if (!n) return;
      g.setDrawRange(0, n * (ROW - 1) * 6);
      for (const a of [aP, aD, aS, aC, aE]) a.needsUpdate = true;
      mat.uniforms.uH.value = window.innerHeight || 800;
    },
  };
}
