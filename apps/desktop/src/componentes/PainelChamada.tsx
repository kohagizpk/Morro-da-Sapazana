// 2.1 · Telas da chamada de voz: a lista no servidor aberto (quem está em cada
// canal e Entrar), a barra com Mutar e Sair que acompanha a pessoa em qualquer
// tela, e o som das outras pessoas. O motor está em ../chamada.ts.
import { Cronometro, JanelaStatusDaChamada } from "./StatusChamada";
import type { AbrirPessoa } from "./CartaoPerfil";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
  CircleAlert,
  MessageSquare,
  Headphones,
  HeadphoneOff,
  LoaderCircle,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Plus,
  Video,
  VideoOff,
  X,
  Volume2,
} from "lucide-react";
import { AjustesDeAudio, MenuDaLive } from "./ControlesDaChamada";
import { urlDaImagem, type Canal, type Moderacao, type PessoaAmizade, type Servidor } from "../api";
import { podeAgirSobre } from "../moderacao";
import { VOLUME_MAXIMO, type Chamada } from "../chamada";
import { inicialDoNome, MENSAGENS_DA_CHAMADA } from "../mensagens";
import { tocarSom } from "../sons";
import type { GerenciadorSessao } from "../sessao";
import Contagem from "./Contagem";
import { MarcaSilenciado } from "./Silenciar";
import Foto from "./Foto";
import IconesDeEstado from "./IconesDeEstado";
import { BotaoJuntos } from "./Juntos";
import { BotaoSoundboard, type DadosDeSons } from "./Soundboard";

// Tipo do dado arrastado ao mover alguém de chamada.
const TIPO_ARRASTE = "application/x-sapazana-pessoa";

export type AcoesMembros = Pick<GerenciadorSessao, "listarMembros">;

// Nomes de quem está nas chamadas: uma leitura ao abrir o servidor e outra se
// aparecer alguém que entrou no servidor depois dela.
function useMembros(serverId: string, acoes: AcoesMembros, naChamada: string[]): Map<string, PessoaAmizade> | null {
  const [lido, setLido] = useState<{ serverId: string; mapa: Map<string, PessoaAmizade> } | null>(null);
  const [leitura, setLeitura] = useState(0);
  const ultimaFalta = useRef("");

  // biome-ignore lint/correctness/useExhaustiveDependencies: "leitura" só pede uma nova leitura.
  useEffect(() => {
    if (serverId === "") return; // fora da chamada
    const controle = new AbortController();
    void acoes.listarMembros(serverId, controle.signal).then((resultado) => {
      if (resultado?.ok) setLido({ serverId, mapa: new Map(resultado.membros.map((pessoa) => [pessoa.id, pessoa])) });
    });
    return () => controle.abort();
  }, [acoes, serverId, leitura]);

  const mapa = lido?.serverId === serverId ? lido.mapa : null;
  const falta = mapa === null ? "" : naChamada.filter((id) => !mapa.has(id)).sort().join(",");
  useEffect(() => {
    if (falta !== "" && ultimaFalta.current !== falta) {
      ultimaFalta.current = falta;
      setLeitura((n) => n + 1);
    }
  }, [falta]);
  return mapa;
}

// Botão direito numa pessoa da chamada: volume só para quem ouve (0 a 200%).
export function MenuDeVolume({ nome, volume, posicao, aoMudar, aoFechar }: {
  nome: string;
  volume: number;
  posicao: { x: number; y: number };
  aoMudar: (volume: number) => void;
  aoFechar: () => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    caixa.current?.querySelector("input")?.focus();
    const fora = (e: globalThis.MouseEvent) => {
      if (!caixa.current?.contains(e.target as Node)) aoFechar();
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && aoFechar();
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
    };
  }, [aoFechar]);
  return (
    <div
      ref={caixa}
      role="dialog"
      aria-label={`Volume de ${nome}`}
      className="chamada__volume"
      style={{ left: Math.min(posicao.x, window.innerWidth - 240), top: Math.min(posicao.y, window.innerHeight - 120) }}
    >
      <label>
        Volume de {nome}: {Math.round(volume * 100)}%
        <input type="range" min={0} max={VOLUME_MAXIMO * 100} step={5} value={Math.round(volume * 100)} onChange={(e) => aoMudar(Number(e.target.value) / 100)} />
      </label>
      <button type="button" className="botao-conta" onClick={() => aoMudar(1)} disabled={volume === 1}>
        Voltar a 100%
      </button>
    </div>
  );
}

