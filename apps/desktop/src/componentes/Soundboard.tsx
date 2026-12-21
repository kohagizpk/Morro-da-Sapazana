// Soundboard da chamada: botão ao lado do Juntos, painel com os sons do servidor
// (carregados só ao abrir), volume próprio e, para dono e admins, adicionar e apagar.
// O som toca para todos pelo servidor (Chamada.tocarSom); aqui só a tela.
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Music, Plus, Trash2, Volume2, VolumeX } from "lucide-react";
import { extrairSomDoVideo, InicioDepoisDoFim } from "../audioDeVideo.ts";
import { ANEXO_MAXIMO_BYTES, SOM_DURACAO_MAXIMA_MS, SOM_INTERVALO_MS, SOM_MAXIMO_BYTES, SOM_NOME_MAXIMO, SONS_POR_SERVIDOR, type SomDoServidor } from "@sapazana/shared";
import type { Falha } from "../api";
import type { Chamada } from "../chamada";
import type { GerenciadorSessao } from "../sessao";
import { guardarPreferencias } from "../preferenciasChamada";

export type AcoesSons = Pick<GerenciadorSessao, "listarSons" | "enviarSom" | "apagarSom">;
export interface DadosDeSons {
  acoes: AcoesSons;
  idConta: string;
  // Dono ou admin do servidor da chamada: adiciona e apaga qualquer som.
  administra: boolean;
}

const TIPOS = ".ogg,.oga,.opus,.mp3,.m4a,.mp4,audio/ogg,audio/mpeg,audio/mp4,video/mp4";

function textoDaFalha(falha: Falha): string {
  switch (falha.tipo) {
    case "propriedade":
      return "Só o dono e os admins adicionam e apagam sons.";
    case "cota":
      return "Este servidor já tem 24 sons. Apague um para adicionar outro.";
    case "grande-demais":
      return "O som pode ter no máximo 256 KB.";
    case "formato-recusado":
      return "Envie um áudio OGG, MP3 ou M4A.";
    case "dados-invalidos":
      return "Não deu para usar esse áudio. Ele precisa ter até 7 segundos.";
    case "limite":
      return "Muitos envios agora. Tente de novo em instantes.";
    default:
      return "Não foi possível fazer isso agora. Tente de novo.";
  }
}

// Duração pelo próprio navegador, só para avisar logo (o servidor confere de novo).
// null: o navegador não soube dizer (ex.: MP3 sem cabeçalho de duração).
function duracaoNoNavegador(arquivo: File): Promise<number | null> {
  return new Promise((resolver) => {
    const url = URL.createObjectURL(arquivo);
    const audio = new Audio();
    const fim = (ms: number | null) => {
      URL.revokeObjectURL(url);
      resolver(ms);
    };
    audio.addEventListener("loadedmetadata", () => fim(Number.isFinite(audio.duration) ? audio.duration * 1000 : null), { once: true });
    audio.addEventListener("error", () => fim(null), { once: true });
    setTimeout(() => fim(null), 4000);
    audio.preload = "metadata";
    audio.src = url;
  });
}

function nomeDoArquivo(nome: string): string {
  return [...nome.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim()].slice(0, SOM_NOME_MAXIMO).join("");
}

