// 2.7 · Juntos: assistir e ouvir junto dentro da chamada. Cada pessoa escolhe
// entrar ("Assistir junto"); o volume é só dela. Os players oficiais (YouTube
// e SoundCloud) rodam em iframes e são comandados por postMessage, sem
// scripts de fora (a CSP só libera os iframes).
import { useEffect, useRef, useState } from "react";
import { ExternalLink, LogOut, Pause, Play, Square, Users, Volume2 } from "lucide-react";
import type { LinkJuntos, MidiaJuntos } from "@sapazana/shared";
import type { Chamada } from "../chamada";
import JanelaJuntos, { podeTrocar, type AcoesJuntosHttp } from "./JanelaJuntos";
import { duracao } from "./StatusChamada";
import { CARENCIA_MS, decidir, enderecoExterno, nomeDoLink, type Relato } from "../juntos";

function abrirFora(link: LinkJuntos) {
  window.open(enderecoExterno(link), "_blank", "noopener,noreferrer");
}

const chaveDa = (m: MidiaJuntos) => (m.tipo === "youtube" ? `yt:${m.id}` : `sc:${m.caminho}`);

// O lucide não tem mais ícones de marcas: o do YouTube vai desenhado aqui.
function IconeYoutube() {
  return (
    <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12 31 31 0 0 0 1 16.8a3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8ZM9.8 15.1V8.9l5.4 3.1-5.4 3.1Z" />
    </svg>
  );
}

export function BotaoJuntos({ chamada, acoes }: { chamada: Chamada; acoes?: AcoesJuntosHttp }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" className="botao-conta" aria-haspopup="dialog" title="Juntos (YouTube, SoundCloud, Spotify)" onClick={() => setAberto(true)}>
        <IconeYoutube />
        Juntos
      </button>
      {aberto && <JanelaJuntos chamada={chamada} acoes={acoes} fechar={() => setAberto(false)} />}
    </>
  );
}

// 2.7 · O Juntos é um quadro da tela da chamada, como uma Live: cinza com
// "Assistir junto" até a pessoa entrar; dentro, o player e os botões dele.
// Só quem colocou encerra para todos (o servidor também confere).
export function ConteudoJuntos({ chamada, nomes, volume, acoes }: { chamada: Chamada; nomes: Map<string, string> | null; volume: number; acoes?: AcoesJuntosHttp }) {
  const juntos = chamada.juntos;
  const [erro, setErro] = useState<{ chave: string; codigo: number } | null>(null);
  if (juntos === null) return null;
  const chave = chaveDa(juntos.midia);
  const servico = juntos.midia.tipo === "youtube" ? "YouTube" : "SoundCloud";
  if (!chamada.assistindoJuntos) {
    const dono = juntos.dono;
    const quem = dono === null ? "Você" : dono === undefined ? null : (nomes?.get(dono) ?? "Alguém");
    return (
      <div className="chamada__parada">
        <Users aria-hidden="true" focusable="false" size={28} />
        <p>
          {quem ? `${quem} colocou: ` : ""}
          {nomeDoLink(juntos.midia)}
          {!juntos.tocando && " (pausado)"}
        </p>
        <button type="button" className="botao-conta" onClick={() => chamada.assistirJuntos(true)}>
          <Play aria-hidden="true" focusable="false" size={16} />
          {juntos.midia.tipo === "youtube" && !juntos.midia.musica ? "Assistir junto" : "Ouvir junto"}
        </button>
      </div>
    );
  }
  if (erro?.chave === chave)
    return (
      <p role="alert" className="chamada__nota chamada__nota--erro chamada__parada">
        Este conteúdo não pode tocar dentro do app (código {erro.codigo}). Abra no {servico}.
      </p>
    );
  return <Player key={chave} chamada={chamada} acoes={acoes} midia={juntos.midia} volume={volume} aoErrar={(codigo) => setErro({ chave, codigo })} />;
}

