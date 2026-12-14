// 道具注册表：自动收集本目录下所有道具模块（每个文件 default 导出 { id, create }）。
// 约定见 docs/props-api.md。不要在这里手写 import，新增文件即自动注册。
const modules = import.meta.glob('./*.js', { eager: true });

export const PROPS = {};
for (const [path, mod] of Object.entries(modules)) {
  if (path === './index.js') continue;
  const def = mod.default;
  if (def && def.id && typeof def.create === 'function') PROPS[def.id] = def;
}

/** 创建一个道具实例；该 id 尚未建模时返回 null，由调用方用占位体兜底。 */
export function createProp(id, ctx) {
  const def = PROPS[id];
  return def ? def.create(ctx) : null;
}
