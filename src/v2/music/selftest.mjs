// v2 音乐自测（puppeteer）。需要 dev 服务在 127.0.0.1:5210。
//   node src/v2/music/selftest.mjs            （FUSION=123 node … = 整页在音色融合全开时再跑一遍 A–G）
// 两部分：
//   A 离线（OfflineAudioContext + 手动推进时钟）：渲染出声音，量真实起音和事件 when 的差；暂停窗口里有没有事件、电平多少；峰值。
//   B 实时（AudioContext + setInterval 调度）：拧 → 播 → 暂停 → 停着换谱 → 恢复 → 转着换谱 → 换速 → 停。
//     检查事件 when 与 pos 的一致性（落在整拍上）、暂停期间无事件、pos 单调、回调提前量、输出峰值。
//   C 一首歌（第六轮，离线）：前奏 4 拍 + 4 圈变奏 + 渐慢收尾，停在终点、发 end、回 idle；前奏和尾声同一句签名、最后落主音；
//     4 圈力度计划（第 3 圈 ≥ 第 1 圈 + 4 dB）；低音在 D2–G3；第 2 圈升八度、第 3 圈对答 / 空气层、第 4 圈没有伴奏；
//     暂停 / 换速度后渐慢照样对；再拧从终点接着起；中途 stop 不收尾；轻拧只放一圈；确定性；空盒子不变奏。
//   M 旋律版（声音重做 2026-12-08：一把梳子、拧几圈唱几圈 1–4、发条走完的收尾、圈间电平差 ≤ 3 dB、峰值 < −1 dBFS）。
//   D M2（离线排程，手写的求值结果 test/fakeResult.js）：状态只听 propStates、跟随音（优先级 / 挪 1.5 拍 / 第 4 圈不响 / 第 2 圈不升）、
//     新音高 ⊂ 和弦∩五声、融雪滴水、新立件乐句、拆礼物、冰段、回声减半、倒影、装饰池 ≤ 3、立件不被偷、奇观第 3 圈、调式按圈锁存、揭晓音、手感声。
import puppeteer from 'puppeteer-core';

const URL = 'http://127.0.0.1:5210/src/v2/music/test.html' + (process.env.FUSION ? `?fusion=${process.env.FUSION}` : '');
if (process.env.FUSION) console.log(`（音色融合 ?fusion=${process.env.FUSION}）`);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 900000,   // G 段的 F3 要离线渲染两首完整的歌（44.1 kHz），机器忙时会超过 5 分钟
});
const page = await browser.newPage();
const errs = [];
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400 && !/favicon\.ico$/.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
page.on('pageerror', (e) => errs.push(String(e)));
// 别的线同时在改文件：挡掉 vite 的 HMR，免得页面中途整页重载
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto(URL, { waitUntil: 'networkidle0' });

const db = (x) => (20 * Math.log10(Math.max(x, 1e-9))).toFixed(1);
const fails = [];
const check = (ok, msg) => { console.log((ok ? '  通过 ' : '  不过 ') + msg); if (!ok) fails.push(msg); };

// —— A 离线 ——
console.log('A 离线渲染（30 秒）');
const A = await page.evaluate(() => window.__runOffline());
const ds = A.onsets.filter((o) => o.d != null).map((o) => o.d * 1000);
const miss = A.onsets.filter((o) => o.d == null).length;
const med = [...ds].sort((a, b) => a - b)[ds.length >> 1] ?? NaN;
const maxDev = Math.max(...ds.map((d) => Math.abs(d - med)));
console.log(`  压限器延迟实测 ${(A.latency * 1000).toFixed(2)} ms（已提前排程补偿）`);
for (const o of A.onsets.filter((o) => o.d == null)) console.log(`  没测到起音：${o.type} when=${o.when.toFixed(3)}`);
console.log(`  起音−when：中位 ${med.toFixed(2)} ms，最大偏离中位 ${maxDev.toFixed(2)} ms，最大绝对 ${Math.max(...ds.map(Math.abs)).toFixed(2)} ms，共 ${ds.length} 个，没测到 ${miss} 个`);
check(ds.length >= 20 && Math.max(...ds.map(Math.abs)) < 1, '离线：每个起音与事件 when 的差 < 1 ms');
const pausedAt = A.states.find((s) => s.state === 'paused');
const resumeAt = A.marks.resume;
const evInPause = A.events.filter((e) => e.type !== 'wind' && pausedAt && e.when > pausedAt.t && e.when < resumeAt);
check(pausedAt && evInPause.length === 0, `离线：暂停（${pausedAt && pausedAt.t.toFixed(2)}–${resumeAt}s）期间没有声音事件（${evInPause.length} 个）`);
console.log(`  暂停后 0.4–1.0 s 电平 ${db(A.pausedRms.rmsFirst)} dBFS（混响尾巴），1.0 s 之后到恢复 ${db(A.pausedRms.rms)} dBFS`);
check(A.pausedRms.rms < 10 ** (-60 / 20), '离线：停住 1 秒后到恢复之间 < −60 dBFS');
check(A.peak < 10 ** (-2 / 20), `离线：峰值 ${db(A.peak)} dBFS < −2（第六轮电平按第 3 圈 −3.5 对齐，留 2 dB 余量）`);
const offPosErr = A.events.filter((e) => e.type === 'prop' || e.type === 'tick' || e.type === 'seg')
  .map((e) => Math.abs(e.posWhen - Math.round(e.posWhen)) / Math.max(e.rateWhen, 1e-6) * 1000);
check(Math.max(...offPosErr) < 5, `离线：pos(when) 落在整拍上，最大误差 ${Math.max(...offPosErr).toFixed(4)} ms`);
console.log('  状态：' + A.states.map((s) => `${s.t.toFixed(2)} ${s.state}`).join(' → '));

// —— B 实时 ——
console.log('B 实时（约 25 秒）');
await page.evaluate(() => window.__boot());
const B = await page.evaluate(() => window.__runRealtime());
const evs = B.events.filter((e) => e.type !== 'wind');
const posErr = [];
let wrongBeat = 0;
for (const e of evs) {
  const r = Math.round(e.posWhen);
  posErr.push((Math.abs(e.posWhen - r) / Math.max(e.rateWhen, 1e-6)) * 1000);
  const i = ((r % 32) + 32) % 32;
  if (e.type === 'prop' && i !== e.step) wrongBeat++;
  if (e.type === 'seg' && (i % 4 !== 0 || i / 4 !== e.seg)) wrongBeat++;
}
check(evs.length > 15 && Math.max(...posErr) < 5, `实时：${evs.length} 个事件，pos(when) 与所在拍的最大误差 ${Math.max(...posErr).toFixed(4)} ms`);
check(wrongBeat === 0, `实时：立件事件都落在自己的 step、换段都落在 4 拍边界（错 ${wrongBeat} 个）`);
const pausedRT = B.states.find((s) => s.state === 'paused' && s.t > B.marks.pause);
const inPauseRT = evs.filter((e) => pausedRT && e.when > pausedRT.t && e.when < B.marks.resume);
check(pausedRT && inPauseRT.length === 0, `实时：暂停（${pausedRT && pausedRT.t.toFixed(2)}–${B.marks.resume.toFixed(2)}）期间没有声音事件（${inPauseRT.length} 个）`);
const quiet = B.peaks.filter((p) => pausedRT && p.t > pausedRT.t + 1.2 && p.t < B.marks.resume);
const quietPeak = Math.max(0, ...quiet.map((p) => p.peak));
check(quietPeak < 10 ** (-50 / 20), `实时：停住 1.2 秒后输出峰值 ${db(quietPeak)} dBFS < −50`);
const decel = B.marks.pause && pausedRT ? pausedRT.t - B.marks.pause : NaN;
console.log(`  暂停调用到停住用时 ${decel.toFixed(2)} s`);
let mono = true; for (let i = 1; i < B.pos.length; i++) if (B.pos[i].pos < B.pos[i - 1].pos - 1e-9) mono = false;
check(mono, 'pos 单调不减');
const leads = B.events.filter((e) => e.type !== 'wind').map((e) => e.lead * 1000);
check(Math.min(...leads) > 0, `回调都早于发声：提前量 ${Math.min(...leads).toFixed(0)}–${Math.max(...leads).toFixed(0)} ms`);
const peakRT = Math.max(...B.peaks.map((p) => p.peak));
check(peakRT < 10 ** (-2 / 20), `实时：输出峰值 ${db(peakRT)} dBFS < −2`);
// 转着换谱：新谱的第一个换段应在调用后的下一个 4 拍边界
const segAfter = evs.filter((e) => e.type === 'seg' && e.when > B.marks.setScore2);
console.log(`  转着换谱后第一个换段：${segAfter[0] ? `第 ${segAfter[0].seg} 段 ${segAfter[0].ground}，调用后 ${(segAfter[0].when - B.marks.setScore2).toFixed(2)} s` : '无'}`);
console.log('  状态：' + B.states.map((s) => `${s.t.toFixed(2)} ${s.state}`).join(' → '));

