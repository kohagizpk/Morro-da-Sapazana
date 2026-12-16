// Tela "Diagnóstico de mídia" (1.1e.1). Só em desenvolvimento, dentro do
// Tauri: o App carrega este módulo apenas quando import.meta.env.DEV é
// verdadeiro, e a compilação de produção o remove.
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, Check, Circle, Mic, MonitorUp, Square, Video, X } from "lucide-react";
import SeletorTema from "../componentes/SeletorTema";
import type { Tema } from "../tema";
import {
  DiagnosticoMidia,
  falhaAoAutorizar,
  lerAmbiente,
  pedidosRust,
  RECURSOS,
  type Autorizador,
  type Captura,
  type CriarSonda,
  type Recurso,
  type Sonda,
} from "./midia";
import {
  NOMES,
  NOTA_TELA,
  SO_DETECCAO,
  textoCaptura,
  textoPresenca,
  textoResultado,
  textoRust,
  textoTentativa,
} from "./textos";
import { conectarPrevia } from "./previa";
import SecaoAudioLive from "./SecaoAudioLive";
import "./diagnostico.css";

interface Props {
  tema: Tema;
  aoMudarTema: (tema: Tema) => void;
  aoVoltar: () => void;
}

// Nível mínimo (RMS) para dizer que houve som: cerca de -40 dBFS.
const LIMIAR_SOM = 0.01;

const ACOES: Record<Captura, { rotulo: string; Icone: typeof Mic }> = {
  microfone: { rotulo: "Testar microfone", Icone: Mic },
  camera: { rotulo: "Testar câmera", Icone: Video },
  tela: { rotulo: "Testar tela", Icone: MonitorUp },
};

// Fala com o tratador nativo (src-tauri/src/diagnostico_midia.rs). Ele só
// existe no Linux em desenvolvimento; nas outras plataformas o comando não
// existe e a WebView decide sozinha.
const AUTORIZADOR_TAURI: Autorizador = {
  async autorizar(recurso) {
    try {
      const tentativa = await invoke<number>("diagnostico_autorizar", { recurso });
      return typeof tentativa === "number" ? { tipo: "autorizado", tentativa } : { tipo: "recusado", motivo: "erro" };
    } catch (erro) {
      return falhaAoAutorizar(erro);
    }
  },
  async encerrar(tentativa) {
    return pedidosRust(await invoke<unknown>("diagnostico_encerrar", { tentativa }));
  },
};

