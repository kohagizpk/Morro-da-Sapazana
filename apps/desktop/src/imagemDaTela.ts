// O WebKitGTK de alguns sistemas Linux (portal do wlroots) abre a captura de
// tela mas nunca entrega um quadro: a Live "começa" e ninguém vê nada. Espera o
// primeiro quadro antes de transmitir. O vídeo fica no canto, quase invisível,
// porque o WebKit suspende um vídeo que não aparece na janela.
export function chegamQuadros(fluxo: MediaStream, espera = 6000): Promise<boolean> {
  return new Promise((resolver) => {
    const video = document.createElement("video");
    video.muted = true;
    video.srcObject = fluxo;
    video.style.cssText =
      "position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none";
    document.body.append(video);
    const fim = (ok: boolean) => {
      clearTimeout(prazo);
      video.remove();
      video.srcObject = null;
      resolver(ok);
    };
    const prazo = setTimeout(() => fim(false), espera);
    video.requestVideoFrameCallback(() => fim(true));
    void video.play().catch(() => {});
  });
}
