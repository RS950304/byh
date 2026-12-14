// 八音盒人格 · 模型解读转发服务（不依赖任何框架）。
//   POST /api/wish   body = persona/classify.js modelInput() 的 JSON（只有枚举和整数）
//     200 { ok: true, line, blessing, cached }        模型写的、过了校验
//     200 { ok: false, fallback: true, reason }          模型超时 / 出错 / 两次都没过校验 → 页面用离线解读
//     400 { ok: false, fallback: true, reason: 'input' } 输入不合法（多键、越界、不认识的枚举、细节和型矛盾）
//     429 { ok: false, fallback: true, reason: 'rate' }  这个 IP 问得太多（只算真去问模型的，缓存命中不算）
//   GET  /api/wish/health → { ok: true }
//
// 密钥只从环境变量 / .env.local 读，只放进发往上游的 Authorization 头：不打日志、不回给页面、不进页面代码。
// 日志一行一个 JSON：时间、输入哈希前 12 位、耗时、结果、原因。不记 IP、不记输入和输出的内容。
// 部署见同目录 README.md。本地：npm run wish（Vite 开发服务器把 /api 转到这里）。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SYSTEM_PROMPT, validateInput, buildUserMessage, checkOutput } from './prompt.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** .env.local（KEY=VALUE，# 注释）；进程环境变量优先（systemd 的 EnvironmentFile 直接给） */
function loadEnv(file) {
  const out = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !line.trim().startsWith('#')) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch (e) { /* 没有文件：全靠环境变量 */ }
  return out;
}

