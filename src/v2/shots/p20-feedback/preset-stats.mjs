// [fb·12-08 五条] 五个现成盒的地面构成 / 立件构成 / 外观（看「主题之间差多少」）
import { PRESETS } from '../../data/presets.js';
import { decodeBox3, KINDS, LEVELS, symKind, symLevel, OUT } from '../../data/codec3.js';
import { LOOK_STYLES, LOOK_BGS } from '../../contract.js';
for (const P of PRESETS) {
  const b = decodeBox3(P.code).box, cnt = {}, lv = {}; let n = 0;
  for (const s of b.grid) { if (s === OUT || s > 20) continue; n++; const k = KINDS[symKind(s)]; cnt[k] = (cnt[k] || 0) + 1; const l = LEVELS[symLevel(s)]; lv[l] = (lv[l] || 0) + 1; }
  const pk = {}; for (const p of b.props) pk[p.kind] = (pk[p.kind] || 0) + 1;
  const pct = (o) => Object.entries(o).sort((a, c) => c[1] - a[1]).map(([k, v]) => `${k} ${Math.round(v / n * 100)}%`).join(' / ');
  console.log(P.id, P.name, '| 地面', pct(cnt), '| 高度', pct(lv), '| 立件', JSON.stringify(pk), '| 外观', LOOK_STYLES[b.look.style], LOOK_BGS[b.look.bg], '| 歌', b.song, '| 调过大小', b.props.filter((p) => p.size).length);
}
