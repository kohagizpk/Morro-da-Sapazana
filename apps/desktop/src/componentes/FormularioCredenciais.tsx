import Privacidade from "./Privacidade";
import { NOME_MAXIMO, NOME_MINIMO, SENHA_MAXIMO, SENHA_MINIMO } from "@sapazana/shared";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CircleAlert, CircleCheck, Eye, EyeOff, Info, LockKeyhole, User } from "lucide-react";
import { cadastrarConta, entrarNaConta, type SessaoDoLogin } from "../api";
import { mensagemDeFalha, NOME_INDISPONIVEL, type AvisoDeTela } from "../mensagens";
import { validarNome, validarSenhaCadastro, validarSenhaLogin } from "../validacao";

// Recalcula pelo prazo absoluto, inclusive depois de suspender o computador.
// Sem prazo ativo, não ficam temporizadores nem ouvintes em execução.
function useEspera(ate: number | null): number {
  const [relogio, setRelogio] = useState(() => ({ ate, agora: Date.now() }));
  const ativo = ate !== null && (relogio.ate !== ate || ate > relogio.agora);
  useEffect(() => {
    if (!ativo || ate === null) return;
    let timer: number;
    const atualizar = () => {
      window.clearTimeout(timer);
      const agora = Date.now();
      setRelogio({ ate, agora });
      if (ate > agora) timer = window.setTimeout(atualizar, Math.min(1000, ate - agora));
    };
    atualizar();
    window.addEventListener("focus", atualizar);
    document.addEventListener("visibilitychange", atualizar);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", atualizar);
      document.removeEventListener("visibilitychange", atualizar);
    };
  }, [ativo, ate]);
  return ativo && relogio.ate === ate ? Math.ceil((ate - relogio.agora) / 1000) : 0;
}

export type Modo = "login" | "cadastro";

// Tudo o que muda entre as duas telas fica nesta tabela; o formulário é um só.
export const TELAS = {
  login: {
    titulo: "De volta ao Morro",
    subtitulo: "Entre para conversar com a sua galera.",
    botao: "Entrar",
    botaoOcupado: "Entrando…",
    autocompleteSenha: "current-password",
    placeholderSenha: "Sua senha",
    validarSenha: validarSenhaLogin,
    dicaNome: null,
    dicaSenha: null,
    pergunta: "Ainda não tem uma conta?",
    trocar: "Criar conta",
  },
  cadastro: {
    titulo: "Crie sua conta",
    subtitulo: "Escolha como vão te chamar por aqui.",
    botao: "Criar conta",
    botaoOcupado: "Criando conta…",
    autocompleteSenha: "new-password",
    placeholderSenha: "Crie uma senha",
    validarSenha: validarSenhaCadastro,
    dicaNome: `${NOME_MINIMO} a ${NOME_MAXIMO} letras sem acento, números ou _.`,
    dicaSenha: `${SENHA_MINIMO} a ${SENHA_MAXIMO} caracteres.`,
    pergunta: "Já tem uma conta?",
    trocar: "Entrar",
  },
} as const;

interface Erros {
  nome: string | null;
  senha: string | null;
}

// "status" para progresso e informação, "sucesso" com o ícone de confirmação
// (ambos em role="status"); "alerta" para erros (role="alert").
export interface Aviso {
  tipo: AvisoDeTela["tipo"] | "sucesso";
  texto: string;
  manterAoEditar?: boolean;
}

const SEM_ERROS: Erros = { nome: null, senha: null };

interface Props {
  modo: Modo;
  // Botão "Criar conta" / "Entrar" de baixo: troca de tela sem enviar nada.
  aoTrocarModo: () => void;
  // Cadastro confirmado pelo servidor: o App abre o login com este nome.
  aoContaCriada: (username: string) => void;
  // Login aceito: a sessão (com o token) vai direto para o App, só na memória.
  aoEntrar: (sessao: SessaoDoLogin) => void;
  // Limite de tentativas (429) desta operação: o App guarda até quando vale.
  bloqueadoAte: number | null;
  aoLimitar: (segundos: number | null) => void;
  // Para onde vai o cursor ao abrir (null = lugar nenhum, na abertura do app).
  focoInicial: "nome" | "senha" | null;
  nomeInicial?: string;
  // "Conta criada…" (sucesso) ou o motivo do fim da sessão.
  avisoInicial?: Aviso;
}

