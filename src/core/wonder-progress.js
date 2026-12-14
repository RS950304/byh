// 奇观「完成度」：盘面离每个奇观还差几步。只读 WONDERS 表与 evaluate 的结果，不改判定。纯函数，与 items 的存储顺序无关。
import { WONDERS, matches } from './reactions.js';
import { neighborsOf, cellKey } from './grid.js';

/**
 * @returns [{ id, have, need, near, members, lacks, key }]，只列「有了一部分、还没成」的；按 WONDERS 表序、再按格位。
 *   have / need  已有几份、要几份（节日树按状态数，极光按连成一段的块数，流星雨按同拍颗数，温泉按挨着的暖石数）
 *   near         只差一步（need − have === 1）
 *   members      相关东西的下标（按格位排）；温泉第一个是水面
 *   lacks        节日树还缺哪些状态（其余奇观为空数组）。给内部用，界面不要把它说出来
 *   key          同一状态的标识：奇观编号 + 相关东西的格位（节日树再加上已有的状态）
 */
export function wonderProgress(box, derived, wonders = WONDERS) {
  const items = box.items, d = derived.items;
  const order = (a, b) => items[a].ring - items[b].ring || items[a].step - items[b].step;
  const byCell = items.map((_, i) => i).sort(order);
  const at = new Map(items.map((it, i) => [cellKey(it.ring, it.step), i]));
  const adj = (i) => neighborsOf(items[i].ring, items[i].step).map((c) => at.get(cellKey(c.ring, c.step))).filter((j) => j !== undefined);
  const out = [];
  const add = (id, have, need, members, lacks = [], extra = '') => {
    if (have < 1 || have >= need) return;
    out.push({ id, have, need, near: need - have === 1, members, lacks, key: `${id}|${members.map((i) => cellKey(items[i].ring, items[i].step)).join()}${extra ? '|' + extra : ''}` });
  };
  for (const w of wonders) {
    if (w.type === 'each') {
      const { states = [], ...rest } = w.member;
      for (const i of byCell) {
        if (!matches(rest, d[i])) continue;
        const got = states.filter((s) => d[i].states.includes(s));
        add(w.id, got.length, states.length, [i], states.filter((s) => !got.includes(s)), got.join());
      }
    } else if (w.type === 'component') {
      const set = new Set(byCell.filter((i) => matches(w.member, d[i])));
      const seen = new Set();
      for (const s of byCell) {
        if (!set.has(s) || seen.has(s)) continue;
        const comp = [], q = [s];
        seen.add(s);
        while (q.length) { const i = q.pop(); comp.push(i); for (const j of adj(i)) if (set.has(j) && !seen.has(j)) { seen.add(j); q.push(j); } }
        add(w.id, comp.length, w.minCount, comp.sort(order));
      }
    } else if (w.type === 'sameStep') {
      const by = new Map();
      for (const i of byCell) if (matches(w.member, d[i])) by.set(items[i].step, [...(by.get(items[i].step) || []), i]);
      for (const [, ms] of [...by].sort((a, b) => a[0] - b[0])) add(w.id, ms.length, w.minCount, ms);
    } else if (w.type === 'cluster') {
      for (const i of byCell) {
        if (!matches(w.center, d[i])) continue;
        let have = 0, need = 0;
        const parts = [];
        for (const req of w.around) {
          const hit = adj(i).filter((j) => matches(req.match, d[j]));
          have += Math.min(hit.length, req.min); need += req.min;
          parts.push(...hit);
        }
        add(w.id, have, need, [i, ...[...new Set(parts)].sort(order)]);
      }
    }
  }
  return out;
}
