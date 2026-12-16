#!/bin/bash
# Sets the dashboard login (Caddy basic auth). Run on the server from the repo: bash deploy/caddy/set-password.sh
set -e
read -rp "اسم المستخدم [admin]: " U; U=${U:-admin}
read -rsp "كلمة السر: " P; echo
read -rsp "أعد كتابة كلمة السر: " P2; echo
[ "$P" = "$P2" ] || { echo "كلمتا السر غير متطابقتين"; exit 1; }
[ ${#P} -ge 10 ] || { echo "استخدم 10 أحرف على الأقل"; exit 1; }
H=$(caddy hash-password --plaintext "$P")
printf 'basic_auth {\n\t%s %s\n}\n' "$U" "$H" | sudo tee /etc/caddy/taqat-auth.caddy >/dev/null
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null && sudo systemctl reload caddy
echo "تم. ادخل على الداشبورد باسم المستخدم: $U"