// —— C 一首歌（第六轮）+ 变奏与衔接 ——
console.log('C 一首歌：前奏 / 4 圈 / 渐慢收尾；轻拧一圈；变奏与乐句衔接（离线，9 秒一圈）');
const V = await page.evaluate(() => window.__runVariations());
const [S1, S2, S3] = V.songs;
console.log(`  第 1 首：起步拍 ${S1.from}，第 1 圈从第 ${S1.lapStart} 拍，终点第 ${S1.end} 拍；第 2 首 ${S2.from}/${S2.lapStart}/${S2.end}；轻拧 ${S3.from}/${S3.lapStart}/${S3.end}（${S3.laps} 圈）`);
check(S1.laps === 4 && S1.end - S1.lapStart === 128 && S1.lapStart - S1.from >= 4 && S1.lapStart % 4 === 0, '拧满：前奏 4 拍 + 4 圈 × 32 拍，第 1 圈从段界开始');
const segs = V.events.filter((e) => e.type === 'seg');
const inS1 = (p) => p >= S1.from - 1e-6 && p <= S1.end + 1e-6;
const lapRel = (p, S) => Math.floor((p - S.lapStart) / 32 + 1e-6);
const varByLap = {};
for (const e of segs.filter((e) => inS1(e.posWhen) && e.phase === 'lap')) (varByLap[lapRel(e.posWhen, S1)] ||= new Set()).add(e.variation);
console.log('  每圈的变奏号（圈:变奏）：' + Object.entries(varByLap).map(([L, s]) => `${+L + 1}:${[...s].join('/')}`).join(' '));
check([0, 1, 2, 3].every((L) => varByLap[L] && varByLap[L].size === 1 && varByLap[L].has(L)), '第 1–4 圈 = 变奏 0,1,2,3（第 2 圈中途暂停 / 恢复、第 3 圈换速度都不影响）');
const introSeg = segs.find((e) => e.phase === 'intro' && Math.abs(e.posWhen - (S1.lapStart - 4)) < 1e-6);
const codaSeg = segs.find((e) => e.phase === 'coda' && Math.abs(e.posWhen - (S1.end - 4)) < 1e-6);
check(!!introSeg && !!codaSeg, `前奏段（第 ${S1.lapStart - 4} 拍）和尾声段（第 ${S1.end - 4} 拍）都发了 seg 事件`);
// 结束
const ends = V.events.filter((e) => e.type === 'end');
const end1 = ends.find((e) => Math.abs(e.posWhen - S1.end) < 1e-6);
check(!!end1 && Math.abs(V.marks.idlePos1 - S1.end) < 1e-6, `发条走完：发出 end 事件（pos ${end1 && end1.posWhen.toFixed(4)}），停在终点第 ${S1.end} 拍（实际 ${V.marks.idlePos1.toFixed(4)}）`);
check(V.marks.idle1 - (end1 ? end1.when : 0) < 0.05, `end 事件之后 ${((V.marks.idle1 - (end1 ? end1.when : 0)) * 1000).toFixed(0)} ms 内 state 回到 idle`);
const afterEnd = V.events.filter((e) => e.type !== 'wind' && e.when > end1.when + 1e-6 && e.when < V.marks.start2);
check(afterEnd.length === 0, `停住之后到再拧之前没有任何事件（${afterEnd.length} 个）`);
// 渐慢：最后 8 拍的拍长逐拍变长，最后一拍至少是正常拍长的 3 倍
const tAt = (p) => { const L = V.posLog; for (let i = 1; i < L.length; i++) if (L[i][1] >= p - 1e-9) { const [t0, p0] = L[i - 1], [t1, p1] = L[i]; return t0 + (t1 - t0) * (p - p0) / Math.max(1e-12, p1 - p0); } return NaN; };
const beatLen = []; for (let q = S1.end - 9; q < S1.end; q++) beatLen.push(tAt(q + 1) - tAt(q));
const normal = 9 / 32;
console.log('  最后 9 拍的拍长（秒）：' + beatLen.map((x) => x.toFixed(3)).join(' ') + `（正常 ${normal.toFixed(3)}）`);
check(beatLen.slice(1).every((x, i) => x >= beatLen[i] - 0.002) && beatLen[beatLen.length - 1] > 3 * normal && Math.abs(beatLen[0] - normal) < 0.02, '渐慢：最后 8 拍越来越慢，最后一拍 > 3 倍拍长（滑停）');
// 尾声：签名 + 落主音
const notesIn = (a, b, roles) => V.notes.filter((n) => n.pos >= a - 1e-6 && n.pos < b - 1e-6 && (!roles || roles.includes(n.role)));
const BK = V.plan.bookend;
const mIntro = notesIn(S1.lapStart - 4, S1.lapStart, ['motif']).filter((n) => n.voice === 'bell');
const mCoda = notesIn(S1.end - 4, S1.end, ['motif']).filter((n) => n.voice === 'bell');
const sigMot = (ns) => ns.map((n) => n.midi).join(',');
console.log(`  签名（第一件立件 ${BK.kind}）：前奏 ${sigMot(mIntro)}；尾声 ${sigMot(mCoda)}`);
check(mIntro.length === BK.notes.length + 1 && sigMot(mIntro) === sigMot(mCoda), '前奏和尾声是同一句签名（含落到五音）');
const fin = notesIn(S1.end - 1, S1.end, ['final']);
const tonicPc = V.plan.tonic % 12;
check(fin.length >= 3 && fin.filter((n) => n.voice === 'bell').every((n) => n.midi % 12 === tonicPc) && fin.some((n) => n.voice === 'v2bass' && n.midi % 12 === tonicPc), `最后一拍落主音：${fin.map((n) => n.voice + ':' + n.midi).join(' ')}`);
const propEvIn = (a, b) => V.events.filter((e) => e.type === 'prop' && e.posWhen >= a - 1e-6 && e.posWhen < b - 1e-6).length;
check(propEvIn(S1.lapStart - 4, S1.lapStart) === 0 && propEvIn(S1.end - 4, S1.end) === 0, '前奏、尾声这 4 拍里普通立件不响（只有签名）');
// 暂停
const pausedV = V.states.find((x) => x.state === 'paused');
const inPauseV = V.events.filter((e) => e.type !== 'wind' && pausedV && e.when > pausedV.t && e.when < V.marks.resume);
check(pausedV && inPauseV.length === 0, `暂停期间没有声音事件（${inPauseV.length} 个）`);
const vPosErr = V.events.filter((e) => e.type === 'prop' || e.type === 'seg' || e.type === 'end').map((e) => Math.abs(e.posWhen - Math.round(e.posWhen)) / Math.max(e.rateWhen, 1e-3) * 1000);
check(Math.max(...vPosErr) < 1, `pos(when) 落在整拍上，最大误差 ${Math.max(...vPosErr).toFixed(4)} ms`);
// 力度计划
const lv = V.lapLevels.map((x) => +db(x.rms));
const pk = V.lapLevels.map((x) => +db(x.peak));
console.log(`  各圈 RMS ${lv.join(' / ')} dB，峰值 ${pk.join(' / ')} dBFS`);
check(lv[1] > lv[0] + 1 && lv[2] >= lv[0] + 4 && lv[3] < lv[2] - 3, `力度：第 2 圈比第 1 圈响 ${(lv[1] - lv[0]).toFixed(1)} dB，第 3 圈响 ${(lv[2] - lv[0]).toFixed(1)} dB（≥ 4），第 4 圈比第 3 圈轻 ${(lv[2] - lv[3]).toFixed(1)} dB`);
check(V.peak < 10 ** (-2 / 20) && pk[2] > -8, `峰值 ${db(V.peak)} dBFS < −2，第 3 圈峰值 ${pk[2]} dBFS > −8`);
// 每圈的编配
const inLap = (L, roles) => V.notes.filter((n) => n.pos >= S1.lapStart + 32 * L - 1e-6 && n.pos < S1.lapStart + 32 * (L + 1) - 1e-6 && n.pos < S1.end - 4 - 1e-6 && (!roles || roles.includes(n.role)));
const roleCount = (L) => { const c = {}; for (const n of inLap(L)) c[n.role] = (c[n.role] || 0) + 1; return JSON.stringify(c); };
for (let L = 0; L < 4; L++) console.log(`  第 ${L + 1} 圈：${roleCount(L)}`);
const bassAll = V.notes.filter((n) => n.role === 'bass');
check(bassAll.length > 10 && bassAll.every((n) => n.midi >= 38 && n.midi <= 55), `低音声部 ${bassAll.length} 个音，全在 MIDI 38–55（D2–G3），最高 ${Math.max(...bassAll.map((n) => n.midi))}`);
check(inLap(0, ['bass']).length < inLap(2, ['bass']).length && inLap(3, ['bed', 'answer', 'air', 'sparkle']).length === 0, '低音第 3 圈比第 1 圈密；第 4 圈没有伴奏 / 对答 / 空气层');
const P1 = inLap(0, ['prop']).map((n) => ({ q: +(n.pos - S1.lapStart).toFixed(2), m: n.midi })), P2 = inLap(1, ['prop']).map((n) => ({ q: +(n.pos - S1.lapStart - 32).toFixed(2), m: n.midi }));
const up = P2.filter((n) => { const a = P1.find((x) => Math.abs(x.q - n.q) < 0.01); return a && n.m - a.m >= 7; }).length;
check(up > P2.length / 2 && Math.max(...P2.map((n) => n.m)) <= 88, `第 2 圈：立件音 ${P2.length} 个，其中 ${up} 个升了八度，最高 MIDI ${Math.max(...P2.map((n) => n.m))} ≤ 88`);
const ans = inLap(2, ['answer']);
const silentSeg = (q) => !V.plan.sectors[Math.floor((((q % 32) + 32) % 32)) >> 2].chord;
const melOn = inLap(2, ['prop', 'echo', 'hearth']).map((n) => n.pos);
check(ans.length >= 3 && ans.every((n) => n.voice === 'kalimba') && ans.filter((n) => silentSeg(n.pos)).length === 0 && ans.filter((n) => melOn.some((q) => Math.abs(q - n.pos) < 0.2)).length === 0,
  `第 3 圈：对答 ${ans.length} 个音（拇指琴），不进留白段、不和立件同时起音`);
