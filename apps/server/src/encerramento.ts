// Encerramento único do servidor: Ctrl+C (SIGINT), SIGTERM ou falha ao abrir
// a porta. Pedidos repetidos esperam o primeiro: o banco fecha uma vez só.
interface Fechavel {
  close(): Promise<unknown>;
}

export function criarEncerramento(app: Fechavel, sair: (codigo: number) => void): (codigo: number) => Promise<void> {
  let emAndamento: Promise<void> | undefined;
  return (codigo) => {
    if (emAndamento !== undefined) {
      console.log("O servidor já está sendo encerrado. Aguarde…");
      return emAndamento;
    }
    emAndamento = Promise.resolve()
      .then(() => app.close()) // também fecha o banco de dados
      .then(
        () => sair(codigo),
        (erro: unknown) => {
          // Só o tipo do erro: a mensagem pode trazer detalhes internos.
          console.error(`Erro ao encerrar o servidor (${erro instanceof Error ? erro.name : "desconhecido"}).`);
          sair(1);
        },
      );
    return emAndamento;
  };
}
