// v2 的示范盒。第六轮重排（docs/第六轮设计.html §6、§7.1；Fable 评审「一个主景、一条引导线、其余让位」；协调人 11-30 返工）：
//   - 上手那盏灯（第 4 拍）：站在正前方雪地中间扫出的一小块铺石空地上，开场机位一眼就看得到。离雪边「差一点」（N1 差约 0.1）。
//     往雪多的一边（雪人那边）横着挪一拍化 15 格、两拍 37 格；往外挪一带 14 格、往里 9 格。另一边（第 0 拍的灯那边）没有雪。
//   - 差一点 ②：它旁边的雪人（第 6 拍）离池塘边「差一点」（N2）。往水边挪一拍就结冰。
//     12-01（硬停点 2 · H1②）雪人从带 4 挪到带 3（A4 → G4）：第一课把灯往雪人那边挪一拍后，带 4 的雪人正好在灯身后，按雪人拿起的是灯；
//     现在灯和雪人同一圈、并排，屏幕上互不遮挡。
//   - 主景：后方台地（雪人站在台地的雪里，台地回声），细溪从台地流下来，沿外圈绕进前面的池塘，是引导线。
//   - 挂霜：溪边那棵小松脚下有一小片积雪，一开始就挂着霜。
//   - 礼物盒：第 2 拍（原苔石；没有礼物盒 builder 时仍是苔石），第一次拧钥匙过线时拆开。
//     12-01（硬停点 2 · H9）从带 3 挪到带 1（G4 → D4）：靠镜头的外圈，过线时就在钥匙那侧的前景；配色 (拍 + 带) % 3 = 0 酒红，
//     脚下刷一片雪（红盒子在白雪上）。原来是墨绿盒子在草上、被灌木围着，拆开时看不见。蹦出物随地面变成小雪人。
//   - 最容易的奇观：第 28 拍那棵小松已经长大、只差光（festive 差 lit）；第 0 拍的灯往它那边挪一拍，就是节日树。
//   - 留白：原第 25 拍（后方小湖里）的苔石拿掉，第 22–27 拍没有立件，台地那段之后有一段呼吸。
// 拍位照旧；音高带除上面两处（12-01：礼物 G4 → D4、第 6 拍雪人 A4 → G4）外照旧（用户认可的那条旋律）。11-30 改了：第 2 拍苔石 → 礼物盒、第 4 拍雪人 → 小灯、第 30 拍小灯 → 雪人（灯和雪人的数量都不变）、拿掉第 25 拍。
// 地面仍按 8 段排出 I – vi – IV – V – I – vi – IV – I（草 / 雪 / 宽水 / 宽路）；shoot-v2 逐段核对。
// 坐标：岛坐标极坐标，θ = atan2(z, x)。第 k 拍在 θk = k·2π/32；第 s 段覆盖 θ ∈ [45°·s, 45°·s + 33.75°]。

const DEG = Math.PI / 180;
const bandR = (b) => 6.6 - ((b + 0.5) * 5.6) / 8;
const polar = (r, thDeg) => [r * Math.cos(thDeg * DEG), r * Math.sin(thDeg * DEG)];
const at = (step, band) => polar(bandR(band), (step * 360) / 32);

export const DEMO2_NOTES = [];

