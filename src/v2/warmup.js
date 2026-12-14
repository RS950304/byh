// 着色器编译调度（P2 启动线）。见 docs/m2-contract-changes/startup.md。
//
// 问题：冷启动要编约 74 个程序，以前全部在第一帧之前一次编完（compileAsync 等最慢的那个），D3D 上 20 秒以上，期间只有空画布。
// 做法：
//   1 首帧要用的（场景里此刻真要画的东西）：一次全部发出去（KHR_parallel_shader_compile 并行编），按「已就绪程序数 / 总数」报进度，
//     全部就绪后才开画。主线程这期间空着（加载屏的动画照常走）。
//   2 首帧用不着的（还没放进盒子的立件种类、拖动时的虚影、没在演的贴花层……）：揭开之后，空闲时一批一批发出去，后台编。
//     「门控」对象（userData.deferCompile）在它的程序就绪之前不画（layers 关掉），就绪后放开：第一次出现不会卡一下。
//     不门控的（预热件、虚影）没编好之前就被用到，three 会同步等它剩下的那点时间（只可能发生在揭开后的头一两秒）。
// 确定性：只改「什么时候编」，不改「编什么」——程序的缓存键、个数两次打开完全一样（boot-probe 校验）。
import * as THREE from 'three';

const PENDING_LAYER = 31;                              // 门控层：主相机、阴影相机都不开这一层

/**
 * [p21·加载] 边建边编：以前要等整个场景建完（电脑约 4 秒、手机 4× 降速约 16 秒的同步 JS）才一次发出全部着色器，
 * GPU 进程的编译线程在建场景那段时间一直闲着。这里在建场景的几个节点上，把「场景里已经建好、还没发过」的材质先发出去并行编，
 * 编译和后面的 JS 叠在一起跑；首帧那一批（firstFrame）照旧全量过一遍，已经发过的程序直接命中缓存。
 * 只改「什么时候发」：参数和首帧时一样（对着一张渲染目标编 → 输出色彩空间 = 线性，同后期 rt；灯光、阴影开关在建场景之前就定了），
 * 发早了参数后来又变的材质 three 会换一份程序（白编一份）——p21-load 的 load-probe 记 nLinks 对比程序数验证没有白编。
 * 没有 KHR_parallel_shader_compile 时什么也不做（发出去也只会让后面的同步调用排队等它）。
 */
export function createEarlyCompile(renderer, camera) {
  const ok = !!renderer.extensions.get('KHR_parallel_shader_compile');
  const issued = new WeakSet();
  let target = null;
  return function early(scene) {
    if (!ok) return 0;
    // 材质全都发过的对象，临时摘掉材质（three 的 compile 对每个网格都重算参数、拼缓存键，整场景过一遍电脑上约 0.2 秒；同 firstFrame 的做法，不挪场景树）
    const held = [];
    scene.traverse((o) => { if (o.material && [].concat(o.material).every((m) => !m || issued.has(m))) { held.push([o, o.material]); o.material = null; } });
    target = target || new THREE.WebGLRenderTarget(1, 1);
    const prev = renderer.getRenderTarget();
    let mats;
    try { renderer.setRenderTarget(target); mats = renderer.compile(scene, camera, scene); }
    finally { renderer.setRenderTarget(prev); for (const [o, m] of held) o.material = m; }
    for (const m of mats) issued.add(m);
    if (mats.size && typeof window !== 'undefined' && window.__boot && window.__boot.marks && window.__boot.marks.shader1 == null) window.__boot.marks.shader1 = Math.round(performance.now());   // [p24·加载] 测速浮层：第一批着色器发出的时刻
    return mats.size;
  };
}