// Formulário de login e de cadastro. Quem usa passa uma key nova a cada troca
// de tela: o formulário é recriado com campos, erros e avisos limpos e a senha
// oculta. Trocar só o tema mantém tudo. Os campos não têm "name", então nem um
// envio nativo levaria os valores para a URL.
export default function FormularioCredenciais({
  modo,
  aoTrocarModo,
  aoContaCriada,
  aoEntrar,
  bloqueadoAte,
  aoLimitar,
  focoInicial,
  nomeInicial = "",
  avisoInicial,
}: Props) {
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

  const espera = useEspera(bloqueadoAte);
  const bloqueado = espera > 0;
  const tempo = `${Math.floor(espera / 60)}:${String(espera % 60).padStart(2, "0")}`;
  const [nome, setNome] = useState(nomeInicial);
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erros, setErros] = useState<Erros>(SEM_ERROS);
  const [aviso, setAviso] = useState<Aviso | null>(avisoInicial ?? null);
  const [enviando, setEnviando] = useState(false);

  // A trava contra envio duplo é um ref: muda na hora, antes de a tela
  // redesenhar (dois cliques rápidos não geram duas requisições).
  const enviandoAgora = useRef(false);
  // Requisição em andamento: cancelada se o formulário sair da tela, para uma
  // resposta antiga nunca mexer na tela errada.
  const requisicao = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => requisicao.current?.abort();
  }, []);

  useEffect(() => {
    if (focoInicial === "nome") campoNome.current?.focus();
    if (focoInicial === "senha") campoSenha.current?.focus();
  }, [focoInicial]);

  // Um único ponto de envio: clique no botão roxo ou Enter dentro de um campo.
  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviandoAgora.current || (bloqueadoAte !== null && Date.now() < bloqueadoAte)) return;

    const novosErros: Erros = { nome: validarNome(nome), senha: tela.validarSenha(senha) };
    setErros(novosErros);
    if (novosErros.nome || novosErros.senha) {
      setAviso(null);
      (novosErros.nome ? campoNome : campoSenha).current?.focus();
      return;
    }

    setMostrarSenha(false);

    enviandoAgora.current = true;
    setEnviando(true);
    setAviso({ tipo: "status", texto: tela.botaoOcupado });

    const controlador = new AbortController();
    requisicao.current = controlador;
    // Só os espaços externos do nome saem. Sem mudar maiúsculas; a senha vai inteira.
    const credenciais = { username: nome.trim(), password: senha };

    try {
      const resultado =
        modo === "login"
          ? await entrarNaConta(credenciais, { sinal: controlador.signal })
          : await cadastrarConta(credenciais, { sinal: controlador.signal });

      // O formulário saiu da tela durante a espera: não mexe em nada.
      if (controlador.signal.aborted) return;

      if (resultado.ok) {
        if ("sessao" in resultado) {
          // A senha sai da memória do formulário; o App troca para a tela da
          // conta, que só mostra dados depois de o servidor confirmar a sessão.
          setSenha("");
          aoEntrar(resultado.sessao);
        } else {
          aoContaCriada(resultado.username);
        }
        return;
      }

      const { falha } = resultado;
      if (falha.tipo === "cancelado") return;
      if (falha.tipo === "credenciais") {
        setSenha("");
        setAviso({ tipo: "alerta", texto: mensagemDeFalha(modo, falha) });
        campoSenha.current?.focus();
        return;
      }
      if (falha.tipo === "nome-indisponivel") {
        setErros({ nome: NOME_INDISPONIVEL, senha: null });
        setAviso(null);
        campoNome.current?.focus();
        return;
      }
      if (falha.tipo === "limite" && falha.segundos !== null) {
        aoLimitar(falha.segundos);
        setAviso(null);
        return;
      }
      setAviso({
        tipo: "alerta",
        texto: mensagemDeFalha(modo, falha),
        manterAoEditar: falha.tipo === "limite",
      });
    } finally {
      // Os controles sempre voltam, em qualquer resultado.
      if (requisicao.current === controlador) requisicao.current = null;
      enviandoAgora.current = false;
      if (!controlador.signal.aborted) setEnviando(false);
    }
  }

  // Ao editar, mantemos o aviso de limite. Um erro já mostrado é reavaliado: some quando o
  // valor fica certo. Durante o envio os campos ficam só para leitura.
  function editarNome(valor: string) {
    if (enviandoAgora.current) return;
    setNome(valor);
    if (!aviso?.manterAoEditar) setAviso(null);
    if (erros.nome) setErros((atual) => ({ ...atual, nome: validarNome(valor) }));
  }

  function editarSenha(valor: string) {
    if (enviandoAgora.current) return;
    setSenha(valor);
    if (!aviso?.manterAoEditar) setAviso(null);
    if (erros.senha) setErros((atual) => ({ ...atual, senha: tela.validarSenha(valor) }));
  }

  function alternarSenha() {
    if (enviandoAgora.current) return;
    setMostrarSenha((atual) => !atual);
  }

  function trocarModo() {
    if (enviandoAgora.current) return;
    aoTrocarModo();
  }

  return (
    // noValidate: as mensagens são nossas, sem os balões nativos duplicados.
    <form className="formulario" noValidate onSubmit={enviar} aria-busy={enviando}>
      <div className="campo">
        <label className="campo__rotulo" htmlFor={idNome}>
          Nome de usuário
        </label>
        <div className="campo__caixa" data-erro={erros.nome ? "" : undefined}>
          <User className="campo__icone" aria-hidden="true" focusable="false" size={18} strokeWidth={1.75} />
          <input
            ref={campoNome}
            id={idNome}
            className="campo__entrada"
            type="text"
            value={nome}
            onChange={(evento) => editarNome(evento.target.value)}
            readOnly={enviando}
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
        <div className="campo__caixa campo__caixa--com-botao" data-erro={erros.senha ? "" : undefined}>
          <LockKeyhole className="campo__icone" aria-hidden="true" focusable="false" size={18} strokeWidth={1.75} />
          <input
            ref={campoSenha}
            id={idSenha}
            className="campo__entrada"
            type={mostrarSenha ? "text" : "password"}
            value={senha}
            onChange={(evento) => editarSenha(evento.target.value)}
            readOnly={enviando}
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
            aria-disabled={enviando || undefined}
            onClick={alternarSenha}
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

      {/* aria-disabled em vez de disabled: o botão não perde o foco durante a espera. */}
      <button type="submit" className="botao-principal" aria-disabled={enviando || bloqueado || undefined}>
        {bloqueado ? `Aguarde ${tempo}` : enviando ? tela.botaoOcupado : tela.botao}
        {!enviando && !bloqueado && <ArrowRight aria-hidden="true" focusable="false" size={17} strokeWidth={2} />}
      </button>

      {/* As duas regiões ficam sempre na página (vazias) para o leitor de tela
          anunciar as mudanças: status para progresso e sucesso, alert para erros. */}
      <p role="status" className="formulario__status">
        {aviso && aviso.tipo !== "alerta" && (
          <>
            {aviso.tipo === "sucesso" ? (
              <CircleCheck aria-hidden="true" focusable="false" size={15} strokeWidth={2} />
            ) : (
              <Info aria-hidden="true" focusable="false" size={15} strokeWidth={2} />
            )}
            {aviso.texto}
          </>
        )}
      </p>
      <p role="alert" className="formulario__status formulario__status--alerta">
        {bloqueado ? (
          <>Muitas tentativas de {modo}. Aguarde para tentar novamente.</>
        ) : aviso?.tipo === "alerta" && (
          <>
            <CircleAlert aria-hidden="true" focusable="false" size={15} strokeWidth={2} />
            {aviso.texto}
          </>
        )}
      </p>

      <p className="troca">
        {tela.pergunta}{" "}
        {/* type="button": trocar de tela nunca envia o formulário. */}
        <button type="button" className="troca__botao" aria-disabled={enviando || undefined} onClick={trocarModo}>
          {tela.trocar}
        </button>
      </p>
      {modo === "cadastro" && <Privacidade />}
    </form>
  );
}

// Junta os ids da dica e do erro para o aria-describedby (ou nada).
export function descricao(...ids: (string | null | false)[]): string | undefined {
  const lista = ids.filter(Boolean).join(" ");
  return lista || undefined;
}

export function Dica({ id, texto }: { id: string; texto: string }) {
  return (
    <p id={id} className="campo__dica">
      {texto}
    </p>
  );
}

// Erro junto ao campo: ícone + texto, para não depender só da cor.
export function MensagemErro({ id, texto }: { id: string; texto: string }) {
  return (
    <p id={id} className="campo__erro">
      <CircleAlert aria-hidden="true" focusable="false" size={15} strokeWidth={2} />
      {texto}
    </p>
  );
}