// 立件：[种类, 拍, 音高带, 朝向, 没有这种立件时的替补]。音高（C 大调五声，带 0 = C4 … 带 7 = E5；小松低八度）
export const DEMO2_PROPS = [
  ['lamp', 0, 5, 0.3],              // C5  草地，开头的长音
  ['gift', 2, 1, 0.5, 'stone'],     // D4  礼物盒：靠镜头的外圈、站在一小片雪上，配色 (2 + 1) % 3 = 0 酒红（硬停点 2 · H9；原在带 3 = 墨绿、在草上）
  ['lamp', 4, 3, 0.3],              // G4  上手那盏灯：正前方雪地里的铺石空地，离雪边差一点（N1）
  ['snowman', 6, 3, null],          // G4  离池塘边差一点（N2）；挨着灯（炉边）。原在带 4（A4），第一课灯挪到第 5 拍后正好挡在它前面（硬停点 2 · H1②），挪到和灯同一圈
  ['stone', 9, 1, 0.6],             // D4  池塘里的两块石头（相邻拍）
  ['stone', 10, 3, 2.0],            // G4
  ['lamp', 13, 6, 0.9],             // D5  铺石小广场，灯影落进池塘
  ['stone', 15, 5, 0.7],            // C5
  ['tree', 17, 4, 1.3],             // A3  溪边，脚下一小片雪：挂霜
  ['stone', 19, 2, 0.2],            // E4
  ['snowman', 21, 3, null],         // G4  主景：台地顶的雪里（台地回声）
  ['tree', 28, 5, 2.4],             // C4
  ['snowman', 30, 3, null],         // G4
  ['stone', 31, 4, 2.6],            // A4  接回开头的 C5（相邻拍）
];
/** 上手那盏灯：灯脚下这一圈不刷雪（clear = 跳过的落笔半径，按粗网格实测调到「差一点」，见 shoot-v2 的示范盒自测） */
export const DEMO2_MAIN = { step: 4, band: 3, clear: 1.85, plaza: 0.7 };
/** 礼物盒（H9）：第 2 拍、最外第二带（靠镜头、过线时离钥匙那侧最近），脚下一片雪（snow = 半径，shift = 圆心往背离上手那盏灯的方向挪多少） */
export const DEMO2_GIFT = { step: 2, band: 1, snow: 1.1, shift: 0.4 };
/**
 * [scene·r2] 主角大件：岛心一座亮着炉火的小木屋（「炉边小夜」的「炉边」），整体 1.8 × 宽 1.15 × 高 1.55（宽约 2.1 倍、高约 2.8 倍），门朝镜头，烟囱飘一缕细烟。
 *   不唱、不参加规则（main.js 的 DECOR）：旋律、两处「差一点」、礼物盒、节日树差一点全都照旧。
 *   放在第 20 拍、r 1.0（岛心，原来空着的第 7 带）：默认机位下上课用的立件（第 4 拍的灯、第 6 拍的雪人、第 2 拍的礼物、第 0 拍的灯）都在它前面，
 *   第 28 拍的松在它右边；它挡住的只有后面台地上第 21 拍的雪人和第 19 拍的苔石（都不是上课用的）。
 *   门前那一圈暖光：壳在灯位有空时把它当一盏弱一档的灯（main.js updateProps）。
 */
export const DEMO2_HERO = { kind: 'cottage', step: 20, r: 1.0, size: { s: 1.8, w: 1.15, h: 1.55 } };
/** 第 6 拍的雪人（12-01 从带 4 挪到带 3，和第一课挪过去的灯同一圈、并排不遮挡）：离池塘边「差一点」（N2）；往池塘挪一拍就冻（实测见 shoot-v2 的 newbie） */
export const DEMO2_NEAR_SNOWMAN = { step: 6, band: 3 };

/**
 * @param ctx { terrain, addProp, settle, fits(kind, x, z) -> bool, animate, has(kind) -> bool, place(kind, x, z) -> 让位后的吸附点 | null }
 * 地面全部用笔刷 stamp 刷（与手刷同一条路径）；立件用 addProp（shell 负责吸附）。
 */
