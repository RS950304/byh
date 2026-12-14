// [fb·p2a] 现成盒生成器：在 node 里直接画粗网格 + 摆立件 → 编码 → 写 src/v2/data/presets.js（存的是礼物编码）。
//   node src/v2/shots/p9-phase2a/build-presets.mjs [--view]
// 方位（默认机位，岛坐标 θ = atan2(z, x)）：正前 θ≈60°、左 θ≈150°、后 θ≈240°、右 θ≈330°。第 k 拍 θ = k·11.25°。
// 音高带 b 的半径 6.6 − (b + 0.5)·0.7：b0 6.25 … b7 1.35。立件 rq = round(r / 0.03)。
// 炉边小夜 = 示范盒原样（_demo_code.txt，由 dump-demo.mjs 从页面取），只加歌号。
// [fb·F1] 12-08 体验反馈（docs/反馈五条方案.html 第一节）：「换景」改叫「主题」，五个主题按主色拉开，每个一个调大的主角件 + 前低后高的台地：
//   炉边小夜（暖光，= 示范盒）/ 节日大松（一棵 1.6 倍的大松挂灯串，原「挂灯的松」）/ 雪原（全白，大雪人领着一家，原「雪人一家」）/
//   糖梅花园（花丛台地、溪上小桥）/ 冰湖（大片湖面一半结冰，取代「书房一角」）。照旧不剧透极光、平安夜。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeBox3, decodeBox3, GRID, OUT, sym, inside, cellCenter } from '../../data/codec3.js';
import { view } from './_view.mjs';
import { groundAt } from '../../data/grid.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const DEG = Math.PI / 180;
const K = { none: 0, grass: 1, snow: 2, water: 3, flower: 4, path: 5, snowgrass: 6 };
const L = { flat: 0, terrace: 1, dig: 2 };
const TH = (k) => k * 11.25;
const bandR = (b) => 6.6 - (b + 0.5) * 0.7;
const rqOf = (r) => Math.round(r / 0.03);
const polar = (r, deg) => [r * Math.cos(deg * DEG), r * Math.sin(deg * DEG)];
const posOf = (step, rq) => polar(rq * 0.03, TH(step));
const FACE = Math.atan2(Math.cos(60 * DEG), Math.sin(60 * DEG));   // 朝向镜头（正前 θ≈60°）的 yaw

// 确定性的小噪声（边缘起伏）
function hash(i, j, s) { let h = (i * 374761393 + j * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, z, s, f = 0.9) {
  const X = x * f, Z = z * f, i = Math.floor(X), j = Math.floor(Z), u = X - i, v = Z - j;
  const sm = (t) => t * t * (3 - 2 * t);
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s);
  return (a + (b - a) * sm(u)) + ((c + (d - c) * sm(u)) - (a + (b - a) * sm(u))) * sm(v);
}

