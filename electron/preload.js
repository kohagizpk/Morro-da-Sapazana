// Ponte para a página: a atualização do app (Linux e Windows) e, só no Linux, a
// lista de aplicativos com som e a captura de um deles para a Live.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("sapazanaApp", {
  // null: nada novo. { atual, nova, modo }: "pasta" e "instalador" atualizam com um clique.
  verificarAtualizacao: () => ipcRenderer.invoke("app:verificar"),
  async instalarAtualizacao(aoProgresso) {
    const ouvir = (_e, porcento) => aoProgresso(porcento);
    ipcRenderer.on("app:progresso", ouvir);
    try {
      await ipcRenderer.invoke("app:instalar");
    } finally {
      ipcRenderer.off("app:progresso", ouvir);
    }
  },
  // Só no Windows: o que dá para transmitir na Live. [{ id, nome, previa: PNG ou null }]
  ...(process.platform === "linux"
    ? {}
    : {
        listarTelas: (tipo) => ipcRenderer.invoke("tela:listar", tipo),
        escolherTela: (id) => ipcRenderer.invoke("tela:escolher", id),
      }),
});

if (process.platform === "linux") {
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
      const atual = ouvinte;
      try {
        await ipcRenderer.invoke("audio:transmitir", opcao);
      } catch (erro) {
        if (ouvinte === atual) soltar();
        throw erro;
      }
    },
    parar() {
      soltar();
      return ipcRenderer.invoke("audio:parar");
    },
  });
}