function Participante({ id, idConta, membros, chamada, falando, aoAbrir, moderacao }: {
  id: string;
  idConta: string;
  membros: Map<string, PessoaAmizade> | null;
  chamada: Chamada;
  falando: boolean;
  aoAbrir?: AbrirPessoa;
  moderacao: Moderacao | null;
}) {
  const voce = id === idConta;
  // Admin e dono arrastam quem está abaixo para outro canal de voz.
  const arrastavel = podeAgirSobre(moderacao, idConta, id);
  // Mudo e ensurdecido por escolha dela: o meu vem direto, o dos outros como avisaram.
  const proprio = voce ? { muted: chamada.mudoProprio, deafened: chamada.surdoProprio } : chamada.estadoDe(id);
  const surdoNoServidor = moderacao?.deafened.has(id) ?? false;
  const mudoNoServidor = moderacao?.muted.has(id) ?? false;
  const pessoa = membros?.get(id);
  const nome = pessoa?.displayName ?? "Alguém";
  const estado = voce ? undefined : chamada.pessoas().get(id)?.estado;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const volume = chamada.volumeDe(id);
  return (
    <li
      className="chamada__pessoa"
      draggable={arrastavel || undefined}
      onDragStart={
        arrastavel
          ? (evento) => {
              evento.dataTransfer.setData(TIPO_ARRASTE, id);
              evento.dataTransfer.effectAllowed = "move";
            }
          : undefined
      }
      onContextMenu={
        voce
          ? undefined
          : (evento) => {
              evento.preventDefault();
              const posicao = { x: evento.clientX, y: evento.clientY };
              // Com o menu da pessoa (perfil, amizade), o volume vira um item dele.
              const botao = evento.currentTarget.querySelector("button");
              if (pessoa && aoAbrir && botao)
                aoAbrir(pessoa, botao, { ...posicao, extras: [{ rotulo: "Volume", icone: <Volume2 aria-hidden="true" focusable="false" size={16} />, agir: () => {}, volume: { valor: volume, aoMudar: (v) => chamada.definirVolume(id, v) } }] });
              else setMenu(posicao);
            }
      }
    >
      <button
        type="button"
        className="chamada__abrir"
        disabled={pessoa === undefined || aoAbrir === undefined}
        aria-haspopup="dialog"
        onClick={(evento) => pessoa && aoAbrir?.(pessoa, evento.currentTarget)}
      >
        <Foto
          url={urlDaImagem({ tipo: "avatar", id })}
          className={`chamada__avatar${falando ? " chamada__avatar--falando" : ""}`}
          fallback={
            <span className={`chamada__avatar${falando ? " chamada__avatar--falando" : ""}`} aria-hidden="true">
              {inicialDoNome(pessoa?.username ?? nome)}
            </span>
          }
        />
        <span className="chamada__nome" data-nao-traduzir={pessoa ? "" : undefined}>
          {nome}
        </span>
        {falando && <span className="sr-only">falando agora</span>}
      </button>
      {(voce ? chamada.liveLocal : chamada.liveDisponivel(id)) && <span className="chamada__selo-live">AO VIVO</span>}
      {(mudoNoServidor || surdoNoServidor || proprio.muted || proprio.deafened) && (
        <span className="chamada__estado">
          <IconesDeEstado
            mudo={proprio.muted}
            surdo={proprio.deafened}
            mudoServidor={mudoNoServidor}
            surdoServidor={surdoNoServidor}
          />
        </span>
      )}
      {volume !== 1 && !voce && (
        <span className="chamada__estado" title={`Volume de ${nome}: ${Math.round(volume * 100)}%`}>
          <Volume2 aria-hidden="true" focusable="false" size={14} />
          {Math.round(volume * 100)}%
        </span>
      )}
      {menu !== null && <MenuDeVolume nome={nome} volume={volume} posicao={menu} aoMudar={(v) => chamada.definirVolume(id, v)} aoFechar={() => setMenu(null)} />}
      {estado === "conectando" && <span className="chamada__estado">conectando…</span>}
      {estado === "falhou" && (
        <span className="chamada__estado chamada__estado--falha" title="A rede de uma das pessoas pode estar bloqueando a chamada direta.">
          sem conexão direta
        </span>
      )}
    </li>
  );
}

