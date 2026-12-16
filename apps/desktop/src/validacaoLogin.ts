// Validação dos campos de login feita na própria janela, antes de qualquer
// envio. Cada função devolve a mensagem de erro em português, ou null se o
// valor estiver certo.

// Mesma regra do servidor (apps/server/src/auth/credenciais.ts): letras ASCII
// sem acento, dígitos e sublinhado, de 3 a 32 caracteres. Sem a flag "i":
// com ela, o símbolo Kelvin (U+212A) poderia ser tratado como "k".
export const FORMATO_USERNAME = /^[A-Za-z0-9_]{3,32}$/;
const SO_CARACTERES_PERMITIDOS = /^[A-Za-z0-9_]*$/;

// O nome é conferido depois de tirar só os espaços externos (como faz o
// servidor) e sem converter maiúsculas e minúsculas. Nada é cortado.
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

// A senha só precisa estar preenchida. Ela não passa por trim: espaços,
// maiúsculas e qualquer caractere fazem parte dela. As regras de criação
// de senha nova ficam para o cadastro.
export function validarSenha(senha: string): string | null {
  return senha.length === 0 ? "Digite a sua senha." : null;
}
