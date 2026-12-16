// Proteção de senhas com Argon2id (recomendação da OWASP).
// Usamos a biblioteca "argon2" (mantida e com binários prontos para Linux e
// Windows). Nunca escrevemos criptografia própria.
import { randomBytes } from "node:crypto";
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

// Confere a senha com o hash gravado. Os parâmetros são lidos do próprio hash.
export function senhaConfere(hash: string, senha: string): Promise<boolean> {
  return argon2.verify(hash, senha);
}

// Hash de uma senha aleatória descartada na hora, gerado uma vez ao iniciar.
// No login de um nome inexistente, a senha enviada é conferida contra ele
// para gastar o mesmo tempo de uma senha errada. Esse caso nunca autentica.
export function gerarHashFicticio(): Promise<string> {
  return gerarHashSenha(randomBytes(32).toString("base64url"));
}