const ansSteps = ans.map((n, i) => (i ? Math.abs(n.midi - ans[i - 1].midi) : 0));
check(ansSteps.every((d) => d <= 5), `第 3 圈：对答级进（相邻两音最大相差 ${Math.max(...ansSteps)} 个半音）`);
check(inLap(2, ['air']).length >= 5 && inLap(0, ['air']).length === 0, `第 3 圈空气层 ${inLap(2, ['air']).length} 个音（第 1 圈 0 个）`);
check(V.notes.filter((n) => ['prop', 'echo', 'hearth', 'motif', 'final'].includes(n.role) && n.voice !== 'v2bass').every((n) => n.rawVoice === 'v2c_' + n.voice), '主奏的音都带梳齿起音层（音色本体不变，名字前加 v2c_）');
const propEv = (L) => V.events.filter((e) => e.type === 'prop' && e.posWhen >= S1.lapStart + 32 * L - 1e-6 && e.posWhen < S1.lapStart + 32 * (L + 1) - 1e-6 && e.posWhen < S1.end - 4).length;
const inCodaSteps = V.plan.props.filter((p) => { const st = ((S1.end - 4) % 32 + 32) % 32; return ((p.step - st + 32) % 32) < 4; }).length;
check([0, 1, 2].every((L) => propEv(L) === V.plan.props.length) && propEv(3) === V.plan.props.length - inCodaSteps, `立件事件每圈 ${V.plan.props.length} 个（第 4 圈少尾声那 4 拍里的 ${inCodaSteps} 个）：${[0, 1, 2, 3].map(propEv).join(', ')}`);
// 衔接
const KDEF = { tree: 4, stone: 0, lamp: 0, snowman: 0 };
const linked = V.plan.links.filter((l) => l.T != null);
const lcost = (d) => (d === 0 ? 1.25 : Math.abs(d - 1));
const worse = linked.filter((l) => lcost(Math.abs(l.E - l.T)) > lcost(Math.abs(l.P + KDEF[l.kind] - l.T))).length;
check(linked.length >= 3 && worse === 0, `乐句衔接：${linked.length} 件有下一件（≤3 拍），比默认尾音更差 ${worse} 件`);
const bedSilent = V.notes.filter((n) => ['bed', 'answer', 'sparkle', 'air', 'bass'].includes(n.role) && silentSeg(n.pos) && n.pos >= S1.lapStart && n.pos < S1.end - 4).length;
check(bedSilent === 0, `留白段在各圈都没有伴奏 / 对答 / 空气层 / 低音（${bedSilent} 个）`);
// 再拧、中途停、轻拧
check(S2.from === S1.end && S2.lapStart === S1.end + 4, `停住后再拧：新的一首从终点第 ${S2.from} 拍起，前奏后第 ${S2.lapStart} 拍进第 1 圈`);
check(!ends.some((e) => e.posWhen > S2.from && e.when < V.marks.start3) && V.marks.idlePos2 < S2.lapStart + 24, `中途 stop：不收尾、没有 end 事件，停在第 ${V.marks.idlePos2.toFixed(2)} 拍`);
const end3 = ends.find((e) => Math.abs(e.posWhen - S3.end) < 1e-6);
const fin3 = notesIn(S3.end - 1, S3.end, ['final']);
const varS3 = new Set(segs.filter((e) => e.posWhen >= S3.lapStart && e.posWhen < S3.end).map((e) => e.variation));
check(S3.laps === 1 && S3.end - S3.lapStart === 32 && !!end3 && Math.abs(V.marks.idlePos3 - S3.end) < 1e-6 && fin3.length >= 3 && varS3.size === 1 && varS3.has(0),
  `轻拧：只放一圈（第 ${S3.lapStart}–${S3.end} 拍，变奏 0），同样渐慢、落主音、停在终点（${V.marks.idlePos3.toFixed(3)}）`);
check(V.determinism.a.length > 100 && V.determinism.a.join('|') === V.determinism.b.join('|'), `确定性：同一个谱排两遍，${V.determinism.a.length} 个音逐个相同`);
console.log(`  伴奏因上限让位 ${V.stats.bedYield} 次（发出 ${V.stats.bed} 个伴奏音、${V.stats.prop} 个立件音），引擎偷音 ${V.stats.engineStolen}`);
// 空盒子：不变奏（只比完整落在第 1 首里的绝对圈 1–3）
const E = V.empty;
const esig = (L) => E.notes.filter((n) => Math.floor(n.pos / 32 + 1e-6) === L).map((n) => `${n.role}:${n.voice}:${n.midi}:${(n.pos - 32 * L).toFixed(2)}`).filter((x) => { const q = +x.split(':').pop(); return q >= 2 && q < 30; }).sort().join('|');
check(esig(1) && esig(1) === esig(2) && esig(2) === esig(3), `空盒子（只有立件）每圈相同，seg 的变奏号照常数：${E.segVar.join(',')}`);

