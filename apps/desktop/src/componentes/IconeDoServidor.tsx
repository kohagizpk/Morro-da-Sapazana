// 1.6c · Ícone do servidor: a imagem do dono ou, sem ela, a inicial colorida.
// Só o dono troca ou tira o ícone; o servidor confere de novo.
import { useEffect, useRef } from "react";
import { urlDaImagem, type Servidor } from "../api";
import { mensagemDeFalhaDaImagem } from "../mensagens";
import { corDoServidor, inicialDoServidor } from "../servidores";
import type { GerenciadorSessao } from "../sessao";
import EditorImagem from "./EditorImagem";
import Foto from "./Foto";

export type AcoesIcone = Pick<GerenciadorSessao, "enviarImagem" | "removerImagem">;

export function IconeDoServidor({ servidor, versao, grande }: { servidor: Servidor; versao?: string; grande?: boolean }) {
  const classe = grande ? "servidores__inicial servidores__inicial--grande" : "servidores__inicial";
  return (
    <Foto
      url={urlDaImagem({ tipo: "icone", id: servidor.id }, versao)}
      className={`${classe} servidores__foto`}
      fallback={
        <span className={classe} style={{ backgroundColor: corDoServidor(servidor.id) }} aria-hidden="true">
          {inicialDoServidor(servidor.name)}
        </span>
      }
    />
  );
}

// Janela com o editor do ícone, aberta pelo menu do botão direito na faixa.
export function JanelaDoIcone({
  servidor,
  acoes,
  aoMudarVersao,
  aoAnunciar,
  fechar,
}: {
  servidor: Servidor;
  acoes: AcoesIcone;
  aoMudarVersao: (versao: string) => void;
  aoAnunciar: (aviso: string) => void;
  fechar: () => void;
}) {
  const caixa = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialogo = caixa.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);

  async function salvar(imagem: Blob): Promise<string | null> {
    const resultado = await acoes.enviarImagem({ tipo: "icone", serverId: servidor.id }, imagem);
    if (resultado === null) return null; // a sessão acabou: a tela de login assume
    if (!resultado.ok) return mensagemDeFalhaDaImagem(resultado.falha);
    aoMudarVersao(resultado.version);
    aoAnunciar("Ícone do servidor salvo.");
    fechar();
    return null;
  }

  return (
    <dialog ref={caixa} className="convites" aria-label={`Ícone de ${servidor.name}`} onCancel={(evento) => { evento.preventDefault(); fechar(); }}>
      <EditorImagem tipo="icone" titulo={`Ícone de ${servidor.name}`} aoSalvar={salvar} aoCancelar={fechar} />
    </dialog>
  );
}

// Tira o ícone. Devolve o aviso para a pessoa (sucesso ou falha), ou null se a sessão acabou.
export async function removerIcone(servidor: Servidor, acoes: AcoesIcone, aoMudarVersao: (versao: string) => void): Promise<string | null> {
  const resultado = await acoes.removerImagem({ tipo: "icone", serverId: servidor.id });
  if (resultado === null) return null;
  if (!resultado.ok) return mensagemDeFalhaDaImagem(resultado.falha);
  // Endereço novo só para escapar do cache; o servidor responde 404 e volta a inicial.
  aoMudarVersao(crypto.randomUUID());
  return "Ícone do servidor removido.";
}
