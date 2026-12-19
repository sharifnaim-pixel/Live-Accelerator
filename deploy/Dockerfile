# TAQAT 24/7 stream: Chromium shows the TAQAT screen on a virtual display, ffmpeg sends it to YouTube.
# Build context is the repo root (see docker-compose.yml), so the screen files come straight from the repo.
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium xvfb pulseaudio pulseaudio-utils ffmpeg \
      fonts-noto-core fonts-noto-color-emoji fonts-dejavu-core \
      tzdata ca-certificates procps \
 && rm -rf /var/lib/apt/lists/*

# No translate bar, no password/notification popups on the broadcast screen
RUN mkdir -p /etc/chromium/policies/managed && echo '{"TranslateEnabled":false,"PasswordManagerEnabled":false,"DefaultNotificationsSetting":2,"AutoplayAllowed":true}' > /etc/chromium/policies/managed/taqat.json

# Prefer Noto (clean Arabic) over DejaVu for the page's sans-serif / Segoe UI / Tahoma fonts
RUN printf '%s\n' '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>' \
  '<alias binding="same"><family>sans-serif</family><prefer><family>Noto Sans</family><family>Noto Sans Arabic UI</family><family>Noto Sans Arabic</family><family>Noto Color Emoji</family></prefer></alias>' \
  '<alias binding="same"><family>Segoe UI</family><prefer><family>Noto Sans</family><family>Noto Sans Arabic UI</family></prefer></alias>' \
  '<alias binding="same"><family>Tahoma</family><prefer><family>Noto Sans</family><family>Noto Sans Arabic UI</family></prefer></alias>' \
  '</fontconfig>' > /etc/fonts/local.conf && fc-cache -f >/dev/null

# Same uid as the host user that owns deploy/data and deploy/media, so they stay writable
ARG UID=1000
RUN (getent passwd ${UID} >/dev/null && userdel -r "$(getent passwd ${UID} | cut -d: -f1)" || true) \
 && useradd -m -u ${UID} -s /bin/bash streamer

ENV DISPLAY=:99 \
    XDG_RUNTIME_DIR=/tmp/runtime-streamer \
    LANG=ar_EG.UTF-8 LANGUAGE=ar \
    NODE_ENV=production

WORKDIR /app
COPY server.js viewer.html viewer.js admin.html /app/taqat/
COPY assets/ /app/taqat/assets/
COPY data.json /app/control/seed-data.json
COPY deploy/control/ /app/control/
COPY streaming-pc/obs/profile-TAQAT_Camera/ /app/control/obs/profile-TAQAT_Camera/
COPY streaming-pc/obs/scenes/ /app/control/obs/scenes/
# server.js keeps its data in data.json next to itself: point that at the persistent volume
RUN ln -sf /app/data/data.json /app/taqat/data.json \
 && mkdir -p /app/data /app/taqat/media /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix \
 && chown -R streamer:streamer /app \
 && sed -i 's/\r$//' /app/control/entrypoint.sh && chmod +x /app/control/entrypoint.sh

USER streamer
EXPOSE 8080
CMD ["/app/control/entrypoint.sh"]
