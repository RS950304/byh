// 壳（G）的挂载框架：事件总线、功能开关、各线模块的按需加载与挂载。见 docs/m2-contract.md §10。
//
// 规矩：
//   - 各线模块不存在 / 加载失败 / init 抛错 → 记一行 console.info，壳照常跑（降级），不出页面报错。
//   - ?stub=<名字>[,<名字>…] 强制不用某条线（react / fx / wonders / look / music / stage / props；all = 全部）。
//   - ?ff=<开关>,-<开关> 打开 / 关闭功能开关（见 FLAG_DEFAULTS）。
import { BUS } from '../contract.js';

// —— 总线 ——
export function createBus() {
  const map = new Map();
  return {
    on(name, fn) { if (!map.has(name)) map.set(name, new Set()); map.get(name).add(fn); return () => map.get(name)?.delete(fn); },
    off(name, fn) { map.get(name)?.delete(fn); },
    emit(name, payload) {
      const s = map.get(name);
      if (!s) return;
      for (const fn of [...s]) { try { fn(payload); } catch (e) { console.error(`[bus] ${name} 的监听出错：`, e); } }
    },
    names: BUS,
  };
}

// —— 功能开关 ——
export const FLAG_DEFAULTS = {
  invite: true,     // 首屏钥匙邀请（呼吸 + 一句话）
  hint60: true,     // 60 秒没碰到反应：差一点的灯呼吸两下
  yield: true,      // 放不下自动让位
  howto: true,      // 「怎么玩」一页（[fb·p2a] 右上角「?」；不再听完第一首自动弹）
  welcome: true,    // [fb·p2a] 第一次来的欢迎卡（三步怎么玩 + 现成盒 + 从空景开始）
  tapProp: true,    // 点立件：做过线小动作 + 唱一声
  tapDome: true,    // 点罩子：扬一团雪 + 玻璃轻响
  shake: true,      // 拖视角时来回晃：下雪
  blizzard: true,   // 彩蛋：持续摇 → 一圈暴风雪
  midnight: true,   // 彩蛋：播放中跨过 0:00 → 12 声钟
  rings: true,      // 拿着立件 / 刷子悬停：影响圈
  picker: true,     // 选款界面（look 模块不在时自动隐藏，+picker 强制显示）
  kinds: false,     // 开发用：builder 已有但 KIND_BUILT 还是 false 的种类也上工具栏
  grassB: false,    // 草的尺度档（R5，lab/foliage.js GRASS_TIERS）：默认 A 档（细草 ×0.6 / 剑叶 ×0.5 加密）；?ff=grassB 再细再密一档；?ff=grassOld 第八轮前原样
  grassOld: false,
  // 第一阶段（12-02 用户拍板 R2/R3/R4）：做 / 听 / 收 三态
  focusMake: false, // 做的时候首演聚焦推镜头（C1 原型）。用户「选工具不要跳镜头」：默认关，?ff=focusMake 打开对比
  // 第七轮 · 精装器物（lab/luxe.js）：luxe = 全开（焦散除外）；子开关单独开 / 关（?ff=luxe,-luxeGlass）。
  // 子开关的默认值是「没写 ?ff 时」的状态（第八轮 R11 拆开挑着用；12-02 第 1 阶段：底座 / 钥匙改完，默认开）
  luxe: false,      // 全部精装
  luxeEnv: true,    // 暖色房间反射环境图（?ff=-luxeEnv 回到原来的深蓝影棚）
  luxeBase: true,   // 阶梯线脚 + 瘤木 + 嵌线 + 加高底座 + 扇贝雕花拉丝钥匙座
  luxeGlass: true,  // 罩子薄壳折射 + 轻色散 + 真菲涅尔。没写 ?ff 时只在桌面开，手机（LOW 档）关；写明 ?ff=luxeGlass 或 luxe 才在手机上开
  luxeFoot: true,   // 罩脚透明厚玻璃环
  luxeCaustic: false, // 台面焦散贴花（美术否决，只给 ?ff=luxeCaustic 对照；?ff=luxe 也不带它）
};
export function readFlags(qs, capture) {
  const f = { ...FLAG_DEFAULTS };
  if (capture) { f.invite = false; f.howto = false; f.hint60 = false; f.welcome = false; }   // 截图模式：不弹首屏邀请、欢迎卡和「怎么玩」，不呼吸（?ff=welcome 可单开）
  const forced = new Set();
  for (const raw of (qs.get('ff') || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const off = raw.startsWith('-'), k = raw.replace(/^[-+]/, '');
    if (k in f) { f[k] = !off; forced.add(k); }
  }
  f._forced = forced;
  return f;
}

// —— 各线模块 ——
// 路径是约定里的文件位置（§10、§11）。glob 在文件还不存在时返回空表；文件一出现，vite 会重新载入页面。
const LINE_MODS = import.meta.glob(['../react/index.js', '../fx/index.js', '../fx/wonder/index.js', '../look.js']);
const PROP_MODS = import.meta.glob(['../../../lab/props/gift.js', '../../../lab/props/popout.js', '../../../lab/props/star.js', '../../../lab/props/lily.js', '../../../lab/props/guest.js', '../../../lab/props/lights.js', '../../../lab/props/bird.js', '../../../lab/props/cottage.js', '../../../lab/props/plum.js']);   // [xA] 灯串、小鸟；[scene·r2] 小木屋、糖梅树
const LINE_PATH = { react: '../react/index.js', fx: '../fx/index.js', wonders: '../fx/wonder/index.js', look: '../look.js' };
const PROP_PATH = { gift: '../../../lab/props/gift.js', popout: '../../../lab/props/popout.js', star: '../../../lab/props/star.js', lily: '../../../lab/props/lily.js', guest: '../../../lab/props/guest.js', lights: '../../../lab/props/lights.js', bird: '../../../lab/props/bird.js', cottage: '../../../lab/props/cottage.js', plum: '../../../lab/props/plum.js' };

export function stubbed(qs, name) {
  const s = (qs.get('stub') || '').split(',');
  return s.includes('all') || s.includes(name);
}
async function load(table, path, name, qs) {
  if (stubbed(qs, name)) return null;
  const f = table[path];
  if (!f) return null;
  try { return await f(); } catch (e) { console.info(`[v2] ${name} 模块加载失败，降级：`, e && e.message); return null; }
}
/** 所有线的模块：{ react, fx, wonders, look, props: { gift, popout, star, lily, guest, lights, bird } }（没有的为 null） */
export async function loadLines(qs) {
  const names = Object.keys(LINE_PATH);
  const mods = await Promise.all(names.map((n) => load(LINE_MODS, LINE_PATH[n], n, qs)));
  const out = Object.fromEntries(names.map((n, i) => [n, mods[i]]));
  const pn = Object.keys(PROP_PATH);
  const pm = stubbed(qs, 'props') ? pn.map(() => null) : await Promise.all(pn.map((n) => load(PROP_MODS, PROP_PATH[n], 'props/' + n, qs)));
  out.props = Object.fromEntries(pn.map((n, i) => [n, pm[i]]));
  return out;
}

/**
 * 依次挂载：init(ctx) → { update?(dt, now, pos), dispose?() }（look 另外返回 set/get/setNight/setMinor）。
 * 返回已挂载的列表；某个挂载失败就跳过它。
 */
export function mountAll(list, ctx) {
  const mounted = [];
  for (const [name, mod] of list) {
    if (!mod || typeof mod.init !== 'function') continue;
    try {
      const api = mod.init(ctx) || {};
      mounted.push({ name, api });
      if (name === 'look') ctx.look = api;
    } catch (e) { console.info(`[v2] ${name} 挂载失败，降级：`, e && e.message); }
  }
  return mounted;
}
/** 每帧调各模块的 update；某个模块抛错只停它自己（报一次错） */
export function updateAll(mounted, dt, now, pos) {
  for (const m of mounted) {
    if (!m.api.update || m.dead) continue;
    try { m.api.update(dt, now, pos); } catch (e) { m.dead = true; console.error(`[v2] ${m.name}.update 出错，已停用：`, e); }
  }
}
