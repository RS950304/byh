// [p23·加载·Fable] 复测用静态服务：listen backlog 511（并行请求多也不拒连），可选 gzip（GitHub Pages 线上是 gzip）。
//   node src/v2/shots/p23-load-fable/serve.mjs <目录> [--port 5347] [--gzip] [--maxage 600]
// 用完请停掉（taskkill 或 Ctrl+C）。只读文件，不写任何东西。
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import crypto from 'node:crypto';
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const root = path.resolve(args[0] || '.'), port = +opt('port', 5347), GZ = args.includes('--gzip'), maxAge = +opt('maxage', 600);
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', map: 'application/json', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', bin: 'application/octet-stream', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', woff2: 'font/woff2', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8' };
const cache = new Map();   // 路径 → { raw, gz, etag }
function load(file) {
  const st = fs.statSync(file); const key = file + ':' + st.mtimeMs;
  if (cache.has(key)) return cache.get(key);
  const raw = fs.readFileSync(file), ext = path.extname(file).slice(1).toLowerCase();
  const e = { raw, ext, etag: '"' + crypto.createHash('md5').update(raw).digest('hex').slice(0, 16) + '"', gz: /^(html|js|mjs|css|json|svg|txt|bin)$/.test(ext) ? zlib.gzipSync(raw, { level: 6 }) : null };
  cache.set(key, e); return e;
}
const srv = http.createServer((req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('404'); return; }
    const e = load(file);
    const h = { 'Content-Type': TYPES[e.ext] || 'application/octet-stream', 'Cache-Control': `max-age=${maxAge}`, ETag: e.etag, 'Access-Control-Allow-Origin': '*', Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === e.etag) { res.writeHead(304, h); res.end(); return; }
    const gz = GZ && e.gz && /gzip/.test(req.headers['accept-encoding'] || '');
    if (gz) h['Content-Encoding'] = 'gzip';
    const body = gz ? e.gz : e.raw; h['Content-Length'] = body.length;
    res.writeHead(200, h); res.end(body);
  } catch (err) { res.writeHead(500); res.end(String(err)); }
});
srv.listen(port, '127.0.0.1', 511, () => console.log(`serving ${root} at http://127.0.0.1:${port}/ gzip=${GZ}`));
