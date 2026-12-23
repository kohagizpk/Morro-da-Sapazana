// 2.2 e 2.5 · Ajustes de áudio e menu da Live (câmeras e telas: TelaDaChamada). O motor está em ../chamada.ts.
import { useFecharFora } from "./useFecharFora";
import { useEffect, useRef, useState } from "react";
import {
  AppWindow,
  ArrowLeft,
  Monitor,
  RefreshCw,
  ScreenShare,
  ScreenShareOff,
  Settings2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ALTURAS_DA_LIVE, FPS_DA_LIVE, type AlturaDaLive, type Chamada, type FpsDaLive, type NivelRuido, type OpcoesLive } from "../chamada";
import { nivelDoSom } from "../falando";
import Selecao from "./Selecao";
import { appCelular, appElectron, nativo, type TelaParaLive } from "../nativo";
import { guardarPreferencias, lerPreferencias } from "../preferenciasChamada";
import {
  type AplicativoComSom,
  capturarAplicativo,
  listarAplicativos,
  SOM_POR_APLICATIVO,
  somIsolado,
  textoDaRecusa,
} from "../somDaLive";

const OPCOES_RUIDO = [
  { valor: "desligada", rotulo: "Desligada" },
  { valor: "baixa", rotulo: "Baixa (só o navegador)" },
  { valor: "media", rotulo: "Média (corta graves e silêncios)" },
  { valor: "alta", rotulo: "Alta (para lugares barulhentos)" },
];

type Dispositivos = { entradas: MediaDeviceInfo[]; saidas: MediaDeviceInfo[] };

export function useDispositivos(aberto: boolean): Dispositivos {
  const [lista, setLista] = useState<Dispositivos>({ entradas: [], saidas: [] });
  useEffect(() => {
    if (!aberto || !navigator.mediaDevices?.enumerateDevices) return;
    let vivo = true;
    const ler = () =>
      void navigator.mediaDevices.enumerateDevices().then((todos) => {
        if (vivo)
          setLista({
            entradas: todos.filter((d) => d.kind === "audioinput"),
            saidas: todos.filter((d) => d.kind === "audiooutput"),
          });
      });
    ler();
    // Fone plugado ou desligado durante a chamada.
    navigator.mediaDevices.addEventListener("devicechange", ler);
    return () => {
      vivo = false;
      navigator.mediaDevices.removeEventListener("devicechange", ler);
    };
  }, [aberto]);
  return lista;
}

// Barrinha com o volume do microfone, para ver se ele está pegando.
export function MedidorDoMicrofone({ fluxo }: { fluxo: MediaStream | null }) {
  const barra = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const Contexto = window.AudioContext;
    if (fluxo === null || Contexto === undefined || fluxo.getAudioTracks().length === 0) return;
    const contexto = new Contexto();
    const analisador = contexto.createAnalyser();
    analisador.fftSize = 512;
    contexto.createMediaStreamSource(fluxo).connect(analisador);
    const amostras = new Float32Array(analisador.fftSize);
    const relogio = setInterval(() => {
      analisador.getFloatTimeDomainData(amostras);
      if (barra.current) barra.current.style.width = `${Math.min(100, Math.round(nivelDoSom(amostras) * 400))}%`;
    }, 80);
    return () => {
      clearInterval(relogio);
      void contexto.close().catch(() => {});
    };
  }, [fluxo]);
  return (
    <span className="chamada__medidor" role="presentation">
      <span ref={barra} />
    </span>
  );
}

// Um bipe curto (WAV gerado aqui) tocado na saída escolhida.
export function bipe(): string {
  const taxa = 8000;
  const amostras = Math.floor(taxa * 0.4);
  const buffer = new ArrayBuffer(44 + amostras * 2);
  const v = new DataView(buffer);
  const texto = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i));
  };
  texto(0, "RIFF");
  v.setUint32(4, 36 + amostras * 2, true);
  texto(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, taxa, true);
  v.setUint32(28, taxa * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  texto(36, "data");
  v.setUint32(40, amostras * 2, true);
  for (let i = 0; i < amostras; i++) {
    const envelope = Math.min(1, i / 400, (amostras - i) / 400);
    v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 660 * i) / taxa) * 9000 * envelope, true);
  }
  return URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
}

