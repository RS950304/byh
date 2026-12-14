// 节拍时钟：分段时间轴，每段内「速率随时间线性变化」。
//   段 { t0, p0, r0, a }：从音频时刻 t0、拍位置 p0 起，速率 r(t) = r0 + a·(t − t0)（拍/秒）。
//   pos(t) = p0 + r0·d + ½·a·d²（d = t − t0），精确、单调、可逆。
// 起步加速、暂停减速、恢复、换速度，都只是在「改动时刻」之后换一组段；改动时刻之前的 pos 永远不变，
// 所以已经排进音频时钟的音不会和画面错开。

export function createClock() {
  // 初始：停在 0 拍（速率 0 的「静止段」）
  let segs = [{ t0: -1e9, p0: 0, r0: 0, a: 0 }];

  const isRest = (s) => s.r0 <= 0 && s.a <= 0;
  function segAtTime(t) {
    for (let i = segs.length - 1; i >= 0; i--) if (segs[i].t0 <= t) return segs[i];
    return segs[0];
  }
  function posAt(t) {
    const s = segAtTime(t);
    const d = Math.max(0, t - s.t0);
    return s.p0 + s.r0 * d + 0.5 * s.a * d * d;
  }
  function rateAt(t) {
    const s = segAtTime(t);
    return Math.max(0, s.r0 + s.a * Math.max(0, t - s.t0));
  }
  /** 拍位置 p 在哪个音频时刻到达；到不了（停住了）返回 Infinity */
  function timeAt(p) {
    let s = null;
    for (let i = segs.length - 1; i >= 0; i--) if (segs[i].p0 <= p + 1e-12) { s = segs[i]; break; }
    if (!s) return -Infinity;
    const dp = p - s.p0;
    if (isRest(s)) return dp <= 1e-9 ? s.t0 : Infinity;   // 正好停在这一拍上（发条走完停在终点）也算到得了
    if (dp <= 0) return s.t0;
    let disc = s.r0 * s.r0 + 2 * s.a * dp;
    if (disc < 0 && disc > -1e-9) disc = 0;
    if (disc < 0) return Infinity;
    return s.t0 + (2 * dp) / (s.r0 + Math.sqrt(disc)); // 数值稳定的求根式，a 正负与 0 都适用
  }
  /**
   * 从 tc 起，速率从 rFrom（默认 = tc 时的速率）线性变到 rTo，用 beats 拍走完；之后保持 rTo（rTo = 0 即停住）。
   * 返回 { tEnd, pEnd }。
   */
  function ramp(tc, rTo, beats, rFrom = null) {
    const p = posAt(tc);
    const r = rFrom == null ? rateAt(tc) : rFrom;
    segs = segs.filter((s) => s.t0 < tc);
    if (!segs.length) segs.push({ t0: -1e9, p0: p, r0: 0, a: 0 });
    if (beats <= 0 || Math.abs(rTo - r) < 1e-12 || r + rTo <= 0) {
      segs.push({ t0: tc, p0: p, r0: rTo, a: 0 });
      return { tEnd: tc, pEnd: p };
    }
    const D = (2 * beats) / (r + rTo);
    segs.push({ t0: tc, p0: p, r0: r, a: (rTo - r) / D });
    segs.push({ t0: tc + D, p0: p + beats, r0: rTo, a: 0 });
    return { tEnd: tc + D, pEnd: p + beats };
  }
  /**
   * 旋律版拧发条（E-melody §3.3）：从 t 起用 dur 秒匀速把位置带到 pTo（可以往回走），之后停在 pTo（速率 0）。
   * 只在停着时用（这段时间不排程任何音）；timeAt 对往回走的那一段返回 Infinity / 段首，不会触发生成。
   */
  function glide(t, pTo, dur) {
    const p = posAt(t);
    segs = segs.filter((s) => s.t0 < t);
    if (!segs.length) segs.push({ t0: -1e9, p0: p, r0: 0, a: 0 });
    if (!(dur > 0) || Math.abs(pTo - p) < 1e-9) { segs.push({ t0: t, p0: pTo, r0: 0, a: 0 }); return { tEnd: t }; }
    segs.push({ t0: t, p0: p, r0: (pTo - p) / dur, a: 0 });
    segs.push({ t0: t + dur, p0: pTo, r0: 0, a: 0 });
    return { tEnd: t + dur };
  }
  /** 丢掉早于 t 很久的段（保留覆盖 t 的那一段） */
  function prune(t) {
    let k = 0;
    while (k + 1 < segs.length && segs[k + 1].t0 <= t) k++;
    if (k > 0) segs = segs.slice(k);
  }
  return { posAt, rateAt, timeAt, ramp, glide, prune, get segments() { return segs.map((s) => ({ ...s })); } };
}
