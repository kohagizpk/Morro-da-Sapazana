// Validação dos campos de login e cadastro feita na própria janela, antes de
// qualquer envio. Cada função devolve a mensagem de erro em português, ou null
// se o valor estiver certo. As regras repetem as do servidor
// (apps/server/src/auth/credenciais.ts e cadastro.ts).

// Letras ASCII sem acento, dígitos e sublinhado, de 3 a 32 caracteres. Sem a
// flag "i": com ela, o símbolo Kelvin (U+212A) poderia ser tratado como "k".
export const FORMATO_USERNAME = /^[A-Za-z0-9_]{3,32}$/;
const SO_CARACTERES_PERMITIDOS = /^[A-Za-z0-9_]*$/;

export const SENHA_MINIMO = 15;
export const SENHA_MAXIMO = 128;

// Metade de um emoji (surrogate sem par): o servidor recusa esse texto.
const UNICODE_QUEBRADO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// O nome é conferido depois de tirar só os espaços externos (como faz o
// servidor) e sem converter maiúsculas e minúsculas. Nada é cortado.
// Vale igual para login e cadastro.
export function validarNome(digitado: string): string | null {
  const nome = digitado.trim();
  if (nome === "") return "Digite o seu nome de usuário.";
  if (nome.startsWith("@")) return "Digite o nome sem o @ no começo.";
  if (!SO_CARACTERES_PERMITIDOS.test(nome)) {
    return "Use apenas letras sem acento, números e _ (sublinhado).";
  }
  if (!FORMATO_USERNAME.test(nome)) return "O nome de usuário deve ter de 3 a 32 caracteres.";
  return null;
}

// Login: a senha só precisa estar preenchida. Sem trim: espaços, maiúsculas
// e qualquer caractere fazem parte dela.
export function validarSenhaLogin(senha: string): string | null {
  return senha.length === 0 ? "Digite a sua senha." : null;
}

// Cadastro: de 15 a 128 caracteres contados como o servidor conta
// ([...senha].length: um emoji vale 1). Sem trim, sem normalizar, sem cortar.
export function validarSenhaCadastro(senha: string): string | null {
  if (senha.length === 0) return "Crie uma senha.";
  if (UNICODE_QUEBRADO.test(senha)) return "A senha contém caracteres inválidos.";
  const tamanho = [...senha].length;
  if (tamanho < SENHA_MINIMO || tamanho > SENHA_MAXIMO) {
    return `A senha deve ter de ${SENHA_MINIMO} a ${SENHA_MAXIMO} caracteres. Agora tem ${tamanho}.`;
  }
  return null;
}
