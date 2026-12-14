// 扩展线 A（12-02，docs/m2-contract-changes/X-A.md）：放下时轻弹 + 一小撮粒子、小鸟的动作、灯串放不下时的提示。
// 自成一块，main.js 只留标了「[xA]」的几处钩子（创建一次 + ui 挂载的 update 里调一次 + 工具 / builder 登记）。
//
//   const xa = createXA({ THREE, ctx, hang, preview });
//   每帧（在 updateProps 之后）：xa.update(dt, now, pos)
//
// 1 放下轻弹（每次放成功：新放的、挪到新地方的）：
//   新放的：从 0.4 高处缩着落下（0.12 秒）→ 着地压扁、回弹两下（0.4 秒）；挪的：只压扁回弹。全程只改 p.g 的缩放和高度，结束时缩放回到 p.fitScale。
//   新放的那件把壳的弹出（p.t）直接置 1、由这里接管（同一条曲线，不叠两层）。挂着的（树顶星、灯串、落在宿主上的小鸟）不弹：它们有自己的挂上动作。
//   着地那一刻按脚下有效地面喷一小撮：雪 = 雪粉、花 = 花瓣、水 = 水珠、路 = 尘、草 = 草屑、冰 = 冷光点。
//   粒子全借现有的池（C1 的软雾团 ctx.fx.api.particles.soft、stage 的发光池 stage.emit），不新增绘制调用、不新增着色程序。
// 2 小鸟：落脚点每帧跟着宿主（hang.seatLocal）；新放 / 换宿主 / 宿主变了落脚点 = 飞过去（弧线 + 扇翅）；
//   闲着：转头、眨眼、在地上偶尔蹦一下；歌经过它（播放中拍位置跨过它的拍，挂着的晚半拍）= 飞起来一圈再落回。落在枝头时抖下一点雪。
// 3 灯串放不下（没指到小松）：虚影染红弹一下 + 一句提示（壳的 place:bounce 事件）。
import { BUS } from '../contract.js';

const FOOT = { tree: 0.55, stone: 0.32, lamp: 0.26, snowman: 0.42, gift: 0.36, star: 0.2, lily: 0.2, guest: 0.34, bird: 0.12, lights: 0.3, squirrel: 0.3, cottage: 0.8, plum: 0.5 };   // [scene·r2]
const DROP = 0.12, SETTLE = 0.42, DROP_H = 0.4;

