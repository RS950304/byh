// 挂上（12-02 R6，S-p1 线；12-02 扩展线 A 扩到灯串、小鸟）：自成一块，main.js 只留几处标了「[hang]」/「[xA]」的钩子
// （清单见 docs/m2-contract-changes/S-p1.md、X-A.md）。
//
// 规则只看坐标（和求值器 src/v2/react/evaluate.js 的「挂上」同一条，宿主种类见 contract.js HANG_HOSTS）：
//   星星 → 小松树顶；灯串 → 缠在小松上；小鸟 → 小松（树顶；树顶有星时落枝头）/ 小灯灯顶 / 雪人帽顶。链接不加字段。
//
//   const hang = createHang({ THREE, liveProps, pickProp, camera, preview, R_Q });
//   hang.aim(kind, ptr, moving?)   拿着挂件（工具 / 拖着一件）时指针指到一件空着的宿主 → { host, tree, s }（s = 宿主的吸附位，
//                                  直接给 addProp / relocate）；否则 null。ptr = { x, y }（屏幕像素）
//   hang.ghost(aimed)              每帧：有目标时把放置虚影摆到宿主上；没有时还原（灯串没有宿主时不出虚影）
//   hang.ridersOf(host)            挂在这件上的挂件（挪宿主时一起挪：relocate 里带上，同一次撤销）
//   hang.isHung(p)                 这件是挂着的（startMove 用：从宿主上拿下时不按「按下点 → 脚」的偏移拖）
//   hang.only(kind)                [xA] 只能挂着放的种类（灯串）：没有宿主就放不下
//   hang.prefer(hp, tool)          [xA] 拿着灯串 / 小鸟工具按在已经挂了这种挂件的宿主上 → 拿起那件挂件（不拿宿主）
//   hang.seatLocal(p, host, out)   [xA] 宿主上给 p 的落脚点，换到 p 自己的立件本地坐标（小鸟用）
//   hang.update(dt)                每帧：星平滑挂上 / 落回；灯串贴着树（或地上一小圈）；宿主被拿起时挂件一起藏
//
// 挂点约定：立件规范 §13（userData.mounts）。没有挂点的立件按 userData.height 兜底。
import { BASE_TOP } from '../../../lab/terrain.js';
import { domeTop } from '../../../lab/dome.js';   // [globe·r12]
import { STAR } from '../../../lab/props/star.js';
import { SHADE } from '../../../lab/shade.js';
import { HANG_HOSTS, HANG_ONLY, PROP_KINDS } from '../contract.js';

const HUNG_SIZE = 0.75;          // 树顶星 ×0.75（round8 art ①）
const SEAT = 0.1;                // 星心比树尖高一点（星下沿的内凹卡在树尖上）
const DOME_PAD = 0.14;           // 星的上沿离玻璃留的缝（与 lab/props.js 放置检查的 0.12 同量级）
const BIRD_PAD = 0.42;           // [xA] 小鸟头顶离玻璃留的缝（小鸟高 0.36）
const WRAP_SEC = 0.8;            // [xA] 灯串从树脚缠到树顶

