// Tela da chamada, como no Discord: cada pessoa num quadro (a câmera no lugar
// da bolha quando ligada) e cada Live num quadro à parte. Um quadro vai para o
// foco (grande, com os outros em fila embaixo) ou para a tela cheia; a Live de
// outra pessoa tem volume próprio, só para quem assiste.
import { useEffect, useRef, useState } from "react";
import { Expand, Maximize2, MicOff, Minimize2, Volume2, VolumeX, X } from "lucide-react";
import { urlDaImagem } from "../api";
import type { Chamada } from "../chamada";
import { inicialDoNome } from "../mensagens";
import { aplicarSaida } from "./ControlesDaChamada";
import Foto from "./Foto";
import { BotoesDaChamada } from "./PainelChamada";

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
  tipo: "pessoa" | "live";
  legenda: string;
  fluxo: MediaStream | null;
  local: boolean;
}

function QuadroDaChamada({ quadro, chamada, emFoco, falando, mudo }: {
  quadro: Quadro;
  chamada: Chamada;
  emFoco: boolean;
  falando: boolean;
  mudo: boolean;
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
      className={`chamada__quadro chamada__quadro--${tipo}${falando && !live ? " chamada__quadro--falando" : ""}${emFoco ? " chamada__quadro--foco" : ""}`}
      onDoubleClick={() => chamada.focarTela(emFoco ? null : chave)}
    >
      {fluxo ? (
        // A voz toca à parte (SomDaChamada): só a Live de outra pessoa sai por aqui.
        <Video fluxo={fluxo} mudo={!live || local || chamada.surdo} saida={chamada.saidaId} rotulo={legenda} volume={volume} />
      ) : (
        <Foto
          url={urlDaImagem({ tipo: "avatar", id })}
          className="chamada__bolha"
          fallback={
            <span className="chamada__bolha" aria-hidden="true">
              {inicialDoNome(legenda)}
            </span>
          }
        />
      )}
      <figcaption>
        {mudo && <MicOff aria-label="no mudo" size={14} />}
        {legenda}
      </figcaption>
      <div className="chamada__quadro-acoes">
        {live && !local && (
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
        {live && (
          <button
            type="button"
            className="chamada__quadro-botao"
            title={local ? "Esconder a prévia (a transmissão continua)" : "Parar de assistir"}
            aria-label={local ? `Esconder a prévia: ${legenda}` : `Parar de assistir: ${legenda}`}
            onClick={() => chamada.fecharTela(chave)}
          >
            <X aria-hidden="true" size={16} />
          </button>
        )}
      </div>
    </figure>
  );
}

export default function TelaDaChamada({ chamada, nomes, idConta, falando, nomeDoCanal, chatAberto, aoAlternarChat }: {
  chamada: Chamada;
  nomes: Map<string, string> | null;
  idConta: string;
  falando: ReadonlySet<string>;
  nomeDoCanal: string;
  chatAberto: boolean;
  aoAlternarChat: () => void;
}) {
  const nome = (id: string) => (id === idConta ? `${nomes?.get(id) ?? "Você"} (você)` : (nomes?.get(id) ?? "Alguém"));
  const lives: Quadro[] = [];
  const pessoas: Quadro[] = [];
  const outras = [...chamada.pessoas()];
  if (chamada.liveLocal)
    lives.push({ chave: "eu-live", id: idConta, tipo: "live", legenda: "Sua Live", fluxo: chamada.liveLocal, local: true });
  pessoas.push({ chave: idConta, id: idConta, tipo: "pessoa", legenda: nome(idConta), fluxo: chamada.cameraLocal, local: true });
  for (const [id, pessoa] of outras) {
    if (pessoa.live)
      lives.push({ chave: `${id}-live`, id, tipo: "live", legenda: `Live de ${nome(id)}`, fluxo: pessoa.live, local: false });
    pessoas.push({ chave: id, id, tipo: "pessoa", legenda: nome(id), fluxo: pessoa.camera, local: false });
  }
  const fechadas = chamada.telasFechadas;
  const quadros = [...lives.filter((q) => !fechadas.has(q.chave)), ...pessoas];
  const escondidas = lives.length - lives.filter((q) => !fechadas.has(q.chave)).length;
  const foco = quadros.find((q) => q.chave === chamada.telaEmFoco)?.chave ?? null;

  return (
    <section className="chamada__tela" aria-label={`Chamada de ${nomeDoCanal}`}>
      <p className="chamada__tela-cabeca">
        <span>{nomeDoCanal}</span>
        <span>
          {pessoas.length} {pessoas.length === 1 ? "pessoa" : "pessoas"}
        </span>
        {escondidas > 0 && (
          <button type="button" className="chamada__abrir-tela" onClick={() => chamada.reabrirTelas()}>
            {escondidas === 1 ? "Voltar a assistir a Live" : `Voltar a assistir as ${escondidas} Lives`}
          </button>
        )}
      </p>
      <div className={`chamada__grade${foco ? " chamada__grade--foco" : ""}`} data-quadros={Math.min(quadros.length, 9)}>
        {quadros.map((quadro) => (
          <QuadroDaChamada
            key={quadro.chave}
            quadro={quadro}
            chamada={chamada}
            emFoco={quadro.chave === foco}
            falando={falando.has(quadro.id)}
            mudo={quadro.tipo === "pessoa" && quadro.local && (chamada.mudo || chamada.surdo)}
          />
        ))}
      </div>
      <div className="chamada__tela-botoes">
        <BotoesDaChamada chamada={chamada} chatAberto={chatAberto} aoAlternarChat={aoAlternarChat} />
      </div>
    </section>
  );
}
