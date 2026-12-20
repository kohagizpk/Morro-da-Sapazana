// Conversa do canal aberto (1.3.3b): histórico rolável e caixa de envio fixa.
// O estado vem de conversa.ts (memória). Texto sempre como texto React: nada de
// HTML, Markdown, links automáticos ou prévias. GIFs e anexos só pelo campo
// media da mensagem, já conferido (domínio do GIF, tipo do anexo).
import { formatoDeData, localeAtual } from "../idioma";
import { menuDaPessoa, type AbrirPessoa } from "./CartaoPerfil";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ArrowDown, CircleAlert, LoaderCircle, Paperclip, RotateCw, Send, Trash2, Unplug, X } from "lucide-react";
import {
  ANEXO_MAXIMO_BYTES,
  MENSAGEM_MAXIMO,
  type MidiaMensagem,
  type NovaMidia,
  problemaNoTextoDaMensagem,
  tamanhoDaMensagem,
  type ProblemaTextoMensagem,
} from "@sapazana/shared";
import { DIRETA, urlDaImagem, type Canal, type Mensagem } from "../api";
import PainelGif, { type AcoesMidia } from "./PainelGif";
import Foto from "./Foto";
import VisualizadorImagem from "./VisualizadorImagem";
import type {
  Conversa as EstadoAberto,
  EstadoConversa,
  GerenciadorConversa,
  ResultadoEnviarMensagem,
} from "../conversa";
import { inicialDoServidor } from "../servidores";
import type { EstadoTempoReal, MotivoPausa } from "../tempoReal";
import { useEspera } from "./Convites";

export type AcoesConversa = Pick<
  GerenciadorConversa,
  "atualizar" | "recarregar" | "carregarAnteriores" | "enviar" | "repetir" | "descartar"
>;

const HORA = formatoDeData({ hour: "2-digit", minute: "2-digit" });
const DATA_COMPLETA = formatoDeData({ dateStyle: "full", timeStyle: "short" });
// Distância do fim que ainda conta como "lendo as últimas".
const PERTO_DO_FIM_PX = 48;


function textoDoProblema(problema: ProblemaTextoMensagem): string {
  switch (problema) {
    case "vazio":
      return "Escreva uma mensagem.";
    case "tamanho":
      return `A mensagem passou de ${MENSAGEM_MAXIMO} caracteres.`;
    case "controle":
    case "malformado":
      return "A mensagem tem caracteres que não podem ser enviados.";
  }
}

// Por que a atualização automática parou (a sessão segue; o HTTP também).
const PAUSA: Record<MotivoPausa, string> = {
  rede: "Sem conexão para atualizar sozinho.",
  servidor: "O servidor encerrou a atualização automática.",
  limite: "O servidor limitou a atualização automática.",
  invalido: "A atualização automática recebeu dados inesperados e foi interrompida.",
  prazo: "A atualização automática não respondeu a tempo.",
};

// Alerta do envio para cada resultado (null: nada a dizer ou o estado já mostra).
function alertaDoEnvio(resultado: ResultadoEnviarMensagem): string | null {
  switch (resultado.tipo) {
    case "invalido":
      return textoDoProblema(resultado.problema);
    case "limite":
      return resultado.ate === null ? "Muitas mensagens em pouco tempo. Tente mais tarde." : null;
    case "recusado":
      return "O servidor não aceitou esta mensagem. Confira o texto.";
    case "pendente":
      return "Há uma mensagem sem confirmação. Tente novamente ou descarte antes de enviar outra.";
    case "indisponivel":
      return "Não foi possível enviar agora. Tente de novo em instantes.";
    default:
      return null;
  }
}

