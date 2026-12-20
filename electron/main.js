// App do Linux e do Windows em Electron: uma janela que abre a versão web (a
// mesma do site), com o Chromium dentro para a captura de tela e o som da Live.
// - Linux: tela pelo portal do sistema; som pelo PipeWire (audio.js), todo o som
//   ou o de um aplicativo, sempre sem o do próprio app (as vozes da chamada).
// - Windows: tela inteira principal; som do sistema sem o do próprio app pelo
//   modo "loopbackWithoutChrome" do Chromium (não documentado no Electron).
const { app, BrowserWindow, desktopCapturer, ipcMain, session, shell } = require("electron");
const path = require("node:path");
const LINUX = process.platform === "linux";
const audio = LINUX ? require("./audio.js") : null;

const SITE = process.env.SAPAZANA_URL || "https://morro-da-sapazana.vercel.app/app/";
const ORIGEM = new URL(SITE).origin;

// Wayland nativo + captura de tela pelo portal + som do sistema sem as vozes do próprio app.
if (process.platform === "linux") app.commandLine.appendSwitch("ozone-platform-hint", "auto");
app.commandLine.appendSwitch("enable-features", "WebRTCPipeWireCapturer");

// URL inválida conta como de fora.
const doSiteUrl = (url) => {
  try {
    return new URL(url).origin === ORIGEM;
  } catch {
    return false;
  }
};
const daPagina = (wc) => doSiteUrl(wc.getURL());

app.whenReady().then(() => {
  const sessao = session.defaultSession;
  // Só a nossa página usa microfone, câmera e tela.
  sessao.setPermissionRequestHandler((wc, permissao, ok) => ok(daPagina(wc) && ["media", "display-capture", "fullscreen"].includes(permissao)));
  sessao.setPermissionCheckHandler((wc, permissao) => daPagina(wc) && ["media", "display-capture", "fullscreen"].includes(permissao));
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

  // Só a nossa página fala com o som da Live (só no Linux).
  if (audio) {
    const doSite = (e) => e.senderFrame && doSiteUrl(e.senderFrame.url);
    ipcMain.handle("audio:listar", (e) => (doSite(e) ? audio.listar() : []));
    ipcMain.handle("audio:transmitir", (e, opcao) => {
      if (!doSite(e) || !Number.isInteger(opcao)) throw new Error("recusado");
      audio.transmitir(opcao, (quadro) => !e.sender.isDestroyed() && e.sender.send("audio:quadro", quadro));
    });
    ipcMain.handle("audio:parar", () => audio.parar());
  }

  const janela = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: "#0e0e10",
    autoHideMenuBar: true,
    title: "Morro da Sapazana",
    webPreferences: { preload: LINUX ? path.join(__dirname, "preload.js") : undefined, contextIsolation: true, sandbox: true },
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