// —— D M2：反应结果 → 音乐（手写的 Result，test/fakeResult.js；只排程不渲染，9 秒一圈） ——
console.log('D M2：反应结果 → 乐句改写 / 跟随音 / 装饰池 / 新立件 / 拆礼物 / 冰 / 调式锁存 / 奇观第 3 圈 / 揭晓音 / 手感声');
const M2 = await page.evaluate(() => window.__runM2());
{
  const X = M2.base, S = X.song;
  const lapOf = (p) => Math.floor((p - S.lapStart) / 32 + 1e-6);
  const rel = (p) => ((((p - S.lapStart) % 32) + 32) % 32);
  const absStep = (p) => ((((Math.round(p * 1000) / 1000) % 32) + 32) % 32);
  const inL = (L, f) => X.notes.filter((n) => lapOf(n.pos) === L && n.pos < S.end - 4 - 1e-6 && f(n));
  const segOf = (p) => Math.floor(absStep(p)) >> 2;
  const allowedAt = (plan, p) => new Set(M2.allowed[plan.mode + ':' + plan.sectors[segOf(p)].chord]);
  // 事件
  const laps = X.events.filter((e) => e.type === 'lap');
  check(laps.length === 4 && laps.every((e, j) => e.lap === j && Math.abs(e.pos - (S.lapStart + 32 * j)) < 1e-3 && e.laps === 4), `lap 事件 4 个（lap 0..3，落在每圈第 1 拍）：${laps.map((e) => e.lap + '@' + e.pos).join(' ')}`);
  check(X.events.filter((e) => e.type === 'seg').every((e) => e.mode === 'major' || e.mode === 'minor'), 'seg 事件都带 mode');
  // 状态来源：有 react 时炉边只听 propStates
  const F = X.plan.follows;
  check(!F.some((f) => f.id === 13) && F.some((f) => f.id === 2 && f.rid === 'N17'), '有 react 时炉边只听 propStates：挂了 hearth 的雪人有跟随音，挨着灯但没挂状态的雪人没有');
  const ridsById = {}; for (const f of F) (ridsById[f.id] ||= new Set()).add(f.rid);
  check(Object.values(ridsById).every((s) => s.size === 1) && [...(ridsById[3] || [])][0] === 'N5', `每件最多一个跟随音；点亮 + 暖意的小松只挂 N5（${Object.entries(ridsById).map(([k, v]) => k + ':' + [...v]).join(' ')}）`);
  const f2 = F.filter((f) => f.id === 2);
  check(f2.length && f2[0].dt === 1.5, `第 2 拍被占（第 3 拍有小松）：雪人的炉边回答挪到 1.5 拍后（dt=${f2.map((f) => f.dt).join(',')}）`);
  const fol = (L) => inL(L, (n) => n.role === 'follow' || n.role === 'hearth');
  const badPitch = [...fol(0), ...inL(0, (n) => n.role === 'decor')].filter((n) => !allowedAt(X.plan, n.pos).has(n.midi % 12));
  check(fol(0).length >= 4 && badPitch.length === 0, `跟随音 / 装饰音的音高都在当段「和弦 ∩ 五声」里（第 1 圈 ${fol(0).length} 个跟随音，越界 ${badPitch.length}）`);
  check(fol(1).length === fol(2).length && fol(1).length >= fol(0).length && fol(3).length === 0, `跟随音第 2、3 圈各 ${fol(1).length} 个（第 1 圈 ${fol(0).length} 个：前奏里那几拍的跟随音不算），第 4 圈 0 个`);
  check(fol(1).map((n) => n.midi).sort().join() === fol(2).map((n) => n.midi).sort().join(), '第 2 圈跟随音不跟着升八度（音高和第 3 圈一样）');
  const drips = (L) => inL(L, (n) => n.role === 'decor' && n.voice === 'drop');
  check([0, 1, 2].every((L) => drips(L).length === 2) && drips(3).length === 1 && drips(1).map((n) => n.midi).join() === drips(0).map((n) => n.midi).join() && drips(0)[0].midi > drips(0)[1].midi,
    `N1 融雪：下一段第 1 拍两声下行滴水（${drips(0).map((n) => n.midi).join('→')}），第 2 圈不升八度，第 4 圈只剩 1 声`);
  check(Math.abs(rel(drips(0)[0].pos) - rel(S.lapStart + 4)) < 1e-3 || Math.abs(absStep(drips(0)[0].pos) - 4) < 1e-3, `滴水落在融雪那盏灯（第 0 拍）下一段的第 1 拍（第 ${absStep(drips(0)[0].pos)} 拍）`);
  const lampNotes = inL(0, (n) => n.role === 'prop' && absStep(n.pos) < 1 - 1e-3);
  check(lampNotes.length === 2 && lampNotes[0].voice === 'celesta' && lampNotes[1].voice === 'drop', `N1：融雪的小灯，乐句里的回声换成滴水音色（${lampNotes.map((n) => n.voice).join(' → ')}）`);
  // 新立件
  const at = (L, step, f) => inL(L, (n) => Math.abs(absStep(n.pos) - step) < 1e-3 && f(n));
  const dong = at(0, 6, (n) => n.voice === 'thump');
  const segCh = X.plan.sectors[1].chord;
  const RF = { I: [0, 7], vi: [9, 4], IV: [0], V: [7, 2] }[segCh] || [];
  check(dong.length === 1 && RF.includes(dong[0].midi % 12) && dong[0].midi <= 57, `礼物盒：正拍低音咚吸附到当段（${segCh}）根音或五音：MIDI ${dong.map((n) => n.midi)}`);
  const grace = (L) => inL(L, (n) => n.role === 'prop' && [6.5, 6.75].some((q) => Math.abs(absStep(n.pos) - q) < 1e-3));
  const opens = X.events.filter((e) => e.type === 'prop' && e.open);
  check(opens.length === 1 && opens[0].id === 4 && opens[0].content === 'boat' && lapOf(opens[0].pos) === 0 && X.opened.includes(4), `拆礼物：本次打开后第一次过线发 prop open:true（${opens.map((e) => e.id + ':' + e.content + '@第' + (lapOf(e.pos) + 1) + '圈')}），之后不再拆`);
  check(grace(0).length === 2 && grace(0).every((n) => n.voice === 'drop') && M2.sproutGift.notes.filter((n) => n.role === 'prop' && [6.5, 6.75].some((q) => Math.abs((((n.pos % 32) + 32) % 32) - q) < 1e-3)).every((n) => n.voice === 'v2pizz'),
    `拆开后两下装饰音换成里面的音色：纸船 = 滴水（${grace(0).map((n) => n.voice)}），嫩芽 = 拨奏`);
  const star = at(0, 9, (n) => n.role === 'prop').concat(at(0, 9.25, (n) => n.role === 'prop'));
  check(star.length === 2 && star.every((n) => /^(v2s\d+_)*v2c_bell$/.test(n.rawVoice) && n.midi >= 72), `星星：梳齿高音两声「叮叮」（${star.map((n) => n.midi).join(',')}，相隔 ¼ 拍）`);
  // 指挥层：第 15、16 拍两件铃兰同种相邻，一圈只一件唱整句。第 15 拍那件在第 1 圈是伴唱（一个音），第 3 圈领唱——在第 3 圈看它的三连音
  const lilyAt = (L) => X.notes.filter((n) => lapOf(n.pos) === L && n.role === 'prop' && absStep(n.pos) >= 15 - 1e-3 && absStep(n.pos) < 16 - 1e-3);
  const lily7b = lilyAt(2);
  check(lilyAt(0).length === 1, `指挥层：同种相邻的铃兰，第 1 圈第 15 拍那件只点一个伴唱音（${lilyAt(0).map((n) => n.midi + ':' + n.rawVoice).join(' ')}）`);
  check(lily7b.length === 3 && Math.abs(absStep(lily7b[1].pos) - absStep(lily7b[0].pos) - 1 / 3) < 2e-3 && Math.abs(absStep(lily7b[2].pos) - absStep(lily7b[0].pos) - 2 / 3) < 2e-3 && lily7b[0].midi > lily7b[1].midi && lily7b[1].midi > lily7b[2].midi,
    `铃兰：下一件只隔 1 拍也不压缩，三连音往下走（${lily7b.map((n) => absStep(n.pos).toFixed(3) + ':' + n.midi).join(' ')}）`);
  check(lily7b[0].voice === 'v2frostg_bell' && lily7b.slice(1).every((n) => n.voice === 'v2frost_bell'), `N4 挂霜：主音叠玻璃泛音、余音缩短（${lily7b.map((n) => n.voice).join(',')}）`);
  const guestEv = X.events.filter((e) => e.type === 'prop' && e.id === 9);
  check(guestEv.length >= 3 && guestEv.every((e) => e.silent === true), `小住客不出声，照样发 prop 事件（silent: true，${guestEv.length} 次）`);
  // N2 冰
  const iceBed = (L) => inL(L, (n) => n.role === 'bed' && segOf(n.pos) === 3 && n.voice !== 'v2pizz');   // 经过低音（拨奏）照旧
  const snowOn = X.plan.snowOn;
  const nearSnow = (p) => snowOn.some((q) => Math.abs(((absStep(p) - q + 48) % 32) - 16) < 0.5);
  check(iceBed(0).length >= 1 && iceBed(0).every((n) => n.voice === 'glass') && iceBed(0).every((n) => !nearSnow(n.pos)) && iceBed(3).length === 0,
    `N2 冰段：伴奏换玻璃（${iceBed(0).map((n) => absStep(n.pos) + ':' + n.midi).join(' ')}），避开雪人起音前后半拍，第 4 圈没有`);
  const spark = (L) => inL(L, (n) => n.role === 'decor' && n.voice === 'glass' && segOf(n.pos) === 3);
  check(spark(0).length === 1 && Math.abs(absStep(spark(0)[0].pos) - 15.5) < 1e-3 && spark(3).length === 0, `N2：冰段段末一声高两个八度的泛音（MIDI ${spark(0).map((n) => n.midi)}）`);
  // N18 回声第 4 圈减半；N12 倒影
  const echo = (L) => inL(L, (n) => n.role === 'echo' && Math.abs(absStep(n.pos) - 23) < 1e-3);
  check(echo(0).length === 1 && echo(3).length === 1 && echo(3)[0].vel < echo(0)[0].vel * 0.5, `N18 回声：第 4 圈减半（力度 ${echo(0).map((n) => n.vel.toFixed(3))} → ${echo(3).map((n) => n.vel.toFixed(3))}）`);
  const refl = F.filter((f) => f.id === 5);
  check(refl.length >= 1 && refl.every((f) => f.rid === 'N12' && f.voice === 'v2dark_bell') && refl[0].midi < star[0].midi, `N12 倒影：用光源音色做暗、低八度（${refl.map((f) => f.voice + ':' + f.midi)}）`);
  // 发声管理
  check(X.stats.maxDecor <= 3 && M2.mobile.stats.maxDecor <= 3, `装饰发声池同时 ≤ 3（电脑 ${X.stats.maxDecor}，手机 ${M2.mobile.stats.maxDecor}）`);
  check(X.stats.propHeadAtRisk === 0 && X.stats.engineStolen === 0 && M2.mobile.stats.propHeadAtRisk === 0 && M2.mobile.stats.engineStolen === 0, `立件音没有被偷（电脑 / 手机：引擎偷音 ${X.stats.engineStolen} / ${M2.mobile.stats.engineStolen}，到顶无可让 ${X.stats.propHeadAtRisk} / ${M2.mobile.stats.propHeadAtRisk}）`);
  check(M2.again.length > 100 && M2.again.join('|') === X.notes.map((n) => `${n.voice}:${n.midi}:${n.pos}`).join('|'), `确定性：同一个 react 排两遍，${M2.again.length} 个音逐个相同`);
  // 奇观
  const Fe = M2.festive, Fs = Fe.song, flap = (p) => Math.floor((p - Fs.lapStart) / 32 + 1e-6);
  const tub = (L) => Fe.notes.filter((n) => flap(n.pos) === L && n.voice === 'v2tubular' && n.pos < Fs.end - 4);
  const ans3 = Fe.notes.filter((n) => flap(n.pos) === 2 && n.role === 'lap3' && n.voice === 'v2tubular' && ((n.pos - Fs.lapStart) % 32) > 2.5);
  check(tub(0).length === 5 && tub(1).length === 5 && tub(3).length === 1 && ans3.length >= 3 && !Fe.notes.some((n) => flap(n.pos) === 2 && n.voice === 'kalimba'),
    `节日树：第 1、2 圈开头管钟五声下行（${tub(0).map((n) => n.midi).join(' ')}），第 3 圈对答换管钟（${ans3.length} 个，拇指琴 0），第 4 圈一声`);
  const ansBase = X.notes.filter((n) => lapOf(n.pos) === 2 && n.role === 'answer').map((n) => ((n.pos - S.lapStart) % 32).toFixed(3));
  const ansF = ans3.map((n) => ((n.pos - Fs.lapStart) % 32).toFixed(3));
  const ansEv = (Z) => Z.events.filter((e) => e.type === 'answer');
  check(ansEv(X).length === X.notes.filter((n) => n.role === 'answer').length && ansEv(Fe).length === ans3.length && ansEv(Fe).every((e) => e.wid === 'festive') && ansEv(M2.aurora).length >= 3 && [X, Fe, M2.aurora].every((Z) => ansEv(Z).every((e) => e.lap === 2 && Number.isFinite(e.when))),
    `answer 事件：第 3 圈每个答句起音一个，带 lap = 2 和音频时刻 when（无奇观 ${ansEv(X).length}、节日树 ${ansEv(Fe).length}、极光 ${ansEv(M2.aurora).length}）`);
  check(ansBase.length && ansBase.every((q) => ansF.includes(q)), `节日树第 3 圈：对答线的位置和时值不变，只换声音，而且不让位（没有奇观时 ${ansBase.length} 个答音因伴奏上限让位后剩下的都在；有节日树 ${ansF.length} 个）`);
  const Au = M2.aurora, as = Au.song;
  check(Au.wonderSound.aurora && Au.wonderSound.top === 'aurora' && !Au.wonderSoundAfter.aurora && !Au.notes.some((n) => Math.floor((n.pos - as.lapStart) / 32 + 1e-6) === 2 && (n.role === 'answer' || n.voice === 'kalimba')),
    '极光：放歌时常驻长音开着、停住后拆掉；第 3 圈对答连成第三条长音（拇指琴不响）');
  // 调式
  const Fl = M2.flip, ls = Fl.song, flapOf = (p) => Math.floor((p - ls.lapStart) / 32 + 1e-6);
  const modeByLap = [0, 1, 2, 3].map((L) => [...new Set(Fl.events.filter((e) => e.type === 'seg' && e.phase === 'lap' && flapOf(e.pos) === L).map((e) => e.mode))].join('/'));
  console.log(`  换谱时的覆盖率：${Fl.covers.map((c) => `雪 ${(c.snow * 100).toFixed(1)}% / 草 ${(c.grass * 100).toFixed(1)}%`).join('；')}`);
  check(modeByLap.join(',') === 'minor,minor,major,major', `调式按圈锁存：第 2 圈中途草变多 → 第 3 圈开头才转大调；第 3 圈雪草差 < 3% → 保持（各圈：${modeByLap.join(',')}）`);
  // 揭晓音
  const R = M2.rv;
  check(R.r0.queued && R.nQueued > 0, `揭晓音：谱还没到时先排着，setScore 后补放（${R.nQueued} 个音）`);
  check(R.r1.dur > 0.5 && Math.abs(R.r1.when - 3.02) < 1e-6 && R.melt[0].voice === 'celesta' && R.melt.some((n) => n.voice === 'drop') && R.melt.findIndex((n) => n.voice === 'drop') > 0 && R.melt[0].when < R.melt[R.melt.length - 1].when,
    `揭晓音（停着）：立刻响，先旧音（钢片琴）后新音（滴水），共 ${R.r1.dur} 秒，${R.melt.length} 个音`);
  check(R.fest.some((n) => n.voice === 'v2tubular') && R.r2.dur > 2, `节日树揭晓：上行琶音 + 管钟（${R.r2.dur} 秒）`);
  check(R.f.join() === 'true,false,true,true,true' && R.feel.join() === 'v2rustle,v2crunch,v2burble,v2scrape' && R.planSame, `刷地手感声：草沙沙 / 雪咯吱 / 水汩汩 / 路的土声，70 ms 节流，不改谱（${R.f.join(',')}）`);
}

