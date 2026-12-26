#!/bin/bash
# usage: runwr.sh <test.py> [extra wrangler args...]
t=$1; shift
st=/tmp/wrs_$(basename $t .py); rm -rf $st
cd /home/claude/cricket-auction
NO_PROXY=127.0.0.1,localhost /tmp/wr/node_modules/.bin/wrangler dev --port 8787 --ip 127.0.0.1 --persist-to $st --var DEV_SHOW_CODE:true --var ORGANISER_EMAIL:${ORGANISER_EMAIL:-organiser@example.com} --var GOOGLE_CLIENT_ID:"" "$@" > /tmp/wr_$(basename $t .py).log 2>&1 &
for i in $(seq 1 40); do curl -s -o /dev/null http://127.0.0.1:8787/ && break; sleep 1; done
cd /home/claude/test
echo "=== $t"
NO_PROXY=127.0.0.1,localhost timeout 500 python3 $t 2>&1 | grep -v "agent-proxy\|connect_rejected\|If a host\|Allowed domains\|Use the Read tool" 
pkill -f "wrangler dev"; sleep 2
