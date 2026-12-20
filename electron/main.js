// App do Linux e do Windows em Electron: uma janela que abre a versão web (a
// mesma do site), com o Chromium dentro para a captura de tela e o som da Live.
// - Linux: tela pelo portal do sistema; som pelo PipeWire (audio.js), todo o som
//   ou o de um aplicativo, sempre sem o do próprio app (as vozes da chamada).
// - Windows: tela inteira principal; som do sistema sem o do próprio app pelo
//   modo "loopbackWithoutChrome" do Chromium (não documentado no Electron).
const { app, dialog, BrowserWindow, desktopCapturer, ipcMain, session, shell } = require("electron");
const path = require("node:path");
const LINUX = process.platform === "linux";
const audio = LINUX ? require("./audio.js") : null;
const atualizacao = require("./atualizacao.js");

const SITE = (!app.isPackaged && process.env.SAPAZANA_URL) || "https://morro-da-sapazana.vercel.app/app/";
const ORIGEM = new URL(SITE).origin;

// Wayland nativo + captura de tela pelo portal + som do sistema sem as vozes do próprio app.
if (LINUX) {
  app.commandLine.appendSwitch("ozone-platform-hint", "auto");
  // Mais leve no Linux (medido numa call: 237 → 174 MB, 5 → 3 processos): rede e som
  // do Chromium dentro do processo principal, e a tela composta pelo processador.
  // A placa de vídeo continua decodificando câmera e Live.
  app.commandLine.appendSwitch("enable-features", "WebRTCPipeWireCapturer,NetworkServiceInProcess2");
  app.commandLine.appendSwitch("disable-features", "AudioServiceOutOfProcess,WebRtcAllowInputVolumeAdjustment");
  app.commandLine.appendSwitch("disable-gpu-compositing");
} else {
  app.commandLine.appendSwitch("enable-features", "WebRTCPipeWireCapturer");
  app.commandLine.appendSwitch("disable-features", "WebRtcAllowInputVolumeAdjustment");
}

// URL inválida conta como de fora.
const doSiteUrl = (url) => {
  try {
    return new URL(url).origin === ORIGEM;
  } catch {
    return false;
  }
};
// wc pode vir nulo (verificações que não são de uma página, como as do próprio Chromium).
const daPagina = (wc) => wc != null && doSiteUrl(wc.getURL());

app.whenReady().then(() => {
  // Atalhos gerados por instaladores antigos podem desativar o isolamento.
  if (app.commandLine.hasSwitch("no-sandbox")) {
    dialog.showErrorBox("Morro da Sapazana", "Reinstale o app pelo instalador atualizado ou use a versão web. O isolamento do Chromium está desativado.");
    app.quit();
    return;
  }
  const sessao = session.defaultSession;
  // Só a nossa página (nunca um quadro externo embutido) usa microfone, câmera e tela.
  const permissaoAceita = (permissao) => ["media", "display-capture", "fullscreen"].includes(permissao);
  sessao.setPermissionRequestHandler((wc, permissao, ok, detalhes) =>
    ok(daPagina(wc) && (!detalhes?.requestingUrl || doSiteUrl(detalhes.requestingUrl)) && permissaoAceita(permissao)),
  );
  sessao.setPermissionCheckHandler((wc, permissao, origem) =>
    daPagina(wc) && (!origem || doSiteUrl(origem)) && permissaoAceita(permissao),
  );
  // O seletor da tela é o do sistema (portal); aqui só entregamos o que foi escolhido.
  // No Windows não há seletor do sistema: vai a tela principal.
  sessao.setDisplayMediaRequestHandler(async (pedido, responder) => {
    try {
      const [fonte] = await desktopCapturer.getSources({ types: LINUX ? ["screen", "window"] : ["screen"] });
      // No Linux o som vai por audio.js; no Windows, o do sistema menos o nosso.
      const som = !LINUX && pedido.audioRequested ? { audio: "loopbackWithoutChrome" } : {};
      responder(fonte ? { video: fonte, ...som } : {});
    } catch {
      responder({});
    }
  });

  const doSite = (e) => e.senderFrame && doSiteUrl(e.senderFrame.url);
  // Atualização com um clique (só a nossa página pede).
  atualizacao.limpar();
  ipcMain.handle("app:verificar", (e) => (doSite(e) ? atualizacao.verificar().catch(() => null) : null));
  ipcMain.handle("app:instalar", async (e) => {
    if (!doSite(e)) throw new Error("recusado");
    await atualizacao.instalar((porcento) => !e.sender.isDestroyed() && e.sender.send("app:progresso", porcento));
  });

  // Só a nossa página fala com o som da Live (só no Linux).
  if (audio) {
    ipcMain.handle("audio:listar", (e) => (doSite(e) ? audio.listar() : []));
    ipcMain.handle("audio:transmitir", (e, opcao) => {
      if (!doSite(e) || !Number.isInteger(opcao)) throw new Error("recusado");
      return audio.transmitir(opcao, (quadro) => !e.sender.isDestroyed() && e.sender.send("audio:quadro", quadro));
    });
    ipcMain.handle("audio:parar", (e) => {
      if (doSite(e)) audio.parar();
    });
  }

  const janela = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: "#0e0e10",
    autoHideMenuBar: true,
    title: "Morro da Sapazana",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true },
  });
  janela.webContents.on("did-start-navigation", () => audio?.parar());
  janela.loadURL(SITE);
  // Links para fora do site abrem no navegador do sistema.
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  const soDoSite = (e, url) => {
    if (doSiteUrl(url)) return;
    e.preventDefault();
    if (/^https?:/.test(url)) void shell.openExternal(url);
  };
  janela.webContents.on("will-navigate", soDoSite);
  // Um redirecionamento do servidor também não pode levar a janela para fora.
  janela.webContents.on("will-redirect", soDoSite);
});

app.on("window-all-closed", () => {
  audio?.parar();
  app.quit();
});
