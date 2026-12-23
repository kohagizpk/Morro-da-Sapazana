// Marcações no chat: sugestões ao digitar "@" e destaque no texto.
import { Fragment, useEffect, useState, type KeyboardEvent, type RefObject } from "react";
import { MARCACAO } from "@sapazana/shared";
import type { PessoaAmizade } from "../api";
import { hrefDoLink, partirLinks } from "../links";

export type CarregarMarcaveis = () => Promise<PessoaAmizade[]>;

// Texto de uma mensagem: links clicáveis (nova aba; no app, o navegador) e marcações.
export function TextoComMarcacoes({ texto }: { texto: string }) {
  return partirLinks(texto).map((trecho, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: pedaços de um texto, na ordem.
    <Fragment key={i}>
      {i % 2 ? (
        <a className="link" href={hrefDoLink(trecho)} target="_blank" rel="noopener noreferrer">{trecho}</a>
      ) : (
        // split com um grupo: os índices ímpares são os nomes marcados.
        trecho.split(MARCACAO).map((parte, j) =>
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços de um texto, na ordem.
          <Fragment key={j}>{j % 2 ? <span className="marcacao">@{parte}</span> : parte}</Fragment>)
      )}
    </Fragment>
  ));
}

interface Sugestao {
  nome: string;
  descricao: string;
}

export function filtrarSugestoes(busca: string, pessoas: readonly PessoaAmizade[], grupos: boolean): Sugestao[] {
  const termo = busca.toLowerCase();
  return [
    ...pessoas
      .filter((p) => p.username.startsWith(termo) || p.displayName.toLowerCase().startsWith(termo))
      .map((p) => ({ nome: p.username, descricao: p.displayName })),
    ...(grupos
      ? [
          { nome: "here", descricao: "Avisa quem está conectado agora." },
          { nome: "everyone", descricao: "Avisa todos deste servidor." },
        ].filter((g) => g.nome.startsWith(termo))
      : []),
  ].slice(0, 10);
}

export function useSugestoes(campo: RefObject<HTMLTextAreaElement | null>, rascunho: string, mudar: (texto: string) => void, carregar: CarregarMarcaveis | undefined, grupos: boolean) {
  const [cursor, setCursor] = useState(0);
  const [pessoas, setPessoas] = useState<PessoaAmizade[]>([]);
  const [destaque, setDestaque] = useState(0);
  const [fechado, setFechado] = useState(false);
  const achado = carregar ? /(?:^|\s)@([A-Za-z0-9_]*)$/.exec(rascunho.slice(0, cursor)) : null;
  const busca = achado?.[1] ?? null;
  const ativa = busca !== null;

  // Relê os membros cada vez que um "@" começa.
  // biome-ignore lint/correctness/useExhaustiveDependencies: "carregar" muda a cada desenho.
  useEffect(() => {
    if (!ativa) return;
    let vale = true;
    void carregar?.().then((lista) => vale && setPessoas(lista));
    return () => {
      vale = false;
    };
  }, [ativa]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: busca nova volta ao topo e reabre.
  useEffect(() => {
    setDestaque(0);
    setFechado(false);
  }, [busca]);

  const lista = busca === null || fechado ? [] : filtrarSugestoes(busca, pessoas, grupos);

  function escolher(i: number) {
    const sugestao = lista[i];
    if (!sugestao || busca === null) return;
    const inicio = cursor - busca.length;
    const novo = `${rascunho.slice(0, inicio)}${sugestao.nome} `;
    mudar(novo + rascunho.slice(cursor));
    setCursor(novo.length);
    requestAnimationFrame(() => {
      campo.current?.focus();
      campo.current?.setSelectionRange(novo.length, novo.length);
    });
  }

  // true: a tecla era da lista e já foi tratada.
  function tecla(evento: KeyboardEvent): boolean {
    if (lista.length === 0) return false;
    const passo = { ArrowDown: 1, ArrowUp: -1 }[evento.key];
    if (passo !== undefined) setDestaque((destaque + passo + lista.length) % lista.length);
    else if (evento.key === "Enter" || evento.key === "Tab") escolher(destaque);
    else if (evento.key === "Escape") setFechado(true);
    else return false;
    evento.preventDefault();
    return true;
  }

  const painel = lista.length > 0 && (
    <div className="marcacoes" role="listbox" aria-label="Marcar alguém">
      {lista.map((s, i) => (
        // biome-ignore lint/a11y/useKeyWithClickEvents: o teclado é tratado pelo campo de texto.
        <div key={s.nome} role="option" tabIndex={-1} aria-selected={i === destaque} className="marcacoes__opcao"
          onMouseEnter={() => setDestaque(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => escolher(i)}>
          <strong data-nao-traduzir>@{s.nome}</strong>
          <span>{s.descricao}</span>
        </div>
      ))}
    </div>
  );
  return { painel, tecla, seguirCursor: (el: HTMLTextAreaElement) => setCursor(el.selectionStart) };
}
