import { defaultClientConditions, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// O Tauri carrega a interface deste endereço durante o desenvolvimento
// (veja "devUrl" em src-tauri/tauri.conf.json).
export default defineConfig({
  plugins: [react(), tailwindcss()],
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
