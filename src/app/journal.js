// 图鉴（手账）数据：已发现的反应、奇观、每样东西「遇见过谁」、最长连锁、界面逐层露出的进度。
// 存在 localStorage（评审 5.3：没有账号，换浏览器会丢，页脚如实说明）。?capture=1 时只存在内存里，保证截图与自动化可复现。
// 「只有自己做出来的才算」：只有用户的编辑（放、拿、拉线、撤销重做）会记进来，载入现成盒子 / 别人的盒子不算。
import { RULES, WONDERS, evaluate } from '../core/reactions.js';
import { ITEM_ORDER } from '../core/items.js';
import { createBox } from '../core/state.js';

const KEY = 'musicbox.journal.v1';
const REACTION_IDS = RULES.filter((r) => !r.decor).map((r) => r.id);
const WONDER_IDS = WONDERS.map((w) => w.id);

/** 每样东西能和哪些东西起反应（两两并排时有非装饰反应）。启动时算一次，「空心圆的数量是真实的」 */
function computePartners() {
  const out = Object.fromEntries(ITEM_ORDER.map((k) => [k, new Set()]));
  for (const a of ITEM_ORDER) {
    for (const b of ITEM_ORDER) {
      const box = { ...createBox(), items: [{ kind: a, ring: 4, step: 0 }, { kind: b, ring: 4, step: 1 }] };
      const r = evaluate(box);
      if (r.events.length) { out[a].add(b); out[b].add(a); }
    }
  }
  return Object.fromEntries(Object.entries(out).map(([k, s]) => [k, [...s].sort((x, y) => ITEM_ORDER.indexOf(x) - ITEM_ORDER.indexOf(y))]));
}

function today() {
  const d = new Date();
  return `${d.getMonth() + 1}.${d.getDate()}`;
}

export function createJournal({ persist = true } = {}) {
  const blank = () => ({ reactions: {}, wonders: {}, pairs: {}, meet: {}, longest: 0, ui: { journal: false, drawerHinted: false } });
  let data = blank();
  if (persist) {
    try { const s = localStorage.getItem(KEY); if (s) data = { ...blank(), ...JSON.parse(s) }; } catch (e) { /* 隐私模式等：照常用内存 */ }
  }
  const save = () => { if (!persist) return; try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* 忽略 */ } };
  const PARTNERS = computePartners();

  return {
    PARTNERS,
    REACTION_IDS, WONDER_IDS,
    get data() { return data; },
    has(id) { return !!(data.reactions[id] || data.wonders[id]); },
    count() { return Object.keys(data.reactions).length; },
    wonderCount() { return Object.keys(data.wonders).length; },
    /**
     * 用户编辑之后调用。返回这次新发现的编号（按表序：先反应后奇观）。
     * @param {object} derived  evaluate 的结果
     * @param {object} box
     * @param {object} prev     编辑之前的 evaluate 结果
     * @param {object} prevBox
     * 只记这一次编辑新带出来的：现成盒子、别人送的盒子里原本就有的反应和奇观，不因为动了别处就算自己发现的（评审 5.3）
     */
    record(derived, box, prev = null, prevBox = null) {
      const fresh = [];
      const keyOf = (D, b, e) => { const t = b.items[e.target]; return `${e.rule}:${t.kind}:${t.ring}:${t.step}`; };
      const had = new Set(prev ? prev.events.map((e) => keyOf(prev, prevBox, e)) : []);
      const mine = derived.events.filter((e) => !had.has(keyOf(derived, box, e)));
      const rules = new Set(mine.map((e) => e.rule));
      for (const id of derived.fired) if (rules.has(id) && !data.reactions[id]) { data.reactions[id] = today(); fresh.push(id); }
      const wKey = (b, w) => w.id + w.members.map((i) => `${b.items[i].ring}:${b.items[i].step}`).sort().join();
      const hadW = new Set(prev ? prev.wonders.map((w) => wKey(prevBox, w)) : []);
      for (const id of derived.wonderIds) if (!data.wonders[id] && derived.wonders.some((w) => w.id === id && !hadW.has(wKey(box, w)))) { data.wonders[id] = today(); fresh.push(id); }
      for (const e of mine) {
        const a = box.items[e.target].kind;
        for (const p of e.partners) {
          const b = box.items[p].kind;
          (data.meet[a] ||= {})[b] = true;
          (data.meet[b] ||= {})[a] = true;
        }
      }
      if (derived.longestChain > data.longest && derived.longestChain > (prev ? prev.longestChain : 0)) data.longest = derived.longestChain;
      if (fresh.length) data.ui.journal = true;
      save();
      return fresh;
    },
    /** 这条是哪两样东西凑成的：[起因, 结果] 的种类（名牌与图鉴格里的两个图标） */
    setPair(id, pair) { data.pairs[id] = pair; save(); },
    setUi(k, v) { data.ui[k] = v; save(); },
    reset() { data = blank(); save(); },
    /** 给 __mb.discovered() 和图鉴面板 */
    snapshot() {
      return {
        reactions: { ...data.reactions },
        wonders: { ...data.wonders },
        pairs: { ...data.pairs },
        meet: Object.fromEntries(Object.entries(data.meet).map(([k, v]) => [k, Object.keys(v)])),
        partners: PARTNERS,
        longest: data.longest,
        found: Object.keys(data.reactions).length,
        total: REACTION_IDS.length,
        ui: { ...data.ui },
      };
    },
  };
}
