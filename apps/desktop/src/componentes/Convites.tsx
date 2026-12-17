import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { ArrowRight, Check, Copy, Plus, RefreshCw, Ticket, X } from "lucide-react";
import { FORMATO_CODIGO_CONVITE, type Convite, type ConviteCriado, type Servidor } from "../api";
import type { GerenciadorSessao } from "../sessao";
import "./convites.css";

export type AcoesConvites = Pick<GerenciadorSessao,
  "assinar" | "bloqueiosConvite" | "listarConvites" | "gerarConvite" | "revogarConvite" | "entrarComConvite">;

interface Props {
  acoes: AcoesConvites;
  painel: "entrar" | Servidor;
  fechar: () => void;
  consultarServidores: () => void;
  aoEntrar: (servidor: Servidor, jaParticipava: boolean) => void;
}

const data = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const principal = "botao-conta botao-conta--principal";

export function useEspera(ate: number | null) {
  const [agora, marcar] = useState(Date.now);
  useEffect(() => {
    if (!ate || ate <= agora) return;
    const id = setTimeout(() => marcar(Date.now()), Math.min(1000, ate - agora));
    return () => clearTimeout(id);
  }, [ate, agora]);
  const segundos = Math.ceil(((ate ?? 0) - Math.max(agora, Date.now())) / 1000);
  return segundos > 0 ? `Aguarde ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}` : null;
}

export default function Convites(props: Props) {
  const { painel, acoes, fechar } = props;
  const [ocupado, ocupar] = useState(false);
  const caixa = useRef<HTMLDialogElement>(null);
  const bloqueios = useSyncExternalStore(acoes.assinar, acoes.bloqueiosConvite);
  const espera = useEspera(painel === "entrar" ? bloqueios.entrada : bloqueios.geracao);
  useLayoutEffect(() => {
    const origem = document.activeElement;
    const dialogo = caixa.current!;
    dialogo.showModal();
    dialogo.querySelector<HTMLElement>("[data-inicio]")?.focus();
    return () => {
      dialogo.close();
      if (origem instanceof HTMLElement && origem.isConnected) origem.focus();
    };
  }, []);
  return (
    <dialog ref={caixa} aria-labelledby="titulo-convites" className="convites" onCancel={e => { e.preventDefault(); if (!ocupado) fechar(); }}>
      <header>
        <Ticket size={22} aria-hidden="true" />
        <h2 id="titulo-convites">{painel === "entrar" ? "Entrar com convite" : "Convites"}</h2>
        <button type="button" className="convites-fechar" aria-label="Fechar" disabled={ocupado} onClick={fechar}><X size={20} /></button>
      </header>
      {painel === "entrar"
        ? <Entrada ocupar={ocupar} {...props} espera={espera} />
        : <Painel key={painel.id} ocupar={ocupar} servidor={painel} acoes={acoes} espera={espera} />}
    </dialog>
  );
}

function Entrada({ acoes, aoEntrar, consultarServidores, espera, ocupar }: Props & { ocupar: (valor: boolean) => void; espera: string | null }) {
  const campo = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [incerto, setIncerto] = useState(false);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviando || espera || incerto || !campo.current) return;
    const codigo = campo.current.value.trim();
    if (!FORMATO_CODIGO_CONVITE.test(codigo)) {
      setErro("Cole o código completo de 32 caracteres.");
      campo.current.focus();
      return;
    }
    ocupar(true);
    setEnviando(true);
    setErro("");
    const r = await acoes.entrarComConvite(codigo);
    if (!campo.current) return;
    ocupar(false);
    setEnviando(false);
    if (r.tipo === "entrou") return aoEntrar(r.servidor, r.jaParticipava);
    if (r.tipo === "incerto") {
      campo.current.value = "";
      setIncerto(true);
      setErro("Você pode já ter entrado. Confira seus servidores antes de tentar de novo.");
    } else if (r.tipo === "limite") {
      if (!r.ate) setErro("Muitas tentativas. Tente mais tarde.");
    } else if (r.tipo !== "encerrada") {
      setErro(r.tipo === "invalido" ? "Convite inválido, vencido ou revogado." : "Não foi possível entrar. Tente novamente.");
      campo.current.select();
    }
  }
  return (
    <form onSubmit={enviar}>
      <label htmlFor="codigo-entrada">Código do convite</label>
      <input id="codigo-entrada" data-inicio ref={campo} autoComplete="off" spellCheck={false}
        autoCapitalize="none" autoCorrect="off" placeholder="Cole o código aqui" readOnly={enviando || incerto}
        aria-describedby="erro-entrada" onChange={() => setErro("")} />
      <p id="erro-entrada" role="alert">{erro}</p>
      <p>Ao entrar, você lê as mensagens dos últimos 30 dias, e quem participa lê o que você enviar, inclusive quem entrar depois. Quem administra o servidor pode ler as mensagens: não há criptografia de ponta a ponta. Use só dados fictícios neste teste.</p>
      {incerto ? <button className={principal} type="button" onClick={consultarServidores}>Atualizar servidores</button>
        : <button className={principal} type="submit" disabled={enviando || !!espera}>
          {espera ?? (enviando ? "Entrando…" : "Entrar no servidor")} <ArrowRight size={17} />
        </button>}
    </form>
  );
}

