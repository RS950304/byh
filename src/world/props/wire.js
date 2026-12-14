// 线 wire：系着小金铃的红绳。美术圣经第 8 节。
// 线只管时间、不带属性：金铃是哑光金属，不发光、无光晕；红绳上唯一的光是 pulse 时跑过的奶白光点。
// 几拍就挂几只铃。group 挂在 world.turntable 下、不要移动它：几何直接用转盘本地坐标。
// 绘制调用：红绳（含两端蝴蝶结、木签、光点芯）一个网格；金铃一个实例化批次；跑动的光点每粒一张光晕贴片（只在跑时出现）。
import * as THREE from 'three';
import { PAL } from '../shared.js';
import { createToonMaterial, createGlowSprite } from '../materials.js';
import { T3, d2r, piece, mergeParts, patchToon, loopGeo } from './_util-c.js';

const RAD = 0.022;          // 线径 0.044（美术圣经写 0.03，world-api 要求细东西不小于 0.04，取后者）
const SIDES = 6;
const MAX_SEG = 18;         // 每 0.15u 一段，长线封顶 18 段（8 拍长线共约 880 面）
const MAX_DOTS = 2;         // 同一根线上同时跑的光点
const MIN_Y = 0.56;         // 最低点离地。美术圣经写至少 0.3，但现在草高 0.31 到 0.46，低于这个数绳和铃会埋进草里
const LOW_Y = 0.6, POST_Y = 0.64;   // 挂点低于 LOW_Y 的矮东西：立木签，结打在 POST_Y 起
const CLEAR = 1.3;          // 绳子离盘心至少这么远（主角身高 1.45、占半径 0.8，张翅到 1.1）
const BELL_R = 0.06;        // 美术圣经直径 0.09；全景里数不清铃，放到 0.12
const HANG = 0.04;
const GOLD_HI = T3('#FFE08A', '#FFE08A', '#F5C24B');

function bellGeo() {
  const parts = [];
  const sph = new THREE.OctahedronGeometry(BELL_R, 1);
  { const p = sph.attributes.position, n = sph.attributes.normal; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); } }
  parts.push(piece(sph.translate(0, -(HANG + BELL_R), 0), PAL.gold));
  parts.push(piece(new THREE.BoxGeometry(BELL_R * 1.7, 0.014, 0.024).translate(0, -(HANG + BELL_R * 1.62), 0), T3('#6B4318', '#4A2A12', '#2E1A10')));
  parts.push(piece(new THREE.CylinderGeometry(0.008, 0.008, HANG + 0.01, 3, 1, true).translate(0, -(HANG + 0.01) / 2, 0), PAL.gold));
  parts.push(piece(new THREE.OctahedronGeometry(0.012, 0).translate(-0.018, -(HANG + BELL_R * 0.45), 0.03), GOLD_HI));
  const g = mergeParts(parts);
  g.deleteAttribute('part');
  return g;
}
let _bell = null;

/** 一端的蝴蝶结（两片 0.06 的小环 + 结），朝向 +x 为绳子方向 */
function bowParts() {
  const out = [];
  for (const s of [1, -1]) {
    const g = loopGeo(0.08, 0.05, 0.02, 4, 4).rotateZ(d2r(40));
    if (s < 0) g.rotateY(Math.PI);
    out.push(g.rotateY(Math.PI / 2));    // 两片环在垂直于绳子的面里张开
  }
  out.push(new THREE.OctahedronGeometry(0.024, 0));
  return out;
}

