// Canais de texto do servidor aberto (1.3.2): lista, criação (só o dono) e a
// área do canal escolhido, com a conversa (1.3.3b). Tudo vem do gerenciador da
// sessão (memória); sem consultas periódicas.
import { Smile } from "lucide-react";
import PainelEmoji from "./PainelEmoji";
import type { CarregarMarcaveis } from "./Marcacoes";
import type { AbrirPessoa } from "./CartaoPerfil";
import Contagem from "./Contagem";
import { MarcaSilenciado } from "./Silenciar";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { ArrowLeft, CircleAlert, Hash, LoaderCircle, Plus, RotateCw } from "lucide-react";
import { NOME_CANAL_MAXIMO } from "@sapazana/shared";
import type { Canal, Moderacao, Servidor, TipoCanal } from "../api";
import type { EstadoConversa } from "../conversa";
import type { EstadoTempoReal } from "../tempoReal";
import type { EstadoCanais, ResultadoCriarCanal } from "../sessao";
import Conversa, { type AcoesConversa } from "./Conversa";
import type { AcoesMidia } from "./PainelGif";
import { contarCaracteres, problemaDoNomeDoCanal } from "../servidores";

// O estado só vale para o servidor pedido; o de outro servidor é ignorado.
function doServidor(estado: EstadoCanais, servidor: Servidor) {
  return estado.fase !== "vazio" && estado.serverId === servidor.id ? estado : null;
}

