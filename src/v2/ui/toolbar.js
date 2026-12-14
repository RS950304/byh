// 工具栏（G，第一阶段三态）：播放键上的整首进度环（[edit·b1] 原在「看」上，挪到 #playbtn）+ 歌名下一行「第 2 圈，共 4 圈」；演出（拧满）时工具栏收成只剩「看」。
//   - 进度环：随这一首的拍位置从 0 走到满（起步拍 → 终点拍），每圈开头一道刻度（拧满 4 道、轻拧 1 道），
//     刻度之前那一小段是前奏，最后一道刻度之后的那圈里含收尾。放完停在满圈，0.9 秒后淡出。
//   - 收起：先淡出（0.35 秒），淡完再把其余按钮拿出排版（只剩「看」那一格）；解锁时反过来。
const TAU = Math.PI * 2;
const SVGNS = 'http://www.w3.org/2000/svg';
const clamp01 = (x) => Math.max(0, Math.min(1, x));

export function createToolbar(ui) {
  const btn = ui.querySelector('#playbtn') || ui.querySelector('[data-tool="look"]');   // [edit·b1]
  const lapEl = ui.querySelector('.laptxt');
  let lapShown = '';
  function setLap(t) { if (!lapEl || t === lapShown) return; lapShown = t; lapEl.textContent = t; ui.classList.toggle('has-lap', !!t); }
  const svg = btn ? btn.querySelector('.prog') : null;
  const arc = svg ? svg.querySelector('.prog-arc') : null;
  const ticksG = svg ? svg.querySelector('.prog-ticks') : null;
  let songKey = null, shown = false, frac = 0, hideT = 0, collapseT = 0;

  function setArc(f) {
    frac = f;
    if (arc) arc.style.strokeDashoffset = String(100 - 100 * f);
  }
  function buildTicks(song) {
    if (!ticksG) return;
    while (ticksG.firstChild) ticksG.removeChild(ticksG.firstChild);
    const span = Math.max(1, song.end - song.from);
    for (let j = 0; j < (song.laps || 1); j++) {
      const f = clamp01((song.lapStart + j * 32 - song.from) / span), a = f * TAU;
      const l = document.createElementNS(SVGNS, 'line');
      const c = Math.cos(a), s = Math.sin(a);
      l.setAttribute('x1', (24 + 19.6 * c).toFixed(2)); l.setAttribute('y1', (24 + 19.6 * s).toFixed(2));
      l.setAttribute('x2', (24 + 25.4 * c).toFixed(2)); l.setAttribute('y2', (24 + 25.4 * s).toFixed(2));
      ticksG.appendChild(l);
    }
  }
  /** 每帧：song = music.song（没在放 / 中途停了为 null），pos = 当前拍位置 */
  function progress(song, pos) {
    if (!svg) return;
    if (!song) {
      if (!shown) return;
      shown = false; songKey = null;
      if (frac > 0.97) setArc(1);                     // 发条走完：停在满圈再淡出
      clearTimeout(hideT);
      hideT = setTimeout(() => { if (!shown) { svg.classList.remove('on'); btn.classList.remove('playing'); setLap(''); } }, frac > 0.97 ? 900 : 0);
      return;
    }
    // [edit·b1] 第几圈（只读 song.laps 和拍位置；前奏算第 1 圈）。轻拧只唱一圈
    { const n = Math.max(1, song.laps || 1), k = Math.max(0, Math.min(n - 1, Math.floor((pos - song.lapStart) / 32)));
      setLap(n === 1 ? '只唱一圈' : `第 ${k + 1} 圈，共 ${n} 圈`); }
    const key = `${song.from}:${song.end}`;
    if (key !== songKey) { songKey = key; buildTicks(song); setArc(0); }
    setArc(clamp01((pos - song.from) / Math.max(1, song.end - song.from)));
    if (!shown) { shown = true; clearTimeout(hideT); svg.classList.add('on'); btn.classList.add('playing'); }
  }
  /** 演出：其余工具淡出并收起；解锁：放回来再淡入 */
  function setPerforming(on) {
    const b = document.body;
    clearTimeout(collapseT);
    if (on) {
      b.classList.add('performing');
      collapseT = setTimeout(() => b.classList.add('performed'), 360);
    } else {
      b.classList.remove('performed');
      requestAnimationFrame(() => requestAnimationFrame(() => b.classList.remove('performing')));
    }
  }
  return { progress, setPerforming, get frac() { return frac; }, get shown() { return shown; }, get lap() { return lapShown; } };
}
