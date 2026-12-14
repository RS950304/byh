#!/bin/sh
# [glass·p26] 接入后回归：npm test + p21-gift/regress.sh + check / recv / face / endwide × 电脑 / 手机，依次跑。日志在 p26-glass/regress/
cd "$(dirname "$0")/../../../.."
L=src/v2/shots/p26-glass/regress
echo "== npm test"; npm test > $L/npm_test.log 2>&1; echo "exit $?"; grep -E "^ℹ (pass|fail)" $L/npm_test.log
echo "== p21-gift/regress.sh"; sh src/v2/shots/p21-gift/regress.sh > $L/gift_regress.log 2>&1; echo "exit $?"
for s in p21-gift/check.mjs p21-camera/recv.mjs p21-camera/face.mjs p22-integrate/endwide.mjs; do
  for d in "" "--phone"; do
    n=$(echo "$s" | tr '/.' '__')${d:+_phone}
    echo "== $s $d"; node "src/v2/shots/$s" $d > "$L/$n.log" 2>&1; echo "exit $?"; tail -4 "$L/$n.log"
  done
done
echo ALLDONE