export default function TelaDiagnostico({ tema, aoMudarTema, aoVoltar }: Props) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const previa = useRef<HTMLVideoElement>(null);
  const player = useRef<ReturnType<typeof conectarPrevia> | null>(null);
  const [relato, setRelato] = useState("");
  const botaoParar = useRef<HTMLButtonElement>(null);
  const botoes = useRef<Partial<Record<Captura, HTMLButtonElement | null>>>({});
  // AudioContext criado no clique (gesto da pessoa), para a WebView não o
  // deixar suspenso. Ele só mede: nunca é ligado à saída de som.
  const audioPreparado = useRef<AudioContext | null>(null);

  const [diagnostico] = useState(() => {
    const criarSonda: CriarSonda = (recurso, fluxo) =>
      recurso === "microfone" ? sondaDeSom(fluxo as MediaStream, audioPreparado) : {
        amostra: () => ({ nivel: null, sinal: player.current?.temQuadro() ?? false }),
        fechar: () => { player.current?.fechar(); player.current = null; },
      };
    // Ao abrir, só confere se as APIs existem. Nada pede permissão aqui.
    return new DiagnosticoMidia({ ambiente: lerAmbiente(), criarSonda, autorizador: AUTORIZADOR_TAURI });
  });
  const estado = useSyncExternalStore(diagnostico.assinar, diagnostico.estado);
  const { captura, linhas, listando } = estado;
  const idPergunta = useId();

  // Foco no título ao abrir.
  useEffect(() => {
    titulo.current?.focus();
  }, []);

  // Fechar a janela ou desmontar a tela libera tudo.
  useEffect(() => {
    const aoSair = () => {
      diagnostico.destruir();
      fecharAudioPreparado(audioPreparado);
    };
    window.addEventListener("pagehide", aoSair);
    return () => {
      window.removeEventListener("pagehide", aoSair);
      aoSair();
    };
  }, [diagnostico]);

  // Sem captura, nenhum AudioContext pode ficar aberto (permissão negada,
  // cancelada ou erro antes de a sonda assumir o contexto).
  const recursoAtual = captura?.recurso ?? null;
  useEffect(() => {
    if (recursoAtual === null) fecharAudioPreparado(audioPreparado);
  }, [recursoAtual]);

  // Prévia muda da câmera ou da tela.
  const fluxo = captura?.fluxo ?? null;
  useEffect(() => {
    const video = previa.current;
    if (video === null || fluxo === null || recursoAtual === "microfone") return;
    player.current = conectarPrevia(video, fluxo as MediaStream, setRelato,
      codigo => diagnostico.falhaNaPrevia(fluxo, codigo));
    return () => {
      player.current?.fechar();
      player.current = null;
    };
  }, [diagnostico, fluxo, recursoAtual]);

  // Teclado: a cada fase, o foco vai para Cancelar/Parar (a opção segura);
  // ao terminar, volta ao botão que iniciou a tentativa.
  const fase = captura?.fase ?? null;
  const [demora, setDemora] = useState(false);
  useEffect(() => {
    setDemora(false);
    if (fase !== "aguardando" || recursoAtual !== "tela") return;
    const aviso = setTimeout(() => setDemora(true), 8000);
    return () => clearTimeout(aviso);
  }, [fase, recursoAtual]);
  const [ultimoVideo, setUltimoVideo] = useState<Captura | null>(null);
  const ultimoRecurso = useRef<Captura | null>(null);
  useEffect(() => {
    if (recursoAtual !== null) {
      ultimoRecurso.current = recursoAtual;
      botaoParar.current?.focus();
      botaoParar.current?.closest(".diagnostico__captura")?.scrollIntoView({ block: "nearest" });
    } else if (ultimoRecurso.current !== null) {
      botoes.current[ultimoRecurso.current]?.focus();
      ultimoRecurso.current = null;
    }
  }, [recursoAtual, fase]);

  function iniciar(recurso: Captura) {
    if (captura !== null || !linhas[recurso].presente) return;
    setUltimoVideo(recurso);
    diagnostico.iniciar(recurso);
  }

  function permitirUmaVez() {
    if (captura?.fase !== "confirmando") return;
    if (captura.recurso === "microfone") {
      try {
        audioPreparado.current = new AudioContext();
      } catch {
        audioPreparado.current = null; // a sonda informa a falha
      }
    }
    diagnostico.permitirUmaVez();
  }

  function voltar() {
    diagnostico.destruir();
    fecharAudioPreparado(audioPreparado);
    aoVoltar();
  }

  return (
    <div className="tela-conta diagnostico">
      <header className="tela-conta__topo">
        <button type="button" className="botao-conta" onClick={voltar}>
          <ArrowLeft aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          Voltar
        </button>
        <SeletorTema tema={tema} aoMudar={aoMudarTema} />
      </header>

      <main className="tela-conta__conteudo">
        <section className="diagnostico__coluna" aria-labelledby="titulo-diagnostico">
          <h1 id="titulo-diagnostico" ref={titulo} className="tela-conta__titulo" tabIndex={-1}>
            Diagnóstico de mídia
          </h1>
          <p className="diagnostico__aviso">
            Só em desenvolvimento. Mostra o que esta WebView oferece; não prova que a Live isola a voz da chamada.
            Nada é gravado, enviado ou guardado. Anote no roteiro o sistema e se a sessão é Wayland ou X11.
          </p>

          <div
            className="diagnostico__captura"
            data-ativa={captura !== null}
            onKeyDown={(evento) => {
              if (evento.key === "Escape" && captura !== null && captura.fase !== "ativa") diagnostico.parar();
            }}
          >
            {/* Sempre presente, para o leitor de tela anunciar cada mudança. */}
            <p id={idPergunta} className="diagnostico__indicador" role="status" data-fase={captura?.fase ?? "parado"}>
              {captura !== null && (
                <>
                  <Circle aria-hidden="true" focusable="false" size={12} strokeWidth={0} fill="currentColor" />
                  {textoCaptura(captura.recurso, captura.fase)}
                </>
              )}
            </p>
            {demora && fase === "aguardando" && recursoAtual === "tela" && (
              <p role="status">O pedido de tela continua sem resposta. Se nenhum seletor aparecer, clique em Cancelar. Feche também qualquer seletor do sistema que ficou aberto.</p>
            )}
            {captura !== null && (
              <div className="diagnostico__acoes">
                <button
                  type="button"
                  ref={botaoParar}
                  className={captura.fase === "ativa" ? "botao-conta botao-conta--principal" : "botao-conta"}
                  onClick={() => diagnostico.parar()}
                >
                  {captura.fase === "ativa" ? (
                    <Square aria-hidden="true" focusable="false" size={14} strokeWidth={2} />
                  ) : (
                    <X aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                  )}
                  {captura.fase === "ativa" ? "Parar" : "Cancelar"}
                </button>
                {captura.fase === "confirmando" && (
                  <button
                    type="button"
                    className="botao-conta botao-conta--principal"
                    aria-describedby={idPergunta}
                    onClick={permitirUmaVez}
                  >
                    <Check aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                    Permitir uma vez
                  </button>
                )}
                {captura.fase === "pronta" && (
                  // Chama getDisplayMedia direto no clique, sem esperar nada.
                  <button
                    type="button"
                    className="botao-conta botao-conta--principal"
                    aria-describedby={idPergunta}
                    onClick={() => diagnostico.abrirSeletor()}
                  >
                    <MonitorUp aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                    Abrir seletor do sistema
                  </button>
                )}
              </div>
            )}
          </div>

          {captura?.fase === "ativa" && captura.recurso === "microfone" && (
            <div className="diagnostico__medidor">
              <label htmlFor="medidor-som">Nível do microfone (não toca nos fones)</label>
              <meter id="medidor-som" min={0} max={1} value={Math.min(1, (captura.nivel ?? 0) * 4)} />
            </div>
          )}
          {captura?.fase === "ativa" && captura.recurso !== "microfone" && (
            <>
              <p className="diagnostico__aviso">{relato}</p>
              <video
                ref={previa}
                className="diagnostico__previa"
                muted
                autoPlay
                playsInline
                disablePictureInPicture
                aria-label={captura.recurso === "camera" ? "Prévia muda da câmera" : "Prévia muda da tela"}
              />
              <button type="button" className="botao-conta" onClick={() => player.current?.reproduzir()}>
                Retomar prévia
              </button>
            </>
          )}

          {!captura && ultimoVideo && linhas[ultimoVideo].resultado?.tipo === "erro-previa" && (
            <p role="alert">{textoResultado(ultimoVideo, linhas[ultimoVideo].resultado)}</p>
          )}
          <table className="diagnostico__tabela">
            <caption className="diagnostico__legenda">Recursos da WebView</caption>
            <thead>
              <tr>
                <th scope="col">Recurso</th>
                <th scope="col">API</th>
                <th scope="col">Tentativa</th>
                <th scope="col">Resultado</th>
                <th scope="col">
                  <span className="diagnostico__oculto">Ação</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {RECURSOS.map((recurso) => (
                <LinhaRecurso
                  key={recurso}
                  recurso={recurso}
                  estado={estado}
                  iniciar={iniciar}
                  listar={() => void diagnostico.listarDispositivos()}
                  listando={listando}
                  guardarBotao={(recursoBotao, botao) => {
                    botoes.current[recursoBotao] = botao;
                  }}
                />
              ))}
            </tbody>
          </table>
          <SecaoAudioLive />
        </section>
      </main>
    </div>
  );
}

