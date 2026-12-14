// [sq4·2w] 松鼠的多层壳毛（shell fur）。方案：docs/shell-fur-plan.html（Fable 5.2，12-04；用户「毛色糊成一片、简陋，要细腻蓬松」）
//   · 每个本体网格（body / head / limbs）挂一个 InstancedMesh 子物体，和本体共用同一个 BufferGeometry：
//     limbs 的 CPU 蒙皮（Skin._apply 改 position / normal）、头和躯干的形变目标、ST_VERT（眨眼、耳抖）自动跟着走。层号 = gl_InstanceID。
//   · 材质 = 本体材质 clone，onBeforeCompile 先跑本体整条链（kit → stateFx → fox → sq），uniform 全共用；只多 1 个程序（'|shell:1'）。
//   · 密度：32³ 可平铺 3D 贴图里的「毛簇高度场」，用静止位置 aRest 取样（无接缝、无极点）；簇宽按屏幕像素定（默认机位恒 ~4.5 像素），
//     不会出现亚像素特征。alpha 走 alpha-to-coverage（场景画在多重采样目标里），不透明队列，不排序。
//   · 壳层不投影、只收阴影。?fur=0 关；?fur=len,kpx,ao,tip,rim 开发期调参（只换 uniform）。
//   · 手机（LOW）：头不挂壳层（整只 ~76 物理像素，脸上 1 像素的毛就把眼睛糊掉），四肢不长，只有尾巴和躯干，5 层。
import * as THREE from 'three';

const qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export const FUR_ON = qs.get('fur') !== '0';
const FUR_DEV = (qs.get('fur') || '').split(',').map(Number);

/** 参数初值（方案 §7） */
const P = {
  len: 0.03,          // 最长毛（建模单位；世界里 ×3.3）
  kpx: 4.5,           // 簇宽（物理像素）
  cell: [0.011, 0.03],// 簇格下限 / 上限（建模单位）
  droop: 0.35,        // 毛尖下垂
  ao: 0.08, tip: 0.04, rim: 0.35,
  body: 0.42, head: 0.30, ear: 0.08, face: 0.3, eye0: 0.024, eye1: 0.04,
  arm: 0.16, foot: 0.10, tailDroop: 0.2 / 0.35,
};
if (FUR_DEV.length === 5 && FUR_DEV.every(Number.isFinite)) [P.len, P.kpx, P.ao, P.tip, P.rim] = FUR_DEV;

/** 32³ 毛簇高度场：4×4×4 格，每格一个抖动的簇心、随机簇高 0.5..1；值 = max(簇高 × (1 − d²/R²))，R = 0.8 格。三向平铺 */
function clumpTexture() {
  const S = 32, G = 4, R = 0.8, data = new Uint8Array(S * S * S);
  const hash0 = (x, y, z, k) => { const t = Math.sin(((x % G + G) % G) * 127.1 + ((y % G + G) % G) * 311.7 + ((z % G + G) % G) * 74.7 + k * 19.19) * 43758.5453; return t - Math.floor(t); };
  // [p21·加载] hash 只跟格号对 G 取模后的值有关：4×4×4 格 × 4 个值先算成表（同一个函数、同样的输入，值逐位相同）。
  //   以前 32³ 体素 × 27 邻格 × 4 次 sin = 350 万次，手机 4× 降速约 1 秒
  const HT = new Float64Array(G * G * G * 4);
  for (let z = 0; z < G; z++) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) for (let k = 0; k < 4; k++) HT[((z * G + y) * G + x) * 4 + k] = hash0(x, y, z, k);
  const hash = (x, y, z, k) => HT[(((((z % G) + G) % G) * G + (((y % G) + G) % G)) * G + (((x % G) + G) % G)) * 4 + k];
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = (x + 0.5) / S * G, py = (y + 0.5) / S * G, pz = (z + 0.5) / S * G, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    let m = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const cx = ix + a, cy = iy + b, cz = iz + c;
      // [p21·加载] 离簇心超过 R 的那项 ≤ 0，取 max 不起作用（m 从 0 起）：先按 dx、再按 dx + dy 判掉，算出来的值不变
      const dx = cx + hash(cx, cy, cz, 0) - px; if (dx * dx >= R * R) continue;
      const dy = cy + hash(cx, cy, cz, 1) - py; if (dx * dx + dy * dy >= R * R) continue;
      const dz = cz + hash(cx, cy, cz, 2) - pz;
      m = Math.max(m, (0.5 + 0.5 * hash(cx, cy, cz, 3)) * (1 - (dx * dx + dy * dy + dz * dz) / (R * R)));
    }
    data[x + y * S + z * S * S] = Math.max(0, Math.min(255, Math.round(m * 255)));
  }
  const tex = new THREE.Data3DTexture(data, S, S, S);
  tex.format = THREE.RedFormat; tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1; tex.needsUpdate = true;
  return tex;
}