class Canvas {
  constructor(base = 'grass', seed = 1) {
    this.seed = seed;
    this.g = new Uint8Array(GRID * GRID).fill(OUT);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) if (inside(i, j)) this.g[j * GRID + i] = sym(K[base], 0);
  }
  each(fn) { for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { if (!inside(i, j)) continue; const [x, z] = cellCenter(i, j); fn(j * GRID + i, x, z); } }
  /** f(x, z) → 有符号距离（< 0 在里面）；wob = 边缘起伏幅度 */
  fill(kind, f, { level = 'flat', wob = 0.35, keepLevel = false } = {}) {
    const s = ++this.seed;
    this.each((n, x, z) => {
      if (f(x, z) + (vnoise(x, z, s) - 0.5) * 2 * wob >= 0) return;
      const lv = keepLevel ? this.g[n] % 3 : L[level];
      this.g[n] = sym(K[kind], lv);
    });
    return this;
  }
  disc(kind, cx, cz, r, o) { return this.fill(kind, (x, z) => Math.hypot(x - cx, z - cz) - r, o); }
  polarDisc(kind, r0, deg, r, o) { const [x, z] = polar(r0, deg); return this.disc(kind, x, z, r, o); }
  /** 扇形环：θ ∈ [a0, a1]、r ∈ [r0, r1] */
  sector(kind, a0, a1, r0, r1, o) {
    return this.fill(kind, (x, z) => {
      const r = Math.hypot(x, z); let a = Math.atan2(z, x) / DEG; if (a < a0 - 180) a += 360; if (a > a1 + 180) a -= 360;
      const da = Math.max(a0 - a, a - a1, 0) * DEG * r, dr = Math.max(r0 - r, r - r1, 0);
      if (da > 0 || dr > 0) return Math.hypot(da, dr);
      return -Math.min((a - a0) * DEG * r, (a1 - a) * DEG * r, r - r0, r1 - r);
    }, o);
  }
  /** 折线（岛坐标点列）粗 w */
  line(kind, pts, w, o) {
    const seg = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
    return this.fill(kind, (x, z) => { let d = Infinity; for (let k = 0; k < pts.length - 1; k++) d = Math.min(d, seg(x, z, pts[k], pts[k + 1])); return d - w; }, { wob: 0.08, ...o });
  }
  scatter(kind, n, rMin, rMax, size, avoid = () => false, o = {}) {
    let s = this.seed * 7 + 3, k = 0, tries = 0;
    while (k < n && tries++ < 400) {
      const a = hash(s, tries, 1) * 360, r = rMin + hash(s, tries, 2) * (rMax - rMin), [x, z] = polar(r, a);
      if (avoid(x, z)) continue;
      this.disc(kind, x, z, size * (0.7 + 0.6 * hash(s, tries, 3)), { wob: 0.12, keepLevel: true, ...o }); k++;
    }
    return this;
  }
  kindAt(x, z) { const i = Math.floor((x + 7) / (14 / GRID)), j = Math.floor((z + 7) / (14 / GRID)); const v = this.g[j * GRID + i]; return v === OUT ? 'out' : Object.keys(K)[(v / 3) | 0] + (v % 3 ? ':' + Object.keys(L)[v % 3] : ''); }
}
const P = (kind, step, band, yaw = null, rqd = 0) => ({ kind, step, rq: rqOf(bandR(band)) + rqd, yaw: yaw ?? (hash(step, band, 9) * Math.PI * 2) });
/** [fb·F1] 调过大小的一件（整体 s，可选宽 w / 高 h）：主题的「主角」靠它长高，不加新立件。大小只是外观，不进求值 */
const Z = (p, s, w = 1, h = 1) => ({ ...p, size: { s, w, h } });
const d2 = (a, b) => { const [ax, az] = posOf(a.step, a.rq), [bx, bz] = posOf(b.step, b.rq); return Math.hypot(ax - bx, az - bz); };

// —————————————————— 2 挂灯的松：水边小松，灯点亮、挂霜、缠灯串、小鸟落枝 → 节日树 ——————————————————
function lampPine() {
  const c = new Canvas('grass', 20);
  const tree = P('tree', 5, 4, 1.1);                     // θ 56°，正前偏右，r 3.45
  const [tx, tz] = posOf(tree.step, tree.rq);
  // 小湖：树的左前方，湖边离树心 0.6
  const [lx, lz] = polar(4.35, 82);
  c.disc('water', lx, lz, 1.45, { level: 'dig', wob: 0.22 });
  c.disc('water', lx + 0.4, lz + 0.5, 1.0, { level: 'dig', wob: 0.2 });
  // 树脚下一片雪（挂霜），往远离灯的一侧铺
  c.disc('snowgrass', tx + 0.25, tz - 0.35, 0.75, { wob: 0.12 });
  // 后方：一抹雪坡 + 台地
  c.sector('snowgrass', 200, 290, 3.6, 7, { wob: 0.5 });
  c.sector('snow', 215, 270, 1.5, 4.6, { level: 'terrace', wob: 0.45 });
  // 小路：从右前罩边绕到灯下
  c.line('path', [polar(6.9, 20), polar(5.0, 25), polar(3.6, 20), polar(2.4, 30)], 0.33);
  // 花
  c.scatter('flower', 7, 1.6, 6.4, 0.42, (x, z) => Math.hypot(x - tx, z - tz) < 1.6 || Math.hypot(x - lx, z - lz) < 2.2);
  const lamp = P('lamp', 3, 5, 0.3);                     // 灯在树右后方 ~1.65
  // [fb·F1] 主角：这棵树 1.6 倍（灯串跟着同样大，小鸟 1.25 倍）；后方雪坡上的松、雪人、湖边石也放大一档，前低后高
  const props = [
    Z(tree, 1.6), Z({ ...tree, kind: 'lights', yaw: 0 }, 1.6), Z({ ...tree, kind: 'bird', yaw: 2.2 }, 1.25),
    Z(lamp, 1.15),
    Z(P('stone', 9, 2, 0.6), 1.5), Z(P('stone', 8, 1, 2.1), 1.2),   // 湖边两块石
    Z(P('tree', 18, 3, 0.4), 1.35),                      // 后方雪坡上一棵（不挨水、不挨光）
    Z(P('stone', 25, 2, 1.0), 1.4), Z(P('snowman', 21, 3, FACE), 1.3),
    P('lamp', 30, 4, 0.2), P('stone', 14, 3, 1.7),
    Z(P('gift', 7, 5, FACE), 1.15), Z(P('gift', 3, 5, FACE + 0.4), 0.95),   // [scene·r2] 树下两只酒红礼物盒（配色 (拍 + 带) % 3 = 0）：红绿金，一眼是圣诞树
  ];
  return { grid: c.g, props, look: { style: 0, handle: 0, bg: 3 }, song: 2, speed: 1, _c: c };
}

