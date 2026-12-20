#!/bin/sh
# Instala o Morro da Sapazana no Linux, só para a pessoa (sem sudo):
#   curl -fsSL https://github.com/kohagizpk/Morro-da-Sapazana/releases/latest/download/instalar-linux.sh | sh
# O app fica em ~/.local/share/morro-da-sapazana/app e se atualiza sozinho pelo
# botão "Atualizar" dentro dele. Rodar de novo reinstala a versão mais nova.
# Com um arquivo já baixado: sh instalar-linux.sh Morro-da-Sapazana-linux-x64.zip (com .sig ao lado)
set -eu

VERSAO="@VERSAO@"
ARQUIVO="Morro-da-Sapazana-linux-x64.zip"
URL="https://github.com/kohagizpk/Morro-da-Sapazana/releases/download/$VERSAO/$ARQUIVO"
case "$VERSAO" in v[0-9]*) ;; *) echo "Use o instalador distribuído com a versão assinada." >&2; exit 1 ;; esac
command -v openssl >/dev/null || { echo "Instale o OpenSSL para verificar o pacote." >&2; exit 1; }
BASE="${XDG_DATA_HOME:-$HOME/.local/share}/morro-da-sapazana"
BIN="$HOME/.local/bin"
ATALHOS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"

[ "$(uname -m)" = "x86_64" ] || { echo "Este app só existe para computadores x86_64 (64 bits)."; exit 1; }

mkdir -p "$BASE" "$BIN" "$ATALHOS"
trabalho=$(mktemp -d "$BASE/.instalacao-XXXXXXXX")
limpar_instalacao() {
  if [ -d "$trabalho/anterior" ] && [ ! -e "$BASE/app" ]; then
    mv "$trabalho/anterior" "$BASE/app" || return 1
  fi
  rm -rf "$trabalho"
}
trap limpar_instalacao EXIT
pacote="$trabalho/pacote.zip"
cat > "$trabalho/publica.pem" <<'CHAVE'
@CHAVE_PUBLICA@
CHAVE
if [ "${1:-}" ]; then
  cp "$1" "$pacote"
  cp "$1.sig" "$pacote.sig"
else
  echo "Baixando o Morro da Sapazana…"
  curl -fsSL -o "$pacote.sig" "$URL.sig"
  curl -fL --progress-bar -o "$pacote" "$URL"
fi
resumo=$(sha256sum "$pacote")
printf '%s %s %s\n' "$VERSAO" "$ARQUIVO" "${resumo%% *}" > "$trabalho/manifesto"
openssl dgst -sha256 -verify "$trabalho/publica.pem" -signature "$pacote.sig" "$trabalho/manifesto" ||
  { echo "Assinatura inválida. Instalação cancelada." >&2; exit 1; }

nova="$trabalho/app"
mkdir "$nova"
if command -v unzip >/dev/null 2>&1; then unzip -q "$pacote" -d "$nova"; else bsdtar -xf "$pacote" -C "$nova"; fi
[ -x "$nova/morro-da-sapazana" ] || { echo "O arquivo baixado não é o app. Tente de novo."; exit 1; }
printf '%s' sapazana-v1 > "$nova/.sapazana-gerenciado"
if [ -e "$BASE/app" ] || [ -L "$BASE/app" ]; then
  [ ! -L "$BASE/app" ] && [ -x "$BASE/app/morro-da-sapazana" ] || { echo "Pasta de instalação desconhecida." >&2; exit 1; }
  mv "$BASE/app" "$trabalho/anterior"
fi
mv "$nova" "$BASE/app"

# Ubuntu 24.04 e derivados podem restringir a sandbox de apps fora do sistema.
if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = "1" ]; then
  echo "Se o sistema bloquear o app, use https://morro-da-sapazana.vercel.app/app/ ou um pacote compatível com o AppArmor."
fi

# Tira o AppImage antigo do mesmo lugar, se houver.
rm -f "$BIN/morro-da-sapazana"
ln -s "$BASE/app/morro-da-sapazana" "$BIN/morro-da-sapazana"

cat > "$ATALHOS/morro-da-sapazana.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Morro da Sapazana
Comment=Conversas, chamadas e Live com os amigos
Exec="$BASE/app/morro-da-sapazana" %U
Icon=$BASE/app/icon.png
Categories=Network;InstantMessaging;
StartupWMClass=morro-da-sapazana
Terminal=false
EOF
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$ATALHOS" >/dev/null 2>&1 || true

echo "Pronto! Abra o Morro da Sapazana pelo menu de aplicativos."
