// 2.7 · Juntos: assistir e ouvir junto dentro da chamada. Cada pessoa escolhe
// entrar ("Assistir junto"); o volume é só dela. Os players oficiais (YouTube
// e SoundCloud) rodam em iframes e são comandados por postMessage, sem
// scripts de fora (a CSP só libera os iframes).
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ExternalLink, LogOut, Play, Square, Users, Volume2 } from "lucide-react";
import { lerLinkJuntos, type LinkJuntos, type MidiaJuntos } from "@sapazana/shared";
import type { Chamada } from "../chamada";
import { CARENCIA_MS, decidir, enderecoExterno, nomeDoLink, type Relato } from "../juntos";

async function abrirFora(link: LinkJuntos) {
  const url = enderecoExterno(link);
  if ("__TAURI_INTERNALS__" in window) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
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

export function BotaoJuntos({ chamada }: { chamada: Chamada }) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const link = lerLinkJuntos(texto);

  function convidar(evento: FormEvent) {
    evento.preventDefault();
    if (link === null || link.tipo === "spotify") return;
    if (chamada.definirJuntos(link, true, 0)) {
      setAberto(false);
      setTexto("");
    }
  }

  return (
    <div className="chamada__ajustes">
      <button type="button" className="botao-conta" aria-expanded={aberto} title="Juntos (YouTube, SoundCloud, Spotify)" onClick={() => setAberto(!aberto)}>
        <IconeYoutube />
        Juntos
      </button>
      {aberto && (
        <form className="chamada__menu chamada__juntos-form" aria-label="Ouvir e assistir juntos" onSubmit={convidar}>
          <label className="chamada__campo">
            Link do YouTube, SoundCloud ou Spotify
            <input
              type="url"
              value={texto}
              // biome-ignore lint/a11y/noAutofocus: o painel abre para colar o link.
              autoFocus
              placeholder="https://"
              onChange={(e) => setTexto(e.target.value)}
            />
          </label>
          {texto.trim() !== "" && link === null && (
            <p className="chamada__nota">Esse link não é de um vídeo do YouTube, faixa do SoundCloud ou do Spotify.</p>
          )}
          {link !== null && link.tipo !== "spotify" && chamada.juntos !== null && !chamada.juntosEhMeu && (
            <p className="chamada__nota">Já tem algo tocando no Juntos. Só quem colocou pode trocar ou encerrar.</p>
          )}
          {link !== null && link.tipo !== "spotify" && (chamada.juntos === null || chamada.juntosEhMeu) && (
            <>
              <p className="chamada__nota">
                {nomeDoLink(link)}. Todo mundo na chamada vai ver o convite e escolher se entra.
              </p>
              <button type="submit" className="botao-conta">
                <Play aria-hidden="true" focusable="false" size={16} />
                Convidar a chamada
              </button>
            </>
          )}
          {link?.tipo === "spotify" && (
            <>
              <p className="chamada__nota">
                {nomeDoLink(link)}. O Spotify não deixa tocar junto aqui dentro. Para ouvir juntos, abra no Spotify,
                crie uma Jam (pede Premium) e mande o convite dela no chat.
              </p>
              <button type="button" className="botao-conta" onClick={() => void abrirFora(link)}>
                <ExternalLink aria-hidden="true" focusable="false" size={16} />
                Abrir no Spotify
              </button>
            </>
          )}
        </form>
      )}
    </div>
  );
}

// 2.7 · O Juntos é um quadro da tela da chamada, como uma Live: cinza com
// "Assistir junto" até a pessoa entrar; dentro, o player e os botões dele.
// Só quem colocou encerra para todos (o servidor também confere).
export function ConteudoJuntos({ chamada, nomes, volume }: { chamada: Chamada; nomes: Map<string, string> | null; volume: number }) {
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
          {juntos.midia.tipo === "youtube" ? "Assistir junto" : "Ouvir junto"}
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
  return <Player key={chave} chamada={chamada} midia={juntos.midia} volume={volume} aoErrar={(codigo) => setErro({ chave, codigo })} />;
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
  midia,
  volume,
  aoErrar,
}: {
  chamada: Chamada;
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

  return (
    <iframe
      ref={quadro}
      className={midia.tipo === "youtube" ? "chamada__juntos-video" : "chamada__juntos-som"}
      src={src}
      title={midia.tipo === "youtube" ? "Vídeo do YouTube da chamada" : "Faixa do SoundCloud da chamada"}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
    />
  );
}
