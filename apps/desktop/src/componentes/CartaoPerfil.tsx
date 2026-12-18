// Cartão de perfil, como no Discord: banner, foto, nome, @ e bio da pessoa,
// com "Conversar" (mensagem privada) quando vocês são amigos.
import { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { urlDaImagem, type PessoaAmizade } from "../api";
import { inicialDoNome } from "../mensagens";
import type { GerenciadorSessao } from "../sessao";
import Foto from "./Foto";

export type AcoesPerfil = Pick<GerenciadorSessao, "lerPerfilDe">;

export default function CartaoPerfil({ pessoa, voce, amigo, acoes, aoConversar, fechar }: {
  pessoa: PessoaAmizade;
  voce: boolean;
  amigo: boolean;
  acoes: AcoesPerfil;
  aoConversar: () => void;
  fechar: () => void;
}) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [bio, setBio] = useState<string | null | "falha">(null);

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
            <p>{bio}</p>
          )}
        </div>
        {!voce && amigo && (
          <button type="button" className="botao-conta botao-conta--principal cartao-perfil__conversar" onClick={aoConversar}>
            <MessageCircle aria-hidden="true" focusable="false" size={16} />
            Conversar
          </button>
        )}
        {!voce && !amigo && (
          <p className="cartao-perfil__vazio">Para trocar mensagens privadas, vocês precisam ser amigos. Envie um pedido em Amigos.</p>
        )}
      </div>
    </dialog>
  );
}
