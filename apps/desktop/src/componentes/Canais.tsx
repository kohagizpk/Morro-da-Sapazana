// Canais de texto do servidor aberto (1.3.2): lista, criação (só o dono) e a
// área do canal escolhido, com a conversa (1.3.3b). Tudo vem do gerenciador da
// sessão (memória); sem consultas periódicas.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, CircleAlert, Hash, LoaderCircle, Plus, RefreshCw, RotateCw, Volume2 } from "lucide-react";
import { NOME_CANAL_MAXIMO } from "@sapazana/shared";
import type { Canal, Servidor } from "../api";
import type { EstadoConversa } from "../conversa";
import type { EstadoTempoReal } from "../tempoReal";
import type { EstadoCanais, ResultadoCriarCanal } from "../sessao";
import Conversa, { type AcoesConversa } from "./Conversa";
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
}: {
  estado: EstadoCanais;
  servidor: Servidor;
  selecionado: string | null;
  aoSelecionar: (canal: Canal) => void;
  aoCriar: (gatilho: HTMLElement) => void;
  aoAtualizar: () => void;
  aoAtualizarServidores: () => void;
}) {
  const deste = doServidor(estado, servidor);
  const lendo = deste === null || deste.fase === "carregando" || (deste.fase === "pronto" && deste.lendo);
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
  } else if (deste.canais.length === 0) {
    conteudo = (
      <p>
        <Hash size={17} aria-hidden="true" />
        Sem canais de texto
      </p>
    );
  } else {
    conteudo = (
      <ul className="canais__lista">
        {deste.canais.map((canal) => (
          <li key={canal.id}>
            <button
              type="button"
              className="canais__item"
              data-canal={canal.id}
              aria-current={canal.id === selecionado ? "true" : undefined}
              title={canal.name}
              onClick={() => aoSelecionar(canal)}
            >
              <Hash aria-hidden="true" focusable="false" size={16} />
              <span className="canais__nome">{canal.name}</span>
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
          <button
            type="button"
            className="canais__acao"
            aria-label={lendo ? "Atualizando canais" : "Atualizar canais"}
            title="Atualizar canais"
            disabled={lendo}
            onClick={aoAtualizar}
          >
            <RefreshCw aria-hidden="true" focusable="false" size={14} />
          </button>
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
      <section>
        <h2>Canais de voz</h2>
        <p>
          <Volume2 size={17} aria-hidden="true" />
          Sem canais de voz
        </p>
      </section>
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
}: {
  servidor: Servidor;
  canal: Canal;
  conversa: EstadoConversa;
  bloqueio: number | null;
  idConta: string;
  acoes: AcoesConversa;
  tempoReal: EstadoTempoReal;
  aoReconectar: () => void;
  aoVoltar: () => void;
}) {
  const barra = (atualizar: () => void, lendo: boolean) => (
    <div className="conversa__barra">
      <p className="canais__origem">
        <Hash aria-hidden="true" focusable="false" size={16} />
        <span>
          Canal de texto de <strong>{servidor.name}</strong>
        </span>
      </p>
      <button type="button" className="botao-conta" aria-label={lendo ? "Atualizando conversa" : "Atualizar conversa"} disabled={lendo} onClick={atualizar}>
        <RefreshCw aria-hidden="true" focusable="false" size={15} />
        Atualizar
      </button>
      <button type="button" className="botao-conta" onClick={aoVoltar}>
        <ArrowLeft aria-hidden="true" focusable="false" size={16} />
        Voltar aos detalhes
      </button>
    </div>
  );
  return (
    <Conversa
      key={canal.id}
      canal={canal}
      estado={conversa}
      bloqueio={bloqueio}
      idConta={idConta}
      acoes={acoes}
      tempoReal={tempoReal}
      aoReconectar={aoReconectar}
      barra={barra}
    />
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
}: {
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
      <h2 className="servidores__formulario-titulo">Criar canal de texto</h2>
      <label className="servidores__rotulo" htmlFor="nome-canal">
        Nome do canal
      </label>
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
