// Troca de senha em Minha conta. Os outros aparelhos precisam entrar de novo.
import { useState, type FormEvent } from "react";
import { problemaNaSenhaDeCadastro } from "@sapazana/shared";

export default function TrocarSenha({ usuario, aoTrocar }: { usuario: string; aoTrocar: (atual: string, nova: string) => Promise<string> }) {
  const [aberto, abrir] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState("");

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const formulario = evento.currentTarget;
    const dados = new FormData(formulario);
    const [atual, nova, repetida] = ["atual", "nova", "repetida"].map((campo) => String(dados.get(campo) ?? ""));
    if (atual === "") return setAviso("Informe a senha atual.");
    if (problemaNaSenhaDeCadastro(nova) !== null) return setAviso("A senha nova deve ter de 8 a 128 caracteres.");
    if (nova !== repetida) return setAviso("As senhas novas não são iguais.");
    setEnviando(true);
    setAviso("");
    const problema = await aoTrocar(atual, nova);
    setEnviando(false);
    if (problema !== "") return setAviso(problema);
    formulario.reset();
    abrir(false);
    setAviso("Senha trocada. Seus outros aparelhos vão precisar entrar de novo.");
  }

  return (
    <div className="privacidade">
      {aberto ? (
        <form className="trocar-senha" onSubmit={enviar} noValidate>
          <h2>Trocar senha</h2>
          <input type="text" name="usuario" autoComplete="username" value={usuario} readOnly hidden />
          <label>Senha atual<input name="atual" type="password" autoComplete="current-password" disabled={enviando} /></label>
          <label>Senha nova<input name="nova" type="password" autoComplete="new-password" disabled={enviando} /></label>
          <label>Repita a senha nova<input name="repetida" type="password" autoComplete="new-password" disabled={enviando} /></label>
          <div className="servidores__acoes">
            <button type="submit" className="botao-conta botao-conta--principal" disabled={enviando}>{enviando ? "Salvando…" : "Trocar senha"}</button>
            <button type="button" className="botao-conta" disabled={enviando} onClick={() => { abrir(false); setAviso(""); }}>Cancelar</button>
          </div>
        </form>
      ) : (
        <button type="button" className="troca__botao" onClick={() => { abrir(true); setAviso(""); }}>Trocar senha</button>
      )}
      <p role="alert">{aviso}</p>
    </div>
  );
}
