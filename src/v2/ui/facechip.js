// [cam·F2] 「设为 TA 的第一眼」小签（docs/反馈五条方案.html 2.3）：
//   作者自己拖过视角、停手 1 秒后，在罩子下沿浮出；转回 TA 的那一面附近（±20°）时自动收起。不常驻，不占底栏。
//   写信页「换一面」：回到布置，先浮出一句「转一转，挑 TA 先看到的一面」，拖过之后换成可点的那张。
//   h = { diff(): 此刻看到的这一面和 TA 那一面差多少（弧度，±π）, can(): 现在能不能出（布置中、没在唱、没在按）,
//         rect(): 罩子的屏幕框（domeRect）, floor(): 底部界面（连浮钮）上沿的 y, onSet(): 点了 }
const NEAR = (20 * Math.PI) / 180;

export function createFaceChip(h) {
  const el = document.createElement('div');
  el.id = 'facechip';
  const b = document.createElement('button');
  b.type = 'button';
  el.appendChild(b);
  document.body.appendChild(el);
  for (const t of ['pointerdown', 'pointerup']) el.addEventListener(t, (e) => e.stopPropagation());
  let armAt = 0, on = false, hint = false;
  const TXT = { set: '设为 TA 的第一眼', hint: '转一转，挑 TA 先看到的一面' };
  function show(kind) {
    hint = kind === 'hint';
    b.textContent = TXT[kind];
    b.disabled = hint;
    el.classList.toggle('hint', hint);
    if (!on) { on = true; place(); requestAnimationFrame(() => el.classList.add('on')); }
  }
  function hide() { if (!on) return; on = false; hint = false; el.classList.remove('on'); }
  function place() {
    const r = h.rect && h.rect();
    if (!r) return;
    const w = el.offsetWidth || 160, hh = el.offsetHeight || 34;
    const x = Math.max(8, Math.min(innerWidth - w - 8, r.cx - w / 2));
    const y = Math.max(8, Math.min(h.floor() - hh - 10, r.yCut + 10));
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  b.addEventListener('click', (e) => { e.stopPropagation(); if (hint || !on) return; hide(); armAt = 0; h.onSet(); });
  return {
    /** 拖完视角（松手那一刻）：1 秒后再看要不要出 */
    dragged() { armAt = performance.now() + 1000; if (hint) hide(); },
    /** 写信页「换一面」 */
    hint() { armAt = 0; show('hint'); },
    hide() { hide(); armAt = 0; },
    update() {
      if (!h.can()) { if (on && !hint) hide(); if (on) place(); return; }
      const d = Math.abs(h.diff());
      if (on && !hint && d <= NEAR) { hide(); armAt = 0; return; }   // 转回 TA 那一面了
      if (!on && armAt && performance.now() >= armAt) { armAt = 0; if (d > NEAR) show('set'); }
      if (on) place();
    },
    get on() { return on; }, get hinting() { return hint; }, el,
  };
}
