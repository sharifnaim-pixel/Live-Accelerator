#!/bin/bash
# Camera tunnel on the server: the system user `stream` logs in with the keys the dashboard writes
# to deploy/data/stream_authorized_keys, and with nothing else (docs/DEPLOY.md, «أجهزة البث»).
# server-setup.sh runs this; you can also run it alone, from the repo, as the admin user:
#   bash deploy/stream-tunnel-setup.sh
# Safe to run again: it rewrites the same sshd block and changes nothing else.
#   --check   only report whether the server is set up for this checkout (exit 1 if not); needs no sudo
set -euo pipefail
CHECK=0
for a in "$@"; do case "$a" in --check) CHECK=1 ;; *) echo "unknown option $a"; exit 1 ;; esac; done
cd "$(dirname "$0")"

TUNNEL_USER=stream
CONF=/etc/ssh/sshd_config.d/taqat-stream.conf
DATA="$(pwd -P)/data"                       # this checkout, wherever it lives
KEYS="$DATA/stream_authorized_keys"

# sshd splits AuthorizedKeysCommand on spaces, so the path must not have any
case "$KEYS" in *[[:space:]\"\'\\%]*) echo "FAILED: the repo path has spaces or quotes: $KEYS"; exit 1 ;; esac

if [ "$CHECK" = 1 ]; then
  bad=0
  id -u "$TUNNEL_USER" >/dev/null 2>&1 || { echo "MISSING: system user '$TUNNEL_USER'"; bad=1; }
  if [ ! -r "$CONF" ]; then echo "MISSING: $CONF"; bad=1
  elif ! grep -qF "$KEYS" "$CONF"; then echo "MISMATCH: $CONF reads another keys file, not $KEYS"; bad=1
  fi
  [ "$bad" = 0 ] && echo "OK: camera tunnel user '$TUNNEL_USER' reads $KEYS"
  exit "$bad"
fi

[ "$(id -u)" -ne 0 ] || { echo "Run as your admin user with sudo rights, not as root."; exit 1; }

# The dashboard container writes the file as the host user that runs it (HOST_UID in .env), so that
# user owns it; sshd reads it as that owner. Use the owner of the file, else of data/, else this user.
mkdir -p "$DATA"
[ -e "$KEYS" ] || { : > "$KEYS"; chmod 644 "$KEYS"; }
OWNER=$(stat -c %U "$KEYS")
[ "$OWNER" != UNKNOWN ] || OWNER=$(stat -c %U "$DATA")
[ "$OWNER" != UNKNOWN ] || OWNER=$(id -un)
[ "$OWNER" != root ] || { echo "FAILED: $KEYS is owned by root; sshd must read it as the stream's user. Fix with: sudo chown $(id -un) $KEYS"; exit 1; }

# The owner must reach the file through every parent folder (a 700 home blocks nobody but others).
if ! sudo -u "$OWNER" test -r "$KEYS"; then
  echo "FAILED: user '$OWNER' cannot read $KEYS (check the folder permissions on the way to it)"; exit 1
fi

if ! id -u "$TUNNEL_USER" >/dev/null 2>&1; then
  sudo adduser --system --group --no-create-home --shell /usr/sbin/nologin "$TUNNEL_USER" >/dev/null
  echo "Created system user '$TUNNEL_USER' (no home, no shell)"
fi

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
cat > "$TMP" <<CONF
# Written by deploy/stream-tunnel-setup.sh: camera tunnel only (docs/DEPLOY.md, «أجهزة البث»)
Match User $TUNNEL_USER
    AuthorizedKeysFile none
    AuthorizedKeysCommand /usr/bin/cat $KEYS
    AuthorizedKeysCommandUser $OWNER
    PasswordAuthentication no
    KbdInteractiveAuthentication no
    AllowTcpForwarding local
    PermitOpen 127.0.0.1:1935
    PermitTTY no
    X11Forwarding no
    AllowAgentForwarding no
    ForceCommand /bin/false
CONF

OLD=""
[ -f "$CONF" ] && OLD=$(mktemp) && sudo cp -p "$CONF" "$OLD"
sudo install -m 644 -o root -g root "$TMP" "$CONF"
if ! sudo sshd -t; then
  # never leave ssh with a config it rejects
  if [ -n "$OLD" ]; then sudo install -m 644 -o root -g root "$OLD" "$CONF"; else sudo rm -f "$CONF"; fi
  echo "FAILED: sshd rejected the new block; the previous setup is back in place"; exit 1
fi
[ -n "$OLD" ] && rm -f "$OLD"
sudo systemctl reload ssh 2>/dev/null || sudo systemctl reload sshd

# what sshd will actually apply to the tunnel user
EFFECTIVE=$(sudo sshd -T -C "user=$TUNNEL_USER,host=localhost,addr=127.0.0.1" 2>/dev/null | grep -i '^authorizedkeyscommand ' || true)
case "$EFFECTIVE" in
  *"$KEYS"*) echo "OK: '$TUNNEL_USER' logs in only with the keys in $KEYS (read as $OWNER); no password, camera port only" ;;
  *) echo "FAILED: sshd does not apply the block to '$TUNNEL_USER' (is $CONF included from /etc/ssh/sshd_config?)"; exit 1 ;;
esac
