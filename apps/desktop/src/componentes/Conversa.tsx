// Conversa do canal aberto (1.3.3b): histórico rolável e caixa de envio fixa.
// O estado vem de conversa.ts (memória). Texto sempre como texto React: nada de
// HTML, Markdown, links automáticos ou prévias. GIFs e anexos só pelo campo
// media da mensagem, já conferido (domínio do GIF, tipo do anexo).
import { appCelular, salvarNoCelular } from "../nativo";
import { TextoComMarcacoes, useSugestoes, type CarregarMarcaveis } from "./Marcacoes";
import { lerMarcacoes } from "@sapazana/shared";
import { formatoDeData, lerIdioma, localeAtual } from "../idioma";
import { menuDaPessoa, type AbrirPessoa } from "./CartaoPerfil";
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ArrowDown, CircleAlert, LoaderCircle, Paperclip, Pin, PinOff, Reply, RotateCw, Send, SmilePlus, Star, Trash2, Unplug, X } from "lucide-react";
import {
  ANEXO_MAXIMO_BYTES,
  MENSAGEM_MAXIMO,
  type Gif,
  type MidiaMensagem,
  type NovaMidia,
  problemaNoTextoDaMensagem,
  tamanhoDaMensagem,
  type ProblemaTextoMensagem,
} from "@sapazana/shared";
import { DIRETA, urlDaImagem, type AcaoMensagem, type Canal, type Mensagem, type Moderacao } from "../api";
import { papelNo } from "../moderacao";
import PainelEmoji from "./PainelEmoji";
import PainelGif, { type AcoesMidia } from "./PainelGif";
import { BotaoSilenciar } from "./Silenciar";
import Foto from "./Foto";
import VisualizadorImagem from "./VisualizadorImagem";
import {
  mensagensAgrupadas,
  rascunhos,
  type Conversa as EstadoAberto,
  type EstadoConversa,
  type GerenciadorConversa,
  type ResultadoEnviarMensagem,
} from "../conversa";
import { inicialDoServidor } from "../servidores";
import type { EstadoTempoReal, MotivoPausa } from "../tempoReal";
import { useEspera } from "./Convites";

export type AcoesConversa = Pick<
  GerenciadorConversa,
  "atualizar" | "recarregar" | "carregarAnteriores" | "enviar" | "repetir" | "descartar" | "agir" | "fixadas"
>;