// —————————————————— 3 雪原：[scene·r2] 主色白。整岛是雪（没有草），一家四个雪人围着一盏灯，灯后面那个 1.8 倍的大雪人是主角；
//   小狐狸在灯下打盹；后面两级雪坡上两棵挂满霜的白松（N4），没有一点绿 ——————————————————
function snowFamily() {
  const c = new Canvas('snow', 40);
  const lamp = P('lamp', 21, 6, 0.3);                    // 后排雪台正中，r 2.05：一家人站在高处，前面是一大片平平的雪原
  const [lx, lz] = posOf(lamp.step, lamp.rq);
  c.sector('snow', 170, 310, 0.6, 7, { level: 'terrace', wob: 0.4 });   // 后半岛一整块雪台（前低后高）
  // 灯下一圈扫开的铺石小院（不让灯化雪 → 没有融水）
  c.disc('path', lx, lz, 1.2, { wob: 0.1, keepLevel: true });
  // 四个雪人：找离灯 1.3–1.75 的拍位，彼此 ≥ 1.05
  const cand = [];
  for (let step = 0; step < 32; step++) for (let rq = 40; rq <= 178; rq++) {
    const s = { kind: 'snowman', step, rq }; const d = d2(s, lamp);
    if (d >= 1.35 && d <= 1.7) cand.push({ ...s, d });
  }
  const men = [];
  // 按方位排一圈：优先后半圈（不挡灯和小狐狸），留出正前方给小狐狸
  const angOf = (s) => { const [x, z] = posOf(s.step, s.rq); return (Math.atan2(z - lz, x - lx) / DEG + 360) % 360; };
  const want = [330, 150, 105, 240];   // 相对灯的方位（度）：右、左、左前、正后（大雪人）
  for (const w of want) {
    let best = null, bd = Infinity;
    for (const s of cand) { const a = angOf(s); const da = Math.min(Math.abs(a - w), 360 - Math.abs(a - w)); if (da < bd && men.every((m) => d2(m, s) >= 1.1)) { bd = da; best = s; } }
    if (best) men.push({ kind: 'snowman', step: best.step, rq: best.rq, yaw: FACE });
  }
  // 一家人有大有小：灯后面那个是 1.8 倍的「大雪人」（主角），左边一个小的，右边一个中的
  men[3] = Z(men[3], 1.8, 1.45, 1.6);   // 整体 1.8 × 宽 1.45 × 高 1.6 ≈ 2.7 倍：一眼是「雪原上的大雪人」
  men[1] = Z(men[1], 0.8); men[0] = Z(men[0], 1.15);
  // 小狐狸：灯的正前（朝镜头那边）0.9–1.2
  let fox = null, fd = Infinity;
  for (let step = 0; step < 32; step++) for (let rq = 40; rq <= 186; rq++) {
    const s = { kind: 'guest', step, rq }; const d = d2(s, lamp); if (d < 0.85 || d > 1.2) continue;
    const a = angOf(s), da = Math.min(Math.abs(a - 60), 360 - Math.abs(a - 60));
    if (men.every((m) => d2(m, s) >= 0.95) && da < fd) { fd = da; fox = { ...s, yaw: FACE }; }
  }
  // 前面：一行脚印似的小路从罩边走到雪台下；两边罩沿各一棵小小的白松（挂霜 N4），不抢一家人
  c.line('path', [polar(6.9, 62), polar(4.2, 58), polar(2.2, 70)], 0.2);
  const props = [Z(lamp, 1.15), ...men, fox,
    Z(P('tree', 13, 1, 1.9), 0.9), Z(P('tree', 30, 1, 0.2), 0.95),
    Z(P('stone', 2, 2, 1.1), 1.2), P('stone', 9, 1, 0.4), P('stone', 26, 1, 2.4)];
  return { grid: c.g, props, look: { style: 1, handle: 0, bg: 1 }, song: 6, speed: 1, _c: c };   // 乌木 + 星夜雪原
}

