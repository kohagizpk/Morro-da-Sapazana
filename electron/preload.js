// Ponte para a página: só a lista de aplicativos com som e a captura de um deles.
const { contextBridge, ipcRenderer } = require("electron");

let ouvinte = null;
const soltar = () => {
  if (ouvinte) ipcRenderer.off("audio:quadro", ouvinte);
  ouvinte = null;
};

contextBridge.exposeInMainWorld("sapazanaNativo", {
  listar: () => ipcRenderer.invoke("audio:listar"),
  async transmitir(opcao, aoQuadro) {
    soltar();
    ouvinte = (_e, b) => aoQuadro(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    ipcRenderer.on("audio:quadro", ouvinte);
    await ipcRenderer.invoke("audio:transmitir", opcao);
  },
  parar() {
    soltar();
    return ipcRenderer.invoke("audio:parar");
  },
});