// Botões do quadro do Juntos (os de foco e tela cheia vêm do quadro).
export function AcoesJuntos({ chamada, volume, aoMudarVolume }: { chamada: Chamada; volume: number; aoMudarVolume: (v: number) => void }) {
  const juntos = chamada.juntos;
  if (juntos === null) return null;
  const servico = juntos.midia.tipo === "youtube" ? "YouTube" : "SoundCloud";
  return (
    <>
      {chamada.assistindoJuntos && (
        <label className="chamada__quadro-volume" title={`Volume (só para você): ${volume}%`}>
          <Volume2 aria-hidden="true" size={16} />
          <input type="range" min={0} max={100} value={volume} aria-label="Volume do Juntos (só para você)" onChange={(e) => aoMudarVolume(Number(e.target.value))} />
        </label>
      )}
      <button type="button" className="chamada__quadro-botao" title={`Abrir no ${servico}`} aria-label={`Abrir no ${servico}`} onClick={() => void abrirFora(juntos.midia)}>
        <ExternalLink aria-hidden="true" size={16} />
      </button>
      {chamada.assistindoJuntos && (
        <button type="button" className="chamada__quadro-botao" title="Sair (só para você)" aria-label="Sair do Juntos (só para você)" onClick={() => chamada.assistirJuntos(false)}>
          <LogOut aria-hidden="true" size={16} />
        </button>
      )}
      {chamada.juntosEhMeu && (
        <button
          type="button"
          className="chamada__quadro-botao chamada__quadro-botao--perigo"
          title="Encerrar para todos"
          aria-label="Encerrar o Juntos para todos"
          onClick={() => chamada.definirJuntos(null, false, 0)}
        >
          <Square aria-hidden="true" size={16} />
        </button>
      )}
    </>
  );
}

// ── Players ─────────────────────────────────────────────────────────────────

interface Comandos {
  tocar(): void;
  pausar(): void;
  irPara(s: number): void;
  volume(v: number): void;
}

function enderecoDoPlayer(midia: MidiaJuntos): { src: string; origem: string } {
  if (midia.tipo === "youtube") {
    const origem = /^https?:/.test(window.location.origin)
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : "";
    return {
      src: `https://www.youtube-nocookie.com/embed/${midia.id}?enablejsapi=1&playsinline=1&rel=0${origem}`,
      origem: "https://www.youtube-nocookie.com",
    };
  }
  const faixa = encodeURIComponent(`https://soundcloud.com${midia.caminho}`);
  return {
    src: `https://w.soundcloud.com/player/?url=${faixa}&auto_play=false&visual=false`,
    origem: "https://w.soundcloud.com",
  };
}

