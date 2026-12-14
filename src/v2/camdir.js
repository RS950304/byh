// [cam·B4/F3] 镜头调度：一套相机过渡设施，两个用户（docs/编辑交互改版方案.html 3.3、docs/反馈五条方案.html 第五节）。
//   设施：机位（盒子坐标里的 { az, pol, dist, target }）由一个「驱动」逐帧给出，直接写进 cam 和 goal（壳里的跟随就不再拖尾）；
//         时间缓动 go()、按拍位置走的段都是驱动。机位一律按「相机到球心」夹在玻璃外面。
//   ① 手机布置（B4）：拿起工具 / 打开地面类托盘 → 凑近（仰角 34°，岛面撑满屏宽，下面让出托盘和浮钮）；放下 / 放歌 → 退回全景。
//      0.5 秒缓动；手指在屏上时停住不走（落点不漂），抬手再接着走；这期间拖过视角 = 交还给用户，不再接着走。
//   ② 收礼听歌（F3）：四圈四镜——缓推 / 经线近景（摆件依次从镜头前唱过去）/ 俯瞰 / 随渐慢拉回全景（终点 E 落定，守盒人出来时一定是全景）。
//      跟 music 的 lap 事件走（拧 1–3 圈按 stage 取镜头，最后一圈永远是拉回）；拖 / 捏 = 这一首交还给用户。唱完缓回 TA 的那一面。
//      收礼页、页内预览（取景 'recv'）都开；作者布置时自己放歌不运镜。系统开了「减少动态效果」只留第 1 圈的缓推。
import { SHOTS } from '../../lab/camera.js';

const TAU = Math.PI * 2;
const wrapPi = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const smooth = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
const NEAR_POL = (90 - 34) * Math.PI / 180;          // 布置近景：仰角 34°
const NEAR_VFRAC = 0.6;                               // 近景里岛面以上的空多留一点（立件往上长）
const ISLAND_CATS = new Set(['surface', 'terrain', 'decor', 'life']);   // 外观 / 背景两页看的是整只盒子，不凑近
const STAGE_SHOT = ['push', 'meridian', 'overhead', 'overhead'];

/**
 * h = {
 *   THREE, rig (CameraRig), cam, goal, keyAz, sphere: { c: Vector3, R }（盒子坐标）, RI,
 *   phone(): 手机布局（底部界面竖排）, state(): appState, framing(): null | 'recv' | 'done', pointers(): 按着的手指数,
 *   music(), now(): 音频时钟, pos(): 拍位置, bus, BUS, reduced: bool,
 *   nearReserve(): 近景时底部要让出的像素（托盘升起时的界面 + 浮钮）, onNear(on): 凑近状态变了（浮钮换字）,
 *   present(dur): 岛缓回朝向 TA 的那一面, keyOff(): 钥匙不在画面里（收礼时「正在唱」条上出停止键）, setStop(on)
 * }
 */
