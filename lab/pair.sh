#!/bin/sh
# 并排对比：lab/pair.sh <轮次目录>   左=参考 右=本样板
D=$1
for p in "wide dusk_69s" "stream grass_tree_45s" "cliff rim_flowers_60s"; do
  set -- $p
  [ -f "$D/$1.jpg" ] || continue
  ffmpeg -v error -y -i refs/crops/$2.jpg -i "$D/$1.jpg" -filter_complex "[0]scale=1280:720[a];[1]scale=1280:720[b];[a][b]hstack" -q:v 3 "$D/pair_$1.jpg"
done
