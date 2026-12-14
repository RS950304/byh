// [gift·b5] 亲手痕迹（docs/编辑交互改版方案.html 2.2 节；B 第 5 批，用户拍板：逐件写进链接 —— 链接第二扩展块 HAND，见 data/codec3.js）。
//   哪几件算「亲手放的」：制作端 = 和起步盒比对（data/hand.js handMarks）；收礼端 = 链接里的 HAND 位（立件上的 linkHand）。老链接没有 = 不区分。
//
//   制作时：亲手放的摆件脚下一圈很淡的金粉 —— 静止时只偶尔闪一两粒（几乎看不出）；转动视角、放歌时铃排扫过它，整圈闪一下。
//           粒子全借 stage 的叠加发光池（stage.emit，96 粒），不新增绘制调用、不新增着色程序。亲手刷过的地面不加常驻标记（会脏）。
//   收礼时：放歌时铃排扫过亲手摆的那几件，落光换成更亮的暖金（stage.hit 的 tint；现成盒自带的照旧）+ 脚下一圈金粉；
//           听完后「再听一遍」上方一行「里面有 4 样，是阿树亲手摆的」，点它，这几样按拍位依次亮一遍、各唱一声。
//           那一行等守盒人站稳（persona 发 guard:shown）再淡入；没有守盒人 = 按钮出来后 1.2 秒。页内预览（预览 TA 收到的样子）同样走一遍。
//
//   和别的线只走总线（不碰镜头代码）：
//     听：react:result、app:state、song:start、song:over、music:event、guard:shown、ritual:preview
//     发：hand:line { shown: true, n } / { shown: false }（那一行出现 / 收起）；hand:spotlight { ids }（点了那一行，依次亮）
//
//   const hand = mountHand({ THREE, bus, BUS, stage, camera, terrain, props, state, preview, ref, letter, tap, audioNow, LOW });
//   每帧 hand.update(dt)。hand.ids（现在算亲手的立件 id）、hand.count()、hand.summary()（写信页：{ props, spots }）给壳 / 自测用。
import { handMarks, brushSpots, recvHandLine } from '../data/hand.js';

const GOLD = [1.0, 0.8, 0.45];
const CSS = `
#recv-end .re-hand { position: absolute; left: 50%; bottom: calc(100% + 14px); transform: translate(-50%, 4px); height: auto; padding: 6px 15px 6px 13px; border-radius: 16px;
  font-family: var(--serif, serif); font-weight: 500; font-size: 14px; letter-spacing: .08em; color: var(--gold-hi, #F2D79A); white-space: nowrap;
  background: rgba(9,27,29,.62); border: 1px solid rgba(201,172,112,.38); box-shadow: 0 4px 14px rgba(0,0,0,.3); opacity: 0; pointer-events: none;
  transition: opacity .9s ease, transform .9s ease; -webkit-tap-highlight-color: transparent; cursor: pointer; }
#recv-end .re-hand::before { content: '✦'; margin-right: 6px; font-size: 11px; color: #FFD58A; }
#recv-end .re-hand.lit { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
#recv-end .re-hand:hover { border-color: rgba(242,215,154,.7); }
body.rt-recv-l #recv-end .re-hand { position: static; transform: translateY(4px); align-self: center; margin-bottom: 2px; }
body.rt-recv-l #recv-end .re-hand.lit { transform: none; }
`;

