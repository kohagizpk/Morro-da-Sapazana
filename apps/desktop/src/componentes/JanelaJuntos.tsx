// A janela do Juntos: busca no YouTube (ou link), fila do canal, o que dá para
// continuar e o que tocou há pouco no servidor.
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Film, ListMusic, Music, Play, Plus, X } from "lucide-react";
import { lerLinkJuntos, type MidiaJuntos, type VideoJuntos, type VideoTocado } from "@sapazana/shared";
import type { FilaEHistorico } from "../api";
import type { Chamada } from "../chamada";
import type { GerenciadorSessao } from "../sessao";
import { enderecoExterno, nomeDoLink } from "../juntos";
import { duracao } from "./StatusChamada";

export type AcoesJuntosHttp = Pick<GerenciadorSessao, "buscarNoYoutube" | "lerFilaJuntos" | "mudarFilaJuntos" | "salvarProgressoJuntos">;

// Com quem colocou ainda na chamada, só essa pessoa troca (o servidor confere).
export function podeTrocar(chamada: Chamada): boolean {
  const dono = chamada.juntos?.dono;
  return chamada.juntosEhMeu || !dono || !chamada.pessoas().has(dono);
}

// Parou no meio: vale a pena continuar.
const paraContinuar = (v: VideoTocado) => v.position >= 10 && (v.duration === 0 || v.position < v.duration - 15);

function Linha({ video, sub, parou, children }: { video: VideoJuntos; sub?: string; parou?: number; children: React.ReactNode }) {
  return (
    <li className="juntos__linha">
      <span className="juntos__capa">
        <img src={`https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`} alt="" loading="lazy" />
        {video.duration > 0 && <span className="juntos__tempo">{duracao((parou ?? video.duration) * 1000)}</span>}
        {parou !== undefined && video.duration > 0 && <span className="juntos__andou" style={{ width: `${Math.min(100, (parou / video.duration) * 100)}%` }} />}
      </span>
      <span className="juntos__texto">
        <strong>{video.title}</strong>
        {sub && <small>{sub}</small>}
      </span>
      <span className="juntos__botoes">{children}</span>
    </li>
  );
}