// —— E 指挥层（E-p1：第八轮 A + B + C） ——
console.log('E 指挥层：领唱席位 / 伴唱 / 件少不变 / 每件每圈有 prop 事件 / 余音按密度');
{
  const E = await page.evaluate(() => window.__runConductor());
  check(E.seatBad === 0, `领唱席位：${E.boxes} 个随机 / 扎堆盒（6–36 件）× 4 圈，任意连续 WIN 拍里领唱 ≤ LEADS[圈]、同种 SAME_WIN 拍内只一个、唱整句的都在席位上（违例 ${E.seatBad}）`);
  check(E.sameBeatMax[0] === 1 && E.sameBeatMax[3] === 1 && E.sameBeatMax[1] <= 2 && E.sameBeatMax[2] <= 2, `同一拍唱整句的件数：第 1、4 圈恰好 ≤ 1，第 2、3 圈 ≤ 2（实测 ${E.sameBeatMax.join(' / ')}）`);
  const cr = E.cover.rand, cc = E.cover.clus;
  check(cr[0] === cr[1], `随机摆 ≤ 20 件：4 圈里人人至少领唱一次（${cr[0]}/${cr[1]}）；扎堆摆 ≤ 20 件 ${cc[0]}/${cc[1]}（仅报告）`);
  check(E.backN > 50 && E.backPerId === 0 && E.backBadPitch === 0 && E.strumBad === 0, `伴唱（36 件盒 4 圈共 ${E.backN} 个）：每件一个音、音高都在当段和弦 ∩ 五声（越界 ${E.backBadPitch}）、同拍低 → 高轮拨（违例 ${E.strumBad}）`);
  check(E.smallSame, '件少不变：8 件分散的盒子 4 圈人人领唱，第 1 / 2 圈的音和不指挥时逐个相同，余音不缩');
  check(E.det, '确定性：同一个摆法两次算出的领唱席位相同');
  check(E.dens.join() === '1,1,0.98,0.84,0.55', `余音按密度：8 / 12 / 13 / 20 / 36 件 → ${E.dens.join(' / ')}`);
  check(E.evOk.every((x) => x === true), `36 件盒：每圈每件恰好一个 prop 事件（伴唱也发，画面照闪；第 4 圈尾声那 4 拍照旧不唱）：${E.evOk.join(' / ')}（领唱 ${E.leadsPerLap.join(' / ')} / ${E.nIds} 件）`);
  check(E.backSounded > 50 && E.bassRaw.length && E.bassRaw.every((s) => s === E.kBass), `伴唱真的出声（余音 0.45 × 密度 = ${E.kBack} 变体 ${E.backSounded} 个）；4 圈里的低音 0.6 × 密度（${E.bassRaw.join(' ')}；前奏 / 尾声的低音不动）`);
  check(E.stolen === 0 && E.risk === 0, `36 件盒立件音没有被偷（引擎偷音 ${E.stolen}，到顶无可让 ${E.risk}）`);
}

// —— F 平安夜 + 挂上的星（E-p2，S-p1 §三） ——
console.log('F 平安夜：教堂钟 / 雪橇铃 / 管风琴垫底与对答 / 阿门终止 / 圈界转大调 / 揭晓音；挂上的星：不起音、树顶「叮」');
{
  const F = await page.evaluate(() => window.__runEve());
  const X = F.eve, S = X.song;
  const lapOf = (p) => Math.floor((p - S.lapStart) / 32 + 1e-6);
  const rel = (p) => +(((p - S.lapStart) % 32 + 32) % 32).toFixed(3);
  const abs32 = (p) => +(((p % 32) + 32) % 32).toFixed(3);
  const bells = X.notes.filter((n) => n.voice === 'v2eve_bell');
  const bl = (L) => bells.filter((n) => lapOf(n.pos) === L);
  check(X.top === 'eve' && bl(0).length === 2 && bl(2).length === 2 && bl(1).length === 0 && bl(3).length === 0 && bells.every((n) => rel(n.pos) < 0.15)
    && bl(0)[0].midi >= 48 && bl(0)[0].midi < 60 && bl(0)[1].midi - bl(0)[0].midi === 7,
    `教堂钟只在第 1、3 圈圈首（根音 + 五音 ${bl(0).map((n) => n.midi).join("+")}，C3–B3，五音晚 30 ms）；第 2、4 圈没有（${[0, 1, 2, 3].map((L) => bl(L).length).join(' / ')}）`);
  const sl = X.notes.filter((n) => n.voice === 'v2eve_sleigh');
  check(sl.length >= 20 && sl.every((n) => lapOf(n.pos) === 1 && Math.abs(rel(n.pos) % 1 - 0.5) < 0.01) && sl.every((n) => n.vel <= 0.15),
    `雪橇铃只在第 2 圈、全在反拍、很轻（${sl.length} 下，力度 ${sl[0] && sl[0].vel.toFixed(2)}）`);
  const ans3 = X.notes.filter((n) => lapOf(n.pos) === 2 && n.role === 'lap3' && n.voice === 'v2eve_organ');
  const ansPlain = F.plain.notes.filter((n) => Math.floor((n.pos - F.plain.song.lapStart) / 32 + 1e-6) === 2 && n.role === 'answer').map((n) => +(((n.pos - F.plain.song.lapStart) % 32)).toFixed(3));
  const ansEve = ans3.map((n) => rel(n.pos));
  check(ans3.length >= 3 && ansPlain.every((q) => ansEve.includes(q)) && !X.notes.some((n) => lapOf(n.pos) === 2 && n.voice === 'kalimba'),
    `第 3 圈对答换管风琴长音：位置不变、不让位（平安夜 ${ansEve.length} 个，没有奇观时让位后剩 ${ansPlain.length} 个，拇指琴 0）`);
  const org = X.organ.filter((o) => o.chord);
  const E = S.end, last2 = org.slice(-2);
  check(X.organOn && org.length >= 8 && last2.length === 2 && last2[0].chord === 'IV' && last2[1].chord === 'I' && Math.abs(last2[0].pos - (E - 4)) < 0.05 && Math.abs(last2[1].pos - (E - 2)) < 0.05,
    `管风琴垫底整首在（换和弦 ${org.length} 次）；尾声阿门终止 ${last2.map((o) => o.chord + '@' + (o.pos - E)).join(' → ')}（IV 两拍，I 到停）`);
  const P = F.plain;
  check(!P.notes.some((n) => /^v2eve_/.test(n.voice)) && P.organ.length === 0, '没有平安夜的盒子：钟、雪橇铃、管风琴一个都不出');
  // 挂上的星
  const fin = X.decor;
  const ding = X.notes.filter((n) => n.role === 'decor' && n.voice === 'bell' && Math.abs(abs32(n.pos) - (24 + fin[0].dt)) < 1e-3);
  const dl = (L) => ding.filter((n) => lapOf(n.pos) === L);
  check(fin.length === 1 && fin[0].dt === 1.5 && fin[0].midi === X.treeMain + 12 && fin[0].finial.id === 15,
    `树顶「叮」：挂星的小松起音后 ${fin[0] && fin[0].dt} 拍，树主音高八度（${X.treeMain} → ${fin[0] && fin[0].midi}）`);
  check(dl(0).length === 1 && dl(1).length === 1 && dl(2).length === 1 && dl(1)[0].midi === dl(0)[0].midi && (dl(3).length === 0 || dl(3)[0].vel < dl(0)[0].vel * 0.6) && /v2c_bell$/.test(ding[0].rawVoice),
    `「叮」每圈一声、第 2 圈不升八度（${dl(0)[0] && dl(0)[0].midi} / ${dl(1)[0] && dl(1)[0].midi}）、第 4 圈减半（${dl(3).map((n) => n.vel.toFixed(3))} vs ${dl(0)[0] && dl(0)[0].vel.toFixed(3)}）、星的梳齿音色`);
  const sev = X.events.filter((e) => e.type === 'prop' && e.id === 15);
  check(sev.length >= 3 && sev.every((e) => e.silent && e.finial && e.host === 11 && Math.abs(abs32(e.pos) - 25.5) < 1e-3),
    `挂上的星：prop 事件跟着「叮」发（silent + finial + host = 11，${sev.length} 次，第 ${[...new Set(sev.map((e) => abs32(e.pos)))].join(',')} 拍）`);
  const starOwn = X.notes.filter((n) => n.role === 'prop' && [24, 24.25].includes(abs32(n.pos)) && n.midi >= 72);
  check(starOwn.length === 0 && !X.events.some((e) => e.type === 'prop' && e.id === 15 && Math.abs(abs32(e.pos) - 24) < 1e-3),
    `挂上的星不单独起音：第 24 拍没有星的「叮叮」（${starOwn.length} 个），也没有在自己那拍发 prop`);
  // W9
  const Fl = F.flip, ls = Fl.song, fl = (p) => Math.floor((p - ls.lapStart) / 32 + 1e-6);
  const modes = [0, 1, 2, 3].map((L) => [...new Set(Fl.events.filter((e) => e.type === 'seg' && e.phase === 'lap' && fl(e.pos) === L).map((e) => e.mode))].join('/'));
  check(modes.join(',') === 'minor,minor,major,major', `小调盒第 2 圈中途平安夜成立 → 第 3 圈开头才转大调（各圈 ${modes.join(',')}）`);
  // 揭晓音
  const R = F.rv, t0 = R.r.when, bellR = R.notes.filter((n) => n.voice === 'v2eve_bell'), dingR = R.notes.filter((n) => n.voice === 'bell');
  const oldR = R.notes.filter((n) => n.voice === 'celesta');
  check(oldR.length === 4 && bellR.length === 2 && Math.abs(bellR[0].when - t0 - 0.6) < 0.02 && dingR.length === 1 && dingR[0].when > bellR[0].when && oldR.every((n) => n.when < bellR[0].when),
    `平安夜揭晓（停着）：先节日树那串 ${oldR.length} 个音，${(bellR[0] ? bellR[0].when - t0 : NaN).toFixed(2)} 秒一声教堂钟，再一声星的「叮」，共 ${R.r.dur} 秒`);
  check(X.stats.engineStolen === 0 && X.stats.propHeadAtRisk === 0, `平安夜盒立件音没有被偷（引擎偷音 ${X.stats.engineStolen}）`);
}

