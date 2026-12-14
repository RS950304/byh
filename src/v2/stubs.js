// 桩模块：music / stage 没交付（目录里没有 index.js + README.md）时用，接口照 docs/m1-brief.md。
// 桩只求「接线能验」：时钟、状态、事件、上弦、过线都是真的；声音和画面是最简单的占位。
import * as THREE from 'three';

const LAP = [16, 12, 9];
const STEPS = 32;

// —— 分段时钟：段内速率线性变化（与音乐组 clock.js 同思路） ——
function makeClock() {
  let segs = [{ t0: -1e9, p0: 0, r0: 0, a: 0 }];
  const seg = (t) => { for (let i = segs.length - 1; i >= 0; i--) if (segs[i].t0 <= t) return segs[i]; return segs[0]; };
  const posAt = (t) => { const s = seg(t), d = Math.max(0, t - s.t0); return s.p0 + s.r0 * d + 0.5 * s.a * d * d; };
  const rateAt = (t) => { const s = seg(t); return Math.max(0, s.r0 + s.a * Math.max(0, t - s.t0)); };
  function ramp(tc, rTo, beats) {
    const p = posAt(tc), r = rateAt(tc);
    segs = segs.filter((s) => s.t0 < tc);
    if (!segs.length) segs.push({ t0: -1e9, p0: p, r0: 0, a: 0 });
    if (r + rTo <= 0 || Math.abs(rTo - r) < 1e-9) { segs.push({ t0: tc, p0: p, r0: rTo, a: 0 }); return tc; }
    const D = (2 * beats) / (r + rTo);
    segs.push({ t0: tc, p0: p, r0: r, a: (rTo - r) / D });
    segs.push({ t0: tc + D, p0: p + beats, r0: rTo, a: 0 });
    return tc + D;
  }
  /** 拍位置 p 的到达时刻（二分；到不了返回 Infinity） */
  function timeAt(p, tFrom, tTo) {
    if (posAt(tTo) < p) return Infinity;
    let a = tFrom, b = tTo;
    for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (posAt(m) < p) a = m; else b = m; }
    return b;
  }
  return { posAt, rateAt, ramp, timeAt };
}

const PENTA = [60, 62, 64, 67, 69, 72, 74, 76];
const VOICE = { tree: 'marimba', stone: 'block', lamp: 'celesta', snowman: 'glass' };
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

export function createStubMusic(audio) {
  const clock = makeClock();
  let score = { ground: null, props: [], speed: 1 };
  let speed = 1, state = 'idle', fns = [], lastScan = null, timer = null, tState = 0;
  const rate = () => STEPS / LAP[speed];
  const now = () => audio.now();
  const emit = (e) => { for (const f of fns) { try { f(e); } catch (err) { console.error(err); } } };
  function scan() {
    const t = now(), ahead = t + 0.12;
    if (lastScan === null) lastScan = t;
    const p0 = clock.posAt(lastScan), p1 = clock.posAt(ahead);
    for (let b = Math.floor(p0) + 1; b <= Math.floor(p1); b++) {
      const when = clock.timeAt(b, lastScan, ahead);
      const step = ((b % STEPS) + STEPS) % STEPS;
      const hits = score.props.filter((p) => p.step === step);
      for (const p of hits) {
        audio.trigger({ voice: VOICE[p.kind] || 'bell', freq: mtof(PENTA[p.band]), velocity: 0.7, when });
        emit({ type: 'prop', id: p.id, kind: p.kind, band: p.band, step, when });
      }
      if (step % 4 === 0) {
        const th = ((step + 2) * 2 * Math.PI) / STEPS;
        const ground = score.ground ? score.ground.sample(4.0, th) : { type: 'none', terrace: false };
        emit({ type: 'seg', seg: step / 4, ground, chord: null, when });
        if (!score.props.length && step === 0) { audio.trigger({ voice: 'block', freq: mtof(48), velocity: 0.25, when }); emit({ type: 'tick', when }); }
      }
    }
    lastScan = ahead;
    if (state === 'pausing' && t >= tState) state = 'paused';
    if (state === 'stopping' && t >= tState) { state = 'idle'; stopTimer(); }
  }
  const startTimer = () => { if (!timer) { lastScan = null; timer = setInterval(scan, 25); } };
  const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } };
  return {
    stub: true,
    setScore(s) { score = s; if (s && Number.isInteger(s.speed)) speed = s.speed; },
    windUp(n = 1) {
      if (state === 'idle') state = 'winding';
      for (let k = 0; k < n; k++) audio.fx('ratchet', { when: now() + k * 0.14 });
      return new Promise((r) => setTimeout(r, n * 140));
    },
    start() {
      const t = now();
      clock.ramp(t, rate() / 1.9, 0);
      clock.ramp(t + 1e-6, rate(), 8);
      state = 'playing'; startTimer();
    },
    pause() { if (state !== 'playing') return; tState = clock.ramp(now(), 0, 2); state = 'pausing'; },
    resume() { if (state !== 'paused' && state !== 'pausing') return; clock.ramp(now(), rate(), 2); state = 'playing'; },
    stop() { if (state === 'idle') return; tState = clock.ramp(now(), 0, 3); state = 'stopping'; },
    settle() { if (state === 'stopping') { clock.ramp(now(), 0, 0); state = 'idle'; stopTimer(); } },
    setSpeed(i) { speed = i; if (state === 'playing') clock.ramp(now(), rate(), 2); },
    pos(t = now()) { return clock.posAt(t); },
    get state() { return state; },
    onEvent(fn) { fns.push(fn); return () => { fns = fns.filter((f) => f !== fn); }; },
    preview(kind, band) { audio.trigger({ voice: VOICE[kind] || 'bell', freq: mtof(PENTA[band]), velocity: 0.35 }); },
  };
}

