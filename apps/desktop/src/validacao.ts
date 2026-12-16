// Validação dos campos de login e cadastro feita na própria janela, antes de
// qualquer envio. Cada função devolve a mensagem de erro em português, ou null
// se o valor estiver certo. As regras são as mesmas do servidor e ficam em
// @sapazana/shared (packages/shared); aqui ficam só as mensagens.
import {
  NOME_MAXIMO,
  NOME_MINIMO,
  problemaNaSenhaDeCadastro,
  problemaNoNome,
  SENHA_MAXIMO,
  SENHA_MINIMO,
  tamanhoDaSenha,
  type ProblemaNome,
} from "@sapazana/shared";

export { FORMATO_USERNAME, SENHA_MAXIMO, SENHA_MINIMO } from "@sapazana/shared";

const MENSAGENS_NOME: Record<ProblemaNome, string> = {
  vazio: "Digite o seu nome de usuário.",
  arroba: "Digite o nome sem o @ no começo.",
  caracteres: "Use apenas letras sem acento, números e _ (sublinhado).",
  tamanho: `O nome de usuário deve ter de ${NOME_MINIMO} a ${NOME_MAXIMO} caracteres.`,
};

// O nome é conferido depois de tirar só os espaços externos (como faz o
// servidor) e sem converter maiúsculas e minúsculas. Nada é cortado.
// Vale igual para login e cadastro.
export function validarNome(digitado: string): string | null {
  const problema = problemaNoNome(digitado);
  return problema === null ? null : MENSAGENS_NOME[problema];
}

// Login: a senha só precisa estar preenchida. Sem trim: espaços, maiúsculas
// e qualquer caractere fazem parte dela.
export function validarSenhaLogin(senha: string): string | null {
  return senha.length === 0 ? "Digite a sua senha." : null;
}

// Cadastro: de 15 a 128 caracteres contados como o servidor conta
// (pontos de código: um emoji vale 1). Sem trim, sem normalizar, sem cortar.
export function validarSenhaCadastro(senha: string): string | null {
  if (senha.length === 0) return "Crie uma senha.";
  switch (problemaNaSenhaDeCadastro(senha)) {
    case "malformada":
      return "A senha contém caracteres inválidos.";
    case "tamanho":
      return `A senha deve ter de ${SENHA_MINIMO} a ${SENHA_MAXIMO} caracteres. Agora tem ${tamanhoDaSenha(senha)}.`;
    case null:
      return null;
  }
}
