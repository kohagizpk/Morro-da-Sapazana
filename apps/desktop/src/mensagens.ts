// Textos curtos, em português, para cada resultado da API. Nunca mostram a
// resposta bruta do servidor, detalhes técnicos, a senha ou o token.
import { formatoDeData } from "./idioma.ts";
import type { Falha } from "./api";
import type { FalhaTemporaria, MotivoFim } from "./sessao";

export type Operacao = "login" | "cadastro";

// Quando o cadastro fica sem confirmação, a conta PODE ter sido criada.
const CONFIRA_ANTES =
  "O cadastro não foi confirmado. Antes de cadastrar de novo, tente entrar com esse nome.";

export const NOME_INDISPONIVEL = "Esse nome de usuário não está disponível. Escolha outro.";

export function formatarEspera(segundos: number): string {
  if (segundos < 60) return segundos === 1 ? "1 segundo" : `${segundos} segundos`;
  const minutos = Math.ceil(segundos / 60);
  return minutos === 1 ? "1 minuto" : `${minutos} minutos`;
}

export function mensagemDeLimite(operacao: Operacao, segundos: number | null): string {
  const acao = operacao === "login" ? "login" : "cadastro";
  const espera = segundos === null ? "alguns minutos" : formatarEspera(segundos);
  return `Muitas tentativas de ${acao}. Aguarde ${espera} e tente de novo.`;
}

// Mensagem de alerta para cada falha. 401 e 409 têm tratamento próprio no
// formulário (senha limpa / erro junto ao nome), mas também têm texto aqui.
export function mensagemDeFalha(operacao: Operacao, falha: Falha): string {
  const cadastro = operacao === "cadastro";
  switch (falha.tipo) {
    case "propriedade":
    case "cota":
      return "A operação não está disponível para esta conta.";
    case "credenciais":
      return "Usuário ou senha inválidos.";
    case "sessao-invalida":
      return MENSAGEM_SESSAO_RECUSADA;
    case "nome-indisponivel":
      return NOME_INDISPONIVEL;
    case "conflito":
      return "O servidor recusou a repetição do envio.";
    case "dados-invalidos":
      return "O servidor recusou os dados. Confira o nome e a senha.";
    case "grande-demais":
      return "Os dados enviados são grandes demais.";
    case "formato-recusado":
      return "O servidor não aceitou o formato dos dados enviados.";
    case "limite":
      return mensagemDeLimite(operacao, falha.segundos);
    case "erro-servidor":
      return cadastro
        ? `O servidor teve um problema. ${CONFIRA_ANTES}`
        : "O servidor teve um problema. Tente de novo em instantes.";
    case "resposta-inesperada":
      return cadastro
        ? `O servidor respondeu de um jeito inesperado. ${CONFIRA_ANTES}`
        : "O servidor respondeu de um jeito inesperado. Tente de novo.";
    case "tempo-esgotado":
      return cadastro
        ? `O servidor demorou demais para responder. ${CONFIRA_ANTES}`
        : "O servidor demorou demais para responder. Tente de novo.";
    case "sem-conexao":
      return cadastro
        ? `Não foi possível falar com o servidor local. Confira se ele está ligado. ${CONFIRA_ANTES}`
        : "Não foi possível falar com o servidor local. Confira se ele está ligado e tente de novo.";
    case "cancelado":
      return "O envio foi cancelado.";
    case "nao-encontrado":
      return "Não encontrado.";
  }
}

// ── Sessão (1.1c.5) ──────────────────────────────────────────────────────

export const VERIFICANDO_SESSAO = "Verificando sessão…";
const MENSAGEM_SESSAO_RECUSADA = "Sua sessão não é mais válida. Entre novamente.";

export interface AvisoDeTela {
  tipo: "status" | "alerta";
  texto: string;
}

// Aviso mostrado no login quando a sessão acaba. Sair por vontade própria
// não precisa de aviso: o login já aparece com os campos vazios.
export function avisoDeFim(motivo: MotivoFim): AvisoDeTela | null {
  switch (motivo) {
    case "excluida":
      return { tipo: "status", texto: "Conta excluída." };
    case "saiu":
      return null;
    case "expirou":
      return { tipo: "status", texto: "Sua sessão expirou. Entre novamente." };
    case "recusada":
      return { tipo: "status", texto: MENSAGEM_SESSAO_RECUSADA };
    case "invalida":
      return { tipo: "alerta", texto: "Não foi possível confirmar a sua conta. Entre novamente." };
  }
}

