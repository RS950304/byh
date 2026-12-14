// [edit·b3] 动手反馈（docs/编辑交互改版方案.html 第二节 2.1）：每个动作 0.1 秒内有回应、1 秒内看得出结果，抬手后痕迹再留一小会儿。
//   只听总线上的事件，自己不改盒子；粒子全借现有的池（stage.emit = 叠加发光 96 粒、fx 的软雾团 particles.soft），不新增绘制调用、不新增着色程序。
//   声音走 ctx.audio.trigger（现有的音色：kalimba / glass / drop / block / thump / celesta），落在当前曲子的调里；放歌（上弦 / 在放 / 滑停）时一律不出声。
//   触感只在支持 navigator.vibrate 的触屏上（安卓 Chrome）；iPhone Safari 没有网页震动，不依赖它。低配（ctx.LOW）粒子减半。
//
//   const touch = createTouch({ THREE, ctx, BUS, toast, busy, coarse, field });
//   每帧：touch.update(dt)；main.js 读 touch.whiteK（0..1：这一笔在「白刷」——刷的东西这里已经满了）画虚线笔刷圈、把草推得更开。
//
// 壳发的事件（main.js 标了 [edit·b3] 的几处）：
//   brush:stroke  { phase: 'start' | 'move' | 'end', tool, x, y, z, r, gain, dt, cap }   gain = 这一下底层实际改了多少（0 = 白刷）
//   prop:add（BUS.PROP_ADD）/ prop:move   放下 / 挪到新地方：落地波纹、对应的铃亮一下、轻「咚」、12 ms 震动（新放的等落地那一刻，xa.js 的 0.12 秒）
//   place:bounce  { kind, x, z, sx, sy, reason }   放不下：手指旁一枚小签 + 闷「嗒」+ 两下短震（盒子满了那句由壳说，这里不重复）
//   prop:pickup   { id, kind, x, z }   拿起：原地一圈淡脚印 + 轻的上行音 + 8 ms
//   prop:dropout  { kind, x, y, z }    拖出岛拿走：散成雪尘 + 下行音
//   undo:spots    { spots: [{ x, y, z }] }  撤销：被撤回的位置闪一圈冷白光 + 短的回退音
//   look:pick     { k, v }   换外观 / 背景：木质的一声轻敲；换礼盒款 / 钥匙柄时底座再扫一道光（k ≠ 'bg'）
//   [edit·b3] 漏项补齐：新刷的雪面亮一下（lab/terrain.js aSnowT）；小住客（ui/guest.js）、小鸟（ui/xa.js）、小松鼠（companion）落地后朝镜头看一眼：都听这里发的 touch:land
import { SWEEP } from '../../../lab/pedestal.js';   // [edit·b3] 底座扫光的 uniform（壳本来就载了 pedestal.js）

const GOLD = [1.0, 0.8, 0.45], COLD = [0.82, 0.92, 1.0];
const TRAIL_STEP = 0.12;                 // 笔迹余晖：每走这么远撒一撮
const WHITE_GAIN = 0.0025;               // 每个采样点平均改动低于这个 = 白刷
const WHITE_SEC = 0.6;                   // 连续白刷这么久出那句提示
const SETTLE_TOOLS = { grass: ['kalimba', 79, 0.32], flower: ['kalimba', 84, 0.3], snow: ['glass', 91, 0.16], water: ['drop', 86, 0.28], path: ['block', 67, 0.26], raise: ['thump', 50, 0.36], dig: ['thump', 45, 0.36], erase: ['kalimba', 84, 0.26] };
const FULL_TOOLS = new Set(['grass', 'flower', 'snow', 'water', 'path']);
const PC_OF = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

