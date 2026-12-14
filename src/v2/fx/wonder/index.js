// fx/wonder：C2 奇观演出 —— 点亮（N5）、拆礼物（N10）、节日树、极光、平安夜（12-02 S-p1，eve.js）。约定见 docs/m2-contract.md §5，说明见同目录 README.md。
//
//   import { init } from './fx/wonder/index.js';
//   const w = init(ctx);            // 挂在 C1 之后（ctx.fx 已在），把四个演出 register 进 C1 的共用队列
//   每帧：w.update(dt, now, pos)
//
// 绘制：全部画在 3 个对象里（≤ 3 次绘制调用，约定预算 4）：光点层（灯珠 / 星芒 / 金粉 / 玻璃回光）、地面光层（光池 / 波前环 / 映亮的冰）、
// 极光光幕。没东西时各自隐藏 = 0 次。不加任何 THREE.Light。
import * as THREE from 'three';
import { BUS, PREMIERE_CAUSES } from '../../contract.js';
import { BASE_TOP } from '../../../../lab/terrain.js';
import { DOME } from '../../../../lab/dome.js';
import { SpriteLayer, Sparks } from './sprites.js';
import { GroundGlow } from './ground.js';
import { AuroraLayer } from './aurora-layer.js';
import { PlantLights, COL } from './lights.js';
import { Gifts } from './gift.js';
import { Auroras } from './aurora.js';
import { Eve, EVE_ENABLED_DEFAULT } from './eve.js';
import { wonderLevel, climaxOwner } from './level.js';

const MINE = ['N5', 'N10', 'festive', 'aurora', 'eve'];
const GLINT_WARM = new THREE.Color(1.0, 0.8, 0.5), GLINT_COLD = new THREE.Color(0.5, 1.0, 0.85), GLINT_PLAIN = new THREE.Color(0.95, 0.9, 0.8);

export function init(ctx) {
  const W = createWonders(ctx);
  return W.mod;
}

