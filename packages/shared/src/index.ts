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

export const SENHA_MINIMO = 8;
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

// Regra do cadastro: texto Unicode bem formado, de 8 a 128 pontos de código.
// O login não usa esta regra: lá basta a senha estar preenchida.
export function problemaNaSenhaDeCadastro(senha: string): ProblemaSenhaCadastro | null {
  if (!textoBemFormado(senha)) return "malformada";
  const tamanho = tamanhoDaSenha(senha);
  if (tamanho < SENHA_MINIMO || tamanho > SENHA_MAXIMO) return "tamanho";
  return null;
}

// ── Perfil (1.1d.1) ─────────────────────────────────────────────────────────

// O que GET e PATCH /auth/me/profile devolvem. O @ público é o username.
export interface Perfil {
  username: string;
  displayName: string;
  bio: string;
}

export const NOME_EXIBICAO_MINIMO = 1;
export const NOME_EXIBICAO_MAXIMO = 64;
export const BIO_MAXIMO = 500;

// Caracteres invisíveis que não cabem num texto de perfil: controles C0 e C1
// (inclui tabulação e quebras de linha), separadores de linha e parágrafo
// Unicode e marcas de direção (bidi), que podem disfarçar o texto. O ZWJ dos
// emojis compostos continua aceito.
const CONTROLE_NO_NOME = /[\p{Cc}\u2028\u2029\p{Bidi_Control}]/u;
// Na bio, só tabulação, \n e \r (quebras de linha) passam.
// biome-ignore lint/suspicious/noControlCharactersInRegex: a regra rejeita explicitamente estes controles e permite tabulação e quebras de linha.
const CONTROLE_NA_BIO = /[\0-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\u2028\u2029\p{Bidi_Control}]/u;

export type ProblemaTextoPerfil = "malformado" | "controle" | "tamanho";

// Nome de exibição: sem espaços externos, uma linha, 1 a 64 pontos de código
// (um emoji composto pode usar vários). Acentos, emojis e repetições são aceitos.
export function limparNomeDeExibicao(digitado: string): string {
  return digitado.trim();
}

export function problemaNoNomeDeExibicao(digitado: string): ProblemaTextoPerfil | null {
  if (!textoBemFormado(digitado)) return "malformado";
  const nome = limparNomeDeExibicao(digitado);
  // Permite a junção de emojis, mas não um nome feito só de espaços e marcas invisíveis.
  if (/^[\s\p{Default_Ignorable_Code_Point}\u2800]+$/u.test(nome)) return "controle";
  if (CONTROLE_NO_NOME.test(nome)) return "controle";
  const tamanho = [...nome].length;
  if (tamanho < NOME_EXIBICAO_MINIMO || tamanho > NOME_EXIBICAO_MAXIMO) return "tamanho";
  return null;
}

// Bio: texto simples guardado como veio, de 0 a 500 pontos de código, com
// quebras de linha. Vazia apaga a bio.
export function problemaNaBio(bio: string): ProblemaTextoPerfil | null {
  if (!textoBemFormado(bio)) return "malformado";
  if (CONTROLE_NA_BIO.test(bio)) return "controle";
  if ([...bio].length > BIO_MAXIMO) return "tamanho";
  return null;
}

// ── Servidores (1.2.1) ──────────────────────────────────────────────────────

// Um servidor é o espaço de uma comunidade. Formato de POST e GET /servers.
// isOwner é calculado pelo backend para a conta da sessão.
export interface Servidor {
  id: string;
  name: string;
  createdAt: string;
  isOwner: boolean;
}

// O nome do servidor segue as mesmas regras do nome de exibição: 1 a 64
// pontos de código depois do trim, uma linha, sem só invisíveis. Pode repetir.
export const NOME_SERVIDOR_MAXIMO = NOME_EXIBICAO_MAXIMO;
export const limparNomeDoServidor = limparNomeDeExibicao;
export const problemaNoNomeDoServidor = problemaNoNomeDeExibicao;

// ── Canais de texto (1.3.1) ─────────────────────────────────────────────────

// Formato de POST e GET /servers/:serverId/channels.
export interface Canal {
  id: string;
  serverId: string;
  name: string;
  createdAt: string;
}

// Mesmas regras do nome de servidor, com a grafia preservada (sem "#").
// Diferente do servidor, não pode repetir dentro do mesmo servidor
// (comparação exata, maiúsculas contam).
export const NOME_CANAL_MAXIMO = NOME_SERVIDOR_MAXIMO;
export const limparNomeDoCanal = limparNomeDoServidor;
export const problemaNoNomeDoCanal = problemaNoNomeDoServidor;

// ── Mensagens de texto (1.3.3a) ─────────────────────────────────────────────

// Texto simples de 1 a 2.000 pontos de código, guardado exatamente como veio
// (espaços, quebras de linha e emojis preservados). Nada de HTML ou Markdown.
export const MENSAGEM_MAXIMO = 2000;
// GET .../messages: padrão e teto de mensagens por página.
export const MENSAGENS_POR_PAGINA = 30;
export const MENSAGENS_POR_PAGINA_MAXIMO = 50;

// Identificação pública atual do autor: muda junto com o perfil. O id é o
// UUID da conta (a identidade de verdade); o @ pode ser trocado.
export interface AutorMensagem {
  id: string;
  username: string;
  displayName: string;
}

export interface Mensagem {
  id: string;
  channelId: string;
  // UTC em ISO 8601, gerado pelo servidor.
  createdAt: string;
  text: string;
  author: AutorMensagem;
}

// Mensagens em ordem de leitura (da mais antiga para a mais recente).
// nextCursor: valor de "before" para buscar as anteriores; null no fim.
export interface PaginaMensagens {
  messages: Mensagem[];
  nextCursor: string | null;
}

// Corpo de POST .../messages. clientMessageId: UUID aleatório do cliente,
// que torna o reenvio seguro (a mesma mensagem não é gravada duas vezes).
export interface NovaMensagem {
  text: string;
  clientMessageId: string;
}

export type ProblemaTextoMensagem = "malformado" | "vazio" | "controle" | "tamanho";

// Pontos de código, como o servidor conta: um emoji vale 1.
export const tamanhoDaMensagem = tamanhoDaSenha;

// Aceita tabulação e quebras de linha (as mesmas regras da bio); recusa os
// outros controles, marcas de direção e texto feito só de espaços ou invisíveis.
export function problemaNoTextoDaMensagem(texto: string): ProblemaTextoMensagem | null {
  if (!textoBemFormado(texto)) return "malformado";
  if (texto === "" || /^[\s\p{Default_Ignorable_Code_Point}⠀]+$/u.test(texto)) return "vazio";
  if (CONTROLE_NA_BIO.test(texto)) return "controle";
  if (tamanhoDaMensagem(texto) > MENSAGEM_MAXIMO) return "tamanho";
  return null;
}
