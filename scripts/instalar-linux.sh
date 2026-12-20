#!/bin/sh
# Instala o Morro da Sapazana no Linux, só para a pessoa (sem sudo):
#   curl -fsSL https://github.com/kohagizpk/Morro-da-Sapazana/releases/latest/download/instalar-linux.sh | sh
# O app fica em ~/.local/share/morro-da-sapazana/app e se atualiza sozinho pelo
# botão "Atualizar" dentro dele. Rodar de novo reinstala a versão mais nova.
# Com um arquivo já baixado: sh instalar-linux.sh Morro-da-Sapazana-linux-x64.zip
set -eu

URL="https://github.com/kohagizpk/Morro-da-Sapazana/releases/latest/download/Morro-da-Sapazana-linux-x64.zip"
BASE="${XDG_DATA_HOME:-$HOME/.local/share}/morro-da-sapazana"
BIN="$HOME/.local/bin"
ATALHOS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"

[ "$(uname -m)" = "x86_64" ] || { echo "Este app só existe para computadores x86_64 (64 bits)."; exit 1; }

mkdir -p "$BASE" "$BIN" "$ATALHOS"
pacote="$BASE/baixando.zip"
if [ "${1:-}" ]; then
  cp "$1" "$pacote"
else
  echo "Baixando o Morro da Sapazana…"
  curl -fL --progress-bar -o "$pacote" "$URL"
fi

rm -rf "$BASE/app.nova"
mkdir "$BASE/app.nova"
if command -v unzip >/dev/null 2>&1; then unzip -q "$pacote" -d "$BASE/app.nova"; else bsdtar -xf "$pacote" -C "$BASE/app.nova"; fi
rm -f "$pacote"
[ -x "$BASE/app.nova/morro-da-sapazana" ] || { echo "O arquivo baixado não é o app. Tente de novo."; exit 1; }
rm -rf "$BASE/app.velha"
[ -d "$BASE/app" ] && mv "$BASE/app" "$BASE/app.velha"
mv "$BASE/app.nova" "$BASE/app"
rm -rf "$BASE/app.velha"

# Ubuntu 24.04 e derivados bloqueiam a proteção (sandbox) do Chromium para apps fora do sistema.
extra=""
[ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = "1" ] && extra=" --no-sandbox"

# Tira o AppImage antigo do mesmo lugar, se houver.
rm -f "$BIN/morro-da-sapazana"
ln -s "$BASE/app/morro-da-sapazana" "$BIN/morro-da-sapazana"

cat > "$ATALHOS/morro-da-sapazana.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Morro da Sapazana
Comment=Conversas, chamadas e Live com os amigos
Exec="$BASE/app/morro-da-sapazana"$extra %U
Icon=$BASE/app/icon.png
Categories=Network;InstantMessaging;
StartupWMClass=morro-da-sapazana
Terminal=false
EOF
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$ATALHOS" >/dev/null 2>&1 || true

echo "Pronto! Abra o Morro da Sapazana pelo menu de aplicativos."
