// 地面变化的驱动（contract §4、§5）：派生层（融水 / 冰）一律经 B 的 terrain.setWave 演，演完才 setDerived。
//
// 画面上「已经显示出来的派生层」shown 由两部分拼成：
//   revealed：首演演完（或直接落成常驻）的实例，key → { val, cells }
//   retreating：已被下一次求值删掉、还在退回的实例（演完才拿掉）
// 还在排队、没演到的实例不在 shown 里 —— 所以首演那一刻画面才变。
//
// 两个波前槽（B 的 setWave slot 0 | 1）：from/to 都是整张派生层；本驱动保证同时在演的两条改的格子不重叠
// （融水只在暖区、冰只在暖区外，两盏灯的融雪圈重叠格两条都列，但同一时刻只有一条首演在演）。
// 两槽都忙时（例如同时退回三条），多出来的直接落定（setDerived），不排队。
import { CELLS, DERIVED, GRID, GRID_EXT, CELL } from '../contract.js';
//
// 12-01 H2 补充：
//   - 波前的 from 一律取「画面上正显示的那一层」（上一次 apply 的结果），to 取合成后的新层。这样同一次松手里别的实例
//     悄悄换了格子（silent），也由这条首演 / 退回一起演出来，不会先跳一下。
//   - silent(item)：已显示的实例换格子但不落定（交给同一次松手里的首演 / 退回带出来）。
//     hold(key, cells)：这些格暂时由「还在排队、没演到的」实例 key 托着（雪人 A 的格被新来的雪人 B 分走时，B 演之前它们仍是冰）。
//   - wave(..., { geo })：结冰沿水走。geo = { seeds, x, z }：从 seeds 格（到 (x, z) 的直线距离起步）沿新旧两层的冰格走倒角距离，
//     交给 B 的 setWave(w.reach)；句柄带 maxR（沿水走到最远改动格的距离）和 reach。

export const GROUND_RID = Object.freeze({ N1: DERIVED.MELT, N2: DERIVED.ICE });

const cx = (n) => -GRID_EXT + ((n % GRID) + 0.5) * CELL, cz = (n) => -GRID_EXT + (((n / GRID) | 0) + 0.5) * CELL;
/**
 * 沿水的到达距离：在 from、to 里是 val 的格上（冰：新旧两层的冰）从 seeds 出发走倒角距离（横竖 1 格、斜 1.5 格，世界单位），
 * seeds 的起步距离 = 到 (x, z) 的直线距离。返回 { reach: Float32Array(CELLS)（-1 = 不在冰上）, maxR = 最远改动格 + 余量 }。
 * 走不到的改动格（比如另一片早就有的冰长大了）按到 (x, z) 的直线距离补。
 */
export function reachOf(from, to, val, { seeds, x, z }) {
  const reach = new Float32Array(CELLS).fill(-1);
  const on = (n) => from[n] === val || to[n] === val;
  const q = [];
  for (const n of seeds) { if (!on(n)) continue; const d = Math.hypot(cx(n) - x, cz(n) - z); if (reach[n] < 0 || d < reach[n]) { reach[n] = d; q.push(n); } }
  // 小图（几百格）：反复松弛到不动为止
  const D1 = CELL, D2 = CELL * 1.5;
  while (q.length) {
    const n = q.shift(), i = n % GRID, r0 = reach[n];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ii = i + di, m = n + dj * GRID + di;
      if (ii < 0 || ii >= GRID || m < 0 || m >= CELLS || !on(m)) continue;
      if (di && dj && !on(n + di) && !on(n + dj * GRID)) continue;   // 斜走要有一格横竖邻居也在冰上
      const d = r0 + (di && dj ? D2 : D1);
      if (reach[m] < 0 || d < reach[m] - 1e-6) { reach[m] = d; q.push(m); }
    }
  }
  let far = 0;
  for (let n = 0; n < CELLS; n++) {
    if (from[n] === to[n]) continue;
    if (reach[n] < 0) reach[n] = Math.hypot(cx(n) - x, cz(n) - z);
    far = Math.max(far, reach[n]);
  }
  return { reach, maxR: far > 0 ? far + CELL * 0.8 + 0.3 : 0 };
}

