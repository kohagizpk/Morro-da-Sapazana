// 1.6c · Ícone do servidor: a imagem do dono ou, sem ela, a inicial colorida.
// Só o dono troca ou tira o ícone; o servidor confere de novo.
import { useState } from "react";
import { CircleAlert, ImagePlus, Trash2 } from "lucide-react";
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

export function ControlesDoIcone({
  servidor,
  acoes,
  aoMudarVersao,
  aoAnunciar,
}: {
  servidor: Servidor;
  acoes: AcoesIcone;
  aoMudarVersao: (versao: string) => void;
  aoAnunciar: (aviso: string) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const alvo = { tipo: "icone", serverId: servidor.id } as const;

  async function salvar(imagem: Blob): Promise<string | null> {
    const resultado = await acoes.enviarImagem(alvo, imagem);
    if (resultado === null) return null; // a sessão acabou: a tela de login assume
    if (!resultado.ok) return mensagemDeFalhaDaImagem(resultado.falha);
    aoMudarVersao(resultado.version);
    setEditando(false);
    aoAnunciar("Ícone do servidor salvo.");
    return null;
  }

  async function remover() {
    setFalha(null);
    const resultado = await acoes.removerImagem(alvo);
    if (resultado === null) return;
    if (!resultado.ok) {
      setFalha(mensagemDeFalhaDaImagem(resultado.falha));
      return;
    }
    // Endereço novo só para escapar do cache; o servidor responde 404 e volta a inicial.
    aoMudarVersao(crypto.randomUUID());
    aoAnunciar("Ícone do servidor removido.");
  }

  if (editando) {
    return <EditorImagem tipo="icone" titulo="Ícone do servidor" aoSalvar={salvar} aoCancelar={() => setEditando(false)} />;
  }
  return (
    <div className="conta__imagens-grupo">
      <button type="button" className="botao-conta" onClick={() => setEditando(true)}>
        <ImagePlus aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
        Alterar ícone
      </button>
      <button type="button" className="botao-conta" onClick={() => void remover()}>
        <Trash2 aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
        Remover ícone
      </button>
      <p role="alert" className="painel-sessao__alerta">
        {falha !== null && (
          <>
            <CircleAlert aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            {falha}
          </>
        )}
      </p>
    </div>
  );
}