// —————————————————— 4 糖梅花园：[scene·r2] 主色粉。后排花台上一棵 1.6 倍的糖梅树（主角），树冠下的花全开成粉色；左边一棵小的接着粉；
//   星星照亮铃兰（N5）、小路跨过溪上的小桥。不再放松树：松树是五个主题长得像的根源 ——————————————————
function sugarPlum() {
  const c = new Canvas('grass', 60);
  // 花：后半岛整片花海（糖梅树的粉色范围里），前面草地留几块
  c.sector('flower', 170, 330, 1.2, 7, { wob: 0.45 });
  c.sector('flower', 300, 360, 2.2, 5.6, { wob: 0.5 });
  c.sector('flower', 110, 175, 2.6, 6.4, { wob: 0.5 });
  c.polarDisc('flower', 2.2, 40, 1.0, { wob: 0.35 });
  c.sector('flower', 205, 285, 2.0, 7, { level: 'terrace', wob: 0.35 });   // 后排开满花的台地：糖梅树站在上面，前低后高
  // 溪：从后方罩边弯弯流到左前罩边（平地上的细水）
  const stream = [polar(6.9, 200), polar(5.0, 192), polar(3.8, 170), polar(3.5, 140), polar(4.6, 112), polar(6.9, 104)];
  // 小路：从右前罩边进来，横穿过溪到左后（溪上自动架桥）
  const road = [polar(6.9, 35), polar(3.8, 70), polar(2.0, 120), polar(3.0, 160), polar(4.6, 176), polar(6.9, 180)];
  c.line('path', road, 0.36);
  c.line('water', stream, 0.42);   // 水压在路上（过河处是水），桥由求值器在路被水截断处架
  const props = [
    Z(P('plum', 21, 5, 0.9), 1.8, 1.15, 1.12),   // 带 5（r 2.75）：罩子在这里更高，树冠放得下 1.8 倍不被夹小；主角：后排花台正中
    Z(P('plum', 14, 2, 2.4), 1.0),                       // 左边溪畔一棵小的
    Z(P('star', 4, 4, 0), 1.3), Z(P('lily', 3, 3, 0.4), 1.6), Z(P('lily', 5, 3, 1.8), 1.35), Z(P('lily', 4, 2, 2.9), 1.5),
    Z(P('star', 30, 4, 0), 1.2), Z(P('lily', 29, 5, 0.6), 1.45), Z(P('lily', 31, 5, 2.2), 1.3),
    Z(P('stone', 12, 1, 0.8), 1.3), P('lamp', 9, 3, 0.2),
    Z(P('stone', 25, 3, 2.0), 1.2), P('stone', 18, 3, 1.1),
    Z(P('bird', 26, 4, 1.0), 1.2),
  ];
  return { grid: c.g, props, look: { style: 2, handle: 1, bg: 5 }, song: 4, speed: 1, _c: c };
}

