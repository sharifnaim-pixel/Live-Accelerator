# TAQAT live stream

24/7 YouTube stream: a server renders the TAQAT screen (viewer.html) in Chromium and sends it with ffmpeg; the hall camera arrives from OBS through an SSH tunnel. Remote guests join a Zoom/Meet call on the hall PC and reach the stream inside OBS's picture (nothing on the server).

- **Deploying to a new server:** follow the section "تعليمات لـ Claude" at the end of [docs/HANDOFF.md](docs/HANDOFF.md). Details in [docs/DEPLOY.md](docs/DEPLOY.md).
- **Branches:** work on `staging`. Push to `main` only when the user explicitly asks: a push to `main` deploys to the live server (GitHub Actions).
- **Secrets:** stream key, YouTube API key and dashboard password are entered by the user (dashboard or `deploy/caddy/set-password.sh`). Never commit `deploy/.env`, `deploy/data/`, `deploy/media/`, `streaming-pc/tunnel-config.cmd`.
- **Layout:** screen files at the root (`viewer.html`, `viewer.js`, `admin.html`, `server.js`); server in `deploy/` (Dockerfile, compose, `control/control.js` = API + stats, `control/auth.js` = login and sessions, `control/ui/` = login page and the one dashboard at `/admin`, `mediamtx.yml`, `caddy/`); hall PC in `streaming-pc/`. Root `admin.html` is only the simple editor of the local `node server.js`; the server's `/admin` is `control/ui/dashboard.html`.
- **Alerts:** `control/watchdog.js` decides, `control/push.js` sends to the owners' Flutter app (`monitor-app/`) through FCM; see [docs/MONITOR.md](docs/MONITOR.md). `deploy/external-monitor/` watches `/healthz` from another machine and can ring the app on its own (`WATCH_STREAM=1`). Tests: `node --test deploy/test/*.test.js` and `node deploy/test/e2e.js`. The Firebase service account is placed in `deploy/data/` by a person, never in git or in a chat.
- **Login:** our own page (`/login`), not Caddy basic_auth. Everything except `/healthz`, `/assets/*` and the login itself needs a session cookie; requests without `X-Forwarded-For` from a local/private address (the screen's Chromium, `curl localhost:15177` on the server) skip it.
- Mutating API calls need the header `X-Taqat: 1`. `node --check deploy/control/control.js` before committing it.