export function ListaCanais({
  estado,
  servidor,
  selecionado,
  aoSelecionar,
  aoCriar,
  aoAtualizar,
  aoAtualizarServidores,
  aoMenu,
  voz,
}: {
  estado: EstadoCanais;
  servidor: Servidor;
  selecionado: string | null;
  aoSelecionar: (canal: Canal) => void;
  aoCriar: (gatilho: HTMLElement) => void;
  aoAtualizar: () => void;
  aoAtualizarServidores: () => void;
  // Botão direito num canal: silenciar e, para o dono, renomear e apagar.
  aoMenu?: (canal: Canal, evento: MouseEvent<HTMLElement>) => void;
  // 2.1: as chamadas de voz (PainelChamada). Sem tempo real, fica vazio.
  voz: ReactNode;
}) {
  const deste = doServidor(estado, servidor);
  const texto = deste?.fase === "pronto" ? deste.canais.filter((canal) => canal.kind === "text") : [];
  let conteudo: ReactNode;
  if (deste === null || deste.fase === "carregando") {
    conteudo = (
      <p role="status">
        <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={16} />
        Carregando canais…
      </p>
    );
  } else if (deste.fase !== "pronto") {
    const semAcesso = deste.fase === "sem-acesso";
    conteudo = (
      <>
        <p role="alert" className="painel-sessao__alerta">
          <CircleAlert aria-hidden="true" focusable="false" size={16} />
          {semAcesso ? "Servidor indisponível ou sem permissão." : "Não foi possível carregar os canais."}
        </p>
        <button type="button" className="botao-conta" onClick={semAcesso ? aoAtualizarServidores : aoAtualizar}>
          <RotateCw aria-hidden="true" focusable="false" size={16} />
          {semAcesso ? "Atualizar servidores" : "Tentar novamente"}
        </button>
      </>
    );
  } else if (texto.length === 0) {
    conteudo = (
      <p>
        <Hash size={17} aria-hidden="true" />
        Sem canais de texto
      </p>
    );
  } else {
    conteudo = (
      <ul className="canais__lista">
        {texto.map((canal) => (
          <li key={canal.id}>
            <button
              type="button"
              className="canais__item"
              data-canal={canal.id}
              aria-current={canal.id === selecionado ? "true" : undefined}
              aria-haspopup={aoMenu ? "menu" : undefined}
              title={canal.name}
              onClick={() => aoSelecionar(canal)}
              onContextMenu={aoMenu && ((evento) => aoMenu(canal, evento))}
            >
              <Hash aria-hidden="true" focusable="false" size={16} />
              <span className="canais__nome">{canal.name}</span>
              <MarcaSilenciado id={canal.id} />
              <Contagem chave={`${servidor.id}/${canal.id}`} />
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="servidores__canais">
      <section aria-labelledby="titulo-canais-texto">
        <div className="canais__cabeca">
          <h2 id="titulo-canais-texto">Canais de texto</h2>
          {servidor.isOwner && (
            <button
              type="button"
              className="canais__acao"
              aria-label="Criar canal de texto"
              title="Criar canal de texto"
              onClick={(evento) => aoCriar(evento.currentTarget)}
            >
              <Plus aria-hidden="true" focusable="false" size={16} />
            </button>
          )}
        </div>
        {conteudo}
      </section>
      {voz}
    </div>
  );
}

// Área principal com o canal escolhido: origem, Atualizar, Voltar e a conversa.
export function VisaoCanal({
  servidor,
  canal,
  conversa,
  bloqueio,
  idConta,
  acoes,
  tempoReal,
  aoReconectar,
  aoVoltar,
  aoAbrirPessoa,
  midia,
  moderacao,
  eu,
  carregarMarcaveis,
}: {
  eu: string;
  carregarMarcaveis: CarregarMarcaveis;
  moderacao: Moderacao | null;
  aoAbrirPessoa?: AbrirPessoa;
  midia?: AcoesMidia;
  servidor: Servidor;
  canal: Canal;
  conversa: EstadoConversa;
  bloqueio: number | null;
  idConta: string;
  acoes: AcoesConversa;
  tempoReal: EstadoTempoReal;
  aoReconectar: () => void;
  // Só na janela estreita: volta para a lista de canais.
  aoVoltar?: () => void;
}) {
  const barra = () => (
    <div className="conversa__barra">
      <p className="canais__origem">
        <Hash aria-hidden="true" focusable="false" size={16} />
        <span>
          Canal de texto de <strong data-nao-traduzir>{servidor.name}</strong>
        </span>
      </p>
      {aoVoltar && (
        <button type="button" className="botao-conta" onClick={aoVoltar}>
          <ArrowLeft aria-hidden="true" focusable="false" size={16} />
          Voltar aos canais
        </button>
      )}
    </div>
  );
  return (
    <Conversa
      eu={eu}
      carregarMarcaveis={carregarMarcaveis}
      key={canal.id}
      canal={canal}
      estado={conversa}
      bloqueio={bloqueio}
      idConta={idConta}
      acoes={acoes}
      tempoReal={tempoReal}
      aoReconectar={aoReconectar}
      barra={barra}
      aoAbrirPessoa={aoAbrirPessoa}
      midia={midia}
      moderacao={moderacao}
    />
  );
}

// Campo do nome do canal com o botão de emojis dentro: põe o emoji onde está o cursor.
function EmojisNoNome({ campo, nome, mudar, desligado, children }: { campo: RefObject<HTMLInputElement | null>; nome: string; mudar: (nome: string) => void; desligado: boolean; children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  function escolher(emoji: string) {
    const inicio = campo.current?.selectionStart ?? nome.length;
    const fim = campo.current?.selectionEnd ?? inicio;
    mudar(nome.slice(0, inicio) + emoji + nome.slice(fim));
    setAberto(false);
    requestAnimationFrame(() => {
      campo.current?.focus();
      campo.current?.setSelectionRange(inicio + emoji.length, inicio + emoji.length);
    });
  }
  return (
    // Enter na busca não envia o formulário; Esc fecha só os emojis.
    <div className="canais__emojis" onKeyDownCapture={(e) => {
      if (!aberto || (e.key !== "Escape" && !(e.key === "Enter" && e.target instanceof HTMLInputElement))) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") setAberto(false);
    }}>
      <div className="canais__emojis-campo">
        {children}
        <button type="button" className="canais__emojis-botao" aria-label="Emojis" title="Emojis" aria-expanded={aberto} disabled={desligado} onClick={() => setAberto(!aberto)}>
          <Smile aria-hidden="true" focusable="false" size={20} />
        </button>
      </div>
      {aberto && <PainelEmoji titulo="Emojis" aoEscolher={escolher} fechar={() => setAberto(false)} />}
    </div>
  );
}

// Enter envia, Escape cancela antes do envio. Um envio sem resposta libera o
// próximo só depois de uma leitura bem-sucedida da lista (estado do gerenciador).
export function FormularioCanal({
  servidor,
  estado,
  aoCriar,
  aoCriado,
  aoSemAcesso,
  aoCancelar,
  aoAtualizar,
  tipo = "text",
}: {
  // Canal de texto ou de voz: muda só os textos da tela.
  tipo?: TipoCanal;
  servidor: Servidor;
  estado: EstadoCanais;
  aoCriar: (nome: string) => Promise<ResultadoCriarCanal>;
  aoCriado: (canal: Canal) => void;
  aoSemAcesso: () => void;
  aoCancelar: () => void;
  aoAtualizar: () => void;
}) {
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [alerta, setAlerta] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Guarda síncrona contra clique duplo, antes de o estado mudar.
  const enviandoRef = useRef(false);
  const campo = useRef<HTMLInputElement>(null);
  const botaoAtualizar = useRef<HTMLButtonElement>(null);
  const deste = doServidor(estado, servidor);
  const incerto = deste?.incerto ?? false;
  const lendo = deste?.fase === "carregando" || (deste?.fase === "pronto" && deste.lendo);
  const contador = contarCaracteres(nome);

  useEffect(() => {
    (incerto ? botaoAtualizar : campo).current?.focus();
  }, [incerto]);

  // 404 na criação ou na leitura: o formulário fecha e a lista mostra o aviso.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reage só à mudança de fase, não a cada nova função do pai.
  useEffect(() => {
    if (deste?.fase === "sem-acesso") aoSemAcesso();
  }, [deste?.fase]);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviandoRef.current || incerto) return;
    const problema = problemaDoNomeDoCanal(nome);
    if (problema !== null) {
      setErro(problema);
      campo.current?.focus();
      return;
    }
    enviandoRef.current = true;
    setEnviando(true);
    setErro(null);
    setAlerta(null);
    const resultado = await aoCriar(nome);
    enviandoRef.current = false;
    setEnviando(false);
    switch (resultado.tipo) {
      case "criado":
        aoCriado(resultado.canal);
        return;
      case "conflito":
        // O nome fica no campo para a correção.
        setErro("Já existe um canal com esse nome neste servidor.");
        campo.current?.focus();
        return;
      case "restricao":
        setAlerta(resultado.mensagem);
        return;
      case "recusado":
        setAlerta("O servidor não aceitou este nome. Confira o texto e tente de novo.");
        return;
      case "ocupado":
        setAlerta("Aguarde a criação anterior terminar.");
        return;
      case "nao-encontrado": // o efeito acima fecha o formulário
      case "incerto": // o aviso vem do estado
      case "encerrada": // a tela de login assume
        return;
    }
  }

  function aoTecla(evento: KeyboardEvent<HTMLFormElement>) {
    if (evento.key === "Escape" && !enviandoRef.current) {
      evento.preventDefault();
      aoCancelar();
    }
  }

  const avisoIncerto = incerto
    ? "Não foi possível confirmar se o canal foi criado. Atualize a lista antes de tentar de novo."
    : null;

  return (
    <form className="servidores__formulario" onSubmit={enviar} onKeyDown={aoTecla} noValidate>
      <h2 className="servidores__formulario-titulo">{tipo === "voice" ? "Criar canal de voz" : "Criar canal de texto"}</h2>
      <label className="servidores__rotulo" htmlFor="nome-canal">
        Nome do canal
      </label>
      <EmojisNoNome campo={campo} nome={nome} desligado={enviando || incerto} mudar={(novo) => { setNome(novo); setAlerta(null); setErro(null); }}>
        <input
          ref={campo}
          id="nome-canal"
          className="servidores__campo"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={nome}
          readOnly={enviando || incerto}
          aria-invalid={erro !== null}
          aria-describedby={erro !== null ? "erro-nome-canal contador-nome-canal" : "contador-nome-canal"}
          onChange={(evento) => {
            setNome(evento.target.value);
            setAlerta(null);
            if (erro !== null) setErro(null);
          }}
        />
      </EmojisNoNome>
      <p
        id="contador-nome-canal"
        className={
          contador > NOME_CANAL_MAXIMO ? "servidores__contador servidores__contador--excesso" : "servidores__contador"
        }
      >
        {contador} de {NOME_CANAL_MAXIMO}
      </p>
      {erro !== null && (
        <p id="erro-nome-canal" className="servidores__erro" role="alert">
          <CircleAlert aria-hidden="true" size={17} />
          {erro}
        </p>
      )}
      <p role="alert" className="painel-sessao__alerta">
        {(avisoIncerto ?? alerta) !== null && (
          <>
            <CircleAlert aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
            {avisoIncerto ?? alerta}
          </>
        )}
      </p>
      {incerto && deste?.fase === "falha" && (
        <p className="servidores__erro" role="alert">
          <CircleAlert aria-hidden="true" size={17} />
          Não foi possível atualizar a lista. Confira a conexão e tente de novo.
        </p>
      )}
      <div className="servidores__acoes">
        {incerto ? (
          <button
            type="button"
            className="botao-conta botao-conta--principal"
            ref={botaoAtualizar}
            aria-disabled={lendo}
            onClick={() => !lendo && aoAtualizar()}
          >
            <RotateCw aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            {lendo ? "Atualizando lista…" : "Atualizar lista"}
          </button>
        ) : (
          <button type="submit" className="botao-conta botao-conta--principal" disabled={enviando}>
            {enviando ? "Criando…" : "Criar canal"}
          </button>
        )}
        <button type="button" className="botao-conta" onClick={aoCancelar} disabled={enviando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

// Janela de renomear, aberta pelo botão direito no canal (só o dono). O nome
// atual já vem no campo; Enter salva, Escape fecha.
export function JanelaRenomearCanal({
  canal,
  aoRenomear,
  aoRenomeado,
  fechar,
}: {
  canal: Canal;
  // null em sucesso; senão, o aviso para a pessoa.
  aoRenomear: (nome: string) => Promise<string | null>;
  aoRenomeado: (nome: string) => void;
  fechar: () => void;
}) {
  const caixa = useRef<HTMLDialogElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const [nome, setNome] = useState(canal.name);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const contador = contarCaracteres(nome);

  useEffect(() => {
    const dialogo = caixa.current;
    dialogo?.showModal();
    campo.current?.select();
    return () => dialogo?.close();
  }, []);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const problema = problemaDoNomeDoCanal(nome);
    if (problema !== null) {
      setErro(problema);
      campo.current?.focus();
      return;
    }
    if (nome.trim() === canal.name) {
      fechar();
      return;
    }
    setEnviando(true);
    setErro(null);
    const aviso = await aoRenomear(nome);
    setEnviando(false);
    if (aviso === null) {
      aoRenomeado(nome.trim());
      fechar();
    } else {
      setErro(aviso);
      campo.current?.focus();
    }
  }

  return (
    <dialog ref={caixa} className="convites" aria-labelledby="titulo-renomear-canal"
      onCancel={(evento) => { evento.preventDefault(); if (!enviando) fechar(); }}>
      <form onSubmit={enviar} noValidate>
        <h2 id="titulo-renomear-canal">Renomear canal</h2>
        <label htmlFor="nome-canal-novo" style={{ marginTop: 16 }}>Nome do canal</label>
        <EmojisNoNome campo={campo} nome={nome} desligado={enviando} mudar={(novo) => { setNome(novo); setErro(null); }}>
          <input
            ref={campo}
            id="nome-canal-novo"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={nome}
            readOnly={enviando}
            aria-invalid={erro !== null}
            aria-describedby="contador-canal-novo"
            onChange={(evento) => {
              setNome(evento.target.value);
              if (erro !== null) setErro(null);
            }}
          />
        </EmojisNoNome>
        <p id="contador-canal-novo" className={contador > NOME_CANAL_MAXIMO ? "servidores__contador servidores__contador--excesso" : "servidores__contador"}>
          {contador} de {NOME_CANAL_MAXIMO}
        </p>
        <p role="alert">{erro}</p>
        <div className="servidores__acoes">
          <button type="submit" className="botao-conta botao-conta--principal" disabled={enviando}>
            {enviando ? "Salvando…" : "Salvar"}
          </button>
          <button type="button" className="botao-conta" disabled={enviando} onClick={fechar}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>
  );
}
