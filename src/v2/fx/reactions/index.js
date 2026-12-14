// C1 的 8 条反应演出（N5 点亮、N10 拆礼物归 C2，在 fx/wonder/ 里注册）。
import { melt } from './melt.js';
import { freeze } from './freeze.js';
import { grow, frost, warmth } from './plant.js';
import { reflect, hearth, echo } from './misc.js';
import { gaze, doze, watch } from './xb.js';   // [xB] 12-02 R9：雪人对望、小住客靠灯睡 / 看雪人

export const REACTION_PERFORMERS = Object.freeze({ N1: melt, N2: freeze, N3: grow, N4: frost, N6: warmth, N12: reflect, N17: hearth, N18: echo, N19: gaze, N20: doze, N21: watch });
