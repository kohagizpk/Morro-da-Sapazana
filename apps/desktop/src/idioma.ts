// Idioma da interface: português ou inglês, guardado só neste computador.
// Os textos ficam em TEXTOS; o que ainda não está aqui continua em português.
import { useSyncExternalStore } from "react";

export type Idioma = "pt" | "en";

const CHAVE = "sapazana.idioma";

const TEXTOS = {
  pt: {
    configuracoes: "Configurações",
    fechar: "Fechar",
    tema: "Tema",
    escuro: "Escuro",
    claro: "Claro",
    entrada: "Dispositivo de entrada (microfone)",
    saida: "Dispositivo de saída (som)",
    padrao: "Padrão do sistema",
    microfone: "Microfone",
    saidaNome: "Saída",
    semSaida: "Este sistema usa sempre a saída padrão. Troque o fone nas configurações do sistema.",
    testarSaida: "Testar saída",
    volumeSons: "Volume da Soundboard",
    microfoneFalhou: "Não foi possível usar esse microfone.",
    ruido: "Redução de ruído do microfone",
    ruidoDesligada: "Desligada",
    ruidoBaixa: "Baixa (só o navegador)",
    ruidoMedia: "Média (corta graves e silêncios)",
    ruidoAlta: "Alta (para lugares barulhentos)",
    testarMicrofone: "Testar microfone",
    pararTeste: "Parar o teste",
    testeAviso: "Você vai se ouvir na saída escolhida. Use fone para não dar eco.",
    testeFalhou: "Não foi possível abrir o microfone para o teste.",
    idioma: "Idioma",
    portugues: "Português",
    ingles: "English",
    abrirConfiguracoes: "Configurações",
    atualizacaoTitulo: "Sua versão está desatualizada",
    atualizacaoAutomatica: "Atualize de {atual} para {nova}. O app vai reiniciar e encerrar chamadas em andamento.",
    atualizacaoAtual: "Você está na versão {atual}. A versão {nova} já está disponível.",
    atualizacaoPacote: "Você está na versão {atual}. A versão {nova} já está disponível: atualize pelo gerenciador de pacotes do sistema.",
    atualizacaoInstalando: "Instalando a versão {nova}. O app vai reabrir sozinho.",
    atualizacaoBaixando: "Baixando a versão {nova}{progresso}. O app vai reabrir sozinho.",
    atualizacaoErro: "Não deu para atualizar agora. Confira a internet e tente de novo.",
    atualizar: "Atualizar",
    baixar: "Baixar",
    tentarDeNovo: "Tentar de novo",
    depois: "Depois",
    avisos: "Avisar no computador quando chegar mensagem",
    avisosNota: "Aparece quando o app está em segundo plano, sem mostrar o texto da mensagem.",
    avisosBloqueados: "Os avisos estão bloqueados. Libere as notificações deste site no navegador ou, no app instalado, atualize para a versão mais nova.",
    avisoMensagem: "Mensagem nova em {servidor}",
    avisoMarcado: "Marcaram você em {servidor}",
    avisoPrivada: "Mensagem privada nova",
  },
  en: {
    configuracoes: "Settings",
    fechar: "Close",
    tema: "Theme",
    escuro: "Dark",
    claro: "Light",
    entrada: "Input device (microphone)",
    saida: "Output device (sound)",
    padrao: "System default",
    microfone: "Microphone",
    saidaNome: "Output",
    semSaida: "This system always uses the default output. Change your headphones in the system settings.",
    testarSaida: "Test output",
    volumeSons: "Soundboard volume",
    microfoneFalhou: "Could not use that microphone.",
    ruido: "Microphone noise reduction",
    ruidoDesligada: "Off",
    ruidoBaixa: "Low (browser only)",
    ruidoMedia: "Medium (cuts bass and silences)",
    ruidoAlta: "High (for noisy places)",
    testarMicrofone: "Test microphone",
    pararTeste: "Stop the test",
    testeAviso: "You will hear yourself on the chosen output. Use headphones to avoid echo.",
    testeFalhou: "Could not open the microphone for the test.",
    idioma: "Language",
    portugues: "Português",
    ingles: "English",
    abrirConfiguracoes: "Settings",
    atualizacaoTitulo: "Your version is out of date",
    atualizacaoAutomatica: "Update from {atual} to {nova}. The app will restart and end any active calls.",
    atualizacaoAtual: "You are on version {atual}. Version {nova} is available.",
    atualizacaoPacote: "You are on version {atual}. Version {nova} is available: update it with your system's package manager.",
    atualizacaoInstalando: "Installing version {nova}. The app will reopen automatically.",
    atualizacaoBaixando: "Downloading version {nova}{progresso}. The app will reopen by itself.",
    atualizacaoErro: "Could not update right now. Check your internet and try again.",
    atualizar: "Update",
    baixar: "Download",
    tentarDeNovo: "Try again",
    depois: "Later",
    avisos: "Notify me on this computer when a message arrives",
    avisosNota: "Shown while the app is in the background, without the message text.",
    avisosBloqueados: "Notifications are blocked. Allow them for this site in your browser or, in the installed app, update to the latest version.",
    avisoMensagem: "New message in {servidor}",
    avisoMarcado: "You were mentioned in {servidor}",
    avisoPrivada: "New private message",
  },
} as const;

export type Chave = keyof (typeof TEXTOS)["pt"];

export function lerIdioma(): Idioma {
  try {
    const valor = window.localStorage.getItem(CHAVE);
    return valor === "en" || valor === "pt" ? valor : "pt";
  } catch {
    return "pt";
  }
}

let atual: Idioma = lerIdioma();
const ouvintes = new Set<() => void>();

const aoMudar = new Set<(idioma: Idioma) => void>();
export function aoMudarIdioma(fn: (idioma: Idioma) => void): void {
  aoMudar.add(fn);
}

// "pt-BR" ou "en-US": para datas, horas e números.
export const localeAtual = (): string => (atual === "en" ? "en-US" : "pt-BR");

// Como Intl.DateTimeFormat, mas segue o idioma na hora de formatar.
export function formatoDeData(opcoes: Intl.DateTimeFormatOptions): { format: (data: Date | number) => string } {
  return { format: (data) => new Intl.DateTimeFormat(localeAtual(), opcoes).format(data) };
}

export function definirIdioma(idioma: Idioma): void {
  atual = idioma;
  try {
    window.localStorage.setItem(CHAVE, idioma);
  } catch {
    // Sem armazenamento: vale só até fechar a janela.
  }
  document.documentElement.lang = idioma === "en" ? "en" : "pt-BR";
  for (const avisar of ouvintes) avisar();
  for (const fn of aoMudar) fn(idioma);
}

export function traduzir(chave: Chave, variaveis: Record<string, string | number> = {}): string {
  return TEXTOS[atual][chave].replace(/\{(\w+)\}/g, (_, nome: string) => String(variaveis[nome] ?? ""));
}

// Componentes que usam isto redesenham quando o idioma muda.
export function useIdioma(): { idioma: Idioma; t: typeof traduzir } {
  const idioma = useSyncExternalStore(
    (avisar) => {
      ouvintes.add(avisar);
      return () => ouvintes.delete(avisar);
    },
    () => atual,
  );
  return { idioma, t: traduzir };
}

if (typeof document !== "undefined") document.documentElement.lang = atual === "en" ? "en" : "pt-BR";
