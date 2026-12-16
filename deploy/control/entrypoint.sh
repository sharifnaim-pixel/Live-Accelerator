#!/bin/bash
set -e
mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"
[ -f /app/data/data.json ] || cp /app/control/seed-data.json /app/data/data.json

# Virtual 1920x1080 screen
rm -f /tmp/.X99-lock
Xvfb :99 -screen 0 1920x1080x24 -nolisten tcp -ac &
for i in $(seq 1 50); do [ -e /tmp/.X11-unix/X99 ] && break; sleep 0.1; done

# Virtual sound card: Chromium plays into "stream", ffmpeg records "stream.monitor"
pulseaudio --start --exit-idle-time=-1 --disallow-exit --log-target=stderr
pactl load-module module-null-sink sink_name=stream sink_properties=device.description=stream >/dev/null
pactl set-default-sink stream

exec node /app/control/control.js