export function createWonders(ctx, opts = {}) {
  const { scene, bus } = ctx;
  const flags = ctx.flags || {};
  const eveOn = opts.eve ?? flags.eve ?? EVE_ENABLED_DEFAULT;
  const sprites = new SpriteLayer(), ground = new GroundGlow(ctx.terrain), aurora = new AuroraLayer(), sparks = new Sparks();
  const group = new THREE.Group(); group.name = 'fx-wonder';
  group.add(ground.mesh, aurora.mesh, sprites.mesh);
  scene.add(group);

  const W = {
    terrain: ctx.terrain,
    T: 0, audioNow: 0, bus, sprites, ground, aurora, sparks, result: null, prev: null, lap: null, playing: false,
    transients: [],
    objOf(id) {
      if (id == null || !ctx.props || !ctx.props.byId) return null;
      const r = ctx.props.byId(id);
      if (!r) return null;
      return r.isObject3D ? r : (r.g || r.obj || r.object || null);
    },
    posOf(id) {
      const o = W.objOf(id);
      if (o) return o.position;
      return null;
    },
    /** 光源的发光点（小灯灯笼、星星本身、植物树冠中部） */
    lightPos(id) {
      const o = W.objOf(id);
      if (!o) return null;
      const ud = o.userData || {}, s = o.scale.y || 1;
      const y = ud.lightY != null ? ud.lightY : (ud.height || 1) * (ud.type === 'tree' ? 0.55 : 0.7);
      return new THREE.Vector3(o.position.x, o.position.y + y * s, o.position.z);
    },
    /** 这棵小松树顶挂着的星（12-02 R6；求值结果 partner.crown），没有 = null */
    crownOf(id, res = W.result) { const ps = res && res.propStates && res.propStates[id]; return ps && ps.partner && ps.partner.crown != null ? ps.partner.crown : null; },
    flash(id, col, k = 2, dur = 0.4) { const p = W.lightPos(id); if (p) W.flashAt(p.x, p.y, p.z, col, k, dur, 1); },
    flashAt(x, y, z, col, k = 2, dur = 0.4, size = 1) { W.transients.push({ x, y, z, col: col.clone(), k, dur, size, t0: W.T, shape: 2 }); },
  };
  const lights = new PlantLights(W), gifts = new Gifts(W), auroras = new Auroras(W), eve = new Eve(W, lights, ctx);
  W.lights = lights; W.gifts = gifts; W.auroras = auroras; W.eve = eve;
  /** 同一棵树此刻（这次求值后）是不是平安夜：节日树 ↔ 平安夜在同一棵树上换实例，彼此的退回 / 落下不能灭掉对方正在用的灯串 */
  const eveAt = (id, api) => { const res = (api && api.result) || W.result; return !!(res && res.wonders.some((w) => w.wid === 'eve' && w.anchor.prop === id)); };
  const festAt = (id, api) => { const res = (api && api.result) || W.result; return !!(res && res.wonders.some((w) => w.wid === 'festive' && w.anchor.prop === id)); };
  const NOOP = (dur = 0.01) => ({ dur, update() {}, end() {}, cancel() {} });

  // —— 经线对侧的玻璃：钥匙方位（dome.js 约定，方向 = (sin a, 0, cos a)）+ π ——
  let keyAz = 1.09;
  if (ctx.caseRig) {
    let key = null;
    ctx.caseRig.traverse((o) => { if (!key && o.userData && o.userData.key) key = o.userData.key; });
    if (key) keyAz = Math.atan2(key.position.x, key.position.z);
  }
  // [globe·r12] 玻璃上的点：在裁剪球（水晶球 = 那颗球）外表面一点点，仰角从球心量
  const glintLocal = (() => { const S = DOME.sphere || { cy: 0, R: 7.8 }, a = keyAz + Math.PI, e = 0.62, R = S.R + 0.03; return new THREE.Vector3(Math.sin(a) * R * Math.cos(e), BASE_TOP + S.cy + R * Math.sin(e), Math.cos(a) * R * Math.cos(e)); })();
  function glassGlint(col = GLINT_PLAIN, k = 2.2) {
    const p = glintLocal.clone();
    if (ctx.caseRig) { ctx.caseRig.updateWorldMatrix(true, false); p.applyMatrix4(ctx.caseRig.matrixWorld); }
    W.transients.push({ x: p.x, y: p.y, z: p.z, col: col.clone(), k, dur: 0.75, size: 0.55, t0: W.T, shape: 1 });
  }

  // —— 演出（C1 的 fx.register）——
  const N5 = {
    premiere: (item, api) => lights.premiereLit(item, api),
    resident: (item, on, api) => lights.residentLit(item, on, api || { result: W.result }),
    retreat: (item, api, opt) => lights.retreatLit(item, api, opt),
    cross: (item, ev) => { if (!ev || ev.role === 'anchor') lights.chase(item.anchor, 0.7); },
    near: (n, on) => { if (n.rid === 'N5' && n.anchor != null) lights.setNear(n.anchor, on); },
  };
  const N10 = {   // 没有 premiere：C1 直接落成常驻（盖着）
    resident: (item, on, api) => gifts.resident(item, on, api || { result: W.result }),
    cross: (item, ev) => gifts.cross(item, ev),
  };
  const FESTIVE = {
    // 平安夜退回成节日树（拿走礼物 / 摘下星）：灯串本来就亮着，不重新揭晓，只追亮一轮
    premiere: (item, api) => {
      const id = item.anchor.prop, r = lights.recs.get(id);
      const wasEve = !!(api && api.prev && api.prev.wonders && api.prev.wonders.some((w) => w.wid === 'eve' && w.anchor.prop === id));
      if (wasEve && r && r.festK >= 1 && r.festP >= 1) { lights.chase(id, 1); return NOOP(1.5); }   // 只在「平安夜 → 节日树」时；节日树换变体照旧重新揭晓
      return lights.premiereFestive(item, api);
    },
    // 同一棵树换了实例（变成平安夜，或节日树换变体）：旧实例的退回 / 落下不灭灯串，新实例的首演接着画
    resident: (item, on, api) => { if (!on && (eveAt(item.anchor.prop, api) || festAt(item.anchor.prop, api))) return; lights.residentFestive(item, on); },
    retreat: (item, api, opt) => (eveAt(item.anchor.prop, api) || festAt(item.anchor.prop, api) ? NOOP() : lights.retreatFestive(item, api, opt)),
    cross: (item, ev) => { if (!ev || ev.role === 'anchor') lights.chase(item.anchor.prop, 1); },
    near: (n, on) => { /* 节日树差一点（缺 grown 或 lit）：只差 lit 时灯串时亮时灭由 N5 的差一点给；这里不另画，免得和 N5 叠两层 */ void n; void on; },
  };
  const AURORA = {
    premiere: (item, api) => auroras.premiere(item, api),
    resident: (item, on, api) => auroras.resident(item, on, api || { result: W.result }),
    retreat: (item, api, opt) => auroras.retreat(item, api, opt),
    cross: () => auroras.cross(),
    near: (n, on, api) => auroras.near(n, on, api || { result: W.result }),
  };
  const EVE = {
    premiere: (item, api) => eve.premiere(item, api),
    resident: (item, on, api) => { if (!on && eveAt(item.anchor.prop, api)) return; if (!on && festAt(item.anchor.prop, api)) { eve.off(item.anchor.prop); return; } eve.resident(item, on); },
    retreat: (item, api) => (eveAt(item.anchor.prop, api) ? NOOP() : eve.retreat(item, api, festAt(item.anchor.prop, api))),   // 平安夜换变体：交给新实例
    cross: (item, ev) => eve.cross(item, ev),
    near: (n, on) => { if (n.wid === 'eve') eve.near(n, on); },
  };
  const PERF = { N5, N10, festive: FESTIVE, aurora: AURORA };
  if (eveOn) PERF.eve = EVE;

  const fx = ctx.fx && typeof ctx.fx.register === 'function' ? ctx.fx : null;
  if (fx) for (const [id, p] of Object.entries(PERF)) fx.register(id, p);

  // —— 圈、答句 ——
  const timers = [];
  const later = (when, fn) => { if (when == null || when <= W.audioNow) fn(); else timers.push({ at: when, fn }); };
  let sawAnswer = false, lastSub = -9;
  function setLap(lap) {
    if (lap === W.lap) return;
    if (W.lap === 2 || lap === 2) lights.resetAnswers();
    W.lap = lap;
  }
  const GLINT_HEX = { festive: '#ffd59a', aurora: '#9ff0e0', eve: '#ffcf8a' };
  /** 第 3 圈答句：top 奇观的高潮动作（节日树亮上一层 / 极光下沿一亮） */
  function onAnswer() {
    if (W.lap !== 2) return;
    const top = climaxOwner(W.result);
    if (top && (top.wid === 'festive' || top.wid === 'eve')) { for (const w of W.result.wonders) if ((w.wid === 'festive' || w.wid === 'eve') && w.top) lights.answer(w.anchor.prop); }
    else if (top && top.wid === 'aurora') auroras.answer();
    // 回光归 F（look.glint，经线对侧玻璃）；没有 look 时（测试页 ?stub=look）才自己画一个
    if (!lookGlint()) {
      if (top) glassGlint(top.wid === 'aurora' ? GLINT_COLD : GLINT_WARM, 2.6);
      else if (opts.glintPlain !== false) glassGlint(GLINT_PLAIN, 1.6);
    }
  }
  const lookGlint = () => ctx.look && typeof ctx.look.glint === 'function';
  /** 奇观接管第 3 圈时给 F 的回光上色：look 自己在同一时刻按暖白闪一次（k = 1），这里同一时刻再推一条 k 略高的奇观色，look 取最亮的那条 */
  function tintGlint(when) {
    if (W.lap !== 2 || !lookGlint()) return;
    const top = climaxOwner(W.result);
    if (top && GLINT_HEX[top.wid]) ctx.look.glint({ when, k: 1.05, color: GLINT_HEX[top.wid] });
  }
  const offs = [];
  const on = (name, fn) => { if (!bus) return; bus.on(name, fn); offs.push(() => bus.off(name, fn)); };
  on(BUS.RESULT, (m) => { if (!m || !m.result) return; W.prev = W.result; W.result = m.result; if (!fx) fallbackResult(m); });
  on(BUS.LAP, (m) => { if (m && typeof m.lap === 'number') later(m.when, () => setLap(m.stage ?? m.lap)); });   // [声音重做] 拧 2 / 3 圈：强度 / 第 3 圈的回光按 stage（这一圈用的是四圈里的哪一圈）
  on(BUS.SONG_START, () => { W.playing = true; sawAnswer = false; setLap(null); });
  on(BUS.SONG_END, (m) => later(m && m.when, () => { W.playing = false; setLap(null); }));
  on(BUS.MUSIC, (e) => {
    if (!e) return;
    if (e.type === 'lap' && typeof e.lap === 'number') later(e.when, () => setLap(e.stage ?? e.lap));
    else if (e.type === 'seg' && e.phase === 'lap' && eveOn) later(e.when, () => { const res = W.result; if (res) for (const w of res.wonders) if (w.wid === 'eve') eve.ripple(w.anchor.prop, wonderLevel(w, res, W.lap).level); });
    else if (e.type === 'end') later(e.when, () => { W.playing = false; setLap(null); });
    else if (e.type === 'answer') { sawAnswer = true; tintGlint(e.when); later(e.when, onAnswer); }
    else if (e.type === 'prop') {
      // E 还没发 answer 事件时的替补，和 look 的替补对齐（prop 之后 0.25 秒、至少隔 0.8 秒），两边闪在同一刻
      if (!sawAnswer && W.lap === 2 && !e.silent && e.when != null && e.when + 0.25 - lastSub > 0.8) { lastSub = e.when + 0.25; tintGlint(lastSub); later(lastSub, onAnswer); }
      if (!fx) fallbackCross(e);
    }
  });
  on(BUS.PROP_REMOVE, (m) => { if (m && m.kind === 'gift') gifts.forget(m.id); });

  // —— 没有 C1（?stub=fx）时的兜底：不演首演，直接落常驻；过线照做 ——
  const fbItems = new Map();
  function fallbackResult({ result }) {
    const now = new Map();
    for (const r of result.reactions) if (PERF[r.rid]) now.set(r.key, r);
    for (const w of result.wonders) if (PERF[w.wid]) now.set(w.key, w);
    for (const [k, it] of fbItems) if (!now.has(k)) PERF[it.rid || it.wid].resident(it, false, { result });
    for (const [k, it] of now) { fbItems.set(k, it); PERF[it.rid || it.wid].resident(it, true, { result }); }
    for (const k of [...fbItems.keys()]) if (!now.has(k)) fbItems.delete(k);
  }
  function fallbackCross(e) {
    later(e.when, () => {
      for (const it of fbItems.values()) {
        const a = typeof it.anchor === 'number' ? it.anchor : it.anchor && it.anchor.prop;
        if (a === e.id) PERF[it.rid || it.wid].cross && PERF[it.rid || it.wid].cross(it, { ...e, role: 'anchor', api: { result: W.result } });
      }
    });
  }

  // —— 每帧 ——
  const levels = new Map();
  function update(dt, now, pos) {
    dt = Math.min(0.1, Math.max(0, dt || 0));
    W.T += dt;
    W.audioNow = now != null ? now : (ctx.now ? ctx.now() : W.T);
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= W.audioNow) { const f = timers[i].fn; timers.splice(i, 1); f(); }
    // 奇观强度（按圈 + 优先级）
    levels.clear();
    const res = W.result;
    if (res) for (const w of res.wonders) {
      const L = wonderLevel(w, res, W.lap);
      levels.set(w.key, L);
      if (w.wid === 'festive' || w.wid === 'eve') { const r = lights.recs.get(w.anchor.prop); if (r) r.levelTo = L.level; }
    }
    lights.update(dt);
    eve.update(dt);
    gifts.update(dt);
    auroras.update(dt, levels);
    sparks.update(dt);
    // —— 画 ——
    sprites.begin(); ground.begin();
    lights.draw();
    eve.draw();
    gifts.draw();
    auroras.draw();
    sparks.draw(sprites, W.T);
    for (let i = W.transients.length - 1; i >= 0; i--) {
      const f = W.transients[i], u = (W.T - f.t0) / f.dur;
      if (u >= 1) { W.transients.splice(i, 1); continue; }
      const a = (u < 0.12 ? u / 0.12 : Math.exp(-(u - 0.12) * 4)) * f.k;
      if (f.shape === 2) { sprites.push(f.x, f.y, f.z, f.col.r * a * 0.5, f.col.g * a * 0.5, f.col.b * a * 0.5, 1.5 * f.size, 2); sprites.push(f.x, f.y, f.z, f.col.r * a, f.col.g * a, f.col.b * a, 0.32 * f.size, 0); }
      else sprites.push(f.x, f.y, f.z, f.col.r * a, f.col.g * a, f.col.b * a, f.size * (0.8 + 0.5 * u), 1);
    }
    const cam = ctx.camera, el = ctx.renderer && ctx.renderer.domElement;
    sprites.setScale(el ? el.height : innerHeight * Math.min(devicePixelRatio || 1, 2), cam ? cam.fov : 26);
    sprites.end(); ground.end(W.T);
    void pos;
  }

  function stats() {
    const calls = [sprites.mesh, ground.mesh, aurora.mesh].filter((m) => m.visible).length;
    return { calls, sprites: sprites.n, quads: ground.mesh.visible ? ground.quads : 0, pools: ground.pools.length, rings: ground.rings.length, aurora: aurora.mesh.visible, plants: lights.count, eve: eve.count, sparks: sparks.count, lap: W.lap, gifts: [...gifts.opened.entries()] };
  }
  function dispose() {
    for (const f of offs) f();
    scene.remove(group);
    sprites.dispose(); ground.dispose(); aurora.dispose();
  }

  W.mod = {
    update, dispose, stats, glassGlint,
    /** 测试 / 壳用：直接拆开某个礼物（不经 music），或把它重新包好 */
    unwrap: (id, content) => gifts.unwrap(id, content || gifts.giftContent(id, W.result) || 'confetti', W.audioNow),
    rewrap: (id) => gifts.forget(id),
    setLap, answer: onAnswer, performers: PERF, W, mine: MINE, premiereCauses: PREMIERE_CAUSES,
  };
  void COL;
  return W;
}
