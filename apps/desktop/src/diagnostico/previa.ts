// Só observa a reprodução local. Não lê pixels nem identifica a fonte.
export function conectarPrevia(video: HTMLVideoElement, fluxo: MediaStream, informar: (texto: string) => void, aoFalhar: (codigo: number) => void) {
  let ativa = true;
  let quadro = false;
  let erro = "";
  let callback: number | undefined;
  const trilha = fluxo.getVideoTracks()[0];
  const atualizar = () => {
    if (!ativa) return;
    const tamanho = video.videoWidth ? `${video.videoWidth} × ${video.videoHeight}` : "sem dimensões";
    const estado = trilha?.muted ? "fonte sem sinal" : video.paused ? "pausado" : "em reprodução";
    informar(`${erro || estado} · ${tamanho} · ${quadro ? "quadro apresentado" : "sem quadro confirmado"}`);
  };
  const falhou = () => {
    if (!ativa || video.srcObject !== fluxo || !video.error) return;
    aoFalhar(video.error.code);
  };
  video.muted = true;
  video.playsInline = true;
  video.addEventListener("error", falhou);
  video.srcObject = fluxo;
  if (typeof video.requestVideoFrameCallback === "function") {
    callback = video.requestVideoFrameCallback(() => {
      quadro = true;
      atualizar();
    });
  }
  const reproduzir = () => {
    erro = "";
    void video.play().catch((e: unknown) => {
      if (!ativa) return;
      erro = e instanceof DOMException ? e.name : "Falha ao iniciar a prévia";
      atualizar();
    });
  };
  reproduzir();
  atualizar();
  const timer = setInterval(() => {
    if (!quadro) {
      const qualidade = video.getVideoPlaybackQuality?.();
      if (qualidade && qualidade.totalVideoFrames > qualidade.droppedVideoFrames && video.readyState >= 2) quadro = true;
    }
    atualizar();
  }, 500);
  return {
    reproduzir,
    temQuadro: () => quadro,
    fechar() {
      if (!ativa) return;
      ativa = false;
      clearInterval(timer);
      if (callback !== undefined) video.cancelVideoFrameCallback?.(callback);
      video.removeEventListener("error", falhou);
      video.pause();
      video.srcObject = null;
    },
  };
}