export function BotaoSoundboard({ chamada, sons }: { chamada: Chamada; sons: DadosDeSons }) {
  const fase = chamada.fase;
  const [aberto, setAberto] = useState(false);
  const [lista, setLista] = useState<SomDoServidor[] | "carregando" | "erro">("carregando");
  const [erro, setErro] = useState("");
  const [esfriando, setEsfriando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [novo, setNovo] = useState(false);
  const [nome, setNome] = useState("");
  const [emoji, setEmoji] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  // Vídeo escolhido: o áudio dele vira o MP3 de "arquivo", a partir de "inicio" segundos.
  const [video, setVideo] = useState<File | null>(null);
  const [inicio, setInicio] = useState(0);
  const [extraindo, setExtraindo] = useState(false);
  const pedidoDeVideo = useRef(0);
  const raiz = useRef<HTMLDivElement>(null);
  const gatilho = useRef<HTMLButtonElement>(null);
  const serverId = fase.fase === "dentro" ? fase.serverId : "";
  const volume = Math.round(chamada.volumeSons * 100);

  // Lista só ao abrir (e ao trocar de servidor com o painel aberto).
  useEffect(() => {
    if (!aberto || serverId === "") return;
    const controle = new AbortController();
    setLista("carregando");
    void sons.acoes.listarSons(serverId, controle.signal).then((r) => {
      if (controle.signal.aborted) return;
      if (r?.ok) {
        setLista(r.sons);
        chamada.conhecerSons(r.sons);
      } else setLista("erro");
    });
    return () => controle.abort();
  }, [aberto, serverId, sons.acoes, chamada]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAberto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAberto(false);
      gatilho.current?.focus();
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
    };
  }, [aberto]);

  // Saiu da chamada com o painel aberto: fecha.
  useEffect(() => {
    if (serverId === "") setAberto(false);
  }, [serverId]);

  if (!chamada.temSoundboard || serverId === "") return null;

  function tocar(som: SomDoServidor) {
    if (esfriando || !chamada.tocarSom(som.id)) return;
    // O servidor ignora disparos de menos de 3 s: o botão descansa junto.
    setEsfriando(true);
    setTimeout(() => setEsfriando(false), SOM_INTERVALO_MS);
  }

  function mudarVolume(v: number) {
    chamada.definirVolumeSons(v / 100);
    guardarPreferencias({ volumeSons: v / 100 });
  }

  async function prepararVideo(f: File, de: number) {
    const pedido = ++pedidoDeVideo.current;
    setErro("");
    setArquivo(null);
    setExtraindo(true);
    try {
      const mp3 = await extrairSomDoVideo(f, de);
      if (pedido !== pedidoDeVideo.current) return;
      if (mp3.size > SOM_MAXIMO_BYTES) return setErro("O trecho ficou grande demais. Tente outro começo.");
      setArquivo(mp3);
      if (nome === "") setNome(nomeDoArquivo(f.name));
    } catch (e) {
      if (pedido === pedidoDeVideo.current)
        setErro(e instanceof InicioDepoisDoFim ? "O vídeo é mais curto que esse começo." : "Não deu para tirar o áudio desse vídeo.");
    } finally {
      if (pedido === pedidoDeVideo.current) setExtraindo(false);
    }
  }

  async function escolherArquivo(f: File | null) {
    setErro("");
    setArquivo(null);
    pedidoDeVideo.current++;
    setExtraindo(false);
    setVideo(null);
    if (f === null) return;
    if (f.type === "video/mp4" || /\.mp4$/i.test(f.name)) {
      if (f.size > ANEXO_MAXIMO_BYTES) return setErro("O vídeo pode ter no máximo 25 MB.");
      setVideo(f);
      setInicio(0);
      return void prepararVideo(f, 0);
    }
    if (f.size > SOM_MAXIMO_BYTES) return setErro("O som pode ter no máximo 256 KB.");
    const ms = await duracaoNoNavegador(f);
    if (ms !== null && ms > SOM_DURACAO_MAXIMA_MS + 50) return setErro("O som pode ter no máximo 7 segundos.");
    setArquivo(f);
    if (nome === "") setNome(nomeDoArquivo(f.name));
  }

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    if (arquivo === null || nome.trim() === "" || enviando) return;
    setEnviando(true);
    setErro("");
    const r = await sons.acoes.enviarSom(serverId, arquivo, nome.trim(), emoji.trim());
    setEnviando(false);
    if (!r?.ok) return setErro(r ? textoDaFalha(r.falha) : "Não foi possível fazer isso agora. Tente de novo.");
    const atual = Array.isArray(lista) ? lista : [];
    setLista([...atual, r.som]);
    chamada.conhecerSons([r.som]);
    setNovo(false);
    setVideo(null);
    setNome("");
    setEmoji("");
    setArquivo(null);
  }

  async function apagar(som: SomDoServidor) {
    setErro("");
    const r = await sons.acoes.apagarSom(serverId, som.id);
    if (r?.ok || (r && !r.ok && r.falha.tipo === "nao-encontrado")) {
      chamada.esquecerSom(som.id);
      setLista((atual) => (Array.isArray(atual) ? atual.filter((s) => s.id !== som.id) : atual));
    } else setErro(r ? textoDaFalha(r.falha) : "Não foi possível fazer isso agora. Tente de novo.");
  }

  const cheio = Array.isArray(lista) && lista.length >= SONS_POR_SERVIDOR;

  return (
    <div className="chamada__ajustes" ref={raiz}>
      <button
        ref={gatilho}
        type="button"
        className="botao-conta"
        aria-expanded={aberto}
        aria-haspopup="dialog"
        title="Soundboard"
        onClick={() => setAberto(!aberto)}
      >
        <Music aria-hidden="true" focusable="false" size={16} />
        Soundboard
      </button>
      {aberto && (
        <div className="chamada__menu chamada__menu--sons" role="dialog" aria-label="Soundboard">
          <label className="chamada__campo chamada__campo--linha">
            {volume === 0 ? <VolumeX aria-hidden="true" focusable="false" size={16} /> : <Volume2 aria-hidden="true" focusable="false" size={16} />}
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={volume}
              aria-label="Volume da Soundboard"
              title={`Volume da Soundboard: ${volume}%`}
              onChange={(e) => mudarVolume(Number(e.target.value))}
            />
            <span aria-hidden="true">{volume}%</span>
          </label>
          {lista === "carregando" && <p className="chamada__nota">Carregando os sons…</p>}
          {lista === "erro" && (
            <p role="alert" className="chamada__nota chamada__nota--erro">
              Não foi possível carregar os sons.
            </p>
          )}
          {Array.isArray(lista) && lista.length === 0 && (
            <p className="chamada__nota">{sons.administra ? "Ainda não há sons. Adicione o primeiro." : "Ainda não há sons neste servidor."}</p>
          )}
          {Array.isArray(lista) && lista.length > 0 && (
            <ul className="sons__grade" aria-label="Sons do servidor">
              {lista.map((som) => (
                <li key={som.id} className="sons__item">
                  <button type="button" className="sons__tocar" disabled={esfriando || volume === 0} title={volume === 0 ? "Volume da Soundboard em 0%" : som.name} onClick={() => tocar(som)}>
                    <span aria-hidden="true">{som.emoji ?? "🔊"}</span>
                    <span className="sons__nome" data-nao-traduzir>
                      {som.name}
                    </span>
                  </button>
                  {(sons.administra || som.createdBy === sons.idConta) && (
                    <button type="button" className="sons__apagar" aria-label={`Apagar o som ${som.name}`} title="Apagar" onClick={() => void apagar(som)}>
                      <Trash2 aria-hidden="true" focusable="false" size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {erro !== "" && (
            <p role="alert" className="chamada__nota chamada__nota--erro">
              {erro}
            </p>
          )}
          {sons.administra && !novo && (
            <button type="button" className="chamada__menu-item" disabled={cheio} onClick={() => setNovo(true)}>
              <Plus aria-hidden="true" focusable="false" size={16} />
              {cheio ? "Limite de 24 sons" : "Adicionar som"}
            </button>
          )}
          {sons.administra && novo && (
            <form className="sons__form" onSubmit={(e) => void adicionar(e)}>
              <p className="chamada__nota">Áudio OGG, MP3 ou M4A, até 7 segundos e 256 KB. Também dá para escolher um vídeo MP4: o app tira os primeiros 7 segundos do áudio.</p>
              <input type="file" accept={TIPOS} aria-label="Arquivo de áudio ou vídeo" onChange={(e) => void escolherArquivo(e.target.files?.[0] ?? null)} />
              {video && (
                <label className="sons__inicio">
                  Começar em (segundos)
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={inicio}
                    onChange={(e) => {
                      const v = Math.max(0, Number(e.target.value) || 0);
                      setInicio(v);
                      void prepararVideo(video, v);
                    }}
                  />
                </label>
              )}
              {extraindo && <p className="chamada__nota">Tirando o áudio do vídeo…</p>}
              <div className="sons__linha">
                <input
                  type="text"
                  value={emoji}
                  onChange={(e) => setEmoji(e.target.value)}
                  maxLength={8}
                  placeholder="🔔"
                  aria-label="Emoji (opcional)"
                  className="sons__emoji"
                />
                <input
                  type="text"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  maxLength={SOM_NOME_MAXIMO}
                  placeholder="Nome do som"
                  aria-label="Nome do som"
                  className="sons__nome-campo"
                />
              </div>
              <div className="sons__linha">
                <button type="submit" className="botao-conta" disabled={arquivo === null || nome.trim() === "" || enviando || extraindo}>
                  {enviando ? "Enviando…" : "Adicionar"}
                </button>
                <button type="button" className="botao-conta" onClick={() => { setNovo(false); setErro(""); setArquivo(null); setVideo(null); pedidoDeVideo.current++; setExtraindo(false); }}>
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

// Aviso discreto de quem tocou o quê (some sozinho depois de alguns segundos).
export function AvisosDeSom({ chamada, nomes, idConta }: { chamada: Chamada; nomes: Map<string, string> | null; idConta: string }) {
  const avisos = chamada.avisosDeSom;
  return (
    <div className="chamada__avisos-som" role="status" aria-live="polite">
      {avisos.map((a) => (
        <p key={`${a.quando}-${a.de}-${a.nome}`} className="chamada__aviso-som">
          <span aria-hidden="true">{a.emoji ?? "🔊"}</span>
          <span data-nao-traduzir>{a.de === idConta ? "Você" : (nomes?.get(a.de) ?? "Alguém")}</span> <span>tocou</span> <span data-nao-traduzir>{a.nome}</span>
        </p>
      ))}
    </div>
  );
}
