// 温泉里的「泡泡」：啾啾的同族。美术圣经 9.5。
// 复用 bird.js 的绒球身体、短扇尾、翅膀、小喙、脸贴图（闭眼一格）和材质；新增的造型只有头顶的小毛巾。
// 盘在转，它在水里慢慢转身，脸总朝着镜头（渲染前读相机），俯视时略仰头。
// 原点在水面中心（y=0 即水面），应用层把它放到温泉的水面高度。只有位移和缩放，不睁眼（拆温泉时睁一下）。
import * as THREE from 'three';
import { PAL } from '../shared.js';
import { createGlowSprite } from '../materials.js';
import { fluffBodyGeo, tailGeo, wingGeo, beakGeo, bodyRadiusAt, BODY, fluffMaterial, setCell, TONES } from './bird.js';
import { T3, d2r, clamp01, smooth01, easeOut, hump, ring, piece, mergeParts, pivotMatrix } from './_util-c.js';

const SIZE = 0.48;                 // 身体直径。圣经 9.5 写 0.42，评审汇总 P1 第 11 条要 0.6；池子放大到 1.9 倍后取 0.48，坐在离镜头远的一侧，身前留出水面；再大就把池水盖没了
const SINK = 0.38 * SIZE;          // 水面以下淹掉四成多
const TOP = SIZE - SINK;           // 露出水面的高度
const P = { body: 0, tail: 1, towel: 2, ripple: 3 };
const BACK = 0.11;                 // 往远离镜头的一侧让多少：身前露出一片水
const EYE_Y = 0.67;
const TAIL_ROOT = [0.03, 0.03, -0.16];
const TOWEL_Y = TOP + 0.024;
const MID = [0, SIZE / 2 - SINK, 0];

function build() {
  const parts = [];
  // 身体：主角的球，脸放高一些（只露上半个球，眼睛要在水面以上）
  const body = fluffBodyGeo({ eyeY: EYE_Y, lift: 0, seg: [18, 12] });
  body.scale(SIZE, SIZE, SIZE).translate(0, -SINK, 0);
  parts.push(body);
  // 小喙、两片摊在水面上的翅膀：缩小后靠它们认出是小鸟，不是石头
  for (const g of beakGeo(0.15, 0.14)) parts.push(piece(g.scale(SIZE, SIZE, SIZE).translate(0, (EYE_Y - 0.085) * SIZE - SINK, (bodyRadiusAt(EYE_Y - 0.085) - 0.02) * SIZE), TONES.beak, P.body));
  for (const s of [1, -1]) parts.push(wingGeo(s, P.body, { scale: SIZE, dy: 0.04, out: 0.24 }).translate(0, -SINK - BODY.lift * SIZE, 0));
  // 尾巴：从水里翘出来的短扇，比主角浅的灰褐
  parts.push(tailGeo(0.74 * SIZE, 0.13 * SIZE, 0.34 * SIZE, TONES.batherTail, P.tail, { e0: 22, e1: 40, rim: false }).rotateY(d2r(-48)).translate(...TAIL_ROOT));
  // 头顶叠好的小毛巾：亮薄荷色，中间一道奶白条纹（比圣经大一号，远看是白球顶上的一块色）
  const towel = new THREE.BoxGeometry(0.27, 0.09, 0.19).translate(0, TOWEL_Y, 0.01);
  const stripe = new THREE.BoxGeometry(0.07, 0.094, 0.195).translate(0, TOWEL_Y + 0.001, 0.01);
  parts.push(piece(towel, T3('#7FF0D0', '#34C9A8', '#1F9582'), P.towel), piece(stripe, T3('#FFF6E2', '#F1E6CF', '#D2C4B0'), P.towel));
  // 波纹：一圈细环，扩开后沉到水面以下消失
  const rg = new THREE.TorusGeometry(0.25, 0.012, 3, 20).rotateX(Math.PI / 2);
  parts.push(piece(rg, T3('#FFFFFF', '#C9F0E4', '#8FD9C9'), P.ripple));
  return mergeParts(parts, { fuv: 3 });
}
let _geo = null;

