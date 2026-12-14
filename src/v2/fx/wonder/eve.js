// 平安夜（12-02 S-p1：R7 条件、R8 画面；第六轮设计 §4 平安夜一行）。
//
// 条件（求值器）：节日树 + 星星挂在它树顶（同坐标，见 ui/hang.js）+ 礼物盒挨着它。成立时 eve:p<树> 代替这棵树的 festive 实例。
// 画面：
//   揭晓（C1 队列里的奇观首演，TIMING.wonderPremiere 1.5–2 秒；第一次发现 ×2；镜头对焦照 C1 的规矩走 ctx.cameraFocus）：
//     树还没亮成节日树就先把节日树的灯串补上 → 树顶的银白星一闪、由银转金 → 灯串从星往下一层层换上红、金两色 →
//     树脚推开一圈金光、整盒暖一档、雪变成大片慢落
//   常驻：金星 + 红金灯串 + 树脚大片暖光；整盒暖一档（地面光层一层很淡的暖洗）；落雪大而慢
//   每圈：每段开头（music 的 seg）从树顶荡开一圈光纹（地上一圈 + 星一闪），强度按圈（WONDER_LAP_LEVEL，只有 top 在第 3 圈到 1）
//   退回 0.5 秒：金退回银、红金退回暖白、暖洗与大雪收回；这棵树仍是节日树就留着节日树的灯串
//   差一点：缺星（星就在旁边没挂上 / 没有星）→ 树尖一点银光时有时无；缺礼物 → 树脚一小片金光时有时无
//   与极光同在：极光 0.5、只留青色（level.js）
// 节日树 ↔ 平安夜是同一棵树上的「换一个实例」：节日树的退回 / 落下不能把平安夜正在用的灯串灭掉（见 index.js 的 FESTIVE 守卫）。
import * as THREE from 'three';
import { Script, ease, sstep } from './script.js';
import { COL } from './lights.js';

export const EVE_ENABLED_DEFAULT = true;      // 12-02：WONDERS.eve.built = true；测试时 createWonders(ctx, { eve: false }) 或 ctx.flags.eve = false 可关
const GOLD = new THREE.Color(1.0, 0.7, 0.26), SILVER = new THREE.Color(0.86, 0.9, 1.0), WARM = new THREE.Color(1.0, 0.58, 0.26);
const _v = new THREE.Vector3();

export class Eve {
  constructor(W, lights, ctx) {
    this.W = W; this.L = lights; this.ctx = ctx;
    this.recs = new Map();     // 树 id → { goldK, glow, ringT }
    this.ripples = [];         // { x, z, t0, k }
    this.nears = new Map();    // key → near
    this.globalK = 0;          // 整盒（暖洗、大雪）的量，跟着「有没有常驻 / 正在揭晓的平安夜」
    this.snow = null; this._snowW = null;
    if (ctx.caseRig) ctx.caseRig.traverse((o) => { if (!this.snow && o.name === 'snowfall' && o.userData.FX) this.snow = o; });
  }
  rec(id) { let r = this.recs.get(id); if (!r) { r = { goldK: 0, glow: 0, warmK: 0 }; this.recs.set(id, r); } return r; }
  /** 树尖（世界坐标）：挂点 mounts.top，没有就按高度 */
  topOf(id, out = _v) {
    const o = this.W.objOf(id);
    if (!o) return null;
    const m = o.userData.mounts && o.userData.mounts.top;
    o.updateMatrixWorld(true);
    if (m) return m.getWorldPosition(out);
    return out.set(0, (o.userData.height || 4) * 0.97, 0).applyMatrix4(o.matrixWorld);
  }

