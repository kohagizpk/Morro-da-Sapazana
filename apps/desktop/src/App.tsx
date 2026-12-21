import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { CHAVE_RENOVACAO, cofreDoNavegador, exclusivoEntreAbas } from "./cofre";
import { renovarSessao, sairDaSessao, URL_TEMPO_REAL, listarAmigos, listarSolicitacoesAmizade, enviarSolicitacaoAmizade, responderSolicitacaoAmizade, enviarMensagem, listarMensagens, excluirConta, listarSilenciados, aceitarConvite, gerarConvite, listarConvites, revogarConvite, alterarPerfil, criarCanal, renomearCanal, listarCanais, consultarConta, consultarPerfil, criarServidor, listarServidores } from "./api";
import FormularioCredenciais, { TELAS, type Aviso, type Modo } from "./componentes/FormularioCredenciais";
// A tela principal só baixa depois do login: a tela de entrada fica leve.
const TelaServidores = lazy(() => import("./componentes/TelaServidores"));
import TelaEntrada from "./componentes/TelaEntrada";
import { avisoDeFim } from "./mensagens";
import { GerenciadorSessao } from "./sessao";
import { aplicarTema, lerTemaSalvo, salvarTema, type Tema } from "./tema";

// Qual formulário está aberto. "versao" muda a cada troca e vira a key do
// formulário: assim ele é recriado limpo, mesmo voltando para o mesmo modo.
interface Entrada {
  modo: Modo;
  versao: number;
  foco: "nome" | "senha" | null;
  nomeInicial?: string;
  avisoInicial?: Aviso;
}

