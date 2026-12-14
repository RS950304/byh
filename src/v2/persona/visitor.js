// [persona·visit 12-07] 小镇居民来串门：一首放完，罩里的雪往盒子旁边聚，聚成这只盒子像的那位小镇居民——
//   一只「陶瓷小摆件」站在桌上（背景摄影棚的真地面上，有影子，转视角时一起转），手里那张小签「这只盒子像你」由 ui.js 贴在它头上。
//   点它 = 打开人格卡；它一直站着，直到你再改盒子（改了就不一定还是它了）才化成雪散掉。
//
//   立绘 = public/ui/persona/<code>.webp（600×800 透明底的陶瓷摆件），扫一遍透明度裁到实体外框，脚底对齐地面。
//   朝向：只绕竖轴对着相机（站在地上的纸片人，俯仰时脚不离地）。位置：盒子坐标里按当前机位挑——电脑放盒子左边的桌上，
//   挑不出（手机竖屏两边没地方）就放到盒子左前方、往前站一点。
//   只用 MeshBasicMaterial（贴图 + 透明）：和放置虚影同一类程序。粒子借 fx 的池（soft 雪团、glow 金粉），不新增绘制。

const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const backOut = (u) => { const s = 1.7; u = Math.min(1, Math.max(0, u)) - 1; return 1 + u * u * ((s + 1) * u + s); };

/** 立绘实体外框（0..1，y 向下），按透明度 > 8 */
function alphaBox(img) {
  const w = 150, h = Math.round(150 * img.height / img.width);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 <= x0 || y1 <= y0) return { x0: 0, x1: 1, y0: 0, y1: 1 };
  return { x0: x0 / w, x1: (x1 + 1) / w, y0: y0 / h, y1: (y1 + 1) / h };
}
/**
 * [p17] 接触阴影（第八轮美术：小人「脚下补与主景同向的接触阴影」，原来那片又大又淡，站在桌上像浮着）。
 * 照底座在桌面上的那套（look.js：底座半径以内全暗、贴边一道很窄的实影、外面一圈很宽的柔影）按摆件底座的大小缩：
 *   贴图半宽 = SH_SPAN × 底座半径 a；r < a 全暗（被底座挡着，看不见），r > a：0.85·e^(−dd / 0.18a) + 0.3·e^(−dd / 0.6a)
 */
