# TAQAT live stream

24/7 YouTube stream: a server renders the TAQAT screen (viewer.html) in Chromium and sends it with ffmpeg; the hall camera arrives from OBS through an SSH tunnel; remote guests join over WebRTC.

- **Deploying to a new server:** follow the section "تعليمات لـ Claude" at the end of [docs/HANDOFF.md](docs/HANDOFF.md). Details in [docs/DEPLOY.md](docs/DEPLOY.md).
- **Branches:** work on `staging`. Push to `main` only when the user explicitly asks: a push to `main` deploys to the live server (GitHub Actions).
- **Secrets:** stream key, YouTube API key and dashboard password are entered by the user (dashboard or `deploy/caddy/set-password.sh`). Never commit `deploy/.env`, `deploy/data/`, `deploy/media/`, `streaming-pc/tunnel-config.cmd`.
- **Layout:** screen files at the root (`viewer.html`, `viewer.js`, `admin.html`, `server.js`); server in `deploy/` (Dockerfile, compose, `control/control.js` = dashboard + API, `mediamtx.yml`, `caddy/`); hall PC in `streaming-pc/`.
- Mutating API calls need the header `X-Taqat: 1`. `node --check deploy/control/control.js` before committing it.
