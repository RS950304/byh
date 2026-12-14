// 六页签试排（运行时注入 CSS / DOM，不改源码）：手机 = 只有选中页签带小人剪影；电脑 = 中间面板加宽到 600
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const out = {};
for (const [W, H, phone, tag] of [[390, 844, true, 'phone390'], [360, 780, true, 'phone360'], [1440, 900, false, 'desk1440'], [1100, 800, false, 'desk1100']]) {
  const b = await launch(W, H);
  const { page } = await open(b, BASE + '?capture', { phone, W, H });
  await frames(page, 20);
  out[tag] = await page.evaluate((phone) => {
    const box = document.querySelector('#ui .tabs'), t0 = box.querySelector('.tab');
    for (const [cat, nm] of [['look', '外观'], ['bg', '背景']]) { const c = t0.cloneNode(true); c.dataset.cat = cat; c.classList.remove('on'); c.querySelector('b').textContent = nm; box.appendChild(c); }
    const st = document.createElement('style');
    st.textContent = phone
      ? `#ui .tabs{gap:6px;justify-content:flex-start;overflow-x:auto;scrollbar-width:none} #ui .tab{flex:none;padding:0 9px} #ui .tab .sil{display:none} #ui .tab.on{padding-left:38px} #ui .tab.on .sil{display:grid} #ui .tab+.tab::before{left:-5px}`
      : `#ui .pnl-cats{width:600px} #ui .tabs{gap:12px}`;
    document.head.appendChild(st);
    const tb = box.getBoundingClientRect();
    return { boxW: Math.round(tb.width), scrollW: box.scrollWidth, wraps: [...box.querySelectorAll('.tab b')].some((x) => x.getBoundingClientRect().height > 24) };
  }, phone);
  await frames(page, 4);
  await page.screenshot({ path: path.join(HERE, `try_六页签_${tag}.jpg`), type: 'jpeg', quality: 85, clip: phone ? { x: 0, y: H - 260, width: W, height: 260 } : { x: 0, y: H - 180, width: W, height: 180 } });
  await b.close();
}
console.log(JSON.stringify(out));
