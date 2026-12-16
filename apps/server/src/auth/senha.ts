// Proteção de senhas com Argon2id (recomendação da OWASP).
// Usamos a biblioteca "argon2" (mantida e com binários prontos para Linux e
// Windows). Nunca escrevemos criptografia própria.
import argon2 from "argon2";

// Parâmetros mínimos recomendados pela OWASP: 19 MiB de memória,
// 2 iterações e paralelismo 1. Eles ficam gravados dentro do próprio hash
// ($argon2id$v=19$m=19456,t=2,p=1$salt$hash), junto com um salt aleatório
// exclusivo, gerado pela biblioteca a cada chamada.
const PARAMETROS_ARGON2 = {
  type: argon2.argon2id,
  memoryCost: 19 * 1024, // em KiB
  timeCost: 2,
  parallelism: 1,
} as const;

// Assíncrono: o cálculo roda fora da linha principal e não trava o servidor.
export function gerarHashSenha(senha: string): Promise<string> {
  return argon2.hash(senha, PARAMETROS_ARGON2);
}