// —— G 音色融合（E-fusion-spec §7 F1–F14；四个开关默认全关，这一段自己按 '1' / '12' / '123' 打开） ——
console.log('G 音色融合：全关逐项不变 / 路由 / 音箱电平与换款 / 借色 / 交接 / 共振 / 压力 / 热换谱');
{
  const R = await page.evaluate(() => window.__runFusion());
  check(R.F1.same && R.F1.clean, `F1 全关：不传、'0'、显式全关三种写法发声序列和每圈音符逐项相同（${R.F1.n} 个音），没有音箱、没有借色 / 共振音色名`);
  check(R.F2.bad === 0 && R.F2.never && R.F2.always && R.F2.lilyOut && R.F2.preview.join() === 'true,true,true,false,false,false',
    `F2 路由：经过音箱 ⇔ 规则（违例 ${R.F2.bad}；经过 ${R.F2.inN} / 不经过 ${R.F2.outN}）；低音、管钟、平安夜三样、滴水、手摇铃、拇指琴、装饰从不经过（${R.F2.checked.length} 类）；铃兰整件不经过；试听同规则（${R.F2.preview.join(',')}）`);
  check(R.F3.dRms >= -0.8 && R.F3.dRms <= 0.3 && R.F3.peak < -2, `F3 音箱开 / 关（示范盒拧满一首，12 秒一圈、44.1 kHz）：第 1–3 圈 RMS 差 ${R.F3.dRms} dB（−0.8…+0.3），峰值 ${R.F3.peak} dBFS；起音时刻见 FUSION=1 时的 A 段`);
  check(R.F4.style === 'ebony' && R.F4.spikeDb <= 3 && R.F4.unknown === 'walnut', `F4 换款：播放中换成 ${R.F4.style}，换的那一刻峰值比前后高 ${R.F4.spikeDb} dB（≤ 3），未知款名回 ${R.F4.unknown}`);
  check(R.F5.n > 50 && R.F5.nBad === 0 && R.F5.sameCount && R.F5.names > 10 && R.F5.nameOk,
    `F5 借色：${R.F5.n} 个借色伴唱，领唱 / 窗口 / 免借 / 同音色 / 交接音都对（违例 ${R.F5.nBad} ${R.F5.bad.join(',')}）；音色名 v2b50k60_…__…（${R.F5.names} 个）；发声次数和不借时相同`);
  const S = R.F13;
  check(S[0].skip > 0 && S.every((x) => x.risk === 0 && x.eng === 0 && x.tail1 <= x.tail0 && x.o1 <= x.o0 * 1.15 && x.act1 <= x.act0 && x.symConc <= 1),
    `F6 / F11 / F13 手机 20 发声（36 扎堆 / 节日树 / 极光）：发声紧张时不借 ${S.map((x) => x.skip).join('/')} 次；共振同时 ≤ 1（${S.map((x) => x.symConc).join('/')}），丢 ${S.map((x) => x.symDrop).join('/')} 个；立件不被偷；振荡器最大 ${S.map((x) => x.o0 + '→' + x.o1).join(' ')}；发声数 ${S.map((x) => x.act0 + '→' + x.act1).join(' ')}`);
  check(R.F7.pairs > 20 && R.F7.nBad === 0 && R.F7.propFewer,
    `F7 / F8 交接：${R.F7.pairs} 对，资格 / 拍距 / 1.8 / 自己的拍 / 尾音音名 / 不借色 / 不撞半音全对（违例 ${R.F7.nBad} ${R.F7.bad.join(',')}；${R.F7.skipped} 对的尾音在对照里被同拍上限丢了，不比音名）；每圈立件音数 ≤ 关掉时`);
  check(R.F9.ok.every(Boolean) && R.F9.onPos && R.F9.handFrom > 0 && R.F9.handFrom === R.F9.handTo && R.F9.hfLead && R.F9.htLead,
    `F9 全开时每件每圈恰好一个 prop、落在自己的拍上；接手方 lead=false + handFrom（${R.F9.handFrom}），交出方 handTo（${R.F9.handTo}）`);
  check(R.F10.n > 30 && R.F10.nBad === 0 && R.F10.sounded > 0 && R.F10.events === R.F10.sounded && !R.F10.inBook && R.F10.conc <= 2,
    `F10 共振：${R.F10.n} 个，每圈 ≤ 8、相隔 ≥ 2 拍、音名 = 领唱主音、≤ 1.8、不同拍、力度按圈（违例 ${R.F10.nBad} ${R.F10.bad.join(',')}）；响了 ${R.F10.sounded} 个、sym 事件 ${R.F10.events} 个、前奏尾声没有、同时 ≤ ${R.F10.conc}`);
  check(R.F12.same && R.F12.legacyOk === true, `F12 确定性（共振 / 交接 / 借谁两次相同）；没有 react 的旧测试谱全开也能放（${R.F12.legacyOk}）`);
  check(R.F14.evBefore > 0 && R.F14.evAfter === 0 && R.F14.handAfter === 0, `F14 转着删掉一件${R.F14.kind === 'hand' ? '交接接手方' : '共振对象'}（id ${R.F14.target}）：之前 ${R.F14.evBefore} 个事件，下一个 4 拍边界之后 ${R.F14.evAfter} 个，也没人再交接给它`);
}

