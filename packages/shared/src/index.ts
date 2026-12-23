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
// Canal de texto (mensagens) ou de voz (chamadas).
export type TipoCanal = "text" | "voice";

export interface Canal {
  id: string;
  serverId: string;
  name: string;
  kind: TipoCanal;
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
  // Pode ser "" quando a mensagem traz um GIF ou um anexo.
  text: string;
  author: AutorMensagem;
  media?: MidiaMensagem;
  // Mensagem respondida. author null: apagada ou vencida (text vem "").
  reply?: RespostaCitada;
  // Só quando há alguma.
  reactions?: Reacao[];
  // Só enquanto fixada: quando foi fixada.
  pinnedAt?: string;
}

export interface RespostaCitada {
  id: string;
  author: AutorMensagem | null;
  // Começo do texto (até CITACAO_MAXIMO). "" com autor: só GIF ou anexo.
  text: string;
}

export interface Reacao {
  emoji: string;
  count: number;
  // A conta que está lendo reagiu com este emoji.
  me: boolean;
}

export const CITACAO_MAXIMO = 200;
// Emojis diferentes por mensagem.
export const REACOES_MAXIMO = 20;
export const FIXADAS_MAXIMO = 50;

// ── GIFs e anexos ───────────────────────────────────────────────────────────
// GIFs: a pesquisa passa pela API (as chaves ficam no servidor), mas a imagem
// vem direto do Tenor ou do Klipy, só desses domínios (a CSP libera os dois).
// Anexos: POST /attachments com os bytes; o servidor confere o tipo real.

export interface Gif {
  // "tenor:<id>" ou "klipy:<id>".
  id: string;
  url: string;
  preview: string;
  width: number;
  height: number;
}

export interface Anexo {
  id: string;
  type: string;
  name: string;
  size: number;
}

export type MidiaMensagem =
  | { kind: "gif"; url: string; width: number; height: number }
  | ({ kind: "file" } & Anexo);
// O que o cliente manda: o GIF escolhido ou o id de um anexo já enviado.
export type NovaMidia = { kind: "gif"; url: string; width: number; height: number } | { kind: "file"; id: string };

export const FORMATO_ID_GIF = /^(tenor|klipy):[A-Za-z0-9_-]{1,100}$/;
export const PESQUISA_GIF_MAXIMO = 100;
export const FAVORITOS_GIF_MAXIMO = 100;
// shortcut: 25 MB passa nos 30 s de prazo do servidor só com ~7 Mbit/s de subida; aumentar o prazo da rota se reclamarem.
export const ANEXO_MAXIMO_BYTES = 25 * 1024 * 1024;

// Soundboard: sons curtos de cada servidor, tocados na chamada.
export const SOM_MAXIMO_BYTES = 256 * 1024;
export const SOM_DURACAO_MAXIMA_MS = 7000;
export const SONS_POR_SERVIDOR = 24;
export const SOM_NOME_MAXIMO = 32;
// Intervalo mínimo entre dois disparos da mesma pessoa (o servidor ignora os que chegam antes).
export const SOM_INTERVALO_MS = 3000;

export interface SomDoServidor {
  id: string;
  name: string;
  emoji: string | null;
  type: string;
  size: number;
  durationMs: number;
  createdBy: string;
  createdAt: string;
}

// Nome do som: sem caracteres de controle, 1 a 32 letras. null: vazio.
export function limparNomeDoSom(nome: string): string | null {
  const limpo = [...nome.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim()].slice(0, SOM_NOME_MAXIMO).join("");
  return limpo === "" ? null : limpo;
}
export const NOME_ANEXO_MAXIMO = 100;

// Só https nos domínios do Tenor e do Klipy (e subdomínios).
export function urlDeGifValida(valor: unknown): valor is string {
  if (typeof valor !== "string" || valor.length > 1000) return false;
  // Sem porta, usuário ou espaços: o host vai até a primeira barra.
  const host = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/[\x21-\x7e]*$/.exec(valor)?.[1];
  return host !== undefined && ["tenor.com", "klipy.com"].some((d) => host === d || host.endsWith(`.${d}`));
}

const ladoValido = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 4096;