function Codigo({ convite, ocultar }: { convite: ConviteCriado; ocultar: () => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const [estado, mudar] = useState<"novo" | "copiado" | "manual">("novo");
  async function copiar() {
    try {
      await navigator.clipboard.writeText(convite.code);
      mudar("copiado");
    } catch {
      campo.current?.focus();
      campo.current?.select();
      mudar("manual");
    }
  }
  return (
    <section className="convites-codigo">
      <label htmlFor="codigo-gerado">Copie agora. Ao fechar, o código não aparece de novo.</label>
      <input ref={campo} id="codigo-gerado" readOnly value={convite.code} onFocus={e => e.currentTarget.select()} />
      <div className="convites-acoes">
        <button type="button" className={principal} onClick={copiar}>
          {estado === "copiado" ? <Check size={16} /> : <Copy size={16} />}
          {estado === "copiado" ? "Copiado" : "Copiar código"}
        </button>
        <button type="button" className="botao-conta" onClick={ocultar}>Ocultar código</button>
      </div>
      {estado === "manual" && <p role="status">Selecione o código e pressione Ctrl+C.</p>}
    </section>
  );
}

function Painel({ servidor, acoes, espera, ocupar }: { ocupar: (valor: boolean) => void; servidor: Servidor; acoes: AcoesConvites; espera: string | null }) {
  const montado = useRef<HTMLButtonElement>(null);
  const [lista, setLista] = useState<Convite[]>([]);
  const [novo, setNovo] = useState<ConviteCriado | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [fase, setFase] = useState<"lendo" | "pronto" | "gerando" | "revogando" | "falha">("lendo");
  const [revisao, recarregar] = useState(0);
  const ocupado = fase !== "pronto";
  const atualizar = () => {
    setAlvo(null);
    setFase("lendo");
    recarregar(n => n + 1);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: a revisão solicita outra leitura mesmo quando o servidor é o mesmo.
  useEffect(() => {
    let cancelado = false;
    void acoes.listarConvites(servidor.id).then(r => {
      if (cancelado) return;
      if (r.tipo === "lista") {
        setLista(r.convites);
        setNovo(atual => r.convites.some(c => c.id === atual?.id) ? atual : null);
        setErro("");
        setFase("pronto");
      } else {
        setErro(r.tipo === "nao-encontrado" ? "Servidor indisponível ou sem permissão." : "Não foi possível carregar os convites.");
        setFase("falha");
      }
    });
    return () => { cancelado = true; };
  }, [acoes, servidor.id, revisao]);

  async function alterar(id?: string) {
    if (ocupado || (!id && (espera || novo))) return;
    ocupar(true);
    setFase(id ? "revogando" : "gerando");
    setErro("");
    setAviso("");
    const r = id ? await acoes.revogarConvite(servidor.id, id) : await acoes.gerarConvite(servidor.id);
    if (!montado.current) return;
    ocupar(false);
    setAlvo(null);
    if (r.tipo === "gerado") {
      setNovo(r.convite);
      atualizar();
    } else if (r.tipo === "revogado") {
      if (novo?.id === id) setNovo(null);
      setAviso("Convite revogado. Quem já entrou continua no servidor.");
      atualizar();
    } else if (r.tipo === "incerto") {
      if (id === novo?.id) setNovo(null);
      setErro(id ? "A revogação pode ter ocorrido. Atualize a lista para conferir."
        : "O convite pode ter sido criado. O código não pode ser recuperado. Atualize a lista antes de gerar outro.");
      setFase("falha");
    } else {
      setFase("pronto");
      if (r.tipo === "limite") {
        if (!r.ate || id) setErro("Muitas tentativas. Tente mais tarde.");
      } else setErro(r.tipo === "nao-encontrado" ? "Servidor ou convite indisponível. Atualize a lista." : "Não foi possível concluir. Tente de novo.");
    }
  }

  return (
    <>
      <strong className="convites-servidor">{servidor.name}</strong>
      <p>Cada convite vale por 24 horas e pode ser usado por várias pessoas.</p>
      {novo ? <Codigo convite={novo} ocultar={() => setNovo(null)} />
        : <button className={principal} type="button" data-inicio disabled={ocupado || !!espera} onClick={() => alterar()}>
          <Plus size={17} /> {espera ?? (fase === "gerando" ? "Gerando…" : "Gerar convite")}
        </button>}
      <div className="convites-barra">
        <h3>Convites ativos</h3>
        <button type="button" ref={montado} disabled={ocupado && fase !== "falha"} onClick={atualizar}>
          <RefreshCw size={14} /> Atualizar lista
        </button>
      </div>
      <p role="alert">{erro}</p>
      <p role="status">{fase === "lendo" ? "Carregando…" : aviso}</p>
      {fase === "pronto" && !lista.length && <p>Nenhum convite ativo.</p>}
      {fase !== "falha" && fase !== "lendo" && <ul>
        {lista.map(c => (
          <li key={c.id}>
            <div className="convites-linha">
              <div>
                <strong>{c.id.slice(0, 8)}{novo?.id === c.id && " · Novo"}</strong>
                <p>Criado em {data.format(new Date(c.createdAt))}</p>
                <p>Vence em {data.format(new Date(c.expiresAt))}</p>
              </div>
              {alvo !== c.id && <button type="button" className="botao-conta" disabled={ocupado}
                aria-label={`Revogar convite ${c.id.slice(0, 8)}`} onClick={() => setAlvo(c.id)}>Revogar</button>}
            </div>
            {alvo === c.id && <div className="convites-confirmar">
              <p>Revogar este convite? Quem já entrou continua no servidor.</p>
              <div className="convites-acoes">
                <button type="button" className="botao-conta" disabled={ocupado} onClick={() => setAlvo(null)}>Cancelar</button>
                <button type="button" className="botao-conta" disabled={ocupado} onClick={() => alterar(c.id)}>
                  {fase === "revogando" ? "Revogando…" : "Confirmar revogação"}
                </button>
              </div>
            </div>}
          </li>
        ))}
      </ul>}
    </>
  );
}
