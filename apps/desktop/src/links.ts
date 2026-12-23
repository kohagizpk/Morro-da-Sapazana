// Separa os endereços de um texto. Índices ímpares são links; a pontuação do fim fica fora.
// shortcut: um ")" final sai do link mesmo quando faz parte dele (Wikipédia); contar parênteses se incomodar.
const LINK = /(\b(?:https?:\/\/|www\.)[^\s<>"]*[^\s<>".,;:!?'*)\]}])/gi;

export const partirLinks = (texto: string): string[] => texto.split(LINK);
export const hrefDoLink = (link: string): string => (/^www\./i.test(link) ? `https://${link}` : link);
