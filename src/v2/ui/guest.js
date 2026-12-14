// 小住客当听众（G）：设计稿 §5（只做「看向正在响的东西」，不出声）；接法照 docs/m2-contract-changes/D2.md。
//   - 音乐转起来：约 0.6 秒从蜷着坐起来（pose 0 → 1）；停了再蜷回去。
//   - 收到 prop 事件（到点那一刻）：头转向那件立件的上方，看 1.6 秒后回正；它自己的 prop（silent）不转头，只竖一下耳朵。
//   - 头是虚拟件（parts.head = null），一律走 builder 的 lookAt(target, k) / applyState。雪人看灯（炉边）归 C1。
// [xB] 12-02 R9 性格（求值器给的状态，docs/m2-contract-changes/X-B.md）：
//   - doze（N20 靠灯睡，优先）：一直蜷着（放歌也不起来），脸朝灯那边蹭一点，慢慢呼吸（约 3.4 秒一口），朝灯那一侧的毛被灯烘暖
//     （kit 的 uInner 内部暖光，只改 uniform）；它那盏灯唱的时候耳朵抖一下。
//   - watch（N21 看雪人）：坐起来（停着也坐着），一直看着那个雪人；雪人对望时（总线 gaze:beat）跟着雪人的视线看向对面那个，
//     0.9 秒后再看回来；雪人唱的时候竖耳朵。
//   - 都没有：原样（上面三条）。
//   - 换姿态等 fx 的首演开始（fx.phaseOf(N20/N21:id) 是 playing / resident）；fx 没挂时按结果立即换。
import * as THREE from 'three';
import { BUS } from '../contract.js';