export function createGround(terrain) {
  const real = () => typeof terrain.setDerived === 'function' && typeof terrain.setWave === 'function';
  const revealed = new Map(), retreating = new Map();
  const slots = [null, null];
  let last = null;

  function compose(skip = null, extra = null) {
    const d = new Uint8Array(CELLS);
    for (const [k, e] of revealed) if (k !== skip && k !== 'hold:' + skip) for (const c of e.cells) d[c] = e.val;
    for (const [k, e] of retreating) if (k !== skip) for (const c of e.cells) if (!d[c]) d[c] = e.val;
    if (extra) for (const c of extra.cells) d[c] = extra.val;
    return d;
  }
  const same = (a, b) => { if (!a || !b) return false; for (let n = 0; n < CELLS; n++) if (a[n] !== b[n]) return false; return true; };
  function apply() {
    const d = compose();
    if (same(d, last)) return;
    last = d;
    if (real()) terrain.setDerived(d);
    api.onApply?.(d);
  }

  const api = {
    get real() { return real(); },
    shown: () => compose(),
    isGround: (item) => GROUND_RID[item.rid] != null,
    /** 直接落成常驻（打开链接、示范、清空、队列溢出、没有演出的实例） */
    reveal(item) { if (!api.isGround(item)) return; revealed.set(item.key, { val: GROUND_RID[item.rid], cells: item.cells }); revealed.delete('hold:' + item.key); retreating.delete(item.key); apply(); },
    /** 直接拿掉（不演）；它托着的格一起放掉 */
    forget(key) { const a = revealed.delete(key), b = retreating.delete(key), c = revealed.delete('hold:' + key); if (a || b || c) apply(); },
    /** 已显示的实例换一份格子，但先不落定（同一次松手里的首演 / 退回会一起演出来）。返回丢掉的格 */
    silent(item) {
      const e = revealed.get(item.key);
      if (!e) return [];
      const now = new Set(item.cells), lost = e.cells.filter((c) => !now.has(c));
      e.cells = item.cells;
      return lost;
    },
    /** 这些格暂由还没演到的实例 key 托着（显示为 val），它落定 / 被忘掉时放开 */
    hold(key, val, cells) { if (!cells.length) return; const h = revealed.get('hold:' + key); revealed.set('hold:' + key, { val, cells: h ? [...new Set([...h.cells, ...cells])] : cells }); },
    /** 画面上正显示的派生层 */
    displayed: () => last || compose(),
    /** 已显示的实例换了一份格子（kept 里 grew / shrank）。animate 时从 (x, z) 推一个 0→far 的短波前 */
    patch(item, at) {
      const e = revealed.get(item.key);
      if (!e) return null;
      const from = last || compose();
      e.cells = item.cells;
      const to = compose();
      if (!at || !real()) { apply(); return null; }
      return api._wave(from, to, at, false, () => apply());
    },
    /** 一切归位：shown = 结果里的全部实例；停掉所有波前 */
    snapAll(result) {
      for (let k = 0; k < 2; k++) if (slots[k]) { slots[k].kill(); }
      revealed.clear(); retreating.clear();
      for (const r of result.reactions) if (api.isGround(r)) revealed.set(r.key, { val: GROUND_RID[r.rid], cells: r.cells });
      apply();
    },
    /**
     * 首演的波前：从 (x, z) 推开，handle.set(u) 推进（u 0..1，半径 = maxR·u），handle.done() 落定。
     * 退回（retreat = true）：实例先进 retreating，半径从 maxR 缩到 0，done() 拿掉。
     */
    wave(item, { x, z, maxR, retreat = false, from: u0 = null, geo = null }) {
      if (!api.isGround(item)) return null;
      const val = GROUND_RID[item.rid];
      if (retreat) {
        const e = revealed.get(item.key) || retreating.get(item.key) || { val, cells: item.cells };
        const from = last || compose();
        revealed.delete(item.key); revealed.delete('hold:' + item.key);
        retreating.set(item.key, e);
        const to = compose(item.key);
        const g = geo ? reachOf(from, to, val, geo) : null;
        last = from;                                  // 退回从正显示的那一层起步（不先跳）
        return api._wave(from, to, { x, z, maxR: g ? g.maxR : maxR, u0, reach: g && g.reach }, true, () => { retreating.delete(item.key); apply(); });
      }
      const from = last || compose(item.key), to = compose(null, { val, cells: item.cells });
      const g = geo ? reachOf(from, to, val, geo) : null;
      return api._wave(from, to, { x, z, maxR: g ? g.maxR : maxR, u0, reach: g && g.reach }, false, () => { revealed.set(item.key, { val, cells: item.cells }); revealed.delete('hold:' + item.key); apply(); });
    },
    _wave(from, to, { x, z, maxR, u0, reach = null }, invert, onDone) {
      const k = slots[0] ? (slots[1] ? -1 : 1) : 0;
      const w = { from, to, x, z, radius: invert ? maxR * (u0 ?? 1) : maxR * (u0 ?? 0), invert };
      if (reach) w.reach = reach;
      let alive = true;
      const h = {
        slot: k, w,
        set(u) {
          if (!alive) return;
          w.radius = invert ? maxR * (1 - u) * (u0 ?? 1) : maxR * Math.max(u0 ?? 0, u);
          if (k >= 0 && real()) terrain.setWave(k, w);
        },
        /** 落定：setDerived(to) 再 setWave(slot, null)（contract §4 的顺序） */
        done() { if (!alive) return; alive = false; onDone(); if (k >= 0) { slots[k] = null; if (real()) terrain.setWave(k, null); } },
        /** 半路停掉，不落定（反放时由新的退回接手） */
        kill() { if (!alive) return; alive = false; if (k >= 0) { slots[k] = null; if (real()) terrain.setWave(k, null); } },
        get radius() { return w.radius; },
        maxR, reach,
      };
      if (k >= 0) { slots[k] = h; if (real()) terrain.setWave(k, w); }
      else { onDone(); alive = false; }                 // 没有空槽：直接落定
      return h;
    },
    stats() { return { revealed: revealed.size, retreating: retreating.size, slots: slots.map((s) => (s ? +s.radius.toFixed(2) : null)) }; },
  };
  return api;
}
