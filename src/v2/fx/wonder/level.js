// 奇观强度与多奇观画面优先级（docs/m2-contract.md §5「奇观强度」，第六轮设计 §4）
//   - 按圈 WONDER_LAP_LEVEL = 0.5 / 0.8 / 1 / 0.5；没在放（编辑、停住、前奏前）按第 1 圈
//   - 只有排第一的那个（WonderInst.top，或 wid === result.top）在第 3 圈到 1，其余封顶 0.8
//   - 平安夜在场时极光降到 0.5、只留青色
import { WONDER_LAP_LEVEL, WONDER_SECOND_CAP, AURORA_UNDER_EVE } from '../../contract.js';

/** lap：0..3（song:lap 的 lap），null = 没在放 */
export function lapLevel(lap) {
  return WONDER_LAP_LEVEL[lap == null ? 0 : Math.max(0, Math.min(3, lap))];
}

/** 这一条奇观实例此刻的目标强度和配色限制 */
export function wonderLevel(inst, result, lap) {
  let k = lapLevel(lap);
  const isTop = inst.top != null ? !!inst.top : (result && result.top === inst.wid);
  if (!isTop) k = Math.min(k, WONDER_SECOND_CAP);
  const eve = !!(result && result.wonders && result.wonders.some((w) => w.wid === 'eve'));
  let cyanOnly = false;
  if (inst.wid === 'aurora' && eve) { k = Math.min(k, AURORA_UNDER_EVE); cyanOnly = true; }
  return { level: k, top: isTop, climax: isTop && lap === 2, cyanOnly };
}

/** 第 3 圈对答（答句）时，谁来做「每答一句」的高潮动作：只给 top 那一条 */
export function climaxOwner(result) {
  if (!result || !result.wonders || !result.wonders.length) return null;
  return result.wonders.find((w) => w.top) || result.wonders.find((w) => w.wid === result.top) || null;
}
