import { useId, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CircleAlert, Eye, EyeOff, Info, LockKeyhole, User } from "lucide-react";
import { validarNome, validarSenha } from "../validacaoLogin";

interface Erros {
  nome: string | null;
  senha: string | null;
}

const SEM_ERROS: Erros = { nome: null, senha: null };

// Formulário de login da 1.1c.2. Ainda NÃO fala com o servidor (isso vem na
// 1.1c.4): ao enviar, só confere os campos. Nada é enviado, registrado ou
// salvo, e os campos não têm "name", então nem um envio nativo levaria os
// valores para a URL.
export default function FormularioLogin() {
  const id = useId();
  const idNome = `${id}-nome`;
  const idSenha = `${id}-senha`;
  const idErroNome = `${id}-erro-nome`;
  const idErroSenha = `${id}-erro-senha`;

  const campoNome = useRef<HTMLInputElement>(null);
  const campoSenha = useRef<HTMLInputElement>(null);

  const [nome, setNome] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erros, setErros] = useState<Erros>(SEM_ERROS);
  const [camposProntos, setCamposProntos] = useState(false);

  // Um único ponto de envio: clique em Entrar ou Enter dentro de um campo.
  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const novosErros: Erros = { nome: validarNome(nome), senha: validarSenha(senha) };
    setErros(novosErros);

    if (novosErros.nome || novosErros.senha) {
      setCamposProntos(false);
      (novosErros.nome ? campoNome : campoSenha).current?.focus();
      return;
    }

    setMostrarSenha(false);
    setCamposProntos(true);
  }

  // Ao editar, o aviso de "campos preenchidos" some. Um erro já mostrado é
  // reavaliado: some quando o valor fica certo.
  function editarNome(valor: string) {
    setNome(valor);
    setCamposProntos(false);
    if (erros.nome) setErros((atual) => ({ ...atual, nome: validarNome(valor) }));
  }

  function editarSenha(valor: string) {
    setSenha(valor);
    setCamposProntos(false);
    if (erros.senha) setErros((atual) => ({ ...atual, senha: validarSenha(valor) }));
  }

  return (
    // noValidate: as mensagens são nossas, sem os balões nativos duplicados.
    <form className="formulario" noValidate onSubmit={enviar}>
      <div className="campo">
        <label className="campo__rotulo" htmlFor={idNome}>
          Nome de usuário
        </label>
        <div className="campo__caixa">
          <User className="campo__icone" aria-hidden="true" focusable="false" size={18} strokeWidth={1.75} />
          <input
            ref={campoNome}
            id={idNome}
            className="campo__entrada"
            type="text"
            value={nome}
            onChange={(evento) => editarNome(evento.target.value)}
            placeholder="seu_usuario"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            aria-invalid={erros.nome ? true : undefined}
            aria-describedby={erros.nome ? idErroNome : undefined}
          />
        </div>
        {erros.nome && <MensagemErro id={idErroNome} texto={erros.nome} />}
      </div>

      <div className="campo">
        <label className="campo__rotulo" htmlFor={idSenha}>
          Senha
        </label>
        <div className="campo__caixa campo__caixa--com-botao">
          <LockKeyhole className="campo__icone" aria-hidden="true" focusable="false" size={18} strokeWidth={1.75} />
          <input
            ref={campoSenha}
            id={idSenha}
            className="campo__entrada"
            type={mostrarSenha ? "text" : "password"}
            value={senha}
            onChange={(evento) => editarSenha(evento.target.value)}
            placeholder="Sua senha"
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            aria-invalid={erros.senha ? true : undefined}
            aria-describedby={erros.senha ? idErroSenha : undefined}
          />
          {/* type="button": o olho nunca envia o formulário. */}
          <button
            type="button"
            className="campo__olho"
            aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
            aria-controls={idSenha}
            onClick={() => setMostrarSenha((atual) => !atual)}
          >
            {mostrarSenha ? (
              <EyeOff aria-hidden="true" focusable="false" size={19} strokeWidth={1.75} />
            ) : (
              <Eye aria-hidden="true" focusable="false" size={19} strokeWidth={1.75} />
            )}
          </button>
        </div>
        {erros.senha && <MensagemErro id={idErroSenha} texto={erros.senha} />}
      </div>

      <button type="submit" className="botao-principal">
        Entrar
        <ArrowRight aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
      </button>

      {/* Fica sempre na página (vazia) para o leitor de tela anunciar a mudança. */}
      <p role="status" className="formulario__status">
        {camposProntos && (
          <>
            <Info aria-hidden="true" focusable="false" size={15} strokeWidth={2} />
            Campos preenchidos. A conexão com o servidor ainda não está ativa.
          </>
        )}
      </p>
    </form>
  );
}

// Erro junto ao campo: ícone + texto, para não depender só da cor.
function MensagemErro({ id, texto }: { id: string; texto: string }) {
  return (
    <p id={id} className="campo__erro">
      <CircleAlert aria-hidden="true" focusable="false" size={15} strokeWidth={2} />
      {texto}
    </p>
  );
}