// —— H 上线前扩展的声音（E-p3，X-A §5 / X-B §四）：扩展盒 test/m2boxes.js xBox ——
console.log('H 扩展：灯串 / 小鸟 / 雪人对望 / 小桥 / 落地声 / 试听');
{
  const H = await page.evaluate(() => window.__runX());
  const X = H.X, S = X.song;
  const lapOf = (p) => Math.floor((p - S.lapStart) / 32 + 1e-6);
  const a32 = (p) => +(((p % 32) + 32) % 32).toFixed(3);
  const at = (L, pos, f) => X.notes.filter((n) => lapOf(n.pos) === L && Math.abs(a32(n.pos) - pos) < 1e-3 && f(n));
  const evs = (id, f = () => true) => X.events.filter((e) => e.type === 'prop' && e.id === id && f(e));
  check(X.bridges.length === 1 && X.states[2].states.includes('hung') && X.states[1].states.includes('strung') && X.states[9].states.includes('gaze') && X.states[11].partner.host === 5,
    `扩展盒求值：一座桥（第 ${X.bridges[0] && X.bridges[0].step} 拍）、两棵缠灯串的小松、一对对望的雪人、小灯上一只鸟`);
  // 灯串
  const li = (L, s0) => [...at(L, s0 + 0.5, (n) => n.role === 'decor' && n.voice === 'celesta'), ...at(L, s0 + 1, (n) => n.role === 'decor' && n.voice === 'celesta')].map((n) => n.midi);
  const l6 = [0, 1, 2, 3].map((L) => li(L, 6)), l20 = [0, 1, 2, 3].map((L) => li(L, 20));
  check([l6, l20].every((A) => A[0].length === 2 && A[0][1] > A[0][0] && A[0].every((m) => m >= 84 && m <= 96) && A[1].join() === A[0].join() && A[2].join() === A[0].join() && A[3].length === 0),
    `灯串：树起音后 +½、+1 拍两下钢片琴，C6–C7、往上走（${l6[0].join('→')} / ${l20[0].join('→')}），第 2 圈不升八度，第 4 圈不响`);
  const fin = [0, 1, 2].map((L) => X.notes.filter((n) => lapOf(n.pos) === L && n.role === 'decor' && n.voice === 'bell' && a32(n.pos) > 6 && a32(n.pos) < 9)).flat();
  check(fin.length === 3 && fin.every((n) => n.midi > Math.max(...l6[0]) && n.midi <= 100), `树也挂着星：星的「叮」在灯串上面（${l6[0].join('→')}→${fin[0] && fin[0].midi}），三下连成往上的一串`);
  const le = evs(2, (e) => e.silent && e.string && e.host === 1);
  check(le.length >= 3 && le.every((e) => Math.abs(a32(e.pos) - 6.5) < 1e-3), `灯串的 prop 事件（silent + string + host）跟着第一下发，每圈一次（${le.length} 次，第 4 圈不响也照发）`);
  // 小鸟
  const ch = (L, s0) => [...at(L, s0, (n) => n.voice === 'v2x_chirp'), ...at(L, s0 + 0.5, (n) => n.voice === 'v2x_chirp')];
  const b11 = [0, 1, 2, 3].map((L) => ch(L, 2.5)), b12 = [0, 1, 2, 3].map((L) => ch(L, 14)), b4 = [0, 1, 2, 3].map((L) => ch(L, 6.5));
  check(b11[0].length === 2 && b12[0].length === 2 && b11[3].length === 0 && b12[3].length === 0 && b11[0].every((n) => n.midi >= 91 && n.midi <= 103 && n.vel <= 0.2) && b11[1][0].midi === b11[0][0].midi,
    `小鸟：落在小灯上的在宿主起音后 +½ 拍答「啾啾」（${b11[0].map((n) => n.midi).join(',')}），地上的在自己的拍上（${b12[0].map((n) => n.midi).join(',')}）；第 2 圈不升、第 4 圈不响`);
  const be = [4, 11, 12].map((id) => evs(id, (e) => !e.silent));
  check(b4.every((x) => x.length === 0) && be.every((x) => x.length >= 3) && be[0].every((e) => e.host === 1) && be[1].every((e) => e.host === 5 && Math.abs(a32(e.pos) - 2.5) < 1e-3) && be[2].every((e) => e.host == null && Math.abs(a32(e.pos) - 14) < 1e-3),
    `小鸟的 prop 事件（不 silent，挂着的带 host）每圈都发；树上那只的两个八分已经有灯串，它不叫只发事件（${be.map((x) => x.length).join(' / ')} 次）`);
  // 雪人对望
  const gz = (L) => X.notes.filter((n) => lapOf(n.pos) === L && n.role === 'decor' && n.voice === 'glass' && [24.5, 25.5].includes(a32(n.pos)));
  const g0 = gz(0), ask = X.gazeAsk[0], askStep = X.states[ask].step;
  const toAsk = g0.find((n) => a32(n.pos) === askStep + 0.5), toOther = g0.find((n) => a32(n.pos) !== askStep + 0.5);
  const gev = X.events.filter((e) => e.type === 'gaze');
  check(g0.length === 2 && g0.every((n) => n.midi >= 84 && n.midi <= 88 && Math.abs(n.vel - 0.6 * 0.35) < 1e-6) && toAsk.midi < toOther.midi && gz(3).every((n) => n.vel < 0.15) && gev.length >= 6,
    `雪人对望：一个唱，对面那个在后八分答一个玻璃高音（C6–E6，力度 0.21），答「问」的低一级（${toAsk && toAsk.midi} < ${toOther && toOther.midi}）；第 4 圈减半；gaze 事件 ${gev.length} 个`);
  // 小桥
  const bk = [0, 1, 2, 3].map((L) => at(L, 9, (n) => n.voice === 'v2x_knock'));
  const bev = X.events.filter((e) => e.type === 'bridge');
  check(bk.slice(0, 3).every((x) => x.length === 1) && bk[3].length === 1 && bk[3][0].vel < bk[0][0].vel * 0.6 && bev.length === 4 && bev.every((e) => e.key === X.bridges[0].key && Math.abs(a32(e.pos) - 9) < 1e-3),
    `小桥：第 9 拍正拍一声空心木（无音高），第 4 圈减半；bridge 事件每圈一个（${bev.length}）`);
  const rk = H.brN, rf = H.brfN;
  check(rk.length === 2 && rk.every((n) => n.voice === 'v2x_knock') && Math.abs(rk[1].when - rk[0].when - 0.15) < 0.01 && rf.every((n) => n.voice === 'v2x_knockf'),
    `小桥首演：一声木 + 半拍后一声更轻的木（${(rk[1] ? rk[1].when - rk[0].when : NaN).toFixed(2)} 秒）；冻上的桥用更闷的木声`);
  // 音箱路由（?fusion=1）
  const XF = H.XF.notes;
  const rt = (v) => [...new Set(XF.filter((n) => n.voice === v && n.role === 'decor').map((n) => n.body))];
  check(rt('celesta').join() === 'true' && rt('glass').join() === 'true' && rt('v2x_knock').join() === 'true' && rt('v2x_chirp').join() === 'false',
    '融合 ① 开着时：灯串的钢片琴、对望的玻璃答音、小桥木声过音箱，小鸟「啾」不过');
  check(H.feel.map((x) => x[1]).join() === 'true,false,true,true,true,true,true' && H.feelN.join() === 'v2x_puff,drop,v2x_knock,v2rustle,glass,v2rustle',
    `落地声 placeFeel：雪噗 / 水滴 / 路笃 / 草花沙沙 / 冰叮，70 ms 节流（${H.feelN.join(',')}）`);
  check(H.pvL.length === 2 && H.pvL.every((n) => n.voice === 'celesta' && n.midi >= 84) && H.pvL[1].midi > H.pvL[0].midi && H.pvB.length === 1 && H.pvB[0].voice === 'v2x_chirp',
    `试听：灯串两下往上（${H.pvL.map((n) => n.midi).join('→')}），小鸟一声「啾」`);
  check(X.stats.engineStolen === 0 && X.stats.propHeadAtRisk === 0, `扩展盒立件音没有被偷（装饰丢 ${X.stats.decorDrop}）`);
}

