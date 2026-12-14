#!/bin/sh
# [p21·加载] 改前 / 改后的逐秒画面（0.5 / 1 / 2 / 3 / 5 / 8 / 10 / 15 / 20 / 25 / 30 / 35 / 40 秒），拼成对照图放进文档。
#   sh src/v2/shots/p21-load/shoot.sh        需要 ab-build.mjs 打好的 dist-p21ab 和 5322 端口上的静态服务
cd "$(dirname "$0")/../../../.." || exit 1
D=${SHOTDIR:-src/v2/shots/p21-load/shots}; OUT="${SHOTOUT:-docs/第二批/加载/截图}"; mkdir -p $D "$OUT"
for DEV in desk phone; do for MODE in make recv; do
  F=""; [ "$DEV" = phone ] && F="--phone"; [ "$MODE" = recv ] && F="$F --recv"
  for V in before after; do
    timeout 280 node src/v2/shots/p21-load/load-probe.mjs $F --runs 0 --shots $D --tag "${V}_${DEV}_${MODE}" --base "http://127.0.0.1:${PORT:-5322}/musicbox/dist-p21ab/$V/v2.html" 2>&1 | grep shots | cut -c1-120
  done
  W=240; [ "$DEV" = phone ] && W=150
  python -I src/v2/shots/p21-load/sheet.py $D "before_${DEV}_${MODE}" "after_${DEV}_${MODE}" "$OUT/${DEV}_${MODE}.jpg" $W
done; done
