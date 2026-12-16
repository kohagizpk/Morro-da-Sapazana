import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CircleAlert, Eye, EyeOff, Info, LockKeyhole, User } from "lucide-react";
import { validarNome, validarSenhaCadastro, validarSenhaLogin } from "../validacao";

export type Modo = "login" | "cadastro";

// Tudo o que muda entre as duas telas fica nesta tabela; o formulário é um só.
export const TELAS = {
  login: {
    titulo: "De volta ao Morro",
    subtitulo: "Entre para conversar com a sua galera.",
    botao: "Entrar",
    autocompleteSenha: "current-password",
    placeholderSenha: "Sua senha",
    validarSenha: validarSenhaLogin,
    dicaNome: null,
    dicaSenha: null,
    aviso: "Campos preenchidos. A conexão com o servidor ainda não está ativa.",
    pergunta: "Ainda não tem uma conta?",
    trocar: "Criar conta",
  },
  cadastro: {
    titulo: "Crie sua conta",
    subtitulo: "Escolha como vão te chamar por aqui.",
    botao: "Criar conta",
    autocompleteSenha: "new-password",
    placeholderSenha: "Crie uma senha",
    validarSenha: validarSenhaCadastro,
    dicaNome: "3 a 32 letras sem acento, números ou _.",
    dicaSenha: "15 a 128 caracteres.",
    aviso: "Campos válidos. A conta ainda não foi criada.",
    pergunta: "Já tem uma conta?",
    trocar: "Entrar",
  },
} as const;

interface Erros {
  nome: string | null;
  senha: string | null;
}

const SEM_ERROS: Erros = { nome: null, senha: null };

interface Props {
  modo: Modo;
  // Botão "Criar conta" / "Entrar" de baixo: troca de tela sem enviar nada.
  aoTrocarModo: () => void;
  // Ao chegar por uma troca de tela, o cursor vai direto para o nome.
  focarAoAbrir: boolean;
}

// Formulário de login e de cadastro (1.1c.2 e 1.1c.3). Ainda NÃO fala com o
// servidor (isso vem na 1.1c.4): ao enviar, só confere os campos. Nada é
// enviado, registrado ou salvo, e os campos não têm "name", então nem um
// envio nativo levaria os valores para a URL.
// Quem usa passa key={modo}: trocar de tela cria um formulário novo, com
// campos, erros e avisos limpos e a senha oculta. Trocar só o tema mantém tudo.
export default function FormularioCredenciais({ modo, aoTrocarModo, focarAoAbrir }: Props) {
  const tela = TELAS[modo];

  const id = useId();
  const idNome = `${id}-nome`;
  const idSenha = `${id}-senha`;
  const idDicaNome = `${id}-dica-nome`;
  const idDicaSenha = `${id}-dica-senha`;
  const idErroNome = `${id}-erro-nome`;
  const idErroSenha = `${id}-erro-senha`;

  const campoNome = useRef<HTMLInputElement>(null);
  const campoSenha = useRef<HTMLInputElement>(null);

  const [nome, setNome] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erros, setErros] = useState<Erros>(SEM_ERROS);
  const [camposProntos, setCamposProntos] = useState(false);

  useEffect(() => {
    if (focarAoAbrir) campoNome.current?.focus();
  }, [focarAoAbrir]);

  // Um único ponto de envio: clique no botão roxo ou Enter dentro de um campo.
  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const novosErros: Erros = { nome: validarNome(nome), senha: tela.validarSenha(senha) };
    setErros(novosErros);

    if (novosErros.nome || novosErros.senha) {
      setCamposProntos(false);
      (novosErros.nome ? campoNome : campoSenha).current?.focus();
      return;
    }

    setMostrarSenha(false);
    setCamposProntos(true);
  }

  // Ao editar, o aviso some. Um erro já mostrado é reavaliado: some quando o
  // valor fica certo.
  function editarNome(valor: string) {
    setNome(valor);
    setCamposProntos(false);
    if (erros.nome) setErros((atual) => ({ ...atual, nome: validarNome(valor) }));
  }

  function editarSenha(valor: string) {
    setSenha(valor);
    setCamposProntos(false);
    if (erros.senha) setErros((atual) => ({ ...atual, senha: tela.validarSenha(valor) }));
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
            aria-describedby={descricao(tela.dicaNome && idDicaNome, erros.nome && idErroNome)}
          />
        </div>
        {tela.dicaNome && <Dica id={idDicaNome} texto={tela.dicaNome} />}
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
            placeholder={tela.placeholderSenha}
            autoComplete={tela.autocompleteSenha}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            aria-invalid={erros.senha ? true : undefined}
            aria-describedby={descricao(tela.dicaSenha && idDicaSenha, erros.senha && idErroSenha)}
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
        {tela.dicaSenha && <Dica id={idDicaSenha} texto={tela.dicaSenha} />}
        {erros.senha && <MensagemErro id={idErroSenha} texto={erros.senha} />}
      </div>

      <button type="submit" className="botao-principal">
        {tela.botao}
        <ArrowRight aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
      </button>

      {/* Fica sempre na página (vazia) para o leitor de tela anunciar a mudança. */}
      <p role="status" className="formulario__status">
        {camposProntos && (
          <>
            <Info aria-hidden="true" focusable="false" size={15} strokeWidth={2} />
            {tela.aviso}
          </>
        )}
      </p>

      <p className="troca">
        {tela.pergunta}{" "}
        {/* type="button": trocar de tela nunca envia o formulário. */}
        <button type="button" className="troca__botao" onClick={aoTrocarModo}>
          {tela.trocar}
        </button>
      </p>
    </form>
  );
}

// Junta os ids da dica e do erro para o aria-describedby (ou nada).
function descricao(...ids: (string | null | false)[]): string | undefined {
  const lista = ids.filter(Boolean).join(" ");
  return lista || undefined;
}

function Dica({ id, texto }: { id: string; texto: string }) {
  return (
    <p id={id} className="campo__dica">
      {texto}
    </p>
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
