#!/usr/bin/env bash
# [scene·r2] 回归：电脑 + 手机各跑一遍四个走查（需要 dev 服务 5210）。输出每个脚本最后的统计行 → docs/第二批/场景/regress.txt
#   bash src/v2/shots/p21-scene/regress.sh
cd "$(dirname "$0")/../../../.." || exit 1
OUT=docs/第二批/场景/regress.txt
: > "$OUT"
for s in src/v2/shots/p9-phase2b/walk.mjs src/v2/shots/p18-guard/shots.mjs src/v2/shots/p19-edit/walk.mjs src/v2/shots/p20-feedback/f1-check.mjs; do
  for d in "" "--phone"; do
    echo "== $s ${d:---desk}" >> "$OUT"
    node "$s" $d 2>&1 | grep -v "^    at" | grep -E "FAIL|checks|fail|programs|Error|NOT READY" | tail -12 >> "$OUT"
  done
done
echo "== end" >> "$OUT"
