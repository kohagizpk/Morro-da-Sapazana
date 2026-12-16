// Textos do diagnóstico de mídia (1.1e.1), em português simples.
// Nunca mostram rótulos, identificadores ou nomes de dispositivos e janelas.
import type { Captura, FaseCaptura, Linha, RelatoRust, Recurso, Resultado, Sinal, Tentativa } from "./midia";

export const NOMES: Record<Recurso, string> = {
  contexto: "Contexto seguro",
  webrtc: "WebRTC (RTCPeerConnection)",
  dispositivos: "Lista de dispositivos",
  microfone: "Microfone",
  camera: "Câmera",
  tela: "Compartilhar tela (só vídeo)",
  saida: "Escolher saída de som (setSinkId)",
};

// Recursos que esta etapa só detecta, com o que ainda falta testar.
export const SO_DETECCAO: Partial<Record<Recurso, string>> = {
  contexto: "Microfone, câmera e tela só funcionam em contexto seguro. Nada a testar além da detecção.",
  webrtc: "Só detectado. A conexão entre dois computadores fica para a 1.1e.4.",
  saida: "Só detectado. Trocar a saída de som de verdade fica para a 1.1e.4.",
};

export const NOTA_TELA =
  "Pede só vídeo. O som isolado do aplicativo, sem a voz da chamada, fica para a 1.1e.2 (Linux) e a 1.1e.3 (Windows).";

export function textoPresenca(recurso: Recurso, linha: Linha): string {
  if (recurso === "contexto") return linha.presente ? "Sim" : "Não";
  // Ausente na WebView não prova que o sistema não tenha o recurso.
  return linha.presente ? "Presente" : "Ausente na WebView";
}

export function textoTentativa(tentativa: Tentativa): string {
  switch (tentativa) {
    case "nao-testado":
      return "Não testado";
    case "aguardando":
      return "Aguardando resposta";
    case "em-andamento":
      return "Em andamento";
    case "testado":
      return "Testado";
  }
}

function textoSinal(recurso: Captura, sinal: Sinal): string {
  const audio = recurso === "microfone";
  switch (sinal) {
    case "aguardando":
      return audio ? "observando o som…" : "esperando quadros…";
    case "observado":
      return audio ? "som observado" : "quadros observados";
    case "sem-sinal":
      return audio
        ? "nenhum som observado em 5 segundos (silêncio, microfone mudo ou sem sinal; não é erro)"
        : "nenhum quadro observado em 5 segundos (não dá para saber a causa)";
  }
}

export function textoResultado(recurso: Recurso, resultado: Resultado | null): string {
  if (resultado === null) return "—";
  switch (resultado.tipo) {
    case "contagens":
      return (
        `${resultado.microfones} entrada(s) de som, ${resultado.saidas} saída(s) de som, ${resultado.cameras} câmera(s). ` +
        "Antes de permitir o acesso, a lista pode vir incompleta."
      );
    case "trilha": {
      const captura = recurso as Captura;
      const inicio = {
        aberta: "Trilha aberta",
        parada: "Parada por você",
        interrompida: "Interrompida: a fonte foi encerrada fora do app",
      }[resultado.situacao];
      return `${inicio}; ${textoSinal(captura, resultado.sinal)}.`;
    }
    case "recusada":
      return "Recusado ou cancelado. A WebView não informa se foi você, o sistema ou uma regra da própria WebView.";
    case "cancelada":
      return resultado.antesDoPedido
        ? "Cancelado no app. Nada foi pedido à WebView."
        : "Cancelado no app antes da resposta. Se a permissão chegar depois, a captura é parada na hora.";
    case "nao-autorizado":
      return "O app não registrou a autorização. Nada foi pedido à WebView.";
    case "expirada":
      return "A autorização venceu antes de abrir o seletor. Nada foi pedido à WebView.";
    case "sem-dispositivo":
      return "Nenhum dispositivo compatível encontrado.";
    case "indisponivel":
      return "O dispositivo existe, mas não pôde ser aberto (pode estar em uso por outro programa).";
    case "erro-previa":
      return resultado.codigo === 4
        ? "Erro de vídeo 4. A WebView não conseguiu reproduzir a fonte. Captura encerrada."
        : `A prévia falhou (código ${resultado.codigo}). Captura encerrada.`;
    case "sem-trilha":
      return "A resposta chegou sem trilha de mídia utilizável.";
    case "erro":
      return `Falhou com ${resultado.nome}. Não dá para saber a causa só por esta tela.`;
  }
}

const NOME_CAPTURA: Record<Captura, string> = { microfone: "o microfone", camera: "a câmera", tela: "a tela" };

export function textoCaptura(recurso: Captura, fase: FaseCaptura): string {
  const nome = NOME_CAPTURA[recurso];
  switch (fase) {
    case "confirmando":
      return `Permitir que o diagnóstico use ${nome} uma vez? Vale só para esta tentativa e só para este recurso.`;
    case "autorizando":
      return "Registrando a autorização no app…";
    case "pronta":
      return (
        "Autorizado uma vez. Ao abrir o seletor, o sistema mostra a escolha dele: escolha uma janela sem dados pessoais. " +
        "Se não abrir em 25 segundos, a autorização vence."
      );
    case "aguardando":
      return `Aguardando a resposta da WebView ou do sistema para ${nome}. Isso ainda não é um sucesso.`;
    case "ativa":
      return `Capturando ${nome} agora. Nada é gravado nem enviado.`;
  }
}

const DECISOES: Record<string, string> = {
  permitido: "permitido",
  "sem-autorizacao": "recusado (sem autorização)",
  expirada: "recusado (autorização vencida)",
  "tipo-diferente": "recusado (tipo diferente do confirmado)",
  "janela-invalida": "recusado (janela inesperada)",
  "origem-invalida": "recusado (origem inesperada)",
  "nao-midia": "recusado (não é mídia)",
};

const TIPOS: Record<string, string> = { microfone: "microfone", camera: "câmera", tela: "tela", outro: "outro tipo" };

// O que o tratador nativo viu. Não diz a causa quando não há evidência.
export function textoRust(relato: RelatoRust | null): string | null {
  if (relato === null) return null;
  switch (relato.estado) {
    case "sem-tratador":
      return "App: sem tratador nativo nesta plataforma; a WebView decide sozinha.";
    case "autorizacao-recusada":
      return `App: autorização não registrada (${DECISOES[relato.motivo] ?? relato.motivo}).`;
    case "consultando":
      return "App: conferindo o que chegou ao tratador…";
    case "nao-chegou":
      return "App: nenhum pedido chegou ao tratador nesta tentativa. A resposta veio antes dele; a causa não é conhecida.";
    case "chegou":
      return (
        "App: pedido recebido pelo tratador — " +
        relato.pedidos
          .map((p) => `${TIPOS[p.tipo] ?? p.tipo}: ${DECISOES[p.decisao] ?? p.decisao}${p.daTentativa ? "" : " (fora desta tentativa)"}`)
          .join("; ") +
        "."
      );
    case "erro-consulta":
      return "App: não foi possível conferir o tratador nesta tentativa.";
  }
}
