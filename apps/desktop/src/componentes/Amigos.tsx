import Selecao from "./Selecao";
import { AcoesDaPessoa, ListaBloqueados, type AcoesContatos } from "./Contatos";
// Amigos (1.4.2): Todos, Recebidas, Enviadas e Adicionar amigo. O estado vem de
// amizades.ts (memória). Nomes sempre como texto React; nunca mostra UUID.
// A sessão sincroniza as listas ao receber avisos ou reconectar.
import { type Presenca, presencaValida } from "@sapazana/shared";
import { Fragment, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { Check, CircleAlert, CircleCheck, LoaderCircle, RotateCw, Send, UserPlus, Users, X } from "lucide-react";
import { DIRETA, urlDaImagem, type AcaoAmizade, type PessoaAmizade } from "../api";
import Contagem from "./Contagem";
import { MarcaSilenciado } from "./Silenciar";
import Foto from "./Foto";
import {
  lerArroba,
  textoDaAcao,
  textoDoPedido,
  textoDoProblemaArroba,
  type EstadoAmizades,
  type GerenciadorAmizades,
} from "../amizades";
import { inicialDoNome } from "../mensagens";
import { useEspera } from "./Convites";
import "./amigos.css";

export type AcoesAmizades = Pick<GerenciadorAmizades, "abrir" | "fechar" | "atualizar" | "enviar" | "responder">;
export type AbaAmigos = "todos" | "recebidas" | "enviadas" | "adicionar";

type Aviso = { tipo: "status" | "alerta"; texto: string } | null;

const NOMES_ABAS = { todos: "Todos", recebidas: "Recebidas", enviadas: "Enviadas" } as const;

const ROTULOS = { online: "Online", away: "Ausente", dnd: "Não perturbe", offline: "Offline" };

// Bolinha no canto da foto. Sem rótulo quando o texto do status já está ao lado.
export function BolinhaStatus({ estado, disponivel, rotulo = false }: { estado?: Presenca; disponivel: boolean; rotulo?: boolean }) {
  const valor = estado ?? "offline";
  return (
    <span className="avatar-status__bolinha" data-estado={disponivel ? valor : "incerto"} title={disponivel ? ROTULOS[valor] : undefined} aria-hidden={rotulo ? undefined : true}>
      {rotulo && disponivel && <span className="sr-only">{ROTULOS[valor]}</span>}
    </span>
  );
}

// Como no Discord: quem está conectado (inclusive ausente e não perturbe) vem antes de quem está offline.
export function porStatus<T>(itens: T[], estado: (item: T) => Presenca | undefined) {
  const online = itens.filter((item) => estado(item) !== undefined);
  const offline = itens.filter((item) => estado(item) === undefined);
  const titulo = (nome: string, total: number) => (
    <li key={nome} className="status__titulo">
      {nome}
      {` — ${total}`}
    </li>
  );
  return { itens: [...online, ...offline], titulo: (indice: number) =>
    indice === 0 && online.length > 0 ? titulo("Online", online.length) : indice === online.length ? titulo("Offline", offline.length) : null };
}

export function EstadoPessoa({ estado, disponivel }: { estado?: Presenca; disponivel: boolean }) {
  const valor = estado ?? "offline";
  return (
    <span className="presenca" data-estado={disponivel ? valor : "incerto"}>
      {disponivel ? ROTULOS[valor] : "Sem conexão com a presença"}
    </span>
  );
}

// Navegação contextual: na coluna ao lado da faixa ou, em janela estreita, no
// topo do painel. Só uma existe na página por vez.
export function NavegacaoAmigos({
  modo, presenca, conectado, aoMudar,
  estado,
  aba,
  aoEscolher,
}: {
  modo: Presenca;
  presenca: Presenca;
  conectado: boolean;
  aoMudar: (estado: Presenca) => void;
  estado: EstadoAmizades;
  aba: AbaAmigos;
  aoEscolher: (aba: AbaAmigos) => void;
}) {
  const pronto = estado.fase === "pronto";
  const quantidade = { todos: estado.amigos.length, recebidas: estado.recebidas.length, enviadas: estado.enviadas.length };
  return (
    <nav className="amigos__nav" aria-label="Amigos">
      <ul className="amigos__abas">
        {(["todos", "recebidas", "enviadas"] as const).map((chave) => (
          <li key={chave}>
            <button
              type="button"
              className="amigos__aba"
              aria-current={aba === chave ? "page" : undefined}
              aria-label={pronto ? `${NOMES_ABAS[chave]}, ${quantidade[chave]}` : NOMES_ABAS[chave]}
              onClick={() => aoEscolher(chave)}
            >
              <span className="amigos__aba-nome">{NOMES_ABAS[chave]}</span>
              {pronto && (
                <span className="amigos__contagem" aria-hidden="true">
                  {quantidade[chave]}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <div className="amigos__nav-acoes">
        <button
          type="button"
          className="botao-conta botao-conta--principal"
          aria-current={aba === "adicionar" ? "page" : undefined}
          onClick={() => aoEscolher("adicionar")}
        >
          <UserPlus aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          Adicionar amigo
        </button>
      </div>
      <div className="presenca__controle">
        <label htmlFor="minha-presenca">Meu status</label>
        <Selecao
          id="minha-presenca"
          valor={modo}
          aoMudar={(valor) => {
            if (presencaValida(valor)) aoMudar(valor);
          }}
          opcoes={[
            { valor: "online", rotulo: "Online (automático)" },
            { valor: "away", rotulo: "Ausente" },
            { valor: "dnd", rotulo: "Não perturbe" },
          ]}
        />
        <EstadoPessoa estado={presenca} disponivel={conectado} />
      </div>
    </nav>
  );
}

export function PainelAmigos({
  contatos,
  conectado,
  estado,
  aba,
  bloqueio,
  acoes,
  aoEscolher,
  aoConversar,
}: {
  contatos: AcoesContatos;
  conectado: boolean;
  aoConversar: (id: string) => void;
  estado: EstadoAmizades;
  aba: AbaAmigos;
  bloqueio: number | null;
  acoes: AcoesAmizades;
  aoEscolher: (aba: AbaAmigos) => void;
}) {
  const [aviso, setAviso] = useState<Aviso>(null);
  const [revisaoBloqueados, setRevisaoBloqueados] = useState(0);
  // Trocar de aba apaga o aviso da anterior.
  // biome-ignore lint/correctness/useExhaustiveDependencies: só a troca de aba limpa o aviso.
  useEffect(() => setAviso(null), [aba]);

  return (
    <div className="amigos">
      <Situacao estado={estado} aoAtualizar={() => acoes.atualizar()} />
      {aviso !== null && (
        <p role={aviso.tipo === "alerta" ? "alert" : "status"} className={aviso.tipo === "alerta" ? "painel-sessao__alerta" : "amigos__ok"}>
          {aviso.tipo === "alerta" ? (
            <CircleAlert aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
          ) : (
            <CircleCheck aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
          )}
          {aviso.texto}
        </p>
      )}
      {aba === "adicionar" ? (
        <FormularioAmigo estado={estado} bloqueio={bloqueio} acoes={acoes} avisar={setAviso} aoVerEnviadas={() => aoEscolher("enviadas")} />
      ) : (
        <ListaAmigos aoAlterarContato={() => setRevisaoBloqueados((n) => n + 1)} contatos={contatos} conectado={conectado} aoConversar={aoConversar} estado={estado} aba={aba} acoes={acoes} avisar={setAviso} aoAdicionar={() => aoEscolher("adicionar")} />
      )}
      {aba === "todos" && <ListaBloqueados contatos={contatos} revisaoExterna={revisaoBloqueados} />}
    </div>
  );
}

// Carregando, falha, atualização em curso ou operação sem confirmação.
function Situacao({ estado, aoAtualizar }: { estado: EstadoAmizades; aoAtualizar: () => void }) {
  if (estado.fase === "vazio" || estado.fase === "carregando") {
    return (
      <p role="status" className="painel-sessao__status">
        <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
        Carregando amigos e solicitações…
      </p>
    );
  }
  const problema =
    estado.fase === "falha"
      ? "Não foi possível carregar amigos e solicitações."
      : estado.conferir
        ? "Uma operação ficou sem confirmação. Confira o resultado antes de tentar de novo."
        : estado.falhaLeitura
          ? "Não foi possível buscar novidades. As listas mostram a última leitura."
          : null;
  return (
    <>
      {problema !== null && (
        <div className="amigos__problema">
          <p role="alert" className="painel-sessao__alerta">
            <CircleAlert aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
            {problema}
          </p>
          <button type="button" className="botao-conta" onClick={aoAtualizar} disabled={estado.lendo}>
            <RotateCw aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            Tentar novamente
          </button>
        </div>
      )}
    </>
  );
}

function Pessoa({ pessoa, estado, bolinha }: { pessoa: PessoaAmizade; estado?: React.ReactNode; bolinha?: React.ReactNode }) {
  return (
    <span className="amigos__pessoa">
      <span className="avatar-status">
        <Foto
          url={urlDaImagem({ tipo: "avatar", id: pessoa.id })}
          className="servidores__avatar servidores__foto"
          fallback={
            <span className="servidores__avatar" aria-hidden="true">
              {inicialDoNome(pessoa.username)}
            </span>
          }
        />
        {bolinha}
      </span>
      <span className="amigos__nomes">
        <span className="amigos__nome">{pessoa.displayName}</span>
        <span className="amigos__arroba">@{pessoa.username}</span>
        {estado}
      </span>
    </span>
  );
}

const quem = (p: PessoaAmizade) => `${p.displayName} (@${p.username})`;

const ACOES: Record<AcaoAmizade, { rotulo: string; feito: (p: PessoaAmizade) => string }> = {
  accept: { rotulo: "Aceitar", feito: (p) => `Solicitação de ${quem(p)} aceita. Vocês agora são amigos.` },
  decline: { rotulo: "Recusar", feito: (p) => `Solicitação de ${quem(p)} recusada.` },
  cancel: { rotulo: "Cancelar solicitação", feito: (p) => `Solicitação para ${quem(p)} cancelada.` },
};

function ListaAmigos({
  contatos,
  aoAlterarContato,
  conectado,
  estado,
  aba,
  acoes,
  avisar,
  aoConversar,
  aoAdicionar,
}: {
  estado: EstadoAmizades;
  contatos: AcoesContatos;
  aoAlterarContato: () => void;
  aba: Exclude<AbaAmigos, "adicionar">;
  acoes: AcoesAmizades;
  avisar: (aviso: Aviso) => void;
  aoConversar: (id: string) => void;
  conectado: boolean;
  aoAdicionar: () => void;
}) {
  const lista = useRef<HTMLUListElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  if (estado.fase !== "pronto") return null;

  async function agir(solicitacao: { id: string; user: PessoaAmizade }, acao: AcaoAmizade, indice: number) {
    avisar(null);
    const resultado = await acoes.responder(solicitacao.id, acao);
    if (resultado.tipo === "feito") avisar({ tipo: "status", texto: ACOES[acao].feito(solicitacao.user) });
    else {
      const texto = textoDaAcao(resultado);
      if (texto !== null) avisar({ tipo: "alerta", texto });
    }
    // A linha saiu: o foco vai para a linha que ocupou o lugar, a anterior ou o título.
    if (resultado.tipo === "feito" || resultado.tipo === "resolvida") focarDepoisDeRemover(lista, titulo, indice);
  }

  const itens: { id: string; user: PessoaAmizade; presence?: Presenca }[] = aba === "todos" ? estado.amigos : aba === "recebidas" ? estado.recebidas : estado.enviadas;
  const vazio = {
    todos: "Você ainda não tem amigos. Envie uma solicitação pelo @ exato de alguém.",
    recebidas: "Nenhuma solicitação recebida aguardando resposta.",
    enviadas: "Nenhuma solicitação enviada aguardando resposta.",
  }[aba];

  // Sem a presença (desconectado) ou em pedidos pendentes, não há o que dividir.
  const grupos = aba === "todos" && conectado && !estado.falhaLeitura ? porStatus(itens, (item) => item.presence) : null;

  return (
    <section className="amigos__secao" aria-labelledby="titulo-lista-amigos">
      <h2 id="titulo-lista-amigos" ref={titulo} tabIndex={-1} className="amigos__titulo">
        {NOMES_ABAS[aba]} · {itens.length}
      </h2>
      {itens.length === 0 ? (
        <div className="amigos__vazio">
          <p>{vazio}</p>
          {aba === "todos" && (
            <button type="button" className="botao-conta" onClick={aoAdicionar}>
              <UserPlus aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              Adicionar amigo
            </button>
          )}
        </div>
      ) : (
        <ul ref={lista} className="amigos__lista" aria-labelledby="titulo-lista-amigos">
          {(grupos?.itens ?? itens).map((item, indice) => (
            <Fragment key={item.id}>
            {grupos?.titulo(indice)}
            <li className="amigos__linha" data-linha="" data-offline={grupos && !item.presence ? "" : undefined}>
              <AcoesDaPessoa id={item.id} nome={item.user.username} amigo={aba === "todos"} contatos={contatos}
                aoConcluir={() => {
                  aoAlterarContato();
                  focarDepoisDeRemover(lista, titulo, indice);
                }}>
                {aba === "todos" ? (
                  // Como no Discord: clicar em qualquer parte da pessoa abre a conversa.
                  <button type="button" className="amigos__abrir" data-amizade={item.id} title={`Conversar com @${item.user.username} (botão direito: opções)`} onClick={() => aoConversar(item.id)}>
                    <Pessoa pessoa={item.user} bolinha={<BolinhaStatus estado={item.presence} disponivel={conectado && !estado.falhaLeitura} />}
                      estado={<EstadoPessoa estado={item.presence} disponivel={conectado && !estado.falhaLeitura} />} />
                    <MarcaSilenciado id={item.id} />
                    <Contagem chave={`${DIRETA}/${item.id}`} />
                  </button>
                ) : (
                  <Pessoa pessoa={item.user} />
                )}
              </AcoesDaPessoa>
              {aba !== "todos" && (
                <span className="amigos__acoes">
                  {(aba === "recebidas" ? (["accept", "decline"] as const) : (["cancel"] as const)).map((acao) => (
                    <button
                      key={acao}
                      type="button"
                      className={acao === "accept" ? "botao-conta botao-conta--principal" : "botao-conta"}
                      aria-label={`${ACOES[acao].rotulo}: ${quem(item.user)}`}
                      disabled={estado.agindo.includes(item.id) || estado.conferir}
                      onClick={() => agir(item, acao, indice)}
                    >
                      {acao === "accept" ? (
                        <Check aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                      ) : (
                        <X aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                      )}
                      {ACOES[acao].rotulo}
                    </button>
                  ))}
                </span>
              )}
            </li>
            </Fragment>
          ))}
        </ul>
      )}
    </section>
  );
}

function focarDepoisDeRemover(lista: RefObject<HTMLUListElement | null>, titulo: RefObject<HTMLHeadingElement | null>, indice: number) {
  requestAnimationFrame(() => {
    const linhas = lista.current?.querySelectorAll<HTMLElement>("[data-linha]") ?? [];
    const linha = linhas[Math.min(indice, linhas.length - 1)];
    (linha?.querySelector<HTMLElement>("button:enabled") ?? titulo.current)?.focus();
  });
}

function FormularioAmigo({
  estado,
  bloqueio,
  acoes,
  avisar,
  aoVerEnviadas,
}: {
  estado: EstadoAmizades;
  bloqueio: number | null;
  acoes: AcoesAmizades;
  avisar: (aviso: Aviso) => void;
  aoVerEnviadas: () => void;
}) {
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviada, setEnviada] = useState(false);
  // Guarda síncrona contra clique duplo e Enter repetido.
  const enviando = useRef(false);
  const campo = useRef<HTMLInputElement>(null);
  const espera = useEspera(bloqueio);

  useEffect(() => campo.current?.focus(), []);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando.current) return;
    const lido = lerArroba(nome);
    if ("problema" in lido) {
      setErro(textoDoProblemaArroba(lido.problema));
      campo.current?.focus();
      return;
    }
    enviando.current = true;
    setErro(null);
    setEnviada(false);
    avisar(null);
    const resultado = await acoes.enviar(nome);
    enviando.current = false;
    if (resultado.tipo === "enviada") {
      setNome("");
      setEnviada(true);
      avisar({ tipo: "status", texto: `Solicitação enviada para ${quem(resultado.solicitacao.user)}.` });
      campo.current?.focus();
      return;
    }
    const texto = textoDoPedido(resultado);
    if (texto === null) return;
    // Problemas do próprio nome ficam junto ao campo.
    if (resultado.tipo === "invalido" || resultado.tipo === "si-mesma" || resultado.tipo === "nao-encontrada" || resultado.tipo === "recusado") {
      setErro(texto);
      campo.current?.focus();
    } else avisar({ tipo: "alerta", texto });
  }

  const bloqueado = estado.enviando || estado.conferir || espera !== null;
  return (
    <form className="amigos__formulario" onSubmit={enviar} noValidate>
      <h2 className="servidores__formulario-titulo">Adicionar amigo</h2>
      <label className="servidores__rotulo" htmlFor="arroba-amigo">
        Nome de usuário
      </label>
      <p id="dica-arroba-amigo" className="amigos__dica">
        Digite o @ exato da pessoa, com ou sem o símbolo @. Não há busca nem lista de contas.
      </p>
      <input
        ref={campo}
        id="arroba-amigo"
        className="servidores__campo"
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={nome}
        aria-invalid={erro !== null}
        aria-describedby={erro !== null ? "erro-arroba-amigo dica-arroba-amigo" : "dica-arroba-amigo"}
        onChange={(evento) => {
          setNome(evento.target.value);
          setEnviada(false);
          if (erro !== null) setErro(null);
        }}
      />
      {erro !== null && (
        <p id="erro-arroba-amigo" className="servidores__erro" role="alert">
          <CircleAlert aria-hidden="true" focusable="false" size={17} />
          {erro}
        </p>
      )}
      {espera !== null && (
        <p className="painel-sessao__alerta" role="status">
          <CircleAlert aria-hidden="true" focusable="false" size={17} />
          Muitas solicitações em pouco tempo. {espera} para enviar outra. Aceitar, recusar e cancelar continuam disponíveis.
        </p>
      )}
      <div className="servidores__acoes">
        <button type="submit" className="botao-conta botao-conta--principal" disabled={bloqueado}>
          <Send aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          {estado.enviando ? "Enviando…" : "Enviar solicitação"}
        </button>
        {enviada && (
          <button type="button" className="botao-conta" onClick={aoVerEnviadas}>
            <Users aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            Ver enviadas
          </button>
        )}
      </div>
    </form>
  );
}