const BREATH_T = 3.4;     // 一口气（秒）
const WARM_K = 0.32;      // 朝灯一侧的暖光强度（kit uInner.w）
const WATCH_CAP = 1.4;
const GLANCE_T = 1.4;     // [edit·b3] 落地后看镜头多久（秒）    // [xB] 看雪人转身：离朝相机最多 ≈ 80°（侧身，脸、耳朵、吻部轮廓都在画面里）
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function initGuests(ctx) {
  const { bus } = ctx;
  const pending = [];                 // { when, id, kind }
  const gazes = [];                   // [xB] { when, id, other }：雪人对望的一问一答
  let look = null;                    // { id, until }
  let pose = 0, ear = 0;
  const tgt = new THREE.Vector3(), _w = new THREE.Vector3(), _l = new THREE.Vector3();
  const per = new Map();              // [xB] 小住客 id → { pose, breath, warm, follow: { id, until } }
  bus.on(BUS.MUSIC, (e) => { if (e.type === 'prop') pending.push({ when: e.when, id: e.id, kind: e.kind }); });
  bus.on(BUS.SONG_END, () => { pending.length = 0; gazes.length = 0; });
  bus.on(BUS.GAZE_BEAT || 'gaze:beat', (e) => { if (e) gazes.push({ when: e.when ?? 0, id: e.id, other: e.other }); });   // [xB]
  const glance = new Map();           // [edit·b3] 刚落地（fx/touch.js 的 touch:land）：坐起来朝镜头看一眼，id → 剩下的秒数
  bus.on('touch:land', (e) => { if (e && e.id != null) glance.set(e.id, GLANCE_T); });
  /** [xB] 这只小住客现在的性格：'doze' | 'watch' | null，以及对象 id */
  function modeOf(p) {
    const ps = ctx.getResult?.()?.propStates?.[p.id];
    if (!ps) return [null, null];
    const ph = (rid) => { const f = ctx.fx?.phaseOf; if (!f) return true; const s = f(`${rid}:${p.id}`); return s === 'playing' || s === 'resident'; };
    if (ps.states.includes('doze') && ph('N20')) return ['doze', ps.partner.doze];
    if (ps.states.includes('watch') && ph('N21')) return ['watch', ps.partner.watch];
    return [null, null];
  }
  const topOf = (q, k = 0.8) => tgt.set(q.x, q.g.position.y + (q.g.userData.lightY || q.g.userData.height || 0.6) * k * (q.g.scale.y || 1), q.z);   // [resize·r12] 高按 y 缩放
  return {
    update(dt, now) {
      const guests = ctx.props.list().filter((p) => p.type === 'guest' && p.g.userData.applyState);
      if (!guests.length) { pending.length = 0; gazes.length = 0; return; }
      const m = ctx.music, playing = !!m && (m.state === 'playing' || m.state === 'starting' || m.state === 'pausing' || m.state === 'paused');
      pose += ((playing ? 1 : 0) - pose) * (1 - Math.exp(-dt * 5));
      const heard = [];                                 // 这一帧到点的 prop 事件（[xB] 各只小住客按自己的性格各自处理）
      for (let i = pending.length - 1; i >= 0; i--) {
        const e = pending[i];
        if (e.when > now) continue;
        pending.splice(i, 1);
        heard.push(e);
        if (e.kind === 'guest') ear = 1; else look = { id: e.id, until: now + 1.6 };
      }
      const gz = [];
      for (let i = gazes.length - 1; i >= 0; i--) if (gazes[i].when <= now) { gz.push(gazes[i]); gazes.splice(i, 1); }
      ear = Math.max(0, ear - dt * 2.5);
      const lp = look && now < look.until ? ctx.props.byId(look.id) : null;
      const k = 1 - Math.exp(-dt * 6);
      for (const p of guests) {
        const u = p.g.userData;
        const [mode, oid] = modeOf(p);
        const o = oid != null ? ctx.props.byId(oid) : null;
        const s = per.get(p.id) || (per.set(p.id, { pose, breath: 0, warm: 0, ear: 0, follow: null, mesh: p.g.children.find((c) => c.isMesh) || null }), per.get(p.id));
        if (!s.mesh || !s.mesh.parent) s.mesh = p.g.children.find((c) => c.isMesh) || null;
        // 姿态：睡 = 蜷；看 = 坐；否则跟着歌
        const gl = glance.get(p.id) || 0;                // [edit·b3] 落地后看镜头一眼（睡着的只抬一下头：姿态不变，头的转角受蜷着的限幅）
        if (gl > 0) { if (gl - dt > 0) glance.set(p.id, gl - dt); else glance.delete(p.id); }
        const want = mode === 'doze' ? 0 : mode === 'watch' ? 1 : playing || gl > 0 ? 1 : 0;
        s.pose += (want - s.pose) * (1 - Math.exp(-dt * (mode ? 2.5 : 5)));
        // 耳朵：自己的过线竖一下；睡着时它那盏灯唱、看雪人时那个雪人唱，也竖一下
        for (const e of heard) if (o && e.id === o.id) s.ear = 1;
        s.ear = Math.max(0, s.ear - dt * 2.5);
        const earV = Math.max(ear, s.ear);
        const earBase = mode === 'doze' ? 0.18 : 0.35;
        u.applyState({ pose: s.pose, ear: earV > 0 ? earBase + (1 - earBase) * earV * (mode === 'doze' ? 0.6 : 1) : earBase });
        // 视线
        let tg = null;
        if (mode === 'doze' && o) tg = topOf(o, 0.15);                         // 蜷着脸往灯那边蹭（姿态限幅 ±0.35）
        else if (mode === 'watch' && o) {
          for (const g of gz) if (g.id === o.id || g.other === o.id) s.follow = { id: g.id === o.id ? g.other : g.id, until: now + 0.9 };
          const f = s.follow && now < s.follow.until ? ctx.props.byId(s.follow.id) : null;
          tg = topOf(f || o, 0.85);
        } else if (lp && lp !== p) tg = topOf(lp, 0.8);
        if (gl > 0.25 && mode !== 'watch') tg = tgt.copy(ctx.camera.position);   // [edit·b3] 最后 0.25 秒放回去
        // [xB] 看雪人：整只转身朝雪人（协调人复审：要一眼看出在看谁）。朝向上限按开始看时的相机定：
        //   离「朝相机」最多 WATCH_CAP，免得整个背对镜头；剩下的由头补。约 0.6 秒转到位；链接里的朝向 p.yaw 不动
        let bodyWant = 0;
        if (mode === 'watch' && o) {
          if (s.camYaw == null) { const c = ctx.camera.position; s.camYaw = Math.atan2(c.x - p.x, c.z - p.z); }
          const face = Math.atan2(o.x - p.x, o.z - p.z), d = wrapA(face - s.camYaw);
          bodyWant = wrapA(s.camYaw + Math.max(-WATCH_CAP, Math.min(WATCH_CAP, d)) - p.yaw);
        } else s.camYaw = null;
        s.body = (s.body || 0) + wrapA(bodyWant - (s.body || 0)) * (1 - Math.exp(-dt * 5));
        if (Math.abs(s.body) < 1e-4 && !bodyWant) s.body = 0;
        if (Math.abs(p.g.rotation.y - (p.yaw + s.body)) > 1e-5) { p.g.rotation.y = p.yaw + s.body; p.g.updateMatrixWorld(); }
        if (u.lookAt) u.lookAt(tg, mode === 'doze' ? 1 - Math.exp(-dt * 1.5) : k);
        // 呼吸（睡着时明显一点）：只缩放网格，不动组（组的缩放归壳的放下 / 长大动画）
        const bk = mode === 'doze' ? 1 : 0;
        s.breath += (bk - s.breath) * (1 - Math.exp(-dt * 2));
        if (s.mesh) {
          if (s.base == null) s.base = s.mesh.scale.x;
          const b = s.breath * Math.sin((now * Math.PI * 2) / BREATH_T);
          s.mesh.scale.set(s.base * (1 + 0.012 * b), s.base * (1 + 0.035 * b), s.base * (1 + 0.012 * b));
          // 朝灯一侧被烘暖：kit 的内部暖光 uInner（网格本地坐标的一点 + 强度），放在身子朝灯那一侧
          const U = s.mesh.material?.userData?.U;
          s.warm += ((mode === 'doze' && o ? 1 : 0) - s.warm) * (1 - Math.exp(-dt * 1.5));
          if (U && U.uInner) {
            if (s.warm > 0.002 && o) {
              _l.set(o.x, p.g.position.y + 0.3, o.z);
              _w.set(p.x, p.g.position.y + 0.25, p.z);
              _l.sub(_w).setY(0).normalize().multiplyScalar(0.32).add(_w);
              s.mesh.worldToLocal(_l);
              U.uInner.value.set(_l.x, _l.y, _l.z, WARM_K * s.warm);
            } else if (U.uInner.value.w !== 0) U.uInner.value.w = 0;
          }
        }
      }
      for (const id of per.keys()) if (!guests.some((p) => p.id === id)) per.delete(id);
    },
  };
}