const BATHER = {
  id: 'bather',
  /**
   * ctx: { quality, seed, beatSeconds? }。除通用成员外：
   *   setTempo(beatSeconds, t0=0)：每拍上下浮（纯由 t 算），每 8 拍冒一口汽
   *   trigger()：灯扫到温泉 → 沉到只剩头顶和毛巾，再「噗」地浮回来
   *   appear(t?)：温泉出现时，舒服地往下沉一截再浮上来
   *   flick(t?)：尾巴朝啾啾翘一下（回应）
   *   vanish(t?)：温泉被拆，睁一下眼然后「啵」地消失
   */
  create(ctx = {}) {
    if (!_geo) _geo = build();
    const mat = fluffMaterial(4, { floor: 0.14 });
    setCell(mat, 'sleepy');
    const mesh = new THREE.Mesh(_geo, mat);
    mesh.frustumCulled = false;
    const group = new THREE.Group(); group.name = 'bather';
    group.add(mesh);
    const steam = createGlowSprite(new THREE.Color('#FFFFFF'), 0.34, 0.2);
    steam.visible = false;
    group.add(steam);
    const lowQ = ctx.quality === 'low';

    const M = mat.uniforms.uParts.value;
    let beat = ctx.beatSeconds ?? 0.375, t0b = 0, lastT = 0;
    const ev = { sink: -99, appear: -99, flick: -99, vanish: null, flash: -99 };
    const tmp = new THREE.Matrix4(), base = new THREE.Matrix4();
    // 朝向镜头：盘在转，脸留在镜头这边
    const view = { yaw: 0, tilt: 0 };
    mesh.onBeforeRender = (r, sc, cam) => {
      const c = cam.matrixWorld.elements, g = mesh.matrixWorld.elements;
      const yaw = Math.atan2(c[12] - g[12], c[14] - g[14]) - Math.atan2(g[8], g[10]);
      const tilt = d2r(0.3) * Math.min(60, Math.max(0, THREE.MathUtils.radToDeg(Math.asin(Math.max(-1, Math.min(1, c[9])))) - 10));
      if (Math.abs(yaw - view.yaw) < 1e-3 && Math.abs(tilt - view.tilt) < 1e-3) return;
      view.yaw = yaw; view.tilt = tilt;
      apply(pose(lastT));
    };

    function pose(t) {
      const kb = (t - t0b) / beat;
      const ph = kb - Math.floor(kb);
      const low = 0.5 + 0.5 * Math.cos(ph * Math.PI * 2);       // 1 = 拍点上最低
      let y = -0.03 * low, sx = 1 + 0.035 * low, sy = 1 - 0.06 * low, scale = 1;
      // 灯扫到：沉下去只剩头顶和毛巾，再噗地浮回
      const ks = t - ev.sink;
      if (ks >= 0 && ks < 0.9) {
        y -= 0.12 * (ks < 0.16 ? easeOut(ks / 0.16) : ring((ks - 0.16) / 0.74, 1.5));
        if (ks > 0.16 && ks < 0.3) { const q = hump((ks - 0.16) / 0.14) * 0.08; sy += q; sx -= q * 0.5; }
      }
      // 出现：先下沉一截再浮上来
      const ka = t - ev.appear;
      if (ka >= 0 && ka < 1.2) { y -= 0.07 * hump(ka / 1.2); scale *= 0.85 + 0.15 * easeOut(ka / 0.3); }
      // 消失：睁眼 0.35 秒后啵地缩没
      const kv = ev.vanish === null ? -1 : t - ev.vanish;
      let gone = ev.appear > t, eyesOpen = false;          // 预定了稍后才出现：在那之前不显示
      if (kv >= 0) {
        eyesOpen = kv < 0.38;
        const kk = (kv - 0.35) / 0.22;
        if (kk > 0) scale *= kk < 0.35 ? 1 + 0.15 * (kk / 0.35) : Math.max(0, 1.15 * (1 - (kk - 0.35) / 0.65));
        gone = gone || kk >= 1;
      }
      // 尾巴：随浮动轻点，回应时翘 20 度
      const kf = t - ev.flick;
      const tailRot = d2r(5) * low + (kf >= 0 ? d2r(26) * hump(kf / 0.5) : 0);
      // 毛巾滞后一点点
      const lag = 0.5 + 0.5 * Math.cos((ph - 0.14) * Math.PI * 2);
      const towelDy = -0.03 * (lag - low);          // 相对身体的滞后量
      const towelRot = d2r(5) * Math.sin((ph - 0.2) * Math.PI * 2);
      // 波纹：拍点上从身体边扩开，0.6 拍内沉到水下
      const kr = ph / 0.6;
      const rS = 0.9 + 0.55 * clamp01(kr);
      const rY = kr < 1 ? -0.004 - 0.03 * smooth01((kr - 0.55) / 0.45) : -0.2;
      // 每 8 拍冒一口汽
      const k8 = ((t - t0b) / (beat * 8)) % 1;
      const steamK = (k8 * beat * 8) / 1.3;
      return { sway: d2r(12) * Math.sin((t / 5.1) * Math.PI * 2 + 1), y, sx, sy, scale, gone, eyesOpen, tailRot, towelDy, towelRot, rS, rY, steamK, flash: Math.max(0, 1 - (t - ev.flash) / 0.5) * (t >= ev.flash ? 1 : 0) };
    }

    function apply(st) {
      const s = st.scale;
      mesh.visible = !st.gone;
      // 身体：绕水面中心压扁
      base.makeRotationY(view.yaw).multiply(tmp.makeTranslation(0, 0, -BACK)).multiply(tmp.makeRotationY(st.sway)).multiply(pivotMatrix(tmp, MID, [-view.tilt, 0, 0]));
      tmp.makeScale(st.sx * s, st.sy * s, st.sx * s); M[P.body].makeTranslation(0, st.y, 0).multiply(tmp).premultiply(base);
      pivotMatrix(M[P.tail], TAIL_ROOT, [st.tailRot, 0, 0], s, [TAIL_ROOT[0], TAIL_ROOT[1] + st.y, TAIL_ROOT[2] * s]).premultiply(base);
      const ty = (TOWEL_Y * st.sy) * s + st.y + st.towelDy * s;
      pivotMatrix(M[P.towel], [0, TOWEL_Y, 0], [0, 0, st.towelRot], s, [0, ty, 0]).premultiply(base);
      M[P.ripple].makeTranslation(0, st.rY, 0).multiply(tmp.makeScale(st.rS * s, 1, (0.9 + (st.rS - 0.9) * 0.3) * s));   // 池子是横宽的，前后少扩一点，别漫到草上
      setCell(mat, st.eyesOpen ? 'surprised' : 'sleepy');
      mat.uniforms.uFlash.value = st.flash * 0.6;
      const sk = st.steamK;
      steam.visible = !lowQ && !st.gone && sk < 1;
      if (steam.visible) {
        steam.position.set(0.03, TOWEL_Y + 0.08 + 0.3 * easeOut(sk), 0);
        steam.material.opacity = 0.2 * hump(Math.min(1, sk * 1.4));
        steam.scale.setScalar(0.2 + 0.25 * sk);
      }
    }

    const api = {
      group,
      footprint: { r: 0.27, h: TOP + 0.1 },
      setState() {},
      setTempo(beatSeconds, t0 = 0) { beat = beatSeconds; t0b = t0; },
      trigger(strength = 1, opts = {}) { const t = opts.t ?? lastT; ev.sink = t; ev.flash = t; },
      appear(t = lastT) { ev.appear = t; ev.vanish = null; },
      flick(t = lastT) { ev.flick = t; },
      vanish(t = lastT) { ev.vanish = t; },
      update(dt, t) {
        if (t < lastT - 0.001) {      // 时间倒退：丢掉还没发生的动作
          for (const k of ['sink', 'appear', 'flick', 'flash']) if (ev[k] > t) ev[k] = -99;
          if (ev.vanish !== null && ev.vanish > t) ev.vanish = null;
        }
        lastT = t; apply(pose(t));
      },
      dispose() { mat.dispose(); steam.material.dispose(); },
    };
    apply(pose(0));
    return api;
  },
};

export default BATHER;

/** 展示：在灯下摆一块乳白色的水面和一只泡泡（只供截图页用）。返回 { bather, water } */
export function demo(world, opts = {}) {

  const b = BATHER.create({ quality: world.quality, seed: 3 });
  const at = opts.at || [-2.9, 0.0, 2.4];
  b.group.position.set(at[0], at[1] + 0.03, at[2]);
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.75, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#D9EEE6' }));
  water.position.set(at[0], at[1] + 0.03, at[2]);
  world.scene.add(water, b.group);
  const up = world.update;
  world.update = (dt, t) => { up(dt, t); b.update(dt, t ?? 0); };
  return { bather: b, water };
}
