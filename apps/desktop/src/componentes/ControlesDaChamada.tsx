// 2.2, 2.4 e 2.5 · Ajustes de áudio, menu da Live e o palco com câmeras e telas
// da chamada. O motor está em ../chamada.ts.
import { type FormEvent, useEffect, useRef, useState } from "react";
import { MENSAGEM_MAXIMO, problemaNoTextoDaMensagem } from "@sapazana/shared";
import {
  AppWindow,
  ArrowLeft,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  ScreenShare,
  ScreenShareOff,
  SendHorizontal,
  Settings2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { Chamada, NivelRuido, OpcoesLive } from "../chamada";
import { nivelDoSom } from "../falando";
import { guardarPreferencias } from "../preferenciasChamada";
import {
  type AplicativoComSom,
  capturarAplicativo,
  listarAplicativos,
  SOM_POR_APLICATIVO,
  somIsolado,
  textoDaRecusa,
} from "../somDaLive";

type Dispositivos = { entradas: MediaDeviceInfo[]; saidas: MediaDeviceInfo[] };

function useDispositivos(aberto: boolean): Dispositivos {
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
function MedidorDoMicrofone({ fluxo }: { fluxo: MediaStream | null }) {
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
function bipe(): string {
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

const SUPORTA_SAIDA = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;

type ElementoComSaida = HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };

// Aplica a saída escolhida (fone ou alto-falante); sem suporte, fica no padrão.
export function aplicarSaida(elemento: HTMLMediaElement | null, id: string | null): void {
  const el = elemento as ElementoComSaida | null;
  if (el?.setSinkId) void el.setSinkId(id ?? "").catch(() => {});
}

export function AjustesDeAudio({ chamada }: { chamada: Chamada }) {
  const [aberto, setAberto] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const { entradas, saidas } = useDispositivos(aberto);

  async function escolherMicrofone(id: string) {
    const novo = id === "" ? null : id;
    const ok = await chamada.trocarMicrofone(novo);
    setFalhou(!ok);
    if (ok) guardarPreferencias({ microfone: novo });
  }

  function escolherSaida(id: string) {
    const novo = id === "" ? null : id;
    chamada.definirSaida(novo);
    guardarPreferencias({ saida: novo });
  }

  async function escolherRuido(nivel: NivelRuido) {
    const ok = await chamada.trocarMicrofone(chamada.microfoneId, nivel);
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
    <div className="chamada__ajustes">
      <button
        type="button"
        className="botao-conta"
        aria-expanded={aberto}
        aria-haspopup="dialog"
        onClick={() => setAberto(!aberto)}
      >
        <Settings2 aria-hidden="true" focusable="false" size={16} />
        Áudio
      </button>
      {aberto && (
        <div className="chamada__menu chamada__menu--ajustes" role="dialog" aria-label="Ajustes de áudio da chamada">
          <label className="chamada__campo">
            Microfone
            <select value={chamada.microfoneId ?? ""} onChange={(e) => void escolherMicrofone(e.target.value)}>
              <option value="">Padrão do sistema</option>
              {entradas
                .filter((d) => d.deviceId !== "default" && d.deviceId !== "")
                .map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || "Microfone"}
                  </option>
                ))}
            </select>
          </label>
          <MedidorDoMicrofone fluxo={chamada.microfoneLocal} />
          {SUPORTA_SAIDA ? (
            <label className="chamada__campo">
              Saída de som
              <select value={chamada.saidaId ?? ""} onChange={(e) => escolherSaida(e.target.value)}>
                <option value="">Padrão do sistema</option>
                {saidas
                  .filter((d) => d.deviceId !== "default" && d.deviceId !== "")
                  .map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || "Saída"}
                    </option>
                  ))}
              </select>
            </label>
          ) : (
            <p className="chamada__nota">
              Este sistema usa sempre a saída padrão. Troque o fone nas configurações do sistema.
            </p>
          )}
          <button type="button" className="botao-conta" onClick={testarSaida}>
            <Volume2 aria-hidden="true" focusable="false" size={16} />
            Testar saída
          </button>
          <label className="chamada__campo">
            Redução de ruído do microfone
            <select value={chamada.ruido} onChange={(e) => void escolherRuido(e.target.value as NivelRuido)}>
              <option value="desligada">Desligada</option>
              <option value="baixa">Baixa (só o navegador)</option>
              <option value="media">Média (corta graves e silêncios)</option>
              <option value="alta">Alta (para lugares barulhentos)</option>
            </select>
          </label>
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

type Escolha =
  | { passo: "fechado" }
  | { passo: "modo" }
  // App Linux e Windows, "com som": de qual aplicativo vem o som (2.5b).
  | { passo: "aplicativo"; opcoes: OpcoesLive; lista: AplicativoComSom[] | "carregando" | "sem-pipewire" };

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
            {app.nome}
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

export function MenuDaLive({ chamada }: { chamada: Chamada }) {
  const [escolha, setEscolha] = useState<Escolha>({ passo: "fechado" });

  function carregar(opcoes: OpcoesLive) {
    setEscolha({ passo: "aplicativo", opcoes, lista: "carregando" });
    listarAplicativos().then(
      (lista) => setEscolha((atual) => (atual.passo === "aplicativo" ? { ...atual, lista } : atual)),
      () => setEscolha((atual) => (atual.passo === "aplicativo" ? { ...atual, lista: "sem-pipewire" } : atual)),
    );
  }

  function escolherModo(opcoes: OpcoesLive) {
    if (opcoes.som && SOM_POR_APLICATIVO) {
      carregar(opcoes);
      return;
    }
    setEscolha({ passo: "fechado" });
    void chamada.iniciarLive(opcoes);
  }

  if (chamada.liveLocal !== null) {
    return (
      <button type="button" className="botao-conta chamada__sair" onClick={() => chamada.pararLive()}>
        <ScreenShareOff aria-hidden="true" focusable="false" size={16} />
        Parar Live
      </button>
    );
  }
  return (
    <div className="chamada__ajustes">
      <button
        type="button"
        className="botao-conta"
        aria-expanded={escolha.passo !== "fechado"}
        aria-haspopup="menu"
        onClick={() => setEscolha(escolha.passo === "fechado" ? { passo: "modo" } : { passo: "fechado" })}
      >
        <ScreenShare aria-hidden="true" focusable="false" size={16} />
        Live
      </button>
      {escolha.passo === "modo" && (
        <div className="chamada__menu" role="menu" aria-label="Transmitir a tela">
          {OPCOES_LIVE.map(({ rotulo, opcoes, icone: Icone }) => (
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
      {escolha.passo === "aplicativo" && (
        <ListaDeAplicativos
          escolha={escolha}
          aoAtualizar={() => carregar(escolha.opcoes)}
          aoVoltar={() => setEscolha({ passo: "modo" })}
          aoEscolher={(opcao) => {
            setEscolha({ passo: "fechado" });
            // No clique: a captura (e o AudioContext dela) e o seletor de tela começam juntos.
            if (opcao === null) void chamada.iniciarLive({ ...escolha.opcoes, som: false });
            else void chamada.iniciarLive(escolha.opcoes, capturarAplicativo(opcao));
          }}
        />
      )}
    </div>
  );
}

function Video({
  fluxo,
  mudo,
  saida,
  rotulo,
  volume,
}: {
  fluxo: MediaStream;
  mudo: boolean;
  saida: string | null;
  rotulo: string;
  volume: number;
}) {
  const elemento = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (elemento.current) elemento.current.srcObject = fluxo;
  }, [fluxo]);
  useEffect(() => {
    if (elemento.current) elemento.current.volume = volume;
  }, [volume]);
  useEffect(() => aplicarSaida(elemento.current, saida), [saida]);
  return <video ref={elemento} autoPlay playsInline muted={mudo} aria-label={rotulo} />;
}

// Câmeras e telas: as suas (sempre sem som, para não ecoar) e as das outras pessoas.
export function PalcoDaChamada({ chamada, nomes }: { chamada: Chamada; nomes: Map<string, string> | null }) {
  const surdo = chamada.surdo;
  const saida = chamada.saidaId;
  const quadros: { chave: string; fluxo: MediaStream; legenda: string; local: boolean; volume: number }[] = [];
  if (chamada.liveLocal)
    quadros.push({ chave: "eu-live", fluxo: chamada.liveLocal, legenda: "Sua Live", local: true, volume: 1 });
  if (chamada.cameraLocal)
    quadros.push({ chave: "eu-camera", fluxo: chamada.cameraLocal, legenda: "Sua câmera", local: true, volume: 1 });
  for (const [id, pessoa] of chamada.pessoas()) {
    const nome = nomes?.get(id) ?? "Alguém";
    const volume = chamada.volumeDe(id);
    if (pessoa.live)
      quadros.push({ chave: `${id}-live`, fluxo: pessoa.live, legenda: `Live de ${nome}`, local: false, volume });
    if (pessoa.camera)
      quadros.push({ chave: `${id}-camera`, fluxo: pessoa.camera, legenda: `Câmera de ${nome}`, local: false, volume });
  }
  const fechadas = chamada.telasFechadas;
  const abertas = quadros.filter((q) => !fechadas.has(q.chave));
  const escondidas = quadros.length - abertas.length;
  if (quadros.length === 0) return null;
  const foco = abertas.find((q) => q.chave === chamada.telaEmFoco)?.chave ?? null;
  return (
    <section className={`chamada__palco${foco ? " chamada__palco--foco" : ""}`} aria-label="Câmeras e telas da chamada">
      {abertas.map(({ chave, fluxo, legenda, local, volume }) => {
        const emFoco = chave === foco;
        return (
          <figure key={chave} className={`chamada__quadro${emFoco ? " chamada__quadro--foco" : ""}`}>
            <Video fluxo={fluxo} mudo={local || surdo} saida={saida} rotulo={legenda} volume={volume} />
            <figcaption>{legenda}</figcaption>
            <div className="chamada__quadro-acoes">
              <button
                type="button"
                className="chamada__quadro-botao"
                aria-pressed={emFoco}
                title={emFoco ? "Mostrar todas as telas" : "Focar só nesta tela"}
                aria-label={emFoco ? `Mostrar todas as telas (saindo do foco em ${legenda})` : `Focar em ${legenda}`}
                onClick={() => chamada.focarTela(emFoco ? null : chave)}
              >
                {emFoco ? <Minimize2 aria-hidden="true" size={16} /> : <Maximize2 aria-hidden="true" size={16} />}
              </button>
              <button
                type="button"
                className="chamada__quadro-botao"
                title={local ? "Esconder esta prévia (a transmissão continua)" : "Fechar esta tela só para você"}
                aria-label={local ? `Esconder a prévia: ${legenda}` : `Fechar ${legenda}`}
                onClick={() => chamada.fecharTela(chave)}
              >
                <X aria-hidden="true" size={16} />
              </button>
            </div>
          </figure>
        );
      })}
      {escondidas > 0 && (
        <button type="button" className="botao-conta chamada__reabrir" onClick={() => chamada.reabrirTelas()}>
          {escondidas === 1 ? "Mostrar a tela fechada" : `Mostrar as ${escondidas} telas fechadas`}
        </button>
      )}
    </section>
  );
}

const HORA = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

// 2.3 · Chat da chamada: só quem está nela vê; some ao sair (nada fica guardado).
export function ChatDaChamada({
  chamada,
  nomes,
  idConta,
}: {
  chamada: Chamada;
  nomes: Map<string, string> | null;
  idConta: string;
}) {
  const [texto, setTexto] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const lista = useRef<HTMLOListElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const mensagens = chamada.chat;

  // biome-ignore lint/correctness/useExhaustiveDependencies: rola só quando chega mensagem.
  useEffect(() => {
    const ol = lista.current;
    if (ol) ol.scrollTop = ol.scrollHeight;
  }, [mensagens.length]);

  useEffect(() => campo.current?.focus(), []);

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    const problema = problemaNoTextoDaMensagem(texto);
    if (problema === "vazio") return;
    if (problema !== null) {
      setAviso(
        problema === "tamanho"
          ? `Mensagem longa demais (até ${MENSAGEM_MAXIMO} caracteres).`
          : "A mensagem tem caracteres que não podem ser enviados.",
      );
      return;
    }
    if (chamada.enviarChat(texto)) {
      setTexto("");
      setAviso(null);
    } else {
      setAviso("Sem conexão agora. A mensagem continua na caixa: tente de novo.");
    }
  }

  return (
    <section className="chamada__chat" aria-label="Chat da chamada">
      {mensagens.length === 0 ? (
        <p className="chamada__nota">
          Ninguém escreveu ainda. Só quem está na chamada vê estas mensagens, e elas somem quando você sai.
        </p>
      ) : (
        <ol ref={lista} className="chamada__chat-lista" aria-live="polite">
          {mensagens.map((m, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a lista só cresce no fim; o índice com a hora identifica cada mensagem.
            <li key={`${m.em}-${i}`}>
              <span className="chamada__chat-autor">{m.de === idConta ? "Você" : (nomes?.get(m.de) ?? "Alguém")}</span>
              <time dateTime={m.em} className="chamada__nota">
                {HORA.format(new Date(m.em))}
              </time>
              <p>{m.texto}</p>
            </li>
          ))}
        </ol>
      )}
      <form className="chamada__chat-envio" onSubmit={enviar}>
        <input
          ref={campo}
          type="text"
          value={texto}
          maxLength={MENSAGEM_MAXIMO * 2}
          aria-label="Mensagem para a chamada"
          placeholder="Escreva para quem está na chamada"
          onChange={(e) => {
            setTexto(e.target.value);
            setAviso(null);
          }}
        />
        <button type="submit" className="botao-conta" disabled={texto.trim() === ""}>
          <SendHorizontal aria-hidden="true" focusable="false" size={16} />
          Enviar
        </button>
      </form>
      {aviso !== null && (
        <p role="alert" className="chamada__nota chamada__nota--erro">
          {aviso}
        </p>
      )}
    </section>
  );
}
