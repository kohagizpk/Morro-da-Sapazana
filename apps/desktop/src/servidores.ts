// Funções puras da tela Meus servidores (1.2.2): ordem da lista, cor e inicial
// estáveis pelo ID, homônimos e textos dos erros do nome. Sem React e sem rede.
import { limparNomeDoServidor, problemaNoNomeDoServidor, NOME_SERVIDOR_MAXIMO, type ProblemaTextoPerfil } from "@sapazana/shared";
import type { Servidor } from "./api";

// Cores de fundo com texto branco legível (contraste de pelo menos 4,5:1).
const CORES = ["#7337e1", "#c2410c", "#15803d", "#1d4ed8", "#b45309"] as const;

export function corDoServidor(id: string): string {
  let soma = 0;
  for (const caractere of id) soma = (soma * 31 + caractere.charCodeAt(0)) >>> 0;
  return CORES[soma % CORES.length];
}

// Primeiro caractere do nome, em maiúsculas. Um emoji inicial continua inteiro.
export function inicialDoServidor(nome: string): string {
  return [...nome.trim()][0]?.toLocaleUpperCase("pt-BR") ?? "?";
}

// Homônimos: nomes que aparecem mais de uma vez na lista.
export function nomesRepetidos(lista: Servidor[]): Set<string> {
  const vistos = new Set<string>();
  const repetidos = new Set<string>();
  for (const { name } of lista) {
    if (vistos.has(name)) repetidos.add(name);
    vistos.add(name);
  }
  return repetidos;
}

// Posição de um homônimo entre os de mesmo nome (1 de 2, 2 de 2...), para
// distinguir comunidades com o mesmo nome sem usar o ID na tela.
export function posicaoEntreHomonimos(lista: Servidor[], servidor: Servidor): { posicao: number; total: number } {
  const iguais = lista.filter((item) => item.name === servidor.name);
  return { posicao: iguais.findIndex((item) => item.id === servidor.id) + 1, total: iguais.length };
}

// Texto do erro do nome, em português. null quando o nome está certo.
export function problemaDoNomeDoServidor(digitado: string): string | null {
  if (digitado.trim() === "") return "Digite um nome para o servidor.";
  const problema: ProblemaTextoPerfil | null = problemaNoNomeDoServidor(digitado);
  switch (problema) {
    case null:
      return null;
    case "malformado":
      return "O nome tem caracteres quebrados. Digite de novo.";
    case "controle":
      return "O nome não pode ter quebras de linha nem caracteres invisíveis.";
    case "tamanho":
      return `O nome deve ter de 1 a ${NOME_SERVIDOR_MAXIMO} caracteres.`;
  }
}

// Mesmo texto para o nome do canal (1.3.2): as regras de @sapazana/shared são
// as mesmas do servidor; só a mensagem de campo vazio muda.
export function problemaDoNomeDoCanal(digitado: string): string | null {
  if (digitado.trim() === "") return "Digite um nome para o canal.";
  return problemaDoNomeDoServidor(digitado);
}

// Conta pontos de código (um emoji vale 1), como o servidor.
export function contarCaracteres(texto: string): number {
  return [...limparNomeDoServidor(texto)].length;
}