export function createCamDir(h) {
  const { THREE, rig, cam, goal } = h;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const pose = (p) => ({ az: p.az, pol: p.pol, dist: p.dist, target: p.target.clone() });
  const snap = () => pose(cam);
  const lerpPose = (a, b, e) => ({ az: a.az + wrapPi(b.az - a.az) * e, pol: a.pol + (b.pol - a.pol) * e, dist: a.dist + (b.dist - a.dist) * e, target: a.target.clone().lerp(b.target, e) });
  const _p = V(0, 0, 0), _b = V(0, 0, 0);
  /** 相机留在玻璃球外（按相机到球心的距离；目标点不在球心时，原来按目标点夹的最近距离会让相机钻进玻璃） */
  function outside(p, pad = 1.2) {
    const s = Math.sin(p.pol);
    _b.set(s * Math.sin(p.az), Math.cos(p.pol), s * Math.cos(p.az));
    _p.copy(p.target).sub(h.sphere.c);
    const r = h.sphere.R + pad, bt = _b.dot(_p), c = _p.lengthSq() - r * r, disc = bt * bt - c;
    if ((c >= 0 && bt >= 0) || disc < 0) return p;   // 目标点在球外、视线不穿球：不用管
    const d = -bt + Math.sqrt(disc);
    if (p.dist < d) p.dist = d;
    return p;
  }
  function put(p) {
    cam.az = goal.az = p.az; cam.pol = goal.pol = p.pol; cam.dist = goal.dist = p.dist;
    cam.target.copy(p.target); goal.target.copy(p.target);
  }

  // —— 驱动：每帧给一个机位；返回 null = 走完了 ——
  let drv = null;
  /** 时间缓动：从此刻的机位到 to（一个机位，或在开始 / 重新开始时才求的函数），dur 秒，平滑起止 */
  function go(to, dur = 0.5, opt = {}) {
    const d = { from: snap(), to: typeof to === 'function' ? to() : to, mk: typeof to === 'function' ? to : null, t: 0, dur: h.reduced ? Math.min(dur, 0.15) : dur, hold: !!opt.hold, held: false, onDone: opt.onDone || null, tag: opt.tag || '' };
    d.fn = (dt) => { d.t += dt; const u = Math.min(1, d.t / Math.max(1e-3, d.dur)); const p = lerpPose(d.from, d.to, smooth(u)); return u >= 1 ? (d.end = true, p) : p; };
    drv = d;
    return d;
  }
  function stop() { if (!drv) return; drv = null; goal.az = cam.az; goal.pol = cam.pol; goal.dist = cam.dist; goal.target.copy(cam.target); }

  // —— ① 手机布置：凑近 / 退后 ——
  let near = false, manual = null, tool = 'look', tray = { open: false, cat: null };
  const editing = () => h.phone() && h.state() === 'make' && !h.framing() && !document.body.classList.contains('rt-busy') && !document.body.classList.contains('rt-sealed');
  function want() {
    if (!editing()) return false;
    if (manual != null) return manual;
    return tool !== 'look' || (tray.open && ISLAND_CATS.has(tray.cat));
  }
  /** 岛面（地块圆）上下两圈：近景要框住的东西。立件不框（罩顶、高树出画是有意的） */
  const islandPts = (() => { const out = []; for (const y of [0, 1.0]) for (let k = 0; k < 32; k++) { const a = (k / 32) * TAU; out.push(V(Math.cos(a) * h.RI, y, Math.sin(a) * h.RI)); } return out; })();
  function nearPose(az = goal.az) {
    const H = innerHeight;
    const m = { top: Math.max(0.07, 60 / H), side: 0.045, bottom: Math.min(0.6, h.nearReserve() / H), vFrac: NEAR_VFRAC };
    const p = rig._fit(az, NEAR_POL, m, islandPts);
    p.dist = rig.clampDist(p.dist);
    return outside(p);
  }
  const widePose = (az = goal.az, pol = SHOTS.wide.pol) => outside(rig.fitWide(az, pol));
  function sync(dur = 0.5) {
    const w = want();
    if (w === near) return;
    near = w;
    if (h.onNear) h.onNear(near);
    if (!h.phone() || h.state() === 'receive' || h.framing()) return;
    const az = goal.az;
    go(() => (near ? nearPose(az) : widePose(az)), near ? dur : dur + 0.15, { hold: true, tag: near ? 'near' : 'wide' });
  }
  /** 底部界面的高度变了（托盘升降、手持条、放歌收成一条）：手机布置时缓到新机位；返回 false = 不归这里管（壳按老办法整体重算） */
  function relayout() {
    if (!h.phone() || h.state() === 'receive' || h.framing() || document.body.classList.contains('rt-busy')) return false;
    if (rc) return true;
    const ref = drv && drv.to ? drv.to : goal, az = ref.az, pol = ref.pol;
    const mk = () => (near ? nearPose(az) : outside(rig.fitWide(az, pol)));
    const to = mk();
    if (Math.abs(to.dist - ref.dist) < 0.02 * ref.dist && to.target.distanceTo(ref.target) < 0.05) return true;   // 近景按托盘升起时的高度算过：托盘收成手持条不用动
    go(mk, h.state() === 'listen' ? 0.8 : 0.5, { hold: true, tag: near ? 'near' : 'relayout' });
    return true;
  }
  /** 窗口尺寸变了（壳已经按全景重算并摆好）：凑近着就直接摆到新的近景 */
  function onResize() { if (near && editing()) { drv = null; put(nearPose(goal.az)); } }

  // —— ② 收礼听歌：四圈四镜 ——
  let rc = null;
  function shots(W) {
    const port = innerWidth < innerHeight, KA = h.keyAz;
    const at = (r, a, y) => V(r * Math.sin(a), y, r * Math.cos(a));
    return {
      push: outside({ az: W.az, pol: W.pol - 0.105, dist: W.dist * 0.8, target: W.target.clone().add(V(0, -0.4, 0)) }),
      // 经线近景：相机在球外、离岛边约 13（手机竖屏实拍定在 33，见 shots/p21-camera），正对唱歌的那条线；岛一转，摆件依次从镜头前过线
      meridian: outside({ az: KA - 0.55, pol: port ? 1.24 : 1.36, dist: port ? 33 : 13, target: at(port ? 3.0 : 3.6, KA - 0.3, port ? 3.0 : 1.6) }),   // 竖屏：电脑那个距离只看得到半棵树，退到能看见整棵松和脚下的路
      overhead: outside({ az: W.az + 0.25, pol: 0.86, dist: W.dist * (port ? 0.66 : 0.6), target: V(0, port ? 0.6 : 1.2, 0) }),
    };
  }
  function recvBegin(laps) {
    const W = widePose(SHOTS.wide.az, SHOTS.wide.pol);
    rc = { W, S: shots(W), laps, queue: [], released: false, seg: null, pulled: false };
    rc.seg = { kind: 'time', from: snap(), to: W, t: 0, dur: 2.0 };   // 前奏：从收礼人自己转到的地方缓回正面全景
    drv = null;
  }
  function recvLap(e) {
    if (!rc || rc.released) return;
    rc.queue.push({ lap: e.lap | 0, laps: e.laps || rc.laps || 4, stage: e.stage ?? e.lap, when: e.when ?? h.now() });
    rc.queue.sort((a, b) => a.when - b.when);
  }
  function startLap(L, sg) {
    const b0 = sg.lapStart + 32 * L.lap, last = L.lap >= L.laps - 1;
    let kind = h.reduced ? (L.lap === 0 ? 'push' : 'hold') : last && L.laps > 1 ? 'pull' : STAGE_SHOT[L.stage] || 'push';
    if (kind === 'push') rc.seg = { kind: 'beat', from: snap(), to: rc.S.push, b0, b1: b0 + 32 };
    else if (kind === 'meridian' || kind === 'overhead') rc.seg = { kind: 'time', from: snap(), to: rc.S[kind], t: 0, dur: 3.6 };
    else if (kind === 'pull') { const from = snap(); rc.seg = { kind: 'beat', from, to: lerpPose(from, rc.W, 0.35), b0, b1: Math.max(b0 + 1, ritOf(sg)) }; }
    else rc.seg = { kind: 'hold' };
    rc.lastKind = kind;
  }
  const ritOf = (sg) => (Number.isFinite(sg.ritFrom) ? sg.ritFrom : sg.end - 8);
  function recvPose(dt, sg, pos) {
    const s = rc.seg;
    if (!s || s.kind === 'hold') return null;
    let e;
    if (s.kind === 'time') { s.t += dt; e = smooth(s.t / (h.reduced ? 0.15 : s.dur)); }
    else e = smooth((pos - s.b0) / Math.max(1e-3, s.b1 - s.b0));
    return lerpPose(s.from, s.to, e);
  }
  function recvEnd(why) {
    if (!rc) return;
    const was = rc; rc = null;
    if (h.setStop) h.setStop(false);
    if (was.released || !was.played) { if (!was.released) stop(); return; }   // 没真唱起来（自测直接发的事件、音频没建好）：镜头不动
    // 停在半路（按住钥匙 / 停止键）：缓回全景，守盒人出来时一定是全景
    if (why !== 'end' || cam.dist < was.W.dist * 0.97 || Math.abs(wrapPi(cam.az - was.W.az)) > 0.02) go(was.W, why === 'end' ? 0.6 : 0.9, { tag: 'recv-wide' });
    else stop();
  }
  h.bus.on(h.BUS.SONG_START, (e) => { if (h.framing() === 'recv') recvBegin((e && e.laps) || 4); else rc = null; });
  h.bus.on(h.BUS.LAP, recvLap);
  h.bus.on('song:over', (e) => {
    const recv = h.framing() === 'recv';
    recvEnd(e && e.why);
    if (recv && h.present) h.present(1.5);           // 唱完缓回 TA 的那一面（和守盒人同时：它站在盒子外面的地上，不跟着岛转）
  });

  /** 手按下去：kind = 'orbit'（拖视角 / 捏合 / 滚轮）| 'hold'（刷、放、点、钥匙） */
  function touch(kind) {
    if (kind === 'orbit') {                           // 拖视角 / 捏合 / 滚轮：镜头交还给用户
      if (rc && !rc.released) rc.released = true;     // 收礼：这一首不再自动
      if (drv) stop();
    } else if (drv && !drv.hold) stop();              // 别的缓动（回到全景等）：一碰就停在此刻；凑近 / 退后：手指在屏上时停住，抬手接着走（update）
  }

  function update(dt) {
    // 收礼运镜
    if (rc) {
      const m = h.music(), sg = m && m.song && !m.song.aborted ? m.song : null;
      if (h.setStop) h.setStop(!!sg && h.keyOff());
      if (sg) rc.played = true;
      if (sg && !rc.released) {
        const now = h.now(), pos = h.pos();
        while (rc.queue.length && now >= rc.queue[0].when - 0.03) { const L = rc.queue.shift(); if (L.lap > (rc.lap ?? -1)) { rc.lap = L.lap; startLap(L, sg); } }
        // 兜底：这一圈的 lap 事件没到（实测重负载下偶尔漏一个）→ 按拍位置自己翻圈；拧满时 stage = 圈号，没拧满的按圈号近似
        const cl = Math.floor((pos - sg.lapStart) / 32);
        if (cl >= 0 && cl < (sg.laps || 4) && cl > (rc.lap ?? -1) && pos - (sg.lapStart + 32 * cl) > 0.5) { rc.lap = cl; rc.synth = (rc.synth || 0) + 1; startLap({ lap: cl, laps: sg.laps || 4, stage: Math.min(3, cl) }, sg); }
        const rit = ritOf(sg);
        if (!rc.pulled && pos >= rit) { rc.pulled = true; rc.seg = { kind: 'beat', from: snap(), to: rc.W, b0: pos, b1: Math.max(pos + 0.5, sg.end) }; }
        const p = recvPose(dt, sg, pos);
        if (p) put(outside(p));
      } else if (!sg && rc.seg && rc.seg.kind === 'time' && !rc.released) { const p = recvPose(dt, null, 0); if (p) put(outside(p)); }   // 前奏里 music 还没建好
      return;
    }
    if (!drv) return;
    if (drv.hold && h.pointers() > 0) { drv.held = true; goal.az = cam.az; goal.pol = cam.pol; goal.dist = cam.dist; goal.target.copy(cam.target); return; }   // 手指在屏上：停住
    if (drv.held) {                                   // 抬手了（中间拖过视角的话 touch 已经把它停了）：从此刻接着缓过去
      drv.held = false;
      const d = drv; d.from = snap(); d.t = 0; if (d.mk) d.to = d.mk();
    }
    const d = drv, p = d.fn(dt);
    put(outside(p));
    if (d.end && drv === d) { drv = null; if (d.onDone) d.onDone(); }
  }

  return {
    update, go, stop, touch, relayout, onResize, nearPose, widePose, shots: () => (rc ? rc.S : shots(widePose(SHOTS.wide.az, SHOTS.wide.pol))),
    onTool(t) { tool = t; manual = null; sync(); },
    onTray(open, cat) { tray = { open: !!open, cat }; sync(); },
    onState() { sync(); },
    /** 浮钮「凑近 / 退后」 */
    toggleNear() { manual = !near; sync(); },
    /** 回正（双击、换主题、仪式取景）：停掉缓动；凑近着的话记成「用户要全景」，换工具之前不再自动凑近 */
    markWide() { drv = null; if (rc) rc.released = true; if (near) { near = false; manual = false; if (h.onNear) h.onNear(false); } },
    get near() { return near; }, get busy() { return !!drv || !!rc; }, get recv() { return rc ? { kind: rc.lastKind || 'intro', released: rc.released, pulled: rc.pulled, queued: rc.queue.length, synth: rc.synth || 0 } : null; },
    get tag() { return drv ? drv.tag : null; },
  };
}
