#!/bin/sh
# 把当前的 lab/terrain.js、lab/water.js、src/v2/data/grid.js 复制成 new/（导入改成绝对路径），给 ground-det.mjs --variant new 用
cd "$(dirname "$0")/../../../.."
O=src/v2/shots/m2-B/new; mkdir -p $O
sed -e "s#from './util.js'#from '/lab/util.js'#; s#from './stone.js'#from '/lab/stone.js'#; s#from './water.js'#from '/$O/water.js'#" lab/terrain.js > $O/terrain.js
sed -e "s#from './util.js'#from '/lab/util.js'#; s#from './stone.js'#from '/lab/stone.js'#; s#from './shade.js'#from '/lab/shade.js'#" lab/water.js > $O/water.js
sed -e "s#from '../../../lab/terrain.js'#from '/lab/terrain.js'#; s#from '../../../lab/util.js'#from '/lab/util.js'#; s#from './codec3.js'#from '/src/v2/data/codec3.js'#" src/v2/data/grid.js > $O/grid.js
# new-off/：同一份新代码，但 setDerived / setWave / setReflections / setSprings 不做事（= 新功能全关），
# 用来证明 v2（G、C1 已经接上这些接口）在功能关着时也与原版逐像素相同
O2=src/v2/shots/m2-B/new-off; mkdir -p $O2
cat > $O2/terrain.js <<'JS'
export * from '/src/v2/shots/m2-B/new/terrain.js';
import { Terrain as T0 } from '/src/v2/shots/m2-B/new/terrain.js';
export class Terrain extends T0 { setDerived() { return false; } setWave() {} setReflections() {} setSprings() {} }
JS
echo "export * from '/src/v2/shots/m2-B/new/water.js';" > $O2/water.js
echo "export * from '/src/v2/shots/m2-B/new/grid.js';" > $O2/grid.js
