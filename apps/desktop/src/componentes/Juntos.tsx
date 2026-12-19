// 2.7 · Juntos: assistir e ouvir junto dentro da chamada. Cada pessoa escolhe
// entrar ("Assistir junto"); o volume é só dela. Os players oficiais (YouTube
// e SoundCloud) rodam em iframes e são comandados por postMessage, sem
// scripts de fora (a CSP só libera os iframes).
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ExternalLink, LogOut, Play, Square, Users } from "lucide-react";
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
          {link !== null && link.tipo !== "spotify" && (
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

export function PainelJuntos({ chamada, nomes }: { chamada: Chamada; nomes: Map<string, string> | null }) {
  const juntos = chamada.juntos;
  const chave = juntos ? chaveDa(juntos.midia) : null;
  // Quem começou já entra; os outros escolhem. Vale até a atividade mudar.
  const [aderiu, setAderiu] = useState<string | null>(null);
  const [volume, setVolume] = useState(80);
  const [erro, setErro] = useState<number | null>(null);
  const comecouAqui = juntos?.de === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reage só à troca de atividade.
  useEffect(() => {
    setErro(null);
    if (chave !== null && comecouAqui) setAderiu(chave);
  }, [chave]);
  if (juntos === null || chave === null) return null;
  const quem = juntos.de === null ? "Você" : (nomes?.get(juntos.de) ?? "Alguém");
  const dentro = aderiu === chave;

  return (
    <section className="chamada__juntos" aria-label="Juntos">
      <p className="chamada__barra-texto">
        <Users aria-hidden="true" focusable="false" size={16} />
        {quem} colocou para a chamada: {nomeDoLink(juntos.midia)}
        {!juntos.tocando && " (pausado)"}
      </p>
      {dentro ? (
        <>
          {erro === null ? (
            <Player chamada={chamada} midia={juntos.midia} volume={volume} aoErrar={setErro} />
          ) : (
            <p role="alert" className="chamada__nota chamada__nota--erro">
              Este conteúdo não pode tocar dentro do app (código {erro}). Abra no{" "}
              {juntos.midia.tipo === "youtube" ? "YouTube" : "SoundCloud"}.
            </p>
          )}
          <label className="chamada__campo chamada__campo--linha">
            Volume (só para você)
            <input type="range" min={0} max={100} value={volume} onChange={(e) => setVolume(Number(e.target.value))} />
          </label>
        </>
      ) : (
        <button type="button" className="botao-conta" onClick={() => setAderiu(chave)}>
          <Play aria-hidden="true" focusable="false" size={16} />
          {juntos.midia.tipo === "youtube" ? "Assistir junto" : "Ouvir junto"}
        </button>
      )}
      <div className="chamada__juntos-acoes">
        {dentro && (
          <button type="button" className="botao-conta" onClick={() => setAderiu(null)}>
            <LogOut aria-hidden="true" focusable="false" size={16} />
            Sair da atividade
          </button>
        )}
        <button type="button" className="botao-conta" onClick={() => void abrirFora(juntos.midia)}>
          <ExternalLink aria-hidden="true" focusable="false" size={16} />
          Abrir no {juntos.midia.tipo === "youtube" ? "YouTube" : "SoundCloud"}
        </button>
        <button
          type="button"
          className="botao-conta chamada__sair"
          onClick={() => chamada.definirJuntos(null, false, 0)}
        >
          <Square aria-hidden="true" focusable="false" size={16} />
          Encerrar para todos
        </button>
      </div>
    </section>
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
