// [p24·加载] 松鼠几何离线烘焙：烘焙文件必须和现算逐字节相同，且和当前源码同一版本（改了松鼠的代码 / N4D 资产没重烘 = 这里不过）。
//   重烘：node tools/squirrel-bake.mjs（构建时 vite 插件也会自动烘）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseN4D } from '../src/v2/companion/sculpt.js';
import { squirrelGeo, buildSquirrel, useSquirrelGeo } from '../src/v2/companion/squirrel.js';
import { encodeBake, decodeBake, diffBake } from '../src/v2/companion/bake.js';
import { bakeVersion, bakedVersion, BAKE_FILES } from '../tools/squirrel-bake.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const n4d = () => { const b = fs.readFileSync(path.join(ROOT, 'public/companion/squirrel-n4d.bin')); return parseN4D(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };

test('编码 → 解码：和现算逐字节相同（电脑款、手机款）', () => {
  const d = n4d();
  for (const low of [false, true]) {
    const g = squirrelGeo({ low, n4d: d });
    const back = decodeBake(encodeBake(g, { ver: 'x', low }));
    assert.equal(back.ver, 'x'); assert.equal(back.low, low);
    assert.deepEqual(diffBake(g, back.data), [], `low=${low}`);
  }
});

test('public/ 里的烘焙文件是当前源码烘的，且和现算逐字节相同', () => {
  const ver = bakeVersion(ROOT);
  const d = n4d();
  for (const [k, low] of [['hi', false], ['lo', true]]) {
    const f = path.join(ROOT, 'public', BAKE_FILES[k]);
    assert.ok(fs.existsSync(f), `缺 ${BAKE_FILES[k]}：跑 node tools/squirrel-bake.mjs`);
    assert.equal(bakedVersion(f), ver, `${BAKE_FILES[k]} 是旧版本烘的（源码 / N4D 资产改过）：跑 node tools/squirrel-bake.mjs`);
    const b = fs.readFileSync(f);
    const back = decodeBake(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    assert.deepEqual(diffBake(squirrelGeo({ low, n4d: d }), back.data), [], `${k} 和现算不同`);
  }
});

test('用烘焙数据建出来的松鼠和现算建的一样（几何、蒙皮后的顶点、撑点）', () => {
  const d = n4d(), mark = { baked: true };
  for (const low of [false, true]) {
    const live = buildSquirrel({ low, n4d: d });
    useSquirrelGeo(mark, low, decodeBake(encodeBake(squirrelGeo({ low, n4d: d }), { ver: 'x', low })).data);
    const baked = buildSquirrel({ low, n4d: mark });
    for (const n of ['body', 'head', 'limbs']) assert.deepEqual(diffBake(live.parts[n].geometry, baked.parts[n].geometry, n), [], `${n} low=${low}`);
    assert.deepEqual(diffBake(live.skin.probes, baked.skin.probes, 'probes'), []);
    assert.deepEqual(diffBake([live.eyes, live.ears, live.neck0, live.rig], [baked.eyes, baked.ears, baked.neck0, baked.rig], 'meta'), []);
  }
});
