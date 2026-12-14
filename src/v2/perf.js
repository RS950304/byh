// [perf] 性能线：不改画面的前提下少花电。说明、实测和验收线见 docs/m2-contract-changes/perf-spec.md。
//
// 开关：?perf=off 全关（回到原来的做法，逐项对比用）；?perf=-post,-rest… 单项关；默认全开。
//   post   后期链合并：泛光叠加 + 输出转换 + 暗角 三遍并成一遍，中间目标不再多重采样（画面 ≤ 1/255）
//   cap    高刷屏按整数分频到 60–119 帧（60 Hz 屏不变）
//   rest   歇着：没人碰、没在放、没有演出超过 REST_AFTER 秒 → 30 帧；一碰立刻回 60
//   dyn    动态分辨率：只有显卡连续跟不上时才降一档，缓过来再升回去；跟得上的机器永远不动
//   free   拿走的立件（撤销 / 清空 / 示范 / 擦掉）把只有它在用的几何放掉（原来一直留在显存里）
//   brush  刷地时草场（GrowField）只重算改动的那一块（原来每帧整格 1.6 万格）
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export const PERF_KEYS = ['post', 'bloom', 'cap', 'rest', 'dyn', 'free', 'brush'];
export function readPerf(qs) {
  const P = Object.fromEntries(PERF_KEYS.map((k) => [k, true]));
  for (const raw of (qs.get('perf') || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    if (raw === 'off') { for (const k of PERF_KEYS) P[k] = false; continue; }
    if (raw === 'on') { for (const k of PERF_KEYS) P[k] = true; continue; }
    const off = raw.startsWith('-'), k = raw.replace(/^[-+]/, '');
    if (k in P) P[k] = !off;
  }
  return P;
}

// ———————————————————————— 后期链 ————————————————————————
/**
 * 泛光：和 UnrealBloomPass 完全一样地算出泛光图（renderTargetsHorizontal[0]），但不把它叠回输入目标。
 * 原做法最后一步是把半分辨率泛光图用加色混合画回 4 倍多重采样的场景目标（整屏 ×4 采样写入 + 再解析一次）；
 * 这里留给 FinalPass 在同一个着色器里加：结果相同（解析后的场景 + 泛光），少一遍整屏混合和一次多重采样解析。
 */
export class BloomDeferred extends UnrealBloomPass {
  get texture() { return this.renderTargetsHorizontal[0].texture; }
  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    renderer.getClearColor(this._oldClearColor);
    this.oldClearAlpha = renderer.getClearAlpha();
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(this.clearColor, 0);
    if (maskActive) renderer.state.buffers.stencil.setTest(false);
    // 1 取亮部
    this.highPassUniforms.tDiffuse.value = readBuffer.texture;
    this.highPassUniforms.luminosityThreshold.value = this.threshold;
    this.fsQuad.material = this.materialHighPassFilter;
    renderer.setRenderTarget(this.renderTargetBright);
    renderer.clear();
    this.fsQuad.render(renderer);
    // 2 逐级模糊
    let input = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const m = this.separableBlurMaterials[i];
      this.fsQuad.material = m;
      m.uniforms.colorTexture.value = input.texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
      renderer.setRenderTarget(this.renderTargetsHorizontal[i]);
      renderer.clear();
      this.fsQuad.render(renderer);
      m.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
      renderer.setRenderTarget(this.renderTargetsVertical[i]);
      renderer.clear();
      this.fsQuad.render(renderer);
      input = this.renderTargetsVertical[i];
    }
    // 3 合成各级 → renderTargetsHorizontal[0]（到此为止；叠加在 FinalPass）
    this.fsQuad.material = this.compositeMaterial;
    this.compositeMaterial.uniforms.bloomStrength.value = this.strength;
    this.compositeMaterial.uniforms.bloomRadius.value = this.radius;
    this.compositeMaterial.uniforms.bloomTintColors.value = this.bloomTintColors;
    renderer.setRenderTarget(this.renderTargetsHorizontal[0]);
    renderer.clear();
    this.fsQuad.render(renderer);
    if (maskActive) renderer.state.buffers.stencil.setTest(true);
    renderer.setClearColor(this._oldClearColor, this.oldClearAlpha);
    renderer.autoClear = oldAutoClear;
  }
}

