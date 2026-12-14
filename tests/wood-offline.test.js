// [p24·加载] 木 / 漆贴图离线出图：清单里的每一项，签名要和当前 lab/luxe.js 的着色器、颜色参数对得上，图要在，贴皮照片没换过。
//   对不上 = 运行时会退回现烘（画面对，但电脑上又多一根 5 秒的编译长杆）：重出 node tools/wood-bake.mjs（要开着开发服务 5210）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WOOD_OFFLINE } from '../lab/tex/wood-offline.js';
import { woodSig } from '../lab/luxe.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 16);

test('离线木纹贴图：签名和当前着色器 / 参数一致，图都在，贴皮照片没换', () => {
  for (const [key, e] of Object.entries(WOOD_OFFLINE)) {
    const [kind, tier] = key.split('|');
    assert.equal(woodSig(kind, e.layout, tier === 'lo'), e.sig, `${key}：着色器或参数改过，重出 node tools/wood-bake.mjs`);
    for (const k of ['map', 'mask']) assert.ok(fs.existsSync(path.join(ROOT, 'public/ui/pedestal/wood', e[k])), `${key} 缺 ${e[k]}`);
    if (kind === 'walnut') {
      assert.equal(sha(path.join(ROOT, `public/ui/pedestal/walnut_veneer_${tier === 'lo' ? 512 : '1k'}.webp`)), e.veneer, `${key}：贴皮照片换过，重出`);
      assert.equal(e.veneerAtBake, true, `${key}：出图时贴皮照片没到（烘的是程序瘤木）`);
    }
  }
});
