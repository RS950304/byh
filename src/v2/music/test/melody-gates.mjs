// 旋律版自测 A（数据）+ B（编曲，纯函数）：Node 里直接跑，不要浏览器。selftest.mjs 的 M 段调用它；也可以单独跑：
//   node src/v2/music/test/melody-gates.mjs
// 返回 [[ok, msg], …]。规则见 docs/m2-contract-changes/E-melody-spec.md §11-A / §11-B。
import { SONGS, SONG_ORDER, parseSong, melodyChecksum, MELODY_SUM, suggestSong } from '../songs.js';
import { buildPlan, STEPS } from '../score.js';
import { prepareMelody, arrangeSong, MEL_FAMILY, LINE_ROLES, SONG_ARR } from '../melody.js';
import { warmFull, snowSparse, emptyBox, makeScore } from './melboxes.js';

const mod = (a, n) => ((a % n) + n) % n;
// 声音重做（2026-12-08）：拧 2 / 3 圈时用 form 里的哪几段（和 docs/声音重做方案.html 5.1 的表对照着写死，不读 melody.js 的内部）
const FORM_PICK = { silent: { 2: [0, 3], 3: [0, 1, 3] }, wewish: { 2: [0, 3], 3: [0, 1, 3] }, jingle: { 2: [0, 2], 3: [0, 1, 2] }, carol: { 2: [0, 1], 3: [0, 2, 3] }, sugar: { 2: [0, 1], 3: [0, 1, 2] }, green: { 2: [0, 1], 3: [0, 1, 2] } };
const SONG_KEY = Object.fromEntries(SONG_ORDER.map((k) => [SONGS[k].id, k]));

/** 独立算一遍每圈的旋律 / 和弦（不用 melody.js 的内部），给检查当「标准答案」 */
function truth(song, T, mode, laps) {
  const S = parseSong(song), key = SONG_KEY[song.id];
  const form = laps >= 4 ? S.form : laps === 1 ? [S.form[0]] : FORM_PICK[key][laps].map((k) => S.form[k]);
  return form.map((f, j) => {
    let mel = S.sec[f].mel, ch = S.sec[f][mode];
    if (j === laps - 1 && S.end) { mel = mel.filter((n) => n.u < S.end.from - 1e-6).concat(S.end.mel); ch = ch.filter((c) => c.u < S.end.from - 1e-6).concat(S.end[mode]); }
    return { mel: mel.map((n) => ({ u: n.u, d: n.d, midi: n.midi + T })), ch: ch.map((c) => ({ u: c.u, tri: c.iv.slice(0, 3).map((x) => mod(c.root + T + x, 12)), bass: mod(c.bass + T, 12) })) };
  });
}