const SHELL_VERT_DECL = /* glsl */ `
attribute vec4 aShell; attribute vec3 aRest;
uniform float uShellN, uShellLen; uniform vec4 uShellA; uniform vec3 uShellG;
varying vec3 vRest; varying vec2 vShell;`;
// 外推插在 ST_VERT 之后、skinning_vertex 之前：位置和法线都已是最终的（形变目标、眨眼、耳抖都做完了）
const SHELL_VERT = /* glsl */ `{
  float h = (float(gl_InstanceID) + 1.0) / uShellN;
  float len = aShell.x * uShellLen;
  vec3 nn = normalize(objectNormal);
  vec3 g = normalize((vec4(uShellG, 0.0) * modelMatrix).xyz);
  vec3 gt = g - nn * dot(g, nn);
  transformed += (nn * h + gt * (h * h * uShellA.z * aShell.y)) * len;
  vRest = aRest; vShell = vec2(h, aShell.x);
}
#include <skinning_vertex>`;
const SHELL_FRAG_DECL = /* glsl */ `
precision highp sampler3D; uniform sampler3D uShellTex; uniform float uShellPx, uShellN; uniform vec4 uShellA, uShellB; varying vec3 vRest; varying vec2 vShell;
float shA = 1.0, shDL = 0.0;
void shellClip() {
  float h = vShell.x;
  if (vShell.y < 0.02) discard;
  float cell = clamp(uShellB.x * uShellPx, uShellB.y, uShellB.z), l = log2(1.0 / cell), f0 = exp2(floor(l));
  float T = mix(texture(uShellTex, vRest * f0 * 0.25).r, texture(uShellTex, vRest * f0 * 0.5 + 0.37).r, fract(l));   // 频率量化到 2 的幂、两档按小数混：缩放时花纹渐变、不滑
  float jt = texture(uShellTex, vRest * f0 * 1.37 + 0.11).r - 0.5;                                                // 每层阈值按位置抖一点：拉近时轮廓上不出一道道平行的层纹
  float thr = h * 0.92 + (1.0 - smoothstep(0.02, 0.2, vShell.y)) + jt * 0.9 / uShellN;                         // 毛长趋近 0 处壳层自己消失
  float w = max(fwidth(T) * 0.75, 0.02);
  shA = smoothstep(thr - w, thr + w, T + 0.06);
  if (shA <= 0.002) discard;
  shDL = -uShellA.x * (1.0 - h) * (1.0 - h) + uShellA.y * h;                                                       // 根暗尖亮（光量）
}`;

/**
 * 给松鼠挂壳层。sq = buildSquirrel 的返回；low = 手机档。返回 { update(camera, canvasH), setVisible(b), shells, U }（层数 8 / 12 / 24 随整只在屏上的大小） 或 null（关）
 */