  // —————————————————— 演出（C1 的 register 五段）——————————————————
  premiere(item, api) {
    const W = this.W, id = item.anchor.prop, L = this.L, r = this.rec(id), lr = L.rec(id);
    const v = item.variant || 'lamp';
    const wasFest = lr.festK >= 1 && lr.festP >= 1.0;
    lr.eveK = 1; lr.eveP = 0;
    if (wasFest) { lr.variant = v; lr.toneTo = v === 'cedar' ? 1 : 0; }   // 换变体（灯 ↔ 雪松）：灯色平滑过去
    const g0 = r.goldK;
    const s = new Script(2.0);
    if (!wasFest) {                                  // 树还不是节日树（这一笔同时成就了节日树和平安夜）：先把节日树的灯串补上
      lr.variant = v; lr.litK = Math.max(lr.litK, 1); lr.litP = 1.2; lr.festK = 1; lr.festP = 0; lr.festDim = 0; lr.poolP = 0; lr.warmP = 2;
      lr.tone = lr.toneTo = v === 'cedar' ? 1 : 0;
      s.span(0, 0.4, (k) => { lr.festP = k * 1.05; lr.poolP = k; });
    }
    s.span(0.12, 0.3, (k) => { r.glow = Math.sin(Math.PI * k); })                     // 银星先一亮
      .at(0.3, () => { const p = this.topOf(id); if (p) W.flashAt(p.x, p.y, p.z, GOLD, 3.4, 0.7, 1.4); })
      .span(0.26, 0.55, (k) => { r.goldK = g0 + (1 - g0) * ease(k); })                 // 由银转金
      .span(0.36, 0.92, (k) => { lr.eveP = k * 1.08; })                                // 红金从星往下一层层换上
      .span(0.5, 1.0, (k) => { r.ringT = k; r.warmK = ease(k); })                     // 树脚推开一圈金光、整盒暖一档
      .at(1, () => { lr.eveP = 1.1; r.goldK = 1; r.glow = 0; r.ringT = null; r.warmK = 1; lr.festP = Math.max(lr.festP, 1.1); lr.poolP = 1; });
    s.onCancel = () => { r.ringT = null; r.glow = 0; };
    return s.handle();
  }
  resident(item, on) {
    const id = item.anchor.prop, lr = this.L.rec(id), r = this.rec(id);
    if (!on) { this.off(id); return; }
    this.L.residentFestive({ ...item, variant: item.variant || 'lamp' }, true);
    lr.eveK = 1; lr.eveP = 1.1; r.goldK = 1; r.warmK = 1; r.ringT = null;
  }
  /** 不再是平安夜：金、红金、暖洗都撤掉（节日树的灯串由 index.js 判断要不要留） */
  off(id) {
    const lr = this.L.recs.get(id); if (lr) { lr.eveK = 0; lr.eveP = 0; }
    const r = this.recs.get(id); if (r) { r.goldK = 0; r.warmK = 0; r.ringT = null; r.glow = 0; }
    this.applyGold(id, 0);
    this.recs.delete(id);
  }
  /** 退回 0.5 秒：红金从下往上退回、金退回银、暖洗收回；keepFest = 这棵树退回后仍是节日树 */
  retreat(item, api, keepFest) {
    const id = item.anchor.prop, lr = this.L.recs.get(id), r = this.rec(id);
    const p0 = lr ? Math.min(1.1, lr.eveP) : 0, g0 = r.goldK, w0 = r.warmK;
    const fh = keepFest ? null : this.L.retreatFestive(item, api);
    const s = new Script(0.5)
      .span(0, 1, (k) => { if (lr) lr.eveP = p0 * (1 - k); r.goldK = g0 * (1 - k); r.warmK = w0 * (1 - k); if (fh) fh.update(k); })
      .at(1, () => { if (fh) fh.end(); this.off(id); });
    return s.handle();
  }
  cross(item, ev) {
    if (ev && ev.role !== 'anchor') return;
    const id = item.anchor.prop;
    this.L.chase(id, 1);
    const r = this.recs.get(id); if (r) r.glow = Math.max(r.glow, 0.6);
  }
  near(n, on) { if (on) this.nears.set(n.key, n); else this.nears.delete(n.key); }
  /** 这棵树是不是「平安夜差一点、缺星」（树顶空着等星）：lights 据此不画节日树的树梢光点 */
  wantsStar(id) { for (const n of this.nears.values()) if (n.anchor === id && n.missing === 'star') return true; return false; }

  // —————————————————— 每段开头的光纹 ——————————————————
  /** music 的 seg（phase = 'lap'）：平安夜在场时从它的树荡开一圈；level = 这一圈的奇观强度 */
  ripple(id, level) {
    const o = this.W.objOf(id); if (!o) return;
    this.ripples.push({ x: o.position.x, z: o.position.z, t0: this.W.T, k: level });
    const r = this.recs.get(id); if (r) r.glow = Math.max(r.glow, 0.5 + 0.5 * level);
    const p = this.topOf(id); if (p) this.W.flashAt(p.x, p.y, p.z, GOLD, 1.2 + 1.6 * level, 0.5, 0.9);
  }

