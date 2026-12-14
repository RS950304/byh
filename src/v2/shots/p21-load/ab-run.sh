#!/bin/sh
# [p21·加载] A/B 交替实测：同一时段里 before / after 轮流各跑一次，重复 N 轮（机器上还有别的车道在跑浏览器，交替才公平）。
#   [ABDIR=ab2] sh src/v2/shots/p21-load/ab-run.sh <desk|phone> <make|recv> [N=3]    结果：src/v2/shots/p21-load/$ABDIR/<before|after>_<dev>_<mode>_<i>.json
cd "$(dirname "$0")/../../../.." || exit 1
DEV=$1; MODE=$2; N=${3:-3}
FLAGS=""; [ "$DEV" = phone ] && FLAGS="--phone"; [ "$MODE" = recv ] && FLAGS="$FLAGS --recv"
AB=${ABDIR:-ab}; mkdir -p src/v2/shots/p21-load/$AB
i=1
while [ $i -le $N ]; do
  for V in ${VARIANTS:-before after}; do
    timeout 280 node src/v2/shots/p21-load/load-probe.mjs $FLAGS --runs 1 --tag "${V}_${DEV}_${MODE}" \
      --base "http://127.0.0.1:${PORT:-5321}/musicbox/dist-p21ab/$V/v2.html" --out "src/v2/shots/p21-load/$AB/${V}_${DEV}_${MODE}_$i.json" 2>&1 | grep "run 0" | cut -c1-260
  done
  i=$((i+1))
done