// —————————————————— 5 冰湖：[scene·r2] 主色冰蓝。前半个岛是一整片平静的湖（平地上的水，14° 仰角下也看得到湖面），
//   左岸的雪人把靠岸的一角冻成冰（≤ 48 格，冻不到极光），对岸一盏调大的灯和一颗星在湖里各拖一道倒影（N12）；
//   后面雪坡上几块石头，一只小狐狸坐在岸边看雪人（N21）。不放松树。不剧透极光 ——————————————————
function iceLake() {
  const c = new Canvas('snowgrass', 100);
  c.sector('snow', 210, 285, 5.0, 7, { level: 'terrace', wob: 0.3 });     // 后面罩边一道矮雪坡（只在最外圈：湖要平平地铺开，不让台地石墙抢画面）
  // 湖：正前方一大片（平地上的水，岸线略起伏）
  c.disc('water', ...polar(2.2, 68), 3.2, { wob: 0.3 });
  c.disc('water', ...polar(1.2, 215), 2.0, { wob: 0.3 });   // 湖一直铺到岛心后面
  c.disc('water', ...polar(4.5, 40), 1.7, { wob: 0.25 });
  c.disc('water', ...polar(4.4, 105), 1.6, { wob: 0.25 });
  c.line('path', [polar(6.9, 345), polar(4.6, 0), polar(3.2, 345)], 0.28);
  // 岸边找位置：离水 0.3–0.8（挨着水），按方位挑
  const shore = (kind, want, rMin = 1.2, rMax = 196) => {
    let best = null, bd = Infinity;
    for (let step = 0; step < 32; step++) for (let rq = rqOf(rMin); rq <= rMax; rq += 2) {
      const [x, z] = posOf(step, rq);
      if (c.kindAt(x, z).startsWith('water')) continue;
      let near = Infinity;
      for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; for (const rr of [0.3, 0.55, 0.8]) if (c.kindAt(x + Math.cos(a) * rr, z + Math.sin(a) * rr).startsWith('water')) near = Math.min(near, rr); }
      if (near > 0.8) continue;
      const ang = (Math.atan2(z, x) / DEG + 360) % 360, da = Math.min(Math.abs(ang - want), 360 - Math.abs(ang - want));
      if (da < bd) { bd = da; best = { kind, step, rq }; }
    }
    return best;
  };
  const man = shore('snowman', 135), man2 = shore('snowman', 12), lamp = shore('lamp', 240, 2.4, 150), star = shore('star', 320, 1.6, 120);   // 两个雪人在两岸各冻一角（两块冰隔着水、不连成一片：冻不出极光）
  // 小狐狸：雪人旁边（看雪人 N21：挨着雪人、身边没有灯）
  let fox = null, fd = Infinity;
  for (let step = 0; step < 32; step++) for (let rq = 40; rq <= 186; rq += 2) {
    const s = { kind: 'guest', step, rq }, [x, z] = posOf(step, rq);
    if (c.kindAt(x, z).startsWith('water')) continue;
    const d = d2(s, man); if (d < 0.8 || d > 1.1) continue;
    const ang = (Math.atan2(z, x) / DEG + 360) % 360, da = Math.min(Math.abs(ang - 160), 360 - Math.abs(ang - 160));
    if (da < fd) { fd = da; fox = { ...s, yaw: FACE }; }
  }
  const props = [
    Z({ ...man, yaw: FACE }, 1.35), Z({ ...man2, yaw: FACE }, 1.0), Z({ ...lamp, yaw: 0.3 }, 1.8, 1.15, 1.4), Z({ ...star, yaw: 0 }, 1.3), fox,   // 主角：对岸 1.8 倍的高灯，倒影一直拖到湖心
    // 不放松树（雪原两侧已有白松；这里只留湖、灯、星和两岸的雪人，后排雪坡上几块石头）
    Z(P('stone', 15, 4, 0.9), 1.4), Z(P('stone', 28, 3, 2.3), 1.2), Z(P('stone', 24, 2, 1.3), 1.5), P('stone', 21, 1, 0.5),
  ];
  return { grid: c.g, props, look: { style: 0, handle: 0, bg: 4 }, song: 5, speed: 1, _c: c };   // 胡桃木 + 窗外（窗框也是木头；和雪原的乌木 + 星夜雪原分开）
}

