// Regras comuns ao cadastro e ao login: leitura do corpo, formato do nome,
// limites de tamanho e de tentativas, respostas de erro e cabeçalhos.
// As regras de nome e senha ficam em @sapazana/shared (packages/shared).
import { limparNome, textoBemFormado, type Credenciais } from "@sapazana/shared";
import type { FastifyReply, FastifyRequest } from "fastify";

// Maior corpo válido: nome de 32 + senha de 128 emojis escritos como
// "🐸" (12 caracteres cada) ≈ 1,6 KB. 4 KiB dá folga sem abrir brecha.
export const LIMITE_CORPO_BYTES = 4 * 1024;

export interface LimiteTentativas {
  maximo: number;
  janelaMs: number;
}

export type ResultadoLeitura = ({ ok: true } & Credenciais) | { ok: false; mensagem: string };

export function invalido(mensagem: string): { ok: false; mensagem: string } {
  return { ok: false, mensagem };
}

// Confere a ESTRUTURA do corpo: objeto JSON com exatamente username e
// password, os dois em texto. Devolve o nome só sem espaços externos, ainda
// com as maiúsculas: quem chama usa nomeCanonico(), que confere o formato
// ASCII e SÓ DEPOIS converte para minúsculas (o símbolo Kelvin U+212A, por
// exemplo, vira "k" em minúsculas e passaria na regra ASCII). A senha volta
// exatamente como chegou.
export function lerCredenciais(corpo: unknown): ResultadoLeitura {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return invalido("Envie um objeto JSON com os campos username e password.");
  }
  if (Object.keys(corpo).some((chave) => chave !== "username" && chave !== "password")) {
    return invalido("Envie somente os campos username e password.");
  }

  const { username, password } = corpo as { username?: unknown; password?: unknown };
  if (typeof username !== "string") {
    return invalido("O campo username é obrigatório e deve ser um texto.");
  }
  if (typeof password !== "string") {
    return invalido("O campo password é obrigatório e deve ser um texto.");
  }
  // Unicode quebrado (metade de um emoji, por exemplo) não pode ser guardado
  // nem comparado de forma fiel, então é recusado.
  if (!textoBemFormado(password)) {
    return invalido("A senha contém caracteres inválidos.");
  }

  return { ok: true, username: limparNome(username), password };
}

// Respostas com dados da conta ou token não podem ficar guardadas em cache.
export async function semCache(_requisicao: FastifyRequest, resposta: FastifyReply): Promise<void> {
  resposta.header("cache-control", "no-store");
}

// Mensagem do 429 de cada rota, com o tempo de espera em segundos.
export function erroDeLimite(acao: string) {
  return (_requisicao: FastifyRequest, contexto: { statusCode: number; ttl: number }) => {
    const segundos = Math.max(1, Math.ceil(contexto.ttl / 1000));
    const erro = new Error(
      `Muitas tentativas de ${acao}. Aguarde ${segundos} segundos e tente novamente.`,
    ) as Error & { statusCode: number };
    erro.statusCode = contexto.statusCode;
    return erro;
  };
}

// Formato das respostas de erro 4xx: { "erro": "mensagem simples" }.
export const ESQUEMA_ERRO = {
  type: "object",
  additionalProperties: false,
  required: ["erro"],
  properties: { erro: { type: "string" } },
} as const;

// Formato público de um usuário: nunca inclui o hash.
export const ESQUEMA_USUARIO = {
  type: "object",
  additionalProperties: false,
  required: ["id", "username", "createdAt"],
  properties: {
    id: { type: "string" },
    username: { type: "string" },
    createdAt: { type: "string" },
  },
} as const;