const HORA = formatoDeData({ hour: "2-digit", minute: "2-digit" });
const DATA_COMPLETA = formatoDeData({ dateStyle: "full", timeStyle: "short" });
const DIA = formatoDeData({ dateStyle: "long" });
const REACOES_RAPIDAS = ["👍", "❤️", "😂"];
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
  moderacao = null,
  eu,
  carregarMarcaveis,
}: {
  // Meu @, para destacar quando me marcam, e quem posso marcar.
  eu?: string;
  carregarMarcaveis?: CarregarMarcaveis;
  // Cargos do servidor: dono e admin fixam, apagam mensagens de todos e usam @everyone e @here.
  moderacao?: Moderacao | null;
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
  const administra = papelNo(moderacao, idConta) >= 1;
  const [rascunho, setRascunho] = useState(() => rascunhos.get(canal.id) ?? "");
  useEffect(() => {
    if (rascunho === "") rascunhos.delete(canal.id);
    else rascunhos.set(canal.id, rascunho);
  }, [canal.id, rascunho]);
  const [erro, setErro] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [anuncio, setAnuncio] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [painelGif, setPainelGif] = useState(false);
  const favoritosGif = useFavoritosGif(midia);
  // Painel de emojis: para o texto ou para reagir a uma mensagem.
  const [painelEmoji, setPainelEmoji] = useState<"texto" | Mensagem | null>(null);
  const [verFixadas, setVerFixadas] = useState(false);
  const [respondendo, setRespondendo] = useState<Mensagem | null>(null);
  const [anexando, setAnexando] = useState(false);
  // Anexo já enviado ao servidor, esperando o texto e o botão Enviar.
  const [anexo, setAnexo] = useState<{ id: string; nome: string; previa: string | null; levaLocal: boolean } | null>(null);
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
  const sugestoes = useSugestoes(campo, rascunho, setRascunho, carregarMarcaveis, !privada && administra);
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
    // Se a última sumiu (foi apagada), nada chegou.
    const chegou = fim !== ultima.current && deste.mensagens.some((m) => m.id === ultima.current);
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

  async function agir(mensagem: Mensagem, acao: AcaoMensagem) {
    if (acao.tipo === "apagar" && !window.confirm(lerIdioma() === "en" ? "Delete this message? This can't be undone." : "Apagar esta mensagem? Não dá para desfazer.")) return;
    setErro(null);
    const falha = await acoes.agir(mensagem.id, acao);
    if (falha !== null) setErro(falha);
    else if (acao.tipo === "apagar") {
      setRespondendo((atual) => (atual?.id === mensagem.id ? null : atual));
      setAnuncio("Mensagem apagada.");
    } else if (acao.tipo === "fixar") setAnuncio(acao.ligar ? "Mensagem fixada." : "Mensagem desafixada.");
  }

  function responder(mensagem: Mensagem) {
    setRespondendo(mensagem);
    campo.current?.focus();
  }

  function irPara(id: string) {
    const alvo = historico.current?.querySelector<HTMLElement>(`[data-mensagem="${id}"]`);
    if (!alvo) {
      setErro("Essa mensagem está mais acima no histórico. Use Carregar anteriores até chegar nela.");
      return;
    }
    alvo.scrollIntoView({ block: "center" });
    alvo.focus({ preventScroll: true });
    // Recomeça o destaque mesmo se for a mesma mensagem.
    alvo.classList.remove("mensagem--destaque");
    void alvo.offsetWidth;
    alvo.classList.add("mensagem--destaque");
  }

  // Põe o emoji onde está o cursor (ou no lugar do trecho selecionado).
  function escreverEmoji(emoji: string) {
    const el = campo.current;
    const inicio = el?.selectionStart ?? rascunho.length;
    setRascunho(rascunho.slice(0, inicio) + emoji + rascunho.slice(el?.selectionEnd ?? inicio));
    requestAnimationFrame(() => el?.setSelectionRange(inicio + emoji.length, inicio + emoji.length));
  }

  function fecharEmojis() {
    setPainelEmoji(null);
    campo.current?.focus();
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
      // Quem trocou de canal durante o envio não reencontra o que já foi.
      if (rascunhos.get(canal.id) === texto) rascunhos.delete(canal.id);
    }
    // A resposta vai junto do envio; escolher outra enquanto envia a mantém.
    if (texto !== null && (resultado.tipo === "enviada" || resultado.tipo === "incerto")) {
      setRespondendo((atual) => (atual?.id === respondendo?.id ? null : atual));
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
    void chamar(() => acoes.enviar(texto, undefined, respondendo?.id), texto);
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
    void chamar(() => acoes.enviar(texto, nova, respondendo?.id), rascunho, anexoId);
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
      setAnexo({ id: r.anexo.id, nome: arquivo.name, previa: arquivo.type.startsWith("image/") && arquivo.type !== "image/heic" ? URL.createObjectURL(arquivo) : null, levaLocal: r.anexo.type.startsWith("video/") || r.anexo.type === "image/heic" });
      campo.current?.focus();
    } else if (r !== null) {
      const tipo = r.falha.tipo;
      setErro(
        tipo === "formato-recusado"
          ? "Formato não aceito. Envie imagem (JPG, PNG, WebP, GIF, HEIC; até 40 megapixels, ou 12 em WebP), vídeo (MP4, WebM, MOV) ou áudio (MP3, OGG, Opus, WAV, M4A, FLAC)."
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
    if (sugestoes.tecla(evento)) return;
    if (evento.key === "Escape" && respondendo !== null) {
      evento.preventDefault();
      setRespondendo(null);
      return;
    }
    // Enter envia; Shift+Enter quebra a linha; nada durante a composição (IME).
    if (evento.key !== "Enter" || evento.shiftKey || evento.nativeEvent.isComposing || evento.keyCode === 229) return;
    evento.preventDefault();
    evento.currentTarget.form?.requestSubmit();
  }

  const envio = deste?.envio ?? null;
  const pendente = envio !== null && !(envio.fase === "enviando" && enviando);
  const semAcesso = deste?.fase === "sem-acesso";

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: soltar arquivo é um atalho; o botão de anexar faz o mesmo pelo teclado.
    <div
      className={arrastando ? "conversa conversa--arrastando" : "conversa"}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        if (painelGif) setPainelGif(false);
        else setVerFixadas(false);
      }}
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
      <div className="conversa__topo">
        <div>{barra(atualizar, lendo !== null)}</div>
        <button type="button" className="conversa__ferramenta" aria-pressed={verFixadas} aria-label="Mensagens fixadas" title="Mensagens fixadas"
          disabled={semAcesso} onClick={() => setVerFixadas((aberta) => !aberta)}>
          <Pin aria-hidden="true" focusable="false" size={17} />
        </button>
        <BotaoSilenciar id={canal.id} />
      </div>
      {verFixadas && !semAcesso && (
        <LeitorAnexo.Provider value={midia?.baixarAnexo}>
        <FavoritosGifCtx.Provider value={favoritosGif}>
        <Fixadas
          acoes={acoes}
          // Relê quando muda o que está fixado na parte carregada.
          revisao={deste?.mensagens.filter((m) => m.pinnedAt).map((m) => m.id).join() ?? ""}
          podeFixar={privada || administra}
          aoIr={irPara}
          aoDesafixar={(m) => agir(m, { tipo: "fixar", ligar: false })}
          fechar={() => setVerFixadas(false)}
        />
        </FavoritosGifCtx.Provider>
        </LeitorAnexo.Provider>
      )}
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
          <FavoritosGifCtx.Provider value={favoritosGif}>
          <Historico
            deste={deste}
            idConta={idConta}
            canal={canal}
            aoAnteriores={carregarAnteriores}
            aoAtualizar={atualizar}
            aoRecarregar={recarregar}
            aoAbrirPessoa={aoAbrirPessoa}
            opcoes={{
              podeFixar: privada || administra,
              podeApagarTodas: administra && !privada,
              marcaTodos: (id) => papelNo(moderacao, id) >= 1,
              agir: (m, acao) => void agir(m, acao),
              responder,
              escolherReacao: setPainelEmoji,
              irPara,
              eu,
            }}
          />
          </FavoritosGifCtx.Provider>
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

      {painelEmoji !== null && (
        <PainelEmoji
          key={painelEmoji === "texto" ? "texto" : painelEmoji.id}
          titulo={painelEmoji === "texto" ? "Emojis" : "Reagir à mensagem"}
          fechar={fecharEmojis}
          aoEscolher={(emoji) => {
            if (painelEmoji === "texto") return escreverEmoji(emoji);
            void agir(painelEmoji, { tipo: "reagir", emoji, ligar: true });
            fecharEmojis();
          }}
        />
      )}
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
        {respondendo !== null && (
          <div className="conversa__respondendo">
            <Reply aria-hidden="true" focusable="false" size={15} />
            <p>
              <span>Respondendo a</span> <strong data-nao-traduzir>{respondendo.author.displayName}</strong>
              <span className="mensagem__trecho" data-nao-traduzir>{respondendo.text}</span>
            </p>
            <button type="button" className="conversa__ferramenta" aria-label="Cancelar resposta" title="Cancelar resposta" onClick={() => { setRespondendo(null); campo.current?.focus(); }}>
              <X aria-hidden="true" focusable="false" size={15} />
            </button>
          </div>
        )}
        <div className="conversa__caixa">
        {anexo !== null && (
          <div className="conversa__anexo">
            {anexo.previa !== null && <img src={anexo.previa} alt="" />}
            <span title={anexo.nome}>{anexo.nome}</span>
            {anexo.levaLocal && <small>Pode levar junto o local onde foi gravado.</small>}
            <button type="button" className="conversa__anexo-tirar" aria-label={`Tirar o anexo ${anexo.nome}`} title="Tirar o anexo" onClick={() => setAnexo(null)}>
              <X aria-hidden="true" focusable="false" size={14} />
            </button>
          </div>
        )}
        {sugestoes.painel}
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
          onSelect={(evento) => sugestoes.seguirCursor(evento.currentTarget)}
          onChange={(evento) => {
            sugestoes.seguirCursor(evento.target);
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
          <button type="button" className="botao-conta conversa__midia-botao" aria-pressed={painelEmoji === "texto"} aria-label="Emojis" title="Emojis"
            disabled={semAcesso} onClick={() => { setPainelGif(false); setPainelEmoji(painelEmoji === "texto" ? null : "texto"); }}>
            <SmilePlus aria-hidden="true" focusable="false" size={15} />
          </button>
          {midia && (
            <>
              <button
                type="button"
                className="botao-conta conversa__midia-botao"
                aria-pressed={painelGif}
                aria-label="GIFs"
                disabled={semAcesso || anexando || enviando}
                onClick={() => { setPainelEmoji(null); setPainelGif((aberto) => !aberto); }}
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
                accept="image/jpeg,image/png,image/webp,image/gif,image/heic,.heic,video/mp4,video/webm,video/quicktime,.mov,audio/mpeg,audio/ogg,.opus,audio/wav,audio/mp4,.m4a,audio/flac,.flac"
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

// Lista das fixadas do canal, lida ao abrir e a cada mudança.
function Fixadas({ acoes, revisao, podeFixar, aoIr, aoDesafixar, fechar }: {
  acoes: AcoesConversa;
  revisao: string;
  podeFixar: boolean;
  aoIr: (id: string) => void;
  aoDesafixar: (mensagem: Mensagem) => Promise<void>;
  fechar: () => void;
}) {
  const [lista, setLista] = useState<Mensagem[] | "carregando" | "falha">("carregando");
  const [releituras, setReleituras] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: "revisao" e "releituras" só pedem uma nova leitura.
  useEffect(() => {
    const controle = new AbortController();
    void acoes.fixadas(controle.signal).then((lidas) => {
      if (!controle.signal.aborted) setLista(lidas ?? "falha");
    });
    return () => controle.abort();
  }, [acoes, revisao, releituras]);
  return (
    <section className="fixadas" aria-label="Mensagens fixadas">
      <div className="painel-emoji__cabeca">
        <h2>Mensagens fixadas</h2>
        <button type="button" className="conversa__ferramenta" aria-label="Fechar as fixadas" title="Fechar" onClick={fechar}>
          <X aria-hidden="true" focusable="false" size={16} />
        </button>
      </div>
      {lista === "carregando" ? (
        <p role="status" className="painel-gif__vazio">Carregando mensagens…</p>
      ) : lista === "falha" ? (
        <p role="alert" className="painel-gif__vazio">Não foi possível carregar as fixadas. Feche e abra de novo.</p>
      ) : lista.length === 0 ? (
        <p className="painel-gif__vazio">Nenhuma mensagem fixada aqui ainda.</p>
      ) : (
        <ul>
          {lista.map((m) => (
            <li key={m.id}>
              <p className="mensagem__cabeca">
                <strong className="mensagem__nome">{m.author.displayName}</strong>
                <time className="mensagem__hora" dateTime={m.createdAt}>{DATA_COMPLETA.format(new Date(m.createdAt))}</time>
              </p>
              {m.text !== "" && <p className="mensagem__texto"><TextoComMarcacoes texto={m.text} /></p>}
              {m.media && <MidiaDaMensagem midia={m.media} />}
              <div className="conversa__acoes">
                <button type="button" className="botao-conta" onClick={() => aoIr(m.id)}>Ir para a mensagem</button>
                {podeFixar && (
                  <button type="button" className="botao-conta" onClick={() => void aoDesafixar(m).then(() => setReleituras((n) => n + 1))}>
                    <PinOff aria-hidden="true" focusable="false" size={15} />
                    Desafixar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// O que dá para fazer com uma mensagem do histórico.
interface OpcoesDaMensagem {
  podeFixar: boolean;
  podeApagarTodas: boolean;
  marcaTodos: (idAutor: string) => boolean;
  agir: (mensagem: Mensagem, acao: AcaoMensagem) => void;
  responder: (mensagem: Mensagem) => void;
  escolherReacao: (mensagem: Mensagem) => void;
  irPara: (id: string) => void;
  eu?: string;
}

const diaDe = (mensagem: Mensagem | undefined) => mensagem && new Date(mensagem.createdAt).toDateString();

function Historico({
  opcoes,
  deste,
  idConta,
  canal,
  aoAnteriores,
  aoAtualizar,
  aoRecarregar,
  aoAbrirPessoa,
}: {
  opcoes: OpcoesDaMensagem;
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
          {mensagens.map((m, i) => (
            <Fragment key={m.id}>
              {diaDe(m) !== diaDe(mensagens[i - 1]) && (
                <li className="conversa__dia">
                  <time dateTime={m.createdAt}>{DIA.format(new Date(m.createdAt))}</time>
                </li>
              )}
              <ItemMensagem
                mensagem={m}
                propria={m.author.id === idConta}
                agrupada={mensagensAgrupadas(mensagens[i - 1], m)}
                aoAbrirPessoa={aoAbrirPessoa}
                opcoes={opcoes}
              />
            </Fragment>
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
            {confirmadas.map((m, i) => (
              <ItemMensagem
                key={m.id}
                mensagem={m}
                propria
                agrupada={mensagensAgrupadas(confirmadas[i - 1], m)}
                aoAbrirPessoa={aoAbrirPessoa}
                opcoes={opcoes}
              />
            ))}
          </ol>
        </>
      )}
    </>
  );
}

function ItemMensagem({
  mensagem,
  propria,
  agrupada = false,
  aoAbrirPessoa,
  opcoes,
}: {
  mensagem: Mensagem;
  propria: boolean;
  agrupada?: boolean;
  aoAbrirPessoa?: AbrirPessoa;
  opcoes: OpcoesDaMensagem;
}) {
  const { reply, reactions = [], pinnedAt } = mensagem;
  const reagir = (emoji: string) =>
    opcoes.agir(mensagem, { tipo: "reagir", emoji, ligar: !reactions.some((r) => r.emoji === emoji && r.me) });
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
  const marcadas = lerMarcacoes(mensagem.text);
  const meMarca = opcoes.eu !== undefined && !propria && (reply?.author?.username === opcoes.eu || marcadas.has(opcoes.eu) || ((marcadas.has("everyone") || marcadas.has("here")) && opcoes.marcaTodos(mensagem.author.id)));
  return (
    // tabIndex: no celular, tocar na mensagem mostra as ações.
    <li className={`mensagem${agrupada ? " mensagem--agrupada" : ""}${meMarca ? " mensagem--marcado" : ""}`} data-mensagem={mensagem.id} tabIndex={-1}>
      {reply && (
        <p className="mensagem__citada">
          <Reply aria-hidden="true" focusable="false" size={13} />
          {reply.author === null ? (
            <span>Mensagem apagada</span>
          ) : (
            <button type="button" onClick={() => opcoes.irPara(reply.id)}>
              <span className="sr-only">Em resposta a</span> <strong data-nao-traduzir>{reply.author.displayName}</strong>{" "}
              {reply.text === "" ? <span>GIF ou anexo</span> : <span data-nao-traduzir>{reply.text}</span>}
            </button>
          )}
        </p>
      )}
      {agrupada ? (
        <time className="mensagem__hora-compacta" dateTime={mensagem.createdAt} title={DATA_COMPLETA.format(data)}>
          <span aria-hidden="true">{HORA.format(data)}</span>
          <span className="sr-only">{`${displayName}, ${DATA_COMPLETA.format(data)}`}</span>
        </time>
      ) : abrir ? (
        <button type="button" className="mensagem__abrir" onClick={abrir} onContextMenu={menu} aria-label={`Ver perfil de ${displayName}`}>{foto}</button>
      ) : foto}
      <div className="mensagem__corpo">
        {!agrupada && (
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
            {pinnedAt && <Pin className="mensagem__fixada" role="img" aria-label="Fixada" size={12} />}
          </p>
        )}
        {mensagem.text !== "" && <p className="mensagem__texto"><TextoComMarcacoes texto={mensagem.text} /></p>}
        {mensagem.media && <MidiaDaMensagem midia={mensagem.media} />}
        {reactions.length > 0 && (
          <div className="mensagem__reacoes">
            {reactions.map((r) => (
              <button key={r.emoji} type="button" aria-pressed={r.me} aria-label={`${r.emoji} ${r.count}`} title={r.me ? "Tirar a minha reação" : "Reagir também"} onClick={() => reagir(r.emoji)}>
                <span>{r.emoji}</span> {r.count}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mensagem__ferramentas">
        {REACOES_RAPIDAS.map((emoji) => (
          <button key={emoji} type="button" className="conversa__ferramenta" aria-label={`Reagir com ${emoji}`} title={`Reagir com ${emoji}`} onClick={() => reagir(emoji)}>{emoji}</button>
        ))}
        <button type="button" className="conversa__ferramenta" aria-label="Reagir com outro emoji" title="Reagir com outro emoji" onClick={() => opcoes.escolherReacao(mensagem)}>
          <SmilePlus aria-hidden="true" focusable="false" size={16} />
        </button>
        <button type="button" className="conversa__ferramenta" aria-label="Responder" title="Responder" onClick={() => opcoes.responder(mensagem)}>
          <Reply aria-hidden="true" focusable="false" size={16} />
        </button>
        {opcoes.podeFixar && (
          <button type="button" className="conversa__ferramenta" aria-label={pinnedAt ? "Desafixar" : "Fixar"} title={pinnedAt ? "Desafixar" : "Fixar"}
            onClick={() => opcoes.agir(mensagem, { tipo: "fixar", ligar: !pinnedAt })}>
            {pinnedAt ? <PinOff aria-hidden="true" focusable="false" size={16} /> : <Pin aria-hidden="true" focusable="false" size={16} />}
          </button>
        )}
        {(propria || opcoes.podeApagarTodas) && (
          <button type="button" className="conversa__ferramenta conversa__ferramenta--perigo" aria-label="Apagar mensagem" title="Apagar mensagem" onClick={() => opcoes.agir(mensagem, { tipo: "apagar" })}>
            <Trash2 aria-hidden="true" focusable="false" size={16} />
          </button>
        )}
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
  const favoritos = useContext(FavoritosGifCtx);
  if (midia.kind === "gif") {
    const favorito = favoritos?.favoritos.some((f) => f.url === midia.url) ?? false;
    return (
      <span className="mensagem__gif">
        <ImagemAmpliavel url={midia.url} nome="GIF">
          <img className="mensagem__midia" src={midia.url} width={midia.width} height={midia.height} alt="GIF" loading="lazy" referrerPolicy="no-referrer" />
        </ImagemAmpliavel>
        {favoritos && (
          <button
            type="button"
            className={favorito ? "mensagem__estrela mensagem__estrela--ativa" : "mensagem__estrela"}
            aria-pressed={favorito}
            aria-label={favorito ? "Tirar dos favoritos" : "Favoritar"}
            title={favorito ? "Tirar dos favoritos" : "Favoritar"}
            onClick={() => favoritos.alternar(midia)}
          >
            <Star aria-hidden="true" focusable="false" size={16} />
          </button>
        )}
      </span>
    );
  }
  return <ArquivoPrivado key={midia.id} midia={midia} />;
}

const LeitorAnexo = createContext<AcoesMidia["baixarAnexo"] | undefined>(undefined);

// Favoritos de GIF para a estrela sobre o GIF enviado. Casa pela URL: o GIF da mensagem não guarda o id.
interface FavoritosDeGif {
  favoritos: Gif[];
  alternar(gif: { url: string; width: number; height: number }): void;
}
const FavoritosGifCtx = createContext<FavoritosDeGif | undefined>(undefined);

function useFavoritosGif(midia: AcoesMidia | undefined): FavoritosDeGif | undefined {
  const [favoritos, setFavoritos] = useState<Gif[] | null>(null);
  useEffect(() => {
    if (!midia) return;
    const sinal = new AbortController();
    void midia.favoritosGif(sinal.signal).then((r) => r?.ok && setFavoritos(r.favoritos));
    return () => sinal.abort();
  }, [midia]);
  const valor = useMemo<FavoritosDeGif | undefined>(() => {
    if (!midia || favoritos === null) return undefined;
    return {
      favoritos,
      alternar: async (g) => {
        const atual = favoritos.find((f) => f.url === g.url);
        if (atual) {
          if ((await midia.desfavoritarGif(atual.id))?.ok) setFavoritos((l) => l?.filter((f) => f.id !== atual.id) ?? l);
          return;
        }
        // O GIF da mensagem não traz o id do Tenor/Klipy: monta um a partir do endereço.
        const prefixo = new URL(g.url).hostname.endsWith("klipy.com") ? "klipy" : "tenor";
        const novo: Gif = { id: `${prefixo}:${g.url.replace(/^https:\/\/[^/]+\//, "").replace(/[^A-Za-z0-9_-]/g, "").slice(-90)}`, url: g.url, preview: g.url, width: g.width, height: g.height };
        if ((await midia.favoritarGif(novo))?.ok) setFavoritos((l) => [novo, ...(l ?? [])]);
      },
    };
  }, [midia, favoritos]);
  return valor;
}

function ArquivoPrivado({ midia }: { midia: Extract<MidiaMensagem, { kind: "file" }> }) {
  const baixar = useContext(LeitorAnexo);
  const [url, setUrl] = useState<string | null>(null);
  const conteudo = useRef<Blob | null>(null);
  const [tentativa, tentar] = useState(0);
  const [falha, setFalha] = useState(false);
  const marcador = useRef<HTMLDivElement>(null);
  const { id, name, size, type } = midia;
  // biome-ignore lint/correctness/useExhaustiveDependencies: "tentativa" só serve para tentar de novo.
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
      conteudo.current = resultado.arquivo;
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
    <a href={url} download={midia.name} className="mensagem__arquivo" onClick={(e) => {
      if (!appCelular || !conteudo.current) return;
      e.preventDefault();
      void salvarNoCelular(conteudo.current, midia.name);
    }}>
      Abrir {legenda}
    </a>
  );
}