const SWEEP_T = 0.75;
export function createTouch({ THREE, ctx, BUS, toast, busy, coarse = false, field = null, sweep = SWEEP }) {
  const { bus } = ctx;
  const LOW = !!ctx.LOW, K = LOW ? 0.5 : 1;
  const n = (x) => Math.max(1, Math.round(x * K));
  let rnd = 4242;
  const R = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const glow = (cnt, fn) => { if (ctx.stage && ctx.stage.emit) ctx.stage.emit(cnt, fn); };
  const soft = (cnt, fn) => { const P = ctx.fx && ctx.fx.api && ctx.fx.api.particles; if (P) P.soft(cnt, fn); };
  if (field && field.uniforms && field.uniforms.uFreshK) field.uniforms.uFreshK.value = 1;   // 新长出来的草叶、花头 1.5 秒暖色提亮（lab/foliage.js）
  if (ctx.terrain && ctx.terrain.uFreshSnow) { ctx.terrain.freshSnow = true; ctx.terrain.uFreshSnow.value = 1; }   // [edit·b3] 新刷的雪面也亮一下（lab/terrain.js 记每格最后一次刷雪的时刻）

  // —— 声音：调内、限频、放歌时不响 ——
  let lastSnd = 0;
  function inKey(midi) {
    const t = ctx.music && ctx.music.tune, m = t && /^([A-G][#b]?)(m?)$/.exec(t.key || '');
    if (!m || PC_OF[m[1]] == null) return midi;
    const tonic = PC_OF[m[1]], scale = m[2] ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
    const ok = (x) => scale.includes((((x - tonic) % 12) + 12) % 12);
    for (let d = 0; d <= 6; d++) { if (ok(midi + d)) return midi + d; if (ok(midi - d)) return midi - d; }
    return midi;
  }
  function play(voice, midi, vel, dt = 0, force = false) {
    const a = ctx.audio;
    if (!a || !a.unlocked || busy()) return false;
    const now = a.now();
    if (!force && now - lastSnd < 0.07) return false;
    lastSnd = now;
    try { a.trigger({ voice, freq: mtof(inKey(midi)), velocity: vel, pan: 0, when: now + 0.01 + dt }); } catch (e) { return false; }
    stats.sounds++;
    return true;
  }
  function buzz(p) { if (!coarse || !navigator.vibrate) return; try { navigator.vibrate(p); stats.buzz++; } catch (e) { /* 不支持就算了 */ } }

  // —— 小签：手指旁边（放不下） ——
  const chip = document.createElement('div'); chip.id = 'placechip'; chip.setAttribute('role', 'status');
  document.body.appendChild(chip);
  let chipT = 0;
  function showChip(text, sx, sy) {
    chip.textContent = text; chip.classList.add('on');
    const w = chip.offsetWidth || 200, h = chip.offsetHeight || 30;
    const x = Math.max(8, Math.min(innerWidth - w - 8, (sx ?? innerWidth / 2) - w / 2)), y = Math.max(8, (sy ?? innerHeight / 2) - h - 48);
    chip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    clearTimeout(chipT); chipT = setTimeout(() => chip.classList.remove('on'), 1800);
  }

  // —— 粒子小件 ——
  function ring(x, y, z, cnt, r0, speed, life, col, s = 0.06, a0 = 1, lift = 0) {
    glow(cnt, (q, i) => { const a = (i / cnt) * Math.PI * 2 + R() * 0.2; q.p.set(x + Math.cos(a) * r0, y + 0.04, z + Math.sin(a) * r0); q.v.set(Math.cos(a) * speed, lift, Math.sin(a) * speed); q.g = 0; q.drag = 2.4; q.life = life; q.c.setRGB(col[0], col[1], col[2]).multiplyScalar(1.5); q.s = s; q.a0 = a0; });
  }
  function dust(x, y, z, cnt, col, rad = 0.3, up = 0.6, size = 0.14, life = 0.8) {
    soft(cnt, (q) => { const a = R() * Math.PI * 2, r = rad * (0.4 + 0.6 * R()); q.p.set(x + Math.cos(a) * r, y + 0.06, z + Math.sin(a) * r); q.v.set(Math.cos(a) * 0.5, up * (0.6 + 0.6 * R()), Math.sin(a) * 0.5); q.g = -1.4; q.drag = 2.2; q.life = life * (0.8 + 0.4 * R()); q.c.setRGB(col[0], col[1], col[2]); q.s = size * (0.8 + 0.4 * R()); q.a0 = 0.85; q.grow = 1.6; });
  }

  // —— 刷地 ——
  //   余晖：刷过的一道撒暖金细粉（橡皮用冷白），抬手后 1.2 秒内沉下去；雪落一小阵雪尘、溪流沿流向推开水纹、小路石子依次点出来；
  //   抬高 / 挖低沿笔刷边推开一圈等高线光纹；白刷：whiteK → 壳把笔刷圈画成虚线、草倒伏得更开；连续 0.6 秒出一句提示。
  let st = null, whiteK = 0, lastWhiteTip = -99, clock = 0;
  bus.on('brush:stroke', (e) => {
    if (!e) return;
    if (e.phase === 'start') {
      st = { tool: e.tool, acc: 0, extra: 0, ringT: 0, gain: 0, whiteT: 0, tipped: false, cap: false, last: [e.x, e.z], n: 0 };
      buzz(8);
      return;
    }
    if (!st) return;
    if (e.phase === 'move') {
      const dx = e.x - st.last[0], dz = e.z - st.last[1], d = Math.hypot(dx, dz);
      st.last = [e.x, e.z];
      st.gain += e.gain || 0; st.n++;
      // 白刷：在动、这一下几乎没改动
      const white = FULL_TOOLS.has(st.tool) && (e.gain || 0) < WHITE_GAIN * 9 * Math.max(0.3, (e.dt || 0.016) / 0.016);
      if (white) st.whiteT += e.dt || 0.016; else st.whiteT = Math.max(0, st.whiteT - 2 * (e.dt || 0.016));
      if (!st.tipped && st.whiteT >= WHITE_SEC && clock - lastWhiteTip > 6) { st.tipped = true; lastWhiteTip = clock; toast('这里已经长满了，换一种试试', 2.4); stats.whiteTips++; }
      if (st.tool === 'raise' && e.cap && !st.cap) { st.cap = true; toast('到顶了', 1.4); buzz([10, 50, 10]); }
      // 笔迹余晖（白刷时不撒：没有新东西）
      if (!white) {
        st.acc += d;
        const col = st.tool === 'erase' ? COLD : GOLD;
        while (st.acc >= TRAIL_STEP) {
          st.acc -= TRAIL_STEP;
          const t = st.acc / Math.max(d, 1e-4), px = e.x - dx * t, pz = e.z - dz * t;
          glow(n(3), (q) => { const a = R() * Math.PI * 2, r = e.r * 0.35 * Math.sqrt(R()); q.p.set(px + Math.cos(a) * r, e.y + 0.12 + R() * 0.08, pz + Math.sin(a) * r); q.v.set((R() - 0.5) * 0.08, 0.12 + 0.1 * R(), (R() - 0.5) * 0.08); q.g = -0.34; q.drag = 1.2; q.life = 1.4 + 0.4 * R(); q.c.setRGB(col[0], col[1], col[2]).multiplyScalar(1.7); q.s = 0.15 + 0.06 * R(); q.a0 = 1; });
          stats.trail++;
        }
        st.extra += d;
        if (st.tool === 'snow' && st.extra > 0.35) { st.extra = 0; dust(e.x, e.y, e.z, n(4), [0.96, 0.98, 1.0], e.r * 0.5, 0.9, 0.16, 0.9); }
        else if (st.tool === 'water' && st.extra > 0.3 && d > 1e-3) { st.extra = 0; const ux = dx / d, uz = dz / d; glow(n(6), (q, i) => { const side = i % 2 ? 1 : -1, k = 0.4 + 0.2 * R(); q.p.set(e.x - uz * side * 0.1, e.y + 0.04, e.z + ux * side * 0.1); q.v.set(ux * 0.9 - uz * side * k, 0.05, uz * 0.9 + ux * side * k); q.g = 0; q.drag = 2.6; q.life = 0.7; q.c.setRGB(0.7, 0.9, 1.0).multiplyScalar(1.4); q.s = 0.06; q.a0 = 0.9; }); }
        else if (st.tool === 'path' && st.extra > 0.22) { st.extra = 0; dust(e.x, e.y, e.z, n(3), [0.82, 0.68, 0.52], e.r * 0.45, 0.3, 0.1, 0.7); glow(1, (q) => { q.p.set(e.x, e.y + 0.05, e.z); q.v.set(0, 0.12, 0); q.g = 0; q.drag = 1; q.life = 0.6; q.c.setRGB(1, 0.85, 0.6).multiplyScalar(1.5); q.s = 0.07; q.a0 = 1; }); }
      }
      if (st.tool === 'raise' || st.tool === 'dig') {
        st.ringT -= e.dt || 0.016;
        if (st.ringT <= 0 && (e.gain || 0) > 0) { st.ringT = 0.35; ring(e.x, e.y, e.z, n(14), e.r * 0.85, 0.45, 0.75, st.tool === 'raise' ? GOLD : [0.75, 0.85, 1.0], 0.05, 0.85, 0.05); }
      }
      whiteK = Math.min(1, st.whiteT / 0.25);
      return;
    }
    if (e.phase === 'end') {
      const s0 = st; st = null; whiteK = 0;
      const S = SETTLE_TOOLS[s0.tool];
      if (!S || s0.gain < WHITE_GAIN * 9) return;      // 白刷 / 没刷动：只有沙沙声，没有落定音
      if (s0.tool === 'erase') { play('kalimba', 84, 0.24, 0, true); play('kalimba', 79, 0.2, 0.09, true); }   // 落定音反着放
      else if (s0.tool === 'raise' || s0.tool === 'dig') { const h = e.y || 0; play(S[0], S[1] + Math.round(Math.max(-1, Math.min(1.2, h)) * 7), S[2]); }   // 随高度升调
      else { play(S[0], S[1], S[2]); if (s0.tool === 'grass' || s0.tool === 'flower') play(S[0], S[1] + 7, S[2] * 0.6, 0.08, true); }
      stats.settles++;
    }
  });

  // —— 放下 / 挪到新地方 ——
  const pending = [];                                  // { p, at }（新放的等落地那一刻）
  function land(p, moved) {
    if (!p || p.dying || !p.g.parent) return;
    const x = p.x, z = p.z, y = p.g.position.y, foot = 0.2 * (p.fitScale || 1) * (p.uw || 1);
    ring(x, y, z, n(20), foot, 1.7, 0.75, GOLD, 0.065);                      // 脚下推开一圈金色波纹
    ring(x, y, z, n(10), foot * 0.6, 0.9, 0.6, GOLD, 0.05);                   // 里面再一圈小的
    dust(x, y, z, n(5), [0.95, 0.97, 1.0], foot, 0.5, 0.12, 0.6);            // 扬一点雪尘
    const st0 = ctx.stage;
    if (st0 && st0.bells && st0.bells.flash) { try { st0.bells.flash(Math.max(0, Math.min(7, p.band | 0)), 0.9); stats.bells++; } catch (e) { /* 铃排在改外观：亮不了就算了 */ } }   // 铃排上对应的那颗：它会在这里唱
    if (!moved && st0 && st0.flash) st0.flash({ obj: p.g, kind: p.type, color: '#ffe2a8' });   // 按种类的那一笔：小灯闪一下、小松抖雪、雪人晃一下（stage 现有的小动作）
    play('thump', moved ? 52 : 48, moved ? 0.18 : 0.26);                     // 轻轻的「咚」（它自己的试听音由 ui/song.js 照旧响）
    buzz(12);
    stats.lands++;
    bus.emit('touch:land', { id: p.id, moved });
  }
  // 只管「弹出」着放下的（p.t < 1）：打开链接 / 还原 / 撤销加回来的不弹出，不算放下。要在 xa.js 之前挂（它收到后把 p.t 置 1 接管落下）
  bus.on(BUS.PROP_ADD, (m) => {
    const p = m && ctx.props.byId(m.id);
    if (!p || p.t >= 1) return;
    pending.push({ id: m.id, at: clock + 0.12 });
  });
  bus.on('prop:move', (m) => { const p = m && ctx.props.byId(m.id); if (p) land(p, true); });

  // —— 放不下 / 拿起 / 拿走 / 撤销 / 换外观 ——
  bus.on('place:bounce', (e) => {
    if (!e) return;
    if (e.reason !== 'full') showChip('这里放不下，往旁边挪一点', e.sx, e.sy);
    play('block', 55, 0.22, 0, true);
    buzz([12, 40, 12]);
    stats.bounces++;
  });
  bus.on('prop:pickup', (e) => {
    if (!e) return;
    const y = ctx.terrain ? ctx.terrain.height(e.x, e.z) : 0;
    glow(n(14), (q, i) => { const a = (i / 14) * Math.PI * 2; q.p.set(e.x + Math.cos(a) * 0.32, y + 0.05, e.z + Math.sin(a) * 0.32); q.v.set(0, 0.02, 0); q.g = 0; q.drag = 1; q.life = 0.9; q.c.setRGB(1, 0.88, 0.62); q.s = 0.05; q.a0 = 0.6; });
    play('celesta', 79, 0.16, 0, true); play('celesta', 84, 0.13, 0.07, true);
    buzz(8);
  });
  bus.on('prop:dropout', (e) => {
    if (!e) return;
    dust(e.x, e.y ?? 0, e.z, n(14), [0.95, 0.97, 1.0], 0.35, 1.1, 0.16, 0.9);
    play('celesta', 84, 0.15, 0, true); play('celesta', 77, 0.13, 0.08, true);
  });
  bus.on('undo:spots', (e) => {
    const sp = (e && e.spots) || [];
    for (const s of sp.slice(0, 3)) ring(s.x, s.y, s.z, n(16), 0.3, 1.2, 0.6, COLD, 0.06);
    play('glass', 86, 0.12, 0, true);
  });
  // [edit·b3] 换礼盒款 / 钥匙柄：一道光从左到右扫过底座（0.75 秒，lab/pedestal.js 的 SWEEP）；换背景只有声音（背景自己有 0.4 秒交叠）
  let sweepT = -1;
  bus.on('look:pick', (e) => { play('block', 72, 0.18, 0, true); if (!e || e.k !== 'bg') { sweepT = 0; stats.sweeps++; } });

  const stats = { trail: 0, lands: 0, bells: 0, bounces: 0, settles: 0, sounds: 0, buzz: 0, whiteTips: 0, sweeps: 0 };
  return {
    update(dt) {
      clock += dt;
      for (let i = pending.length - 1; i >= 0; i--) if (pending[i].at <= clock) { const q = pending.splice(i, 1)[0]; land(ctx.props.byId(q.id), false); }
      if (sweepT >= 0 && sweep) {
        sweepT += dt;
        const u = sweepT / SWEEP_T, U = sweep.uniforms;
        if (u >= 1) { sweepT = -1; U.uSweep.value.y = 0; }
        else {
          if (ctx.renderer) ctx.renderer.getDrawingBufferSize(U.uSweepPx.value);
          const e = u * u * (3 - 2 * u);
          U.uSweep.value.x = -0.15 + 1.3 * e;                       // 屏幕横向从左外到右外
          U.uSweep.value.y = 0.55 * Math.sin(Math.PI * Math.min(1, u * 1.15));
        }
      }
    },
    get whiteK() { return whiteK; },
    get stroking() { return !!st; },
    get sweep() { return sweep ? sweep.uniforms.uSweep.value.toArray() : null; },   // [edit·b3] 自测：扫光的光带位置、强度
    stats,
    chip,
  };
}