export const SUPORTA_SAIDA = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;

type ElementoComSaida = HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };

// Aplica a saída escolhida (fone ou alto-falante); sem suporte, fica no padrão.
export function aplicarSaida(elemento: HTMLMediaElement | null, id: string | null): void {
  const el = elemento as ElementoComSaida | null;
  if (el?.setSinkId) void el.setSinkId(id ?? "").catch(() => {});
}

export function AjustesDeAudio({ chamada }: { chamada: Chamada }) {
  const [aberto, setAberto] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  useFecharFora(aberto, raiz, () => setAberto(false));
  const escolhaAudio = useRef(0);
  const { entradas, saidas } = useDispositivos(aberto);

  async function escolherMicrofone(id: string) {
    const novo = id === "" ? null : id;
    const pedido = ++escolhaAudio.current;
    const ok = await chamada.trocarMicrofone(novo);
    if (pedido !== escolhaAudio.current) return;
    setFalhou(!ok);
    if (ok) guardarPreferencias({ microfone: novo });
  }

  function escolherSaida(id: string) {
    const novo = id === "" ? null : id;
    chamada.definirSaida(novo);
    guardarPreferencias({ saida: novo });
  }

  async function escolherRuido(nivel: NivelRuido) {
    const pedido = ++escolhaAudio.current;
    const ok = await chamada.trocarMicrofone(chamada.microfoneId, nivel);
    if (pedido !== escolhaAudio.current) return;
    setFalhou(!ok);
    if (ok) guardarPreferencias({ ruido: nivel });
  }

  function testarSaida() {
    const url = bipe();
    const som = new Audio(url);
    aplicarSaida(som, chamada.saidaId);
    const limpar = () => URL.revokeObjectURL(url);
    som.addEventListener("ended", limpar, { once: true });
    som.addEventListener("error", limpar, { once: true });
    void som.play().catch(limpar);
  }

  return (
    <div className="chamada__ajustes" ref={raiz}>
      <button
        type="button"
        className="botao-conta"
        aria-expanded={aberto}
        aria-haspopup="dialog"
        title="Ajustes de áudio"
        onClick={() => setAberto(!aberto)}
      >
        <Settings2 aria-hidden="true" focusable="false" size={16} />
        Áudio
      </button>
      {aberto && (
        <div className="chamada__menu chamada__menu--ajustes" role="dialog" aria-label="Ajustes de áudio da chamada">
          <div className="chamada__campo">
            <span id="aj-mic">Microfone</span>
            <Selecao rotuloDe="aj-mic" valor={chamada.microfoneId ?? ""} aoMudar={(v) => void escolherMicrofone(v)} opcoes={[{ valor: "", rotulo: "Padrão do sistema" }, ...entradas.filter((d) => d.deviceId !== "default" && d.deviceId !== "").map((d) => ({ valor: d.deviceId, rotulo: d.label || "Microfone" }))]} />
          </div>
          <MedidorDoMicrofone fluxo={chamada.microfoneLocal} />
          {SUPORTA_SAIDA ? (
            <div className="chamada__campo">
            <span id="aj-saida">Saída de som</span>
            <Selecao rotuloDe="aj-saida" valor={chamada.saidaId ?? ""} aoMudar={escolherSaida} opcoes={[{ valor: "", rotulo: "Padrão do sistema" }, ...saidas.filter((d) => d.deviceId !== "default" && d.deviceId !== "").map((d) => ({ valor: d.deviceId, rotulo: d.label || "Saída" }))]} />
          </div>
          ) : (
            <p className="chamada__nota">
              Este sistema usa sempre a saída padrão. Troque o fone nas configurações do sistema.
            </p>
          )}
          <button type="button" className="botao-conta" onClick={testarSaida}>
            <Volume2 aria-hidden="true" focusable="false" size={16} />
            Testar saída
          </button>
          <div className="chamada__campo">
            <span id="aj-ruido">Redução de ruído do microfone</span>
            <Selecao rotuloDe="aj-ruido" valor={chamada.ruido} aoMudar={(v) => void escolherRuido(v as NivelRuido)} opcoes={OPCOES_RUIDO} />
          </div>
          {falhou && (
            <p role="alert" className="chamada__nota chamada__nota--erro">
              Não foi possível usar esse microfone. A chamada continua com o anterior.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const OPCOES_LIVE: { rotulo: string; opcoes: OpcoesLive; icone: typeof Monitor }[] = [
  { rotulo: "Tela inteira, com som", opcoes: { superficie: "monitor", som: true }, icone: Monitor },
  { rotulo: "Tela inteira, sem som", opcoes: { superficie: "monitor", som: false }, icone: Monitor },
  { rotulo: "Só uma janela, com som", opcoes: { superficie: "window", som: true }, icone: AppWindow },
  { rotulo: "Só uma janela, sem som", opcoes: { superficie: "window", som: false }, icone: AppWindow },
];

// O app do Windows até a 0.3.3 não lista janelas: "Só uma janela" mostraria a tela inteira.
const OPCOES_AQUI = appElectron !== undefined && nativo === undefined && appElectron.listarTelas === undefined ? OPCOES_LIVE.filter((o) => o.opcoes.superficie === "monitor") : OPCOES_LIVE;

type Escolha =
  | { passo: "fechado" }
  | { passo: "modo" }
  // App do Windows: qual tela ou janela.
  | { passo: "tela"; opcoes: OpcoesLive; lista: TelaParaLive[] | "carregando" | "falha" }
  // App Linux e Windows, "com som": de qual aplicativo vem o som (2.5b).
  | { passo: "aplicativo"; opcoes: OpcoesLive; lista: AplicativoComSom[] | "carregando" | "sem-pipewire" };

// Prévia em blob: (a política do site não aceita imagem em data:).
function PreviaDaTela({ png }: { png: Uint8Array<ArrayBuffer> | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (png === null) return;
    const nova = URL.createObjectURL(new Blob([png], { type: "image/png" }));
    setUrl(nova);
    return () => URL.revokeObjectURL(nova);
  }, [png]);
  return url === null ? <Monitor aria-hidden="true" focusable="false" size={16} /> : <img className="chamada__previa" src={url} alt="" />;
}

function ListaDeAplicativos({
  escolha,
  aoEscolher,
  aoAtualizar,
  aoVoltar,
}: {
  escolha: Extract<Escolha, { passo: "aplicativo" }>;
  aoEscolher: (opcao: number | null) => void;
  aoAtualizar: () => void;
  aoVoltar: () => void;
}) {
  const { lista } = escolha;
  return (
    <div className="chamada__menu" role="menu" aria-label="Som de qual aplicativo?">
      <p className="chamada__nota chamada__nota--titulo">Som de qual aplicativo?</p>
      {lista === "carregando" && <p className="chamada__nota">Procurando aplicativos com som…</p>}
      {lista === "sem-pipewire" && (
        <p className="chamada__nota chamada__nota--erro">
          {/Windows/.test(navigator.userAgent)
            ? "Não foi possível listar os aplicativos. O som por aplicativo precisa do Windows 10 (versão 2004) ou mais novo."
            : "Não foi possível listar os aplicativos. O som da Live precisa do PipeWire (pw-dump, pw-cat e pw-link)."}
        </p>
      )}
      {Array.isArray(lista) && lista.length === 0 && (
        <p className="chamada__nota">
          Nenhum aplicativo está tocando som agora. Dê play no que quer transmitir e atualize.
        </p>
      )}
      {Array.isArray(lista) &&
        lista.map((app) => (
          <button
            key={app.opcao}
            type="button"
            role="menuitem"
            className="chamada__menu-item"
            disabled={app.recusa !== null}
            title={app.recusa === null ? undefined : textoDaRecusa(app.recusa)}
            onClick={() => aoEscolher(app.opcao)}
          >
            <Volume2 aria-hidden="true" focusable="false" size={16} />
            <span data-nao-traduzir={app.opcao === 0 ? undefined : ""}>{app.nome}</span>
            {app.recusa !== null && <span className="chamada__nota"> ({textoDaRecusa(app.recusa)})</span>}
          </button>
        ))}
      <button type="button" role="menuitem" className="chamada__menu-item" onClick={aoAtualizar}>
        <RefreshCw aria-hidden="true" focusable="false" size={16} />
        Atualizar lista
      </button>
      <button type="button" role="menuitem" className="chamada__menu-item" onClick={() => aoEscolher(null)}>
        <VolumeX aria-hidden="true" focusable="false" size={16} />
        Transmitir sem som
      </button>
      <button type="button" role="menuitem" className="chamada__menu-item" onClick={aoVoltar}>
        <ArrowLeft aria-hidden="true" focusable="false" size={16} />
        Voltar
      </button>
      <p className="chamada__nota">Só o som desse aplicativo vai para a Live. As vozes da chamada nunca entram.</p>
    </div>
  );
}

const OPCOES_QUALIDADE = ALTURAS_DA_LIVE.map((a) => ({ valor: String(a), rotulo: `${a}p` }));
const OPCOES_FPS = FPS_DA_LIVE.map((f) => ({ valor: String(f), rotulo: `${f} FPS` }));

export function MenuDaLive({ chamada }: { chamada: Chamada }) {
  const [escolha, setEscolha] = useState<Escolha>({ passo: "fechado" });
  const raiz = useRef<HTMLDivElement>(null);
  useFecharFora(escolha.passo !== "fechado", raiz, () => setEscolha({ passo: "fechado" }));
  const [qualidade, setQualidade] = useState(() => {
    const { liveAltura, liveFps } = lerPreferencias();
    return { altura: liveAltura, fps: liveFps };
  });
  function mudarQualidade(parcial: { altura?: AlturaDaLive; fps?: FpsDaLive }) {
    setQualidade((q) => ({ ...q, ...parcial }));
    guardarPreferencias({ ...(parcial.altura ? { liveAltura: parcial.altura } : {}), ...(parcial.fps ? { liveFps: parcial.fps } : {}) });
  }

  function carregar(opcoes: OpcoesLive) {
    setEscolha({ passo: "aplicativo", opcoes, lista: "carregando" });
    listarAplicativos().then(
      (lista) => setEscolha((atual) => (atual.passo === "aplicativo" ? { ...atual, lista } : atual)),
      () => setEscolha((atual) => (atual.passo === "aplicativo" ? { ...atual, lista: "sem-pipewire" } : atual)),
    );
  }

  function escolherModo(base: OpcoesLive) {
    const opcoes = { ...base, ...qualidade };
    if (opcoes.som && SOM_POR_APLICATIVO) {
      carregar(opcoes);
      return;
    }
    if (appElectron?.listarTelas) {
      void listarTelas(opcoes);
      return;
    }
    setEscolha({ passo: "fechado" });
    void chamada.iniciarLive(opcoes);
  }

  async function listarTelas(opcoes: OpcoesLive) {
    setEscolha({ passo: "tela", opcoes, lista: "carregando" });
    const lista = await appElectron?.listarTelas?.(opcoes.superficie === "window" ? "window" : "screen").catch(() => "falha" as const);
    setEscolha((atual) => (atual.passo === "tela" ? { ...atual, lista: lista ?? "falha" } : atual));
  }

  async function transmitirTela(id: string, opcoes: OpcoesLive) {
    setEscolha({ passo: "fechado" });
    await appElectron?.escolherTela?.(id);
    void chamada.iniciarLive(opcoes);
  }

  if (chamada.liveLocal !== null) {
    return (
      <button type="button" className="botao-conta chamada__sair" title="Parar Live" onClick={() => chamada.pararLive()}>
        <ScreenShareOff aria-hidden="true" focusable="false" size={16} />
        Parar Live
      </button>
    );
  }
  // Celular não transmite a tela, só assiste.
  if (!navigator.mediaDevices?.getDisplayMedia || appCelular) return null;
  return (
    <div className="chamada__ajustes" ref={raiz}>
      <button
        type="button"
        className="botao-conta"
        aria-expanded={escolha.passo !== "fechado"}
        aria-haspopup="menu"
        title="Live"
        onClick={() => setEscolha(escolha.passo === "fechado" ? { passo: "modo" } : { passo: "fechado" })}
      >
        <ScreenShare aria-hidden="true" focusable="false" size={16} />
        Live
      </button>
      {escolha.passo === "modo" && (
        <div className="chamada__menu" role="menu" aria-label="Transmitir a tela">
          <div className="chamada__campo">
            <span id="live-qualidade">Qualidade da imagem</span>
            <Selecao rotuloDe="live-qualidade" valor={String(qualidade.altura)} aoMudar={(v) => mudarQualidade({ altura: Number(v) as AlturaDaLive })} opcoes={OPCOES_QUALIDADE} />
          </div>
          <div className="chamada__campo">
            <span id="live-fps">Quadros por segundo</span>
            <Selecao rotuloDe="live-fps" valor={String(qualidade.fps)} aoMudar={(v) => mudarQualidade({ fps: Number(v) as FpsDaLive })} opcoes={OPCOES_FPS} />
          </div>
          {OPCOES_AQUI.map(({ rotulo, opcoes, icone: Icone }) => (
            <button
              key={rotulo}
              type="button"
              role="menuitem"
              className="chamada__menu-item"
              onClick={() => escolherModo(opcoes)}
            >
              <Icone aria-hidden="true" focusable="false" size={16} />
              {rotulo}
            </button>
          ))}
          {!somIsolado() && (
            <p className="chamada__nota">
              Neste navegador, o som da tela pode levar junto as vozes da chamada. Use fones ou transmita sem som.
            </p>
          )}
        </div>
      )}
      {escolha.passo === "tela" && (
        <div className="chamada__menu" role="menu" aria-label="O que transmitir?">
          <p className="chamada__nota chamada__nota--titulo">O que transmitir?</p>
          {escolha.lista === "carregando" && <p role="status" className="chamada__nota">Procurando telas e janelas…</p>}
          {escolha.lista === "falha" && <p role="alert" className="chamada__nota chamada__nota--erro">Não foi possível listar as telas e janelas. Tente de novo.</p>}
          {Array.isArray(escolha.lista) && escolha.lista.length === 0 && <p className="chamada__nota">Nenhuma janela aberta agora.</p>}
          {Array.isArray(escolha.lista) && escolha.lista.map((tela) => (
            <button key={tela.id} type="button" role="menuitem" className="chamada__menu-item" onClick={() => void transmitirTela(tela.id, escolha.opcoes)}>
              <PreviaDaTela png={tela.previa} />
              <span data-nao-traduzir>{tela.nome}</span>
            </button>
          ))}
          <button type="button" role="menuitem" className="chamada__menu-item" onClick={() => void listarTelas(escolha.opcoes)}>
            <RefreshCw aria-hidden="true" focusable="false" size={16} />
            Atualizar lista
          </button>
          <button type="button" role="menuitem" className="chamada__menu-item" onClick={() => setEscolha({ passo: "modo" })}>
            <ArrowLeft aria-hidden="true" focusable="false" size={16} />
            Voltar
          </button>
          {escolha.opcoes.som && <p className="chamada__nota">O som é o do computador inteiro, sem as vozes da chamada.</p>}
        </div>
      )}
      {escolha.passo === "aplicativo" && (
        <ListaDeAplicativos
          escolha={escolha}
          aoAtualizar={() => carregar(escolha.opcoes)}
          aoVoltar={() => setEscolha({ passo: "modo" })}
          aoEscolher={(opcao) => {
            setEscolha({ passo: "fechado" });
            // No clique: a captura (e o AudioContext dela) e o seletor de tela começam juntos.
            if (opcao === null) void chamada.iniciarLive({ ...escolha.opcoes, som: false });
            else void chamada.iniciarLive(escolha.opcoes, (sinal) => capturarAplicativo(opcao, sinal));
          }}
        />
      )}
    </div>
  );
}