const WIRE_DEF = {
  id: 'wire',
  /**
   * ctx 的扩展字段（转盘本地坐标）：
   *   from, to: { x, z, h = 0.45, post? }  两端东西的中心；h 为结的高度（一拖多时错开）；
   *               post 不给时按 h 判断：低于 0.6 的矮东西立一根小木签来系（结在草面以上），否则直接系在东西上
   *               不给 from、to 时在原点两侧立两根木签，独立展示
   *   beats: 1 到 8（几拍就挂几只铃）
   *   beatSeconds: 一拍几秒（默认 0.375），光点每拍经过一只铃
   *   inset: 结从东西中心朝另一端让出的距离，默认 0.16（结打在东西侧面而不是正中）
   */
  create(ctx = {}) {
    const seed = ctx.seed ?? 5;
    if (!_bell) _bell = bellGeo();
    let beat = ctx.beatSeconds ?? 0.375;
    let lastT = 0;
    const group = new THREE.Group(); group.name = 'wire';

    // —— 材质 ——
    const ropeMat = createToonMaterial({ floor: 0.3, night: 0, rim: 0.2 });     // 细管的月光边会把红绳洗成灰紫，压低
    ropeMat.uniforms.uStrand = { value: PAL.red[2].clone() };
    patchToon(ropeMat, {
      vDecl: 'attribute float twist; varying float vTw;', vBody: 'vTw = twist;',
      fDecl: 'varying float vTw; uniform vec3 uStrand;',
      fBody: 'if (vTw >= 0.0) { float sd = smoothstep(0.42, 0.5, fract(vTw)) - smoothstep(0.92, 1.0, fract(vTw)); col = mix(col, uStrand, sd * 0.7); }',
    });
    const bellMat = createToonMaterial({ floor: 0.3, night: 0, rim: 0.5 });
    patchToon(bellMat, {
      vDecl: 'attribute float iFlash; varying float vIF;', vBody: 'vIF = iFlash;',
      fDecl: 'varying float vIF;', fBody: 'col = mix(col, lt, clamp(vIF, 0.0, 1.0) * 0.85);',
    });

    for (const m of [ropeMat, bellMat]) {
      m.uniforms.uAlpha = { value: 1 };
      m.fragmentShader = 'uniform float uAlpha;\n' + m.fragmentShader.replace('gl_FragColor = vec4(col, 1.0);', 'gl_FragColor = vec4(col, uAlpha);');
    }
    let rope = null, bells = null, sprites = [];
    let A, B, n, nSeg, span, sag, bow, dirXZ, perp, coreStart, coreTpl, staticCount;
    let pulses = [];
    let rehearseT = -99;      // 连上时预演：铃从起点到终点依次晃一遍
    // 没给端点也能独立展示（展示页、图鉴）：原点两侧各立一根木签，3 拍
    let cfg = {
      from: ctx.from ?? { x: -0.85, z: 0, post: true, h: 0.6 }, to: ctx.to ?? { x: 0.85, z: 0, post: true, h: 0.6 },
      beats: ctx.beats ?? 3, inset: ctx.inset ?? (ctx.from ? undefined : 0), preview: false, demo: !ctx.from,
    };

    function free() {
      if (rope) { group.remove(rope); rope.geometry.dispose(); rope = null; }
      if (bells) { group.remove(bells); bells.geometry.dispose(); bells.dispose(); bells = null; }
      for (const s of sprites) { group.remove(s); s.material.dispose(); }
      sprites = [];
    }
    function build(c) {
      free();
      n = Math.max(1, Math.min(8, Math.round(c.beats ?? 3)));
      const end = (f) => {
        const h = f.h ?? 0.45, post = f.post ?? h < LOW_Y;
        return { x: f.x, z: f.z, post, h: post ? Math.max(h, POST_Y + 0.5 * Math.max(0, h - 0.45)) : h };
      };
      const fa = end(c.from), fb = end(c.to);
      const ax = fa.x, az = fa.z, bx = fb.x, bz = fb.z;
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      const ha = fa.h, hb = fb.h;
      const room = len * 0.3;                // 两端很近时少让一点，别把绳子让没了
      const ia = Math.min(c.inset ?? (fa.post ? 0.26 : 0.16), room), ib = Math.min(c.inset ?? (fb.post ? 0.26 : 0.16), room);
      A = new THREE.Vector3(ax + ux * ia, ha, az + uz * ia);
      B = new THREE.Vector3(bx - ux * ib, hb, bz - uz * ib);
      span = A.distanceTo(B);
      dirXZ = new THREE.Vector3(ux, 0, uz);
      perp = new THREE.Vector3(-uz, 0, ux);
      // 悬链：最低点下垂为跨度的 12%，下限 0.06，且最低点离地至少 MIN_Y
      sag = Math.max(0.06, Math.min(0.12 * span, Math.min(ha, hb) - MIN_Y));
      // 直线会从盘心的主角身上穿过去时，整根往一侧弯开，让出舞台
      bow = 0;
      const sc = Math.max(0, Math.min(1, -(A.x * ux + A.z * uz) / Math.max(0.01, Math.hypot(B.x - A.x, B.z - A.z))));
      const cx = A.x + (B.x - A.x) * sc, cz = A.z + (B.z - A.z) * sc;
      const side = cx * perp.x + cz * perp.z;       // 带符号的离盘心距离
      if (!c.demo && Math.abs(side) < CLEAR && sc > 0.05 && sc < 0.95) bow = ((side >= 0 ? 1 : -1) * CLEAR - side) / (4 * sc * (1 - sc));
      nSeg = Math.max(8, Math.min(MAX_SEG, Math.round(span / 0.15)));

      // 红绳管：(nSeg+1) 圈 × SIDES 点，位置每帧更新
      const ringN = SIDES;
      const pos = [], nor = [], col = [], colL = [], colD = [], tw = [], idx = [];
      for (let i = 0; i <= nSeg; i++) for (let k = 0; k < ringN; k++) {
        pos.push(0, 0, 0); nor.push(0, 1, 0);
        col.push(PAL.red[1].r, PAL.red[1].g, PAL.red[1].b); colL.push(PAL.red[0].r, PAL.red[0].g, PAL.red[0].b); colD.push(PAL.red[2].r, PAL.red[2].g, PAL.red[2].b);
        tw.push((i / nSeg) * span / 0.07 + (k / ringN) * 2);
      }
      for (let i = 0; i < nSeg; i++) for (let k = 0; k < ringN; k++) {
        const a = i * ringN + k, b = i * ringN + ((k + 1) % ringN), c2 = a + ringN, d = b + ringN;
        idx.push(a, c2, b, b, c2, d);
      }
      // 静态件：两端蝴蝶结、木签
      const stat = [];
      for (const [P, s, isPost] of [[A, 1, fa.post], [B, -1, fb.post]]) {
        const yaw = Math.atan2(ux * s, uz * s);
        for (const g of bowParts()) stat.push(piece(g.rotateY(yaw - Math.PI / 2).translate(P.x, P.y, P.z), PAL.red));
        if (isPost) stat.push(piece(new THREE.CylinderGeometry(0.025, 0.032, P.y + 0.03, 5).translate(P.x, (P.y + 0.03) / 2, P.z), PAL.wood));
      }
      // 光点芯（MAX_DOTS 个小球，跑时移到光点处）
      coreTpl = new THREE.OctahedronGeometry(0.032, 0);
      for (let d = 0; d < MAX_DOTS; d++) stat.push(piece(coreTpl.clone(), [PAL.lampCore, PAL.lampCore, PAL.lampCore]));
      const sg = mergeParts(stat);
      staticCount = sg.attributes.position.count;
      const base = pos.length / 3;
      const sp = sg.attributes.position, sn = sg.attributes.normal;
      for (let i = 0; i < staticCount; i++) {
        pos.push(sp.getX(i), sp.getY(i), sp.getZ(i)); nor.push(sn.getX(i), sn.getY(i), sn.getZ(i));
        col.push(...sg.attributes.color.array.slice(i * 3, i * 3 + 3));
        colL.push(...sg.attributes.colorL.array.slice(i * 3, i * 3 + 3));
        colD.push(...sg.attributes.colorD.array.slice(i * 3, i * 3 + 3));
        tw.push(-1);
        idx.push(base + i);
      }
      coreStart = base + staticCount - coreTpl.attributes.position.count * MAX_DOTS;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute('colorL', new THREE.Float32BufferAttribute(colL, 3));
      geo.setAttribute('colorD', new THREE.Float32BufferAttribute(colD, 3));
      geo.setAttribute('twist', new THREE.Float32BufferAttribute(tw, 1));
      geo.setIndex(idx);
      geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
      geo.attributes.normal.setUsage(THREE.DynamicDrawUsage);
      rope = new THREE.Mesh(geo, ropeMat);
      rope.frustumCulled = false;
      group.add(rope);

      bells = new THREE.InstancedMesh(_bell.clone(), bellMat, n);
      bells.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      bells.geometry.setAttribute('iFlash', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
      bells.frustumCulled = false;
      group.add(bells);

      sprites = [];
      for (let d = 0; d < MAX_DOTS; d++) {
        const s = createGlowSprite(PAL.lampCore.clone(), 0.25, 0.95);
        s.visible = false; sprites.push(s); group.add(s);
      }
    }

    // —— 每帧 ——
    const pt = new THREE.Vector3(), tan = new THREE.Vector3(), nrm = new THREE.Vector3(), bin = new THREE.Vector3();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qs = new THREE.Quaternion(), e = new THREE.Euler();
    function curve(s, t, dots, out) {
      out.lerpVectors(A, B, s);
      const w = 4 * s * (1 - s);
      out.y -= sag * w;
      const gust = Math.sin(t * 1.3 + seed) * 0.7 + Math.sin(t * 2.9 + seed * 1.7) * 0.3;
      out.addScaledVector(perp, (0.05 * gust + bow) * w);
      for (const d of dots) out.y -= 0.03 * Math.exp(-((((s - d) * span) / 0.22) ** 2)) * Math.min(1, w * 3);
      return out;
    }
    function activeDots(t) {
      const out = [];
      for (const p of pulses) {
        const k = (t - p.t0) / (n * p.beat);
        if (k >= 0 && k <= 1) out.push(k);
      }
      return out.slice(0, MAX_DOTS);
    }
    function apply(t) {
      pulses = pulses.filter((p) => t - p.t0 < n * p.beat + 1.0 && t >= p.t0 - 30);
      const dots = activeDots(t);
      const P = rope.geometry.attributes.position, N = rope.geometry.attributes.normal;
      const up = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i <= nSeg; i++) {
        const s = i / nSeg;
        curve(s, t, dots, pt);
        const s2 = Math.min(1, s + 0.01), s1 = Math.max(0, s - 0.01);
        tan.copy(curve(s2, t, dots, new THREE.Vector3())).sub(curve(s1, t, dots, new THREE.Vector3())).normalize();
        bin.crossVectors(tan, up).normalize();
        nrm.crossVectors(bin, tan).normalize();
        for (let k = 0; k < SIDES; k++) {
          const a = (k / SIDES) * Math.PI * 2;
          const cx = Math.cos(a), cy = Math.sin(a);
          const nx = nrm.x * cx + bin.x * cy, ny = nrm.y * cx + bin.y * cy, nz = nrm.z * cx + bin.z * cy;
          const vi = i * SIDES + k;
          P.setXYZ(vi, pt.x + nx * RAD, pt.y + ny * RAD, pt.z + nz * RAD);
          N.setXYZ(vi, nx, ny, nz);
        }
      }
      // 光点芯与光晕
      const tplP = coreTpl.attributes.position, cn = tplP.count;
      for (let d = 0; d < MAX_DOTS; d++) {
        const on = d < dots.length;
        if (on) curve(dots[d], t, dots, pt);
        for (let i = 0; i < cn; i++) {
          const vi = coreStart + d * cn + i;
          if (on) P.setXYZ(vi, pt.x + tplP.getX(i), pt.y + tplP.getY(i) + 0.004, pt.z + tplP.getZ(i));
          else P.setXYZ(vi, A.x, A.y, A.z);
        }
        sprites[d].visible = on;
        if (on) { sprites[d].position.copy(pt); sprites[d].position.y += 0.004; }
      }
      P.needsUpdate = true; N.needsUpdate = true;

      // 金铃：等距挂在 (i+0.5)/n 处，吊在绳下 0.04。光点经过时向前甩 30 度、阻尼三次、0.5 秒回稳，并闪一下高光
      const fl = bells.geometry.attributes.iFlash;
      const yaw = Math.atan2(dirXZ.x, dirXZ.z);
      for (let i = 0; i < n; i++) {
        const s = (i + 0.5) / n;
        curve(s, t, dots, pt);
        let swing = d2r(5) * Math.sin(t * 1.3 + seed + i * 0.7);   // 随红绳的摆动小幅晃
        let flash = 0;
        for (const p of pulses) {
          const τ = t - (p.t0 + (i + 0.5) * p.beat);
          if (τ >= 0 && τ < 0.5) {
            const x = τ / 0.5;
            swing += d2r(30) * Math.sin(x * Math.PI * 2 * 3) * (1 - x) ** 1.6 * p.strength;
            flash = Math.max(flash, (1 - τ / 0.25) * p.strength);
          }
        }
        const rk = (t - rehearseT - 0.2 - i * 0.06) / 0.5;
        if (rk > 0 && rk < 1) swing += d2r(24) * Math.sin(rk * Math.PI * 6) * (1 - rk) ** 1.6;
        // 「向前」= 光点前进方向：绕垂直于绳子的水平轴转
        e.set(-swing, yaw, 0, 'YXZ');
        q.setFromEuler(e);
        m4.compose(pt, q, new THREE.Vector3(1, 1, 1));
        bells.setMatrixAt(i, m4);
        fl.array[i] = Math.max(0, flash);
      }
      bells.instanceMatrix.needsUpdate = true;
      fl.needsUpdate = true;
    }

    function setPreview(on) {
      for (const m of [ropeMat, bellMat]) {
        m.uniforms.uAlpha.value = on ? 0.55 : 1;
        if (m.transparent !== on) { m.transparent = on; m.needsUpdate = true; }
      }
    }
    const same = (p, q) => p.x === q.x && p.z === q.z && p.h === q.h && !!p.post === !!q.post;
    build(cfg);
    const api = {
      group,
      footprint: { r: 0, h: 0 },
      setState() {},
      /** 被起点触发：等同 pulse(当前时间) */
      trigger(strength = 1, opts = {}) { api.pulse(opts.t ?? lastT, undefined, strength); },
      /** 光点从起点出发，每拍经过一只铃，beats 拍后到达终点 */
      pulse(startTime, beatSeconds = beat, strength = 1) {
        pulses.push({ t0: startTime, beat: beatSeconds, strength });
        pulses.sort((a, b) => a.t0 - b.t0);
      },
      setTempo(beatSeconds) { beat = beatSeconds; },
      /**
       * 应用层约定（docs/app-api.md）：a、b 为转盘本地 Vector3（y 是挂点高度），beats 为拍数；
       * preview = true 时整根半透明（拖线时）。a.post / b.post = true 时这一端立木签。端点没变就什么都不做，正在跑的光点不受影响。
       */
      setEnds(a, b, beats = cfg.beats, { preview = false } = {}) {
        const from = { x: a.x, z: a.z, h: a.y, post: a.post }, to = { x: b.x, z: b.z, h: b.y, post: b.post };
        if (preview !== cfg.preview) setPreview(preview);
        const changed = beats !== cfg.beats || !same(from, cfg.from) || !same(to, cfg.to);
        cfg = { from, to, beats, inset: ctx.inset, preview };
        if (changed) { build(cfg); apply(lastT); }
      },
      /** 光点此刻从起点出发，seconds 秒后到终点（每拍经过一只铃） */
      run(seconds) { api.pulse(lastT, Math.max(0.05, seconds) / n); },
      /** 松手连上时的预演：铃从起点到终点依次晃一遍 */
      rehearse(t = lastT) { rehearseT = t; },
      get beats() { return n; },
      /** 「几拍」纸签的锚点：绳的中点上方 0.22，转盘本地坐标（group 在原点且不旋转，本地即转盘本地） */
      labelAnchor() { const v = curve(0.5, lastT, [], new THREE.Vector3()); v.y += 0.22; return v; },
      update(dt, t) {
        if (t < lastT - 0.001) {       // 时间倒退：丢掉还没出发的光点
          pulses = pulses.filter((p) => p.t0 <= t);
          if (rehearseT > t) rehearseT = -99;
        }
        lastT = t; apply(t);
      },
      dispose() { free(); ropeMat.dispose(); bellMat.dispose(); },
    };
    apply(0);
    return api;
  },
};

export default WIRE_DEF;

/** 展示：灯下拉两根线（3 拍与 6 拍，其中一端立木签），接到 world.update 上（只供截图页用）。返回 { wires } */
export function demo(world) {
  const def = WIRE_DEF;
  const w1 = def.create({ from: { x: -4.6, z: 1.2 }, to: { x: -2.6, z: 3.0 }, beats: 3 });
  const w2 = def.create({ from: { x: -5.2, z: 2.6, post: true }, to: { x: -1.0, z: 4.2, h: 0.55 }, beats: 6 });
  world.scene.add(w1.group, w2.group);
  const up = world.update;
  world.update = (dt, t) => { up(dt, t); w1.update(dt, t ?? 0); w2.update(dt, t ?? 0); };
  return { wires: [w1, w2] };
}