export function runDemo2({ terrain, addProp, settle, fits, animate = false, has = () => true, place = null }) {
  DEMO2_NOTES.length = 0;
  const jobs = [];
  const dab = (tool, x, z, r, amt, times = 1) => { for (let k = 0; k < times; k++) jobs.push(() => terrain.stamp(tool, x, z, r, amt)); };
  const line = (tool, pts, r, amt, spacing = 0.25) => {
    for (let k = 0; k < pts.length - 1; k++) {
      const [x0, z0] = pts[k], [x1, z1] = pts[k + 1];
      const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d / (r * spacing)));
      for (let s = 0; s < n; s++) { const t = s / n; jobs.push(() => terrain.stamp(tool, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r, amt)); }
    }
    const [xe, ze] = pts[pts.length - 1];
    jobs.push(() => terrain.stamp(tool, xe, ze, r, amt));
    jobs.push(() => terrain.endStroke());
  };
  // 一块「扇形里的软斑」：在 θ ∈ [a0, a1]、r ∈ [r0, r1] 里按网格落笔，边缘随 θ、r 起伏，免得像切蛋糕；skip(x, z) 为真的落笔点跳过
  const patch = (tool, a0, a1, r0, r1, rad, amt, times = 1, wob = 0.18, skip = null) => {
    for (let r = r0; r <= r1 + 1e-6; r += rad * 0.7) {
      const da = (rad * 0.7) / r / DEG;
      for (let a = a0; a <= a1 + 1e-6; a += da) {
        const w = 1 + wob * Math.sin(a * 0.11 + r * 1.7);
        const [x, z] = polar(r * w > 6.9 ? 6.9 : r * w, a);
        if (skip && skip(x, z)) continue;
        dab(tool, x, z, rad, amt, times);
      }
    }
    jobs.push(() => terrain.endStroke());
  };
  const [mx, mz] = at(DEMO2_MAIN.step, DEMO2_MAIN.band);
  const [l0x, l0z] = at(0, 5);
  // 雪地里不刷的两块：上手那盏灯脚下一圈（空地），第 0 拍那盏灯边上（让上手那盏是最近的「差一点」）
  const skipSnow = (x, z) => Math.hypot(x - mx, z - mz) < DEMO2_MAIN.clear || Math.hypot(x - l0x, z - l0z) < 2.1;

  // 1 草：满铺
  for (let z = -6.6; z <= 6.6; z += 0.9) line('grass', [[-7, z], [7, z]], 1.3, 0.5);
  // 2 台地：后方正中（θ 200°–260°）一块不规则平台
  for (const [r, a, rr] of [[3.6, 228, 1.9], [4.6, 214, 1.5], [4.4, 246, 1.6], [2.8, 240, 1.3], [5.2, 232, 1.3]]) { const [x, z] = polar(r, a); dab('raise', x, z, rr, 0.1, 5); }
  jobs.push(() => terrain.endStroke());
  // 3 雪：正前方（第 1 段 θ 45°–79°）一大片 + 台地上（第 5 段 θ 225°–259°）一片
  // 上手那盏灯四周 1.0–2.6 先垫一层薄薄的铺石（雪盖住看不见、编码仍是雪）：自动长的灌木不长在路上，化雪那一圈不会被灌木挡住
  // 只垫在会刷雪的地方（θ ≥ 40°、不在第 0 拍那盏灯边上），否则露出来的路会改第 0 段的和弦
  for (let r = 1.0; r <= 2.6 + 1e-6; r += 0.4) for (let a = 0; a < 360; a += (0.4 / r) / DEG) {
    const x = mx + r * Math.cos(a * DEG), z = mz + r * Math.sin(a * DEG), th = Math.atan2(z, x) / DEG;
    if (th < 40 || th > 86 || Math.hypot(x - l0x, z - l0z) < 2.6) continue;
    dab('path', x, z, 0.45, 0.2);
  }
  jobs.push(() => terrain.endStroke());
  patch('snow', 36, 86, 1.6, 6.6, 1.0, 0.6, 1, 0.18, skipSnow);
  patch('snow', 220, 264, 1.9, 6.6, 1.0, 0.6);
  // 上手那盏灯脚下扫出一小块铺石空地：空地不刷雪；铺石而不是草，这段线上雪仍是最多的地面（和弦 vi）
  for (let r = 0; r <= DEMO2_MAIN.plaza + 1e-6; r += 0.35) for (let a = 0; a < 360; a += r > 0 ? (0.35 / r) / DEG : 360) dab('path', mx + r * Math.cos(a * DEG), mz + r * Math.sin(a * DEG), 0.5, 0.45);
  jobs.push(() => terrain.endStroke());
  // 4 宽水（IV）：正前（第 2 段 θ 90°–124°）挖一个池塘；后方（第 6 段 θ 270°–304°）一个小湖
  patch('dig', 98, 122, 2.9, 5.4, 0.9, 0.12, 5, 0.1);
  patch('dig', 272, 302, 2.8, 5.4, 0.9, 0.12, 5, 0.1);
  // 挖低的浅边也刷上水：否则这些格子「挖低但没水」，链接还原时会被补成水，再编码就和原来差十几个格子
  patch('water', 93, 128, 2.2, 6.5, 0.8, 0.5, 1, 0.1);
  patch('water', 268, 306, 2.0, 6.5, 0.8, 0.5, 1, 0.1);
  // 5 宽路（V）：左前（第 3 段 θ 135°–169°）一片铺石小广场，连到罩边
  patch('path', 136, 168, 1.6, 6.7, 0.75, 0.45);
  // 6 引导线：细溪从台地边流出，沿外圈横过第 4、3 段（穿过小广场），汇进前面的池塘
  line('water', [polar(4.5, 206), polar(4.75, 190), polar(4.8, 172), polar(4.7, 152), polar(4.4, 132)], 0.42, 0.55);
  // 6b 礼物盒脚下一片雪（H9：红盒子站在白雪上，拆开时看得见）。圆心从礼物往外、往背离上手那盏灯的方向挪 shift，
  //    这样雪边离那盏灯仍在 1.2 圈以外（不化、不抢 N1 的「差一点」），第 0 段的和弦仍是草（I）。
  //    底下先垫一层薄铺石（同第 1 步的雪地）：自动长的灌木不长在礼物四周挡住它
  {
    const [gx, gz] = at(DEMO2_GIFT.step, DEMO2_GIFT.band);
    let dx = gx - mx, dz = gz - mz; const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
    const cx = gx + dx * DEMO2_GIFT.shift, cz = gz + dz * DEMO2_GIFT.shift, R = DEMO2_GIFT.snow;
    for (let r = 0; r <= R + 1e-6; r += 0.35) for (let a = 0; a < 360; a += r > 0 ? (0.35 / r) / DEG : 360) dab('path', cx + r * Math.cos(a * DEG), cz + r * Math.sin(a * DEG), 0.45, 0.2);
    jobs.push(() => terrain.endStroke());
    for (let r = 0; r <= R - 0.3 + 1e-6; r += 0.4) for (let a = 0; a < 360; a += r > 0 ? (0.4 / r) / DEG : 360) dab('snow', cx + r * Math.cos(a * DEG), cz + r * Math.sin(a * DEG), 0.7, 0.6);
    jobs.push(() => terrain.endStroke());
  }
  // 7 溪边小松脚下一小片积雪（挂霜）
  { const [x, z] = at(17, 4); dab('snow', x, z, 0.55, 0.6, 2); jobs.push(() => terrain.endStroke()); }
  // 8 花：溪边、池边、第 7 段的草地
  for (const [r, a, rr] of [[2.6, 190, 0.55], [4.3, 182, 0.55], [2.4, 300, 0.5], [3.4, 330, 0.6], [5.0, 338, 0.55], [2.0, 128, 0.5], [5.6, 12, 0.5]]) { const [x, z] = polar(r, a); dab('flower', x, z, rr, 0.45, 2); }

  // 9 立件
  jobs.push(() => { settle(); });
  jobs.push(() => {
    for (const [kind0, step, band, yaw, alt] of DEMO2_PROPS) {
      const kind = has(kind0) || !alt ? kind0 : alt;
      let placed = false;
      for (let b = band; b <= 7 && !placed; b++) {
        let [x, z] = at(step, b);
        if (fits && !fits(kind, x, z)) {
          const s = place ? place(kind, x, z) : null;           // 放不下：先在同一音高带里让位（和手放同一条规则），音高不变
          if (!s || s.band !== b || s.step !== step) continue;
          [x, z] = [s.x, s.z];
        }
        const p = addProp(kind, x, z, yaw, false);
        if (animate && p) { p.t = 0; p.g.scale.setScalar(0.001); }
        if (b !== band) DEMO2_NOTES.push(`${kind}@${step} 顶罩，从带 ${band} 挪到带 ${b}`);
        placed = true;
      }
      if (!placed) DEMO2_NOTES.push(`${kind}@${step} 放不下，不摆`);
    }
    // [scene·r2] 小木屋（主角大件）：门朝镜头（和现成盒的 FACE 同一个朝向）
    if (has(DEMO2_HERO.kind)) {
      const th = DEMO2_HERO.step * 11.25 * DEG, r = DEMO2_HERO.r;
      const sz = DEMO2_HERO.size;
      const p = addProp(DEMO2_HERO.kind, r * Math.cos(th), r * Math.sin(th), Math.atan2(Math.cos(60 * DEG), Math.sin(60 * DEG)), false, null, sz);
      if (animate && p) { p.t = 0; p.g.scale.setScalar(0.001); }
    }
    // [fb·12-06] 小松鼠（从底座台沿搬进罩子）：正前方外圈，和「炉边小夜」现成盒同一个位置（build-presets.mjs 的 addSquirrel：第 5 拍、r 5.4、朝镜头）
    if (has('squirrel')) {
      const th = 5 * 11.25 * DEG, r = 180 * 0.03;
      const p = addProp('squirrel', r * Math.cos(th), r * Math.sin(th), Math.atan2(Math.cos(60 * DEG), Math.sin(60 * DEG)), false);
      if (animate && p) { p.t = 0; p.g.scale.setScalar(0.001); }
    }
  });

  if (!animate) { for (const j of jobs) j(); settle(); return Promise.resolve(); }
  return new Promise((res) => {
    let k = 0;
    const tick = () => {
      for (let s = 0; s < 10 && k < jobs.length; s++) jobs[k++]();
      if (k < jobs.length) requestAnimationFrame(tick); else res();
    };
    tick();
  });
}
