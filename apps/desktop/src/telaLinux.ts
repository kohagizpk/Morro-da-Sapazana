// Live no app Linux: o WebKit não entrega quadros da captura de tela, então o
// Rust captura (portal + PipeWire) e manda JPEGs; aqui viram um vídeo de canvas.
import { Channel, invoke } from "@tauri-apps/api/core";

export async function capturarTela(monitor: boolean): Promise<MediaStream> {
  const canvas = document.createElement("canvas");
  const contexto = canvas.getContext("2d");
  if (contexto === null) throw new Error("sem-canvas");
  canvas.width = 2;
  canvas.height = 2;
  let ocupado = false;
  let ultima: ImageBitmap | null = null;
  let primeiroQuadro: () => void = () => {};
  const chegou = new Promise<void>((resolver) => {
    primeiroQuadro = resolver;
  });
  const canal = new Channel<ArrayBuffer>((jpeg) => {
    if (ocupado) return; // decodificação atrasada: descarta o quadro
    ocupado = true;
    createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }))
      .then((imagem) => {
        if (canvas.width !== imagem.width || canvas.height !== imagem.height) {
          canvas.width = imagem.width;
          canvas.height = imagem.height;
        }
        contexto.drawImage(imagem, 0, 0);
        ultima?.close();
        ultima = imagem;
        primeiroQuadro();
      })
      .catch(() => {})
      .finally(() => {
        ocupado = false;
      });
  });
  await invoke("tela_iniciar", { monitor, canal });
  // O WebKit não acompanha o canvas mudar de tamanho depois do captureStream:
  // só cria a trilha com o primeiro quadro já desenhado.
  // Tela parada não gera quadro novo; repintar mantém o vídeo vivo para quem entra depois.
  const repintar = setInterval(() => ultima && contexto.drawImage(ultima, 0, 0), 250);
  const prazo = new Promise<never>((_, recusar) => setTimeout(() => recusar(new Error("sem-quadro")), 8000));
  try {
    await Promise.race([chegou, prazo]);
  } catch (erro) {
    clearInterval(repintar);
    void invoke("tela_parar").catch(() => {});
    throw erro;
  }
  const origem = canvas.captureStream(20);
  // Este WebKit não desenha um <video> ligado direto a um canvas (fica preto),
  // mas desenha o que vem pelo WebRTC: dá uma volta por uma ligação interna.
  const envia = new RTCPeerConnection();
  const recebe = new RTCPeerConnection();
  envia.onicecandidate = (e) => e.candidate && void recebe.addIceCandidate(e.candidate);
  recebe.onicecandidate = (e) => e.candidate && void envia.addIceCandidate(e.candidate);
  const volta = new Promise<MediaStreamTrack>((resolver) => {
    recebe.ontrack = (e) => resolver(e.track);
  });
  envia.addTrack(origem.getVideoTracks()[0], origem);
  await envia.setLocalDescription(await envia.createOffer());
  await recebe.setRemoteDescription(envia.localDescription as RTCSessionDescriptionInit);
  await recebe.setLocalDescription(await recebe.createAnswer());
  await envia.setRemoteDescription(recebe.localDescription as RTCSessionDescriptionInit);
  const trilha = await volta;
  const fluxo = new MediaStream([trilha]);
  const parar = trilha.stop.bind(trilha);
  // Parar a trilha (botão da Live) também fecha a captura no sistema.
  trilha.stop = () => {
    parar();
    clearInterval(repintar);
    envia.close();
    recebe.close();
    ultima?.close();
    ultima = null;
    canal.onmessage = () => {};
    void invoke("tela_parar").catch(() => {});
  };
  return fluxo;
}