export function createWarmup({ renderer, scene, camera, rt }) {
  const P = renderer.properties;
  const prog = (m) => (P.get(m) || {}).currentProgram || null;
  const hasParallel = !!renderer.extensions.get('KHR_parallel_shader_compile');

  /** 对着后期的 rt 编：程序参数里的输出色彩空间取决于当前渲染目标，对着屏幕编出来的是另一份程序（与原 precompile 同理） */
  function issue(root) {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    let mats;
    try { mats = renderer.compile(root, camera, scene); } finally { renderer.setRenderTarget(prev); }
    return [...mats];
  }
  /** 这些材质用到的程序（去重） */
  const programsOf = (mats) => { const s = new Set(); for (const m of mats) { const p = prog(m); if (p) s.add(p); } return [...s]; };
  const readyCount = (ps) => ps.reduce((n, p) => n + (p.isReady() ? 1 : 0), 0);
  /**
   * 程序第一次被用时，three 还要查一遍日志、取全部 uniform / attribute 的位置（onFirstUse，几十次同步往返，一个程序几到几十毫秒）。
   * 程序就绪后、它被用到之前，在空闲时把这一步先做掉。
   */
  const touched = new WeakSet();
  function touch(p) { if (touched.has(p)) return; touched.add(p); p.getUniforms(); p.getAttributes(); }

  /**
   * 阴影深度材质（月光阴影图那一遍用的），照 three WebGLShadowMap.getDepthMaterial 的选法和设置：有 customDepthMaterial 用它，
   * 没有就用默认的 RGBA 打包深度材质（贴图 + alphaTest 的另起一份）。把真对象的材质临时换成它编一次 → 参数（实例化、灯光、
   * 渲染目标）和真画阴影时一致，程序缓存键相同。以前这些都在第一帧里同步编。
   */
  const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
  const depthBase = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  const depthVariants = new Map();                     // 原材质 → 它的深度变体（同 three 的 _materialCache，只用来编）
  function depthMaterialFor(object, material) {
    let r = object.customDepthMaterial;
    if (!r) {
      r = depthBase;
      if ((material.displacementMap && material.displacementScale !== 0) || ((material.alphaMap || material.map) && material.alphaTest > 0)) {
        r = depthVariants.get(material) || depthBase.clone(); depthVariants.set(material, r);
      }
    }
    r.visible = material.visible; r.wireframe = material.wireframe;
    r.side = material.shadowSide !== null ? material.shadowSide : SHADOW_SIDE[material.side];
    r.alphaMap = material.alphaMap; r.alphaTest = material.alphaTest; r.map = material.map;
    r.clipShadows = material.clipShadows; r.clippingPlanes = material.clippingPlanes; r.clipIntersection = material.clipIntersection;
    r.displacementMap = material.displacementMap; r.displacementScale = material.displacementScale; r.displacementBias = material.displacementBias;
    r.wireframeLinewidth = material.wireframeLinewidth; r.linewidth = material.linewidth;
    return r;
  }
  function issueShadows(root, skip) {
    const out = [];
    if (!renderer.shadowMap.enabled) return out;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);                      // 阴影图也是渲染目标：输出色彩空间 = 线性，和 rt 一样
    try {
      root.traverseVisible((o) => {
        if (skip.has(o) || !o.castShadow || !(o.isMesh || o.isPoints || o.isLine) || !o.layers.test(camera.layers)) return;
        const mats = [].concat(o.material || []).filter((m) => m && m.visible);
        const own = o.material;
        for (const m of mats) {
          const dm = depthMaterialFor(o, m);
          o.material = dm;
          try { renderer.compile(o, camera, scene); out.push(dm); } finally { o.material = own; }
        }
      });
    } finally { renderer.setRenderTarget(prev); }
    return out;
  }
  /**
   * 后期链各遍的材质（泛光、输出、调色……）：全屏片单独当场景编（没有灯光，同 FullScreenQuad 真画时）；
   * 最后一遍画到屏幕（目标 null），其余画到中间目标。OutputPass 第一次画时才按渲染器设置改 defines，这里先替它设好。
   */
  function issuePasses(composer) {
    const out = [];
    if (!composer) return out;
    const passes = composer.passes.filter((p) => p.enabled);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const prev = renderer.getRenderTarget();
    try {
      passes.forEach((pass, i) => {
        if ('_outputColorSpace' in pass && pass.material) {   // OutputPass（r170 没有 isOutputPass 标记）：照它 render 第一次会做的
          pass._outputColorSpace = renderer.outputColorSpace; pass._toneMapping = renderer.toneMapping;
          const d = pass.material.defines = {};
          if (THREE.ColorManagement.getTransfer(renderer.outputColorSpace) === THREE.SRGBTransfer) d.SRGB_TRANSFER = '';
          pass.material.needsUpdate = true;
        }
        const mats = new Set();
        for (const v of Object.values(pass)) for (const m of [].concat(v)) if (m && m.isMaterial) mats.add(m);
        renderer.setRenderTarget(i === passes.length - 1 ? null : rt);
        for (const m of mats) { quad.material = m; renderer.compile(quad, cam); out.push(m); }
      });
    } finally { renderer.setRenderTarget(prev); }
    return out;
  }

  /**
   * 首帧编译：整个场景（不含 exclude 里的门控对象）+ 阴影深度材质 + 后期链，全部发出，等全部就绪；onProgress(done, total) 按真实计数报。
   * 没有并行扩展的浏览器（three 的 isReady() 这时一律返回 true）：逐个强制链接（查 LINK_STATUS 会同步等它编完），
   * 每编一段让出主线程，进度照样按个数走；总时间和以前一次编完一样。
   */
  function firstFrame(onProgress, exclude = [], composer = null) {
    // 门控对象临时摘掉材质（不从场景里拿出来：拿出来再放回去会改变子节点顺序）
    const held = [], skip = new Set();
    for (const r of exclude) r.traverse((o) => { skip.add(o); if (o.material) { held.push([o, o.material]); o.material = null; } });
    let ps;
    try { ps = programsOf(issue(scene)); } finally { for (const [o, m] of held) o.material = m; }
    ps = [...new Set([...ps, ...programsOf(issueShadows(scene, skip)), ...programsOf(issuePasses(composer))])];
    // 等编译的这段时间主线程是空的：顺手把场景里的贴图先传上 GPU（以前在第一帧里同步传）。一次一张，每张之后让出主线程
    const texs = new Set();
    const addTex = (v) => { for (const t of [].concat(v)) if (t && t.isTexture && !t.isRenderTargetTexture && !t.isVideoTexture) texs.add(t); };
    scene.traverse((o) => {
      if (skip.has(o)) return;
      for (const m of [].concat(o.material || [])) {
        if (!m) continue;
        for (const v of Object.values(m)) addTex(v);
        if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u) addTex(u.value);
      }
    });
    const texList = [...texs];
    const gl = renderer.getContext();
    return new Promise((res) => {
      let last = -1, k = 0;
      const tick = () => {
        if (texList.length) { const t = texList.pop(); if (t.image || t.isDataTexture) { try { renderer.initTexture(t); } catch (e) { /* 贴图还没下载完等：第一帧再传 */ } } }
        if (hasParallel) { const t0 = performance.now(); for (const p of ps) { if (performance.now() - t0 > 12) break; if (!touched.has(p) && p.isReady()) touch(p); } }
        let done;
        if (hasParallel) done = readyCount(ps);
        else {
          const t0 = performance.now();
          while (k < ps.length && performance.now() - t0 < 40) { gl.getProgramParameter(ps[k].program, gl.LINK_STATUS); k++; }
          done = k;
        }
        if (done !== last) { last = done; onProgress && onProgress(done, ps.length); }
        if (done >= ps.length && !texList.length && ps.every((p) => touched.has(p) || !hasParallel)) res(ps.length); else setTimeout(tick, hasParallel ? 16 : 0);
      };
      tick();
    });
  }

  // —— 后台 ——
  const jobs = [];                                     // { name, root, gate, programs, issued, done, t0, onReady }
  let started = false, idleH = 0;
  /**
   * 排一件后台编译：root = 要编的对象（可以不在场景里，参数照样取场景的灯光），或返回它的函数（建对象本身也有主线程开销的，
   *   放到发出编译的那个空闲时段里再建）；
   * gate = true：root 在程序就绪之前不画（layers 关掉），就绪后恢复。
   */
  function later(name, root, { gate = false, onReady = null } = {}) {
    const job = { name, root, gate, programs: null, issued: false, done: false, t0: 0, ms: 0, onReady, masks: null };
    if (gate) {                                        // 门控对象必须现成（不是函数）：此刻就要关掉它
      job.masks = [];
      root.traverse((o) => { job.masks.push([o, o.layers.mask]); o.layers.set(PENDING_LAYER); });
    }
    jobs.push(job);
    if (started) pump();
    return job;
  }
  function release(job) {
    if (job.masks) for (const [o, m] of job.masks) o.layers.mask = m;
    if (job.masks && job.root && job.root.userData && job.root.userData.onUngate) job.root.userData.onUngate();   // [p21·加载] 放开门控时告诉它（贴花层借此淡入）
    if (job.masks && job.root && job.root.userData && job.root.userData.onUngate && window.__boot && window.__boot.marks && window.__boot.marks.fxUngate == null) window.__boot.marks.fxUngate = Math.round(performance.now());   // [p24·加载] 测速浮层：贴花层放开的时刻
    job.masks = null;
  }
  /** 揭开之后调用：一次只发一件（发出去的主线程代价是拼着色器字符串，几毫秒），发完一件等下一个空闲 */
  function start() {
    started = true;
    pump();
  }
  const idle = window.requestIdleCallback ? (f) => window.requestIdleCallback(f, { timeout: 300 }) : (f) => setTimeout(f, 50);
  function pump() {
    if (idleH) return;
    idleH = 1;
    idle(() => {
      idleH = 0;
      const job = jobs.find((j) => !j.issued);
      if (!job) return;
      job.issued = true; job.t0 = performance.now();
      if (typeof job.root === 'function') job.root = job.root();
      job.programs = programsOf([...issue(job.root), ...issueShadows(job.root, new Set())]);   // 连阴影深度材质一起（预热件真画那一帧不再现编）
      if (!hasParallel) { job.done = true; job.ms = performance.now() - job.t0; release(job); job.onReady && job.onReady(); }
      if (jobs.some((j) => !j.issued)) pump();
    });
  }
  /** 每帧调：查后台程序就绪（不阻塞的查询），就绪的放开门控 */
  function update() {
    for (const job of jobs) {
      if (!job.issued || job.done) continue;
      if (job.programs.every((p) => p.isReady())) {
        job.done = true; job.ms = Math.round(performance.now() - job.t0);
        idle(() => {                                   // 先做掉 three 的「第一次用」那一步，再放开门控 / 交回
          for (const p of job.programs) touch(p);
          release(job);
          if (job.onReady) job.onReady();
        });
      }
    }
  }
  /**
   * 后台还没编完时，场景里新出现的对象（例如揭开后一秒就放下的一件立件，它那一种的预热件还在排队）：
   * 它的程序如果还没就绪，就先不画（门控），就绪后出现——晚一点出现，而不是整页卡住等它编完。程序都已就绪则什么也不做。
   */
  function guard(root) {
    if (!hasParallel || !started || idleNow()) return false;
    const ps = programsOf([...issue(root), ...issueShadows(root, new Set())]);
    if (ps.every((p) => p.isReady())) return false;
    const job = { name: 'guard:' + (root.name || root.userData.type || ''), root, gate: true, programs: ps, issued: true, done: false, t0: performance.now(), ms: 0, onReady: null, masks: [] };
    root.traverse((o) => { job.masks.push([o, o.layers.mask]); o.layers.set(PENDING_LAYER); });
    jobs.push(job);
    return true;
  }
  const stats = () => jobs.map((j) => ({ name: j.name, gate: j.gate, issued: j.issued, done: j.done, programs: j.programs ? j.programs.length : null, ms: j.ms }));
  const idleNow = () => jobs.every((j) => j.done);
  return { firstFrame, later, guard, start, update, stats, idle: idleNow, hasParallel, PENDING_LAYER };
}