const SH_SPAN = 2.6;
function shadowTex(THREE) {
  const S = 128, c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const r = Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) / (S / 2) * SH_SPAN, dd = Math.max(0, r - 1);   // r 以底座半径为单位
    const a = Math.min(0.85, 0.85 * Math.exp(-dd / 0.18) + 0.3 * Math.exp(-dd / 0.6)) * (1 - Math.max(0, (r - SH_SPAN * 0.85) / (SH_SPAN * 0.15)));
    d[(y * S + x) * 4 + 3] = Math.round(Math.max(0, a) * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** [p17] 立绘最下面 6% 那几行的实体宽度 / 外框宽度 = 底座占卡片宽的比例（底座是圆的，它的直径） */
function baseFrac(img, box) {
  const w = 150, h = Math.round(150 * img.height / img.width);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const yb = Math.floor(box.y1 * h) - 1, ya = Math.max(0, Math.floor((box.y1 - 0.06 * (box.y1 - box.y0)) * h));
  let x0 = w, x1 = 0;
  for (let y = ya; y <= yb; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
  return x1 > x0 ? Math.min(1, (x1 + 1 - x0) / w / (box.x1 - box.x0)) : 0.7;
}

/**
 * @param o.THREE / o.caseRig / o.camera   o.url(code) 立绘地址
 * @param o.view()     { cam: { az } }（盒子坐标的机位，main 的 ctx.view）
 * @param o.floorY     地面高度（盒子坐标）   o.BR 底座外半径   o.domeH 罩高
 * @param o.particles() fx 粒子池（soft / glow），可为 null
 * @param o.rects()    () => 界面面板的屏幕占位 [{ x0, x1, top }]（CSS 像素；摆件不站到它们后面），可为 null
 */
export function createVisitor(o) {
  const { THREE, caseRig, camera } = o;
  const root = new THREE.Group(); root.name = 'pz-visitor'; root.visible = false;
  root.userData.deferCompile = true;                   // 首帧不编它（一首放完才会来）：揭开后后台编（warmup 的门控）
  caseRig.add(root);
  const geo = new THREE.PlaneGeometry(1, 1); geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.05, depthWrite: true, side: THREE.DoubleSide, toneMapped: false, color: new THREE.Color(0.93, 0.92, 0.95) });
  const fig = new THREE.Mesh(geo, mat); fig.name = 'pz-visitor-fig'; fig.renderOrder = 2;
  const shGeo = new THREE.PlaneGeometry(1, 1); shGeo.rotateX(-Math.PI / 2);
  const shMat = new THREE.MeshBasicMaterial({ map: shadowTex(THREE), transparent: true, depthWrite: false, toneMapped: false, opacity: 0 });
  const shadow = new THREE.Mesh(shGeo, shMat); shadow.name = 'pz-visitor-shadow'; shadow.position.y = 0.02; shadow.renderOrder = -5;
  const yawG = new THREE.Group(); yawG.add(fig, shadow);             // [p17] 脚下那一小圈接触暗部跟着朝相机转：画里的圆底座往纸片后面伸，它的中心也在纸片后面
  root.add(yawG);
  // [p17] 投影轮廓影子（纸片人的平面投影阴影）：同一张立绘、同一份 UV 裁切的透明度，染黑，平铺在桌面上——
  //   从纸片底边（脚底那条线）开始，沿主光的反方向拉出去（长 = 人高 × SH_LEN），是纸片沿光线压到桌面上的平行四边形。
  //   方向固定在盒子坐标里（和 look.js 台面上底座阴影的 uKeyDir 同一个方向），不跟镜头转；纸片转向镜头时只有底边跟着转。
  //   越远越淡、越虚：叠 SH_LAYERS 层，长度和宽度一层比一层大一点，每层很淡 → 脚边几层叠在一起最实，远端只剩最长那层、边也散开。
  //   材质和纸片身上那份同一类（贴图 + alphaTest + 透明 + 双面 + 不调色，只是颜色黑）：同一个着色器程序，不新增编译。
  const KEY_DIR = new THREE.Vector3(-0.6, 0, -0.8).normalize();     // = look.js uKeyDir（台面上底座阴影往这边偏）
  const SH_LAYERS = 4, SH_LEN = [0.6, 0.66, 0.72, 0.8], SH_WID = [1, 1.03, 1.07, 1.12], SH_OP = 0.3;
  const castMat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.05, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, color: 0x000000, opacity: 0 });
  const cast = Array.from({ length: SH_LAYERS }, (_, i) => {
    const g = new THREE.PlaneGeometry(1, 1);                          // 顶点 0 左上、1 右上、2 左下、3 右下（和纸片同一顺序，UV 同一份裁切）
    for (let k = 0; k < 4; k++) g.attributes.normal.setXYZ(k, 0, 1, 0);
    const m = new THREE.Mesh(g, castMat); m.name = 'pz-visitor-cast'; m.renderOrder = -4; m.frustumCulled = false;
    root.add(m);
    return m;
  });
  function castUpdate(ww, hh, op) {
    const yaw = yawG.rotation.y, rx = Math.cos(yaw), rz = -Math.sin(yaw);   // 纸片的横轴（盒子坐标）
    for (let i = 0; i < SH_LAYERS; i++) {
      const P = cast[i].geometry.attributes.position, hw = 0.5 * ww * SH_WID[i], L = hh * SH_LEN[i], y = 0.015 + 0.002 * i;
      P.setXYZ(2, -rx * hw, y, -rz * hw); P.setXYZ(3, rx * hw, y, rz * hw);
      P.setXYZ(0, -rx * hw + KEY_DIR.x * L, y, -rz * hw + KEY_DIR.z * L); P.setXYZ(1, rx * hw + KEY_DIR.x * L, y, rz * hw + KEY_DIR.z * L);
      P.needsUpdate = true;
    }
    castMat.opacity = SH_OP * op;
  }

  const H = o.figH || Math.max(4, (o.domeH || 14) * 0.42);   // 摆件高（世界单位）：罩高的四成
  let code = null, tex = null, box = null, w = 1, baseF = 0.7;
  let phase = 'off', t = 0, onShown = null, t0 = 0;           // 'off' | 'in' | 'idle' | 'out'
  let framed = false;                                          // 为了它让镜头退开过（走的时候再缓回去）
  const texCache = new Map();
  function loadTex(c) {
    if (!texCache.has(c)) texCache.set(c, new Promise((res) => {
      new THREE.TextureLoader().load(o.url(c), (tx) => { tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; const bx = alphaBox(tx.image); res({ tx, box: bx, base: baseFrac(tx.image, bx) }); }, undefined, () => res(null));
    }));
    return texCache.get(c);
  }

  // —— 站哪儿：盒子坐标里，按当前机位方位 a 挑；投影进屏幕（留边、躲开下面的界面）才要 ——
  const _v = new THREE.Vector3(), _c = new THREE.Vector3();
  function screenOf(x, y, z) { _v.set(x, y, z); caseRig.localToWorld(_v); _v.project(camera); return { x: (_v.x + 1) / 2 * innerWidth, y: (1 - _v.y) / 2 * innerHeight, z: _v.z }; }
  function fits(p, k) {
    const hh = H * k, ww = hh * w;
    const pts = [screenOf(p.x, o.floorY, p.z), screenOf(p.x, o.floorY + hh, p.z)];
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    const half = Math.abs(screenOf(p.x + ww / 2, o.floorY + hh / 2, p.z).x - screenOf(p.x - ww / 2, o.floorY + hh / 2, p.z).x) / 2 || 30;
    const x0 = Math.min(...xs) - half, x1 = Math.max(...xs) + half, y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (!(x0 > 10 && x1 < innerWidth - 10 && y0 > 70 && y1 < innerHeight - 8 && pts.every((q) => q.z < 1))) return false;
    for (const r of (o.rects && o.rects()) || []) if (x1 > r.x0 - 8 && x0 < r.x1 + 8 && y1 > r.top - 8 && (r.y1 == null || y0 < r.y1 + 8)) return false;   // 不站到界面面板后面（给了 y1 = 一整块，比如收礼页桌上的信笺）
    return true;
  }
  function choose() {
    const a = (o.view && o.view() && o.view().cam) ? o.view().cam.az : 0.32;
    const L = { x: -Math.cos(a), z: Math.sin(a) }, D = { x: Math.sin(a), z: Math.cos(a) };
    const BR = o.BR;
    const cands = [
      [BR + 3.4, 1.0], [BR + 2.8, 2.6], [BR + 4.2, 0.2],       // 盒子左边的桌上（离底座留一拳）
      [BR * 0.55, BR + 2.2], [BR * 0.3, BR + 3.2],             // 左前方、往前站
    ];
    for (const k of [1, 0.85]) for (const [l, d] of cands) {
      const p = { x: L.x * l + D.x * d, z: L.z * l + D.z * d };
      if (fits(p, k)) return { ...p, k, fit: true };
    }
    // 放不下（手机竖屏：盒子占满屏宽、下半屏是工具栏）：站到盒子左边，让镜头退一点把它也框进来（o.reframe，main 把 points() 算进取景）
    return { x: L.x * (BR + 1.6) + D.x * 3.2, z: L.z * (BR + 1.6) + D.z * 3.2, k: 1, fit: false };
  }

  /** 来串门：c = 型代号。done() = 站稳了（ui.js 这时候挂小签） */
  async function show(c, done) {
    const same = c === code && (phase === 'idle' || phase === 'in');
    if (same) { if (phase === 'idle' && done) done(); else onShown = done; return; }
    const got = await loadTex(c);
    if (!got) { if (done) done(); return; }
    code = c; tex = got.tx; box = got.box; baseF = got.base;
    mat.map = tex; mat.needsUpdate = true;
    castMat.map = tex; castMat.needsUpdate = true;
    // 裁到实体外框：UV 只取外框那一块，几何按外框宽高比
    const uv = geo.attributes.uv;
    const u0 = box.x0, u1 = box.x1, v0 = 1 - box.y1, v1 = 1 - box.y0;
    uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0); uv.needsUpdate = true;
    for (const m of cast) { m.geometry.attributes.uv.copy(uv); m.geometry.attributes.uv.needsUpdate = true; }   // [p17] 投影影子用同一份裁切
    w = ((box.x1 - box.x0) * tex.image.width) / ((box.y1 - box.y0) * tex.image.height);
    const p = choose();
    root.position.set(p.x, o.floorY, p.z);
    root.userData.k = p.k;
    root.visible = true;
    phase = 'in'; t = 0; t0 = performance.now(); onShown = done;
    framed = !p.fit;
    if (framed && o.reframe) { o.reframe(); setTimeout(gather, 450); } else gather();   // 镜头先退开一点，雪再聚
  }
  /** 化成雪散掉（再改盒子时） */
  function leave() {
    if (phase === 'off' || phase === 'out') return;
    phase = 'out'; t = 0; onShown = null;
    const P = o.particles && o.particles();
    if (P && P.soft) {
      const top = topWorld(), base = root.getWorldPosition(new THREE.Vector3());
      P.soft(22, (q, i) => { const f = i / 22; q.p.set(base.x + (Math.random() - 0.5) * 1.2, base.y + (top.y - base.y) * f, base.z + (Math.random() - 0.5) * 0.6); q.v.set((Math.random() - 0.5) * 1.2, 1 + Math.random() * 1.5, (Math.random() - 0.5) * 1.2); q.g = -0.6; q.drag = 0.9; q.life = 0.9 + Math.random() * 0.5; q.c.setRGB(0.92, 0.95, 1); q.s = 0.12 + Math.random() * 0.1; q.a0 = 0.8; q.grow = 0.5; q.sway = 0.3; });
    }
  }
  /** [blind·12-08 守盒人] 住进罩子：封存时，它化成雪和金粉，从桌上飞回玻璃罩里（随礼物一起封起来）。和 gather 反着走 */
  function moveIn() {
    if (phase === 'off' || phase === 'out') return;
    phase = 'out'; t = 0; onShown = null;
    const P = o.particles && o.particles();
    if (!P || !P.soft) return;
    const k = root.userData.k || 1, R = o.domeR || 7.8;
    caseRig.updateMatrixWorld();
    const from = root.localToWorld(new THREE.Vector3(0, H * k * 0.45, 0));
    const into = () => { const a = Math.random() * Math.PI * 2, rr = R * Math.sqrt(Math.random()) * 0.6; _c.set(Math.cos(a) * rr, 2 + Math.random() * 6, Math.sin(a) * rr); caseRig.localToWorld(_c); return _c; };
    P.soft(30, (q) => { const tg = into(), life = 0.9 + Math.random() * 0.4; q.p.set(from.x + (Math.random() - 0.5) * 1.4, from.y + (Math.random() - 0.5) * H * k * 0.7, from.z + (Math.random() - 0.5) * 0.8); q.v.copy(tg).sub(q.p).divideScalar(life); q.v.y += 1.0; q.g = 2 / life; q.drag = 0; q.life = life; q.c.setRGB(0.95, 0.97, 1); q.s = 0.14 + Math.random() * 0.14; q.a0 = 0.9; q.grow = 0.3; q.sway = 0.15; });
    if (P.glow) P.glow(22, (q) => { const tg = into(), life = 0.8 + Math.random() * 0.4; q.p.set(from.x + (Math.random() - 0.5) * 1.2, from.y + (Math.random() - 0.5) * H * k * 0.7, from.z + (Math.random() - 0.5) * 0.6); q.v.copy(tg).sub(q.p).divideScalar(life); q.g = 0; q.drag = 0; q.life = life; q.c.setRGB(1, 0.88, 0.6); q.s = 0.07 + Math.random() * 0.05; q.a0 = 1; });
  }
  /** 雪往这儿聚：罩里各处起一团，直线飞到摆件中段（同一时刻到） */
  function gather() {
    const P = o.particles && o.particles();
    if (!P || !P.soft) return;
    const k = root.userData.k || 1;
    caseRig.updateMatrixWorld();
    // 三拨：罩子靠这一侧的玻璃上冒出雪团（白、软）和细闪（金、亮），一齐飞到摆件身上，最后一拨正好在它长出来那一刻到
    const R = o.domeR || 7.8, side = Math.atan2(root.position.z, root.position.x);
    const wave = (n, life0) => {
      const tgt = root.localToWorld(new THREE.Vector3(0, H * k * 0.45, 0));
      P.soft(n, (q) => {
        const a = side + (Math.random() - 0.5) * 2.2, y = 1.5 + Math.random() * 8, rr = R * (0.8 + Math.random() * 0.25);
        _c.set(Math.cos(a) * rr, y, Math.sin(a) * rr); caseRig.localToWorld(_c);
        const life = life0 * (0.85 + Math.random() * 0.3);
        q.p.copy(_c); q.v.copy(tgt).sub(_c).divideScalar(life); q.v.y += 1.2; q.g = 2.4 / life; q.drag = 0; q.life = life;
        q.c.setRGB(0.95, 0.97, 1); q.s = 0.16 + Math.random() * 0.16; q.a0 = 0.95; q.grow = 0.4; q.sway = 0.15;
      });
      if (P.glow) P.glow(Math.round(n * 0.6), (q) => {
        const a = side + (Math.random() - 0.5) * 2, y = 2 + Math.random() * 7, rr = R * (0.85 + Math.random() * 0.2);
        _c.set(Math.cos(a) * rr, y, Math.sin(a) * rr); caseRig.localToWorld(_c);
        const life = life0 * (0.9 + Math.random() * 0.2);
        q.p.copy(_c); q.v.copy(tgt).sub(_c).divideScalar(life); q.g = 0; q.drag = 0; q.life = life;
        q.c.setRGB(1, 0.88, 0.6); q.s = 0.08 + Math.random() * 0.06; q.a0 = 1;
      });
    };
    wave(26, 1.0); setTimeout(() => wave(20, 0.75), 160); setTimeout(() => wave(16, 0.5), 330);
  }
  function sparkle() {
    const P = o.particles && o.particles();
    if (!P || !P.glow) return;
    const base = root.getWorldPosition(new THREE.Vector3()), k = root.userData.k || 1;
    P.glow(18, (q) => { const a = Math.random() * Math.PI * 2, r = 0.3 + Math.random() * 1.2; q.p.set(base.x + Math.cos(a) * r, base.y + 0.2 + Math.random() * H * k * 0.8, base.z + Math.sin(a) * r); q.v.set(Math.cos(a) * 0.4, 0.6 + Math.random(), Math.sin(a) * 0.4); q.g = -0.3; q.drag = 1.2; q.life = 0.8 + Math.random() * 0.6; q.c.setRGB(1, 0.86, 0.55); q.s = 0.06 + Math.random() * 0.05; q.a0 = 0.9; });
  }
  function topWorld() { const k = root.userData.k || 1; return root.localToWorld(new THREE.Vector3(0, H * k * 1.02, 0)); }

  const GATHER = 1.05, GROW = 0.75;
  let sparkled = false;
  function update(dt) {
    if (phase === 'off') return;
    t += dt;
    const k = root.userData.k || 1;
    // 只绕竖轴对着相机
    _c.copy(camera.position); caseRig.worldToLocal(_c);
    yawG.rotation.y = Math.atan2(_c.x - root.position.x, _c.z - root.position.z);
    let s = 1, op = 1;
    if (phase === 'in') {
      if (t < GATHER - 0.15) { s = 0; sparkled = false; }
      else {
        const u = (t - (GATHER - 0.15)) / GROW;
        s = backOut(u); op = smooth(u * 2.2);
        if (!sparkled) { sparkled = true; sparkle(); }
        if (u >= 1) { phase = 'idle'; t = 0; const f = onShown; onShown = null; if (f) f(); }
      }
    } else if (phase === 'out') {
      const u = t / 0.55; s = 1 - smooth(u); op = 1 - smooth(u * 1.4);
      if (u >= 1) { phase = 'off'; root.visible = false; code = null; if (framed && o.reframe) { framed = false; o.reframe(); } return; }
    }
    const breathe = phase === 'idle' ? 1 + 0.012 * Math.sin(t * 2.1) : 1;
    const hh = H * k * Math.max(1e-3, s) * breathe;
    fig.scale.set(H * k * w * Math.max(1e-3, phase === 'in' ? 0.55 + 0.45 * Math.min(1, s) : s), hh, 1);
    fig.rotation.z = phase === 'idle' ? 0.018 * Math.sin(t * 1.3) : 0;
    mat.opacity = op;
    // [p17] 底座半径 a = 卡片宽 × 底座比例 / 2；画里的底座是从斜上方看的圆盘，最前沿就是纸片底边 → 圆心在纸片后面约 0.85a
    const a = 0.5 * H * k * w * baseF, sw = 2 * SH_SPAN * a;
    shadow.scale.set(sw, 1, sw);
    shadow.position.z = -0.85 * a;
    shMat.opacity = op * Math.min(1, s);
    castUpdate(fig.scale.x, hh, op * Math.min(1, s));
  }

  return {
    show, leave, moveIn, update,
    get on() { return phase === 'idle' || phase === 'in'; },
    get ready() { return phase === 'idle'; },
    get code() { return code; },
    /** 头顶在屏幕上的位置（小签挂这儿），没有 = null */
    top() { if (phase === 'off') return null; const w2 = topWorld(); w2.project(camera); return { x: (w2.x + 1) / 2 * innerWidth, y: (1 - w2.y) / 2 * innerHeight }; },
    /** 屏幕外框（点它 = 打开卡），CSS 像素 */
    rect() {
      if (!(phase === 'idle' || phase === 'in')) return null;
      const k = root.userData.k || 1, hh = H * k, ww = hh * w;
      const pts = [[-ww / 2, 0], [ww / 2, 0], [-ww / 2, hh], [ww / 2, hh]].map(([x, y]) => { _v.set(x, y, 0); yawG.localToWorld(_v); _v.project(camera); return [(_v.x + 1) / 2 * innerWidth, (1 - _v.y) / 2 * innerHeight]; });
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    },
    root,
    /** 取景要包住的点（盒子坐标）：只在为它退过镜头时给（电脑上本来就放得下，不动镜头） */
    points() {
      if (!framed || phase === 'off' || phase === 'out') return [];
      const k = root.userData.k || 1, hh = H * k, r = hh * w * 0.55, P0 = root.position, out = [];
      for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) for (const y of [0, hh * 1.12]) out.push(new THREE.Vector3(P0.x + dx, o.floorY + y, P0.z + dz));
      return out;
    },
  };
}
