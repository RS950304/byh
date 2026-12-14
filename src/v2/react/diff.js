// 两次求值之间的变化（首演 / 退回用）。docs/m2-contract.md §3、contract.js 的 Diff。
// prev 为 null = 第一次求值：一切都算新增，initial = true（G 打开链接、示范时照样落成常驻，不演首演，那由 cause 决定）。
import { CELLS, CELL, DERIVED } from '../contract.js';

const EMPTY = { derived: new Uint8Array(CELLS), warm: new Uint8Array(CELLS), propStates: {}, reactions: [], wonders: [], top: null, near: [], gifts: [], bridges: [] };

function cellDiff(a, b, pred) {
  const added = [], removed = [];
  for (let n = 0; n < CELLS; n++) {
    const x = pred(a[n]), y = pred(b[n]);
    if (y && !x) added.push(n); else if (x && !y) removed.push(n);
  }
  return { added, removed };
}
function setDiff(a, b) {
  const A = new Set(a), B = new Set(b);
  return { added: b.filter((x) => !A.has(x)), removed: a.filter((x) => !B.has(x)) };
}
const ids = (r) => Object.keys(r.propStates).map(Number).sort((a, b) => a - b);

/**
 * @param {import('../contract.js').Result|null} prev
 * @param {import('../contract.js').Result} next
 * @returns {import('../contract.js').Diff}
 */
export function diff(prev, next) {
  const initial = !prev;
  const p = prev || EMPTY;
  const pi = ids(p), ni = ids(next);
  const props = setDiff(pi, ni);

  // 反应：按 key 对；kept 里格子变了的进 grew / shrank
  const pr = new Map(p.reactions.map((r) => [r.key, r])), nr = new Map(next.reactions.map((r) => [r.key, r]));
  const reactions = { added: [], removed: [], kept: [], grew: [], shrank: [] };
  for (const r of next.reactions) {
    const o = pr.get(r.key);
    if (!o) { reactions.added.push(r); continue; }
    reactions.kept.push(r.key);
    const d = setDiff(o.cells, r.cells);
    if (d.added.length) reactions.grew.push({ key: r.key, cells: d.added });
    if (d.removed.length) reactions.shrank.push({ key: r.key, cells: d.removed });
  }
  for (const r of p.reactions) if (!nr.has(r.key)) reactions.removed.push(r);

  const cells = {
    melt: cellDiff(p.derived, next.derived, (v) => v === DERIVED.MELT),
    ice: cellDiff(p.derived, next.derived, (v) => v === DERIVED.ICE),
    warm: cellDiff(p.warm, next.warm, (v) => v === 1),
  };

  // 每件状态、光调（两边都按 id 升序走一遍并集）
  const all = [...new Set([...pi, ...ni])].sort((a, b) => a - b);
  const states = [], light = [];
  for (const id of all) {
    const a = p.propStates[id], b = next.propStates[id];
    const d = setDiff(a ? a.states : [], b ? b.states : []);
    if (d.added.length || d.removed.length) states.push({ id, added: d.added, removed: d.removed });
    const lf = a ? a.light : null, lt = b ? b.light : null;
    if (lf !== lt) light.push({ id, from: lf, to: lt });
  }

  // 奇观：key 与变体都相同才算同一个（节日树从 lamp 变成 cedar，画面不同，要重新揭晓）
  const wk = (w) => `${w.key}|${w.variant}`;
  const pw = new Set(p.wonders.map(wk)), nw = new Set(next.wonders.map(wk));
  const wonders = {
    added: next.wonders.filter((w) => !pw.has(wk(w))),
    removed: p.wonders.filter((w) => !nw.has(wk(w))),
    top: { from: p.top, to: next.top },
  };

  const pn = new Set(p.near.map((x) => x.key)), nn = new Set(next.near.map((x) => x.key));
  const near = { added: next.near.filter((x) => !pn.has(x.key)), removed: p.near.filter((x) => !nn.has(x.key)) };

  const pg = new Map(p.gifts.map((g) => [g.id, g.content])), ng = new Map(next.gifts.map((g) => [g.id, g.content]));
  const gifts = [];
  for (const id of [...new Set([...pg.keys(), ...ng.keys()])].sort((a, b) => a - b)) {
    const f = pg.get(id) ?? null, t = ng.get(id) ?? null;
    if (f !== t) gifts.push({ id, from: f, to: t });
  }
  return { initial, props, reactions, cells, states, light, wonders, near, gifts, bridges: bridgeDiff(p.bridges || [], next.bridges || []) };
}

/**
 * 小桥（12-02 xB）：同 key 同种 = 同一座；否则同种、中点挪了 ≤ 2 格的也算同一座（把路刷宽一点，中点挪半格，不该重新首演）。
 * 配对按新桥顺序、取最近的旧桥（平局取旧桥在前的），一座旧桥只配一次。changed = 位置 / 长度 / 冻没冻变了（画面要更新）。
 */
const MOVE2 = (2 * CELL) * (2 * CELL);
function bridgeDiff(pb, nb) {
  const used = new Set(), kept = [], added = [];
  const mid = (b) => [(b.ax + b.bx) / 2, (b.az + b.bz) / 2];
  const same = (o, b) => o.ax === b.ax && o.az === b.az && o.bx === b.bx && o.bz === b.bz && o.frozen === b.frozen && o.width === b.width;
  const pending = [];
  for (const b of nb) {
    const k = pb.findIndex((o) => o.key === b.key && o.kind === b.kind);
    if (k >= 0) { used.add(k); kept.push({ from: b.key, to: b.key, bridge: b, changed: !same(pb[k], b) }); } else pending.push(b);
  }
  for (const b of pending) {
    const [mx, mz] = mid(b);
    let bk = -1, bd = Infinity;
    pb.forEach((o, k) => {
      if (used.has(k) || o.kind !== b.kind) return;
      const [ox, oz] = mid(o), d = (ox - mx) * (ox - mx) + (oz - mz) * (oz - mz);
      if (d <= MOVE2 && d < bd) { bd = d; bk = k; }
    });
    if (bk >= 0) { used.add(bk); kept.push({ from: pb[bk].key, to: b.key, bridge: b, changed: true }); } else added.push(b);
  }
  const removed = pb.filter((_, k) => !used.has(k));
  return { added, removed, kept };
}

/** 一份 diff 是否什么都没变（G 可用来跳过演出） */
export function isEmptyDiff(d) {
  return !d.initial && !d.props.added.length && !d.props.removed.length && !d.reactions.added.length && !d.reactions.removed.length
    && !d.reactions.grew.length && !d.reactions.shrank.length && !d.cells.melt.added.length && !d.cells.melt.removed.length
    && !d.cells.ice.added.length && !d.cells.ice.removed.length && !d.cells.warm.added.length && !d.cells.warm.removed.length
    && !d.states.length && !d.light.length && !d.wonders.added.length && !d.wonders.removed.length && d.wonders.top.from === d.wonders.top.to
    && !d.near.added.length && !d.near.removed.length && !d.gifts.length
    && !(d.bridges && (d.bridges.added.length || d.bridges.removed.length || d.bridges.kept.some((k) => k.changed)));
}