export function gifValido(valor: unknown): Gif | null {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return null;
  const o = valor as Record<string, unknown>;
  if (!SO_CHAVES(o, ["id", "url", "preview", "width", "height"])) return null;
  if (typeof o.id !== "string" || !FORMATO_ID_GIF.test(o.id) || !urlDeGifValida(o.url) || !urlDeGifValida(o.preview)) return null;
  if (!ladoValido(o.width) || !ladoValido(o.height)) return null;
  return { id: o.id, url: o.url, preview: o.preview, width: o.width, height: o.height };
}

// Mídia como o servidor devolve (null: fora do formato).
export function midiaValida(valor: unknown): MidiaMensagem | null {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return null;
  const o = valor as Record<string, unknown>;
  if (o.kind === "gif") {
    return SO_CHAVES(o, ["kind", "url", "width", "height"]) && urlDeGifValida(o.url) && ladoValido(o.width) && ladoValido(o.height)
      ? { kind: "gif", url: o.url, width: o.width, height: o.height }
      : null;
  }
  if (o.kind === "file") {
    const ok =
      SO_CHAVES(o, ["kind", "id", "type", "name", "size"]) &&
      typeof o.id === "string" && FORMATO_UUID.test(o.id) &&
      typeof o.type === "string" && TIPOS_ANEXO.includes(o.type) &&
      typeof o.name === "string" && [...o.name].length <= NOME_ANEXO_MAXIMO &&
      Number.isInteger(o.size) && (o.size as number) > 0 && (o.size as number) <= ANEXO_MAXIMO_BYTES;
    return ok ? { kind: "file", id: o.id as string, type: o.type as string, name: o.name as string, size: o.size as number } : null;
  }
  return null;
}

// Tipos aceitos nos anexos, como o servidor os reconhece pelos bytes.
export const TIPOS_ANEXO: readonly string[] = [
  "image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/heic",
  "video/mp4", "video/webm", "video/quicktime",
  "audio/mpeg", "audio/ogg", "audio/wav", "audio/mp4", "audio/flac",
];

