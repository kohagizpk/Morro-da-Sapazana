// Executado dentro de electron/. Só o último passo da publicação recebe a chave privada.
import { createHash, createPublicKey, sign, verify } from "node:crypto";
import { createReadStream, readFileSync, writeFileSync } from "node:fs";

const versao = JSON.parse(readFileSync("package.json", "utf8")).version;
if (!/^\d+\.\d+\.\d+$/.test(versao)) throw new Error("Versão inválida");
const chave = "chave-atualizacao.pem";
const tarefa = process.argv[2];
if (tarefa === "preparar") {
  const publica = createPublicKey(process.env.SAPAZANA_UPDATE_PUBLIC_KEY ?? "");
  if (publica.asymmetricKeyType !== "rsa" || publica.asymmetricKeyDetails.modulusLength < 3072)
    throw new Error("Use uma chave pública RSA de pelo menos 3072 bits.");
  writeFileSync(chave, publica.export({ type: "spki", format: "pem" }));
} else {
  const arquivo = { linux: "Morro-da-Sapazana-linux-x64.zip", windows: "Morro-da-Sapazana-windows-x64.exe" }[tarefa];
  if (!arquivo) throw new Error("Informe preparar, linux ou windows");
  const publica = readFileSync(chave, "utf8");
  const hash = createHash("sha256");
  for await (const bloco of createReadStream("dist/" + arquivo)) hash.update(bloco);
  const manifesto = Buffer.from(`v${versao} ${arquivo} ${hash.digest("hex")}\n`);
  const assinatura = sign("sha256", manifesto, process.env.SAPAZANA_UPDATE_PRIVATE_KEY ?? "");
  if (!verify("sha256", manifesto, publica, assinatura)) throw new Error("Chaves de atualização incompatíveis");
  writeFileSync("dist/" + arquivo + ".sig", assinatura);
  if (tarefa === "linux") {
    const script = readFileSync("../scripts/instalar-linux.sh", "utf8")
      .replace("@VERSAO@", "v" + versao)
      .replace("@CHAVE_PUBLICA@", publica.trim());
    writeFileSync("dist/instalar-linux.sh", script, { mode: 0o755 });
  }
}