export default function JanelaJuntos({ chamada, acoes, fechar }: { chamada: Chamada; acoes?: AcoesJuntosHttp; fechar: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const tocando = chamada.juntos?.midia;
  // Música: só o som. Vale para o que for tocado desta janela.
  const [musica, setMusica] = useState(tocando?.tipo !== "youtube" || tocando.musica === true);
  const [texto, setTexto] = useState("");
  const [achados, setAchados] = useState<VideoJuntos[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState("");
  const [dados, setDados] = useState<FilaEHistorico>({ queue: [], history: [] });
  const fase = chamada.fase;
  const serverId = fase.fase === "fora" ? "" : fase.serverId;
  const channelId = fase.fase === "fora" ? "" : fase.channelId;
  const link = lerLinkJuntos(texto);
  const travado = !podeTrocar(chamada);

  const ler = useCallback(async () => {
    const r = await acoes?.lerFilaJuntos(serverId, channelId);
    if (r?.ok) setDados({ queue: r.queue, history: r.history });
  }, [acoes, serverId, channelId]);

  useEffect(() => {
    const dialogo = caixa.current;
    dialogo?.showModal();
    dialogo?.querySelector("input")?.focus();
    return () => dialogo?.close();
  }, []);

  // shortcut: a fila dos outros aparece em até 4 s; um aviso em tempo real resolveria.
  useEffect(() => {
    void ler();
    const relogio = setInterval(() => void ler(), 4000);
    return () => clearInterval(relogio);
  }, [ler]);

  const doYoutube = (id: string): MidiaJuntos => ({ tipo: "youtube", id, ...(musica ? { musica: true as const } : {}) });

  function tocar(midia: MidiaJuntos, posicao = 0) {
    if (chamada.definirJuntos(midia, true, posicao)) fechar();
  }

  async function mudarFila(acao: Parameters<AcoesJuntosHttp["mudarFilaJuntos"]>[2]) {
    const r = await acoes?.mudarFilaJuntos(serverId, channelId, acao);
    setAviso(r?.ok ? (acao.tipo === "por" ? "Entrou na fila." : "") : "Não deu para mudar a fila. Tente de novo.");
    await ler();
    return r?.ok ? r.item : null;
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const q = texto.trim();
    if (q === "" || buscando) return;
    setAviso("");
    if (link !== null && link.tipo !== "youtube") return;
    setBuscando(true);
    const r = await acoes?.buscarNoYoutube(serverId, q, musica);
    setBuscando(false);
    if (!r?.ok) return setAviso("Não deu para buscar agora. Tente de novo.");
    setAchados(r.aviso === undefined ? r.videos : null);
    setAviso(r.aviso ?? (r.videos.length === 0 ? "Nada encontrado." : ""));
  }

  const botoes = (video: VideoJuntos) => (
    <>
      <button type="button" className="juntos__agora" disabled={travado} onClick={() => tocar(doYoutube(video.id))}>
        <Play aria-hidden="true" focusable="false" size={14} />
        Agora
      </button>
      <button type="button" className="juntos__fila" onClick={() => void mudarFila({ tipo: "por", video: { id: video.id, title: video.title, duration: video.duration } })}>
        <Plus aria-hidden="true" focusable="false" size={14} />
        Fila
      </button>
    </>
  );
  const continuar = dados.history.filter(paraContinuar).slice(0, 3);
  const recentes = dados.history.filter((v) => !continuar.includes(v));

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc já fecha o diálogo; o clique no fundo é só um atalho do mouse.
    <dialog ref={caixa} className="convites juntos" aria-labelledby="titulo-juntos" onCancel={(e) => { e.preventDefault(); fechar(); }}
      // Clique no fundo escurecido fecha.
      onClick={(e) => e.target === caixa.current && fechar()}>
      <div className="juntos__dentro">
        <header>
          <h2 id="titulo-juntos">Ouvir e assistir juntos</h2>
          <button type="button" className="convites-fechar" aria-label="Fechar" onClick={fechar}>
            <X aria-hidden="true" focusable="false" size={20} />
          </button>
        </header>
        <div className="juntos__modos">
          {([[true, Music, "Música", "só o som, sem vídeo"], [false, Film, "Vídeo", "toca com a imagem"]] as const).map(([valor, Icone, nome, explica]) => (
            <button key={nome} type="button" aria-pressed={musica === valor} onClick={() => { setMusica(valor); setAchados(null); }}>
              <strong><Icone aria-hidden="true" focusable="false" size={16} /> {nome}</strong>
              <small>{explica}</small>
            </button>
          ))}
        </div>
        <form className="juntos__busca" onSubmit={enviar}>
          <input type="text" autoComplete="off" aria-label="Nome ou link" placeholder="Escreva o nome ou cole um link" maxLength={200}
            value={texto} onChange={(e) => { setTexto(e.target.value); if (e.target.value === "") setAchados(null); }} />
          <button type="submit" className="juntos__agora" disabled={buscando}>{buscando ? "Buscando…" : "Buscar"}</button>
        </form>
        {travado && <p>Já tem algo tocando. Só quem colocou pode trocar, mas você pode colocar na fila.</p>}
        {aviso !== "" && <p role="status">{aviso}</p>}
        {link?.tipo === "soundcloud" && (
          <button type="button" className="juntos__agora" disabled={travado} onClick={() => tocar(link)}>
            <Play aria-hidden="true" focusable="false" size={14} />
            Tocar do SoundCloud
          </button>
        )}
        {link?.tipo === "spotify" && (
          <>
            <p>{nomeDoLink(link)}. O Spotify não deixa tocar junto aqui dentro. Para ouvir juntos, abra no Spotify, crie uma Jam (pede Premium) e mande o convite dela no chat.</p>
            <button type="button" className="juntos__fila" onClick={() => window.open(enderecoExterno(link), "_blank", "noopener,noreferrer")}>
              <ExternalLink aria-hidden="true" focusable="false" size={14} />
              Abrir no Spotify
            </button>
          </>
        )}
        <div className="juntos__listas">
          {achados !== null ? (
            <>
              <h3>Resultados</h3>
              <ul>{achados.map((v) => <Linha key={v.id} video={v}>{botoes(v)}</Linha>)}</ul>
            </>
          ) : (
            <>
              {dados.queue.length > 0 && (
                <>
                  <h3><ListMusic aria-hidden="true" focusable="false" size={16} /> Fila</h3>
                  <ul>
                    {dados.queue.map((item) => (
                      <Linha key={item.key} video={item}>
                        <button type="button" className="juntos__agora" disabled={travado}
                          onClick={() => { void mudarFila({ tipo: "tirar", key: item.key }); tocar(doYoutube(item.id)); }}>
                          <Play aria-hidden="true" focusable="false" size={14} />
                          Agora
                        </button>
                        <button type="button" className="juntos__fila" onClick={() => void mudarFila({ tipo: "tirar", key: item.key })}>Tirar</button>
                      </Linha>
                    ))}
                  </ul>
                </>
              )}
              {continuar.length > 0 && (
                <>
                  <h3>Continuar de onde parou</h3>
                  <ul>
                    {continuar.map((v) => (
                      <Linha key={v.id} video={v} parou={v.position} sub={`parou em ${duracao(v.position * 1000)}${v.duration > 0 ? ` de ${duracao(v.duration * 1000)}` : ""}`}>
                        <button type="button" className="juntos__agora" disabled={travado} onClick={() => tocar(doYoutube(v.id), v.position)}>
                          <Play aria-hidden="true" focusable="false" size={14} />
                          Retomar
                        </button>
                      </Linha>
                    ))}
                  </ul>
                </>
              )}
              {recentes.length > 0 && (
                <>
                  <h3>Tocados há pouco</h3>
                  <ul>{recentes.map((v) => <Linha key={v.id} video={v}>{botoes(v)}</Linha>)}</ul>
                </>
              )}
              {dados.queue.length === 0 && dados.history.length === 0 && <p>Busque uma música ou um vídeo para começar.</p>}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
