#!/bin/sh
# [gift] 回归：四个走查脚本 × 电脑 / 手机，依次跑（不并行，免得抢显卡让计时类检查失真）。日志在 regress/
cd "$(dirname "$0")/../../../.."
for s in p9-phase2b/walk.mjs p18-guard/shots.mjs p19-edit/walk.mjs p20-feedback/f1-check.mjs; do
  for d in "" "--phone"; do
    n=$(echo "$s" | tr '/.' '__')${d:+_phone}
    echo "== $s $d" ; node "src/v2/shots/$s" $d > "src/v2/shots/p21-gift/regress/$n.log" 2>&1; echo "exit $?"; tail -3 "src/v2/shots/p21-gift/regress/$n.log"
  done
done
echo ALLDONE