// Lista de canais com quem está em cada chamada. Qualquer canal pode ter chamada.
export default function PainelChamada({
  selecionado,
  servidor,
  canais,
  chamada,
  idConta,
  acoes,
  conectado,
  aoCriar,
  aoMenu,
  falando,
  aoAbrirPessoa,
  aoAbrirChamada,
  aoVerChat,
  moderacao,
}: {
  moderacao: Moderacao | null;
  selecionado: string | null;
  // Clicar no canal de voz (entrando ou já dentro) abre a tela da chamada.
  aoAbrirChamada: () => void;
  // Ícone que aparece ao passar o mouse no canal: abre o chat dele, mesmo sem estar na chamada.
  aoVerChat?: (canal: Canal) => void;
  falando: ReadonlySet<string>;
  aoAbrirPessoa?: AbrirPessoa;
  // Só o dono: o + ao lado do título e o botão direito num canal de voz.
  aoCriar?: (gatilho: HTMLElement) => void;
  aoMenu?: (canal: Canal, evento: MouseEvent<HTMLElement>) => void;
  servidor: Servidor;
  // Só os canais de voz do servidor.
  canais: Canal[];
  chamada: Chamada;
  idConta: string;
  acoes: AcoesMembros;
  // O tempo real está ligado: sem ele não dá para entrar.
  conectado: boolean;
}) {
  const fase = chamada.fase;
  const ativas = chamada.chamadasDo(servidor.id);
  const membros = useMembros(servidor.id, acoes, ativas.flatMap((c) => c.participants));
  const aqui = fase.fase !== "fora" && fase.serverId === servidor.id ? fase.channelId : null;
  // Canal de voz sobre o qual alguém está sendo arrastado (admin movendo uma pessoa).
  const [soltarEm, setSoltarEm] = useState<string | null>(null);
  const [editandoStatus, setEditandoStatus] = useState(false);

  return (
    <section aria-labelledby="titulo-canais-voz">
      <div className="canais__cabeca">
        <h2 id="titulo-canais-voz">Chamadas de voz</h2>
        {aoCriar && (
          <button
            type="button"
            className="canais__acao"
            aria-label="Criar canal de voz"
            title="Criar canal de voz"
            onClick={(evento) => aoCriar(evento.currentTarget)}
          >
            <Plus aria-hidden="true" focusable="false" size={16} />
          </button>
        )}
      </div>
      <p role="alert" className="painel-sessao__alerta">
        {fase.fase === "fora" && fase.erro !== undefined && (
          <>
            <CircleAlert aria-hidden="true" focusable="false" size={16} />
            {MENSAGENS_DA_CHAMADA[fase.erro]}
          </>
        )}
      </p>
      {canais.length === 0 ? (
        <p>
          <Volume2 size={17} aria-hidden="true" />
          Sem canais de voz
        </p>
      ) : (
        <ul className="chamada__lista">
          {canais.map((canal) => {
            const participantes = ativas.find((c) => c.channelId === canal.id)?.participants ?? [];
            const estouAqui = aqui === canal.id;
            const info = participantes.length > 0 ? chamada.infoDe(canal.id) : undefined;
            return (
              <li
                key={canal.id}
                className={soltarEm === canal.id ? "chamada__canal chamada__canal--soltar" : "chamada__canal"}
                onDragOver={(evento) => {
                  if (!evento.dataTransfer.types.includes(TIPO_ARRASTE)) return;
                  evento.preventDefault();
                  evento.dataTransfer.dropEffect = "move";
                  if (soltarEm !== canal.id) setSoltarEm(canal.id);
                }}
                onDragLeave={(evento) => {
                  if (!evento.currentTarget.contains(evento.relatedTarget as Node | null)) setSoltarEm((atual) => (atual === canal.id ? null : atual));
                }}
                onDrop={(evento) => {
                  const quem = evento.dataTransfer.getData(TIPO_ARRASTE);
                  setSoltarEm(null);
                  if (quem === "" || participantes.includes(quem)) return;
                  evento.preventDefault();
                  chamada.moverPessoa(quem, canal.id);
                }}
              >
                {/* Como no Discord: clicar no canal de voz já entra na chamada. */}
                <button
                  type="button"
                  className="canais__item chamada__linha"
                  aria-current={canal.id === selecionado ? "true" : undefined}
                  aria-haspopup={aoMenu ? "menu" : undefined}
                  data-canal={canal.id}
                  onContextMenu={aoMenu && ((evento) => aoMenu(canal, evento))}
                  aria-disabled={(!estouAqui && !conectado) || undefined}
                  aria-label={estouAqui ? `Abrir a tela da chamada de ${canal.name}` : `Entrar na chamada de ${canal.name}`}
                  title={conectado || estouAqui ? canal.name : "Sem conexão em tempo real agora"}
                  onClick={() => {
                    if (estouAqui) aoAbrirChamada();
                    else if (conectado) {
                      void chamada.entrar(servidor.id, canal.id);
                      aoAbrirChamada();
                    }
                  }}
                >
                  <Volume2 aria-hidden="true" focusable="false" size={16} />
                  <span className="canais__nome">{canal.name}</span>
                  <MarcaSilenciado id={canal.id} />
                  <Contagem chave={`${servidor.id}/${canal.id}`} />
                  {participantes.length > 0 && (
                    <span className="chamada__contagem">
                      {info ? <Cronometro desde={info.desde} /> : participantes.length}
                      <span className="sr-only">{participantes.length === 1 ? " pessoa na chamada" : " pessoas na chamada"}</span>
                    </span>
                  )}
                </button>
                {aoVerChat && (
                  <button type="button" className="chamada__ver-chat" aria-label={`Ver o chat de ${canal.name}`} title="Ver o chat" onClick={() => aoVerChat(canal)}>
                    <MessageSquare aria-hidden="true" focusable="false" size={15} />
                  </button>
                )}
                {info && estouAqui ? (
                  <button type="button" className="chamada__status" title="Mudar o status da chamada" onClick={() => setEditandoStatus(true)}>
                    {info.status || "Definir status"}
                  </button>
                ) : (
                  info?.status && <p className="chamada__status">{info.status}</p>
                )}
                {participantes.length > 0 && (
                  <ul className="chamada__pessoas" aria-label={`Pessoas na chamada de ${canal.name}`}>
                    {participantes.map((id) => (
                      <Participante key={id} id={id} idConta={idConta} membros={membros} chamada={chamada} falando={falando.has(id)} aoAbrir={aoAbrirPessoa} moderacao={moderacao} />
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editandoStatus && aqui !== null && (
        <JanelaStatusDaChamada atual={chamada.infoDe(aqui)?.status ?? ""} aoSalvar={(texto) => chamada.definirStatus(texto)} fechar={() => setEditandoStatus(false)} />
      )}
    </section>
  );
}

// Quem está na chamada (e quem escreveu no chat dela): o perfil, para o cartão e o
// menu da pessoa, e os nomes.
export function useMembrosDaChamada(
  chamada: Chamada | null,
  acoes: AcoesMembros,
): { membros: Map<string, PessoaAmizade> | null; nomes: Map<string, string> | null } {
  const fase = chamada?.fase;
  const serverId = fase === undefined || fase.fase === "fora" ? "" : fase.serverId;
  const membros = useMembros(serverId, acoes, chamada ? [...chamada.pessoas().keys(), ...chamada.chat.map((m) => m.de)] : []);
  const nomes = useMemo(() => membros && new Map([...membros].map(([id, pessoa]) => [id, pessoa.displayName])), [membros]);
  return { membros, nomes };
}

// Controles da chamada, só os ícones (o nome de cada um vai no title e para o
// leitor de tela). Ficam no pé da coluna de canais, como no Discord.
// Os botões da chamada, só ícones (o nome de cada um vai no title e para o
// leitor de tela). No pé da coluna de canais e embaixo da tela da chamada.
export function BotoesDaChamada({ chamada, sons }: { chamada: Chamada; sons?: DadosDeSons }) {
  const entrando = chamada.fase.fase === "entrando";
  const mudo = chamada.mudo || chamada.surdo;
  const camera = chamada.cameraLocal ? "Desligar câmera" : "Câmera";
  return (
    <div className="chamada__botoes">
      <button type="button" className="botao-conta" aria-pressed={mudo} title={mudo ? "Ativar microfone" : "Silenciar"} onClick={() => {
        // Sair do mudo estando ensurdecido também volta a ouvir.
        const eraSurdo = chamada.surdo;
        chamada.alternarMudo();
        tocarSom(eraSurdo ? "desensurdeceu" : chamada.mudo ? "mutou" : "desmutou");
      }}>
        {mudo ? <MicOff aria-hidden="true" focusable="false" size={16} /> : <Mic aria-hidden="true" focusable="false" size={16} />}
        {mudo ? "Ativar microfone" : "Silenciar"}
      </button>
      <button
        type="button"
        className="botao-conta"
        aria-pressed={chamada.surdo}
        title={chamada.surdo ? "Voltar a ouvir" : "Ensurdecer"}
        onClick={() => {
          chamada.alternarSurdo();
          tocarSom(chamada.surdo ? "ensurdeceu" : "desensurdeceu");
        }}
      >
        {chamada.surdo ? (
          <HeadphoneOff aria-hidden="true" focusable="false" size={16} />
        ) : (
          <Headphones aria-hidden="true" focusable="false" size={16} />
        )}
        {chamada.surdo ? "Voltar a ouvir" : "Ensurdecer"}
      </button>
      {!entrando && (
        <>
          <button
            type="button"
            className="botao-conta"
            aria-pressed={chamada.cameraLocal !== null}
            title={camera}
            onClick={() => (chamada.cameraLocal ? chamada.desligarCamera() : void chamada.ligarCamera())}
          >
            {chamada.cameraLocal ? (
              <VideoOff aria-hidden="true" focusable="false" size={16} />
            ) : (
              <Video aria-hidden="true" focusable="false" size={16} />
            )}
            {camera}
          </button>
          <MenuDaLive chamada={chamada} />
          <BotaoJuntos chamada={chamada} acoes={sons?.acoes} />
          {sons && <BotaoSoundboard chamada={chamada} sons={sons} />}
        </>
      )}
      <AjustesDeAudio chamada={chamada} />
      <button type="button" className="botao-conta chamada__sair" title="Sair da chamada" onClick={() => chamada.sair()}>
        <PhoneOff aria-hidden="true" focusable="false" size={16} />
        Sair da chamada
      </button>
    </div>
  );
}

// Quadro da chamada no pé da coluna de canais, como no Discord. Clicar no
// "Em chamada" abre a tela da chamada.
export function BarraDaChamada({
  chamada,
  onde,
  sons,
  aoAbrir,
}: {
  chamada: Chamada;
  onde: string;
  sons?: DadosDeSons;
  aoAbrir: () => void;
}) {
  const fase = chamada.fase;
  if (fase.fase === "fora") return null;
  const entrando = fase.fase === "entrando";
  return (
    <section className="chamada__controles" aria-label="Chamada de voz">
      <p role="status" className="chamada__barra-texto">
        {entrando ? (
          <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={14} />
        ) : (
          <Phone aria-hidden="true" focusable="false" size={14} />
        )}
        {entrando ? (
          <span>Entrando na chamada…</span>
        ) : (
          <button type="button" className="chamada__abrir-tela" title={`Abrir a tela da chamada: ${onde}`} onClick={aoAbrir}>
            Em chamada: {onde}
          </button>
        )}
      </p>
      <BotoesDaChamada chamada={chamada} sons={sons} />
    </section>
  );
}

// Aviso de câmera ou Live que não ligou: pequeno, por cima da tela, com X para
// fechar. Câmeras, Lives e o Juntos ficam na tela da chamada (TelaDaChamada).
export function CenaDaChamada({ chamada }: { chamada: Chamada }) {
  if (chamada.fase.fase === "fora" || chamada.erroMidia === null) return null;
  return (
    <div role="alert" className="chamada__aviso">
      <CircleAlert aria-hidden="true" focusable="false" size={16} />
      <span>{MENSAGENS_DA_CHAMADA[chamada.erroMidia]}</span>
      <button type="button" className="chamada__aviso-fechar" aria-label="Fechar o aviso" title="Fechar" onClick={() => chamada.limparErroMidia()}>
        <X aria-hidden="true" focusable="false" size={16} />
      </button>
    </div>
  );
}

// A voz chega baixa (microfone sem ganho automático): todo mundo é ouvido com este ganho a mais, que o volume
// de cada pessoa (100% = normal) multiplica. O limitador evita estourar quando alguém grita.
const GANHO_BASE_DA_VOZ = 2;

function SomDaPessoa({ audio, saida, surdo, volume }: { audio: MediaStream; saida: string | null; surdo: boolean; volume: number }) {
  const elemento = useRef<HTMLAudioElement>(null);
  const ganho = useRef<GainNode | null>(null);
  const contexto = useRef<(AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null>(null);
  useEffect(() => {
    if (elemento.current) elemento.current.srcObject = audio;
  }, [audio]);
  // O <audio> segue ligado, sem volume, porque o Chromium só entrega a voz remota se houver um elemento tocando;
  // quem soa é o ganho do Web Audio.
  useEffect(() => {
    const c = new AudioContext();
    const g = c.createGain();
    const limitador = c.createDynamicsCompressor();
    limitador.threshold.value = -6;
    limitador.knee.value = 0;
    limitador.ratio.value = 20;
    limitador.attack.value = 0.003;
    limitador.release.value = 0.1;
    c.createMediaStreamSource(audio).connect(g);
    g.connect(limitador);
    limitador.connect(c.destination);
    void c.resume().catch(() => {});
    contexto.current = c;
    ganho.current = g;
    return () => {
      ganho.current = null;
      contexto.current = null;
      void c.close();
    };
  }, [audio]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: "audio" recria o ganho, que precisa do volume de novo.
  useEffect(() => {
    if (elemento.current) elemento.current.volume = 0;
    if (ganho.current) ganho.current.gain.value = surdo ? 0 : volume * GANHO_BASE_DA_VOZ;
  }, [volume, surdo, audio]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: "audio" recria o contexto, que precisa da saída de novo.
  useEffect(() => {
    void contexto.current?.setSinkId?.(saida ?? "").catch(() => {});
  }, [saida, audio]);
  // biome-ignore lint/a11y/useMediaCaption: voz ao vivo de outra pessoa, não há legenda.
  return <audio ref={elemento} autoPlay muted={surdo} />;
}

// Fica na tela principal inteira: o som não pode parar ao trocar de tela.
export function SomDaChamada({ chamada }: { chamada: Chamada }) {
  return (
    <>
      {[...chamada.pessoas()].map(([id, pessoa]) =>
        pessoa.audio === null ? null : (
          <SomDaPessoa key={id} audio={pessoa.audio} saida={chamada.saidaId} surdo={chamada.surdo || chamada.silenciadoNoServidor(id)} volume={chamada.volumeDe(id)} />
        ),
      )}
    </>
  );
}