  // —————————————————— 每帧 ——————————————————
  applyGold(treeId, k, glow = 0) {
    const ps = this.W.result && this.W.result.propStates && this.W.result.propStates[treeId];
    const sid = ps && ps.partner && ps.partner.crown;
    const so = sid != null ? this.W.objOf(sid) : null;
    if (so && so.userData.applyState) {
      const key = `${k.toFixed(3)}|${glow.toFixed(2)}`;
      if (so.userData._eveKey !== key) { so.userData._eveKey = key; so.userData.applyState({ gold: k, glow }); }
    }
  }
  update(dt) {
    const W = this.W;
    let g = 0;
    for (const [id, r] of this.recs) {
      r.glow = Math.max(0, r.glow - dt * 1.6);
      this.applyGold(id, r.goldK, Math.min(1, r.glow));
      g = Math.max(g, r.warmK);
    }
    this.globalK += (g - this.globalK) * (1 - Math.exp(-dt / 0.6));
    if (Math.abs(g - this.globalK) < 1e-3) this.globalK = g;
    this.ripples = this.ripples.filter((q) => W.T - q.t0 < 2.4);
    this.snowFx(dt);
  }
  /**
   * 大片慢落的雪：落雪的 FX uniform 归 F（look.js 每帧按一夜四圈写一遍），平安夜在它之上乘一层。
   * wonders 每帧在 look 之后更新（挂载顺序 look → fx → wonders），所以这里读到的是 look 本帧写好的值；
   * look 没挂（?stub=look）时值不会被重写，按「上次自己写的」认出来，避免越乘越大。
   */
  snowFx(dt) {
    const F = this.snow && this.snow.userData.FX;
    if (!F) return;
    const k = this.globalK, m = this._snowW || (this._snowW = { size: null, frac: null, ofs: null, base: { size: 1, frac: 1, ofs: 0 }, add: 0 });
    const base = m.base;
    if (F.uSizeK.value !== m.size) base.size = F.uSizeK.value;
    if (F.uFrac.value !== m.frac) base.frac = F.uFrac.value;
    if (F.uTimeOfs.value !== m.ofs) base.ofs = F.uTimeOfs.value;
    m.add -= dt * 0.5 * k;                           // 落得慢一半（积分进时间偏移，不跳位）
    F.uSizeK.value = m.size = base.size * (1 + 0.9 * k);
    F.uFrac.value = m.frac = base.frac * (1 - 0.3 * k);
    F.uTimeOfs.value = m.ofs = base.ofs + m.add;
  }
  draw() {
    const W = this.W, T = W.T, S = W.sprites, G = W.ground;
    for (const [id, r] of this.recs) {
      const o = W.objOf(id);
      if (!o || !o.parent) continue;
      // 树脚的大片暖光（比节日树的光池再暖、再大一档），首演里那圈金光
      if (r.warmK > 0) G.pool(o.position.x, o.position.z, 2.8 * Math.max(0.6, o.scale.x), 0.26 * r.warmK, WARM);
      if (r.ringT != null) G.ring(o.position.x, o.position.z, 0.3 + ease(r.ringT) * 4.2, 1.3 * (1 - r.ringT), GOLD);
      // 金星身后一团常驻的暖金柔光（光点层，不加绘制）：默认机位、手机上也一眼是全盒最亮的那一点（协调人 12-02）
      if (r.goldK > 0.01) {
        const sid = this.W.crownOf(id), so = sid != null ? W.objOf(sid) : null, b = so && so.children.find((c) => c.name === 'star');
        if (b) {
          b.getWorldPosition(_v);
          const k = r.goldK * (1.0 + 0.12 * Math.sin(T * 2.1) + 0.8 * r.glow);
          S.push(_v.x, _v.y, _v.z, GOLD.r * 0.55 * k, GOLD.g * 0.55 * k, GOLD.b * 0.55 * k, 2.4 * Math.max(0.6, so.scale.x), 2);
        }
      }
    }
    // 整盒暖一档：全岛一层很淡的暖洗（地面光层的一个大光池；不碰 F 的 SHADE 光量）
    if (this.globalK > 0.002) G.pool(0, 0, 7.6, 0.09 * this.globalK, WARM);
    for (const q of this.ripples) {             // 光纹：两道同心的金环一前一后推开（地面光层的环槽，共 4 个）
      const u = (T - q.t0) / 2.4, a = (0.7 + 1.1 * q.k) * Math.pow(1 - u, 1.5);
      G.ring(q.x, q.z, 0.5 + u * 6.4, a, GOLD);
      if (u > 0.08) G.ring(q.x, q.z, 0.5 + (u - 0.08) * 6.4, a * 0.55, WARM);
    }
    // 差一点
    for (const n of this.nears.values()) {
      const pulse = Math.max(0, Math.sin(T * 1.8 + n.anchor)) ** 2;
      if (n.missing === 'star') {
        const p = this.topOf(n.anchor); if (!p) continue;
        const k = 0.22 + 0.9 * pulse;           // 比金星弱得多：只是「这里还空着」             // 树尖空着：一点银光，一直若有若无，隔一会儿亮一下（像星星想上去）
        S.push(p.x, p.y + 0.12, p.z, SILVER.r * k, SILVER.g * k, SILVER.b * k, 0.65 + 0.35 * pulse, 1);
      } else if (n.missing === 'gift') {
        const o = W.objOf(n.anchor); if (!o) continue;
        G.pool(o.position.x, o.position.z, 1.0, 0.16 * pulse, GOLD);
      }
    }
    void sstep; void COL;
  }
  get count() { return this.recs.size; }
}
