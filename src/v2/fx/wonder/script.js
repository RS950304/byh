// 首演 / 退回的小剧本：时间用 0..1 的进度 u 写（C1 的队列按 dur × slow 推进 u，第一次发现自动放慢一倍）。
//   span(a, b, fn(k))   u 在 [a, b] 里时 k 从 0 走到 1；走过了补一次 fn(1)
//   at(a, fn)           u 到 a 时调一次
// 交给 C1 的句柄：{ dur, update(u, dt), end(), cancel() }
export class Script {
  constructor(dur) { this.dur = dur; this.seg = []; this.ev = []; this.u = 0; this.onCancel = null; }
  span(a, b, fn) { this.seg.push({ a, b, fn, done: false }); return this; }
  at(a, fn) { this.ev.push({ a, fn, done: false }); return this; }
  update(u) {
    this.u = u;
    for (const s of this.seg) {
      if (s.done || u < s.a) continue;
      const k = s.b > s.a ? Math.min(1, (u - s.a) / (s.b - s.a)) : 1;
      s.fn(k);
      if (k >= 1) s.done = true;
    }
    for (const e of this.ev) if (!e.done && u >= e.a) { e.done = true; e.fn(); }
  }
  end() { this.update(1); }
  cancel() { if (this.onCancel) this.onCancel(this.u); }
  handle() { return { dur: this.dur, update: (u) => this.update(u), end: () => this.end(), cancel: () => this.cancel() }; }
}

export const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 3));
export const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