export function melodyGates() {
  const out = [];
  const check = (ok, msg) => out.push([!!ok, msg]);
  // —— A 数据 ——
  const bad = [];
  for (const k of SONG_ORDER) { try { parseSong(SONGS[k]); } catch (e) { bad.push(k + '：' + e.message); } }
  check(!bad.length, `A 6 首 parseSong 全过（逐小节时值、每段一圈、结尾改写）${bad.length ? '：' + bad.join(' | ') : ''}`);
  const sums = SONG_ORDER.map((k) => [k, melodyChecksum(SONGS[k])]);
  check(sums.every(([k, s]) => s === MELODY_SUM[k]), `A 旋律校验和与写死的一致（${sums.map(([k, s]) => k + ':' + s).join(' ')}）`);
  // 坏数据要被拦住
  let caught = 0;
  for (const broken of [{ ...SONGS.jingle, sections: { ...SONGS.jingle.sections, A: { ...SONGS.jingle.sections.A, mel: SONGS.jingle.sections.A.mel.replace('E5:2 |', 'E5:1.5 |') } } },
    { ...SONGS.silent, lapUnits: 66 }]) { try { parseSong(broken); } catch (e) { caught++; } }
  check(caught === 2, `A parseSong 拦住少半拍的小节、圈长不对的歌（${caught}/2）`);
  const cases = [
    [{ top: 'eve', grass: 1, n: 20 }, 1, '平安夜奇观'], [{ top: 'festive' }, 2, '节日树'], [{ top: 'aurora' }, 5, '极光'],
    [{ path: 0.6, grass: 0.4, n: 15, k: { stone: 4 } }, 2, '路多、件多'],
    [{ grass: 0.9, water: 0.1, n: 10, k: { gift: 3, tree: 4 } }, 3, '草地 + 礼物'],
    [{ ice: 0.5, snow: 0.2, grass: 0.3, flower: 0.2, n: 6, k: { lily: 3, star: 1 } }, 4, '冰 + 铃兰 + 花'],
    [{ snow: 0.8, grass: 0.2, n: 16, k: { snowman: 5 } }, 5, '雪 + 雪人 + 件多'],
    [{ water: 0.7, grass: 0.3, n: 9, k: { bird: 2 } }, 6, '水 + 小鸟'],
    [{}, 1, '空盒子'],
  ];
  const got = cases.map(([f]) => suggestSong(f));
  check(cases.every(([, want], i) => got[i] === want), `A suggestSong 对构造的盒子各出预期的歌（${cases.map(([, w, nm], i) => `${nm}→${got[i]}${got[i] === w ? '' : '≠' + w}`).join('，')}）`);
  check(cases.every(([f], i) => suggestSong(JSON.parse(JSON.stringify(f))) === got[i]), 'A suggestSong 确定性（同一组特征两次结果相同）');

  // —— B 编曲 ——
  const dense36 = () => {
    const kinds = ['lamp', 'tree', 'snowman', 'star', 'lily', 'stone', 'gift', 'tree', 'snowman', 'lamp', 'guest', 'lily'];
    const props = []; for (let i = 0; i < 36; i++) props.push({ id: i + 1, kind: kinds[i % kinds.length], step: (i * 7 + (i >> 3)) % 32, band: (i * 3) % 8 });
    return makeScore({ sectors: ['grass', 'flower', 'snow', 'water', 'grass', 'path', 'snow', 'water'], props, speed: 2 });
  };
  const boxes = [['暖满', warmFull], ['雪疏', snowSparse], ['空盒', emptyBox], ['36件', dense36]];
  const fails = { mel: [], triad: [], clash: [], line: [], above: [], slot: [], prop: [], blank: [], empty: [], when: [], range: [], voice: [], pad: [] };
  let nNotes = 0;
  const KEEP = /^(v2x_|v2eve_bell|v2eve_sleigh)/;   // 不走梳子的：无音高的机械声、小鸟、教堂钟、雪橇铃
  for (const k of SONG_ORDER) for (const [bn, mk] of boxes) for (const laps of [4, 1, 2, 3]) {
    const score = { ...mk(), song: SONGS[k].id };
    const plan = buildPlan(score);
    const M = prepareMelody(score, plan);
    const A = arrangeSong(M, plan, { laps, speed: score.speed });
    const S = M.S, L = S.lapUnits, beat = S.beat, sub = S.sub, tag = `${k}/${bn}/${laps}圈`;
    const TR = truth(SONGS[k], M.T, M.mode, laps);
    const notes = A.events.filter((e) => e.kind === 'note' && e.lap >= 0);
    nNotes += notes.length;
    const uOf = (e) => (e.x * L) / STEPS - e.lap * L;
    // 旋律一个不少、音高 = 数据 + 移调
    const melEv = notes.filter((e) => e.n.role === 'mel');
    const want = TR.flatMap((t, j) => t.mel.map((m) => `${j}:${(m.u).toFixed(3)}:${m.midi}`)).sort();
    const have = melEv.map((e) => `${e.lap}:${uOf(e).toFixed(3)}:${e.n.midi}`).sort();
    if (want.join() !== have.join() || melEv.some((e) => e.cls !== 'mel')) fails.mel.push(`${tag} ${have.length}/${want.length}`);
    const chAt = (j, u) => { let r = TR[j].ch[0]; for (const c of TR[j].ch) { if (c.u <= u + 1e-6) r = c; else break; } return r; };
    const melAt = (j, u) => { let cur = null; for (const n of TR[j].mel) { if (n.u <= u + 1e-6 && u < n.u + n.d - 1e-6) cur = n; else if (!cur && n.u > u && n.u - u <= beat / 2) { cur = n; break; } } return cur ? cur.midi : null; };
    // 一把梳子：带音高的都是 v2comb，G3–E7；没有垫底 / 极光长音事件
    if (A.events.some((e) => e.kind === 'padT' || e.kind === 'aur')) fails.pad.push(tag);
    for (const e of A.events) {
      if (e.kind !== 'note' || !e.n.voice || e.n.mute || e.n.quiet || e.n.silent) continue;
      if (KEEP.test(e.n.voice)) continue;
      if (e.n.voice !== 'v2comb') fails.voice.push(`${tag} ${e.n.role}/${e.n.voice}`);
      else if (e.n.midi < 55 || e.n.midi > 100) fails.range.push(`${tag} ${e.n.role}:${e.n.midi}`);
    }
    for (const e of notes) {
      const n = e.n, u = uOf(e), j = e.lap;
      if (n.mute || n.quiet || n.silent || u >= L - 1e-6) continue;   // u ≥ L：没拧满的尾巴（下一句的旋律），另查
      const me = melAt(j, u), ch = chAt(j, u);
      const pitched = !/^v2x_|v2eve_sleigh/.test(n.voice) && !MEL_FAMILY.has(n.role) && !['answer', 'wonder', 'bass', 'hand', 'sym'].includes(n.role);
      if (pitched) {
        const pc = mod(n.midi, 12);
        if (!(ch.tri.includes(pc) || (pc === ch.bass && n.midi <= 66))) fails.triad.push(`${tag} 第${j + 1}圈 u=${u.toFixed(2)} ${n.role}/${n.voice}:${n.midi}`);
        if (me != null && [1, 11].includes(mod(n.midi - me, 12))) fails.clash.push(`${tag} 第${j + 1}圈 u=${u.toFixed(2)} ${n.voice}:${n.midi} vs ${me}`);
      }
      // 旋律之外的「线」（第二声部、上方三度、固定音型、八度、休止里的回声）可以是经过音，但不许和当时的旋律差小二度
      if (LINE_ROLES.has(n.role) && me != null && [1, 11].includes(mod(n.midi - me, 12))) fails.line.push(`${tag} 第${j + 1}圈 u=${u.toFixed(2)} ${n.role}:${n.midi} vs ${me}`);
      if (!MEL_FAMILY.has(n.role) && n.vel > 0.3 + 1e-9 && me != null && n.midi > me) fails.above.push(`${tag} ${n.role}/${n.voice}:${n.midi}>${me} v${n.vel.toFixed(2)}`);
    }
    // 每个 sub/2 格子：旋律、低音之外的起音 ≤ 3
    const slot = new Map();
    for (const e of notes) { const n = e.n; if (MEL_FAMILY.has(n.role) || n.role === 'bass' || n.mute || n.quiet || n.silent) continue; const q = Math.round((e.x * L) / STEPS / (sub / 2) + 1e-9); slot.set(q, (slot.get(q) || 0) + 1); }
    const over = [...slot.values()].filter((c) => c > 3).length;
    if (over) fails.slot.push(`${tag} ${over} 格`);
    // 每件发声立件每圈恰好一个 prop（前奏、第 4 圈最后一小节除外）；时刻与拍位相差 ≤ pulse/2
    for (const p of plan.props.filter((q) => !q.hung && !['lights', 'bird', 'guest'].includes(q.kind))) {
      const uq0 = Math.min(Math.round(((p.step / STEPS) * L) / S.pulse) * S.pulse, L - S.pulse);
      for (let j = 0; j < laps; j++) {
        const pr = notes.filter((e) => e.lap === j && e.n.id === p.id && e.n.primary);
        const lastBar = laps > 1 && j === laps - 1 && uq0 >= L - S.bar - 1e-6;
        if (pr.length !== (lastBar ? 0 : 1)) fails.prop.push(`${tag} id${p.id} 第${j + 1}圈 ${pr.length} 个`);
        for (const e of pr) if (Math.abs(mod(e.x, STEPS) - p.step) > (S.pulse * STEPS) / L / 2 + 1e-6 && Math.abs(mod(e.x, STEPS) - p.step) < STEPS - 1) fails.when.push(`${tag} id${p.id} x=${e.x.toFixed(2)} step ${p.step}`);
      }
    }
    // 没刷的段：只有旋律（和立件自己的音）；空盒子：只有旋律
    for (const e of A.events) {
      if (e.lap < 0) continue;
      const s = Math.floor(mod(e.x, STEPS) / 4), blank = plan.sectors[s].type === 'none';
      if (!blank) continue;
      if (e.kind === 'padT' && e.tones) fails.blank.push(`${tag} 垫底 x=${e.x.toFixed(2)}`);
      if (e.kind === 'note' && !MEL_FAMILY.has(e.n.role) && e.n.id == null && !['decor'].includes(e.n.role) && !(e.n.mute || e.n.quiet)) fails.blank.push(`${tag} ${e.n.role}/${e.n.voice} x=${e.x.toFixed(2)}`);
    }
    if (bn === '空盒') {
      const other = A.events.filter((e) => (e.kind === 'note' && !MEL_FAMILY.has(e.n.role)) || (e.kind === 'padT' && e.tones));
      if (other.length) fails.empty.push(`${tag} ${other.length} 个（${[...new Set(other.map((e) => e.n ? e.n.role : e.kind))].join(',')}）`);
    }
  }
  const sh = (a) => (a.length ? '：' + a.slice(0, 4).join(' | ') + (a.length > 4 ? ` …共 ${a.length}` : '') : '');
  check(!fails.mel.length, `B 旋律：6 首 × 4 只盒子 × 拧 1 / 2 / 3 / 4 圈，每个旋律音都在、音高 = 数据 + 移调、类别 mel${sh(fails.mel)}`);
  check(!fails.voice.length && !fails.range.length && !fails.pad.length, `B 一把梳子：带音高的音全是 v2comb、全在 G3–E7（MIDI 55–100），没有垫底 / 极光长音（只留小鸟、小桥、教堂钟、雪橇铃）${sh([...fails.voice, ...fails.range, ...fails.pad])}`);
  check(!fails.line.length, `B 第二声部 / 上方三度 / 固定音型 / 八度 / 回声：没有一个和当时旋律音差小二度${sh(fails.line)}`);
  check(!fails.triad.length, `B 伴奏层有音高的音都是当时和弦的三和弦音（低音齿 G3–F♯4 可以是转位低音；共 ${nNotes} 个事件）${sh(fails.triad)}`);
  check(!fails.clash.length, `B 伴奏层没有一个和当时旋律音差小二度${sh(fails.clash)}`);
  check(!fails.above.length, `B 力度 > 0.30 且高于当时旋律音的非跟唱起音 = 0${sh(fails.above)}`);
  check(!fails.slot.length, `B 每个 sub/2 格子里旋律、低音之外的起音 ≤ 3${sh(fails.slot)}`);
  check(!fails.prop.length && !fails.when.length, `B 每件发声立件每圈恰好一个 prop（第 4 圈最后一小节除外），时刻与拍位差 ≤ pulse/2${sh([...fails.prop, ...fails.when])}`);
  check(!fails.blank.length, `B 没刷的段：只有旋律和立件自己的音（没有垫底 / 低音 / 地面 / 对答）${sh(fails.blank)}`);
  check(!fails.empty.length, `B 空盒子：只有旋律（梳齿独奏）${sh(fails.empty)}`);

  // 对编辑稳定：雪疏盒加一件（第 9 拍小松），变化只在它那一小节 ± 指挥层窗口
  {
    const stable = [];
    for (const k of SONG_ORDER) {
      const a = { ...snowSparse(), song: SONGS[k].id };
      const b = { ...a, props: [...a.props, { id: 99, kind: 'tree', step: 9, band: 3 }] };
      const sig = (sc) => { const P = buildPlan(sc), M = prepareMelody(sc, P); return { A: arrangeSong(M, P, { laps: 4, speed: 0 }), M }; };
      const X = sig(a), Y = sig(b);
      const key = (e) => `${e.lap}|${e.x.toFixed(3)}|${e.n.voice}|${e.n.midi}|${e.n.role}|${(e.n.vel || 0).toFixed(3)}`;
      const ka = new Set(X.A.events.filter((e) => e.kind === 'note').map(key)), kb = new Set(Y.A.events.filter((e) => e.kind === 'note').map(key));
      const diff = [...ka].filter((x) => !kb.has(x)).concat([...kb].filter((x) => !ka.has(x)));
      const barSteps = (X.M.S.bar * STEPS) / X.M.S.lapUnits;
      const far = diff.filter((d) => { const x = mod(+d.split('|')[1], STEPS); const dist = Math.min(Math.abs(x - 9), STEPS - Math.abs(x - 9)); return dist > barSteps + 2 + 1e-6 && !d.includes('|99|'); });
      if (far.length) stable.push(`${k}: ${far.length} 个远处变化（${far.slice(0, 2).join(' ; ')}）`);
    }
    check(!stable.length, `B 对编辑稳定：雪疏盒加一棵小松，变化只在它那一小节 ± 2 拍位以内（6 首）${stable.length ? '：' + stable.join(' | ') : ''}`);
  }
  // 和声固定用原曲的：雪盒（minor）和暖盒（major）配出来的和弦一样；小调曲固定用原和声（钟声颂 = c 小调）
  {
    const bad = [];
    for (const k of SONG_ORDER) {
      const sc = { ...warmFull(), song: SONGS[k].id };
      const one = (mode) => { const P = buildPlan(sc, { mode }); const M = prepareMelody(sc, P); return { M, A: arrangeSong(M, P, { laps: 4, speed: 2 }) }; };
      const w = one('major'), c = one('minor');
      const mel = (E) => E.filter((e) => e.kind === 'note' && e.n.role === 'mel').map((e) => `${e.x.toFixed(4)}:${e.n.midi}`).join();
      const chords = (X) => X.A.chords.map((C) => C.map((q) => q.name).join(' ')).join('|');
      const want = SONGS[k].home === 'minor' ? 'cold' : 'warm';
      if (mel(w.A.events) !== mel(c.A.events) || chords(w) !== chords(c) || w.M.mode !== want || c.M.mode !== want) bad.push(`${k}(${w.M.mode}/${c.M.mode})`);
    }
    const carol = prepareMelody({ ...warmFull(), song: 5 }, buildPlan({ ...warmFull(), song: 5 }));
    check(!bad.length && carol.key === 'Cm', `B 和声固定：雪盒 / 暖盒的旋律、和弦逐个相同，大调曲用原和声、小调曲用原小调和声（钟声颂 ${carol.key}）${bad.length ? '：' + bad.join(',') : ''}`);
  }
  // 四圈各一种织体（声音重做第四节）：每首歌四圈的「角色组合」两两不同；逐首抽查表里写的那一层
  {
    const bad = [], info = [];
    for (const k of SONG_ORDER) {
      const sc = { ...warmFull(), song: SONGS[k].id }, P = buildPlan(sc), M = prepareMelody(sc, P), A = arrangeSong(M, P, { laps: 4, speed: 1 });
      const r = (j, role) => A.laps[j].filter((e) => e.kind === 'note' && e.n.role === role && !e.n.quiet && !e.n.mute).length;
      // 两圈「不同」= 有一个角色只在一圈里有，或者同一角色的音数差 ≥ 30%（独白 / 摇篮这种只差疏密的也算）
      const cnt = [0, 1, 2, 3].map((j) => { const c = {}; for (const e of A.laps[j]) if (e.kind === 'note' && e.n.voice && !e.n.mute && !e.n.quiet && e.n.role !== 'fig') c[e.n.role] = (c[e.n.role] || 0) + 1; return c; });
      const differ = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].some((q) => { const x = a[q] || 0, y = b[q] || 0; return Math.abs(x - y) >= 0.3 * Math.max(x, y) && Math.max(x, y) >= 4; });
      for (let x = 0; x < 4; x++) for (let y = x + 1; y < 4; y++) if (!differ(cnt[x], cnt[y])) bad.push(`${k} 第 ${x + 1}、${y + 1} 圈织体一样`);
      const L = M.S.lapUnits, bar = M.S.bar, uOf = (e) => (e.x * L) / STEPS - e.lap * L;
      const spot = {
        silent: () => r(1, 'ground') > r(0, 'ground') && r(2, 'duet') > 20 && r(2, 'answer') > 0 && r(3, 'mel8') > 20 && r(3, 'ground') === 0,
        jingle: () => r(0, 'pah') > 10 && r(1, 'arp') > 10 && r(2, 'trem') > 10 && r(2, 'mel8') > 10 && r(3, 'pah') > 10,
        wewish: () => r(1, 'pah') > 10 && r(2, 'mel8') > 5 && r(2, 'duet') > 5 && A.laps[2].filter((e) => e.n && e.n.role === 'duet').every((e) => uOf(e) >= 8 * bar - 1e-6) && A.laps[2].filter((e) => e.n && e.n.role === 'mel8').every((e) => uOf(e) < 8 * bar - 1e-6) && r(3, 'orn') > 10,
        sugar: () => r(0, 'bass') > r(1, 'bass') && r(1, 'echo8') >= 3 && r(2, 'mel8') > 10 && r(2, 'grace') >= 3,
        carol: () => A.laps[0].filter((e) => e.n && ['bass', 'ground'].includes(e.n.role) && uOf(e) < 4 * bar - 1e-6).length === 0 && r(1, 'counter') > 10 && r(2, 'osti') > 10 && r(3, 'ground') === 0,
        green: () => r(0, 'arp') > 10 && r(1, 'mel8') > 5 && r(2, 'duet') > 10 && r(3, 'ground') === 0,
      }[k];
      if (!spot()) bad.push(`${k} 表里写的织体没出来`);
      info.push(`${k}：${A.lapNames.join(' / ')}`);
    }
    check(!bad.length, `B 四圈织体（6 首按方案 4.2 的表）：${info.join('；')}${bad.length ? '：' + bad.join(' | ') : ''}`);
  }
  // 拧几圈唱几圈：1–4 圈都有前奏；拧满有慢琶音收尾，没拧满是发条走完（尾巴 = 第 1 段旋律的开头、一个比一个轻、停在整数拍位上），不发第 N+1 圈
  {
    const bad = [];
    for (const k of SONG_ORDER) for (const laps of [1, 2, 3, 4]) {
      const sc = { ...warmFull(), song: SONGS[k].id }, P = buildPlan(sc), M = prepareMelody(sc, P), A = arrangeSong(M, P, { laps, speed: 1 });
      const role = (x) => A.events.filter((e) => e.kind === 'note' && e.n.role === x);
      const tag = `${k}/${laps}`;
      if (!role('intro').length) bad.push(tag + ' 没前奏');
      if (A.nLaps !== laps || A.laps.length !== laps || A.stages.length !== laps) bad.push(tag + ' 圈数');
      if (laps === 4) {
        const coda = role('coda');
        if (A.runDown || coda.length !== 4 || A.endX !== 128 || A.ritTo !== 0.45 || role('rundown').length) bad.push(tag + ' 拧满收尾');
        const gap = coda.map((e) => e.dtSec);
        if (Math.abs(gap[0] - 0.95) > 1e-6 || gap.slice(1).some((g, i) => Math.abs(g - gap[i] - 0.17) > 1e-6)) bad.push(tag + ' 慢琶音间隔');
        if (A.events.some((e) => e.kind === 'note' && e.x > A.lastMelX + 1e-6 && e.n.voice && !['coda', 'wonder', 'mel'].includes(e.n.role) && !e.n.mute && !e.n.quiet)) bad.push(tag + ' 末音之后还有别的齿');
      } else {
        const rd = role('rundown'), S = M.S;
        const want = S.sec[S.form[0]].mel.filter((m) => m.u < (A.tailX * S.lapUnits) / STEPS - 1e-6).map((m) => m.midi + M.T);
        if (!A.runDown || role('coda').length || A.ritTo !== 0.3 || !Number.isInteger(A.endX) || A.endX <= laps * 32 || rd.map((e) => e.n.midi).join() !== want.join() || rd.some((e, i) => i && e.n.vel > rd[i - 1].n.vel + 1e-9) || A.events.some((e) => e.kind === 'note' && e.x >= laps * 32 - 1e-6 && e.n.voice && !['rundown', 'bass', 'mel'].includes(e.n.role))) bad.push(`${tag} 发条走完（尾巴 ${rd.length} 个音，终点 ${A.endX}）`);
      }
      if (A.events.some((e) => e.kind === 'bar' && e.lap >= laps)) bad.push(tag + ' 多出一圈');
    }
    check(!bad.length, `B 拧几圈唱几圈：6 首 × 1–4 圈，都有前奏；拧满 = 末音单独响约 1 秒后 4 个慢琶音（170 ms）、之后没有别的齿；没拧满 = 发条走完（下一句开头、越来越轻、停在整数拍位、没有慢琶音）${bad.length ? '：' + bad.slice(0, 6).join(' | ') : ''}`);
  }
  return out;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('melody-gates.mjs')) {
  const res = melodyGates();
  for (const [ok, msg] of res) console.log((ok ? '  通过 ' : '  不过 ') + msg);
  const nf = res.filter((x) => !x[0]).length;
  console.log(nf ? `\n${nf} 项不过` : '\n全部通过');
  process.exit(nf ? 1 : 0);
}
