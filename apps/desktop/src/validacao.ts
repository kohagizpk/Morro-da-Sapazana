// Validação dos campos de login e cadastro feita na própria janela, antes de
// qualquer envio. Cada função devolve a mensagem de erro em português, ou null
// se o valor estiver certo. As regras são as mesmas do servidor e ficam em
// @sapazana/shared (packages/shared); aqui ficam só as mensagens.
import {
  BIO_MAXIMO,
  limparNomeDeExibicao,
  NOME_EXIBICAO_MAXIMO,
  NOME_MAXIMO,
  NOME_MINIMO,
  nomeCanonico,
  problemaNaBio,
  problemaNaSenhaDeCadastro,
  problemaNoNome,
  problemaNoNomeDeExibicao,
  SENHA_MAXIMO,
  SENHA_MINIMO,
  tamanhoDaSenha,
  type Perfil,
  type ProblemaNome,
} from "@sapazana/shared";

export { BIO_MAXIMO, FORMATO_USERNAME, NOME_EXIBICAO_MAXIMO, SENHA_MAXIMO, SENHA_MINIMO } from "@sapazana/shared";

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

// Cadastro: de 8 a 128 caracteres contados como o servidor conta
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

// ── Perfil (1.1d.2) ─────────────────────────────────────────────────────────

// O que está nos campos da edição, exatamente como digitado. Fica só na
// memória da tela.
export type RascunhoPerfil = Perfil;
export type ErrosPerfil = Partial<Record<keyof RascunhoPerfil, string>>;

// Conta como o servidor: pontos de código (um emoji simples vale 1; um emoji
// composto conta cada parte). Nada é cortado.
export function contarCaracteres(texto: string): number {
  return [...texto].length;
}

export function validarNomeDeExibicao(digitado: string): string | null {
  const nome = limparNomeDeExibicao(digitado);
  switch (problemaNoNomeDeExibicao(digitado)) {
    case "malformado":
      return "O nome de exibição contém caracteres inválidos.";
    case "controle":
      return "Use uma linha só, com caracteres visíveis.";
    case "tamanho":
      return nome === ""
        ? "Digite um nome de exibição."
        : `O nome de exibição deve ter até ${NOME_EXIBICAO_MAXIMO} caracteres. Agora tem ${contarCaracteres(nome)}.`;
    case null:
      return null;
  }
}

export function validarBio(bio: string): string | null {
  switch (problemaNaBio(bio)) {
    case "malformado":
      return "A bio contém caracteres inválidos.";
    case "controle":
      return "A bio tem caracteres invisíveis que não são aceitos.";
    case "tamanho":
      return `A bio deve ter até ${BIO_MAXIMO} caracteres. Agora tem ${contarCaracteres(bio)}.`;
    case null:
      return null;
  }
}

export function errosDoRascunho(rascunho: RascunhoPerfil): ErrosPerfil {
  const erros: ErrosPerfil = {};
  const nome = validarNomeDeExibicao(rascunho.displayName);
  const usuario = validarNome(rascunho.username);
  const bio = validarBio(rascunho.bio);
  if (nome !== null) erros.displayName = nome;
  if (usuario !== null) erros.username = usuario;
  if (bio !== null) erros.bio = bio;
  return erros;
}

// Quando o servidor atualiza o perfil durante a edição, preserve somente
// as mudanças locais. Um @ antigo intocado não pode voltar no próximo PATCH.
export function atualizarRascunho(base: Perfil, rascunho: RascunhoPerfil, atual: Perfil): RascunhoPerfil {
  return {
    username: nomeCanonico(rascunho.username) === base.username ? atual.username : rascunho.username,
    displayName: limparNomeDeExibicao(rascunho.displayName) === base.displayName ? atual.displayName : rascunho.displayName,
    bio: rascunho.bio === base.bio ? atual.bio : rascunho.bio,
  };
}

// Só o que mudou em relação ao perfil confirmado, já no formato do servidor
// (nome sem espaços nas pontas, @ em minúsculas). Chame com o rascunho válido.
export function alteracoesDoRascunho(atual: Perfil, rascunho: RascunhoPerfil): Partial<Perfil> {
  const campos: Partial<Perfil> = {};
  const nome = limparNomeDeExibicao(rascunho.displayName);
  const usuario = nomeCanonico(rascunho.username);
  if (nome !== atual.displayName) campos.displayName = nome;
  if (usuario !== null && usuario !== atual.username) campos.username = usuario;
  if (rascunho.bio !== atual.bio) campos.bio = rascunho.bio;
  return campos;
}
