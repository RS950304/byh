// 收礼的看点：从这只盒子里挑一处连锁或奇观，先把起头的那一样拿开，开盖后由它落下来，当场传一遍。
import { evaluate } from '../core/reactions.js';
import { removeItem } from '../core/state.js';
import { STEPS } from '../core/grid.js';

const keyOf = (it) => `${it.ring}:${it.step}`;
const sig = (d) => `${d.form}|${[...d.states].sort().join(',')}|${d.pop || ''}`;
const dist = (a, b) => { const d = (((a - b) % STEPS) + STEPS) % STEPS; return Math.min(d, STEPS - d); };

/**
 * lampStep：表演那一刻灯下是第几拍。返回 { partial, item, impact, wonders, score } 或 null（盒子里没有任何反应）。
 * 分数 = 会被带动的东西数 + 奇观 − 离灯多远；它自己那一拍在表演之前就要响的降分（拿开会漏一个音）。
 */
export function pickShow(box, lampStep) {
  const full = evaluate(box);
  const at = new Map(box.items.map((it, i) => [keyOf(it), full.items[i]]));
  let best = null;
  for (const it of box.items) {
    const r = removeItem(box, it.ring, it.step);
    if (!r.ok) continue;
    const d = evaluate(r.box);
    const hit = r.box.items.filter((o, i) => sig(d.items[i]) !== sig(at.get(keyOf(o))));
    const wonders = full.wonderIds.filter((id) => !d.wonderIds.includes(id)).length;
    if (!hit.length && !wonders) continue;
    const near = Math.min(dist(it.step, lampStep), ...hit.map((o) => dist(o.step, lampStep)));
    const early = it.step <= lampStep + 1 ? 1.5 : 0;
    const score = Math.min(5, hit.length) + (hit.length > 1 ? 1 : 0) + 2 * Math.min(1, wonders) - 0.4 * near - early;
    if (!best || score > best.score) best = { partial: r.box, item: { ...it }, impact: hit.length, wonders, score, near };
  }
  return best;
}