export default function App() {
  const [tema, setTema] = useState<Tema>(lerTemaSalvo);
  // Sempre abre no login. Tudo isto fica só na memória (nada é salvo).
  const [entrada, setEntrada] = useState<Entrada>({ modo: "login", versao: 0, foco: null });
  // Fim do prazo de cada limite (429), separado por operação: um não trava o
  // outro, e sair da conta não os reinicia.
  const [bloqueios, setBloqueios] = useState<Record<Modo, number | null>>({ login: null, cadastro: null });

  // A sessão (com o token) vive só neste objeto, na memória. Quando ela acaba
  // por qualquer motivo, o login volta limpo, com o aviso do motivo.
  const [gerenciador] = useState(
    () =>
      new GerenciadorSessao({
        excluirConta,
        listarSilenciados,
        consultar: (token, { sinal }) => consultarConta(token, { sinal }),
        consultarPerfil: (token, { sinal }) => consultarPerfil(token, { sinal }),
        alterarPerfil: (token, campos, { sinal }) => alterarPerfil(token, campos, { sinal }),
        listarServidores: (token, { sinal }) => listarServidores(token, { sinal }),
        criarServidor: (token, nome, { sinal }) => criarServidor(token, nome, { sinal }),
        listarConvites, gerarConvite, revogarConvite, aceitarConvite,
        listarCanais, criarCanal, renomearCanal,
        listarMensagens, enviarMensagem,
        listarAmigos, listarSolicitacoesAmizade, enviarSolicitacaoAmizade, responderSolicitacaoAmizade,
        renovar: (codigo, { sinal }) => renovarSessao(codigo, { sinal }),
        sairNoServidor: (codigo) => sairDaSessao(codigo),
        // Web e app de computador: o login sobrevive a fechar o app.
        cofre: cofreDoNavegador,
        exclusivo: exclusivoEntreAbas,
        abrirSocket: (url) => new WebSocket(url),
        urlTempoReal: URL_TEMPO_REAL,
        aoEncerrar: (motivo) =>
          setEntrada((atual) => ({
            modo: "login",
            versao: atual.versao + 1,
            foco: "nome",
            avisoInicial: avisoDeFim(motivo) ?? undefined,
          })),
      }),
  );
  const sessao = useSyncExternalStore(gerenciador.assinar, gerenciador.estado);
  const perfil = useSyncExternalStore(gerenciador.assinar, gerenciador.perfil);
  const servidores = useSyncExternalStore(gerenciador.assinar, gerenciador.servidores);
  const canais = useSyncExternalStore(gerenciador.assinar, gerenciador.canais);
  const conversa = useSyncExternalStore(gerenciador.assinar, gerenciador.conversas.estado);
  const bloqueioEnvio = useSyncExternalStore(gerenciador.assinar, gerenciador.conversas.bloqueio);
  const conversaDaChamada = useSyncExternalStore(gerenciador.assinar, gerenciador.conversaDaChamada.estado);
  const naoLidas = useSyncExternalStore(gerenciador.assinar, gerenciador.naoLidas);
  const silenciados = useSyncExternalStore(gerenciador.assinar, gerenciador.silenciados);
  const tempoReal = useSyncExternalStore(gerenciador.assinar, gerenciador.tempoReal);
  const amizades = useSyncExternalStore(gerenciador.assinar, gerenciador.amizades.estado);
  const bloqueioAmizade = useSyncExternalStore(gerenciador.assinar, gerenciador.amizades.bloqueio);
  // Sem usar o valor: só faz esta tela redesenhar a cada novidade da chamada.
  useSyncExternalStore(gerenciador.assinar, gerenciador.versaoDaChamada);
  // Diagnóstico de mídia aberto? A cada retorno, o foco volta ao atalho.
  const { modo } = entrada;

  // Conferir o prazo ao retomar, mesmo nos 30 s após uma confirmação.
  useEffect(() => {
    const aoFocar = () => gerenciador.retomar();
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === "visible") gerenciador.retomar();
    };
    // Web: entra sozinho com o login guardado (no StrictMode, de novo depois do destruir).
    gerenciador.restaurar();
    const aoMudarLogin = (evento: StorageEvent) => {
      if (evento.key === CHAVE_RENOVACAO || evento.key === null) gerenciador.conferirLoginCompartilhado();
    };
    window.addEventListener("storage", aoMudarLogin);
    window.addEventListener("focus", aoFocar);
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    return () => {
      gerenciador.destruir();
      window.removeEventListener("storage", aoMudarLogin);
      window.removeEventListener("focus", aoFocar);
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
    };
  }, [gerenciador]);

  function mudarTema(novo: Tema) {
    setTema(novo);
    aplicarTema(novo);
    salvarTema(novo);
  }

  function trocarDeTela() {
    setEntrada((atual) => ({
      modo: atual.modo === "login" ? "cadastro" : "login",
      versao: atual.versao + 1,
      foco: "nome",
    }));
  }

  // Conta criada: abre o login com o nome devolvido pelo servidor, senha
  // vazia e cursor na senha. Não entra sozinho.
  function contaCriada(username: string) {
    setEntrada((atual) => ({
      modo: "login",
      versao: atual.versao + 1,
      foco: "senha",
      nomeInicial: username,
      avisoInicial: { tipo: "sucesso", texto: "Conta criada. Entre com sua senha." },
    }));
  }

  function registrarLimite(operacao: Modo, segundos: number | null) {
    if (segundos === null) return;
    setBloqueios((atual) => ({ ...atual, [operacao]: Date.now() + segundos * 1000 }));
  }

  if (sessao.fase !== "fora") {
    return (
      <Suspense fallback={null}>
      <TelaServidores
        aoExcluir={(senha) => gerenciador.excluirConta(senha)}
        aoTrocarSenha={(atual, nova) => gerenciador.trocarSenha(atual, nova)}
        convites={gerenciador}
        acoesCanais={gerenciador}
        canais={canais}
        acoesConversa={gerenciador.conversas}
        conversa={conversa}
        chatDaChamada={{ estado: conversaDaChamada, acoes: gerenciador.conversaDaChamada }}
        naoLidas={naoLidas}
        silenciados={silenciados}
        silenciar={gerenciador.silenciar}
        marcarLido={gerenciador.marcarLido}
        bloqueioEnvio={bloqueioEnvio}
        definirPresenca={gerenciador.definirPresenca}
        tempoReal={tempoReal}
        aoReconectar={() => gerenciador.reconectarTempoReal()}
        contatos={gerenciador}
        acoesAmizades={gerenciador.amizades}
        amizades={amizades}
        bloqueioAmizade={bloqueioAmizade}
        sessao={sessao}
        perfil={perfil}
        servidores={servidores}
        tema={tema}
        aoMudarTema={mudarTema}
        aoTentarNovamente={() => gerenciador.tentarNovamente()}
        aoCarregarPerfil={() => gerenciador.carregarPerfil()}
        aoSalvarPerfil={(campos) => gerenciador.salvarPerfil(campos)}
        aoCarregarServidores={() => gerenciador.carregarServidores()}
        aoCriarServidor={(nome) => gerenciador.criarServidor(nome)}
        aoSair={() => gerenciador.sair()}
        imagens={gerenciador}
        chamada={gerenciador.chamada}
      />
      </Suspense>
    );
  }

  return (
      <TelaEntrada
        titulo={TELAS[modo].titulo}
        subtitulo={TELAS[modo].subtitulo}
        tema={tema}
        aoMudarTema={mudarTema}
      >
        <FormularioCredenciais
          key={entrada.versao}
          modo={modo}
          aoTrocarModo={trocarDeTela}
          aoContaCriada={contaCriada}
          aoEntrar={(dados) => gerenciador.iniciar(dados)}
          bloqueadoAte={bloqueios[modo]}
          aoLimitar={(segundos) => registrarLimite(modo, segundos)}
          focoInicial={entrada.foco}
          nomeInicial={entrada.nomeInicial}
          avisoInicial={entrada.avisoInicial}
        />
      </TelaEntrada>
  );
}
