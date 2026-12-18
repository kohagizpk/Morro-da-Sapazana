import { useEffect, useState, useSyncExternalStore } from "react";
import type { ConviteRecebido, Servidor } from "../api";
import type { GerenciadorSessao } from "../sessao";
import { useEspera } from "./Convites";
import "./convites.css";

export type AcoesConvitesDaDm = Pick<GerenciadorSessao,
  "assinar" | "revisaoConvitesDiretos" | "listarConvitesDaDm" | "entrarComConviteDireto" |
  "bloqueiosConvite" | "convidarAmigo" | "carregarServidores">;

const data = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default function ConvitesNaDm({ amizadeId, amigoId, servidores, acoes, abrirServidor }: {
  amizadeId: string;
  amigoId: string;
  servidores: Servidor[];
  acoes: AcoesConvitesDaDm;
  abrirServidor: (servidor: Servidor) => void;
}) {
  const revisaoServidor = useSyncExternalStore(acoes.assinar, acoes.revisaoConvitesDiretos);
  const bloqueios = useSyncExternalStore(acoes.assinar, acoes.bloqueiosConvite);
  const espera = useEspera(bloqueios.entrada);
  const [revisaoLocal, atualizar] = useState(0);
  const [convites, setConvites] = useState<ConviteRecebido[]>([]);
  const [falha, setFalha] = useState(false);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revisões solicitam outra leitura da mesma conversa.
  useEffect(() => {
    const controle = new AbortController();
    void acoes.listarConvitesDaDm(amizadeId, controle.signal).then((r) => {
      if (controle.signal.aborted) return;
      setFalha(!r?.ok);
      setConvites(r?.ok ? r.convites : []);
    });
    return () => controle.abort();
  }, [acoes, amizadeId, revisaoLocal, revisaoServidor]);

  async function aceitar(convite: ConviteRecebido) {
    if (enviando || espera) return;
    setAviso(null);
    setEnviando(convite.id);
    try {
      const r = await acoes.entrarComConviteDireto(convite.id);
      if (r.tipo === "entrou") {
        setConvites((lista) => lista.map((c) => c.id === convite.id ? { ...c, joined: true } : c));
        setAviso({ erro: false, texto: r.jaParticipava ? "Você já participa deste servidor." : "Você entrou no servidor." });
      } else if (r.tipo === "incerto") {
        setAviso({ erro: true, texto: "Não foi possível confirmar a entrada. Confira a lista de servidores." });
        acoes.carregarServidores();
      } else if (r.tipo === "invalido") {
        setAviso({ erro: true, texto: "Este convite não está mais disponível." });
      } else if (r.tipo !== "limite") {
        setAviso({ erro: true, texto: "Não foi possível entrar no servidor." });
      }
      atualizar((n) => n + 1);
    } finally {
      setEnviando(null);
    }
  }

  const proprios = servidores.filter((s) => s.isOwner);
  if (!convites.length && !falha && !aviso && !proprios.length) return null;
  return (
    <section className="dm-convites" aria-label="Convites de servidor">
      {proprios.length > 0 && <AtalhoConvidar servidores={proprios} amigoId={amigoId} acoes={acoes} esperaAte={bloqueios.geracao} />}
      {falha && <button type="button" className="botao-conta" onClick={() => atualizar((n) => n + 1)}>Recarregar convites</button>}
      {convites.length > 0 && (
        <ul className="dm-convites__lista" aria-label="Convites recebidos nesta conversa">
          {convites.map((c) => {
            const servidor = servidores.find((s) => s.id === c.serverId);
            return (
              <li key={c.id} className="dm-convites__cartao">
                <div>
                  <strong>{c.serverName}</strong>
                  <p>{c.joined ? "Você faz parte deste servidor." : `Convite · Vence em ${data.format(new Date(c.expiresAt))}`}</p>
                </div>
                {c.joined ? (
                  <button type="button" className="botao-conta" onClick={() => {
                    if (servidor) abrirServidor(servidor);
                    else acoes.carregarServidores();
                  }}>{servidor ? "Abrir servidor" : "Carregar servidor"}</button>
                ) : (
                  <button type="button" className="botao-conta botao-conta--principal" disabled={enviando !== null || !!espera}
                    onClick={() => aceitar(c)}>{enviando === c.id ? "Entrando…" : espera ?? "Entrar no servidor"}</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {aviso && <p role={aviso.erro ? "alert" : "status"}>{aviso.texto}</p>}
    </section>
  );
}

function AtalhoConvidar({ servidores, amigoId, acoes, esperaAte }: {
  servidores: Servidor[];
  amigoId: string;
  acoes: AcoesConvitesDaDm;
  esperaAte: number | null;
}) {
  const [selecionado, setSelecionado] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  const espera = useEspera(esperaAte);
  const servidor = servidores.find((s) => s.id === selecionado);
  return (
    <details className="dm-convites__atalho">
      <summary>Convidar para servidor</summary>
      <form className="dm-convites__escolher" onSubmit={async (e) => {
        e.preventDefault();
        if (!servidor || enviando || espera) return;
        setEnviando(true);
        setAviso(null);
        try {
          const r = await acoes.convidarAmigo(servidor.id, amigoId);
          if (r.tipo === "criado") setAviso({ erro: false, texto: `Convite para ${servidor.name} enviado.` });
          else if (r.tipo === "incerto") setAviso({ erro: true, texto: "Envio sem confirmação. Confira os convites ativos do servidor." });
          else if (r.tipo === "nao-encontrado") setAviso({ erro: true, texto: "A pessoa pode já participar ou ter um convite ativo." });
          else if (r.tipo !== "limite") setAviso({ erro: true, texto: "Não foi possível enviar o convite." });
        } finally {
          setEnviando(false);
        }
      }}>
        <label htmlFor="servidor-convite-dm">Servidor</label>
        <select id="servidor-convite-dm" value={selecionado} disabled={enviando} onChange={(e) => setSelecionado(e.currentTarget.value)}>
          <option value="">Escolha um servidor</option>
          {servidores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button type="submit" className="botao-conta" disabled={!servidor || enviando || !!espera}>
          {enviando ? "Enviando…" : espera ?? "Enviar convite"}
        </button>
      </form>
      {aviso && <p role={aviso.erro ? "alert" : "status"}>{aviso.texto}</p>}
    </details>
  );
}
