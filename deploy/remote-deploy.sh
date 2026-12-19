#!/bin/bash
# Rebuilds and restarts the stream from the files in this checkout, then checks it came back.
# Run on the server (GitHub Actions calls it after copying the repo; you can also run it by hand):
#   bash deploy/remote-deploy.sh
# Keeps deploy/.env, deploy/data and deploy/media. Cuts the YouTube output for about 10-15 s;
# the stream then resumes by itself on the same broadcast if it was running.
set -euo pipefail
cd "$(dirname "$0")"

[ -f .env ] || { echo "deploy/.env is missing: set up the server first (docs/DEPLOY.md)"; exit 1; }
mkdir -p data media
PORT=$(grep -E '^DASHBOARD_PORT=' .env | tail -1 | cut -d= -f2 | tr -d '[:space:]"' || true)
PORT=${PORT:-15177}

# Camera tunnel: report (do not fail the deploy) when sshd is not set up for this checkout
if ! TUNNEL=$(bash ./stream-tunnel-setup.sh --check 2>&1); then
  echo "$TUNNEL"
  echo "::warning title=Camera tunnel not set up::$(echo "$TUNNEL" | head -1). Hall devices cannot connect. Fix once on the server: bash deploy/stream-tunnel-setup.sh"
fi

echo "== Building and restarting (dashboard port $PORT)"
nice -n 10 docker compose build taqat-stream
docker compose up -d
docker image prune -f >/dev/null || true

echo "== Waiting for the dashboard"
for i in $(seq 1 30); do
  STATUS=$(curl -fs "http://127.0.0.1:$PORT/api/status" || true)
  [ -n "$STATUS" ] && break
  sleep 3
done
[ -n "$STATUS" ] || { echo "FAILED: dashboard not answering on port $PORT"; docker compose logs --tail 40 taqat-stream; exit 1; }

# Was the stream meant to be on air? (the "start" button in the dashboard)
if echo "$STATUS" | grep -q '"want":true'; then
  echo "== Stream should be live: waiting for frames to reach YouTube"
  for i in $(seq 1 30); do
    H=$(curl -s "http://127.0.0.1:$PORT/healthz" || true)
    [ "$H" = "TAQAT_STREAM_OK" ] && { echo "OK: stream is live again"; exit 0; }
    sleep 3
  done
  echo "FAILED: stream did not come back: $H"
  docker compose logs --tail 40 taqat-stream
  exit 1
fi
echo "OK: deployed. The stream is stopped from the dashboard, so nothing is sent to YouTube."