// —— 桩 stage：一道铜经线 + 8 颗珠（只为看得见接线），落光用一根细圆柱代替 ——
const BEAD_C = { idle: new THREE.Color('#8a6428'), lit: new THREE.Color('#ffd27a'), flash: new THREE.Color('#fff6dc') };
const GROUND_C = { grass: '#8fcf6a', snow: '#e8f2ff', water: '#6cc6e0', path: '#e8a35c', flower: '#f2a6c8', none: '#8a6428' };
export function createStubStage({ scene, rig, keyAzimuth, BASE_TOP, RD }) {
  const RM = RD - 0.1;
  const dir = (r) => [Math.sin(keyAzimuth) * r, Math.cos(keyAzimuth) * r];
  const pts = [];
  for (let k = 0; k <= 48; k++) { const t = (k / 48) * Math.PI / 2, [x, z] = dir(RM * Math.cos(t)); pts.push(new THREE.Vector3(x, BASE_TOP + RM * Math.sin(t), z)); }
  const brass = new THREE.MeshBasicMaterial({ color: '#b98a3e', transparent: true, opacity: 1 });
  const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.035, 6, false), brass);
  rig.add(line);
  const beads = [];
  for (let b = 0; b < 8; b++) {
    const r = 6.6 - ((b + 0.5) * 5.6) / 8, y = Math.sqrt(RM * RM - r * r);
    const [x, z] = dir(r * (RM / Math.hypot(r, y)));
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), new THREE.MeshBasicMaterial({ color: BEAD_C.idle.clone(), toneMapped: false }));
    m.position.set(x, BASE_TOP + y * (RM / Math.hypot(r, y)), z);
    m.userData = { base: BEAD_C.idle.clone(), flash: 0, prev: 0, r };
    rig.add(m); beads.push(m);
  }
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.35, 1, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe2a0', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  beam.visible = false; scene.add(beam);
  let lit = 0, state = 'idle', pending = [], prevBand = null, bouncing = [];
  const tmp = new THREE.Vector3();
  return {
    stub: true,
    windTick(i, n) { lit = Math.max(lit, Math.round(((i + 1) / n) * 8)); },
    windDone() { for (const b of beads) b.userData.flash = 0.6; },
    setState(s) { state = s; if (s === 'idle') lit = 0; },
    hit(h) { pending.push(h); },
    segment({ ground }) { const c = new THREE.Color(GROUND_C[ground?.type] || GROUND_C.none); for (const b of beads) b.userData.base.copy(c); },
    preview(band) { prevBand = band; },
    update(dt, audioNow, camera) {
      for (const h of [...pending]) {
        if (audioNow + 0.005 < h.when) continue;
        pending.splice(pending.indexOf(h), 1);
        const b = beads[h.band]; if (b) b.userData.flash = 1;
        if (h.obj) { bouncing.push({ g: h.obj, t: 0 }); b.getWorldPosition(tmp); beam.position.set((tmp.x + h.obj.position.x) / 2, (tmp.y + h.obj.position.y) / 2, (tmp.z + h.obj.position.z) / 2); beam.scale.set(1, tmp.distanceTo(h.obj.position), 1); beam.lookAt(tmp); beam.rotateX(Math.PI / 2); beam.visible = true; beam.material.opacity = 0.5; }
      }
      beam.material.opacity = Math.max(0, beam.material.opacity - dt * 1.2); if (beam.material.opacity <= 0) beam.visible = false;
      for (const o of [...bouncing]) { o.t += dt / 0.5; const s = 1 + Math.sin(Math.min(1, o.t) * Math.PI) * 0.12; o.g.scale.set(1, s, 1); if (o.t >= 1) { o.g.scale.setScalar(1); bouncing.splice(bouncing.indexOf(o), 1); } }
      beads.forEach((b, k) => {
        const u = b.userData; u.flash = Math.max(0, u.flash - dt * 2.5);
        const c = b.material.color.copy(state === 'idle' ? (k < lit ? BEAD_C.lit : BEAD_C.idle) : u.base);
        if (prevBand === k) c.lerp(BEAD_C.lit, 0.7);
        c.lerp(BEAD_C.flash, u.flash).multiplyScalar(1 + u.flash * 1.5);
      });
      // 正对经线时淡到 25%
      const az = keyAzimuth + rig.rotation.y, d = Math.abs(Math.sin(az) * camera.position.x + Math.cos(az) * camera.position.z) / Math.max(1e-3, Math.hypot(camera.position.x, camera.position.z));
      brass.opacity = 1 - 0.75 * THREE.MathUtils.smoothstep(d, 0.75, 0.95);
    },
  };
}