/**
 * 最后一遍（直接画到屏幕）：场景（线性，半浮点）+ 泛光（加色混合的同一个式子：rgb × a）→ sRGB 转换（three 的 sRGBTransferOETF 原式）→ 暗角。
 * 等于原来的「泛光叠加 → OutputPass → 调色片」三遍；渲染器是 NoToneMapping，OutputPass 只做色彩空间转换。
 */
export class FinalPass extends Pass {
  constructor(bloom) {
    super();
    this.needsSwap = false;
    this.bloom = bloom;
    this.uniforms = { tDiffuse: { value: null }, tBloom: { value: null }, uBloom: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } };
    this.material = new THREE.ShaderMaterial({
      name: 'perf-final', uniforms: this.uniforms, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tDiffuse; uniform sampler2D tBloom; uniform float uBloom; uniform vec2 uRes; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          if (uBloom > 0.5) { vec4 b = texture2D(tBloom, vUv); c += b.rgb * b.a; }
          c = mix(pow(c, vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
          vec2 d = vUv - 0.5; d.x *= uRes.x / uRes.y;
          c *= mix(0.86, 1.0, smoothstep(1.05, 0.35, length(d)));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }
  render(renderer, writeBuffer, readBuffer) {
    const on = !!(this.bloom && this.bloom.enabled);
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tBloom.value = on ? this.bloom.texture : null;
    this.uniforms.uBloom.value = on ? 1 : 0;
    renderer.setRenderTarget(null);
    this.fsQuad.render(renderer);
  }
  dispose() { this.material.dispose(); this.fsQuad.dispose(); }
}

// ———————————————————————— 帧节奏 / 分辨率 ————————————————————————
export const REST_AFTER = 30;      // 秒：没人碰、没在放、没演出这么久之后歇着
export const REST_BLUR = 4;        // 秒：窗口失去焦点后（同样要没在放、没演出）
export const REST_DIV = 2;         // 歇着时每 2 个节拍画一帧（60 → 30）
const DYN_STEPS = [1, 0.85, 0.72, 0.6];   // 相对原像素比；最低 0.6
const DYN_GRACE = 15000;           // 毫秒
const GPU_BUDGET = 0.81;           // 占一帧时长的比例：60 帧 = 13.5 毫秒（留 3 毫秒给合成器）
const GPU_UP = 0.45;               // 降过档之后，这一档的 GPU 时间低于一帧的 45% 才试着升回去（升一档像素 ×1.38–1.44）

/**
 * 帧节奏管家。
 *   wrap(frame)        给 renderer.setAnimationLoop 用：决定这一拍画不画
 *   poke(why)          有动静（输入、总线事件）
 *   busy = () => 原因 | false  壳告诉它「现在有东西在动」（在放 / 在拧 / 在演 / 手上拿着东西）；有原因就满帧。
 *                      原因 'cue' = 场景自己偶尔的小动作：只在它为真时满帧，不把「没人碰」的计时清零
 *   onScale(k)         动态分辨率换档：壳按 k × 原像素比重设渲染器和后期链
 */
export function createPacer({ renderer, perf, busy, onScale, capture = false }) {
  const gl = renderer.getContext();
  const st = {
    hz: 60, div: 1, resting: false, scale: 1, step: 0, lastPoke: performance.now(), blurAt: 0,
    frames: 0, skipped: 0, gpuMs: null, slow: 0, fast: 0, lastChange: 0, drops: 0, upWait: 15000, log: [],
  };
  // —— 刷新率：取 rAF 间隔的中位数（每 2 秒重估一次，换显示器 / 省电模式会变） ——
  let lastTs = 0, beat = 0; const gaps = [];
  function estimate(ts) {
    if (lastTs) { const d = ts - lastTs; if (d > 2 && d < 50) gaps.push(d); }
    lastTs = ts;
    if (gaps.length >= 90) {
      gaps.sort((a, b) => a - b);
      const hz = 1000 / gaps[gaps.length >> 2];        // 下四分位：掉帧只会让间隔变长
      st.hz = Math.round(hz); gaps.length = 0;
      st.div = perf.cap ? Math.max(1, Math.floor((hz + 3) / 60)) : 1;   // 120 → 2、144 → 2（72）、165 → 2、240 → 4；60 / 75 / 90 → 1
    }
  }
  // —— GPU 计时（有扩展才有；没有就用帧间隔判断） ——
  const ext = perf.dyn && !capture ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  let q = null, qPending = null, qEvery = 0;
  function gpuBegin() { if (!ext || qPending || (qEvery++ % 6)) return; q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
  function gpuEnd() { if (!q) return; gl.endQuery(ext.TIME_ELAPSED_EXT); qPending = q; q = null; }
  function gpuPoll() {
    if (!qPending) return;
    if (!gl.getQueryParameter(qPending, gl.QUERY_RESULT_AVAILABLE)) return;
    const ok = !gl.getParameter(ext.GPU_DISJOINT_EXT), ns = gl.getQueryParameter(qPending, gl.QUERY_RESULT);
    gl.deleteQuery(qPending); qPending = null;
    if (ok) { const ms = ns / 1e6; st.gpuMs = st.gpuMs == null ? ms : st.gpuMs + (ms - st.gpuMs) * 0.25; }
  }
  // —— 动态分辨率 ——
  let lastRun = 0, cpuMs = 0, pendingScale = null;
  const born = performance.now();
  function setStep(n, why, now) {
    n = Math.max(0, Math.min(DYN_STEPS.length - 1, n));
    if (n === st.step) return;
    st.log.push({ t: Math.round(now), from: DYN_STEPS[st.step], to: DYN_STEPS[n], why, gpuMs: st.gpuMs && +st.gpuMs.toFixed(1) });
    if (st.log.length > 40) st.log.shift();
    if (n > st.step) { st.drops++; st.upWait = Math.min(240000, st.upWait * 2); }
    st.step = n; st.scale = DYN_STEPS[n]; st.lastChange = now; st.slow = st.fast = 0; st.gpuMs = null;
    pendingScale = st.scale;                           // 下一帧开画之前再换（这一帧已经画完，现在改画布尺寸会把它清掉）
  }
  function govern(now, gap) {
    if (!perf.dyn || capture || now - st.lastChange < 2500 || now - born < DYN_GRACE) return;   // 刚打开的头十几秒不判（后台还在编译、上传）
    const target = 1000 / (st.hz / st.div);
    let over, under;
    const g = st.fakeGpuMs != null ? st.fakeGpuMs : st.gpuMs;   // fakeGpuMs：自测用（假装显卡慢 / 快）
    if (g != null) { over = g > target * GPU_BUDGET; under = g < target * GPU_UP; }
    else { over = gap > target * 1.45 && cpuMs < target * 0.6 && gap < 250; under = false; }   // 没有计时扩展：帧间隔明显超了、又不是脚本自己慢
    st.slow = over ? st.slow + 1 : Math.max(0, st.slow - 2);
    st.fast = under ? st.fast + 1 : 0;
    const fpsNow = st.hz / st.div;
    if (st.slow > fpsNow * 3) setStep(st.step + 1, g != null ? 'gpu' : 'gap', now);         // 连续约 3 秒跟不上
    else if (st.step > 0 && now - st.lastChange > st.upWait && (g != null ? st.fast > fpsNow * 4 : st.slow === 0)) setStep(st.step - 1, 'recover', now);
  }
  // —— 歇着 ——
  function poke(e) { st.lastPoke = performance.now(); st.lastWhy = e && e.type ? e.type : (typeof e === 'string' ? e : 'poke'); }
  if (perf.rest && !capture) {
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'touchstart', 'touchmove']) addEventListener(ev, poke, { passive: true, capture: true });
    addEventListener('blur', () => { st.blurAt = performance.now(); });
    addEventListener('focus', () => { st.blurAt = 0; poke('focus'); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { poke('visible'); lastTs = 0; gaps.length = 0; st.slow = 0; } });
  }
  function shouldRest(now) {
    if (!perf.rest || capture) return false;
    const b = busy();
    if (b) { if (b !== 'cue') { st.lastPoke = now; st.lastWhy = 'busy:' + b; } return false; }   // 'cue' = 场景自己偶尔动一下：演的时候满帧，演完接着歇
    if (now - st.lastPoke > REST_AFTER * 1000) return true;
    return st.blurAt > 0 && now - st.blurAt > REST_BLUR * 1000 && now - st.lastPoke > REST_BLUR * 1000;
  }
  return {
    state: st, poke,
    wrap(frame) {
      return (ts) => {
        const now = performance.now();
        estimate(ts ?? now);
        gpuPoll();
        st.resting = shouldRest(now);
        const div = st.div * (st.resting ? REST_DIV : 1);
        if (++beat % div) { st.skipped++; return; }
        const gap = lastRun ? now - lastRun : 0; lastRun = now;
        if (pendingScale != null) { onScale(pendingScale); pendingScale = null; }
        gpuBegin();
        try { frame(ts); } finally { gpuEnd(); }       // 帧里抛错也要把计时查询关上（否则下一次 beginQuery 报错）
        cpuMs = performance.now() - now;
        st.frames++;
        if (gap && !st.resting && !document.hidden) govern(now, gap);
      };
    },
  };
}

// ———————————————————————— 立件拿走后释放几何 ————————————————————————
/**
 * root 已经从场景里拿掉：把只有它在用的几何 dispose（显存里的顶点缓冲、VAO 才会真的放掉；three 不会自己放）。
 * 还在场景里的对象用着的几何、或者和它们共用任何一个顶点属性的几何，都不动（lab/props 里同种立件共用几何 / 共用属性）。
 * 材质不 dispose：three 按材质的 dispose 计数回收着色器程序，放掉就要重编（D3D 上以秒计）。
 */
export function releaseGroup(root, scene) {
  const mine = new Set();
  root.traverse((o) => { if (o.geometry) mine.add(o.geometry); });
  if (!mine.size) return 0;
  const keepG = new Set(), keepA = new Set();
  scene.traverse((o) => {
    const g = o.geometry;
    if (!g || keepG.has(g)) return;
    keepG.add(g);
    if (g.index) keepA.add(g.index);
    for (const k in g.attributes) { const a = g.attributes[k]; keepA.add(a); if (a.data) keepA.add(a.data); }
  });
  let n = 0;
  for (const g of mine) {
    if (keepG.has(g)) continue;
    let shared = !!(g.index && keepA.has(g.index));
    for (const k in g.attributes) { const a = g.attributes[k]; if (keepA.has(a) || (a.data && keepA.has(a.data))) { shared = true; break; } }
    if (shared) continue;
    g.dispose(); n++;
  }
  root.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
  return n;
}

// ———————————————————————— 自测用：原来的后期链 ————————————————————————
/**
 * 原样重建「RenderPass → UnrealBloomPass → OutputPass → 调色片」四遍链（= ?perf=off 时 main.js 建的那条；调色片着色器与 main.js 里的逐字相同）。
 * 只给 src/v2/shots/perf/pixel-ab.mjs 用：同一页、同一帧状态下两条链各画一遍，逐像素比。
 */
export async function legacyChain(renderer, scene, camera, { samples = 4, half = true, bloomOn = true } = {}) {
  const [{ EffectComposer }, { RenderPass }, { OutputPass }, { ShaderPass }] = await Promise.all([
    import('three/examples/jsm/postprocessing/EffectComposer.js'), import('three/examples/jsm/postprocessing/RenderPass.js'),
    import('three/examples/jsm/postprocessing/OutputPass.js'), import('three/examples/jsm/postprocessing/ShaderPass.js')]);
  const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, samples });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.55, 1.02);
  composer.addPass(bloom);
  bloom.enabled = bloomOn;
  composer.addPass(new OutputPass());
  const grade = new ShaderPass({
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
  composer.addPass(grade);
  return { composer, rt, dispose() { rt.dispose(); composer.dispose(); bloom.dispose(); } };
}