export function createHang({ THREE, liveProps, pickProp, camera, preview, R_Q }) {
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
  const rqOf = (p) => Math.round(p.r / R_Q);
  const sameSpot = (a, b) => a.step === b.step && rqOf(a) === rqOf(b);
  const KI = Object.fromEntries(PROP_KINDS.map((k, i) => [k, i]));
  const isRider = (kind) => !!HANG_HOSTS[kind];
  /** 同坐标的宿主（同处几件取规范序第一件：种类号小的先，再 id 小的，同求值器） */
  function hostOf(rider, list = liveProps()) {
    const hk = HANG_HOSTS[rider.type];
    if (!hk) return null;
    let best = null;
    for (const q of list) {
      if (q === rider || q.dying || !hk.includes(q.type) || !sameSpot(q, rider)) continue;
      if (!best || KI[q.type] < KI[best.type] || (q.type === best.type && q.id < best.id)) best = q;
    }
    return best;
  }
  function ridersOf(host) {
    if (!host) return [];
    return liveProps().filter((q) => q !== host && isRider(q.type) && sameSpot(q, host) && hostOf(q) === host);
  }
  const crowned = (tree) => liveProps().some((q) => q.type === 'star' && sameSpot(q, tree) && hostOf(q) === tree);
  const mountOf = (host, name) => (host.g.userData.mounts && host.g.userData.mounts[name]) || null;
  /** 树顶挂点的世界坐标（含滋长、过线一抖、整件缩放）；顶到玻璃就往树冠里陷，保证星的上沿在罩内 */
  function seatWorld(tree, out) {
    const m = mountOf(tree, 'top');
    tree.g.updateMatrixWorld(true);
    if (m) m.getWorldPosition(out);
    else out.set(0, (tree.g.userData.height || 4) * 0.98, 0).applyMatrix4(tree.g.matrixWorld);
    out.y += SEAT * tree.g.scale.y;
    return domeClamp(out, STAR.Ro * HUNG_SIZE);
  }
  function domeClamp(out, pad) {
    // [globe·r12] 按当前罩形（水晶球比原来的 RD 半球高得多）：离轴再往外让 DOME_PAD 处的罩顶高，再让出星自己的半径
    const r = Math.sqrt(out.x * out.x + out.z * out.z);
    const yMax = BASE_TOP + Math.min(domeTop(r + DOME_PAD), 1e3) - DOME_PAD * 0.5 - pad;
    if (out.y > yMax) out.y = yMax;
    return out;
  }
  /** [xA] 小鸟的落脚点（世界）：小松 = 树顶（有星时落枝头 perch）；小灯 = 灯顶提环（跟着灯笼小摆）；雪人 = 帽顶（跟着头转） */
  function birdSeatWorld(host, out) {
    host.g.updateMatrixWorld(true);
    const ud = host.g.userData;
    if (host.type === 'tree') {
      const m = crowned(host) ? mountOf(host, 'perch') : mountOf(host, 'top');
      if (m) m.getWorldPosition(out); else out.set(0, (ud.height || 4) * 0.98, 0).applyMatrix4(host.g.matrixWorld);
      if (!crowned(host)) out.y -= 0.03 * host.g.scale.y;          // 树尖细：脚往叶里落一点
    } else if (host.type === 'lamp') {
      const m = mountOf(host, 'top');
      if (!m) out.set(0, (ud.height || 2.4), 0); else out.copy(m.position);
      const pv = m && m.userData.sway;
      if (pv) {                                                     // 同 kit.js PROP_MOVE 摆锤：t·1.55 / t·1.13，相位取世界位置，幅度 0.035
        const t = SHADE.uniforms.uShadeTime.value, e = host.g.matrixWorld.elements, ph = e[12] * 1.7 + e[14] * 2.3;
        const ax = Math.sin(t * 1.55 + ph) * 0.035, az = Math.sin(t * 1.13 + ph * 1.3) * 0.035;
        let dx = out.x - pv[0], dy = out.y - pv[1], dz = out.z - pv[2];
        const cx = Math.cos(ax), sx = Math.sin(ax); [dy, dz] = [cx * dy - sx * dz, sx * dy + cx * dz];
        const cz = Math.cos(az), sz = Math.sin(az); [dx, dy] = [cz * dx - sz * dy, sz * dx + cz * dy];
        out.set(pv[0] + dx, pv[1] + dy, pv[2] + dz);
      }
      out.applyMatrix4(host.g.matrixWorld);
    } else {
      const m = mountOf(host, host.type === 'snowman' ? 'hat' : 'top');
      if (m) m.getWorldPosition(out); else out.set(0, ud.height || 1, 0).applyMatrix4(host.g.matrixWorld);
    }
    return domeClamp(out, BIRD_PAD);
  }
  /** [xA] 落脚点换到 p 自己的立件本地坐标（p.g 有自己的朝向、放下时的缩放） */
  function seatLocal(p, host, out) {
    birdSeatWorld(host, out);
    if (p.g.scale.y > 1) domeClamp(out, BIRD_PAD * p.g.scale.y);   // [resize·r12] 调大的小鸟：按它自己的个头让出罩顶
    p.g.updateMatrixWorld(true);
    return p.g.worldToLocal(out);
  }

  /** 指针下是不是一件空着的宿主（拿着挂件时） */
  function aim(kind, ptr, moving = null) {
    const hk = HANG_HOSTS[kind];
    if (!hk || !ptr || !pickProp) return null;
    const hit = pickProp(ptr.x, ptr.y);
    if (!hit || hit.dying || !hk.includes(hit.type)) return null;
    const taken = liveProps().some((q) => q.type === kind && q !== moving && sameSpot(q, hit) && hostOf(q) === hit);
    if (taken) return null;
    return { host: hit, tree: hit, kind, s: { x: hit.x, z: hit.z, r: hit.r, step: hit.step, band: hit.band } };
  }
  /** [xA] 拿着灯串 / 小鸟工具按在宿主上：宿主上已经有这种挂件 → 拿起挂件 */
  function prefer(hp, tool) {
    if (!hp || !isRider(tool) || tool === 'star') return hp;
    if (hp.type === tool) return hp;
    return ridersOf(hp).find((q) => q.type === tool) || hp;
  }
  const only = (kind) => HANG_ONLY.includes(kind);

  // —— 放置虚影 ——
  let ghostOn = false, ghostBird = false;
  function ghostStar(aimed) {
    const G = preview && preview.ghosts && preview.ghosts.star;
    if (!G || !G.g.userData.applyState) return;
    if (!aimed) {
      if (ghostOn) { G.g.rotation.y = 0; G.g.userData.applyState({ lift: STAR.LIFT, ox: 0, oz: 0, size: 1 }); ghostOn = false; }
      return;
    }
    ghostOn = true;
    const t = aimed.host;
    G.g.rotation.y = Math.atan2(camera.position.x - t.x, camera.position.z - t.z);   // 虚影没有转向相机的着色器：整组转过去
    G.g.updateMatrixWorld(true);
    seatWorld(t, _v);
    G.g.worldToLocal(_w.copy(_v));
    G.g.userData.applyState({ lift: _w.y, ox: _w.x, oz: _w.z, size: HUNG_SIZE });
  }
  function ghost(aimed) {
    ghostStar(aimed && aimed.kind === 'star' ? aimed : null);
    const GL = preview && preview.ghosts && preview.ghosts.lights;   // [xA] 灯串：只在指到小松时出虚影（缠在那棵树上）
    if (GL) {
      if (aimed && aimed.kind === 'lights') {
        const w = mountOf(aimed.host, 'wrap');
        GL.g.updateMatrixWorld(true);
        if (w) { const st = stretchOf(aimed.host); GL.g.userData.fit(stretchProf(w.userData.profile, st)); aimed.host.g.updateMatrixWorld(true); GL.g.userData.setHost(_m.copy(GL.g.matrixWorld).invert().multiply(w.matrixWorld).multiply(_sq.makeScale(1, 1 / st, 1))); }   // [resize·r12] 同下
        GL.g.visible = true;
      } else if (!(preview.hold > 0)) GL.g.visible = false;
    }
    const GB = preview && preview.ghosts && preview.ghosts.bird;     // [xA] 小鸟：落到宿主的落脚点
    if (GB && GB.g.userData.applyState) {
      if (aimed && aimed.kind === 'bird') { ghostBird = true; seatLocal(GB, aimed.host, _v); GB.g.userData.applyState({ seat: [_v.x, _v.y, _v.z] }); }
      else if (ghostBird) { ghostBird = false; GB.g.userData.applyState({ seat: null }); }
    }
  }

  // —— 每帧 ——
  const K = new WeakMap();   // 立件 → { w：挂上的程度 0..1, hid：因为宿主被拿起而藏起来, wrap：灯串缠上的进度, host }
  const strungTrees = new Set();
  function update(dt) {
    const list = liveProps();
    const a = 1 - Math.exp(-(dt || 0.016) / 0.12);
    const nowStrung = new Set();
    for (const p of list) {
      if (!isRider(p.type)) continue;
      let k = K.get(p);
      const host = hostOf(p, list);
      if (!k) { k = { w: host ? 1 : 0, hid: false, wrap: p.t < 1 ? 0 : 1, host: host ? host.id : null }; K.set(p, k); }    // 新放下 / 打开链接：直接到位
      // 宿主被拿起来（拖动中 main.js 把它藏了）：挂件一起藏；放下后再现
      const hostHidden = !!(host && !host.g.visible);
      if (hostHidden && p.g.visible) { p.g.visible = false; k.hid = true; }
      else if (!hostHidden && k.hid) { p.g.visible = true; k.hid = false; }
      if (p.type === 'star') updateStar(p, k, host, a);
      else if (p.type === 'lights') updateLights(p, k, host, dt, nowStrung);
      // 小鸟的位置、动作在 ui/xa.js（它每帧问 seatLocal）
    }
    // 奇观灯串接管（fx/wonder/lights.js 读 userData.garland）：缠了灯串的树，节日树 / 平安夜 / 点亮的灯珠就落在玩家这串的灯珠上
    for (const t of strungTrees) if (!nowStrung.has(t)) { delete t.g.userData.garland; strungTrees.delete(t); }
    for (const t of nowStrung) strungTrees.add(t);
  }
  function updateStar(p, k, host, a) {
    if (!p.g.userData.applyState) return;
    k.w += ((host ? 1 : 0) - k.w) * a;
    if (Math.abs(k.w - (host ? 1 : 0)) < 1e-3) k.w = host ? 1 : 0;
    const w = k.w, e = w * w * (3 - 2 * w);
    if (host && host.g.parent) {                      // 树顶在星自己坐标里的位置（星组有自己的朝向、放下时的弹出缩放）
      p.g.updateMatrixWorld(true);
      seatWorld(host, _v);
      { const k = Math.max(p.g.scale.x, p.g.scale.y); if (k > 1) domeClamp(_v, STAR.Ro * HUNG_SIZE * k); }   // [resize·r12] 调大的星：按它自己的个头让出罩顶
      p.g.worldToLocal(_w.copy(_v));
      k.seat = [_w.x, _w.y, _w.z];
    }
    const S = k.seat || [0, STAR.LIFT, 0];               // 树没了：从最后的树顶位置落回 1.2 的悬浮
    const lift = STAR.LIFT + (S[1] - STAR.LIFT) * e, ox = S[0] * e, oz = S[2] * e;
    p.g.userData.applyState({ lift, ox, oz, size: 1 - (1 - HUNG_SIZE) * e, float: 1 - e, proj: 1 - e, silver: e });
  }
  /** [xA] 灯串：有树 = 网格贴着树的叶团（wrap 挂点），从树脚往上缠；没树 = 地上一小圈 */
  function updateLights(p, k, host, dt, nowStrung) {
    const ud = p.g.userData;
    if (!ud.setHost) return;
    const w = host && mountOf(host, 'wrap');
    if (host && w && host.g.parent) {
      if (k.host !== host.id) { k.host = host.id; k.wrap = 0; }     // 换到另一棵树上：重新缠一遍
      const st = stretchOf(host);                                   // [resize·r12] 小松调了宽 / 高：按拉伸后的轮廓重建、矩阵里去掉那份不等比，灯珠不被压扁
      ud.fit(stretchProf(w.userData.profile, st));
      host.g.updateMatrixWorld(true); p.g.updateMatrixWorld(true);
      ud.setHost(_m.copy(p.g.matrixWorld).invert().multiply(w.matrixWorld).multiply(_sq.makeScale(1, 1 / st, 1)));
      k.wrap = Math.min(1, k.wrap + (dt || 0.016) / WRAP_SEC);
      const u = k.wrap;
      ud.applyState({ wrap: u < 1 ? 1 - (1 - u) * (1 - u) : 1 });
      if (!nowStrung.has(host) && ud.beads) { nowStrung.add(host); host.g.userData.garland = garlandOf(host, w, ud.beads, st); }
    } else {
      k.host = null; k.wrap = 1;
      ud.setHost(null); ud.applyState({ wrap: 1 });
    }
  }
  // [resize·r12] 宿主的高 / 宽之比（用户调的 uh / uw，吸到 0.02 一档：拖动中轮廓不会每帧重建一份新几何）；1 = 等比
  const _sq = new THREE.Matrix4();
  const stretchOf = (host) => { const b = Math.round(((host.uh || 1) / (host.uw || 1)) * 50) / 50; return Math.abs(b - 1) < 1e-6 ? 1 : b; };
  const stretchProf = (prof, b) => (b === 1 || !prof ? prof : prof.map(([y, r]) => [y * b, r]));
  /** 奇观灯串（C2）的格式：灯珠在宿主立件本地坐标 + s / h / layer / ph / sub；每帧按叶团当前的矩阵（滋长、一抖）重算 */
  const GAR = new WeakMap();
  function garlandOf(host, wrapMount, beads, st = 1) {   // [resize·r12] st：灯珠坐标是按拉伸后的轮廓建的，换回叶团本地要除掉
    let gar = GAR.get(host);
    if (!gar || gar.src !== beads) {
      gar = { src: beads, bulbs: beads.map((b) => ({ x: 0, y: 0, z: 0, s: b.s, h: b.h, layer: Math.min(5, Math.floor(b.h * 6)), ph: ((b.i * 2.399) % 6.28), sub: b.i % 2 === 0, i: b.i })),
        top: new THREE.Vector3(), height: 0, size: 0.15, anchors: false };
      GAR.set(host, gar);
    }
    _m2.copy(host.g.matrixWorld).invert().multiply(wrapMount.matrixWorld).multiply(_sq.makeScale(1, 1 / st, 1));
    beads.forEach((b, i) => { const d = Math.hypot(b.x, b.z) || 1; _v.set(b.x + (b.x / d) * 0.07, b.y - 0.04, b.z + (b.z / d) * 0.07).applyMatrix4(_m2);   // 往外挪出灯珠表面：奇观的光点叠在灯珠外侧，不被灯珠挡住
      const o = gar.bulbs[i]; o.x = _v.x; o.y = _v.y; o.z = _v.z; });
    const tm = mountOf(host, 'top');
    if (tm) { tm.getWorldPosition(_v); host.g.worldToLocal(_v); gar.top.copy(_v); gar.height = _v.y; }
    return gar;
  }

  /** 这一件是不是挂着的（拿起时壳不用「按下点 → 脚」的偏移） */
  const isHung = (p) => !!(p && isRider(p.type) && hostOf(p));
  return { aim, ghost, ridersOf, hostOf, isHung, only, prefer, update, seatWorld, birdSeatWorld, seatLocal, HUNG_SIZE };
}
