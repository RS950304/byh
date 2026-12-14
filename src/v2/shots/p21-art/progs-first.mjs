// 只量首帧着色器程序数（ready 时），连开 N 次。node src/v2/shots/p21-art/progs-first.mjs [--phone] [N]
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const phone = process.argv.includes('--phone'), N = +(process.argv.find((a) => /^\d+$/.test(a)) || 3);
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const b = await launch(W, H); const out = [];
for (let i = 0; i < N; i++) { const { page } = await open(b, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H }); out.push(await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length)); await sleep(1500); out.push(await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length)); await page.close(); }
await b.close(); console.log(phone ? 'phone' : 'desk', 'ready / +1.5s:', JSON.stringify(out));