export function createXA({ THREE, ctx, hang, preview }) {
  const { bus } = ctx;
  const anims = new Map();          // 立件 → { t, drop, puffed }
  const _c = new THREE.Color(), _c2 = new THREE.Color(), _v = new THREE.Vector3();
  let rnd = 9871;
  const R = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);

  // —— 1 放下轻弹 ——
  bus.on(BUS.PROP_ADD, (m) => {
    const p = m && ctx.props.byId(m.id);
    if (!p || p.t >= 1 || p.type === 'lights' || hang.isHung(p)) return;   // 打开链接 / 还原（不弹出）、挂着的：不管
    p.t = 1;                                                                // 接管壳的弹出
    anims.set(p, { t: 0, drop: true, puffed: false });
  });
  // [edit·b3] 落地（fx/touch.js 的 touch:land）后朝镜头看一眼：闲着时头的目标换成镜头，停 1.2 秒，之后接着平时一下一下地转头
  const glance = new Map();
  bus.on('touch:land', (e) => { const p = e && ctx.props.byId(e.id); if (p && p.type === 'bird') glance.set(p.id, 1.2); });
  bus.on('prop:move', (m) => {
    const p = m && ctx.props.byId(m.id);
    if (!p || p.type === 'lights' || hang.isHung(p)) return;
    anims.set(p, { t: DROP, drop: false, puffed: false });
  });
  function updateLand(dt) {
    for (const [p, a] of anims) {
      if (p.dying || !p.g.parent) { anims.delete(p); continue; }
      a.t += dt;
      const fs = p.fitScale || 1, ux = p.uw || 1, uy = p.uh || 1;   // [resize·r12] 用户调的宽 / 高（壳的 p.uw / p.uh = 整体 × 宽、整体 × 高）乘在 fitScale 上
      // [fixlight] 顶着罩的立件（壳的 p.tight：再大 8% 就碰玻璃）：落下时不从高处落、着地后不往上拉长，整个动作都在罩内
      if (a.t < DROP) {                                          // 缩着落下
        const u = a.t / DROP, e = 1 - (1 - u) * (1 - u);
        const s = 0.5 + 0.5 * e;
        p.g.scale.set(fs * ux * s * 0.97, fs * uy * s * (p.tight ? 1 : 1.06), fs * ux * s * 0.97);
        if (!p.tight) p.g.position.y += DROP_H * (1 - u * u);
        continue;
      }
      if (!a.puffed) { a.puffed = true; puff(p); }
      const tau = a.t - DROP;
      if (tau >= SETTLE) { p.g.scale.set(fs * ux, fs * uy, fs * ux); anims.delete(p); continue; }
      const q = Math.exp(-tau * 9) * Math.cos(tau * 24);         // 着地压扁 → 回弹 → 停
      const w = p.tight ? Math.min(1, 1 + 0.09 * q) : 1 + 0.09 * q, hy = p.tight ? Math.min(1, 1 - 0.17 * q) : 1 - 0.17 * q;
      p.g.scale.set(fs * ux * w, fs * uy * hy, fs * ux * w);
    }
  }
  // [placeFeel] E-p3：放下 / 挪到地面的落地声，和上面的轻弹 + 粒子同一刻（着地）。挂上的不在这里（hang 自己有声音）。
  //   music 只在第一次手势解锁音频之后才建（壳的 unlockAudio）：没解锁 = ctx.music 为空或上下文没在跑 → 不出声；70 ms 间隔由 music 自己守
  const FEEL_GROUND = new Set(['grass', 'flower', 'snow', 'water', 'path', 'ice']);
  let feelN = 0;
  function landSound(kind, type) {
    const m = ctx.music;
    if (!m || typeof m.placeFeel !== 'function' || !(ctx.audio && ctx.audio.unlocked)) return;
    try { if (m.placeFeel(kind, FEEL_GROUND.has(type) ? type : 'none')) feelN++; } catch (e) { /* 声音不影响放下 */ }
  }
  const soft = () => (ctx.fx && ctx.fx.api && ctx.fx.api.particles) || null;
  const glow = (n, fn) => { if (ctx.stage && ctx.stage.emit) ctx.stage.emit(n, fn); };
  /** 着地一小撮：按脚下有效地面（放之前的求值结果 = 玩家看到放在什么上面） */
  function puff(p) {
    const x = p.x, z = p.z, y = p.g.position.y + 0.1, rad = (FOOT[p.type] || 0.3) * (p.fitScale || 1) * (p.uw || 1);   // [resize·r12]
    const gt = ctx.sampleGround ? ctx.sampleGround(x, z) : { type: 'grass' };
    landSound(p.type, gt.type);                                // [placeFeel] 着地那一下的落地声（E-p3）
    const P = soft();
    const ring = (q, sp, up) => { const a = R() * Math.PI * 2, r = rad * (0.7 + 0.4 * R()); q.p.set(x + Math.cos(a) * r, y, z + Math.sin(a) * r); q.v.set(Math.cos(a) * sp * (0.6 + 0.6 * R()), up * (0.6 + 0.6 * R()), Math.sin(a) * sp * (0.6 + 0.6 * R())); };
    switch (gt.type) {
      case 'snow':     // 雪粉：一圈往外扬、慢慢落（雪上白对白，所以团大一点、浓一点，往上扬过立件的脚）
        if (P) P.soft(16, (q) => { ring(q, 1.1, 0.9); q.g = -1.6; q.drag = 2.4; q.life = 0.75 + 0.3 * R(); q.c.setRGB(0.95, 0.97, 1.0); q.s = 0.2 + 0.12 * R(); q.a0 = 0.95; q.grow = 1.7; });
        glow(5, (q) => { ring(q, 0.8, 0.9); q.g = -1.2; q.drag = 2; q.life = 0.5 + 0.2 * R(); q.c.setRGB(0.85, 0.9, 1.0).multiplyScalar(0.9); q.s = 0.04; q.a0 = 0.9; });
        break;
      case 'flower': { // 花瓣：浅粉、奶黄、淡紫、白，往上蹦一下再飘落（不用饱和红）
        const cols = [[1.0, 0.8, 0.86], [1.0, 0.95, 0.75], [0.86, 0.8, 1.0], [1.0, 0.98, 0.95]];
        if (P) P.soft(14, (q, i) => { ring(q, 0.7, 1.6); q.g = -2.4; q.drag = 1.5; q.life = 0.95 + 0.35 * R(); const c = cols[i % cols.length]; q.c.setRGB(c[0], c[1], c[2]); q.s = 0.14 + 0.05 * R(); q.a0 = 1; q.grow = 1; q.sway = 0.22; });
        break;
      }
      case 'water':    // 水珠：一圈亮的小水珠往上溅、落回（发光池：暗水面上看得见）+ 一点水雾
        glow(12, (q) => { ring(q, 0.55, 2.0); q.g = -7.5; q.drag = 0.5; q.life = 0.45 + 0.15 * R(); q.c.setRGB(0.7, 0.88, 1.0).multiplyScalar(1.4); q.s = 0.075 + 0.03 * R(); q.a0 = 1; });
        if (P) P.soft(12, (q) => { ring(q, 0.5, 1.9); q.g = -7; q.drag = 0.5; q.life = 0.5 + 0.15 * R(); q.c.setRGB(0.86, 0.95, 1.0); q.s = 0.09 + 0.04 * R(); q.a0 = 1; q.grow = 0.7; });
        break;
      case 'path':     // 尘：暖沙色的一团低低散开
        if (P) P.soft(14, (q) => { ring(q, 0.8, 0.35); q.g = 0.05; q.drag = 2.0; q.life = 0.9 + 0.3 * R(); q.c.setRGB(0.8, 0.66, 0.5); q.s = 0.2 + 0.1 * R(); q.a0 = 0.75; q.grow = 2.0; });
        break;
      case 'grass':    // 草屑：几片小绿叶蹦起来落下 + 一点浅尘
        if (P) P.soft(12, (q) => { ring(q, 0.6, 1.3); q.g = -4; q.drag = 1.6; q.life = 0.6 + 0.2 * R(); _c.setRGB(0.6, 0.8, 0.45).lerp(_c2.setRGB(0.9, 0.88, 0.55), R()); q.c.copy(_c); q.s = 0.11 + 0.04 * R(); q.a0 = 1; q.grow = 1; });
        if (P) P.soft(4, (q) => { ring(q, 0.6, 0.3); q.g = 0; q.drag = 2.2; q.life = 0.7; q.c.setRGB(0.85, 0.85, 0.72); q.s = 0.18; q.a0 = 0.35; q.grow = 1.8; });
        break;
      case 'ice':      // 冰：冷光点沿冰面滑开 + 一点霜雾
        glow(10, (q) => { ring(q, 0.9, 0.25); q.g = 0; q.drag = 2.2; q.life = 0.5 + 0.2 * R(); q.c.setRGB(0.75, 0.88, 1.0).multiplyScalar(1.5); q.s = 0.075; q.a0 = 1; });
        if (P) P.soft(12, (q) => { ring(q, 1.2, 0.25); q.g = -0.4; q.drag = 2.6; q.life = 0.7 + 0.2 * R(); q.c.setRGB(0.97, 0.99, 1.0); q.s = 0.2 + 0.1 * R(); q.a0 = 1; q.grow = 1.6; });
        break;
      default: break;
    }
  }

  // —— 2 小鸟 ——
  const B = new WeakMap();
  const lerp3 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  function startFlight(k, to, arc, dur, spin = 0) { k.fly = { from: k.seat.slice(), to: to.slice(), t: 0, dur, arc, spin }; }
  function sift(p, k) {                                        // 落在枝头 / 帽顶：抖下一点雪
    const P = soft();
    if (!P) return;
    _v.set(k.seat[0], k.seat[1], k.seat[2]); p.g.localToWorld(_v);
    P.soft(6, (q) => { q.p.set(_v.x + (R() - 0.5) * 0.25, _v.y - 0.02, _v.z + (R() - 0.5) * 0.25); q.v.set((R() - 0.5) * 0.3, -0.1, (R() - 0.5) * 0.3); q.g = -1.1; q.drag = 1.2; q.life = 0.9 + 0.3 * R(); q.c.setRGB(0.92, 0.95, 1.0); q.s = 0.05 + 0.03 * R(); q.a0 = 0.6; q.grow = 1.2; });
  }
  function updateBirds(dt, now, pos) {
    const m = ctx.music, playing = !!m && m.state === 'playing';
    for (const p of ctx.props.list()) {
      if (p.type !== 'bird' || !p.g.userData.applyState) continue;
      const ud = p.g.userData;
      const host = hang.hostOf(p);
      const target = host ? hang.seatLocal(p, host, _v).toArray() : [0, 0, 0];
      let k = B.get(p);
      if (!k) {
        k = { seat: target.slice(), host: host ? host.id : null, fly: null, yaw: null, yawTo: 0, side: p.id % 2 ? 1 : -1, hy: 0, hyTo: 0, hp: 0, hpTo: 0, headT: 0.5, blinkT: 1 + 3 * R(), blink: 0, hopT: 2 + 4 * R(), hop: 0, lap: null, landed: true };
        B.set(p, k);
        if (anims.has(p) || p.t < 1) {                         // 新放下：从上面飞下来落脚（在地上的那份轻弹交给上面的 land）
          if (host) { k.seat = [target[0], target[1] + 0.7, target[2] - 0.3]; startFlight(k, target, 0.15, 0.55); k.landed = false; }
        }
      }
      // 宿主换了 / 落脚点挪远了（树顶来了一颗星 → 挪到枝头）：飞过去；小幅跟随（灯笼摆、雪人转头）直接贴住
      const hid = host ? host.id : null;
      if (!k.fly) {
        const d = dist3(k.seat, target);
        if (hid !== k.host || d > 0.08) { startFlight(k, target, 0.25 + 0.15 * Math.min(2, d), Math.min(0.9, 0.35 + 0.12 * d)); k.landed = false; }
        else k.seat = target;
      } else k.fly.to = hid === k.host ? target : k.fly.to;
      k.host = hid;
      // 歌经过它：拍位置跨过它的拍（挂着的晚半拍，和宿主一唱一答），飞起来绕一小圈再落回
      if (playing && pos != null) {
        const lap = Math.floor((pos - p.step - (host ? 0.5 : 0)) / 32);
        if (k.lap != null && lap > k.lap && !k.fly) { startFlight(k, target, 0.55, 0.95, (R() < 0.5 ? -1 : 1) * 0.45); k.landed = false; }
        k.lap = lap;
      } else k.lap = null;
      // 飞
      let flap = 0, hop = 0, tilt = 0;
      if (k.fly) {
        const f = k.fly;
        f.t += dt;
        const u = Math.min(1, f.t / f.dur), e = u * u * (3 - 2 * u);
        const s = lerp3(f.from, f.to, e);
        s[1] += f.arc * Math.sin(Math.PI * u);
        if (f.spin) { const a = f.spin * Math.sin(Math.PI * u); s[0] += Math.sin(u * Math.PI * 2) * a; s[2] += (1 - Math.cos(u * Math.PI * 2)) * a * 0.5; }
        k.seat = s;
        flap = 0.5 + 0.5 * Math.sin(f.t * Math.PI * 2 * 9);
        tilt = -0.25 * Math.sin(Math.PI * u);
        if (u >= 1) { k.fly = null; k.seat = target; if (!k.landed) { k.landed = true; if (host) sift(p, k); } }
      } else {
        // 闲着：转头（一下一下地转，不是平滑地扫）、眨眼、在地上偶尔蹦一下转个身
        k.headT -= dt;
        const gl = glance.get(p.id) || 0;
        if (gl > 0) {                                     // [edit·b3] 看镜头：头的目标 = 镜头在它本地的方位（减去身子的转角）
          if (gl - dt > 0) glance.set(p.id, gl - dt); else { glance.delete(p.id); k.headT = 0.3; }
          _v.copy(ctx.camera.position); p.g.worldToLocal(_v);
          const nk = ud.neck || [0, 0.1, 0], dx = _v.x - k.seat[0] - nk[0], dy = _v.y - k.seat[1] - nk[1], dz = _v.z - k.seat[2] - nk[2], a = Math.atan2(dx, dz) - (k.yaw ?? 0);
          k.hyTo = Math.max(-1.5, Math.min(1.5, Math.atan2(Math.sin(a), Math.cos(a)))); k.hpTo = Math.max(-0.55, Math.min(0.45, -Math.atan2(dy, Math.hypot(dx, dz))));
        } else if (k.headT <= 0) { k.headT = 0.7 + 2.4 * R(); k.hyTo = (R() - 0.5) * 1.4; k.hpTo = (R() - 0.6) * 0.5; }
        k.hopT -= dt;
        if (k.hopT <= 0) { k.hopT = host ? 5 + 6 * R() : 3 + 5 * R(); k.hop = 0.001; k.yawTo = (R() - 0.5) * 0.7; if (R() < 0.3) k.side = -k.side; }
        if (k.hop > 0) {
          k.hop += dt / 0.24;
          if (k.hop >= 1) k.hop = 0; else { hop = (host ? 0.03 : 0.07) * Math.sin(Math.PI * k.hop); flap = host ? 0 : 0.25 * Math.sin(Math.PI * k.hop); }
        }
      }
      k.blinkT -= dt;
      if (k.blinkT <= 0) { k.blink = 0.14; k.blinkT = 1.8 + 4 * R(); }
      if (k.blink > 0) k.blink = Math.max(0, k.blink - dt);
      const kh = 1 - Math.exp(-dt * 16);
      k.hy += (k.hyTo - k.hy) * kh; k.hp += (k.hpTo - k.hp) * kh;
      // 身子四分之三侧对着镜头（像小狐狸、雪人那样，脸和胸朝外），蹦一下时左右换一换；转身走最近的那边
      _v.copy(ctx.camera.position); p.g.worldToLocal(_v);
      const face = Math.atan2(_v.x - k.seat[0], _v.z - k.seat[2]) + k.side * 0.55 + k.yawTo;
      if (k.yaw == null) k.yaw = face;
      const dy = Math.atan2(Math.sin(face - k.yaw), Math.cos(face - k.yaw));
      k.yaw += dy * (1 - Math.exp(-dt * (k.hop > 0 || k.fly ? 12 : 3)));
      ud.applyState({ seat: k.seat, headYaw: k.hy, headPitch: k.hp, blink: k.blink > 0 ? 1 : 0, flap, hop, yaw: k.yaw, tilt });
    }
    void now;
  }

  // —— 3 灯串放不下：虚影染红 + 一句提示 ——
  const toastEl = document.getElementById('toast');
  let toastT = 0;
  function toast(msg, sec = 2.6) { if (!toastEl) return; toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), sec * 1000); }
  bus.on('place:bounce', (m) => {
    if (!m || m.kind !== 'lights' || m.reason === 'full') return;
    const G = preview && preview.ghosts && preview.ghosts.lights;
    if (G) { G.g.visible = true; for (const mm of G.mats) { mm.color.set('#ff8a5c'); mm.opacity = 0.42; } }
    toast('灯串要缠在小松上：指着一棵小松再松手');
  });

  // —— 4 灯串和奇观灯串：树被点亮 / 成节日树 / 平安夜时，光点（C2）落在这串灯珠外侧，灯珠自己退到 0.4 亮，颜色交给光点（红金、冷白） ——
  const G = new WeakMap();
  function updateLights(dt) {
    const res = ctx.getResult ? ctx.getResult() : null;
    for (const p of ctx.props.list()) {
      if (p.type !== 'lights' || !p.g.userData.applyState) continue;
      const host = hang.hostOf(p);
      const hs = host && res && res.propStates[host.id];
      const taken = !!(hs && (hs.states.includes('lit') || hs.states.includes('festive')));
      const want = taken ? 0.4 : 1;
      let g = G.get(p); if (g == null) g = want;
      g += (want - g) * (1 - Math.exp(-dt / 0.35));
      G.set(p, g);
      p.g.userData.applyState({ glow: g });
    }
  }

  return ctx.xa = {
    update(dt, now, pos) { updateLand(dt); updateBirds(dt, now, pos); updateLights(dt); },
    stats: () => ({ landing: anims.size, feel: feelN }),   // [placeFeel] feel = 响了几下落地声
    puff,   // 自测 / 截图
  };
}