export function mountHand(o) {
  const { THREE, bus, BUS } = o;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const K = o.LOW ? 0.5 : 1;
  const nn = (x) => Math.max(1, Math.round(x * K));
  let rnd = 9173;
  const R = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const glow = (cnt, fn) => { if (o.stage && o.stage.emit) o.stage.emit(cnt, fn); };
  const receiving = () => o.state() === 'receive' || !!(o.preview && o.preview());
  const stats = { rings: 0, twinkles: 0, flashes: 0, warm: 0, spot: 0 };   // 自测

  // —— 哪几件是亲手的 ——
  let ids = new Set();
  const radius = new Map();   // id → 金粉圈半径（立件包围盒定，放下 / 改大小后重算）
  const _b = new THREE.Box3(), _s = new THREE.Vector3();
  function marksNow() {
    const list = o.props();
    if (o.state() === 'receive') return list.map((p) => !!p.linkHand);   // 收礼：链接里的 HAND 位
    return handMarks(list.map((p) => ({ kind: p.type, step: p.step, r: p.r })), o.ref());   // 制作 / 预览：和起步盒比对
  }
  function refresh(force = true) {
    const list = o.props(), m = marksNow();
    ids = new Set(list.filter((_, i) => m[i]).map((p) => p.id));
    if (force) radius.clear();
    for (const p of list) if (ids.has(p.id) && (force || !radius.has(p.id))) {
      _b.setFromObject(p.g); _b.getSize(_s);
      radius.set(p.id, Math.max(0.26, Math.min(0.85, 0.42 * Math.max(_s.x, _s.z))));
    }
  }
  const byId = (id) => o.props().find((p) => p.id === id) || null;

  /** 一圈金粉：n 粒排成一圈，a = 亮度（0.2 几乎看不出、0.7 闪一下） */
  function ring(p, n, a, life = 1.0, rise = 0.05) {
    stats.rings++;
    const r = radius.get(p.id) ?? 0.34, y = o.terrain ? o.terrain.height(p.x, p.z) : p.g.position.y, ph = R() * Math.PI * 2;
    glow(nn(n), (q, i) => {
      const t = ph + (i / n) * Math.PI * 2 + (R() - 0.5) * 0.25, rr = r * (0.92 + R() * 0.16);
      q.p.set(p.x + Math.cos(t) * rr, y + 0.04, p.z + Math.sin(t) * rr);
      q.v.set(Math.cos(t) * 0.04, rise + R() * 0.05, Math.sin(t) * 0.04);
      q.g = 0; q.drag = 1.2; q.life = life * (0.8 + R() * 0.4);
      q.c.setRGB(GOLD[0] * 1.3, GOLD[1] * 1.3, GOLD[2] * 1.3); q.s = 0.045; q.a0 = a;
    });
  }
  /** 静止时：偶尔一两粒（几乎看不出） */
  function twinkle(p) {
    stats.twinkles++;
    const r = radius.get(p.id) ?? 0.34, y = o.terrain ? o.terrain.height(p.x, p.z) : p.g.position.y;
    glow(1, (q) => {
      const t = R() * Math.PI * 2;
      q.p.set(p.x + Math.cos(t) * r, y + 0.04, p.z + Math.sin(t) * r);
      q.v.set(0, 0.03, 0); q.g = 0; q.drag = 1; q.life = 1.4; q.c.setRGB(GOLD[0] * 1.2, GOLD[1] * 1.2, GOLD[2] * 1.2); q.s = 0.04; q.a0 = 0.32;
    });
  }

  // —— 收礼：落光换暖金（包一层 stage.hit；fx 每次都按属性调 stage.hit，所以包在这里就够，不改 stage / fx） ——
  const WARM = new THREE.Color(1.0, 0.72, 0.36).multiplyScalar(1.5);   // 比默认落光（#ffd89a）暖、亮约一半（落光走泛光，超过 1 会更亮）
  if (o.stage && typeof o.stage.hit === 'function') {
    const hit0 = o.stage.hit.bind(o.stage);
    o.stage.hit = (ev) => {
      if (ev && receiving() && ids.size) {
        const id = ev.id ?? (o.props().find((p) => p.g === ev.obj) || {}).id;
        if (id != null && ids.has(id)) { ev = { ...ev, tint: { color: WARM, k: 0.85 } }; stats.warm++; }
      }
      return hit0(ev);
    };
  }

  // —— 放歌：铃排扫过亲手的那件 → 一圈金粉（制作 / 收礼都有；收礼另有暖金落光） ——
  const pending = [];   // { at（audio 时刻）, id }
  bus.on(BUS.MUSIC, (e) => {
    if (!e || e.type !== 'prop' || !ids.has(e.id) || e.silent) return;
    pending.push({ at: e.when ?? o.audioNow(), id: e.id });
  });
  bus.on(BUS.RESULT, () => refresh());
  bus.on('app:state', () => refresh());
  bus.on('scene:apply', () => refresh());   // 换景：起步盒在 commit 之后才换（main.js applyPreset），这里再算一次

  // —— 收礼：听完后那一行 ——
  let line = null, lineTimer = 0, guardWait = false, laps = 0, maxLap = -1;
  const fromName = () => { const L = o.letter(); return L && L.from ? L.from : ''; };
  function dropLine() {
    clearTimeout(lineTimer); guardWait = false;
    if (!line) return;
    const el = line; line = null;
    el.classList.remove('lit');
    setTimeout(() => el.remove(), 500);
    bus.emit('hand:line', { shown: false });
  }
  function litLine() {
    clearTimeout(lineTimer); guardWait = false;
    if (!line || line.classList.contains('lit')) return;
    line.classList.add('lit');
    bus.emit('hand:line', { shown: true, n: ids.size });
  }
  function placeLine(wantGuard) {
    dropLine();
    const end = document.getElementById('recv-end');
    refresh();
    if (!end || !ids.size) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 're-hand on';   // on：守盒人躲开它（main.js rects）
    b.textContent = recvHandLine(ids.size, fromName());
    b.addEventListener('click', (e) => { e.stopPropagation(); spotlight(); });
    end.insertBefore(b, end.firstChild);              // 先占好位置（电脑那一列不跳），等守盒人站稳再淡入
    line = b;
    guardWait = wantGuard;
    lineTimer = setTimeout(litLine, wantGuard ? 6500 : 1200);   // 守盒人没来（链接里没有戳等）：最多等 6.5 秒
  }
  bus.on(BUS.SONG_START, (e) => { laps = (e && e.laps) || 0; maxLap = -1; dropLine(); });
  bus.on(BUS.LAP, (e) => { if (e && typeof e.lap === 'number') maxLap = Math.max(maxLap, e.lap); });
  bus.on('song:over', (e) => {
    if (!receiving()) return;
    const full = !!e && ((e.why === 'end' && laps >= 2) || (e.why === 'stop' && maxLap >= 2));   // [fb·12-14 A] 唱满两圈就算   // 和守盒人出来的条件一样（persona/ui.js）
    // 守盒人只在收礼页、拧满一首、链接里有人格戳时出来（persona/ui.js）；那时等它站稳
    const guard = full && o.state() === 'receive' && !!(o.hasGuard && o.hasGuard());
    requestAnimationFrame(() => placeLine(guard));
  });
  bus.on('guard:shown', () => { if (guardWait) setTimeout(litLine, 700); });
  bus.on('ritual:preview', (e) => { if (!e || !e.on) dropLine(); refresh(); });

  /** 点那一行：亲手的几件按拍位依次亮一遍、各唱一声（tap = 壳的点立件：落光 + 试听音） */
  let spot = null;
  function spotlight() {
    const list = o.props().filter((p) => ids.has(p.id)).sort((a, b) => a.step - b.step || a.r - b.r);
    if (!list.length) return;
    if (spot) spot.forEach(clearTimeout);
    bus.emit('hand:spotlight', { ids: list.map((p) => p.id) }); stats.spot++;
    spot = list.map((p, i) => setTimeout(() => {
      const q = byId(p.id); if (!q) return;
      if (o.tap) o.tap(q);
      ring(q, 14, 0.75, 1.2, 0.08);
    }, 120 + i * 420));
  }

  // —— 每帧：静止时的零星金粉、转视角时整圈闪一下、放歌时按点发 ——
  let clock = 0, lastFlash = -9, moveAcc = 0, reT = 0;
  const camPrev = new THREE.Vector3(), tw = new Map();
  let camInit = false;
  return {
    update(dt) {
      clock += dt;
      if ((reT -= dt) <= 0) { reT = 0.5; refresh(false); }   // 起步盒换了（清空 / 换景 / 撤销）而没有新的求值：半秒内跟上（几十件的比对，很便宜）
      const now = o.audioNow();
      for (let i = pending.length - 1; i >= 0; i--) {
        if (pending[i].at > now + 0.01) continue;
        const { id } = pending.splice(i, 1)[0];
        const p = byId(id);
        if (p) ring(p, receiving() ? 12 : 10, receiving() ? 0.7 : 0.55, 1.1, 0.07);
      }
      if (pending.length > 64) pending.splice(0, pending.length - 64);
      if (!ids.size || receiving() || o.state() !== 'make') { camInit = false; return; }
      // 转视角：相机这一小段时间里挪过（不是放歌时盒子自己转），整圈闪一下，2.5 秒内不重复
      const cp = o.camera.position;
      if (camInit) moveAcc = moveAcc * Math.exp(-dt * 4) + cp.distanceTo(camPrev); else camInit = true;
      camPrev.copy(cp);
      if (moveAcc > 0.6 && clock - lastFlash > 2.5) {
        lastFlash = clock; moveAcc = 0; stats.flashes++;
        let k = 0;
        for (const p of o.props()) if (ids.has(p.id) && k++ < 8) ring(p, 9, 0.5, 0.9);
      }
      // 静止时：每件每 1.6–3 秒一粒
      for (const p of o.props()) {
        if (!ids.has(p.id)) continue;
        const t = tw.get(p.id) ?? clock + R() * 2;
        if (clock >= t) { twinkle(p); tw.set(p.id, clock + 1.6 + R() * 1.4); } else if (!tw.has(p.id)) tw.set(p.id, t);
      }
    },
    get ids() { return [...ids]; }, stats,
    count: () => ids.size,
    /** 写信页那一句：{ props, spots }（制作端，和起步盒比对） */
    summary() {
      const list = o.props(), ref = o.ref();
      return { props: handMarks(list.map((p) => ({ kind: p.type, step: p.step, r: p.r })), ref).filter(Boolean).length, spots: brushSpots(o.grid(), ref) };
    },
    /** 盖进链接的逐件标记（和 o.props() 同序） */
    marks: () => handMarks(o.props().map((p) => ({ kind: p.type, step: p.step, r: p.r })), o.ref()),
    spotlight, refresh,
    get line() { return line ? { text: line.textContent, lit: line.classList.contains('lit') } : null; },
  };
}
