// Regras e tipos comuns ao servidor (apps/server) e ao desktop (apps/desktop).
//
// Só constantes, tipos e funções puras: nada de React, Tauri, Node, Fastify,
// banco, Argon2 ou variáveis de ambiente. As funções devolvem códigos; cada
// lado escreve as próprias mensagens em português.
//
// Usa apenas recursos do ES2022, para funcionar igual no Node e nas WebViews
// (WebKitGTK no Linux e WebView2 no Windows).

// ── Dados da conta ──────────────────────────────────────────────────────────

// O que o cadastro e o login enviam. A senha vai exatamente como digitada.
export interface Credenciais {
  username: string;
  password: string;
}

// Dados públicos de uma conta, como a API devolve. O id é interno: nunca vai
// para a tela.
export interface Usuario {
  id: string;
  username: string;
  createdAt: string;
}

// ids criados com randomUUID() no servidor: 8-4-4-4-12 dígitos hexadecimais
// em minúsculas.
export const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ── Nome de usuário ─────────────────────────────────────────────────────────

export const NOME_MINIMO = 3;
export const NOME_MAXIMO = 32;

// Nome como a pessoa digita: letras ASCII sem acento (maiúsculas ou
// minúsculas), dígitos e sublinhado. Sem a flag "i": com ela, o símbolo
// Kelvin (U+212A) poderia ser tratado como "k".
const TAMANHO_NOME = `{${NOME_MINIMO},${NOME_MAXIMO}}`;
export const FORMATO_USERNAME = new RegExp(`^[A-Za-z0-9_]${TAMANHO_NOME}$`);

// Nome como a API guarda e devolve: só minúsculas.
export const FORMATO_USERNAME_CANONICO = new RegExp(`^[a-z0-9_]${TAMANHO_NOME}$`);

const SO_CARACTERES_DE_NOME = /^[A-Za-z0-9_]*$/;

export type ProblemaNome = "vazio" | "arroba" | "caracteres" | "tamanho";

// Só os espaços externos saem. Nada é cortado e as maiúsculas ficam.
export function limparNome(digitado: string): string {
  return digitado.trim();
}

// Mesma regra para login e cadastro. null quando o nome está certo.
export function problemaNoNome(digitado: string): ProblemaNome | null {
  const nome = limparNome(digitado);
  if (nome === "") return "vazio";
  if (nome.startsWith("@")) return "arroba";
  if (!SO_CARACTERES_DE_NOME.test(nome)) return "caracteres";
  if (!FORMATO_USERNAME.test(nome)) return "tamanho";
  return null;
}

// Nome canônico (minúsculas) usado pela API. O formato ASCII é conferido
// ANTES da conversão: "Kai" com o símbolo Kelvin viraria "kai" e passaria.
// Devolve null quando o nome não é válido.
export function nomeCanonico(digitado: string): string | null {
  if (problemaNoNome(digitado) !== null) return null;
  return limparNome(digitado).toLowerCase();
}

// ── Senha ───────────────────────────────────────────────────────────────────

export const SENHA_MINIMO = 15;
export const SENHA_MAXIMO = 128;

// Metade de um emoji (surrogate sem par). Equivale a !texto.isWellFormed(),
// que não existe no ES2022.
const UNICODE_QUEBRADO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function textoBemFormado(texto: string): boolean {
  return !UNICODE_QUEBRADO.test(texto);
}

// Conta pontos de código Unicode: um emoji vale 1. Sem aparar, normalizar ou
// cortar a senha.
export function tamanhoDaSenha(senha: string): number {
  return [...senha].length;
}

export type ProblemaSenhaCadastro = "malformada" | "tamanho";

// Regra do cadastro: texto Unicode bem formado, de 15 a 128 pontos de código.
// O login não usa esta regra: lá basta a senha estar preenchida.
export function problemaNaSenhaDeCadastro(senha: string): ProblemaSenhaCadastro | null {
  if (!textoBemFormado(senha)) return "malformada";
  const tamanho = tamanhoDaSenha(senha);
  if (tamanho < SENHA_MINIMO || tamanho > SENHA_MAXIMO) return "tamanho";
  return null;
}