// —— M 旋律版（E-melody §11 A / B / C；D 的完整渲染在 lab/review/round10-旋律/real/render-real.mjs）——
console.log('M 旋律版：A 数据 + B 编曲（Node）');
{
  const { melodyGates } = await import('./test/melody-gates.mjs');
  for (const [ok, msg] of melodyGates()) check(ok, msg);
}
console.log('M 旋律版：C 引擎（离线排程）');
{
  const { SONGS } = await import('./songs.js');
  const { ritUnits } = await import('./melody.js');
  const MR = await page.evaluate(() => window.__runMelody());
  // 时长：6 首 × 3 档。按时钟的分段算「应该」多长：前奏拍长 1.7 → 1 倍、4 圈常速、最后 max(2 小节, 4 主拍)（铃儿响叮当 4 小节）渐慢到 0.45 倍、最后一拍滑停
  const durBad = [], durInfo = [];
  for (const d of MR.dur) {
    const S = SONGS[d.key], r = 32 / S.lapSeconds[d.speed], I = d.tune.introSteps, Rs = (ritUnits(S, S.id) * 32) / S.lapUnits;
    const want = (2 * I) / (r * (1 + 1 / 1.7)) + (128 - Rs) / r + (2 * (Rs - 1)) / (r * 1.45) + 2 / (0.45 * r);
    const got = d.tEnd - d.t0;
    durInfo.push(`${d.key}${d.speed}:${got.toFixed(1)}`);
    if (!(Math.abs(got - want) < 0.3) || d.endPos !== d.end || d.lapStart % 32 !== 0 || Math.abs(d.from - (d.lapStart - I)) > 1e-6 || d.laps.join() !== [0, 32, 64, 96].map((x) => x + d.lapStart).join()) durBad.push(`${d.key}/${d.speed} ${got.toFixed(2)} vs ${want.toFixed(2)} B0=${d.lapStart} from=${d.from}`);
  }
  check(!durBad.length, `6 首 × 3 档：整首时长与「前奏 + 4 圈 + 渐慢」相差 < 0.3 秒，B0 ≡ 0、lap 落在 0/32/64/96、停在终点（${durInfo.join(' ')}）${durBad.length ? '：' + durBad.join(' | ') : ''}`);
  const med = MR.dur.filter((d) => d.speed === 1).map((d) => `${d.key} ${(d.tEnd - d.t0).toFixed(0)}s`);
  const oth = MR.dur.flatMap((d) => d.other);
  check(!oth.length, `空盒子：只有梳齿独奏（旋律 + 前奏 / 收尾琶音），没有低音 / 地面 / 第二声部（中档整首：${med.join('，')}）${oth.length ? '：' + [...new Set(oth)].join(',') : ''}`);
  // 对齐
  const A = MR.align, [s1, s2, s3] = A.songs, mk = A.marks;
  const lapsA = A.events.filter((e) => e.type === 'lap');
  check(A.songs.length === 3 && A.songs.every((s) => s.lapStart % 32 === 0) && lapsA.every((e) => Math.abs(e.pos - Math.round(e.pos / 32) * 32) < 1e-3),
    `对齐：连放两首 + 中途停再拧，第 1 圈第 1 拍都在 pos ≡ 0 (mod 32)（B0 = ${A.songs.map((s) => s.lapStart).join(' / ')}；lap 事件 ${lapsA.map((e) => e.pos).join(',')}）`);
  check(Math.abs(mk.posWound1 - mk.line0) < 1e-6 && s1.from === mk.line0 && Math.abs(mk.posWound2 - 120) < 1e-6 && s2.from === 120 && mk.line1 === 120,
    `拧 8 咔：位置从 ${mk.pos0} 一格一格带到起唱线 ${mk.line0}（= 0 − 前奏 8 拍）；放完停在 ${mk.idlePos1}，再拧带到 ${mk.posWound2}（startLine ${mk.line1}）`);
  const wind1 = A.posLog.filter(([t]) => t >= mk.wind1 && t < mk.start1).map((x) => x[1]);
  const mono = wind1.every((p, i) => i === 0 || p <= wind1[i - 1] + 1e-9), stepsW = new Set(wind1.map((p) => p.toFixed(2))).size;
  check(mono && stepsW >= 8, `拧的过程中岛单调地倒回（采样到 ${stepsW} 个不同位置），这段时间没有出音（${A.notes.filter((n) => (n.when >= mk.wind1 && n.when < mk.start1) || (n.when >= mk.wind2 && n.when < mk.start2)).length} 个）`);
  check(mk.line2 === s3.from && s3.lapStart === s3.from + 8 && mk.posWound3 !== s3.from && Math.abs(mk.posWound3 - mk.idlePos2) > 0.5,
    `中途停（停在 ${mk.idlePos2.toFixed(2)}）再只拧 3 咔：走了一部分（${mk.posWound3.toFixed(2)}），start() 0.25 秒补齐到起唱线 ${mk.line2}，第 1 圈从 ${s3.lapStart} 起`);
  const endsA = A.events.filter((e) => e.type === 'end');
  check(endsA.length === 1 && Math.abs(endsA[0].pos - s1.end) < 1e-3, `第一首发 end、停在终点 ${s1.end}；中途停的不发 end（end 事件 ${endsA.length} 个）`);
  // 轻拧（拧 1–2 咔 = 1 圈）：前奏 + 1 圈排练编配 + 发条走完（下一句开头，越走越慢，停在乐句中间；没有慢琶音）
  const Lg = MR.light, ls = Lg.songs[0], lgEnd = Lg.events.filter((e) => e.type === 'end');
  check(ls.laps === 1 && ls.end - ls.lapStart > 32 && ls.end - ls.lapStart <= 48 && Number.isInteger(ls.end) && Lg.events.filter((e) => e.type === 'lap').length === 1 && lgEnd.length === 1 && Math.abs(lgEnd[0].pos - ls.end) < 1e-3 && Lg.roles.intro > 0 && Lg.roles.rundown >= 3 && !Lg.roles.coda,
    `轻拧 = 前奏 + 1 圈（排练编配）+ 发条走完的尾巴（${ls.end - ls.lapStart - 32} 拍位，停在 ${ls.end}），发 end（${JSON.stringify(Lg.roles)}）`);
  // 拧 2 / 3 圈（声音重做第五节）
  {
    const bad = [];
    for (const x of MR.multi) {
      const S = x.song, tag = `${x.id}/${x.laps}圈`;
      const want = x.id === 5 ? (x.laps === 2 ? [0, 1] : [0, 2, 3]) : (x.laps === 2 ? [0, 2] : [0, 2, 3]);
      if (S.laps !== x.laps || x.lapEv.length !== x.laps || x.lapEv.some((e, j) => e.lap !== j || e.laps !== x.laps || e.stage !== want[j] || Math.abs(e.pos - (S.lapStart + 32 * j)) > 1e-3)) bad.push(tag + ' lap 事件 ' + JSON.stringify(x.lapEv));
      if (x.endPos.length !== 1 || Math.abs(x.endPos[0] - S.end) > 1e-3 || S.end <= S.lapStart + 32 * x.laps || x.idle !== 'idle') bad.push(tag + ' 终点');
      if (!x.roles.rundown || x.roles.coda || x.tailNotes.some((r) => !['rundown', 'bass'].includes(r))) bad.push(tag + ' 尾巴 ' + [...new Set(x.tailNotes)].join(','));
    }
    check(!bad.length, `拧 2 / 3 圈（平安夜、钟声颂）：lap 事件正好 2 / 3 个、stage 按挑的织体（平安夜 0,2 / 0,2,3；钟声颂 0,1 / 0,2,3），尾巴里只有旋律和头一个低音齿，停在终点发 end${bad.length ? '：' + bad.join(' | ') : ''}`);
  }
  // 6 首 × 盒子：旋律一个不少、立件头 / 旋律没被偷、每件每圈一个 prop
  const bx = MR.boxes, badMel = bx.filter((b) => b.melGot !== b.melWant), badSteal = bx.filter((b) => b.stats.propHeadAtRisk || b.stats.engineStolen);
  check(!badMel.length, `6 首 × 暖满 / 雪疏 / 手机 20 发声档 36 件：旋律一个不少（${bx.map((b) => b.melGot).join(',')}）${badMel.length ? '：' + badMel.map((b) => `${b.key}/${b.box} ${b.melGot}/${b.melWant}`).join(' ') : ''}`);
  check(!badSteal.length, `立件头、旋律都没被偷（propHeadAtRisk = 0、引擎偷 = 0；手机 36 件让位 ${bx.filter((b) => b.mobile).map((b) => b.stats.bedYield).join('/')} 个伴奏音）${badSteal.length ? '：' + badSteal.map((b) => `${b.key}/${b.box} ${b.stats.propHeadAtRisk}/${b.stats.engineStolen}`).join(' ') : ''}`);
  const propBad = [];
  for (const b of bx) { const c = {}; for (const e of b.props) c[e.id] = (c[e.id] || 0) + 1; for (const id of b.sounding) if (!(c[id] >= 3 && c[id] <= 4)) propBad.push(`${b.key}/${b.box} id${id}:${c[id] || 0}`); }
  check(!propBad.length, `每件立件每圈一个 prop 事件（第 4 圈最后一小节那几件 3 个）${propBad.length ? '：' + propBad.slice(0, 6).join(' ') : ''}`);
  const segBad = bx.filter((b) => b.segs.some((s) => typeof s.chord !== 'string' || !/^[A-G]/.test(s.chord)) || b.bars !== 4 * b.tune.bars);
  check(!segBad.length, `seg.chord 是歌的和弦名（${bx[0].segs.slice(0, 5).map((s) => s.chord).join(' ')} …），bar 事件每小节一个（平安夜 ${bx[0].bars}）`);
  const wonders = bx.filter((b) => b.box === 'warm').map((b) => `${b.key}:${b.answers}`);
  check(bx.filter((b) => b.key === 'silent' && b.box === 'warm').every((b) => b.answers >= 1), `第 3 圈对答（长音后面高八度的回声）发 answer 事件（暖满盒：${wonders.join(' ')}；声音重做后只有平安夜的「二重唱」那圈有对答，别的歌第 3 圈换成了各自的织体）`);
  // 停着时的接口
  const D = MR.idle;
  check(!D.arr.some((e) => e.what === 'mode') && D.arr.some((e) => e.what === 'suggest'), `arr 事件：停着时刷成雪 → 和声不再变冷（没有 mode）、推荐变了（${D.arr.map((e) => `${e.what}:${e.from}→${e.to}`).join(' ')}）`);
  check(D.tune1 && D.tune1.id === 1 && D.tune1.bars === 12 && D.tune1.barSteps.length === 12 && D.tune1.key === 'G' && Math.abs(D.line1 + 16 / 3) < 1e-4 && D.lapArr === 4,
    `music.tune（平安夜：${D.tune1.bars} 小节、${D.tune1.key}、前奏 ${D.tune1.introSteps.toFixed(2)} 拍位）、startLine ${D.line1.toFixed(3)}、plan.lapArr ${D.lapArr} 圈`);
  check(D.sug.empty === 1 && D.sug.eve === 1 && D.sug.warm >= 1 && D.sug.warm <= 6 && D.sug.snow >= 1 && D.songs.length === 6, `推荐：空盒子 → 1、平安夜奇观 → 1；暖满 → ${D.sug.warm}、雪疏 → ${D.sug.snow}；music.songs ${D.songs.length} 首`);
  check(D.pvBar.length >= 4 && D.pvBar.every((n) => n.voice === 'v2comb' && n.midi >= 55 && n.midi <= 100) && D.pvBar.every((n) => n.when < 1.62) && D.pvFig.every((n) => n.voice === 'v2comb') && D.pvFig.length === 3 && D.pvSong.every((n) => n.voice === 'v2comb'),
    `preview(kind, band, step)：那一小节的旋律 + 小松的完整花样，全是梳齿（${D.pvBar.length} 个，≤ 1.6 秒）；不给 step 只响花样（${D.pvFig.length} 个）；选歌试听也是梳齿`);
  check(D.pvSong.length >= 8 && Math.max(...D.pvSong.map((n) => n.when)) < 5.7 && Math.max(...D.pvSong.map((n) => n.when)) > 3, `previewSong：前奏那一句 + 第 1、2 小节，约 ${Math.max(...D.pvSong.map((n) => n.when)).toFixed(1)} 秒（${D.pvSong.length} 个音）`);
  check(MR.legacy.same && MR.legacy.n > 50 && MR.legacy.tune === null && MR.legacy.line === null, `song 省略和 song: 0 的排程逐个相同（${MR.legacy.n} 个音），tune / startLine = null`);
  const NS = MR.noSpin;
  check(NS.marks.line % 32 === 0 && NS.marks.wound === NS.marks.line && NS.song.lapStart === NS.marks.line && NS.marks.introPos === NS.song.lapStart && NS.marks.introRate === 0 && NS.intro > 0 && NS.laps[0] === NS.song.lapStart,
    `退路 introSpin = false：起唱线 ${NS.marks.line}（32 的倍数），前奏（${NS.intro} 个音）里 pos() 停在 ${NS.marks.introPos}、rate() = ${NS.marks.introRate}，第 1 圈从 ${NS.laps[0]} 起`);
  // 电平抽查：铃儿响叮当 · 暖满盒（节日树之外的普通盒子），22 kHz 离线渲染。声音重做：四圈各一种织体，圈间电平差 ≤ 3 dB；梳子总线软削波，峰值 < −1 dBFS
  const LV = await page.evaluate(() => window.__renderMelody({ song: 2, box: 'warmFull', sr: 22050, dur: 80 }));
  const lv = LV.lapLv.map((x) => x.rms);
  check(lv.length === 4 && Math.max(...lv) - Math.min(...lv) <= 3 && LV.peak < -1,
    `电平（铃儿响叮当 · 暖满）：四圈 ${lv.join(' / ')} dB，圈间最大差 ${(Math.max(...lv) - Math.min(...lv)).toFixed(1)} dB（≤ 3），峰值 ${LV.peak} dBFS < −1`);
}

check(errs.length === 0, `页面报错 ${errs.length} 个${errs.length ? '：' + errs.join(' | ') : ''}`);

await browser.close();
console.log(fails.length ? `\n共 ${fails.length} 项不过` : '\n全部通过');
process.exit(fails.length ? 1 : 0);
