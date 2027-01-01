#!/bin/bash
# Switches the phone on, and if it was on, off first - as if its battery was taken out. What was on it stays.
# phone.sh uses it, and restart() in phone.mjs.
cd /tmp
if P=$(cat phone.pid 2>/dev/null); then
  kill "$P" 2>/dev/null
  for i in $(seq 1 20); do kill -0 "$P" 2>/dev/null || break; sleep 1; done
  kill -9 "$P" 2>/dev/null
fi
[ "${1:-}" = off ] && { rm -f phone.pid; exit 0; }
emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -camera-back none -memory 3072 ${ACCEL:-} > emulator.log 2>&1 &
echo $! > phone.pid
