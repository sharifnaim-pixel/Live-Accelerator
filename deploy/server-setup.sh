#!/bin/bash
# Phase 2 of the plan: prepare and secure a fresh Ubuntu server for the TAQAT stream.
# Run once, as the normal admin user (not root), from the repo:  bash deploy/server-setup.sh
# Safe to run again. Options:
#   --no-firewall   skip ufw (use it on clouds whose image already ships iptables rules, e.g. Oracle)
set -euo pipefail
FIREWALL=1
for a in "$@"; do case "$a" in --no-firewall) FIREWALL=0 ;; *) echo "unknown option $a"; exit 1 ;; esac; done
[ "$(id -u)" -ne 0 ] || { echo "Run as your admin user with sudo rights, not as root."; exit 1; }
cd "$(dirname "$0")"
say() { printf '\n== %s\n' "$*"; }

say "System packages and automatic security updates"
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ca-certificates curl gnupg unattended-upgrades ufw debian-keyring debian-archive-keyring apt-transport-https >/dev/null
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' | sudo tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null
sudo systemctl enable --now unattended-upgrades >/dev/null

say "SSH: key login only"
# Refuse to lock ourselves out: this user must already log in with a key.
if [ -s "$HOME/.ssh/authorized_keys" ]; then
  printf '# TAQAT stream server hardening (phase 2 of the plan)\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\nX11Forwarding no\nMaxAuthTries 3\n' \
    | sudo tee /etc/ssh/sshd_config.d/10-taqat-hardening.conf >/dev/null
  sudo sshd -t && (sudo systemctl reload ssh 2>/dev/null || sudo systemctl reload sshd)
  echo "Passwords are now refused. Keep this session open and test a new SSH login before closing it."
else
  echo "SKIPPED: $HOME/.ssh/authorized_keys is empty. Add your public key first, then run this again."
fi

if [ "$FIREWALL" = 1 ]; then
  say "Firewall: SSH, HTTPS and the WebRTC port (RTMP 1935 stays closed; the hall camera comes through the SSH tunnel)"
  sudo ufw default deny incoming >/dev/null
  sudo ufw default allow outgoing >/dev/null
  sudo ufw allow OpenSSH >/dev/null
  sudo ufw allow 80/tcp >/dev/null
  sudo ufw allow 443/tcp >/dev/null
  sudo ufw allow 8189/udp >/dev/null   # WebRTC for «شاشة البث» outside the server, see WEBRTC_PORT in deploy/.env
  sudo ufw allow 8189/tcp >/dev/null
  sudo ufw --force enable >/dev/null
  sudo ufw status | head -8
else
  say "Firewall: skipped (--no-firewall). In the cloud panel open only 22, 80, 443 (TCP) and 8189 (UDP+TCP, «شاشة البث»)."
fi

say "Docker"
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sudo sh >/dev/null; fi
sudo usermod -aG docker "$USER"
sudo systemctl enable --now docker >/dev/null

say "Caddy (HTTPS for the dashboard)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -qq && sudo apt-get install -y -qq caddy >/dev/null
fi

say "Stream folders and settings"
mkdir -p data media
if [ ! -f .env ]; then
  cp .env.example .env
  sed -i "s/^HOST_UID=.*/HOST_UID=$(id -u)/" .env
  IP=$(curl -fs4 --max-time 5 https://api.ipify.org || true)
  [ -n "$IP" ] && sed -i "s/^WEBRTC_PUBLIC_IP=.*/WEBRTC_PUBLIC_IP=$IP/" .env
  echo "Created deploy/.env: set YT_CHANNEL in it."
fi

say "Camera tunnel: system user 'stream' and its sshd block"
bash ./stream-tunnel-setup.sh

say "Done"
echo "Next (docs/DEPLOY.md):"
echo "  1. Log out and back in (docker group), then: cd deploy && docker compose up -d --build"
echo "  2. Add deploy/caddy/Caddyfile.example to /etc/caddy/Caddyfile with your domain"
echo "  3. bash deploy/caddy/set-password.sh"
[ -f /var/run/reboot-required ] && echo "  Note: a reboot is pending for security updates (sudo reboot when convenient)."
exit 0
