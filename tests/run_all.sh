#!/bin/bash
# usage: run_all.sh <label> [screen-filter]  — runs every viewport in parallel
cd "$(dirname "$0")"
i=0
for v in 320x640 =360x780 360x780-t125 360x780-t150 288x624 390x844 430x932 844x390 820x1180 1280x900 1920x1080; do
  i=$((i+1)); RSP_PORT=$((8100+i)) python3 responsive.py "$1" "$v" "$2" > /tmp/rsp/log-$1-$i.txt 2>&1 &
done
wait
cat /tmp/rsp/log-$1-*.txt | grep -v pageerror
