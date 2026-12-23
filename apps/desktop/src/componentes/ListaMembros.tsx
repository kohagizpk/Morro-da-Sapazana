// Lista de membros na lateral direita do servidor aberto. Clicar na pessoa abre
// o cartão de perfil dela. Quem está falando na chamada ganha a borda roxa.
import { BolinhaStatus, porStatus } from "./Amigos";
import { menuDaPessoa, type AbrirPessoa } from "./CartaoPerfil";
import { Crown, ShieldCheck } from "lucide-react";
import IconesDeEstado from "./IconesDeEstado";
import { Fragment, useEffect, useState } from "react";
import { urlDaImagem, type Membro, type Moderacao, type Servidor } from "../api";
import { papelNo } from "../moderacao";
import { inicialDoNome } from "../mensagens";
import type { GerenciadorSessao } from "../sessao";
import Foto from "./Foto";

export type AcoesMembrosServidor = Pick<GerenciadorSessao, "listarMembros">;

export default function ListaMembros({ servidor, acoes, falando, atualizar, meuEstado, aoAbrir, moderacao }: {
  moderacao: Moderacao | null;
  servidor: Servidor;
  acoes: AcoesMembrosServidor;
  falando: ReadonlySet<string>;
  // Muda quando o servidor avisa que algo mudou (entrada de gente, canais).
  atualizar: unknown;
  // Muda quando a minha conexão ou o meu status mudam: a minha bolinha acompanha na hora.
  meuEstado: string;
  aoAbrir: AbrirPessoa;
}) {
  const [lido, setLido] = useState<{ serverId: string; membros: Membro[] } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: "atualizar" e "meuEstado" só pedem uma nova leitura.
  useEffect(() => {
    const controle = new AbortController();
    const ler = () =>
      void acoes.listarMembros(servidor.id, controle.signal).then((resultado) => {
        if (resultado?.ok) setLido({ serverId: servidor.id, membros: resultado.membros });
      });
    ler();
    // shortcut: o status dos outros pode atrasar até 30 s; se incomodar, criar um aviso em tempo real.
    const relogio = setInterval(ler, 30_000);
    return () => {
      clearInterval(relogio);
      controle.abort();
    };
  }, [acoes, servidor.id, atualizar, meuEstado]);

  const membros = lido?.serverId === servidor.id ? lido.membros : null;
  const grupos = porStatus(membros ?? [], (pessoa) => pessoa.presence);
  return (
    <aside className="membros" aria-label="Membros do servidor">
      <h2 className="membros__titulo">Membros{membros ? ` — ${membros.length}` : ""}</h2>
      {membros === null ? (
        <p role="status" className="membros__vazio">Carregando…</p>
      ) : (
        <ul className="membros__lista">
          {grupos.itens.map((pessoa, indice) => (
            <Fragment key={pessoa.id}>
            {grupos.titulo(indice)}
            <li data-offline={pessoa.presence ? undefined : ""}>
              <button
                type="button"
                className="membros__item"
                title={`@${pessoa.username}`}
                aria-haspopup="dialog"
                onClick={(evento) => aoAbrir(pessoa, evento.currentTarget)}
                onContextMenu={menuDaPessoa(aoAbrir, pessoa)}
              >
                <span className="avatar-status">
                  <Foto
                    url={urlDaImagem({ tipo: "avatar", id: pessoa.id })}
                    className={`membros__avatar${falando.has(pessoa.id) ? " membros__avatar--falando" : ""}`}
                    fallback={
                      <span className={`membros__avatar${falando.has(pessoa.id) ? " membros__avatar--falando" : ""}`} aria-hidden="true">
                        {inicialDoNome(pessoa.username)}
                      </span>
                    }
                  />
                  <BolinhaStatus estado={pessoa.presence} disponivel rotulo />
                </span>
                <span className="membros__nome">
                  {pessoa.displayName}
                </span>
                {papelNo(moderacao, pessoa.id) === 2 && <Crown className="membros__selo" aria-label="Dono do servidor" size={14} />}
                {papelNo(moderacao, pessoa.id) === 1 && <ShieldCheck className="membros__selo" aria-label="Admin" size={14} />}
                <span className="membros__selo">
                  <IconesDeEstado mudo={false} surdo={false} mudoServidor={moderacao?.muted.has(pessoa.id) ?? false} surdoServidor={moderacao?.deafened.has(pessoa.id) ?? false} />
                </span>
                {falando.has(pessoa.id) && <span className="sr-only">falando agora</span>}
              </button>
            </li>
            </Fragment>
          ))}
        </ul>
      )}
    </aside>
  );
}
