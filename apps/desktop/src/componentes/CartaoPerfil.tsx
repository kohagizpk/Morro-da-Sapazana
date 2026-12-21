// Cartão de perfil, como no Discord: banner, foto, nome, @ e bio da pessoa,
// com "Conversar" (mensagem privada) quando vocês são amigos e "Adicionar
// amigo" quando não são.
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Check, MessageCircle, UserPlus } from "lucide-react";
import { urlDaImagem, type PessoaAmizade } from "../api";
import { inicialDoNome } from "../mensagens";
import type { GerenciadorSessao } from "../sessao";
import { posicaoDoMenu, type ItemMenu } from "./MenuContexto";
import Foto from "./Foto";

export type AcoesPerfil = Pick<GerenciadorSessao, "lerPerfilDe">;

// Você e a pessoa: amigos, pedido seu esperando, pedido dela esperando ou nada.
export type RelacaoAmizade = "voce" | "amigo" | "enviada" | "recebida" | "nenhuma";

// Botão direito numa pessoa: posição do menu e itens a mais de quem chamou.
export interface MenuDaPessoa {
  x: number;
  y: number;
  extras?: ItemMenu[];
  // Servidor de onde a pessoa foi aberta (a chamada pode ser de outro que o aberto na tela).
  servidorId?: string;
}

// Clique: abre o cartão. Botão direito (com menu): abre o menu da pessoa.
export type AbrirPessoa = (pessoa: PessoaAmizade, gatilho: HTMLElement, menu?: MenuDaPessoa) => void;

// onContextMenu que abre o menu da pessoa no lugar do menu do navegador.
export function menuDaPessoa(abrir: AbrirPessoa, pessoa: PessoaAmizade, extras?: ItemMenu[]) {
  return (evento: MouseEvent<HTMLElement>) => {
    evento.preventDefault();
    const { origem, x, y } = posicaoDoMenu(evento);
    abrir(pessoa, origem, { x, y, extras });
  };
}

export default function CartaoPerfil({ pessoa, relacao, acoes, aoConversar, aoAdicionar, fechar }: {
  pessoa: PessoaAmizade;
  relacao: RelacaoAmizade;
  acoes: AcoesPerfil;
  aoConversar: () => void;
  // Envia o pedido (ou aceita o recebido); devolve o aviso para mostrar.
  aoAdicionar: () => Promise<string>;
  fechar: () => void;
}) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [bio, setBio] = useState<string | null | "falha">(null);
  const [aviso, setAviso] = useState("");
  const [enviando, setEnviando] = useState(false);
  async function adicionar() {
    setEnviando(true);
    setAviso(await aoAdicionar());
    setEnviando(false);
  }

  useEffect(() => {
    const dialogo = caixa.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);

  useEffect(() => {
    const controle = new AbortController();
    void acoes.lerPerfilDe(pessoa.id, controle.signal).then((resultado) => {
      if (controle.signal.aborted || resultado === null) return;
      setBio(resultado.ok ? resultado.perfil.bio : "falha");
    });
    return () => controle.abort();
  }, [acoes, pessoa.id]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc fecha o diálogo; o clique no fundo é só um atalho do mouse.
    <dialog
      ref={caixa}
      className="cartao-perfil"
      aria-labelledby="cartao-perfil-nome"
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
      // Clicar fora do cartão (no fundo escuro) fecha.
      onClick={(evento) => {
        if (evento.target === caixa.current) fechar();
      }}
    >
      <div className="cartao-perfil__banner">
        <Foto url={urlDaImagem({ tipo: "banner", id: pessoa.id })} className="cartao-perfil__banner-imagem" fallback={null} />
      </div>
      <Foto
        url={urlDaImagem({ tipo: "avatar", id: pessoa.id })}
        className="cartao-perfil__avatar"
        fallback={
          <span className="cartao-perfil__avatar" aria-hidden="true">
            {inicialDoNome(pessoa.username)}
          </span>
        }
      />
      <div className="cartao-perfil__corpo">
        <h2 id="cartao-perfil-nome" className="cartao-perfil__nome">
          {pessoa.displayName}
        </h2>
        <p className="cartao-perfil__arroba">@{pessoa.username}</p>
        <div className="cartao-perfil__bio">
          <h3>Sobre mim</h3>
          {bio === null ? (
            <p role="status">Carregando…</p>
          ) : bio === "falha" ? (
            <p role="status">Não foi possível carregar o perfil agora.</p>
          ) : bio === "" ? (
            <p className="cartao-perfil__vazio">Esta pessoa ainda não escreveu uma bio.</p>
          ) : (
            <p data-nao-traduzir>{bio}</p>
          )}
        </div>
        {relacao === "amigo" && (
          <button type="button" className="botao-conta botao-conta--principal cartao-perfil__conversar" onClick={aoConversar}>
            <MessageCircle aria-hidden="true" focusable="false" size={16} />
            Conversar
          </button>
        )}
        {(relacao === "nenhuma" || relacao === "recebida") && (
          <button type="button" className="botao-conta botao-conta--principal cartao-perfil__conversar" disabled={enviando} onClick={adicionar}>
            <UserPlus aria-hidden="true" focusable="false" size={16} />
            {relacao === "recebida" ? "Aceitar pedido de amizade" : "Adicionar amigo"}
          </button>
        )}
        {relacao === "enviada" && (
          <p className="cartao-perfil__vazio">
            <Check aria-hidden="true" focusable="false" size={14} /> Pedido de amizade enviado. Falta a pessoa aceitar.
          </p>
        )}
        <p role="status" className="cartao-perfil__vazio">{aviso}</p>
      </div>
    </dialog>
  );
}
