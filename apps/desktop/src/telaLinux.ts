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
      })
      .catch(() => {})
      .finally(() => {
        ocupado = false;
      });
  });
  await invoke("tela_iniciar", { monitor, canal });
  const fluxo = canvas.captureStream(20);
  const trilha = fluxo.getVideoTracks()[0];
  // Tela parada não gera quadro novo; repintar mantém o vídeo vivo para quem entra depois.
  const repintar = setInterval(() => ultima && contexto.drawImage(ultima, 0, 0), 250);
  const parar = trilha.stop.bind(trilha);
  // Parar a trilha (botão da Live) também fecha a captura no sistema.
  trilha.stop = () => {
    parar();
    clearInterval(repintar);
    ultima?.close();
    ultima = null;
    canal.onmessage = () => {};
    void invoke("tela_parar").catch(() => {});
  };
  return fluxo;
}
