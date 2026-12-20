// Na raiz do projeto: node scripts/configurar-assinatura.mjs
// Configura o GitHub Actions uma vez. Nunca troca uma chave já cadastrada.
import { spawnSync } from "node:child_process";
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const repo = "kohagizpk/Morro-da-Sapazana";
const api = "repos/" + repo + "/actions/";
const variavel = "SAPAZANA_UPDATE_PUBLIC_KEY";
const segredo = "SAPAZANA_UPDATE_PRIVATE_KEY";
const pasta = join(homedir(), ".config", "sapazana", "assinatura");
const arquivo = join(pasta, "privada.pem");
const publica = join(pasta, "publica.pem");

function conferir(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem);
}

// Sem shell, sem chaves nos argumentos, sem copiar a saída de erro da CLI.
function gh(args, input) {
  const resultado = spawnSync("gh", args, {
    input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, GH_HOST: "github.com", GH_PROMPT_DISABLED: "1", GH_DEBUG: "" },
  });
  conferir(resultado.status === 0, "Falha no GitHub CLI. Confira gh auth status e a permissão para administrar o Actions. Depois repita o comando.");
  return resultado.stdout.trim();
}

function temSegredo() {
  const nomes = gh(["api", "--paginate", api + "secrets?per_page=100", "--jq", ".secrets[].name"]);
  return nomes.split(/\s+/).includes(segredo);
}

function lerPublica() {
  return gh(["api", "--paginate", api + "variables?per_page=100", "--jq",
    '.variables[] | select(.name == "' + variavel + '") | .value']);
}

function configurar() {
  conferir(process.platform !== "win32", "Use Linux ou WSL para proteger a cópia local com permissões de arquivo.");
  const remoto = lerPublica();
  const cadastrado = temSegredo();
  conferir(!cadastrado || remoto, "Já existe um segredo sem chave pública. Recupere a chave pública original antes de continuar.");
  if (!existsSync(arquivo) && (remoto || cadastrado)) {
    conferir(cadastrado && remoto, "Recupere a chave privada original. A chave pública já está no GitHub.");
    console.log("O par já está cadastrado no GitHub. Sem cópia local para comparar. Nenhuma alteração.");
    return;
  }

  process.umask(0o077);
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const dir = lstatSync(pasta);
  conferir(dir.isDirectory() && dir.uid === process.getuid() && (dir.mode & 0o077) === 0 &&
    realpathSync(pasta) === pasta, "A pasta de assinatura precisa ser privada, sem links simbólicos.");
  if (!existsSync(arquivo)) {
    conferir(!existsSync(publica), "Já existe uma chave pública local. Recupere a privada correspondente.");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
    writeFileSync(arquivo, privateKey.export({ type: "pkcs8", format: "pem" }), { flag: "wx", mode: 0o600 });
  }
  const info = lstatSync(arquivo);
  conferir(info.isFile() && info.uid === process.getuid() && (info.mode & 0o077) === 0, "Verifique as permissões da chave privada local.");
  const pem = readFileSync(arquivo);
  const chave = createPrivateKey(pem);
  conferir(chave.asymmetricKeyType === "rsa" && chave.asymmetricKeyDetails.modulusLength >= 3072, "A chave precisa ser RSA de 3072 bits ou mais.");
  const pub = createPublicKey(chave).export({ type: "spki", format: "pem" });
  if (!existsSync(publica)) writeFileSync(publica, pub, { flag: "wx", mode: 0o600 });
  conferir(readFileSync(publica, "utf8").trim() === pub.trim(), "As chaves locais não correspondem.");
  conferir(!remoto || remoto === pub.trim(), "O GitHub tem outra chave pública. Nenhuma chave foi substituída.");
  if (!remoto) {
    gh(["api", "--method", "POST", api + "variables", "--input", "-"], JSON.stringify({ name: variavel, value: pub }));
  }
  const recebida = lerPublica();
  conferir(recebida === pub.trim(), "Não foi possível confirmar a chave pública cadastrada.");
  const amostra = Buffer.from("Teste local de assinatura do Morro da Sapazana");
  conferir(verify("sha256", amostra, recebida, sign("sha256", amostra, chave)), "Falha ao verificar a assinatura de teste.");
  if (!cadastrado && !temSegredo()) {
    gh(["secret", "set", segredo, "--app", "actions", "--repo", "github.com/" + repo], pem);
  }
  conferir(temSegredo(), "O GitHub não confirmou o cadastro do segredo. Repita o comando.");
  console.log("GitHub Actions configurado em " + repo + ". Assinatura local verificada com a chave pública do GitHub.");
  console.log("Guarde uma cópia protegida da pasta " + pasta);
}

try {
  configurar();
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
}
