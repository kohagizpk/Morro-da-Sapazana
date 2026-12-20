import { defaultClientConditions, defineConfig, loadEnv } from "vite";
import site from "../web/vercel.json";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// O Tauri carrega a interface deste endereço durante o desenvolvimento
// (veja "devUrl" em src-tauri/tauri.conf.json).
export default defineConfig({
  plugins: [
    react(), tailwindcss(),
    {
      name: "validar-api-web",
      apply: "build",
      configResolved(config) {
        if (config.mode !== "web") return;
        const origem = loadEnv(config.mode, config.envDir, "VITE_").VITE_API_URL;
        if (!origem || !URL.canParse(origem) || new URL(origem).protocol !== "https:" || new URL(origem).origin !== origem)
          throw new Error("Defina VITE_API_URL com a origem HTTPS da API, sem caminho ou barra final.");
        const politica = site.headers.find((regra) => regra.source === "/app/(.*)")?.headers
          .find((cabecalho) => cabecalho.key === "Content-Security-Policy")?.value;
        const conexoes = politica?.split(";").map((parte) => parte.trim().split(/\s+/)).find(([nome]) => nome === "connect-src");
        if (!conexoes?.includes(origem) || !conexoes.includes(origem.replace(/^https:/, "wss:")))
          throw new Error("A API e o WebSocket precisam estar no connect-src de apps/web/vercel.json.");
      },
    },
  ],
  // Usa o código-fonte de @sapazana/shared (packages/shared/src) direto,
  // sem precisar compilá-lo antes. Veja packages/shared/README.md.
  resolve: {
    conditions: ["sapazana-fonte", ...defaultClientConditions],
  },
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
