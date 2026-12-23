// Serve apps/web/public em http://127.0.0.1:1420 aplicando os redirecionamentos
// e cabeçalhos do apps/web/vercel.json, para testar a versão web (e a CSP)
// antes de publicar. 1420 é uma origem que o servidor já aceita (CORS e WS).
// shortcut: imita só o que o vercel.json usa (source com (.*), (?!...) e (x)?),
// e serve só arquivos; trocar por `vercel dev` se a configuração crescer.
import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "../apps/web/public");
const config = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../apps/web/vercel.json"), "utf8"));
const regex = (fonte) => new RegExp(`^${fonte}$`);
const tipos = { ".svg": "image/svg+xml", ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff", ".txt": "text/plain; charset=utf-8" };

createServer(async (req, res) => {
  const caminho = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const redir = config.redirects.find((r) => r.source === caminho);
  if (redir) {
    res.writeHead(307, { location: redir.destination }).end();
    return;
  }
  for (const regra of config.headers) {
    if (regex(regra.source).test(caminho)) for (const { key, value } of regra.headers) res.setHeader(key, value);
  }
  let arquivo = path.join(raiz, caminho);
  if (!arquivo.startsWith(raiz)) return res.writeHead(403).end();
  try {
    if ((await stat(arquivo)).isDirectory()) arquivo = path.join(arquivo, "index.html");
    const dados = await readFile(arquivo);
    res.writeHead(200, { "content-type": tipos[path.extname(arquivo)] ?? "application/octet-stream" }).end(dados);
  } catch {
    res.writeHead(404).end("404");
  }
}).listen(1420, "127.0.0.1", () => console.log("Versão web em http://127.0.0.1:1420/ (Ctrl+C para parar)"));
