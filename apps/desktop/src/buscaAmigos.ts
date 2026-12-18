import type { Amizade } from "./api";

export function filtrarAmigos(amigos: readonly Amizade[], busca: string): readonly Amizade[] {
  const normalizar = (texto: string) => texto.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const termo = normalizar(busca.trim().replace(/^@/, ""));
  if (!termo) return amigos;
  return amigos.filter(({ user }) => normalizar(user.displayName).includes(termo)
    || normalizar(user.username).includes(termo));
}
