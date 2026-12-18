import { useEffect, useState } from "react";
import type { PessoaAmizade } from "../api";
import type { GerenciadorSessao } from "../sessao";

export type AcoesContatos = Pick<GerenciadorSessao, "alterarContato" | "listarBloqueados">;

export function AcoesDaPessoa({ id, nome, amigo, contatos, aoConcluir }: {
  id: string;
  nome: string;
  amigo: boolean;
  contatos: AcoesContatos;
  aoConcluir: () => void;
}) {
  const [acao, setAcao] = useState<"remove" | "block" | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  async function confirmar() {
    if (!acao || enviando) return;
    setEnviando(true);
    const resposta = await contatos.alterarContato(id, acao);
    setEnviando(false);
    setFalhou(!resposta?.ok);
    if (resposta?.ok) {
      setAcao(null);
      aoConcluir();
    }
  }

  return (
    <details className="amigos__opcoes">
      <summary aria-label={`Opções de @${nome}`}>Opções</summary>
      {acao ? (
        <div className="amigos__acoes">
          <p>{acao === "remove" ? "Remover amizade?" : `Bloquear @${nome}?`}
            {amigo && " O histórico da DM será apagado para os dois."}
            {acao === "block" && " Vocês não poderão enviar novas solicitações enquanto houver bloqueio."}
          </p>
          <button type="button" className="botao-conta" disabled={enviando} onClick={confirmar}>Confirmar</button>
          <button type="button" className="botao-conta" disabled={enviando} onClick={() => { setAcao(null); setFalhou(false); }}>Cancelar</button>
          {falhou && <p role="alert">Não foi possível confirmar. Confira a lista e tente novamente.</p>}
        </div>
      ) : (
        <div className="amigos__acoes">
          {amigo && <button type="button" className="botao-conta" onClick={() => setAcao("remove")}>Remover amigo</button>}
          <button type="button" className="botao-conta" onClick={() => setAcao("block")}>Bloquear</button>
        </div>
      )}
    </details>
  );
}

export function ListaBloqueados({ contatos, revisaoExterna }: { contatos: AcoesContatos; revisaoExterna: number }) {
  const [aberta, setAberta] = useState(false);
  const [pessoas, setPessoas] = useState<PessoaAmizade[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [revisao, setRevisao] = useState(0);
  const [enviando, setEnviando] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: as revisões disparam nova leitura após alterações ou nova tentativa.
  useEffect(() => {
    if (!aberta) return;
    const controle = new AbortController();
    setPessoas(null);
    setFalhou(false);
    void contatos.listarBloqueados(controle.signal).then((r) => {
      if (controle.signal.aborted) return;
      if (r?.ok) setPessoas(r.pessoas);
      else setFalhou(true);
    });
    return () => controle.abort();
  }, [aberta, contatos, revisao, revisaoExterna]);

  async function desbloquear(id: string) {
    if (enviando) return;
    setEnviando(id);
    const r = await contatos.alterarContato(id, "unblock");
    setEnviando(null);
    if (r?.ok) setRevisao((n) => n + 1);
    else setFalhou(true);
  }

  return (
    <details onToggle={(e) => setAberta(e.currentTarget.open)}>
      <summary>Bloqueados</summary>
      {aberta && (falhou ? (
        <p role="alert">Não foi possível confirmar a lista.
          <button type="button" className="botao-conta" onClick={() => setRevisao((n) => n + 1)}>Tentar novamente</button>
        </p>
      ) : pessoas === null ? <p role="status">Carregando bloqueados…</p> : pessoas.length === 0 ? (
        <p>Nenhuma conta bloqueada.</p>
      ) : (
        <ul className="amigos__lista">{pessoas.map((pessoa) => (
          <li key={pessoa.id} className="amigos__linha">
            <span className="amigos__nome">{pessoa.displayName} (@{pessoa.username})</span>
            <button type="button" className="botao-conta" disabled={enviando !== null}
              onClick={() => desbloquear(pessoa.id)}>Desbloquear</button>
          </li>
        ))}</ul>
      ))}
    </details>
  );
}
