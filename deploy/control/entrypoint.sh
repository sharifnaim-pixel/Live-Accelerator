#!/bin/bash
set -e
mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"
[ -f /app/data/data.json ] || cp /app/control/seed-data.json /app/data/data.json

# The virtual screen (Xvfb :99) is started and watched by control.js

# Virtual sound card: Chromium plays into "stream", ffmpeg records "stream.monitor"
pulseaudio --start --exit-idle-time=-1 --disallow-exit --log-target=stderr
pactl load-module module-null-sink sink_name=stream sink_properties=device.description=stream >/dev/null
pactl set-default-sink stream

exec node /app/control/control.js
