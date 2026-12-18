// 2.1 · Telas da chamada de voz: a lista no servidor aberto (quem está em cada
// canal e Entrar), a barra com Mutar e Sair que acompanha a pessoa em qualquer
// tela, e o som das outras pessoas. O motor está em ../chamada.ts.
import { useEffect, useRef, useState, type MouseEvent } from "react";
import {
  CircleAlert,
  Headphones,
  HeadphoneOff,
  LoaderCircle,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Plus,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import { AjustesDeAudio, aplicarSaida, ChatDaChamada, MenuDaLive, PalcoDaChamada } from "./ControlesDaChamada";
import { urlDaImagem, type Canal, type PessoaAmizade, type Servidor } from "../api";
import type { Chamada, MensagemDaChamada } from "../chamada";
import { inicialDoNome, MENSAGENS_DA_CHAMADA } from "../mensagens";
import type { GerenciadorSessao } from "../sessao";
import Foto from "./Foto";
import { BotaoJuntos, PainelJuntos } from "./Juntos";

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

// Botão direito numa pessoa da chamada: volume só para quem ouve (0 a 100%).
function MenuDeVolume({ nome, volume, posicao, aoMudar, aoFechar }: {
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
        <input type="range" min={0} max={100} step={5} value={Math.round(volume * 100)} onChange={(e) => aoMudar(Number(e.target.value) / 100)} />
      </label>
      <button type="button" className="botao-conta" onClick={() => aoMudar(1)} disabled={volume === 1}>
        Voltar a 100%
      </button>
    </div>
  );
}

function Participante({ id, idConta, membros, chamada, falando, aoAbrir }: {
  id: string;
  idConta: string;
  membros: Map<string, PessoaAmizade> | null;
  chamada: Chamada;
  falando: boolean;
  aoAbrir?: (pessoa: PessoaAmizade, gatilho: HTMLElement) => void;
}) {
  const voce = id === idConta;
  const pessoa = membros?.get(id);
  const nome = pessoa?.displayName ?? "Alguém";
  const estado = voce ? undefined : chamada.pessoas().get(id)?.estado;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const volume = chamada.volumeDe(id);
  return (
    <li
      className="chamada__pessoa"
      onContextMenu={
        voce
          ? undefined
          : (evento) => {
              evento.preventDefault();
              setMenu({ x: evento.clientX, y: evento.clientY });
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
        <span className="chamada__nome">
          {nome}
          {voce && " (você)"}
        </span>
        {falando && <span className="sr-only">falando agora</span>}
      </button>
      {voce && chamada.mudo && (
        <span className="chamada__estado">
          <MicOff aria-hidden="true" focusable="false" size={14} />
          <span className="sr-only">no mudo</span>
        </span>
      )}
      {volume < 1 && !voce && (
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
}: {
  falando: ReadonlySet<string>;
  aoAbrirPessoa?: (pessoa: PessoaAmizade, gatilho: HTMLElement) => void;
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
            return (
              <li key={canal.id} className="chamada__canal">
                {/* Como no Discord: clicar no canal de voz já entra na chamada. */}
                <button
                  type="button"
                  className="canais__item chamada__linha"
                  aria-current={estouAqui ? "true" : undefined}
                  aria-haspopup={aoMenu ? "menu" : undefined}
                  data-canal={canal.id}
                  onContextMenu={aoMenu && ((evento) => aoMenu(canal, evento))}
                  aria-disabled={estouAqui || !conectado || undefined}
                  aria-label={estouAqui ? `Você está na chamada de ${canal.name}` : `Entrar na chamada de ${canal.name}`}
                  title={conectado ? canal.name : "Sem conexão em tempo real agora"}
                  onClick={() => {
                    if (!estouAqui && conectado) void chamada.entrar(servidor.id, canal.id);
                  }}
                >
                  <Volume2 aria-hidden="true" focusable="false" size={16} />
                  <span className="canais__nome">{canal.name}</span>
                  {participantes.length > 0 && (
                    <span className="chamada__contagem">
                      {participantes.length}
                      <span className="sr-only">{participantes.length === 1 ? " pessoa na chamada" : " pessoas na chamada"}</span>
                    </span>
                  )}
                </button>
                {participantes.length > 0 && (
                  <ul className="chamada__pessoas" aria-label={`Pessoas na chamada de ${canal.name}`}>
                    {participantes.map((id) => (
                      <Participante key={id} id={id} idConta={idConta} membros={membros} chamada={chamada} falando={falando.has(id)} aoAbrir={aoAbrirPessoa} />
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// Aparece em qualquer tela enquanto a pessoa está (ou entrando) numa chamada.
export function BarraDaChamada({
  chamada,
  onde,
  acoes,
  idConta,
}: {
  chamada: Chamada;
  onde: string;
  acoes: AcoesMembros;
  idConta: string;
}) {
  const fase = chamada.fase;
  const serverId = fase.fase === "fora" ? "" : fase.serverId;
  const membros = useMembros(serverId, acoes, [...chamada.pessoas().keys(), ...chamada.chat.map((m) => m.de)]);
  // 2.3: o chat abre num painel abaixo da barra; fechado, mostra quantas chegaram.
  const [chatAberto, setChatAberto] = useState(false);
  const [ultimaVista, setUltimaVista] = useState<MensagemDaChamada | null>(null);
  const ultima = chamada.chat.at(-1) ?? null;
  useEffect(() => {
    if (chatAberto) setUltimaVista(ultima);
  }, [chatAberto, ultima]);
  if (fase.fase === "fora") return null;
  const naoLidas = chatAberto ? 0 : chamada.chat.length - 1 - chamada.chat.indexOf(ultimaVista as MensagemDaChamada);
  const entrando = fase.fase === "entrando";
  const nomes = membros && new Map([...membros].map(([id, pessoa]) => [id, pessoa.displayName]));
  const mudo = chamada.mudo || chamada.surdo;
  return (
    <>
      <section className="chamada__barra" aria-label="Chamada de voz">
        <p role="status" className="chamada__barra-texto">
          {entrando ? (
            <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={16} />
          ) : (
            <Phone aria-hidden="true" focusable="false" size={16} />
          )}
          {entrando ? "Entrando na chamada…" : `Em chamada: ${onde}`}
        </p>
        <button type="button" className="botao-conta" aria-pressed={mudo} onClick={() => chamada.alternarMudo()}>
          {mudo ? (
            <MicOff aria-hidden="true" focusable="false" size={16} />
          ) : (
            <Mic aria-hidden="true" focusable="false" size={16} />
          )}
          {mudo ? "Ativar microfone" : "Silenciar"}
        </button>
        <button
          type="button"
          className="botao-conta"
          aria-pressed={chamada.surdo}
          onClick={() => chamada.alternarSurdo()}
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
              onClick={() => (chamada.cameraLocal ? chamada.desligarCamera() : void chamada.ligarCamera())}
            >
              {chamada.cameraLocal ? (
                <VideoOff aria-hidden="true" focusable="false" size={16} />
              ) : (
                <Video aria-hidden="true" focusable="false" size={16} />
              )}
              {chamada.cameraLocal ? "Desligar câmera" : "Câmera"}
            </button>
            <MenuDaLive chamada={chamada} />
            <BotaoJuntos chamada={chamada} />
          </>
        )}
        {!entrando && (
          <button
            type="button"
            className="botao-conta"
            aria-pressed={chatAberto}
            onClick={() => setChatAberto(!chatAberto)}
          >
            <MessageSquare aria-hidden="true" focusable="false" size={16} />
            Chat
            {naoLidas > 0 && (
              <span className="chamada__contagem">
                {naoLidas}
                <span className="sr-only">{naoLidas === 1 ? " mensagem nova" : " mensagens novas"}</span>
              </span>
            )}
          </button>
        )}
        <AjustesDeAudio chamada={chamada} />
        <button type="button" className="botao-conta chamada__sair" onClick={() => chamada.sair()}>
          <PhoneOff aria-hidden="true" focusable="false" size={16} />
          Sair da chamada
        </button>
      </section>
      {chamada.erroMidia !== null && (
        <p role="alert" className="painel-sessao__alerta">
          <CircleAlert aria-hidden="true" focusable="false" size={16} />
          {MENSAGENS_DA_CHAMADA[chamada.erroMidia]}
        </p>
      )}
      {chatAberto && !entrando && <ChatDaChamada chamada={chamada} nomes={nomes} idConta={idConta} />}
      {/* Juntos e telas dividem uma cena de altura limitada, que rola por dentro:
          a conversa e o resto da tela não somem para baixo. */}
      <div className="chamada__cena">
        {!entrando && <PainelJuntos chamada={chamada} nomes={nomes} />}
        <PalcoDaChamada chamada={chamada} nomes={nomes} />
      </div>
    </>
  );
}

function SomDaPessoa({ audio, saida, surdo, volume }: { audio: MediaStream; saida: string | null; surdo: boolean; volume: number }) {
  const elemento = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (elemento.current) elemento.current.srcObject = audio;
  }, [audio]);
  useEffect(() => {
    if (elemento.current) elemento.current.volume = volume;
  }, [volume]);
  useEffect(() => aplicarSaida(elemento.current, saida), [saida]);
  // biome-ignore lint/a11y/useMediaCaption: voz ao vivo de outra pessoa, não há legenda.
  return <audio ref={elemento} autoPlay muted={surdo} />;
}

// Fica na tela principal inteira: o som não pode parar ao trocar de tela.
export function SomDaChamada({ chamada }: { chamada: Chamada }) {
  return (
    <>
      {[...chamada.pessoas()].map(([id, pessoa]) =>
        pessoa.audio === null ? null : (
          <SomDaPessoa key={id} audio={pessoa.audio} saida={chamada.saidaId} surdo={chamada.surdo} volume={chamada.volumeDe(id)} />
        ),
      )}
    </>
  );
}
