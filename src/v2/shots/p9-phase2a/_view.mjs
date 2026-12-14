// 打印一个盒子编码：ASCII 网格 + 立件 + 求值（反应 / 奇观 / 差一点 / 桥）
import fs from 'node:fs';
import { decodeBox3, GRID, KINDS, symKind, symLevel, OUT } from '../../data/codec3.js';
import { evaluate } from '../../react/index.js';
export function view(code, label = '') {
  const d = decodeBox3(code);
  if (!d.ok) { console.log('decode fail', d.error); return; }
  const box = d.box, g = box.grid;
  const ch = { none: '.', grass: ',', snow: '*', water: '~', flower: 'f', path: '=', snowgrass: '+' };
  const lines = [];
  for (let j = 0; j < GRID; j++) { let s = ''; for (let i = 0; i < GRID; i++) { const v = g[j * GRID + i]; if (v === OUT) { s += ' '; continue; } const k = KINDS[symKind(v)], lv = symLevel(v); let c = ch[k]; if (lv === 1) c = c === ',' ? '^' : c.toUpperCase?.() === c ? '#' : c.toUpperCase(); if (lv === 2) c = c === '~' ? 'O' : 'o'; s += c; } lines.push(s); }
  const props = box.props.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq ?? Math.round(p.r / 0.03), yaw: p.yaw }));
  const r = evaluate({ grid: g, props });
  console.log(`== ${label} len=${code.length} props=${props.length} look=${JSON.stringify(box.look || null)} song=${JSON.stringify(box.song || null)} speed=${box.speed}`);
  console.log(lines.join('\n'));
  console.log(props.map((p) => `${p.id}:${p.kind}@${p.step}/${p.rq}`).join(' '));
  console.log('R', r.reactions.map((x) => x.key).join(' '), '| W', r.wonders.map((x) => x.key + (x.variant ? '/' + x.variant : '')).join(' '), '| B', (r.bridges || []).map((x) => x.key + ':' + (x.type || x.kind || '')).join(' '));
  console.log('near', r.near.map((n) => `${n.key}:${n.kind}${n.missing ? '/' + n.missing : ''}`).join(' '));
  return { box, r };
}
if (process.argv[2] && !process.argv[2].startsWith("--")) view(fs.existsSync(process.argv[2]) ? fs.readFileSync(process.argv[2], 'utf8').trim() : process.argv[2], process.argv[2]);
