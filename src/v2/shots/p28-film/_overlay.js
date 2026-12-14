// p28 拍片：静帧上的合成层（注入页面，盖在画布和界面之上；只在拍片脚本里用，产品代码不引用）。
//   霜字（玻璃上唯一自制的字）、音符（每件立件头顶）、指尖光点 + 涟漪、片尾卡、整体压暗。
//   window.__film.frost(text, { x, y, size, w })    x / y = 字块中心（CSS 像素）
//   window.__film.note(x, y, { k, hue })            k = 亮度 0..1
//   window.__film.finger(x, y, { ripple, trail })   trail = [[x, y], ...]（拖动轨迹）
//   window.__film.endcard()   window.__film.dim(k, { y0, y1 })   window.__film.fog(cx, cy, rx, ry, k)
(() => {
  if (window.__film) { window.__film.clear(); return; }
  const css = `
#film-ov { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; overflow: hidden; }
#film-ov * { box-sizing: border-box; }
#film-ov .fog { position: absolute; border-radius: 50%;
  backdrop-filter: blur(9px) brightness(1.22) saturate(.6); -webkit-backdrop-filter: blur(9px) brightness(1.22) saturate(.6);
  background: radial-gradient(closest-side, rgba(214,228,242,.30), rgba(214,228,242,.16) 55%, rgba(214,228,242,0));
  -webkit-mask-image: radial-gradient(closest-side, #000 35%, rgba(0,0,0,.6) 65%, transparent 100%); mask-image: radial-gradient(closest-side, #000 35%, rgba(0,0,0,.6) 65%, transparent 100%); }
#film-ov .frost { position: absolute; transform: translate(-50%, -50%); white-space: nowrap; text-align: center;
  font-family: "Noto Serif SC", "Source Han Serif SC", serif; font-weight: 600; letter-spacing: .34em; padding-left: .34em; line-height: 1.25; }
#film-ov .frost .halo { position: absolute; inset: 0; color: rgba(190,222,255,.0); text-shadow: 0 0 10px rgba(172,214,255,.85), 0 0 26px rgba(150,200,255,.55), 0 0 60px rgba(140,190,255,.30); padding-left: inherit; }
#film-ov .frost .ink { position: relative; color: transparent;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='1.15' numOctaves='2' seed='7'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 2.4 -1.05'/></filter><rect width='160' height='160' filter='url(%23n)'/></svg>"), linear-gradient(176deg, #ffffff 0%, #f1f8ff 38%, #d4e8fb 70%, #bcd9f5 100%);
  background-size: 160px 160px, 100% 100%; -webkit-background-clip: text; background-clip: text;
  filter: drop-shadow(0 0 1px rgba(255,255,255,.95)) drop-shadow(0 1px 1.5px rgba(10,24,40,.55)); }
#film-ov .fog.dk { backdrop-filter: blur(10px) brightness(.62) saturate(.55); -webkit-backdrop-filter: blur(10px) brightness(.62) saturate(.55); background: radial-gradient(closest-side, rgba(30,46,62,.35), rgba(30,46,62,.18) 60%, rgba(30,46,62,0)); }
#film-ov .frost.dk .ink { filter: drop-shadow(0 0 1px rgba(255,255,255,.95)) drop-shadow(0 0 5px rgba(6,16,28,.75)) drop-shadow(0 1px 1.5px rgba(10,24,40,.6)); }
#film-ov .note { position: absolute; transform: translate(-50%, -100%); }
#film-ov .note svg { display: block; overflow: visible; }
#film-ov .finger { position: absolute; width: 0; height: 0; }
#film-ov .finger .core { position: absolute; left: -15px; top: -15px; width: 30px; height: 30px; border-radius: 50%;
  background: radial-gradient(circle, rgba(255,255,255,1) 0 22%, rgba(255,246,222,.92) 34%, rgba(255,226,170,.45) 58%, rgba(255,214,150,0) 72%);
  box-shadow: 0 0 22px 8px rgba(255,232,190,.35); }
#film-ov .finger .rip { position: absolute; border-radius: 50%; border: 1.6px solid rgba(255,240,210,.9); box-shadow: 0 0 10px rgba(255,226,170,.55), inset 0 0 8px rgba(255,226,170,.35); }
#film-ov .trail { position: absolute; left: 0; top: 0; }
#film-ov .dim { position: absolute; left: 0; right: 0; }
#film-ov .end { position: absolute; left: 0; right: 0; top: 0; bottom: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
#film-ov .end .t { font-family: "Noto Serif SC", serif; font-weight: 700; font-size: 58px; letter-spacing: .42em; padding-left: .42em; line-height: 1.1; color: transparent;
  background: linear-gradient(180deg, #fff3cf 0%, #f2d79a 42%, #c9a457 78%, #e9cf8f 100%); -webkit-background-clip: text; background-clip: text;
  filter: drop-shadow(0 0 18px rgba(242,215,154,.35)) drop-shadow(0 2px 2px rgba(20,10,0,.6)); }
#film-ov .end .rule { width: 210px; height: 1px; margin: 26px 0 22px; background: linear-gradient(90deg, rgba(242,215,154,0), rgba(242,215,154,.85), rgba(242,215,154,0)); position: relative; }
#film-ov .end .rule::after { content: ""; position: absolute; left: 50%; top: 50%; width: 7px; height: 7px; transform: translate(-50%, -50%) rotate(45deg); background: #f2d79a; box-shadow: 0 0 8px rgba(242,215,154,.8); }
#film-ov .end .s { font-family: "Noto Serif SC", serif; font-weight: 600; font-size: 22px; letter-spacing: .3em; padding-left: .3em; color: #f6eedd; text-shadow: 0 1px 2px rgba(0,0,0,.7), 0 0 14px rgba(0,0,0,.5); }
#film-ov .end .c { margin-top: 18px; font-family: "Noto Serif SC", serif; font-weight: 500; font-size: 15.5px; letter-spacing: .36em; padding-left: .36em; color: rgba(242,215,154,.92); text-shadow: 0 1px 2px rgba(0,0,0,.8); }
`;
  const st = document.createElement('style'); st.id = 'film-ov-css'; st.textContent = css; document.head.appendChild(st);
  const ov = document.createElement('div'); ov.id = 'film-ov'; document.body.appendChild(ov);
  const el = (cls, html) => { const e = document.createElement('div'); e.className = cls; if (html != null) e.innerHTML = html; ov.appendChild(e); return e; };
  const NOTE = (k, hue) => {
    const c1 = hue === 'ice' ? '#e9f6ff' : '#fff1c8', c2 = hue === 'ice' ? '#9fd4ff' : '#f2c76a';
    const a = 0.45 + 0.55 * k;
    return `<svg width="26" height="34" viewBox="0 0 26 34"><defs><radialGradient id="g" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${c1}" stop-opacity="${0.75 * a}"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></radialGradient></defs>
      <circle cx="11" cy="22" r="${15 + 7 * k}" fill="url(#g)"/>
      <g fill="${c1}" stroke="${c2}" stroke-width=".6" opacity="${a}" style="filter: drop-shadow(0 0 ${3 + 5 * k}px ${c2})">
        <ellipse cx="9" cy="26.5" rx="5.6" ry="4.1" transform="rotate(-22 9 26.5)"/>
        <rect x="13.2" y="5" width="1.9" height="21.5" rx=".9"/>
        <path d="M14.2 5 C 17.5 7.5, 22.5 9, 21.5 15.5 C 20.8 12.2, 18 11, 14.2 10.6 Z"/>
      </g></svg>`;
  };
  window.__film = {
    clear() { ov.innerHTML = ''; },
    hide(sel) { const s = document.createElement('style'); s.className = 'film-hide'; s.textContent = `${sel} { visibility: hidden !important; opacity: 0 !important; }`; document.head.appendChild(s); },
    unhide() { for (const s of document.querySelectorAll('style.film-hide')) s.remove(); },
    fog(cx, cy, rx, ry, k = 1) { const e = el('fog'); Object.assign(e.style, { left: `${cx - rx}px`, top: `${cy - ry}px`, width: `${2 * rx}px`, height: `${2 * ry}px`, opacity: k }); return e; },
    frost(text, { x, y, size = 30, fog = true, dark = false, a = 1 } = {}) {
      const lines = String(text).split('\n');
      if (fog) { const w = Math.max(...lines.map((l) => l.length)) * size * 1.36 + size * 2.4, h = lines.length * size * 1.25 + size * 2.2; const f = this.fog(x, y, w / 2, h / 2, 0.95 * a); if (dark) f.classList.add('dk'); }
      const e = el('frost' + (dark ? ' dk' : '')); e.style.left = `${x}px`; e.style.top = `${y}px`; e.style.fontSize = `${size}px`; e.style.opacity = a;
      const body = lines.map((l) => l.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join('<br>');
      e.innerHTML = `<div class="halo">${body}</div><div class="ink">${body}</div>`;
      return e;
    },
    note(x, y, { k = 1, hue = 'gold', s = 1, a = 1 } = {}) { const e = el('note', NOTE(k, hue)); e.style.left = `${x}px`; e.style.top = `${y}px`; e.style.transform = `translate(-50%, -100%) scale(${s})`; e.style.transformOrigin = '50% 100%'; e.style.opacity = a; return e; },
    finger(x, y, { ripple = 2, trail = null, r0 = 22 } = {}) {
      if (trail && trail.length > 1) {
        const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('width', innerWidth); svg.setAttribute('height', innerHeight); svg.setAttribute('class', 'trail');
        const d = 'M' + trail.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join(' L');
        svg.innerHTML = `<defs><linearGradient id="tg" gradientUnits="userSpaceOnUse" x1="${trail[0][0]}" y1="${trail[0][1]}" x2="${x}" y2="${y}"><stop offset="0" stop-color="#ffe6b0" stop-opacity="0"/><stop offset="1" stop-color="#fff4dc" stop-opacity=".85"/></linearGradient></defs>
          <path d="${d}" fill="none" stroke="url(#tg)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" style="filter: blur(2.2px)"/>
          <path d="${d}" fill="none" stroke="url(#tg)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
        ov.appendChild(svg);
      }
      const e = el('finger'); e.style.left = `${x}px`; e.style.top = `${y}px`;
      let h = '';
      for (let i = 0; i < ripple; i++) { const r = r0 + i * 16, a = 0.85 - i * 0.32; h += `<div class="rip" style="left:${-r}px;top:${-r}px;width:${2 * r}px;height:${2 * r}px;opacity:${a}"></div>`; }
      e.innerHTML = h + '<div class="core"></div>';
      return e;
    },
    /** 指尖：a = 光点透明度；p = 涟漪进度 0..1（null = 不画涟漪） */
    tap(x, y, { a = 1, p = null } = {}) {
      const e = el('finger'); e.style.left = `${x}px`; e.style.top = `${y}px`;
      let h = '';
      if (p != null && p >= 0 && p <= 1) for (const [d, k] of [[0, 1], [0.18, 0.7]]) { const q = Math.max(0, Math.min(1, (p - d) / (1 - d))); if (q <= 0) continue; const r = 16 + 52 * (1 - Math.pow(1 - q, 2)); h += `<div class="rip" style="left:${-r}px;top:${-r}px;width:${2 * r}px;height:${2 * r}px;opacity:${(1 - q) * 0.95 * k}"></div>`; }
      h += `<div class="core" style="opacity:${a};transform:scale(${0.85 + 0.15 * a})"></div>`;
      e.innerHTML = h; return e;
    },
    trail(pts, { a = 1 } = {}) {
      if (!pts || pts.length < 2) return null;
      const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', innerWidth); svg.setAttribute('height', innerHeight); svg.setAttribute('class', 'trail'); svg.style.opacity = a;
      const d = 'M' + pts.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join(' L'), [x0, y0] = pts[0], [x1, y1] = pts[pts.length - 1];
      svg.innerHTML = `<defs><linearGradient id="tg2" gradientUnits="userSpaceOnUse" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"><stop offset="0" stop-color="#ffe6b0" stop-opacity=".12"/><stop offset="1" stop-color="#fff4dc" stop-opacity=".9"/></linearGradient></defs>
        <path d="${d}" fill="none" stroke="url(#tg2)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" style="filter: blur(2.4px)"/>
        <path d="${d}" fill="none" stroke="url(#tg2)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
      ov.appendChild(svg); return svg;
    },
    /** 人格卡快切：一张只有立绘的卡（家族色底），不带字 */
    portrait(url, color, { w = 420, cy = 0.5 } = {}) {
      const bg = el('dim'); Object.assign(bg.style, { top: 0, height: '100%', background: 'rgba(4,10,12,.96)' });
      const h = Math.round(w * 1.36), e = el('pcard');
      Object.assign(e.style, { position: 'absolute', left: `${(innerWidth - w) / 2}px`, top: `${innerHeight * cy - h / 2}px`, width: `${w}px`, height: `${h}px`, borderRadius: '18px',
        background: `radial-gradient(ellipse 75% 60% at 50% 42%, ${color}ee, ${color}88 55%, #0b1416 100%)`, boxShadow: `0 0 0 1px rgba(242,215,154,.55), 0 0 0 7px rgba(10,22,24,.9), 0 0 0 8px rgba(242,215,154,.35), 0 30px 60px rgba(0,0,0,.6)` });
      e.innerHTML = `<img src="${url}" style="position:absolute;left:8%;top:6%;width:84%;height:88%;object-fit:contain;filter:drop-shadow(0 18px 18px rgba(0,0,0,.45))">`;
      return e;
    },
    dim(k = 0.5, { y0 = 0, y1 = innerHeight, grad = false } = {}) {
      const e = el('dim'); Object.assign(e.style, { top: `${y0}px`, height: `${y1 - y0}px`, background: grad ? `linear-gradient(180deg, rgba(4,8,14,${k * 0.55}) 0%, rgba(4,8,14,${k}) 45%, rgba(4,8,14,${k}) 70%, rgba(4,8,14,${k * 0.7}) 100%)` : `rgba(4,8,14,${k})` }); return e;
    },
    endcard({ y = 0.5, a = 1, rise = 0, lines = null } = {}) {
      const L = lines || ['拧给你听', '圣诞前，做一只送给 TA', '链接在评论区'];
      const e = el('end', `<div class="t">${L[0]}</div><div class="rule"></div><div class="s">${L[1]}</div><div class="c">${L[2]}</div>`);
      e.style.paddingTop = `${(y - 0.5) * 2 * innerHeight}px`; e.style.opacity = a; e.style.transform = `translateY(${rise}px)`;
      return e;
    },
  };
})();
