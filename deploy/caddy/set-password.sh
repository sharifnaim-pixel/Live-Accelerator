#!/bin/bash
# Sets the dashboard login (user name + password). The person types the password here; it never goes in a file or a command.
# Run on the server from the repo, after `docker compose up -d`:   bash deploy/caddy/set-password.sh
# The password is stored hashed (scrypt) in deploy/data/auth.json. Setting it again signs every device out.
set -e
cd "$(dirname "$0")/.."            # deploy/
DOCKER=docker; docker info >/dev/null 2>&1 || DOCKER="sudo docker"
$DOCKER compose ps --status running taqat-stream | grep -q taqat-stream || { echo "شغّل البث أولاً: cd deploy && docker compose up -d"; exit 1; }

while true; do
  read -rp "اسم المستخدم [admin]: " U; U=${U:-admin}
  [[ "$U" =~ ^[A-Za-z0-9._-]+$ ]] && break
  echo "  اسم المستخدم بالإنجليزي فقط (حروف وأرقام). غيّر الكيبورد للإنجليزي وجرّب مرة أخرى."
done
echo "كلمة السر: 10 أحرف على الأقل (لا تظهر أثناء الكتابة)."
while true; do
  read -rsp "كلمة السر: " P; echo
  if [ ${#P} -lt 10 ]; then echo "  كتبت ${#P} أحرف فقط. المطلوب 10 على الأقل، جرّب مرة أخرى."; continue; fi
  read -rsp "أعد كتابة كلمة السر: " P2; echo
  [ "$P" = "$P2" ] && break
  echo "  كلمتا السر غير متطابقتين، جرّب مرة أخرى."
done
printf '%s\n%s\n' "$U" "$P" | $DOCKER compose exec -T taqat-stream node /app/control/auth.js set

# Older installs asked for the password in a Caddy popup (basic_auth). The dashboard has its own login page now,
# so empty that file (the Caddyfile's `import` of it stays valid) and reload Caddy.
AUTH=/etc/caddy/taqat-auth.caddy
if [ -f "$AUTH" ] && grep -q "^[[:space:]]*basic_auth" "$AUTH"; then
  sudo cp "$AUTH" "$AUTH.bak"
  echo '# The dashboard has its own login page now (deploy/control/auth.js). Old basic_auth: taqat-auth.caddy.bak' | sudo tee "$AUTH" >/dev/null
  if sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
    sudo systemctl reload caddy && echo "أُزيلت نافذة كلمة السر القديمة من Caddy."
  else
    sudo cp "$AUTH.bak" "$AUTH"; echo "تنبيه: لم يُعدَّل Caddy (فشل التحقق). احذف سطر import $AUTH من /etc/caddy/Caddyfile يدوياً."
  fi
fi
echo "تم. ادخل على /login باسم المستخدم: $U"