function Player({
  chamada,
  acoes,
  midia,
  volume,
  aoErrar,
}: {
  chamada: Chamada;
  acoes?: AcoesJuntosHttp;
  midia: MidiaJuntos;
  volume: number;
  aoErrar: (codigo: number) => void;
}) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const comandos = useRef<Comandos | null>(null);
  const anterior = useRef<Relato | null>(null);
  const carenciaAte = useRef(0);
  const { src, origem } = enderecoDoPlayer(midia);
  const juntos = chamada.juntos;
  const [faixa, setFaixa] = useState({ titulo: "", duracao: 0 });
  const somente = juntos?.midia.tipo === "youtube" && juntos.midia.musica === true;

  // Mensagens do player: relatos de estado e posição.
  // biome-ignore lint/correctness/useExhaustiveDependencies: um ouvinte por player.
  useEffect(() => {
    const enviar = (dados: unknown) => quadro.current?.contentWindow?.postMessage(JSON.stringify(dados), origem);
    comandos.current =
      midia.tipo === "youtube"
        ? {
            tocar: () => enviar({ event: "command", func: "playVideo", args: [] }),
            pausar: () => enviar({ event: "command", func: "pauseVideo", args: [] }),
            irPara: (s) => enviar({ event: "command", func: "seekTo", args: [s, true] }),
            volume: (v) => enviar({ event: "command", func: "setVolume", args: [v] }),
          }
        : {
            tocar: () => enviar({ method: "play" }),
            pausar: () => enviar({ method: "pause" }),
            irPara: (s) => enviar({ method: "seekTo", value: s * 1000 }),
            volume: (v) => enviar({ method: "setVolume", value: v }),
          };
    let tocando: boolean | null = null;
    let posicao: number | null = null;

    function relatar() {
      const j = chamada.juntos;
      if (j === null || tocando === null || posicao === null) return;
      const relato = { tocando, posicao, agora: Date.now() };
      const d = decidir(
        { tocando: j.tocando, posicao: chamada.posicaoJuntos() },
        anterior.current,
        relato,
        Date.now() < carenciaAte.current,
      );
      anterior.current = relato;
      if (d.tipo === "avisar") chamada.definirJuntos(j.midia, d.tocando, d.posicao);
      else if (d.tipo === "corrigir") aplicar(d.tocando, d.posicao);
    }

    // Histórico ("continuar de onde parou") e a próxima da fila ao acabar.
    let titulo = "";
    let duracao = 0;
    let salvoEm = 0;
    let acabou = false;
    function salvar(ponto: number) {
      const fase = chamada.fase;
      if (midia.tipo !== "youtube" || fase.fase === "fora" || titulo === "" || !podeTrocar(chamada)) return;
      salvoEm = Date.now();
      void acoes?.salvarProgressoJuntos(fase.serverId, { id: midia.id, title: titulo, duration: Math.round(duracao), position: Math.round(ponto) });
    }
    async function tocarProxima() {
      const fase = chamada.fase;
      // Só quem colocou avança. Se saiu da chamada, todas as janelas avisam e o
      // servidor puxa a fila uma vez por vídeo.
      if (midia.tipo !== "youtube" || acoes === undefined || fase.fase === "fora" || !chamada.juntosEhMeu) return;
      const r = await acoes.mudarFilaJuntos(fase.serverId, fase.channelId, { tipo: "proximo", acabou: midia.id });
      // A próxima segue o modo de agora (só o som ou com vídeo).
      const atual = chamada.juntos?.midia;
      if (r?.ok && r.item) chamada.definirJuntos({ tipo: "youtube", id: r.item.id, ...(atual?.tipo === "youtube" && atual.musica ? { musica: true as const } : {}) }, true, 0);
    }

    function receber(e: MessageEvent) {
      if (e.source !== quadro.current?.contentWindow || e.origin !== origem || typeof e.data !== "string") return;
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (typeof m !== "object" || m === null) return;
      if (midia.tipo === "youtube") {
        const info = m.info as Record<string, unknown> | number | undefined;
        if (m.event === "onReady") pronto();
        if (m.event === "onError" && typeof info === "number") aoErrar(info);
        const estado = m.event === "onStateChange" ? info : typeof info === "object" ? info?.playerState : undefined;
        if (estado === 1) tocando = true;
        else if (estado === 2) tocando = false;
        if (typeof info === "object" && typeof info?.currentTime === "number") posicao = info.currentTime;
        if (typeof info === "object") {
          if (typeof info?.duration === "number") duracao = info.duration;
          const video = info?.videoData as Record<string, unknown> | undefined;
          if (typeof video?.title === "string") titulo = video.title;
          if (titulo !== "") setFaixa((f) => (f.titulo === titulo && f.duracao === duracao ? f : { titulo, duracao }));
        }
        if (estado === 0 && !acabou) {
          acabou = true;
          salvar(duracao);
          void tocarProxima();
        } else if (estado === 1) acabou = false;
        if (!acabou && posicao !== null && (estado === 2 || (tocando && Date.now() - salvoEm > 10_000))) salvar(posicao);
      } else {
        const valor = m.value as Record<string, unknown> | undefined;
        if (m.method === "ready") pronto();
        if (m.method === "play") tocando = true;
        if (m.method === "pause" || m.method === "finish") tocando = false;
        if (typeof valor?.currentPosition === "number") posicao = valor.currentPosition / 1000;
      }
      relatar();
    }

    function pronto() {
      if (midia.tipo === "soundcloud") {
        for (const evento of ["play", "pause", "finish", "seek", "playProgress"])
          enviar({ method: "addEventListener", value: evento });
      }
      comandos.current?.volume(volume);
      const j = chamada.juntos;
      if (j) aplicar(j.tocando, chamada.posicaoJuntos());
    }

    function aoCarregar() {
      // O YouTube só manda relatos depois deste "listening".
      if (midia.tipo === "youtube") enviar({ event: "listening", id: 1, channel: "widget" });
    }

    const iframe = quadro.current;
    iframe?.addEventListener("load", aoCarregar);
    window.addEventListener("message", receber);
    return () => {
      iframe?.removeEventListener("load", aoCarregar);
      window.removeEventListener("message", receber);
    };
  }, [src]);

  function aplicar(tocando: boolean, posicao: number) {
    carenciaAte.current = Date.now() + CARENCIA_MS;
    anterior.current = null;
    comandos.current?.irPara(posicao);
    if (tocando) comandos.current?.tocar();
    else comandos.current?.pausar();
  }

  // Outra pessoa pausou, tocou ou avançou: segue a sala.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reage só ao estado vindo de outra pessoa.
  useEffect(() => {
    if (juntos !== null && juntos.de !== null) aplicar(juntos.tocando, chamada.posicaoJuntos());
  }, [juntos]);

  useEffect(() => comandos.current?.volume(volume), [volume]);

  // Controles do cartão de música (o do YouTube fica coberto).
  function mudar(tocando: boolean, posicao: number) {
    if (chamada.juntos && chamada.definirJuntos(chamada.juntos.midia, tocando, posicao)) aplicar(tocando, posicao);
  }

  return (
    <>
    <iframe
      ref={quadro}
      className={midia.tipo === "youtube" ? "chamada__juntos-video" : "chamada__juntos-som"}
      src={src}
      title={midia.tipo === "youtube" ? "Vídeo do YouTube da chamada" : "Faixa do SoundCloud da chamada"}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
      tabIndex={somente ? -1 : undefined}
    />
    {somente && juntos && midia.tipo === "youtube" && (
      <CartaoDeMusica id={midia.id} titulo={faixa.titulo} duracaoS={faixa.duracao} tocando={juntos.tocando} chamada={chamada} mudar={mudar} />
    )}
    </>
  );
}

