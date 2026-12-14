// 草稿：自己摆的盒子和正在写的信。每次改动（含撤销、重做）立即存，刷新、后退、回首页都找得回。
// 只存「自己动过手」的盒子：挑现成盒子时的展示、收到的礼物都不进来。
// 信跟着盒子走：每只盒子有个编号，信按编号记。新开的盒子编号是新的，信就是空的；
// 落盘的只有「正在摆的那只盒子」的信，其余的只在这次打开期间有效。
const BOX_KEY = 'musicbox.draft.v1', LETTER_KEY = 'musicbox.letter.v2';
const read = (k) => { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
let seq = 0;
/** 一只新盒子的编号 */
export const newBoxId = () => `${Date.now().toString(36)}-${(++seq).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
export const EMPTY_LETTER = Object.freeze({ to: '', text: '', from: '', secret: true });

export function createDrafts({ enabled = true } = {}) {
  // 隐私模式写不进去时，至少这一次打开期间还在
  let box = null, boxId = null;
  const letters = new Map();
  if (enabled) {
    const b = read(BOX_KEY), l = read(LETTER_KEY);
    box = b?.box || null;
    boxId = box ? b.id || newBoxId() : null;
    if (l && l.id && l.id === boxId) letters.set(l.id, { ...EMPTY_LETTER, to: l.to || '', text: l.text || '', from: l.from || '', secret: l.secret !== false });
    try { localStorage.removeItem('musicbox.letter.v1'); } catch (e) { /* 忽略 */ }
  }
  const persist = () => { if (enabled && boxId) write(LETTER_KEY, letters.has(boxId) ? { id: boxId, ...letters.get(boxId) } : null); };
  return {
    get enabled() { return enabled; },
    /** 有没有可以接着摆的（空盒不算） */
    get has() { return !!(box && Array.isArray(box.items) && box.items.length); },
    get count() { return box && Array.isArray(box.items) ? box.items.length : 0; },
    /** 正在摆的那只盒子的编号 */
    get boxId() { return boxId; },
    box: () => (box ? structuredClone(box) : null),
    saveBox(b, id) {
      if (!enabled) return;
      box = structuredClone(b);
      const changed = id !== boxId;
      boxId = id;
      write(BOX_KEY, { v: 1, box, id });
      if (changed) persist();
    },
    drop() { box = null; boxId = null; if (enabled) { write(BOX_KEY, null); write(LETTER_KEY, null); } },
    letter: (id) => (letters.has(id) ? { ...letters.get(id) } : null),
    saveLetter(id, l) {
      letters.set(id, { to: l.to, text: l.text, from: l.from, secret: l.secret !== false });
      if (id === boxId) persist();
    },
  };
}
