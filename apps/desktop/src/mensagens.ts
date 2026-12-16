// Textos curtos, em português, para cada resultado da API. Nunca mostram a
// resposta bruta do servidor, detalhes técnicos, a senha ou o token.
import type { Falha } from "./api";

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
    case "credenciais":
      return "Usuário ou senha inválidos.";
    case "nome-indisponivel":
      return NOME_INDISPONIVEL;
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
  }
}