// Modo Música: cobre o vídeo com a capa, o nome e os controles. Só o som sai.
function CartaoDeMusica({ id, titulo, duracaoS, tocando, chamada, mudar }: {
  id: string;
  titulo: string;
  duracaoS: number;
  tocando: boolean;
  chamada: Chamada;
  mudar: (tocando: boolean, posicao: number) => void;
}) {
  const [, setRelogio] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setRelogio((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const ponto = duracaoS > 0 ? Math.min(duracaoS, chamada.posicaoJuntos()) : chamada.posicaoJuntos();
  const capa = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  return (
    <div className={tocando ? "musica musica--tocando" : "musica"}>
      <img className="musica__fundo" src={capa} alt="" />
      <img className="musica__capa" src={capa} alt="" />
      <div className="musica__info">
        <span className="musica__ondas" aria-hidden="true"><i /><i /><i /><i /></span>
        <strong title={titulo}>{titulo || "Carregando…"}</strong>
        <div className="musica__controles">
          <button type="button" aria-label={tocando ? "Pausar para todos" : "Tocar para todos"} title={tocando ? "Pausar para todos" : "Tocar para todos"} onClick={() => mudar(!tocando, ponto)}>
            {tocando ? <Pause aria-hidden="true" size={16} /> : <Play aria-hidden="true" size={16} />}
          </button>
          <span>{duracao(ponto * 1000)}</span>
          <input type="range" min={0} max={Math.max(1, Math.round(duracaoS))} value={Math.round(ponto)} aria-label="Ponto da música" disabled={duracaoS === 0}
            onChange={(e) => mudar(tocando, Number(e.target.value))} />
          <span>{duracao(duracaoS * 1000)}</span>
        </div>
      </div>
    </div>
  );
}