export default function Conversa({
  canal,
  estado,
  bloqueio,
  idConta,
  acoes,
  tempoReal,
  aoReconectar,
  barra,
  privada = false,
  aoAbrirPessoa,
  midia,
}: {
  // GIFs e anexos (sem isto, os botões não aparecem).
  midia?: AcoesMidia;
  privada?: boolean;
  aoAbrirPessoa?: AbrirPessoa;
  canal: Pick<Canal, "id" | "name">;
  estado: EstadoConversa;
  bloqueio: number | null;
  idConta: string;
  acoes: AcoesConversa;
  tempoReal: EstadoTempoReal;
  aoReconectar: () => void;
  // Origem, Atualizar e Voltar (de Canais.tsx), ligados ao Atualizar daqui.
  barra: (atualizar: () => void, lendo: boolean) => ReactNode;
}) {
  const deste: EstadoAberto | null = estado.fase !== "vazio" && estado.channelId === canal.id && (estado.serverId === DIRETA) === privada ? estado : null;
  const [rascunho, setRascunho] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [anuncio, setAnuncio] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [painelGif, setPainelGif] = useState(false);
  const [anexando, setAnexando] = useState(false);
  // Anexo já enviado ao servidor, esperando o texto e o botão Enviar.
  const [anexo, setAnexo] = useState<{ id: string; nome: string; previa: string | null } | null>(null);
  const previaDoAnexo = anexo?.previa ?? null;
  useEffect(() => () => (previaDoAnexo !== null ? URL.revokeObjectURL(previaDoAnexo) : undefined), [previaDoAnexo]);
  const seletorArquivo = useRef<HTMLInputElement>(null);
  // Guarda síncrona contra clique duplo e Enter repetido.
  const ocupado = useRef(false);
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);
  const historico = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  // Onde a rolagem deve ficar depois da próxima mudança da lista.
  const ancora = useRef<{ tipo: "fim" } | { tipo: "topo"; distancia: number } | null>({ tipo: "fim" });
  // Leitura pedida pela pessoa, para anunciar quando terminar.
  const pedido = useRef<"anteriores" | "recentes" | null>(null);
  // Posição de leitura (atualizada ao rolar) e última mensagem já mostrada.
  const perto = useRef(true);
  const ultima = useRef<string | null>(null);
  const [novas, setNovas] = useState(false);
  const espera = useEspera(bloqueio);
  const contador = tamanhoDaMensagem(rascunho);
  const lendo = deste?.lendo ?? null;

  // Rolagem: começa no fim; ao inserir anteriores, a primeira linha visível fica
  // no lugar. Mensagens novas só rolam a tela de quem está perto do fim; acima,
  // a posição fica e aparece o botão de novas mensagens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a rolagem precisa reagir quando a lista muda de conteúdo.
  useLayoutEffect(() => {
    const caixa = historico.current;
    if (caixa === null || lendo !== null || deste?.fase !== "pronta") return;
    const fim = deste.mensagens.at(-1)?.id ?? null;
    const chegou = ultima.current !== null && fim !== ultima.current;
    ultima.current = fim;
    const alvo = ancora.current ?? (perto.current ? { tipo: "fim" as const } : null);
    if (alvo === null) {
      if (chegou) setNovas(true);
      return;
    }
    caixa.scrollTop = alvo.tipo === "fim" ? caixa.scrollHeight : caixa.scrollHeight - alvo.distancia;
    ancora.current = null;
  }, [deste?.mensagens, deste?.confirmadas, deste?.envio, deste?.fase, lendo]);

  // Avisa leitores de tela uma vez por leva de novas.
  useEffect(() => {
    if (novas) setAnuncio("Há mensagens novas abaixo.");
  }, [novas]);

  // Anuncia só o resultado da leitura pedida, sem reler o histórico inteiro.
  useEffect(() => {
    if (lendo !== null || pedido.current === null || deste === null) return;
    const tipo = pedido.current;
    pedido.current = null;
    if (deste.falhaLeitura === null)
      setAnuncio(tipo === "anteriores" ? "Mensagens anteriores carregadas." : "Conversa atualizada.");
  }, [lendo, deste]);

  function pertoDoFim(): boolean {
    const caixa = historico.current;
    return caixa === null || caixa.scrollHeight - caixa.scrollTop - caixa.clientHeight < PERTO_DO_FIM_PX;
  }

  function atualizar() {
    if (pertoDoFim()) ancora.current = { tipo: "fim" };
    pedido.current = "recentes";
    setAnuncio("");
    acoes.atualizar();
  }

  function aoRolar() {
    perto.current = pertoDoFim();
    if (perto.current) setNovas(false);
  }

  // Vai às novas: rola até o fim; com lacuna, troca a janela pela página recente.
  function irParaNovas() {
    setNovas(false);
    if (deste?.lacuna) {
      recarregar();
      return;
    }
    const caixa = historico.current;
    if (caixa !== null) caixa.scrollTop = caixa.scrollHeight;
    perto.current = true;
  }

  function recarregar() {
    ancora.current = { tipo: "fim" };
    pedido.current = "recentes";
    setAnuncio("");
    acoes.recarregar();
  }

  function carregarAnteriores() {
    const caixa = historico.current;
    if (caixa !== null) ancora.current = { tipo: "topo", distancia: caixa.scrollHeight - caixa.scrollTop };
    pedido.current = "anteriores";
    setAnuncio("");
    acoes.carregarAnteriores();
  }

  async function chamar(envio: () => Promise<ResultadoEnviarMensagem>, texto: string | null, anexoId?: string) {
    if (ocupado.current || upload.current) return;
    ocupado.current = true;
    setEnviando(texto !== null);
    setErro(null);
    setAnuncio("");
    ancora.current = { tipo: "fim" };
    const resultado = await envio();
    ocupado.current = false;
    setEnviando(false);
    // Só apaga o que foi enviado: o que for digitado depois do início fica.
    if (texto !== null && (resultado.tipo === "enviada" || resultado.tipo === "incerto")) {
      setRascunho((atual) => (atual === texto ? "" : atual));
    }
    if (anexoId !== undefined && (resultado.tipo === "enviada" || resultado.tipo === "incerto")) {
      setAnexo((atual) => (atual?.id === anexoId ? null : atual));
    }
    // A confirmada e a releitura chegam depois: a rolagem acompanha até o fim.
    ancora.current = { tipo: "fim" };
    if (resultado.tipo === "enviada") setAnuncio("Mensagem enviada.");
    setErro(alertaDoEnvio(resultado));
  }

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupado.current || upload.current) return;
    if (anexo !== null) {
      enviarComMidia({ kind: "file", id: anexo.id }, anexo.id);
      return;
    }
    const texto = rascunho;
    const problema = problemaNoTextoDaMensagem(texto);
    if (problema !== null) {
      setErro(textoDoProblema(problema));
      campo.current?.focus();
      return;
    }
    void chamar(() => acoes.enviar(texto), texto);
  }

  // O texto digitado vai junto como legenda (vazio também vale com mídia).
  function enviarComMidia(nova: NovaMidia, anexoId?: string): boolean {
    if (ocupado.current || upload.current) return false;
    const texto = rascunho.trim() === "" ? "" : rascunho;
    const problema = texto === "" ? null : problemaNoTextoDaMensagem(texto);
    if (problema !== null) {
      setErro(textoDoProblema(problema));
      return false;
    }
    void chamar(() => acoes.enviar(texto, nova), rascunho, anexoId);
    return true;
  }

  async function anexar(arquivo: File | undefined) {
    if (seletorArquivo.current) seletorArquivo.current.value = "";
    if (!arquivo || !midia || ocupado.current || upload.current || semAcesso || espera !== null) return;
    if (arquivo.size > ANEXO_MAXIMO_BYTES) {
      setErro("O arquivo passa de 25 MB.");
      return;
    }
    setErro(null);
    const pedido = new AbortController();
    upload.current = pedido;
    setPainelGif(false);
    setAnexando(true);
    let r: Awaited<ReturnType<AcoesMidia["enviarAnexo"]>>;
    try {
      r = await midia.enviarAnexo(arquivo, pedido.signal);
    } catch {
      if (!pedido.signal.aborted) setErro("Não foi possível enviar o anexo. Confira a conexão e tente de novo.");
      return;
    } finally {
      upload.current = null;
      if (!pedido.signal.aborted) setAnexando(false);
    }
    if (pedido.signal.aborted) return;
    // Fica esperando: a pessoa pode escrever um texto e só então enviar.
    if (r?.ok) {
      setAnexo({ id: r.anexo.id, nome: arquivo.name, previa: arquivo.type.startsWith("image/") && arquivo.type !== "image/heic" ? URL.createObjectURL(arquivo) : null });
      campo.current?.focus();
    } else if (r !== null) {
      const tipo = r.falha.tipo;
      setErro(
        tipo === "formato-recusado"
          ? "Formato não aceito. Envie imagem (JPG, PNG, WebP, GIF, AVIF, HEIC), vídeo (MP4, WebM, MOV) ou áudio (MP3, OGG, Opus, WAV, M4A, FLAC)."
          : tipo === "grande-demais"
            ? "O arquivo é grande demais ou você chegou ao limite de anexos."
            : tipo === "limite"
              ? "Muitos anexos em pouco tempo. Tente mais tarde."
              : "Não foi possível enviar o anexo. Confira a conexão e tente de novo.",
      );
    }
  }

  // Arrastar arquivos do computador para a conversa também anexa (só "Files": outros arrastes, como mover pessoa, passam).
  const comArquivos = (e: DragEvent) => midia !== undefined && e.dataTransfer.types.includes("Files");

  function aoTecla(evento: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter envia; Shift+Enter quebra a linha; nada durante a composição (IME).
    if (evento.key !== "Enter" || evento.shiftKey || evento.nativeEvent.isComposing || evento.keyCode === 229) return;
    evento.preventDefault();
    evento.currentTarget.form?.requestSubmit();
  }

  const envio = deste?.envio ?? null;
  const pendente = envio !== null && !(envio.fase === "enviando" && enviando);
  const semAcesso = deste?.fase === "sem-acesso";

  return (
    <div
      className={arrastando ? "conversa conversa--arrastando" : "conversa"}
      onDragOver={(e) => {
        if (!comArquivos(e)) return;
        e.preventDefault();
        setArrastando(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false);
      }}
      onDrop={(e) => {
        if (!comArquivos(e)) return;
        e.preventDefault();
        setArrastando(false);
        if (!semAcesso && !anexando && !enviando && espera === null) void anexar([...e.dataTransfer.files].find((f) => /^(image|video|audio)\//.test(f.type) || /\.(heic|mov|opus|m4a|flac)$/i.test(f.name)));
      }}
    >
      {barra(atualizar, lendo !== null)}
      {/* Só para leitores de tela: um texto visível aqui deslocaria o histórico. */}
      <p role="status" className="sr-only">
        {anuncio}
      </p>
      {(tempoReal.fase === "pausado" || tempoReal.fase === "reconectando") && (
        <div className="conversa__pausa">
          <p role="status">
            {tempoReal.fase === "reconectando" ? (
              <>
                <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={15} />
                Atualização automática fora do ar. Tentando reconectar sozinho…
              </>
            ) : (
              <>
                <Unplug aria-hidden="true" focusable="false" size={15} />
                {PAUSA[tempoReal.motivo]} Use Reconectar para voltar a receber mensagens novas.
              </>
            )}
          </p>
          <button type="button" className="botao-conta" onClick={aoReconectar}>
            <RotateCw aria-hidden="true" focusable="false" size={15} />
            Reconectar
          </button>
        </div>
      )}
      <div className="conversa__historico" ref={historico} onScroll={aoRolar}>
        <LeitorAnexo.Provider value={midia?.baixarAnexo}>
          <Historico
            deste={deste}
            idConta={idConta}
            canal={canal}
            aoAnteriores={carregarAnteriores}
            aoAtualizar={atualizar}
            aoRecarregar={recarregar}
            aoAbrirPessoa={aoAbrirPessoa}
          />
        </LeitorAnexo.Provider>
        {pendente && envio !== null && (
          <div className="conversa__pendente">
            <p className="mensagem__texto">
              {envio.texto}
              {envio.midia && ` [${envio.midia.kind === "gif" ? "GIF" : "anexo"}]`}
            </p>
            {envio.fase === "enviando" ? (
              <p role="status" className="conversa__estado">
                <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={14} />
                Enviando…
              </p>
            ) : (
              <>
                <p role="alert" className="painel-sessao__alerta">
                  <CircleAlert aria-hidden="true" focusable="false" size={16} />
                  {envio.fase === "incerto"
                    ? "Não foi possível confirmar o envio. A mensagem pode ter sido gravada. Tentar novamente não cria uma cópia."
                    : "O servidor recusou a repetição. Descarte e escreva de novo."}
                </p>
                <div className="conversa__acoes">
                  {envio.fase === "incerto" && (
                    <button
                      type="button"
                      className="botao-conta"
                      disabled={espera !== null}
                      onClick={() => void chamar(() => acoes.repetir(), null)}
                    >
                      <RotateCw aria-hidden="true" focusable="false" size={15} />
                      {espera ?? "Tentar novamente"}
                    </button>
                  )}
                  <button type="button" className="botao-conta" onClick={() => acoes.descartar()}>
                    <Trash2 aria-hidden="true" focusable="false" size={15} />
                    Descartar
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {(novas || deste?.lacuna) && (
          <button type="button" className="botao-conta conversa__novas" onClick={irParaNovas}>
            <ArrowDown aria-hidden="true" focusable="false" size={15} />
            {deste?.lacuna ? "Ver mensagens novas" : "Novas mensagens"}
          </button>
        )}
      </div>

      {midia && painelGif && (
        <PainelGif
          acoes={midia}
          aoEscolher={(gif) => {
            if (enviarComMidia({ kind: "gif", url: gif.url, width: gif.width, height: gif.height })) setPainelGif(false);
          }}
        />
      )}
      <form className="conversa__envio" onSubmit={enviar} noValidate>
        <label className="sr-only" htmlFor="campo-mensagem">
          Mensagem para <span data-nao-traduzir>{canal.name}</span>
        </label>
        <div className="conversa__caixa">
        {anexo !== null && (
          <div className="conversa__anexo">
            {anexo.previa !== null && <img src={anexo.previa} alt="" />}
            <span title={anexo.nome}>{anexo.nome}</span>
            <button type="button" className="conversa__anexo-tirar" aria-label={`Tirar o anexo ${anexo.nome}`} title="Tirar o anexo" onClick={() => setAnexo(null)}>
              <X aria-hidden="true" focusable="false" size={14} />
            </button>
          </div>
        )}
        <textarea
          ref={campo}
          id="campo-mensagem"
          className="conversa__campo"
          rows={1}
          value={rascunho}
          disabled={semAcesso}
          placeholder={`Mensagem para ${canal.name}`}
          aria-invalid={erro !== null && contador > MENSAGEM_MAXIMO}
          aria-describedby="contador-mensagem"
          onKeyDown={aoTecla}
          // Colar uma imagem (print, cópia do navegador) vira anexo, para enviar com o texto.
          onPaste={(evento) => {
            const arquivo = [...evento.clipboardData.files].find((f) => /^(image|video|audio)\//.test(f.type));
            if (!arquivo || !midia) return;
            evento.preventDefault();
            void anexar(arquivo);
          }}
          onChange={(evento) => {
            setRascunho(evento.target.value);
            if (erro !== null) setErro(null);
          }}
        />
        <div className="conversa__linha-envio">
          <p
            id="contador-mensagem"
            className={
              contador > MENSAGEM_MAXIMO ? "servidores__contador servidores__contador--excesso" : "servidores__contador"
            }
          >
            {contador >= MENSAGEM_MAXIMO * 0.9 && `${contador} de ${MENSAGEM_MAXIMO}`}
          </p>
          {midia && (
            <>
              <button
                type="button"
                className="botao-conta conversa__midia-botao"
                aria-pressed={painelGif}
                aria-label="GIFs"
                disabled={semAcesso || anexando || enviando}
                onClick={() => setPainelGif((aberto) => !aberto)}
              >
                GIF
              </button>
              <button
                type="button"
                className="botao-conta conversa__midia-botao"
                aria-label={anexando ? "Enviando anexo…" : "Anexar imagem, vídeo ou áudio"}
                title="Anexar imagem, vídeo ou áudio (até 25 MB)"
                disabled={semAcesso || anexando || enviando || espera !== null}
                onClick={() => seletorArquivo.current?.click()}
              >
                {anexando ? (
                  <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={15} />
                ) : (
                  <Paperclip aria-hidden="true" focusable="false" size={15} />
                )}
              </button>
              <input
                ref={seletorArquivo}
                type="file"
                hidden
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,.heic,video/mp4,video/webm,video/quicktime,.mov,audio/mpeg,audio/ogg,.opus,audio/wav,audio/mp4,.m4a,audio/flac,.flac"
                onChange={(e) => void anexar(e.target.files?.[0])}
              />
            </>
          )}
          <button
            type="submit"
            className="botao-conta botao-conta--principal"
            disabled={anexando || enviando || espera !== null || semAcesso}
          >
            <Send aria-hidden="true" focusable="false" size={15} />
            {espera ?? (enviando ? "Enviando…" : "Enviar")}
          </button>
        </div>
        </div>
        <p role="alert" className="painel-sessao__alerta conversa__erro">
          {erro !== null && (
            <>
              <CircleAlert aria-hidden="true" focusable="false" size={16} />
              {erro}
            </>
          )}
        </p>
        {espera !== null && (
          <p role="status" className="conversa__aviso">
            Muitas mensagens em pouco tempo. O envio volta a funcionar quando a contagem terminar, em qualquer canal.
          </p>
        )}
      </form>
    </div>
  );
}

function Historico({
  deste,
  idConta,
  canal,
  aoAnteriores,
  aoAtualizar,
  aoRecarregar,
  aoAbrirPessoa,
}: {
  aoAbrirPessoa?: AbrirPessoa;
  deste: EstadoAberto | null;
  idConta: string;
  canal: Pick<Canal, "id" | "name">;
  aoAnteriores: () => void;
  aoAtualizar: () => void;
  aoRecarregar: () => void;
}) {
  if (deste === null || deste.fase === "carregando") {
    return (
      <p role="status" className="conversa__estado">
        <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={16} />
        Carregando mensagens…
      </p>
    );
  }
  if (deste.fase === "sem-acesso") {
    return (
      <p role="alert" className="painel-sessao__alerta">
        <CircleAlert aria-hidden="true" focusable="false" size={16} />
        Conversa indisponível ou sem permissão.
      </p>
    );
  }
  if (deste.fase === "falha") {
    return (
      <div className="conversa__acoes">
        <p role="alert" className="painel-sessao__alerta">
          <CircleAlert aria-hidden="true" focusable="false" size={16} />
          Não foi possível carregar as mensagens.
        </p>
        <button type="button" className="botao-conta" onClick={aoAtualizar}>
          <RotateCw aria-hidden="true" focusable="false" size={15} />
          Tentar novamente
        </button>
      </div>
    );
  }
  const { mensagens, confirmadas, cursor, lendo, falhaLeitura } = deste;
  return (
    <>
      {cursor !== null ? (
        <button
          type="button"
          className="botao-conta conversa__anteriores"
          disabled={lendo !== null}
          onClick={aoAnteriores}
        >
          {lendo === "anteriores" ? "Carregando anteriores…" : "Carregar anteriores"}
        </button>
      ) : (
        mensagens.length > 0 && <p className="conversa__inicio">Início do histórico guardado.</p>
      )}
      {falhaLeitura !== null && (
        <div className="conversa__acoes">
          <p role="alert" className="painel-sessao__alerta">
            <CircleAlert aria-hidden="true" focusable="false" size={16} />
            {falhaLeitura === "cursor"
              ? "O histórico mudou e as mensagens anteriores não puderam ser carregadas."
              : falhaLeitura === "anteriores"
                ? "Não foi possível carregar as mensagens anteriores."
                : "Não foi possível atualizar a conversa."}
          </p>
          <button
            type="button"
            className="botao-conta"
            onClick={
              falhaLeitura === "cursor" ? aoRecarregar : falhaLeitura === "anteriores" ? aoAnteriores : aoAtualizar
            }
          >
            <RotateCw aria-hidden="true" focusable="false" size={15} />
            {falhaLeitura === "cursor" ? "Recarregar recentes" : "Tentar novamente"}
          </button>
        </div>
      )}
      {mensagens.length === 0 && confirmadas.length === 0 ? (
        <p className="conversa__vazia">Nenhuma mensagem nos últimos 30 dias. Escreva a primeira.</p>
      ) : (
        <ol className="conversa__lista" aria-label={`Mensagens de ${canal.name}`}>
          {mensagens.map((m) => (
            <ItemMensagem key={m.id} mensagem={m} propria={m.author.id === idConta} aoAbrirPessoa={aoAbrirPessoa} />
          ))}
        </ol>
      )}
      {confirmadas.length > 0 && (
        <>
          <p className="conversa__inicio">
            {lendo === "recentes"
              ? "Enviadas agora. Atualizando a conversa…"
              : "Enviadas agora. Atualize para ver a ordem completa."}
          </p>
          <ol className="conversa__lista" aria-label="Enviadas agora">
            {confirmadas.map((m) => (
              <ItemMensagem key={m.id} mensagem={m} propria aoAbrirPessoa={aoAbrirPessoa} />
            ))}
          </ol>
        </>
      )}
    </>
  );
}

function ItemMensagem({ mensagem, propria, aoAbrirPessoa }: { mensagem: Mensagem; propria: boolean; aoAbrirPessoa?: AbrirPessoa }) {
  const data = new Date(mensagem.createdAt);
  const { displayName } = mensagem.author;
  const abrir = aoAbrirPessoa ? (e: MouseEvent<HTMLElement>) => aoAbrirPessoa(mensagem.author, e.currentTarget) : undefined;
  const menu = aoAbrirPessoa && !propria ? menuDaPessoa(aoAbrirPessoa, mensagem.author) : undefined;
  const foto = (
    <Foto
      url={urlDaImagem({ tipo: "avatar", id: mensagem.author.id })}
      className="mensagem__avatar mensagem__foto"
      fallback={
        <span className="mensagem__avatar" aria-hidden="true">
          {inicialDoServidor(displayName)}
        </span>
      }
    />
  );
  return (
    <li className="mensagem">
      {abrir ? (
        <button type="button" className="mensagem__abrir" onClick={abrir} onContextMenu={menu} aria-label={`Ver perfil de ${displayName}`}>{foto}</button>
      ) : foto}
      <div className="mensagem__corpo">
        <p className="mensagem__cabeca">
          {abrir ? (
            <button type="button" className="mensagem__abrir mensagem__abrir--nome" onClick={abrir} onContextMenu={menu}>
              <strong className="mensagem__nome">{displayName}</strong>
            </button>
          ) : (
            <strong className="mensagem__nome">{displayName}</strong>
          )}
          <time className="mensagem__hora" dateTime={mensagem.createdAt} title={DATA_COMPLETA.format(data)}>
            <span aria-hidden="true">{HORA.format(data)}</span>
            <span className="sr-only">{DATA_COMPLETA.format(data)}</span>
          </time>
        </p>
        {mensagem.text !== "" && <p className="mensagem__texto">{mensagem.text}</p>}
        {mensagem.media && <MidiaDaMensagem midia={mensagem.media} />}
      </div>
    </li>
  );
}

const TAMANHO = { format: (n: number) => new Intl.NumberFormat(localeAtual(), { maximumFractionDigits: 1 }).format(n) };
const tamanhoLegivel = (bytes: number) =>
  bytes < 1024 * 1024 ? `${TAMANHO.format(bytes / 1024)} KB` : `${TAMANHO.format(bytes / 1024 / 1024)} MB`;

// A imagem vira um botão que abre o visualizador com zoom, dentro do app.
function ImagemAmpliavel({ url, nome, children }: { url: string; nome: string; children: ReactNode }) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <button type="button" className="mensagem__link-midia" aria-label={`Ampliar: ${nome}`} onClick={() => setAberta(true)}>
        {children}
      </button>
      {aberta && <VisualizadorImagem url={url} nome={nome} fechar={() => setAberta(false)} />}
    </>
  );
}

// GIF (direto do Tenor/Klipy) ou anexo (da nossa API). HEIC só como link: quase nenhum navegador mostra.
function MidiaDaMensagem({ midia }: { midia: MidiaMensagem }) {
  if (midia.kind === "gif") {
    return (
      <ImagemAmpliavel url={midia.url} nome="GIF">
        <img className="mensagem__midia" src={midia.url} width={midia.width} height={midia.height} alt="GIF" loading="lazy" referrerPolicy="no-referrer" />
      </ImagemAmpliavel>
    );
  }
  return <ArquivoPrivado key={midia.id} midia={midia} />;
}

const LeitorAnexo = createContext<AcoesMidia["baixarAnexo"] | undefined>(undefined);

function ArquivoPrivado({ midia }: { midia: Extract<MidiaMensagem, { kind: "file" }> }) {
  const baixar = useContext(LeitorAnexo);
  const [url, setUrl] = useState<string | null>(null);
  const [tentativa, tentar] = useState(0);
  const [falha, setFalha] = useState(false);
  const marcador = useRef<HTMLDivElement>(null);
  const { id, name, size, type } = midia;
  useEffect(() => {
    const el = marcador.current;
    if (!el || !baixar) return;
    const controle = new AbortController();
    let local: string | undefined;
    const carregar = async () => {
      setFalha(false);
      const resultado = await baixar({ id, name, size, type }, controle.signal);
      if (controle.signal.aborted) return;
      if (!resultado?.ok) return setFalha(true);
      local = URL.createObjectURL(resultado.arquivo);
      setUrl(local);
    };
    // Não baixar todo o histórico ao abrir a conversa.
    const observar = new IntersectionObserver((entradas) => {
      if (!entradas.some((e) => e.isIntersecting)) return;
      observar.disconnect();
      void carregar();
    }, { rootMargin: "200px" });
    observar.observe(el);
    return () => {
      observar.disconnect();
      controle.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [baixar, id, name, size, type, tentativa]);
  if (!url) return <div ref={marcador}>
    {falha ? <button type="button" onClick={() => tentar(tentativa + 1)}>Tentar novamente</button> : "Carregando…"}
  </div>;
  const legenda = `${midia.name} · ${tamanhoLegivel(midia.size)}`;
  if (midia.type.startsWith("image/") && midia.type !== "image/heic") {
    return (
      <ImagemAmpliavel url={url} nome={midia.name}>
        <img className="mensagem__midia" src={url} alt={midia.name} loading="lazy" />
      </ImagemAmpliavel>
    );
  }
  if (midia.type.startsWith("video/")) {
    return (
      <figure className="mensagem__figura">
        {/* biome-ignore lint/a11y/useMediaCaption: vídeo enviado por quem conversa, sem legenda disponível. */}
        <video className="mensagem__midia" src={url} controls preload="metadata" />
        <figcaption className="mensagem__arquivo">{legenda}</figcaption>
      </figure>
    );
  }
  if (midia.type.startsWith("audio/")) {
    return (
      <figure className="mensagem__figura">
        {/* biome-ignore lint/a11y/useMediaCaption: áudio enviado por quem conversa, sem legenda disponível. */}
        <audio src={url} controls preload="metadata" />
        <figcaption className="mensagem__arquivo">{legenda}</figcaption>
      </figure>
    );
  }
  return (
    <a href={url} download={midia.name} className="mensagem__arquivo">
      Abrir {legenda}
    </a>
  );
}