// —————————————————— 输出 ——————————————————
const demoCode = fs.readFileSync(path.join(HERE, '_demo_code.txt'), 'utf8').trim();
const demoBox = decodeBox3(demoCode).box;
const META = [
  { id: 'hearth', name: '炉边小夜', line: '小木屋里生着炉火，还藏着两处「差一点」', box: { ...demoBox, song: 3, songV: 1 }, expect: { reactions: ['N17', 'N10'], near: ['N1', 'N2'] } },
  { id: 'pine', name: '节日大松', line: '一棵大松挂满灯串，灯一照就成了节日树', box: lampPine(), expect: { reactions: ['N5', 'N4', 'N3'], wonders: ['festive'] } },
  { id: 'snowmen', name: '雪原', line: '白茫茫一片，大雪人领着一家围着灯', box: snowFamily(), expect: { reactions: ['N17', 'N20', 'N4'] } },
  { id: 'garden', name: '糖梅花园', line: '糖梅树开了，树下的花都变成粉色', box: sugarPlum(), expect: { reactions: ['N5'], bridges: 1 } },
  { id: 'lake', name: '冰湖', line: '一整片湖，雪人冻住了岸边一角，灯和星在水里拖着倒影', box: iceLake(), expect: { reactions: ['N2', 'N12', 'N21'] } },
];
/**
 * [fb·12-06] 每个现成盒加一只小松鼠（底座台沿上的松鼠搬进了罩子，成了「生灵」里的一件）：
 *   正前方（θ≈45°–100°，镜头那边）靠外圈，离别的立件 ≥ 1.4、不站在水上；朝镜头。不参加任何规则（expect 不变）
 */
function addSquirrel(box) {
  if (box.props.some((p) => p.kind === 'squirrel')) return box;   // [scene·r2] 示范盒（demo2.js）自己已经放了一只
  const at = (p) => posOf(p.step, p.rq);
  for (const rr of [5.4, 5.0, 5.8, 4.6, 4.2, 3.8, 3.4]) for (const k of [5, 6, 4, 7, 8, 9, 3]) {
    const rq = rqOf(rr), [x, z] = posOf(k, rq);
    if (box.props.some((p) => { const [px, pz] = at(p); return Math.hypot(px - x, pz - z) < 1.4; })) continue;
    const gd = groundAt(box.grid, x, z);
    if (gd.type === 'water' || gd.type === 'none') continue;
    return { ...box, props: [...box.props, { kind: 'squirrel', step: k, rq, yaw: FACE }] };
  }
  throw new Error('找不到放小松鼠的地方');
}
const out = [];
for (const m of META) {
  const { _c, ...box0 } = m.box;
  const box = addSquirrel(box0);
  console.log(m.id, 'squirrel', JSON.stringify(box.props[box.props.length - 1]));
  const code = encodeBox3({ ...box, songV: box.songV || 1 });
  const v = process.argv.includes('--view') ? view(code, m.name) : null;
  void v;
  out.push({ id: m.id, name: m.name, line: m.line, code, expect: m.expect });
}
const src = `// [fb·p2a] 现成盒（欢迎卡 / 换景）：每个是一条礼物编码，套用走打开链接的还原路径（applyBox）。
// 由 src/v2/shots/p9-phase2a/build-presets.mjs 生成，别手改编码；expect = 它该碰出的变化（tests/v2-presets.test.js 逐条核对）。
// 12-05 用户：不剧透顶级奇观（极光、平安夜）。缩略图在 public/ui/presets/<id>.webp。
export const PRESETS = Object.freeze(${JSON.stringify(out, null, 2)}.map((p) => Object.freeze(p)));
export const presetById = (id) => PRESETS.find((p) => p.id === id) || null;
`;
// [scene·r2] --dry=<文件>：只把编码写到这个 JSON（看图迭代用），不动 presets.js（改它会让开着的页面整页重载，别的车道的走查会断）
const dry = (process.argv.find((x) => x.startsWith('--dry=')) || '').slice(6);
if (dry) fs.writeFileSync(dry, JSON.stringify(out, null, 1));
else fs.writeFileSync(path.join(ROOT, 'src/v2/data/presets.js'), src);
console.log(out.map((p) => `${p.id} ${p.code.length}`).join('\n'));
