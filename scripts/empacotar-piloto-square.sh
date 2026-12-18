#!/usr/bin/env bash
set -euo pipefail
raiz="$(cd -- "$(dirname -- "$0")/.." && pwd)"
saida="$(realpath -m -- "${1:?Informe o caminho do ZIP novo.}")"
if [[ -e "$saida" || "$saida" != *.zip ]]; then
  echo "Informe um arquivo .zip que ainda não existe." >&2
  exit 1
fi
area="$(mktemp -d)"
trap 'rm -rf -- "$area"' EXIT
cd "$raiz"
npm run build -w @sapazana/server
mkdir -p "$area/apps/server" "$area/packages/shared"
cp -r apps/server/{dist,drizzle} "$area/apps/server/"
cp -r packages/shared/dist "$area/packages/shared/"
cp package-lock.json "$area/"
node --input-type=module - "$area" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const destino = process.argv[2];
const ler = (arquivo) => JSON.parse(readFileSync(arquivo, "utf8"));
const salvar = (arquivo, objeto) => writeFileSync(join(destino, arquivo), JSON.stringify(objeto, null, 2) + "\n");
const { name, version, engines } = ler("package.json");
salvar("package.json", {
  name, version, engines,
  private: true, type: "module",
  workspaces: ["apps/server", "packages/shared"],
  dependencies: { "@sapazana/server": "0.0.0" },
});
for (const pasta of ["apps/server", "packages/shared"]) {
  const arquivo = `${pasta}/package.json`;
  const { name, version, type, exports, dependencies } = ler(arquivo);
  salvar(arquivo, { name, version, type, exports, dependencies, private: true });
}
JS
cat >"$area/squarecloud.app" <<'CONFIG'
MAIN=apps/server/dist/piloto.js
MEMORY=512
VERSION=recommended
DISPLAY_NAME=Morro da Sapazana Piloto
CONFIG
# Segundo argumento opcional: o subdomínio da aplicação que já existe, para um
# commit de atualização não trocar o endereço. Sem ele, sorteia um novo.
subdominio="${2:-sapazana-piloto-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(4).toString("hex"))')}"
if [[ ! "$subdominio" =~ ^[a-z0-9-]{3,63}$ ]]; then
  echo "Subdomínio inválido." >&2
  exit 1
fi
printf 'SUBDOMAIN=%s\n' "$subdominio" >>"$area/squarecloud.app"
cd "$area"
npm install --package-lock-only --ignore-scripts --offline --no-audit --no-fund
zip -qr "$saida" squarecloud.app package.json package-lock.json apps packages
printf 'ZIP: %s\nSubdomínio: %s.squareweb.app\n' "$saida" "$subdominio"
