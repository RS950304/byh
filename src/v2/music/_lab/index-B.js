// 【试验】候选 B 的入口：先定音色参数，再原样导出 _lab/index.js。渲染：node src/v2/music/render-demo.mjs out.wav --song 1 --music /src/v2/music/_lab/index-B.js
import { setProfile } from './comb.js';
setProfile('B');
export * from './index.js';