// Falha temporária ao confirmar a sessão. Nunca fala em senha errada.
export function mensagemDeFalhaDaSessao(falha: FalhaTemporaria): string {
  const inicio = {
    "sem-conexao": "Não foi possível falar com o servidor local para confirmar a sessão.",
    "tempo-esgotado": "O servidor demorou demais para confirmar a sessão.",
    "erro-servidor": "O servidor teve um problema ao confirmar a sessão.",
  }[falha];
  return `${inicio} Tente novamente ou saia da conta.`;
}

const FORMATO_DATA_CONTA = formatoDeData({ day: "numeric", month: "long", year: "numeric" });

// "2026-12-15T…Z" → "15 de dezembro de 2026" (no fuso deste computador).
export function formatarDataDaConta(iso: string): string {
  return FORMATO_DATA_CONTA.format(new Date(iso));
}

// Letra do avatar padrão: o primeiro caractere que não seja "_", em maiúscula.
export function inicialDoNome(username: string): string {
  const letra = [...username].find((caractere) => caractere !== "_");
  return (letra ?? "@").toUpperCase();
}

// ── Perfil (1.1d.2) ──────────────────────────────────────────────────────

export const PERFIL_CARREGANDO = "Carregando perfil…";
export const PERFIL_FALHOU = "Não foi possível carregar o perfil. Confira se o servidor local está ligado e tente novamente.";
export const PERFIL_SALVO = "Perfil salvo.";
export const PERFIL_SEM_ALTERACAO = "Nenhuma alteração para salvar.";
export const PERFIL_CANCELADO = "Edição cancelada. Nada foi alterado.";
export const ARROBA_OCUPADO = "Esse @ já está em uso. Escolha outro.";
export const PERFIL_RECUSADO = "O servidor recusou os dados. Confira os campos e tente de novo.";
export const PERFIL_INCERTO =
  "Não foi possível confirmar se o perfil foi salvo. A alteração pode ter sido aplicada. Consulte a situação antes de tentar de novo.";
export const DICA_ARROBA = "Mudar o usuário muda o nome que você digita no próximo login. A senha continua a mesma.";

// ── Fotos (1.6b), ícone (1.6c) e chamadas (2.1) ──────────────────────────

export function mensagemDeFalhaDaImagem(falha: Falha): string {
  switch (falha.tipo) {
    case "grande-demais":
      return "A imagem ficou grande demais. Tente outra.";
    case "dados-invalidos":
    case "formato-recusado":
      return "O servidor não aceitou esta imagem. Tente outra.";
    case "limite":
      return "Muitos envios seguidos. Tente de novo em alguns minutos.";
    case "erro-servidor":
      return "O envio de imagens não está disponível agora. Tente mais tarde.";
    case "nao-encontrado":
      return "Servidor não encontrado ou você não é o dono dele.";
    default:
      return "Não foi possível enviar. Confira a conexão e tente de novo.";
  }
}

export const MENSAGENS_DA_CHAMADA = {
  microfone: "Não foi possível usar o microfone. Libere o acesso a ele nas configurações do navegador ou do sistema.",
  "sem-webrtc":
    "Este app não tem suporte a chamadas neste computador (o WebKit dele vem sem WebRTC). Use a versão do navegador em morro-da-sapazana.vercel.app/app/ para chamar.",
  "sem-conexao": "Sem conexão em tempo real agora. Tente de novo em instantes.",
  cheia: "A chamada está cheia (até 8 pessoas).",
  "sem-acesso": "Você não tem acesso a esta chamada.",
  "outra-janela": "Você entrou na chamada por outra janela.",
  caiu: "A conexão caiu e você saiu da chamada. Entre de novo.",
  camera: "Não foi possível ligar a câmera. Libere o acesso a ela nas configurações do navegador ou do sistema.",
  live: "Não foi possível compartilhar a tela. Libere a gravação de tela nas configurações do sistema e tente de novo.",
  "live-sem-imagem":
    "A captura de tela deste app não entrega imagem neste computador (problema do WebKit com o portal de tela), então a Live não começou. Para transmitir a tela, use a versão do navegador em morro-da-sapazana.vercel.app/app/.",
  "som-live": "A Live começou sem som: não foi possível capturar o som desse aplicativo. Pare e tente de novo.",
} as const;
