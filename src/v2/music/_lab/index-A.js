// 【试验】候选 A 的入口：先定音色参数，再原样导出 _lab/index.js。渲染：node src/v2/music/render-demo.mjs out.wav --song 1 --music /src/v2/music/_lab/index-A.js
import { setProfile } from './comb.js';
setProfile('A');
export * from './index.js';
