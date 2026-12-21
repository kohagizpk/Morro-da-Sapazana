import { useEffect, useRef, useState, type ReactNode } from "react";
import { Ban, UserMinus } from "lucide-react";
import type { PessoaAmizade } from "../api";
import MenuContexto, { posicaoDoMenu, type PosicaoMenu } from "./MenuContexto";
import { useItemSilenciar } from "./Silenciar";
import type { GerenciadorSessao } from "../sessao";

export type AcoesContatos = Pick<GerenciadorSessao, "alterarContato" | "listarBloqueados">;

// Como no Discord: o botão direito na pessoa (ou a tecla de menu) abre Remover
// amigo e Bloquear; a confirmação aparece na própria linha.
export function AcoesDaPessoa({ id, nome, amigo, contatos, aoConcluir, children }: {
  id: string;
  nome: string;
  amigo: boolean;
  contatos: AcoesContatos;
  aoConcluir: () => void;
  // A pessoa (ou o botão que abre a conversa): é onde o botão direito funciona.
  children: ReactNode;
}) {
  const itemSilenciar = useItemSilenciar();
  const [menu, setMenu] = useState<PosicaoMenu | null>(null);
  const [acao, setAcao] = useState<"remove" | "block" | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const confirmarRef = useRef<HTMLButtonElement>(null);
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
  function escolher(nova: "remove" | "block") {
    setFalhou(false);
    setAcao(nova);
    requestAnimationFrame(() => confirmarRef.current?.focus());
  }
  function fecharMenu(devolverFoco = true) {
    const origem = menu?.origem;
    setMenu(null);
    if (devolverFoco) requestAnimationFrame(() => (origem?.querySelector<HTMLElement>("button") ?? origem)?.focus());
  }

  return (
    <>
      {/* Sem botão próprio (pedidos pendentes), a pessoa recebe o foco para a tecla de menu funcionar. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: botão direito abre o menu; o teclado usa a tecla de menu com o foco aqui. */}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: o aria-label dá nome ao alvo sem botão próprio. */}
      <div className="amigos__alvo" tabIndex={amigo ? undefined : 0} aria-label={amigo ? undefined : `@${nome}, botão direito para opções`}
        onContextMenu={(evento) => { evento.preventDefault(); setMenu(posicaoDoMenu(evento)); }}>
        {children}
      </div>
      {menu && (
        <MenuContexto
          rotulo={`Opções de @${nome}`}
          x={menu.x}
          y={menu.y}
          fechar={fecharMenu}
          itens={[
            ...(amigo ? [itemSilenciar(id, "conversa"), { rotulo: "Remover amigo", icone: <UserMinus aria-hidden="true" focusable="false" size={16} />, agir: () => escolher("remove") }] : []),
            { rotulo: "Bloquear", icone: <Ban aria-hidden="true" focusable="false" size={16} />, agir: () => escolher("block"), perigo: true },
          ]}
        />
      )}
      {acao && (
        <div className="amigos__acoes amigos__confirmar">
          <p>{acao === "remove" ? "Remover amizade?" : `Bloquear @${nome}?`}
            {amigo && " O histórico da DM será apagado para os dois."}
            {acao === "block" && " Vocês não poderão enviar novas solicitações enquanto houver bloqueio."}
          </p>
          <button ref={confirmarRef} type="button" className="botao-conta" disabled={enviando} onClick={confirmar}>Confirmar</button>
          <button type="button" className="botao-conta" disabled={enviando} onClick={() => { setAcao(null); setFalhou(false); }}>Cancelar</button>
          {falhou && <p role="alert">Não foi possível confirmar. Confira a lista e tente novamente.</p>}
        </div>
      )}
    </>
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