// Nome mostrado na conversa: sem controles, sem barras, até 100 caracteres.
export function limparNomeDoAnexo(nome: string): string {
  const limpo = [...nome.normalize("NFC").replace(/[\p{Cc}\p{Cf}/\\]/gu, "").trim()].slice(0, NOME_ANEXO_MAXIMO).join("");
  return limpo === "" ? "arquivo" : limpo;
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
  // Com mídia, o texto pode ser "".
  media?: NovaMidia;
  // Id da mensagem respondida, do mesmo canal.
  replyTo?: string;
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

// ── Amizades (1.4.1) ────────────────────────────────────────────────────────
// Só rotas autenticadas; quem age é sempre a conta do token.
// POST /friends/requests { username } (@ exato, sem "@") → 201 { request }.
// GET /friends/requests → { incoming, outgoing } (pendentes, por createdAt e id).
// GET /friends → { friends } (aceitas, por @).
// POST /friends/requests/:id/accept | decline (destinatário) e cancel (remetente),
// corpo ausente ou {} → 204. Pedido ausente, resolvido ou de outra pessoa: o mesmo 404.

// O outro lado do vínculo, com o @ e o nome atuais. Nunca bio ou outros dados.
export interface PessoaAmizade {
  id: string;
  username: string;
  displayName: string;
}

export interface SolicitacaoAmizade {
  id: string;
  createdAt: string;
  user: PessoaAmizade;
}

export interface SolicitacoesAmizade {
  incoming: SolicitacaoAmizade[];
  outgoing: SolicitacaoAmizade[];
}

export type Presenca = "online" | "away" | "dnd";

export function presencaValida(valor: unknown): valor is Presenca {
  return valor === "online" || valor === "away" || valor === "dnd";
}

export interface Amizade {
  // Ausente no JSON quando não há uma sessão conectada.
  presence?: Presenca;
  // id do vínculo (o mesmo da solicitação aceita).
  id: string;
  // Data do aceite.
  since: string;
  user: PessoaAmizade;
}

// ── Juntos (2.7) ────────────────────────────────────────────────────────────

// O que a sala toca junta. YouTube pelo id do vídeo; SoundCloud pelo caminho
// da faixa ou da playlist ("/artista/faixa"). Nunca uma URL livre.
export type MidiaJuntos = { tipo: "youtube"; id: string; musica?: true } | { tipo: "soundcloud"; caminho: string };
// Spotify só é reconhecido para abrir no próprio serviço (sem tocar junto).
export type LinkJuntos = MidiaJuntos | { tipo: "spotify"; caminho: string };

const ID_YOUTUBE = /^[A-Za-z0-9_-]{11}$/;
const CAMINHO_SOUNDCLOUD = /^\/[A-Za-z0-9_-]{1,100}\/(?:sets\/)?[A-Za-z0-9_-]{1,200}$/;
const CAMINHO_SPOTIFY = /^\/(?:track|album|playlist|episode|show)\/[A-Za-z0-9]{22}$/;
export const POSICAO_JUNTOS_MAXIMA = 1_000_000;

export function midiaJuntosValida(valor: unknown): valor is MidiaJuntos {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return false;
  const o = valor as Record<string, unknown>;
  if (o.tipo === "youtube") return SO_CHAVES(o, ["tipo", "id", ...(o.musica === true ? ["musica"] : [])]) && typeof o.id === "string" && ID_YOUTUBE.test(o.id);
  if (o.tipo === "soundcloud")
    return SO_CHAVES(o, ["tipo", "caminho"]) && typeof o.caminho === "string" && CAMINHO_SOUNDCLOUD.test(o.caminho);
  return false;
}

// Lê o link colado na ação "Juntos". null: não é um link reconhecido.
export function posicaoJuntosValida(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= 0 && valor <= POSICAO_JUNTOS_MAXIMA;
}

export function lerLinkJuntos(texto: string): LinkJuntos | null {
  // Sem a classe URL: este pacote não depende do navegador nem do Node.
  const partes = /^https?:\/\/([^/?#:@]+)(?::\d+)?(\/[^?#]*)?(\?[^#]*)?(?:#.*)?$/i.exec(texto.trim());
  if (partes === null) return null;
  const host = partes[1].toLowerCase().replace(/^(?:www|m)\./, "");
  const caminho = (partes[2] ?? "").replace(/\/+$/, "");
  if (host === "youtube.com" || host === "music.youtube.com") {
    const id =
      caminho === "/watch"
        ? /[?&]v=([^&]*)/.exec(partes[3] ?? "")?.[1]
        : /^\/(?:shorts|embed|live)\/([^/]+)$/.exec(caminho)?.[1];
    return id && ID_YOUTUBE.test(id) ? { tipo: "youtube", id } : null;
  }
  if (host === "youtu.be") {
    const id = caminho.slice(1);
    return ID_YOUTUBE.test(id) ? { tipo: "youtube", id } : null;
  }
  if (host === "soundcloud.com") return CAMINHO_SOUNDCLOUD.test(caminho) ? { tipo: "soundcloud", caminho } : null;
  if (host === "open.spotify.com") {
    const limpo = caminho.replace(/^\/intl-[a-z]{2}(?:-[A-Za-z]{2})?/, "");
    return CAMINHO_SPOTIFY.test(limpo) ? { tipo: "spotify", caminho: limpo } : null;
  }
  return null;
}

// ── Avisos em tempo real (1.3.4a) ───────────────────────────────────────────
// WebSocket em /ws, na mesma porta da API. Só avisa que algo mudou: o conteúdo,
// a ordem e as permissões continuam vindo do GET .../messages.
//
// Fluxo: conectar → { type: "auth", token } (uma vez, em até 5 s) → "auth.ok"
// → { type: "subscribe", serverId, channelId } → "subscribe.ok" → avisos
// "message.created" daquele canal. Uma inscrição por conexão; trocar remove a
// anterior, mesmo se a nova falhar. Nada de chat pelo socket.

export const WS_CAMINHO = "/ws";
// Maior quadro aceito do cliente. Um JWT tem cerca de 300 bytes; a descrição
// de conexão de uma chamada (2.1) cresce a cada câmera ou Live ligada (cada uma
// deixa uma linha de mídia, mesmo depois de desligada) e com muitas redes no
// aparelho. Com 12 KB, ligar e desligar a câmera algumas vezes derrubava a
// pessoa da chamada (RangeError no servidor).
export const WS_QUADRO_MAXIMO_BYTES = 64 * 1024;
export const SDP_MAXIMO_CARACTERES = 48_000;
// Chamada em malha: cada pessoa manda o áudio para todas as outras.
export const CHAMADA_MAXIMO_PARTICIPANTES = 8;

// Nomes DNS ou IPv4, sem usuário ou senha embutidos na URL.
export function urlsTurnValidas(urls: unknown): urls is string[] {
  return Array.isArray(urls) && urls.length > 0 && urls.length <= 6 && urls.every((url) => {
    if (typeof url !== "string" || url.length > 300) return false;
    const partes = /^(turns?):([a-zA-Z0-9.-]+)(?::(\d{1,5}))?(?:\?transport=(udp|tcp))?$/.exec(url);
    if (!partes || partes[2].split(".").some((p) => !p || p.length > 63 || p.startsWith("-") || p.endsWith("-"))) return false;
    if (partes[1] === "turns" && partes[4] === "udp") return false;
    return !partes[3] || (Number(partes[3]) > 0 && Number(partes[3]) <= 65535);
  });
}

// 2.1 · Chamadas de voz. O áudio vai direto entre as pessoas (WebRTC); o
// servidor só diz quem está em cada chamada e repassa a descrição de conexão.
// Fluxo: "call.join" → "call.joined" com quem já estava → quem entrou manda
// "call.signal" (offer) para cada um → cada um responde (answer). Quem já
// estava nunca oferece primeiro, então não há ofertas cruzadas.
export interface DescricaoSessao {
  type: "offer" | "answer";
  sdp: string;
}
export interface EstadoChamada {
  channelId: string;
  // Ids das contas na chamada, na ordem de entrada.
  participants: string[];
}
export const WS_PRAZO_AUTENTICACAO_MS = 5_000;
export const WS_INTERVALO_PING_MS = 25_000;

export type ComandoWs =
  | { type: "presence.set"; status: Presenca }
  | { type: "auth"; token: string }
  // 1.8: token renovado da MESMA conta numa conexão já autenticada. Estende o
  // prazo da conexão sem reconectar; sem resposta. Outra conta ou token
  // inválido: fecha com AUTENTICACAO_RECUSADA.
  | { type: "auth.renew"; token: string }
  | { type: "subscribe"; serverId: string; channelId: string }
  | { type: "unsubscribe" }
  // 2.1: chamadas. Uma por conta: entrar noutra janela tira a anterior.
  | { type: "calls.get"; serverId: string }
  | { type: "call.join"; serverId: string; channelId: string }
  | { type: "call.leave" }
  | { type: "call.signal"; to: string; description: DescricaoSessao }
  // 2.3: chat da chamada. Vai só para quem está na mesma chamada, na hora; o
  // servidor não guarda nem registra. "call.chat.enable" (uma vez, depois do
  // auth.ok) diz que esta janela entende o evento "call.chat": versões antigas
  // do app tratariam o evento como erro de protocolo e cairiam da chamada.
  | { type: "call.chat.enable" }
  | { type: "call.chat"; text: string }
  // Uma vez, depois do auth.ok: esta janela entende "chat.new" e "call.message"
  // (versões antigas pausariam o tempo real com um evento desconhecido).
  | { type: "notices.enable" }
  // 2.7: o que a chamada toca junto (media null: encerra a atividade).
  // position em segundos. Só quem mandou "call.chat.enable" recebe.
  | { type: "call.together"; media: MidiaJuntos | null; playing: boolean; position: number }
  // O próprio id anuncia uma Live. Os demais indicam quais Lives assistir.
  // Mandar uma vez (mesmo vazio) após "call.joined" diz que a janela entende
  // "call.watching" e o "owner" do "call.together"; versões antigas não mandam e não recebem.
  | { type: "call.watching"; ids: string[] }
  // Admin ou dono: leva "userId" (que está numa chamada do servidor) para outro canal de voz.
  | { type: "call.move"; userId: string; channelId: string }
  // Mudo e ensurdecido por escolha própria, para os outros da chamada verem o ícone.
  // Só vale depois de "call.watching" (janelas novas).
  | { type: "call.status"; muted: boolean; deafened: boolean }
  // Soundboard: toca um som do servidor para a chamada. Quem quiser receber manda
  // "call.sound.enable" uma vez (versões antigas tratariam o evento como erro de protocolo).
  // Cronômetro e status da chamada: "call.info.enable" (uma vez) pede o "call.info";
  // "call.topic" muda o status da chamada em que se está (vazio apaga).
  | { type: "call.info.enable" }
  // Pede o "chat.mention" (uma vez, depois do auth).
  | { type: "mentions.enable" }
  | { type: "call.topic"; text: string }
  | { type: "call.sound.enable" }
  | { type: "call.sound"; serverId: string; channelId: string; soundId: string };

export type EventoWs =
  // Apenas invalida as listas privadas. Dados vêm dos GET autenticados.
  | { type: "friends.changed" }
  | { type: "direct.changed"; channelId: string }
  | { type: "direct.invites.changed"; channelId: string }
  // 1.4.8c: só invalidam listas. A conta relê pelo GET, que reconfere o acesso.
  // A lista de servidores da conta mudou (criou ou entrou em outra janela).
  | { type: "servers.changed" }
  // Os canais de um servidor do qual a conta participa mudaram.
  | { type: "channels.changed"; serverId: string }
  // Os convites ativos de um servidor do qual a conta é dona mudaram.
  | { type: "invites.changed"; serverId: string }
  | { type: "auth.ok" }
  | { type: "subscribe.ok"; serverId: string; channelId: string }
  // Mesmo erro para canal inexistente, de outro servidor ou sem acesso.
  | { type: "subscribe.error"; serverId: string; channelId: string; error: "not-found" }
  | { type: "unsubscribe.ok" }
  // A conta perdeu o acesso ao canal inscrito: nada mais será enviado dele.
  | { type: "subscription.ended"; serverId: string; channelId: string }
  // Só o identificador: leia o conteúdo pelo GET .../messages.
  | { type: "message.created"; serverId: string; channelId: string; messageId: string }
  // Mensagem nova no chat do canal de voz em que a conexão está em chamada
  // (sem inscrição: quem está na chamada lê o chat dela ao lado de outro canal).
  // Só para quem mandou "notices.enable".
  | { type: "call.message"; serverId: string; channelId: string }
  // Mensagem nova em qualquer canal do servidor (serverId) ou conversa privada
  // (serverId null), para as não lidas e o som. Vai a todos os membros (ou à
  // dupla) que mandaram "notices.enable"; from é o autor. O conteúdo vem do GET.
  | { type: "chat.new"; serverId: string | null; channelId: string; from: string }
  // 2.1: quem está em cada chamada do servidor. Vai a todos os membros a cada
  // mudança e em resposta a "calls.get". Só chamadas com alguém dentro.
  | { type: "calls.state"; serverId: string; calls: EstadoChamada[] }
  // Vai junto de cada "calls.state", só para quem mandou "call.info.enable".
  // elapsed: milissegundos desde que a chamada abriu (não depende do relógio de ninguém).
  | { type: "call.info"; serverId: string; calls: InfoDaChamada[] }
  // Você foi marcado (@nome, @here ou @everyone). Só para quem mandou "mentions.enable".
  | { type: "chat.mention"; serverId: string; channelId: string; from: string }
  // participants: quem já estava, sem a própria conta. Ofereça a cada um.
  | { type: "call.joined"; serverId: string; channelId: string; participants: string[] }
  | { type: "call.error"; serverId: string; channelId: string; error: "not-found" | "full" }
  // requested: pediu para sair. elsewhere: entrou por outra janela. removed: perdeu o acesso.
  | { type: "call.left"; reason: "requested" | "elsewhere" | "removed" }
  | { type: "call.signal"; from: string; description: DescricaoSessao }
  // 2.3: inclusive de volta para quem enviou (confirma e mantém a ordem).
  | { type: "call.chat"; from: string; text: string; sentAt: string }
  // 2.7: a atividade da chamada, com a posição já atualizada pelo servidor na
  // hora do envio. Chega também a quem entra depois. owner: quem colocou a
  // mídia (só ela troca ou encerra para todos); só para quem mandou "call.watching".
  | { type: "call.together"; from: string; media: MidiaJuntos | null; playing: boolean; position: number; owner?: string }
  // De quem "from" assiste a Live agora. Só para quem mandou "call.watching".
  | { type: "call.watching"; from: string; ids: string[] }
  // Um admin levou esta pessoa para outro canal de voz: a janela entra nele.
  // Só para quem mandou "call.chat.enable"; as outras recebem "call.left" (removed).
  | { type: "call.moved"; serverId: string; channelId: string }
  // Mudo e ensurdecido de "from", por escolha própria. Só para quem mandou "call.watching".
  | { type: "call.status"; from: string; muted: boolean; deafened: boolean }
  // Soundboard: só para quem mandou "call.sound.enable". userId: quem disparou.
  | { type: "call.sound"; serverId: string; channelId: string; soundId: string; userId: string };

// Códigos de fechamento. 1xxx são do protocolo; 4xxx são deste app.
export const WS_FECHAMENTO = {
  // Servidor encerrando (Ctrl+C, SIGTERM, atualização).
  SERVIDOR_SAINDO: 1001,
  // Quadro binário.
  FORMATO: 1003,
  // Comando inválido, antes da autenticação ou autenticação repetida.
  PROTOCOLO: 1008,
  // Quadro maior que WS_QUADRO_MAXIMO_BYTES.
  GRANDE_DEMAIS: 1009,
  // Token inválido, vencido ou de conta inexistente. Entre de novo.
  AUTENTICACAO_RECUSADA: 4001,
  // Nenhum auth em WS_PRAZO_AUTENTICACAO_MS.
  AUTENTICACAO_DEMOROU: 4002,
  // O prazo do token acabou ou a conta foi apagada com a conexão aberta.
  SESSAO_ENCERRADA: 4003,
  // A fila de envio do cliente cresceu demais (cliente lento) ou a entrega falhou.
  CLIENTE_LENTO: 4008,
  // Comandos demais em pouco tempo.
  MUITOS_COMANDOS: 4029,
  // Conexões abertas demais para a mesma conta.
  MUITAS_CONEXOES: 4030,
} as const;

const SO_CHAVES = (valor: Record<string, unknown>, chaves: string[]) =>
  Object.keys(valor).length === chaves.length && chaves.every((chave) => Object.hasOwn(valor, chave));

// Lê um quadro de texto do cliente. null: qualquer desvio do formato exato.
export function lerComandoWs(texto: string): ComandoWs | null {
  let valor: unknown;
  try {
    valor = JSON.parse(texto);
  } catch {
    return null;
  }
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return null;
  const objeto = valor as Record<string, unknown>;
  switch (objeto.type) {
    case "auth":
    case "auth.renew":
      // Tamanho e caracteres de um JWT: o servidor confere a assinatura depois.
      if (!SO_CHAVES(objeto, ["type", "token"]) || typeof objeto.token !== "string") return null;
      if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(objeto.token) || objeto.token.length > 1024) return null;
      return { type: objeto.type, token: objeto.token };
    case "presence.set":
      return SO_CHAVES(objeto, ["type", "status"]) && presencaValida(objeto.status)
        ? { type: "presence.set", status: objeto.status }
        : null;
    case "subscribe": {
      const { serverId, channelId } = objeto;
      if (!SO_CHAVES(objeto, ["type", "serverId", "channelId"])) return null;
      if (typeof serverId !== "string" || !FORMATO_UUID.test(serverId)) return null;
      if (typeof channelId !== "string" || !FORMATO_UUID.test(channelId)) return null;
      return { type: "subscribe", serverId, channelId };
    }
    case "unsubscribe":
      return SO_CHAVES(objeto, ["type"]) ? { type: "unsubscribe" } : null;
    case "calls.get":
      return SO_CHAVES(objeto, ["type", "serverId"]) && ehUuid(objeto.serverId) ? { type: "calls.get", serverId: objeto.serverId } : null;
    case "call.join":
      return SO_CHAVES(objeto, ["type", "serverId", "channelId"]) && ehUuid(objeto.serverId) && ehUuid(objeto.channelId)
        ? { type: "call.join", serverId: objeto.serverId, channelId: objeto.channelId }
        : null;
    case "call.leave":
      return SO_CHAVES(objeto, ["type"]) ? { type: "call.leave" } : null;
    case "call.signal": {
      if (!SO_CHAVES(objeto, ["type", "to", "description"]) || !ehUuid(objeto.to)) return null;
      const description = lerDescricaoSessao(objeto.description);
      return description ? { type: "call.signal", to: objeto.to, description } : null;
    }
    case "call.together":
      return SO_CHAVES(objeto, ["type", "media", "playing", "position"]) &&
        (objeto.media === null || midiaJuntosValida(objeto.media)) &&
        typeof objeto.playing === "boolean" &&
        posicaoJuntosValida(objeto.position)
        ? { type: "call.together", media: objeto.media, playing: objeto.playing, position: objeto.position }
        : null;
    case "call.watching":
      return SO_CHAVES(objeto, ["type", "ids"]) && idsAssistidos(objeto.ids) ? { type: "call.watching", ids: objeto.ids } : null;
    case "call.status":
      return SO_CHAVES(objeto, ["type", "muted", "deafened"]) && typeof objeto.muted === "boolean" && typeof objeto.deafened === "boolean"
        ? { type: "call.status", muted: objeto.muted, deafened: objeto.deafened }
        : null;
    case "call.move":
      return SO_CHAVES(objeto, ["type", "userId", "channelId"]) && ehUuid(objeto.userId) && ehUuid(objeto.channelId)
        ? { type: "call.move", userId: objeto.userId, channelId: objeto.channelId }
        : null;
    case "call.chat.enable":
      return SO_CHAVES(objeto, ["type"]) ? { type: "call.chat.enable" } : null;
    case "mentions.enable":
      return SO_CHAVES(objeto, ["type"]) ? { type: "mentions.enable" } : null;
    case "call.info.enable":
      return SO_CHAVES(objeto, ["type"]) ? { type: "call.info.enable" } : null;
    case "call.topic":
      return SO_CHAVES(objeto, ["type", "text"]) && statusDaChamadaValido(objeto.text)
        ? { type: "call.topic", text: objeto.text }
        : null;
    case "call.sound.enable":
      return SO_CHAVES(objeto, ["type"]) ? { type: "call.sound.enable" } : null;
    case "call.sound":
      return SO_CHAVES(objeto, ["type", "serverId", "channelId", "soundId"]) && ehUuid(objeto.serverId) && ehUuid(objeto.channelId) && ehUuid(objeto.soundId)
        ? { type: "call.sound", serverId: objeto.serverId, channelId: objeto.channelId, soundId: objeto.soundId }
        : null;
    case "notices.enable":
      return SO_CHAVES(objeto, ["type"]) ? { type: "notices.enable" } : null;
    case "call.chat":
      // Mesmas regras de texto das mensagens dos canais.
      return SO_CHAVES(objeto, ["type", "text"]) &&
        typeof objeto.text === "string" &&
        problemaNoTextoDaMensagem(objeto.text) === null
        ? { type: "call.chat", text: objeto.text }
        : null;
    default:
      return null;
  }
}

// "@nome", sem pegar o meio de um e-mail. O grupo é o nome.
export const MARCACAO = /(?<![A-Za-z0-9_@.])@([A-Za-z0-9_]+)/g;
export const lerMarcacoes = (texto: string): Set<string> => new Set([...texto.matchAll(MARCACAO)].map((m) => (m[1] as string).toLowerCase()));

export const STATUS_CHAMADA_MAXIMO = 60;
export interface InfoDaChamada {
  channelId: string;
  elapsed: number;
  status: string;
}
// Uma linha, sem caracteres de controle.
export const statusDaChamadaValido = (valor: unknown): valor is string =>
  typeof valor === "string" && valor.length <= STATUS_CHAMADA_MAXIMO && !/[\p{Cc}\u2028\u2029]/u.test(valor);

const ehUuid = (valor: unknown): valor is string => typeof valor === "string" && FORMATO_UUID.test(valor);

// Ids de "call.watching": no máximo uma Live por pessoa da chamada.
export const idsAssistidos = (valor: unknown): valor is string[] =>
  Array.isArray(valor) && valor.length <= CHAMADA_MAXIMO_PARTICIPANTES &&valor.every(ehUuid);

// Só type e sdp, em texto. O conteúdo do SDP é conferido pelo navegador de quem recebe.
export function lerDescricaoSessao(valor: unknown): DescricaoSessao | null {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return null;
  const objeto = valor as Record<string, unknown>;
  if (!SO_CHAVES(objeto, ["type", "sdp"]) || (objeto.type !== "offer" && objeto.type !== "answer")) return null;
  if (typeof objeto.sdp !== "string" || objeto.sdp.length === 0 || objeto.sdp.length > SDP_MAXIMO_CARACTERES) return null;
  return { type: objeto.type, sdp: objeto.sdp };
}

// Juntos: busca, fila e histórico (rotas HTTP).
export const FILA_JUNTOS_MAXIMA = 50;
export interface VideoJuntos { id: string; title: string; duration: number } // duration em segundos (0: não se sabe)
export type ItemDaFila = VideoJuntos & { key: string };
export type VideoTocado = VideoJuntos & { position: number };
export function videoJuntosValido(valor: unknown): VideoJuntos | null {
  if (typeof valor !== "object" || valor === null) return null;
  const { id, title, duration } = valor as Record<string, unknown>;
  if (typeof id !== "string" || !midiaJuntosValida({ tipo: "youtube", id })) return null;
  if (typeof title !== "string" || title.trim() === "") return null;
  if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 0 || duration > 86400) return null;
  return { id, title: title.trim().slice(0, 200), duration };
}