function LinhaRecurso({
  recurso,
  estado,
  iniciar,
  listar,
  listando,
  guardarBotao,
}: {
  recurso: Recurso;
  estado: ReturnType<DiagnosticoMidia["estado"]>;
  iniciar: (recurso: Captura) => void;
  listar: () => void;
  listando: boolean;
  guardarBotao: (recurso: Captura, botao: HTMLButtonElement | null) => void;
}) {
  const linha = estado.linhas[recurso];
  const nota = recurso === "tela" ? NOTA_TELA : SO_DETECCAO[recurso];
  const ocupado = estado.captura !== null;

  let acao = null;
  if (recurso === "dispositivos") {
    const bloqueado = !linha.presente || listando;
    acao = (
      <button type="button" className="botao-conta" aria-disabled={bloqueado || undefined} onClick={() => !bloqueado && listar()}>
        Listar (só contagens)
      </button>
    );
  } else if (recurso === "microfone" || recurso === "camera" || recurso === "tela") {
    const { rotulo, Icone } = ACOES[recurso];
    const bloqueado = !linha.presente || ocupado;
    acao = (
      <button
        type="button"
        ref={(botao) => guardarBotao(recurso, botao)}
        className="botao-conta"
        aria-disabled={bloqueado || undefined}
        onClick={() => !bloqueado && iniciar(recurso)}
      >
        <Icone aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
        {rotulo}
      </button>
    );
  }

  return (
    <tr>
      <th scope="row">
        {NOMES[recurso]}
        {nota !== undefined && <span className="diagnostico__nota">{nota}</span>}
      </th>
      <td data-presente={linha.presente}>{textoPresenca(recurso, linha)}</td>
      <td>{textoTentativa(linha.tentativa)}</td>
      <td>
        {textoResultado(recurso, linha.resultado)}
        {textoRust(linha.rust) !== null && <span className="diagnostico__nota">{textoRust(linha.rust)}</span>}
      </td>
      <td>
        {acao}
        {ocupado && linha.presente && (recurso === "microfone" || recurso === "camera" || recurso === "tela") && (
          <span className="diagnostico__nota">
            {estado.captura?.fase === "ativa" ? "Clique em Parar antes de iniciar outro teste." : "Conclua ou cancele o teste atual."}
          </span>
        )}
      </td>
    </tr>
  );
}

function fecharAudioPreparado(ref: { current: AudioContext | null }) {
  const contexto = ref.current;
  ref.current = null;
  if (contexto !== null && contexto.state !== "closed") void contexto.close().catch(() => {});
}

// Medidor local: fonte do microfone → analisador. Sem ligar à saída de som,
// então nada volta para os fones.
function sondaDeSom(fluxo: MediaStream, preparado: { current: AudioContext | null }): Sonda {
  const contexto = preparado.current ?? new AudioContext();
  preparado.current = null; // a sonda passa a ser dona do contexto
  void contexto.resume().catch(() => {});
  const fonte = contexto.createMediaStreamSource(fluxo);
  const analisador = contexto.createAnalyser();
  analisador.fftSize = 1024;
  fonte.connect(analisador);
  const amostras = new Float32Array(analisador.fftSize);
  return {
    amostra() {
      analisador.getFloatTimeDomainData(amostras);
      let soma = 0;
      for (const valor of amostras) soma += valor * valor;
      const nivel = Math.sqrt(soma / amostras.length);
      return { nivel, sinal: nivel > LIMIAR_SOM };
    },
    fechar() {
      fonte.disconnect();
      void contexto.close().catch(() => {});
    },
  };
}
