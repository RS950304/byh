# 模型解读转发服务（server/wish）

八音盒人格卡上那段「个性化解读」由这里转给模型写。页面只发枚举和整数（`persona/classify.js` 的 `modelInput()`），
服务端按同一张细节表（`src/v2/persona/details.js`）还原句子、拼提示词、调 OpenAI 兼容的 `/chat/completions`、校验输出。
**密钥只在这台机器上**：不进页面代码、不回给页面、不打日志。转发服务挂了或模型不合格，页面照样出卡（离线解读）。

> 现在只在本机跑过。部署到你的服务器需要你单独点头（协调人裁定 R14），下面是到时照做的步骤，**还没有部署**。

## 本地

```
npm run wish          # 起转发服务：127.0.0.1:5290（WISH_PORT 可改）
npm run dev           # Vite 开发服务器把 /api 转到 5290（vite.config.js 的 server.proxy）
npm run wish:test     # 自测（假上游，不花钱）；node server/wish/test.mjs --live 再用真接口问 3 只盒子
```

## 环境变量

从进程环境读；没有就读 `.env.local`（默认是仓库根目录的那份，`WISH_ENV_FILE` 可指定别的路径）。变量名**不能**以 `VITE_` 开头（否则 Vite 会打进网页）。

| 变量 | 必填 | 默认 | 说明 |
|---|---|---|---|
| `DSV_BASE_URL` | 是 | — | OpenAI 兼容接口的根，如 `https://…/v1`（服务端拼 `/chat/completions`） |
| `DSV_MODEL` | 是 | — | 模型名 |
| `DSV_API_KEY` | 是 | — | 密钥，只放进发往上游的 `Authorization` 头 |
| `WISH_PORT` / `WISH_HOST` | | `5290` / `127.0.0.1` | 只听本机，由 nginx 转进来 |
| `WISH_TIMEOUT_MS` | | `6000` | 每次问模型的上限（页面那边最多等 8 秒） |
| `WISH_RETRY_BEFORE_MS` | | `3000` | 输出没过校验、且还没用掉这么久，才再问一次（超时不重试） |
| `WISH_RATE_HOUR` / `WISH_RATE_DAY` | | `10` / `60` | 每个 IP 每小时 / 每天最多真去问几次模型（缓存命中不算） |
| `WISH_GLOBAL_DAY` | | `5000` | 全站每天上限（钱的保险丝） |
| `WISH_CACHE_MAX` | | `5000` | 内存缓存条数（同一只盒子 = 同一份输入 = 同一段话） |

## 接口

`POST /api/wish`，`Content-Type: application/json`，正文 ≤ 2 KB：

```json
{"v":1,"code":"WFGIK","lean":[2,0,2,2,1],"details":["hearth","doze","lamps","kept","melt","gentle"],"n":18,
 "count":{"tree":4,"stone":1,"lamp":6,"snowman":3,"gift":1,"star":0,"lily":0,"guest":1,"lights":0,"bird":0},
 "longestRest":3,"wonders":[],"variants":[],"near":["festive"],"mode":"either","register":"mid"}
```

| 状态 | 正文 | 页面怎么做 |
|---|---|---|
| 200 | `{ ok: true, reading, blessing, cached }` | 淡入替换离线解读，存本机 |
| 200 | `{ ok: false, fallback: true, reason }`（`timeout` / `network` / `upstream 5xx` / `check` / `off`） | 保持离线解读 |
| 400 / 413 / 415 | `{ ok: false, fallback: true, reason: 'input' }` | 同上 |
| 429 | `{ ok: false, fallback: true, reason: 'rate' }` | 同上 |

`GET /api/wish/health` → `{ ok: true, ready }`（`ready` = 三个变量都配了）。

输入校验：键必须正好这 12 个；`code` 是 32 型之一；细节编号必须在表里且和型不矛盾；件数 0–36 且各种之和等于 `n`；枚举只认表里的。
输出校验（不过就重试一次，再不过回退）：JSON 两段；合计 70–170 个汉字；reading 2–3 句、blessing 1 句；无数字、Markdown、表情、联系方式；
无诊断 / 标签词和盒子里看不出来的事（健康、感情、家庭、工作、宗教、性别）；blessing 里有「圣诞」和「新年 / 新的一年 / 来年」；
至少引到两条细节；不出现盒子里件数为 0 的东西（型名、本质、基调里本来就有的字除外）。

日志：每个请求一行 JSON（时间、输入哈希前 12 位、耗时、结果、原因），不记 IP、不记输入输出内容、不记密钥。

### 模型参数（12-02 实测）

带这份系统提示词时，`deepseek-v4.1-flash` 默认先推理 700–1400 个 token（4–6 秒；`max_tokens: 800` 时正文常被截成空）。
`thinking: {type: 'disabled'}` 无效（仍推理约 400），`reasoning_effort: 'low'` 无效；**`chat_template_kwargs: {thinking: false, enable_thinking: false}` 有效**：推理 0 个 token，0.4–0.9 秒。
服务端已带上这个开关，`max_tokens` 仍给 800 兜底。换模型或换上游时先跑 `node server/wish/test.mjs --live` 看延迟和合格率。

## 部署（待你点头后再做）

需要的文件（保持相对路径）：`server/wish/`、`src/v2/persona/details.js`、`src/v2/persona/types.json`。Node ≥ 18（用内置 `fetch`），没有 npm 依赖。

```
/srv/musicbox-wish/
  server/wish/{server.mjs,prompt.js}
  src/v2/persona/{details.js,types.json}
/etc/musicbox-wish.env          # DSV_BASE_URL=… DSV_MODEL=… DSV_API_KEY=…   （chmod 600，属主 root）
```

### systemd：`/etc/systemd/system/musicbox-wish.service`

```ini
[Unit]
Description=musicbox persona wish relay
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/srv/musicbox-wish
ExecStart=/usr/bin/node server/wish/server.mjs
EnvironmentFile=/etc/musicbox-wish.env
Environment=WISH_ENV_FILE=/nonexistent
Environment=WISH_PORT=5290
Environment=WISH_HOST=127.0.0.1
DynamicUser=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
```

```
sudo systemctl daemon-reload && sudo systemctl enable --now musicbox-wish
curl -s http://127.0.0.1:5290/api/wish/health      # {"ok":true,"ready":true}
journalctl -u musicbox-wish -f                     # 日志里没有 IP、没有内容、没有密钥
```

### nginx（放进站点的 `server { … }`）

页面默认请求同源的 `/api/wish`。站点挂在子路径（如 `/box/`）时，`/api/wish` 仍在根上；要换地址就构建时设 `VITE_WISH_URL`（只是地址，不是密钥）。

```nginx
location = /api/wish {
    limit_except POST { deny all; }
    client_max_body_size 4k;
    proxy_pass http://127.0.0.1:5290;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;     # 转发服务只在请求来自本机时才信这个头，用来按 IP 限流
    proxy_set_header Connection "";
    proxy_connect_timeout 2s;
    proxy_read_timeout 15s;                       # 服务端最多 6 s × 2 次
    access_log off;                               # 不在 nginx 侧留 IP + 路径（可按需打开）
}
location = /api/wish/health { proxy_pass http://127.0.0.1:5290; access_log off; }
```

上线后检查：`curl -s -XPOST https://你的域名/api/wish -H 'content-type: application/json' -d '{}'` 应回 400；构建产物里搜不到密钥（`grep -r "<密钥前几位>" dist/` 无结果）。
