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

const portaPedida = Number(process.argv[2] ?? process.env.PORT ?? 1420);
let portaAtual = portaPedida;
const servidor = createServer(async (req, res) => {
  const caminho = decodeURIComponent(new URL(req.url, "http://x").pathname);
  // Em outra porta (Vite já em 1420), /app leva ao app em desenvolvimento,
  // que já tem permissão CORS na API local (127.0.0.1:3000).
  if (portaAtual !== 1420 && (caminho === "/app" || caminho === "/app/")) {
    res.writeHead(307, { location: "http://127.0.0.1:1420/" }).end();
    return;
  }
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
});

// Se 1420 estiver ocupada (ex.: Vite do app rodando), cai para outra porta livre.
servidor.on("error", (err) => {
  if (err.code === "EADDRINUSE" && !process.argv[2] && !process.env.PORT && portaPedida === 1420) {
    servidor.listen(0, "127.0.0.1");
    return;
  }
  throw err;
});

servidor.listen(portaPedida, "127.0.0.1", () => {
  portaAtual = servidor.address().port;
  console.log(`Versão web em http://127.0.0.1:${portaAtual}/ (Ctrl+C para parar)`);
});
