// [resize·r12] p6-resize 走查的公用件（沿用 p3-ritual：真页面、完整后期链）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const shot = (page, name, clip) => page.screenshot({ path: path.join(HERE, name), type: 'jpeg', quality: 90, ...(clip ? { clip } : {}) });
export const writeJSON = (name, o) => fs.writeFileSync(path.join(HERE, name), JSON.stringify(o, null, 2));
