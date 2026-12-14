// [p23·加载·Fable] 把 out/ 里的实测数字填进报告模板 → docs/加载速度分析_Fable.html。
//   node src/v2/shots/p23-load-fable/build-report.mjs
// 模板 report.tpl.html 里的 <!--T:名字--> 换成这里算出来的表格；正文手写，数字表由数据生成，免得抄错。
import fs from 'node:fs'; import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const J = (f) => JSON.parse(fs.readFileSync(path.join(here, 'out', f), 'utf8'));
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const s1 = (ms) => (ms == null ? '—' : (ms / 1000).toFixed(1));
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const SC = [['desk', 'make', '做礼物 · 电脑'], ['desk', 'recv', '收礼 · 电脑'], ['phone', 'make', '做礼物 · 手机档'], ['phone', 'recv', '收礼 · 手机档']];
const quiet = (d, m) => J(`${d}_${m}.json`).runs;
const busy = (d, m) => [1, 2, 3].flatMap((i) => { try { return J(`final_${d}_${m}_${i}.json`).runs; } catch (e) { return []; } });
const T = {};

// —— 基线 ——
{
  const row = (name, f) => `<tr><td>${name}</td>` + SC.map(([d, m]) => { const q = quiet(d, m).map(f), all = [...q, ...busy(d, m).map(f)].filter((x) => x != null); return q.every((x) => x == null) ? '<td class="n">—</td>' : `<td class="n"><b>${s1(med(q))}</b> <span class="dim">${s1(Math.min(...all))}–${s1(Math.max(...all))}</span></td>`; }).join('') + '</tr>';
  T.base = '<table><tr><th>时刻（秒，从导航算）</th>' + SC.map((s) => `<th>${s[2]}</th>`).join('') + '</tr>'
    + row('模块开始执行', (r) => r.marks.modules) + row('收礼：加载屏上出现信封', (r) => r.seen.earlyEnv) + row('WebGL 上下文建好', (r) => r.marks.renderer)
    + row('场景建完（JS）', (r) => r.marks.sceneBuilt) + row('首帧那批着色器编完', (r) => r.marks.compiled) + row('<b>加载屏退完 = 可操作</b>', (r) => r.marks.revealed)
    + row('收礼：桌上信封可以点', (r) => r.seen.envelope) + row('主线程最长一次卡住', (r) => Math.max(0, ...r.longtasks.map((l) => l[1]))) + '</table>';
}
// —— 分段 ——
{
  const SEG = [
    ['到模块开始执行（下载 0.64 MB 脚本 + 解析）', (m) => m.modules],
    ['模块 → 上下文建好（收礼含等信封淡入）', (m) => m.renderer - m.modules],
    ['贴图 + 地形 + 草花石头', (m) => m.layers - m.renderer],
    ['环境图 + 底座 + 玻璃罩', (m) => m.case - m.layers],
    ['舞台、外观、特效、奇观、工具栏', (m) => m.ui - m.case],
    ['<b>盒子里的内容（刷地 + 摆件）</b>', (m) => m.box - m.ui],
    ['<b>陪伴松鼠 + 封存仪式 + 守盒人等</b>', (m) => m.sceneBuilt - m.box],
    ['只等着色器（场景建完 → 编完）', (m) => m.compiled - m.sceneBuilt],
    ['第一帧（上传贴图几何、后期链）', (m) => m.frame1Done - m.compiled],
    ['揭开动画', (m) => m.revealed - m.frame1Done],
  ];
  T.seg = '<table><tr><th>段</th>' + SC.map((s) => `<th>${s[2]}</th>`).join('') + '</tr>'
    + SEG.map(([n, f]) => `<tr><td>${n}</td>` + SC.map(([d, m]) => `<td class="n">${s1(med(quiet(d, m).map((r) => f(r.marks))))}</td>`).join('') + '</tr>').join('')
    + '<tr><td><b>合计</b></td>' + SC.map(([d, m]) => `<td class="n"><b>${s1(med(quiet(d, m).map((r) => r.marks.revealed)))}</b></td>`).join('') + '</tr></table>';
}
// —— 自身耗时前 30 ——
const NOTE = {
  'HTMLCanvasElement.getContext @ (native)': '建 WebGL 上下文（无头浏览器偏大，真机见第 6 节）',
  '(program) @ (native)': '浏览器自己：解析编译脚本、样式、排版、绘制',
  'mergeVertices @ three': '合并重复顶点（每个顶点拼字符串当键）；松鼠 3 次占 1.3 秒',
  'overflow @ src/v2/ui/dock.js': '工具栏量宽：卡片每改一次 hidden 就强制整页排版一次',
  'vis @ (native)': '探针第一次读样式触发的整页样式计算（页面本来也要算这一次）',
  'finish @ src/v2/companion/squirrel.js': '松鼠几何合成（形变目标、逐顶点）',
  'getX @ three': '逐顶点读属性（松鼠合成、蜡封射线）', 'getY @ three': '同上', 'getZ @ three': '同上', 'fromBufferAttribute @ three': '同上', 'getVertexPosition @ three': '蜡封找位置的射线求交',
  'onFirstUse @ three': '程序第一次用：取全部 uniform 位置（同步往返）',
  'stamp @ lab/terrain.js': '刷地（示范盒的笔画）', 'h2 @ lab/util.js': '噪声哈希（地形、散布层、收礼时重建网格）',
  'proto.<computed> @ (native)': '贴图 / 缓冲上传', 'add2 @ src/v2/ui/dock.js': '量工具栏占位（强制排版）', 'measure @ src/v2/ui/dock.js': '同上',
  '(garbage collector) @ (native)': '垃圾回收', 'syncHeights @ src/v2/fx/decal.js': '贴花层取地形高度',
  'getDataURL @ three': '松鼠壳毛材质 clone 时把贴图序列化成 dataURL（白做）', 'Skin @ src/v2/companion/squirrel.js': '松鼠蒙皮权重',
  'prepTorso @ src/v2/companion/sculpt.js': '松鼠躯干雕刻', 'main @ src/v2/main.js': '壳本身', 'proto.shaderSource @ (native)': '提交着色器源码',
  'add @ lab/props/kit.js': '摆件拼几何', 'recompute @ lab/terrain.js': '地形法线 / 高度重算', 'getExtension @ three': '第一次问扩展（等显卡进程回话）',
  'smooth$3 @ lab/util.js': '噪声插值', 'cell @ lab/foliage.js': '草花按格散布', '_computeIntersections @ three': '蜡封射线求交', 'checkGeometryIntersection @ three': '蜡封射线求交',
  'supportOf @ src/v2/companion/squirrel.js': '松鼠蒙皮', 'Float32BufferAttribute @ three': '几何属性分配', 'subVectors @ three': '向量运算（射线、合成）',
};
{
  const p = J('cpu_phone_make.json'), d = new Map(J('cpu_desk_make.json').selfFn.map(([v, k]) => [k, v]));
  T.self = `<table><tr><th>#</th><th>函数 @ 源文件</th><th>手机档自身耗时</th><th>占比</th><th>电脑</th><th>是什么</th></tr>`
    + p.selfFn.slice(0, 30).map(([v, k], i) => `<tr><td class="n">${i + 1}</td><td><code>${esc(k)}</code></td><td class="n">${v} ms</td><td class="n">${(v / p.busy * 100).toFixed(1)}%</td><td class="n">${d.has(k) ? d.get(k) + ' ms' : '—'}</td><td class="dim">${NOTE[k] || ''}</td></tr>`).join('')
    + `</table><p class="note">手机档 = 4× 降速下的采样毫秒数，主线程共忙 ${(p.busy / 1000).toFixed(1)} 秒；采样开销约 5–10%，看排名和占比。前 30 合计 ${(p.selfFn.slice(0, 30).reduce((s, x) => s + x[0], 0) / p.busy * 100).toFixed(0)}%。</p>`;
}
// —— 归责 ——
const BN = {
  'src/v2/main.js': '壳：建上下文（2.0 秒，无头浏览器偏大）、每帧渲染、刷地', 'src/v2/companion/squirrel.js': '松鼠外形（摆件那只 + 陪伴那只各建一遍）', 'src/v2/companion/sculpt.js': '松鼠雕刻件', 'src/v2/companion/shell.js': '松鼠壳毛',
  'lab/props/kit.js': '摆件拼几何（雪人、路灯、小屋、礼物盒…）', 'src/v2/ritual/index.js': '3D 蜡封找位置（59 条射线）', 'src/v2/ui/dock.js': '工具栏量尺寸（强制排版）', 'src/v2/warmup.js': '发着色器、取 uniform 位置',
  'lab/terrain.js': '地形、刷地', 'lab/luxe.js': '环境图（PMREM）、瘤木烘焙', 'lab/util.js': '噪声', 'lab/stone.js': '石头几何', 'lab/pedestal.js': '底座、钥匙', 'lab/foliage.js': '草、花、灌木', 'lab/props.js': '摆件', 'src/v2/fx/decal.js': '贴花层',
  'lab/autodeco.js': '自动点缀', 'lab/cliff.js': '崖石、岸石', '(无业务调用者) (program)': '浏览器自己：解析脚本、样式、排版', '(无业务调用者) vis': '首次整页样式计算', '(无业务调用者) (garbage collector)': '垃圾回收', 'src/v2/data/grid.js': '网格量化 / 由网格重建地形（收礼、读存盘时）',
};
{
  const a = J('cpu_phone_make.json'), b = new Map(J('cpu_phone_recv.json').blameSrc.map(([v, k]) => [k, v])), c = new Map(J('cpu_desk_make.json').blameSrc.map(([v, k]) => [k, v]));
  T.blame = '<table><tr><th>源文件（含它引起的 three / 浏览器原生耗时）</th><th>做 · 手机档</th><th>收 · 手机档</th><th>做 · 电脑</th><th>内容</th></tr>'
    + a.blameSrc.slice(0, 20).map(([v, k]) => `<tr><td><code>${esc(k)}</code></td><td class="n">${v} ms</td><td class="n">${b.has(k) ? b.get(k) + ' ms' : '—'}</td><td class="n">${c.has(k) ? c.get(k) + ' ms' : '—'}</td><td class="dim">${BN[k] || ''}</td></tr>`).join('') + '</table>';
}
// —— 着色器时间线 ——
{
  const r = J('desk_make_shaders.json').runs[0];
  const WHO = [[/uKind,uDrum,uLines/, '瘤木 / 漆面贴图烘焙（lab/luxe.js，只用来烘一张贴图）'], [/uShellTex/, '松鼠壳毛（最后才发出：陪伴松鼠排在盒子内容之后才建）'], [/uTime,uMask,uDerTex/, '地面（lab/terrain.js）'], [/uPool/, '奇观地面（首帧看不见）'], [/uRise,uA/, '极光层（首帧看不见）'], [/uSweep/, '底座、钥匙（精装）'], [/uLit,uMoss/, '石头'], [/uSt0,uShadePal/, '摆件 / 松鼠（统一着色 + 状态）'], [/uShadePal,uShadeLamps/, '统一着色（lab/shade.js：草 / 花 / 石 / 摆件其中之一）']];
  const ps = r.progs.filter((p) => p.done != null && p.t0 < r.marks.compiled + 50).map((p) => ({ ...p, d: p.done - p.t0 })).sort((x, y) => y.d - x.d).slice(0, 8);
  T.shaders = `<table><tr><th>程序（按特征 uniform 认）</th><th>源码</th><th>发出</th><th>就绪</th><th>用时</th></tr>`
    + ps.map((p, i) => `<tr><td>${(WHO.find(([re]) => re.test(p.sig)) || [0, p.sig || '（内置材质）'])[1]} <span class="dim"><code>${esc(p.sig.split(',').slice(0, 3).join(','))}</code></span></td><td class="n">${Math.round(p.len / 1024)} KB</td><td class="n">${s1(p.t0)}</td><td class="n">${s1(p.done)}</td><td class="n"><b>${s1(p.d)}</b></td></tr>`).join('')
    + `</table><p class="note">这一次：盒子内容建完 ${s1(r.marks.box)}、场景建完 ${s1(r.marks.sceneBuilt)}、首帧那批编完 ${s1(r.marks.compiled)} 秒（当时机器上别的车道在跑浏览器，整条比基线慢，看相对位置）。就绪时刻靠每 40 毫秒轮询，主线程忙时只会记晚。程序总数 ${r.programs}，首帧那批 ${r.firstFramePrograms}。</p>`;
}
// —— 网络 ——
{
  const r = quiet('phone', 'recv')[1], m = quiet('phone', 'make')[1];
  const row = (k, name) => { const a = r.byKind.find((x) => x.k === k), b = m.byKind.find((x) => x.k === k); return `<tr><td>${name}</td><td class="n">${b.n}</td><td class="n">${b.kb} KB</td><td class="n">${b.raw} KB</td><td class="n">${a.n}</td><td class="n">${a.kb} KB</td></tr>`; };
  T.net = '<table><tr><th>类别</th><th>做 · 个数</th><th>做 · 传输（gzip）</th><th>做 · 解压后</th><th>收 · 个数</th><th>收 · 传输</th></tr>' + row('js', '脚本（17 个块，一次全发）') + row('css', '样式') + row('img', '图片（webp）') + row('bin', '松鼠雕刻件') + '</table>'
    + `<p class="note">Fast 4G 下：脚本 ${s1(r.byKind[0].end)} 秒下完，模块开始执行前共 ${r.beforeModules.n} 个请求 ${r.beforeModules.kb} KB，揭开前共 ${m.beforeReveal.n}（做）/ ${r.beforeReveal.n}（收）个请求、${m.beforeReveal.kb} / ${r.beforeReveal.kb} KB。</p>`;
}
// —— 对照实验 ——
{
  const one = (f, g) => { try { return med(J(f).runs.map(g)); } catch (e) { return null; } };
  const rev = (r) => r.marks.revealed, wait = (r) => r.marks.compiled - r.marks.sceneBuilt, env = (r) => r.seen.earlyEnv;
  const R = [
    ['回访（脚本、图片、显卡着色器缓存都是热的）', [['desk_make_warm.json', '电脑 · 做'], ['desk_recv_warm.json', '电脑 · 收'], ['phone_make_warm.json', '手机档 · 做'], ['phone_recv_warm.json', '手机档 · 收']]],
    ['假装没有并行编译（KHR_parallel_shader_compile）', [['desk_make_nopar.json', '电脑 · 做'], ['phone_recv_nopar.json', '手机档 · 收']]],
    ['慢网（Slow 4G，约 1.6 Mbps）', [['phone_recv_slow4g.json', '手机档 · 收']]],
    ['显卡进程先热过（真实浏览器更接近这个）', [['desk_make_gpuwarm.json', '电脑 · 做'], ['desk_recv_gpuwarm.json', '电脑 · 收']]],
  ];
  const baseOf = { '电脑 · 做': ['desk', 'make'], '电脑 · 收': ['desk', 'recv'], '手机档 · 做': ['phone', 'make'], '手机档 · 收': ['phone', 'recv'] };
  T.exp = '<table><tr><th>条件</th><th>场景</th><th>可操作</th><th>基线</th><th>只等编译</th><th>信封出现</th></tr>'
    + R.flatMap(([name, list]) => list.map(([f, sc], i) => `<tr>${i === 0 ? `<td rowspan="${list.length}">${name}</td>` : ''}<td>${sc}</td><td class="n"><b>${s1(one(f, rev))}</b></td><td class="n">${s1(med(quiet(...baseOf[sc]).map(rev)))}</td><td class="n">${s1(one(f, wait))}</td><td class="n">${s1(one(f, env))}</td></tr>`)).join('') + '</table>';
}
let html = fs.readFileSync(path.join(here, 'report.tpl.html'), 'utf8');
html = html.replace(/<!--T:(\w+)-->/g, (_, k) => { if (!(k in T)) throw new Error('模板里有没数据的表：' + k); return T[k]; });
const out = path.resolve(here, '../../../../docs/加载速度分析_Fable.html');
fs.writeFileSync(out, html);
console.log('写好', out, (html.length / 1024).toFixed(0) + ' KB');
