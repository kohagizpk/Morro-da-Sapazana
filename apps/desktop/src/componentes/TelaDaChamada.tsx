// Tela da chamada, como no Discord: cada pessoa num quadro (a câmera no lugar
// da bolha quando ligada), cada Live e o Juntos num quadro à parte. A Live de
// outra pessoa fica cinza com "Assistir" até a pessoa escolher assistir, e mostra
// quem está assistindo. Um quadro vai para o foco (grande, com os outros em fila
// embaixo) ou para a tela cheia; a Live de outra pessoa tem volume próprio.
// Clicar na bolha abre o cartão da pessoa; o botão direito, o menu dela (com Volume).
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Expand, Eye, Maximize2, Minimize2, MessageSquare, MonitorPlay, Volume2, VolumeX, X } from "lucide-react";
import { type PessoaAmizade, urlDaImagem } from "../api";
import type { Chamada } from "../chamada";
import { nomeDoLink } from "../juntos";
import { inicialDoNome } from "../mensagens";
import type { AbrirPessoa } from "./CartaoPerfil";
import { aplicarSaida } from "./ControlesDaChamada";
import Foto from "./Foto";
import IconesDeEstado from "./IconesDeEstado";
import { AcoesJuntos, ConteudoJuntos } from "./Juntos";
import Contagem from "./Contagem";
import { BotoesDaChamada, MenuDeVolume } from "./PainelChamada";
import type { DadosDeSons } from "./Soundboard";