export function attachShell(sq, { low = false } = {}) {
  if (!FUR_ON || !sq.sculpt) return null;
  const base = sq.mat, Pp = sq.parts, skin = sq.skin, nb0 = skin.bones.length;
  const NMAX = low ? 5 : 24;
  const U = {
    uShellN: { value: low ? 5 : 8 }, uShellLen: { value: P.len }, uShellPx: { value: 0.005 }, uShellTex: { value: clumpTexture() },
    uShellA: { value: new THREE.Vector4(P.ao, P.tip, P.droop, P.rim) },
    uShellB: { value: new THREE.Vector4(P.kpx, P.cell[0], P.cell[1], 0) },
    uShellG: { value: new THREE.Vector3(0, -1, 0) },
  };
  // [p24·加载] Material.clone 会把 userData 走一遍 JSON.stringify 深拷贝：本体材质的 userData 里挂着 uniform（含贴图），
  //   每张贴图都被序列化成 dataURL（手机 4× 降速约 0.3 秒），拷出来的 JSON 也没有任何地方读。clone 时先把 userData 摘掉，
  //   壳层材质拿一份浅拷贝（同一批 uniform 对象）。程序、uniform、画面都不变
  const ud = base.userData;
  base.userData = {};
  let mat;
  try { mat = base.clone(); } finally { base.userData = ud; }
  mat.userData = { ...ud };
  mat.alphaToCoverage = true;   // transparent 保持 false：不透明队列
  mat.onBeforeCompile = (sh, r) => {
    base.onBeforeCompile(sh, r);
    Object.assign(sh.uniforms, U);
    const must = (s, a, b) => { if (!s.includes(a)) throw new Error('squirrel shell: 找不到 ' + a.slice(0, 60)); return s.replace(a, b); };
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    vs = must(vs, '#include <common>', '#include <common>\n' + SHELL_VERT_DECL);
    vs = must(vs, '#include <skinning_vertex>', SHELL_VERT);
    fs = must(fs, '#include <common>', '#include <common>\n' + SHELL_FRAG_DECL);
    fs = must(fs, 'void main() {', 'void main() {\n  shellClip();');
    fs = must(fs, 'sc = sqFur(row, L, fm, lit);', `L += shDL; sc = sqFur(row, L, fm, lit);
  { float fr = 1.0 - max(dot(normalize(vShadeN), normalize(cameraPosition - vShadeW)), 0.0); sc = mix(sc, vec3(0.9, 0.95, 1.0), uShellA.w * vShell.x * fr * fr); }   // 逆光绒边：只外层、只掠射角`);
    fs = must(fs, '#include <opaque_fragment>', 'diffuseColor.a = shA;\n#include <opaque_fragment>');
    sh.vertexShader = vs; sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => base.customProgramCacheKey() + '|shell:1';

  const eyes = sq.eyes || [];
  const shells = [];
  const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  for (const name of low ? ['body', 'limbs'] : ['body', 'head', 'limbs']) {
    const m = Pp[name], g = m.geometry, pos = g.attributes.position, n = pos.count, A = new Float32Array(n * 4);
    const fur = g.attributes.aFur, tone = g.attributes.aTone, st = g.attributes.aSt;
    const rest = name === 'limbs' ? new Float32Array(skin.p0) : null;
    // 毛色行 = 出现最多的色阶行（不是毛色行的部件：眼、鼻、爪尖、松果……不长毛）
    const cnt = new Map(); for (let i = 0; i < n; i++) { const k = Math.round(tone.getX(i)); cnt.set(k, (cnt.get(k) || 0) + 1); }
    const row0 = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const R = rest || pos.array;
    for (let i = 0; i < n; i++) {
      let L = 1, dr = 1;
      if (Math.round(tone.getX(i)) !== row0) L = 0;
      if (fur.getX(i) === 0 && fur.getY(i) === 0) L = 0;                 // flatFur 部件：眼、鼻、爪、趾、松果
      const op = st ? st.getY(i) : 0;
      if (op > 1.5 && op < 3.5) L = 0;                                     // 睁 / 闭眼
      if (fur.getW(i) > 0.5) L = 0;                                        // 深色遮罩（鼻、眼斑深处）
      const x = R[i * 3], y = R[i * 3 + 1], z = R[i * 3 + 2];
      if (name === 'body') L *= P.body * (1 + 0.3 * fur.getZ(i));          // 胸口、肚皮的奶白长一点
      if (name === 'head') {
        let k = P.head; dr = 0;                                            // 头上不下垂（额毛垂下来会盖住眼睛）
        if (op > 3.5 && op < 4.5) k = P.ear;                               // 耳、耳簇
        for (const e of eyes) k *= sat((Math.hypot(x - e.x, y - e.y, z - e.z) - P.eye0) / P.eye1);
        k *= P.face + (1 - P.face) * sat((0.085 - z) / 0.05);              // 脸：往前越来越短
        L *= k;
      }
      if (name === 'limbs') {
        const b = skin.sk.W[i] < 0.5 ? skin.sk.B[i * 2] : skin.sk.B[i * 2 + 1];
        if (b >= nb0) { L *= 0.55 + 0.45 * Math.min(1, skin.sk.S[i] / 0.3); dr = P.tailDroop; }   // 尾巴：尾根短、0.3 起满；下垂减到 0.2（拉近时边缘不出层纹）
        else if (low || b === 4) L = 0;                                     // 松果；手机四肢不长
        else if (b === 5) L *= P.foot; else L *= P.arm;
      }
      if (y < 0.03 && name !== 'head') L *= sat(y / 0.03);                 // 贴台面的一圈渐短到 0
      A[i * 4] = L; A[i * 4 + 1] = dr;
    }
    // 沿网格邻接抹 3 遍（0 保持 0）：不留一条边内从有到无的悬崖（会露出一摞壳层的断面）
    if (g.index) {
      const I = g.index.array, adj = Array.from({ length: n }, () => []);
      for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { adj[I[t + e]].push(I[t + (e + 1) % 3]); adj[I[t + (e + 1) % 3]].push(I[t + e]); }
      for (let it = 0; it < 3; it++) {
        const t = Float32Array.from(A);
        for (let i = 0; i < n; i++) { if (t[i * 4] === 0) continue; let a = t[i * 4], c = 1; for (const j of adj[i]) { a += t[j * 4]; c++; } A[i * 4] = Math.min(t[i * 4], a / c) * 0.5 + (a / c) * 0.5; }
      }
    }
    g.setAttribute('aShell', new THREE.BufferAttribute(A, 4));
    g.setAttribute('aRest', rest ? new THREE.BufferAttribute(rest, 3) : pos);   // head / body 的 position 不变（刚体 + 形变目标）→ 直接复用
    const s = new THREE.InstancedMesh(g, mat, NMAX);
    const I4 = new THREE.Matrix4(); for (let k = 0; k < NMAX; k++) s.setMatrixAt(k, I4);
    s.count = U.uShellN.value;
    s.name = name + '-shell'; s.castShadow = false; s.receiveShadow = true; s.frustumCulled = false; s.raycast = () => {};
    s.morphTargetInfluences = m.morphTargetInfluences; s.morphTargetDictionary = m.morphTargetDictionary;
    m.add(s); shells.push(s);
  }

  const _w = new THREE.Vector3(), _s = new THREE.Vector3();
  let N = U.uShellN.value, lastFrame = -1;
  // 每次真的要画时（onBeforeRender，拿到的是正在用的相机和画布）更新：不依赖陪伴角色的动画循环（暂停 / 截图冻结时也对）
  for (const s of shells) s.onBeforeRender = (r, _sc, cam) => { const f = r.info.render.frame; if (f === lastFrame) return; lastFrame = f; update(cam, r.domElement.height); };
  /** 1 物理像素 = 多少建模单位；按整只在屏上的高度换层数档（8 / 12 / 24，带回差） */
  function update(camera, canvasH) {
      sq.root.getWorldPosition(_w); sq.root.getWorldScale(_s);
      const d = _w.distanceTo(camera.position);
      const px = 2 * d * Math.tan(camera.fov * Math.PI / 360) / canvasH / _s.x;
      U.uShellPx.value = px;
      if (low) return;
      const hPx = 0.45 / px / (canvasH / innerHeight);   // 整只高（CSS 像素）
      const want = hPx > (N >= 24 ? 280 : 320) ? 24 : hPx > (N >= 12 ? 145 : 165) ? 12 : 8;   // 拉近（> 300 像素）24 层：层间距 ~1 像素，再加阈值抖动
      if (want !== N) { N = want; U.uShellN.value = N; for (const s of shells) s.count = N; }
  }
  return { U, shells, mat, update, setVisible(b) { for (const s of shells) s.visible = b; } };
}
