// Lista de membros na lateral direita do servidor aberto. Clicar na pessoa abre
// o cartão de perfil dela. Quem está falando na chamada ganha a borda roxa.
import { menuDaPessoa, type AbrirPessoa } from "./CartaoPerfil";
import { useEffect, useState } from "react";
import { urlDaImagem, type PessoaAmizade, type Servidor } from "../api";
import { inicialDoNome } from "../mensagens";
import type { GerenciadorSessao } from "../sessao";
import Foto from "./Foto";

export type AcoesMembrosServidor = Pick<GerenciadorSessao, "listarMembros">;

export default function ListaMembros({ servidor, acoes, idConta, falando, atualizar, aoAbrir }: {
  servidor: Servidor;
  acoes: AcoesMembrosServidor;
  idConta: string;
  falando: ReadonlySet<string>;
  // Muda quando o servidor avisa que algo mudou (entrada de gente, canais).
  atualizar: unknown;
  aoAbrir: AbrirPessoa;
}) {
  const [lido, setLido] = useState<{ serverId: string; membros: PessoaAmizade[] } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: "atualizar" só pede uma nova leitura.
  useEffect(() => {
    const controle = new AbortController();
    void acoes.listarMembros(servidor.id, controle.signal).then((resultado) => {
      if (resultado?.ok) setLido({ serverId: servidor.id, membros: resultado.membros });
    });
    return () => controle.abort();
  }, [acoes, servidor.id, atualizar]);

  const membros = lido?.serverId === servidor.id ? lido.membros : null;
  return (
    <aside className="membros" aria-label="Membros do servidor">
      <h2 className="membros__titulo">Membros{membros ? ` — ${membros.length}` : ""}</h2>
      {membros === null ? (
        <p role="status" className="membros__vazio">Carregando…</p>
      ) : (
        <ul className="membros__lista">
          {membros.map((pessoa) => (
            <li key={pessoa.id}>
              <button
                type="button"
                className="membros__item"
                title={`@${pessoa.username}`}
                aria-haspopup="dialog"
                onClick={(evento) => aoAbrir(pessoa, evento.currentTarget)}
                onContextMenu={menuDaPessoa(aoAbrir, pessoa)}
              >
                <Foto
                  url={urlDaImagem({ tipo: "avatar", id: pessoa.id })}
                  className={`membros__avatar${falando.has(pessoa.id) ? " membros__avatar--falando" : ""}`}
                  fallback={
                    <span className={`membros__avatar${falando.has(pessoa.id) ? " membros__avatar--falando" : ""}`} aria-hidden="true">
                      {inicialDoNome(pessoa.username)}
                    </span>
                  }
                />
                <span className="membros__nome">
                  {pessoa.displayName}
                  {pessoa.id === idConta && " (você)"}
                </span>
                {falando.has(pessoa.id) && <span className="sr-only">falando agora</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