export function createWishServer(over = {}) {
  const file = over.envFile || process.env.WISH_ENV_FILE || path.resolve(HERE, '../../.env.local');
  const fileEnv = loadEnv(file);
  const env = (k, d) => (over[k] ?? process.env[k] ?? fileEnv[k] ?? d);
  const cfg = {
    base: String(env('DSV_BASE_URL', '')).replace(/\/+$/, ''),
    model: env('DSV_MODEL', ''),
    timeoutMs: +env('WISH_TIMEOUT_MS', 6000),          // 每次问模型的上限（页面那边等 8 秒）
    retryBeforeMs: +env('WISH_RETRY_BEFORE_MS', 3000), // 第一次没过校验、而且还没用掉这么久，才再问一次
    perHour: +env('WISH_RATE_HOUR', 10),               // 每个 IP 每小时、每天最多真去问几次模型
    perDay: +env('WISH_RATE_DAY', 60),
    globalDay: +env('WISH_GLOBAL_DAY', 5000),          // 全站每天上限（钱的保险丝）
    cacheMax: +env('WISH_CACHE_MAX', 5000),
    log: over.log || ((o) => process.stdout.write(JSON.stringify(o) + '\n')),
  };
  const KEY = env('DSV_API_KEY', '');                  // 只在 callModel 里用
  const ready = !!(cfg.base && cfg.model && KEY);

  // —— 缓存（输入哈希 → 合格的解读；同一只盒子再问直接回，读到的也是同一段话）、同一输入并发合并 ——
  const cache = new Map(), inflight = new Map();
  const remember = (h, v) => { cache.set(h, v); if (cache.size > cfg.cacheMax) cache.delete(cache.keys().next().value); };

  // —— 限流：每 IP 滑动窗口（小时 / 天），只算真去问模型的请求 ——
  const hits = new Map();
  let dayKey = '', dayCount = 0;
  function allow(ip, now) {
    const dk = new Date(now).toISOString().slice(0, 10);
    if (dk !== dayKey) { dayKey = dk; dayCount = 0; }
    if (dayCount >= cfg.globalDay) return false;
    const a = (hits.get(ip) || []).filter((t) => now - t < 86400000);
    if (a.length >= cfg.perDay || a.filter((t) => now - t < 3600000).length >= cfg.perHour) { hits.set(ip, a); return false; }
    a.push(now); hits.set(ip, a); dayCount++;
    return true;
  }
  const sweep = setInterval(() => { const now = Date.now(); for (const [ip, a] of hits) if (!a.some((t) => now - t < 86400000)) hits.delete(ip); }, 600000);
  sweep.unref();

  async function callModel(user, budgetMs) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), budgetMs);
    try {
      const r = await fetch(`${cfg.base}/chat/completions`, {
        method: 'POST', signal: ac.signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
        body: JSON.stringify({
          model: cfg.model, stream: false, temperature: 0.8,
          // 关掉推理：带上这份系统提示词时，模型默认先推理 700–1400 个 token（4–6 秒，max_tokens 800 时正文常被截成空）；
          // thinking:{type:'disabled'} 无效，chat_template_kwargs 有效（12-02 实测：推理 0 个 token，0.6–0.9 秒）。
          chat_template_kwargs: { thinking: false, enable_thinking: false },
          max_tokens: 800,                             // 万一上游不认上面这个开关又开始推理：正文约 200 token，留够余量
          response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: user }],
        }),
      });
      if (!r.ok) { await r.text().catch(() => ''); return { err: `upstream ${r.status}` }; }   // 上游的错误正文不往外传
      const j = await r.json();
      const c = j && j.choices && j.choices[0];
      return { content: c && c.message ? c.message.content : '', finish: c && c.finish_reason };
    } catch (e) {
      return { err: e && e.name === 'AbortError' ? 'timeout' : 'network' };
    } finally { clearTimeout(timer); }
  }

  /** 问模型（最多两次），返回 { ok, line, blessing } | { ok: false, reason } */
  async function wish(inp) {
    const t0 = Date.now(), user = buildUserMessage(inp);
    let last = 'invalid', attempts = 0;
    while (attempts < 2) {
      attempts++;
      const r = await callModel(user, cfg.timeoutMs);
      if (r.err) { last = r.err; if (r.err === 'timeout') break; }
      else { const c = checkOutput(r.content, inp); if (c.ok) return { ok: true, line: c.line, blessing: c.blessing, attempts }; last = `check:${c.why}`; }
      if (Date.now() - t0 > cfg.retryBeforeMs) break;
    }
    return { ok: false, reason: last, attempts };
  }

  function send(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-length': Buffer.byteLength(body) });
    res.end(body);
  }
  /** 客户端 IP：只在请求来自本机（nginx / Vite 代理）时才信 X-Real-IP / X-Forwarded-For */
  function ipOf(req) {
    const peer = req.socket.remoteAddress || '';
    const local = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
    const fwd = local && (req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim());
    return fwd || peer;
  }

  const server = http.createServer((req, res) => {
    const url = (req.url || '').split('?')[0];
    if (url === '/api/wish/health' && req.method === 'GET') return send(res, 200, { ok: true, ready });
    if (url !== '/api/wish') return send(res, 404, { ok: false });
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { ok: false, fallback: true, reason: 'input' });
    const t0 = Date.now();
    let size = 0, chunks = [], aborted = false;
    req.on('data', (c) => { size += c.length; if (size > 2048) { aborted = true; send(res, 413, { ok: false, fallback: true, reason: 'input' }); req.destroy(); } else chunks.push(c); });
    req.on('end', async () => {
      if (aborted) return;
      let x = null;
      try { x = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { /* 下面拒 */ }
      const v = validateInput(x);
      if (!v.ok) { cfg.log({ t: new Date().toISOString(), result: 'invalid', why: v.error, ms: Date.now() - t0 }); return send(res, 400, { ok: false, fallback: true, reason: 'input' }); }
      const canon = JSON.stringify(v.input);
      const h = crypto.createHash('sha256').update(canon).digest('hex');
      const log = (o) => cfg.log({ t: new Date().toISOString(), h: h.slice(0, 12), ms: Date.now() - t0, ...o });
      const hit = cache.get(h);
      if (hit) { log({ result: 'cache' }); return send(res, 200, { ok: true, line: hit.line, blessing: hit.blessing, cached: true }); }
      if (!ready) { log({ result: 'fallback', why: 'not configured' }); return send(res, 200, { ok: false, fallback: true, reason: 'off' }); }
      let p = inflight.get(h);
      if (!p) {
        if (!allow(ipOf(req), Date.now())) { log({ result: 'rate' }); return send(res, 429, { ok: false, fallback: true, reason: 'rate' }); }
        p = wish(v.input).finally(() => inflight.delete(h));
        inflight.set(h, p);
      }
      const r = await p;
      if (r.ok) { remember(h, { line: r.line, blessing: r.blessing }); log({ result: 'ok', attempts: r.attempts }); return send(res, 200, { ok: true, line: r.line, blessing: r.blessing, cached: false }); }
      log({ result: 'fallback', why: r.reason, attempts: r.attempts });
      return send(res, 200, { ok: false, fallback: true, reason: r.reason.startsWith('check') ? 'check' : r.reason });
    });
  });
  server.on('close', () => clearInterval(sweep));
  return { server, cfg: { ...cfg, ready } };
}

// 直接运行：node server/wish/server.mjs
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +(process.env.WISH_PORT || 5290), host = process.env.WISH_HOST || '127.0.0.1';
  const { server, cfg } = createWishServer();
  server.listen(port, host, () => {
    let upstream = '(none)';
    try { upstream = cfg.base ? new URL(cfg.base).host : '(none)'; } catch (e) { /* */ }
    process.stdout.write(JSON.stringify({ t: new Date().toISOString(), start: `http://${host}:${port}/api/wish`, upstream, model: cfg.model || '(none)', ready: cfg.ready, rate: [cfg.perHour, cfg.perDay] }) + '\n');
  });
}