function Video({ fluxo, mudo, saida, rotulo, volume }: {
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

interface Quadro {
  chave: string;
  id: string;
  tipo: "pessoa" | "live" | "juntos";
  legenda: string;
  fluxo: MediaStream | null;
  local: boolean;
}

function Bolha({ id, legenda }: { id: string; legenda: string }) {
  return (
    <Foto
      url={urlDaImagem({ tipo: "avatar", id })}
      className="chamada__bolha"
      fallback={
        <span className="chamada__bolha" aria-hidden="true">
          {inicialDoNome(legenda)}
        </span>
      }
    />
  );
}

// Olho com quantos assistem; abre a lista de nomes.
function Espectadores({ nomes }: { nomes: string[] }) {
  if (nomes.length === 0) return null;
  return (
    <details className="chamada__espectadores" onDoubleClick={(e) => e.stopPropagation()}>
      <summary title={`Assistindo: ${nomes.join(", ")}`} aria-label={`${nomes.length} assistindo`}>
        <Eye aria-hidden="true" size={14} />
        {nomes.length}
      </summary>
      <ul aria-label="Quem está assistindo">
        {nomes.map((nome) => (
          <li data-nao-traduzir key={nome}>{nome}</li>
        ))}
      </ul>
    </details>
  );
}

function QuadroDaChamada({ quadro, chamada, emFoco, falando, mudo, surdo, mudoServidor, surdoServidor, conteudo, acoes, espectadores, aoMenu, aoAbrir }: {
  quadro: Quadro;
  chamada: Chamada;
  emFoco: boolean;
  falando: boolean;
  mudo: boolean;
  surdo: boolean;
  mudoServidor: boolean;
  surdoServidor: boolean;
  // No lugar do vídeo ou da bolha (o Juntos e a Live sem assistir).
  conteudo?: ReactNode;
  acoes?: ReactNode;
  espectadores?: string[];
  aoMenu?: (evento: MouseEvent<HTMLElement>) => void;
  aoAbrir?: (gatilho: HTMLElement) => void;
}) {
  const caixa = useRef<HTMLElement>(null);
  const [cheia, setCheia] = useState(false);
  useEffect(() => {
    const mudou = () => setCheia(document.fullscreenElement === caixa.current);
    document.addEventListener("fullscreenchange", mudou);
    return () => document.removeEventListener("fullscreenchange", mudou);
  }, []);
  const { chave, id, tipo, legenda, fluxo, local } = quadro;
  const live = tipo === "live";
  const volume = live && !local ? chamada.volumeLiveDe(id) : 1;
  return (
    <figure
      ref={caixa}
      className={`chamada__quadro chamada__quadro--${tipo}${conteudo ? " chamada__quadro--parada" : ""}${falando && tipo === "pessoa" ? " chamada__quadro--falando" : ""}${emFoco ? " chamada__quadro--foco" : ""}`}
      onDoubleClick={() => chamada.focarTela(emFoco ? null : chave)}
      onContextMenu={aoMenu}
    >
      {conteudo ??
        (fluxo ? (
          // A voz toca à parte (SomDaChamada): só a Live de outra pessoa sai por aqui.
          <Video fluxo={fluxo} mudo={!live || local || chamada.surdo} saida={chamada.saidaId} rotulo={legenda} volume={volume} />
        ) : aoAbrir ? (
          <button
            type="button"
            className="chamada__bolha-botao"
            aria-haspopup="dialog"
            aria-label={`Abrir o perfil de ${legenda}`}
            onClick={(e) => aoAbrir(e.currentTarget)}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <Bolha id={id} legenda={legenda} />
          </button>
        ) : (
          <Bolha id={id} legenda={legenda} />
        ))}
      <figcaption>
        <IconesDeEstado mudo={mudo} surdo={surdo} mudoServidor={mudoServidor} surdoServidor={surdoServidor} />
        {tipo === "pessoa" ? <span data-nao-traduzir>{legenda}</span> : legenda}
      </figcaption>
      {espectadores && <Espectadores nomes={espectadores} />}
      <div className="chamada__quadro-acoes">
        {live && !local && !conteudo && (
          <label className="chamada__quadro-volume" title={`Volume da Live: ${Math.round(volume * 100)}%`}>
            {volume === 0 ? <VolumeX aria-hidden="true" size={16} /> : <Volume2 aria-hidden="true" size={16} />}
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(volume * 100)}
              aria-label={`Volume de ${legenda}`}
              onChange={(e) => chamada.definirVolumeLive(id, Number(e.target.value) / 100)}
            />
          </label>
        )}
        {acoes}
        <button
          type="button"
          className="chamada__quadro-botao"
          aria-pressed={emFoco}
          title={emFoco ? "Mostrar todos" : "Aumentar (foco)"}
          aria-label={emFoco ? `Mostrar todos (saindo do foco em ${legenda})` : `Focar em ${legenda}`}
          onClick={() => chamada.focarTela(emFoco ? null : chave)}
        >
          {emFoco ? <Minimize2 aria-hidden="true" size={16} /> : <Maximize2 aria-hidden="true" size={16} />}
        </button>
        <button
          type="button"
          className="chamada__quadro-botao"
          title={cheia ? "Sair da tela cheia" : "Tela cheia"}
          aria-label={cheia ? `Sair da tela cheia: ${legenda}` : `Tela cheia: ${legenda}`}
          onClick={() => (cheia ? void document.exitFullscreen() : void caixa.current?.requestFullscreen())}
        >
          <Expand aria-hidden="true" size={16} />
        </button>
        {live && !local && !conteudo && (
          <button
            type="button"
            className="chamada__quadro-botao"
            title="Parar de assistir"
            aria-label={`Parar de assistir: ${legenda}`}
            onClick={() => chamada.assistirLive(id, false)}
          >
            <X aria-hidden="true" size={16} />
          </button>
        )}
      </div>
    </figure>
  );
}

export default function TelaDaChamada({ chamada, nomes, membros, idConta, falando, nomeDoCanal, chatAberto, aoAlternarChat, aoAbrirPessoa, sons }: {
  chamada: Chamada;
  nomes: Map<string, string> | null;
  membros: Map<string, PessoaAmizade> | null;
  idConta: string;
  falando: ReadonlySet<string>;
  nomeDoCanal: string;
  chatAberto: boolean;
  aoAlternarChat: () => void;
  aoAbrirPessoa?: AbrirPessoa;
  sons?: DadosDeSons;
}) {
  const [volumeJuntos, setVolumeJuntos] = useState(80);
  const [menuVolume, setMenuVolume] = useState<{ id: string; x: number; y: number } | null>(null);
  const nome = (id: string) => nomes?.get(id) ?? (id === idConta ? "Você" : "Alguém");
  const lives: Quadro[] = [];
  const pessoas: Quadro[] = [];
  const outras = [...chamada.pessoas()];
  if (chamada.juntos)
    lives.push({ chave: "juntos", id: "juntos", tipo: "juntos", legenda: `Juntos · ${nomeDoLink(chamada.juntos.midia)}`, fluxo: null, local: false });
  if (chamada.liveLocal)
    lives.push({ chave: "eu-live", id: idConta, tipo: "live", legenda: "Sua Live", fluxo: chamada.liveLocal, local: true });
  pessoas.push({ chave: idConta, id: idConta, tipo: "pessoa", legenda: nome(idConta), fluxo: chamada.cameraLocal, local: true });
  for (const [id, pessoa] of outras) {
    if (chamada.liveDisponivel(id))
      lives.push({ chave: `${id}-live`, id, tipo: "live", legenda: `Live de ${nome(id)}`, fluxo: pessoa.live, local: false });
    pessoas.push({ chave: id, id, tipo: "pessoa", legenda: nome(id), fluxo: pessoa.camera, local: false });
  }
  const quadros = [...lives, ...pessoas];
  const foco = quadros.find((q) => q.chave === chamada.telaEmFoco)?.chave ?? null;

  // Mesmas opções da lista de membros: clique abre o cartão, botão direito o menu (com Volume).
  const abrir = (id: string) => {
    const pessoa = membros?.get(id);
    return pessoa && aoAbrirPessoa ? (gatilho: HTMLElement) => aoAbrirPessoa(pessoa, gatilho) : undefined;
  };
  const menu = (id: string) => (evento: MouseEvent<HTMLElement>) => {
    evento.preventDefault();
    const pessoa = membros?.get(id);
    const posicao = { x: evento.clientX, y: evento.clientY };
    const volume = id === idConta ? [] : [{ rotulo: "Volume", icone: <Volume2 aria-hidden="true" focusable="false" size={16} />, agir: () => {}, volume: { valor: chamada.volumeDe(id), aoMudar: (v: number) => chamada.definirVolume(id, v) } }];
    const servidorId = chamada.fase.fase !== "fora" ? chamada.fase.serverId : undefined;
    if (pessoa && aoAbrirPessoa) aoAbrirPessoa(pessoa, evento.currentTarget, { ...posicao, extras: volume, servidorId });
    else if (id !== idConta) setMenuVolume({ id, ...posicao });
  };
  const assistindo = (id: string) => [...chamada.espectadoresDe(id).map(nome), ...(id !== idConta && chamada.assistindoLive(id) ? [nome(idConta)] : [])];

  return (
    <section className="chamada__tela" aria-label={`Chamada de ${nomeDoCanal}`}>
      <p className="chamada__tela-cabeca">
        <span data-nao-traduzir>{nomeDoCanal}</span>
        <span>
          {pessoas.length} {pessoas.length === 1 ? "pessoa" : "pessoas"}
        </span>
        {/* O chat da chamada fica no canto de cima, à direita (abre a coluna lateral). */}
        <button type="button" className="botao-conta chamada__chat-topo" aria-pressed={chatAberto} title="Chat da chamada" onClick={aoAlternarChat}>
          <MessageSquare aria-hidden="true" focusable="false" size={16} />
          Chat
          {chamada.fase.fase === "dentro" && <Contagem chave={`${chamada.fase.serverId}/${chamada.fase.channelId}`} />}
        </button>
      </p>
      <div className={`chamada__grade${foco ? " chamada__grade--foco" : ""}`} data-quadros={Math.min(quadros.length, 9)}>
        {quadros.map((quadro) => {
          const comum = {
            quadro,
            chamada,
            emFoco: quadro.chave === foco,
            falando: falando.has(quadro.id),
            mudo: quadro.tipo === "pessoa" && (quadro.local ? chamada.mudoProprio : chamada.estadoDe(quadro.id).muted),
            surdo: quadro.tipo === "pessoa" && (quadro.local ? chamada.surdoProprio : chamada.estadoDe(quadro.id).deafened),
            mudoServidor: quadro.tipo === "pessoa" && chamada.marcadoMudoNoServidor(quadro.id),
            surdoServidor: quadro.tipo === "pessoa" && chamada.ensurdecidoNoServidor(quadro.id),
          };
          if (quadro.tipo === "juntos")
            return (
              <QuadroDaChamada
                key={quadro.chave}
                {...comum}
                conteudo={<ConteudoJuntos chamada={chamada} nomes={nomes} volume={volumeJuntos} acoes={sons?.acoes} />}
                acoes={<AcoesJuntos chamada={chamada} volume={volumeJuntos} aoMudarVolume={setVolumeJuntos} />}
              />
            );
          if (quadro.tipo === "live") {
            const parada = !quadro.local && !chamada.assistindoLive(quadro.id);
            return (
              <QuadroDaChamada
                key={quadro.chave}
                {...comum}
                espectadores={assistindo(quadro.id)}
                aoMenu={quadro.local ? undefined : menu(quadro.id)}
                conteudo={
                  parada ? (
                    <div className="chamada__parada">
                      <Bolha id={quadro.id} legenda={nome(quadro.id)} />
                      <button type="button" className="botao-conta" onClick={() => chamada.assistirLive(quadro.id, true)}>
                        <MonitorPlay aria-hidden="true" focusable="false" size={16} />
                        Assistir à Live
                      </button>
                    </div>
                  ) : undefined
                }
              />
            );
          }
          return <QuadroDaChamada key={quadro.chave} {...comum} aoMenu={menu(quadro.id)} aoAbrir={abrir(quadro.id)} />;
        })}
      </div>
      {menuVolume !== null && (
        <MenuDeVolume
          nome={nome(menuVolume.id)}
          volume={chamada.volumeDe(menuVolume.id)}
          posicao={menuVolume}
          aoMudar={(v) => chamada.definirVolume(menuVolume.id, v)}
          aoFechar={() => setMenuVolume(null)}
        />
      )}
      <div className="chamada__tela-botoes">
        <BotoesDaChamada chamada={chamada} sons={sons} />
      </div>
    </section>
  );
}
