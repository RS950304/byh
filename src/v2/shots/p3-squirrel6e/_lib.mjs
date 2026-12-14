// [sq4·2] p3-squirrel6e 走查的公用件（沿用 p3-squirrel3：真页面、岛上的光、完整后期链）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export { launch, open, frames, sleep, BASE, closeCam, rimCam, stopFollow } from '../p3-squirrel3/_lib.mjs';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const shot = (page, name, clip) => page.screenshot({ path: path.join(HERE, name), type: name.endsWith('.png') ? 'png' : 'jpeg', ...(name.endsWith('.png') ? {} : { quality: 92 }), ...(clip ? { clip } : {}) });
export const writeJSON = (name, o) => fs.writeFileSync(path.join(HERE, name), JSON.stringify(o, null, 1));
