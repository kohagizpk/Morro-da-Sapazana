// CORS: diz à janela do aplicativo que ela pode ler as respostas da API.
// Só as origens exatas do próprio app são aceitas. Sem curinga, sem refletir
// qualquer origem, sem "null" e sem comparar por sufixo de domínio.
import cors from "@fastify/cors";
import type { FastifyInstance } from "fastify";

export const ORIGENS_DO_APP = [
  "http://127.0.0.1:1420", // npm run dev:desktop (Vite dentro da janela Tauri)
  "tauri://localhost", // app compilado no Linux (e macOS)
  "http://tauri.localhost", // app compilado no Windows (WebView2)
] as const;

export async function registrarCors(app: FastifyInstance): Promise<void> {
  await app.register(cors, {
    // Lista de textos: o plugin compara com === (nada de expressão regular).
    origin: [...ORIGENS_DO_APP],
    // POST com JSON (cadastro e login), GET com o token no cabeçalho
    // Authorization (GET /auth/me e /auth/me/profile) e PATCH do perfil. O
    // preflight (OPTIONS) é respondido pelo plugin numa rota própria, que não
    // passa pelo limite de tentativas.
    methods: ["GET", "POST", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization"],
    // Para o app ler o tempo de espera quando houver muitas tentativas (429).
    exposedHeaders: ["Retry-After"],
    // Nada de cookies ou credenciais do navegador (o token vai só no
    // cabeçalho Authorization, que o app escreve sozinho).
    credentials: false,
    // O navegador pode guardar a resposta do preflight por 10 minutos.
    maxAge: 600,
  });
}
