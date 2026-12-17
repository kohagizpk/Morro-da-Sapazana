import { useEffect, useId, useRef, type FormEvent } from "react";
import { CircleAlert, LoaderCircle, RotateCw, Save, X } from "lucide-react";
import type { AlteracaoPerfil } from "../api";
import {
  ARROBA_OCUPADO,
  DICA_ARROBA,
  PERFIL_CARREGANDO,
  PERFIL_FALHOU,
  PERFIL_INCERTO,
  PERFIL_RECUSADO,
  PERFIL_SALVO,
  PERFIL_SEM_ALTERACAO,
} from "../mensagens";
import type { EstadoPerfil, ResultadoSalvar } from "../sessao";
import {
  alteracoesDoRascunho,
  BIO_MAXIMO,
  contarCaracteres,
  errosDoRascunho,
  NOME_EXIBICAO_MAXIMO,
  validarBio,
  validarNome,
  validarNomeDeExibicao,
  type ErrosPerfil,
  type RascunhoPerfil,
} from "../validacao";
import { descricao, Dica, MensagemErro } from "./FormularioCredenciais";

// Tudo o que a edição precisa lembrar. Fica no TelaConta (só na memória):
// assim o rascunho sobrevive à troca de tema, a uma nova conferência da
// sessão e a um 409.
export interface Edicao {
  base: RascunhoPerfil;
  rascunho: RascunhoPerfil;
  erros: ErrosPerfil;
  alerta: string | null;
  // O último envio ficou sem resposta: consultar antes de salvar de novo.
  precisaConsultar: boolean;
  salvando: boolean;
}

type Campo = keyof RascunhoPerfil;
const VALIDAR: Record<Campo, (valor: string) => string | null> = {
  displayName: validarNomeDeExibicao,
  username: validarNome,
  bio: validarBio,
};

interface Props {
  edicao: Edicao;
  aoMudar: (mudar: (atual: Edicao) => Edicao) => void;
  perfil: EstadoPerfil;
  aoSalvar: (campos: AlteracaoPerfil) => Promise<ResultadoSalvar>;
  aoConsultar: () => void;
  // Fecha a edição com o aviso que a tela de conta anuncia.
  aoConcluir: (aviso: string) => void;
  aoCancelar: () => void;
}

// Edição do perfil (1.1d.2): nome de exibição, @ e bio. Salvar envia só o
// que mudou; Cancelar descarta sem falar com o servidor.
export default function EdicaoPerfil({ edicao, aoMudar, perfil, aoSalvar, aoConsultar, aoConcluir, aoCancelar }: Props) {
  const id = useId();
  const ids = {
    displayName: `${id}-nome`,
    username: `${id}-usuario`,
    bio: `${id}-bio`,
  };
  const refs = {
    displayName: useRef<HTMLInputElement>(null),
    username: useRef<HTMLInputElement>(null),
    bio: useRef<HTMLTextAreaElement>(null),
  };
  const botaoSalvar = useRef<HTMLButtonElement>(null);
  const botaoConsultar = useRef<HTMLButtonElement>(null);
  const { rascunho, erros, alerta, precisaConsultar, salvando } = edicao;
  const pronto = perfil.fase === "pronto";
  const travado = salvando || !pronto || precisaConsultar;

  // Ao abrir, o cursor vai para o primeiro campo.
  useEffect(() => {
    refs.displayName.current?.focus();
  }, [refs.displayName]);

  function mudar(campo: Campo, valor: string) {
    aoMudar((atual) => {
      if (atual.salvando) return atual;
      // Um erro já mostrado é reavaliado a cada tecla e some quando o valor fica certo.
      const erro = atual.erros[campo] === undefined ? undefined : (VALIDAR[campo](valor) ?? undefined);
      return { ...atual, rascunho: { ...atual.rascunho, [campo]: valor }, erros: { ...atual.erros, [campo]: erro } };
    });
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (salvando) return;
    const novosErros = errosDoRascunho(rascunho);
    const primeiro = (["displayName", "username", "bio"] as const).find((campo) => novosErros[campo] !== undefined);
    if (primeiro !== undefined) {
      aoMudar((atual) => ({ ...atual, erros: novosErros, alerta: null }));
      refs[primeiro].current?.focus();
      return;
    }
    if (perfil.fase !== "pronto" || precisaConsultar) return;

    const campos = alteracoesDoRascunho(perfil.perfil, rascunho);
    if (Object.keys(campos).length === 0) {
      aoConcluir(PERFIL_SEM_ALTERACAO);
      return;
    }

    aoMudar((atual) => ({ ...atual, erros: {}, alerta: null, salvando: true }));
    const resultado = await aoSalvar(campos);
    switch (resultado.tipo) {
      case "salvo":
        aoConcluir(PERFIL_SALVO);
        return;
      case "sem-alteracao":
        aoConcluir(PERFIL_SEM_ALTERACAO);
        return;
      case "conflito":
        aoMudar((atual) => ({ ...atual, salvando: false, erros: { username: ARROBA_OCUPADO } }));
        refs.username.current?.focus();
        return;
      case "restricao":
        aoMudar((atual) => ({ ...atual, salvando: false, alerta: resultado.mensagem }));
        return;
      case "recusado":
        aoMudar((atual) => ({ ...atual, salvando: false, alerta: PERFIL_RECUSADO }));
        botaoSalvar.current?.focus();
        return;
      case "incerto":
        aoMudar((atual) => ({ ...atual, salvando: false, alerta: PERFIL_INCERTO, precisaConsultar: true }));
        return;
      case "ocupado":
      case "encerrada":
        // Outro envio ainda está em andamento, ou a sessão acabou (a tela sai).
        return;
    }
  }

  useEffect(() => {
    if (precisaConsultar) botaoConsultar.current?.focus();
  }, [precisaConsultar]);

  function consultar() {
    aoMudar((atual) => ({ ...atual, alerta: null, precisaConsultar: false }));
    aoConsultar();
    botaoSalvar.current?.focus();
  }

  const totalNome = contarCaracteres(rascunho.displayName.trim());
  const totalBio = contarCaracteres(rascunho.bio);

  return (
    <form className="edicao" noValidate onSubmit={enviar} aria-busy={salvando} aria-labelledby={`${id}-titulo`}>
      <h3 id={`${id}-titulo`} className="edicao__titulo">
        Editar perfil
      </h3>

      <div className="campo">
        <label className="campo__rotulo" htmlFor={ids.displayName}>
          Nome de exibição
        </label>
        <div className="campo__caixa" data-erro={erros.displayName ? "" : undefined}>
          <input
            ref={refs.displayName}
            id={ids.displayName}
            className="campo__entrada campo__entrada--simples"
            type="text"
            autoComplete="off"
            value={rascunho.displayName}
            readOnly={salvando}
            onChange={(e) => mudar("displayName", e.target.value)}
            aria-invalid={erros.displayName ? true : undefined}
            aria-describedby={descricao(`${ids.displayName}-total`, erros.displayName !== undefined && `${ids.displayName}-erro`)}
          />
        </div>
        <Contador id={`${ids.displayName}-total`} total={totalNome} maximo={NOME_EXIBICAO_MAXIMO} />
        {erros.displayName && <MensagemErro id={`${ids.displayName}-erro`} texto={erros.displayName} />}
      </div>

      <div className="campo">
        <label className="campo__rotulo" htmlFor={ids.username}>
          Usuário
        </label>
        <div className="campo__caixa" data-erro={erros.username ? "" : undefined}>
          {/* O @ é só visual: não faz parte do valor enviado. */}
          <span className="campo__prefixo" aria-hidden="true">
            @
          </span>
          <input
            ref={refs.username}
            id={ids.username}
            className="campo__entrada campo__entrada--arroba"
            type="text"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={rascunho.username}
            readOnly={salvando}
            onChange={(e) => mudar("username", e.target.value)}
            aria-invalid={erros.username ? true : undefined}
            aria-describedby={descricao(`${ids.username}-dica`, erros.username !== undefined && `${ids.username}-erro`)}
          />
        </div>
        <Dica id={`${ids.username}-dica`} texto={DICA_ARROBA} />
        {erros.username && <MensagemErro id={`${ids.username}-erro`} texto={erros.username} />}
      </div>

      <div className="campo">
        <label className="campo__rotulo" htmlFor={ids.bio}>
          Bio
        </label>
        <div className="campo__caixa campo__caixa--area" data-erro={erros.bio ? "" : undefined}>
          <textarea
            ref={refs.bio}
            id={ids.bio}
            className="campo__entrada campo__entrada--simples campo__area"
            rows={4}
            value={rascunho.bio}
            readOnly={salvando}
            onChange={(e) => mudar("bio", e.target.value)}
            aria-invalid={erros.bio ? true : undefined}
            aria-describedby={descricao(`${ids.bio}-total`, erros.bio !== undefined && `${ids.bio}-erro`)}
          />
        </div>
        <Contador id={`${ids.bio}-total`} total={totalBio} maximo={BIO_MAXIMO} />
        {erros.bio && <MensagemErro id={`${ids.bio}-erro`} texto={erros.bio} />}
      </div>

      {/* Regiões sempre presentes, para o leitor de tela anunciar as mudanças. */}
      <p role="status" className="edicao__status">
        {(salvando || perfil.fase === "carregando") && (
          <>
            <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            {salvando ? "Salvando…" : PERFIL_CARREGANDO}
          </>
        )}
      </p>
      <p role="alert" className="edicao__status edicao__status--alerta">
        {(alerta ?? (perfil.fase === "falha" ? PERFIL_FALHOU : null)) !== null && (
          <>
            <CircleAlert aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            {alerta ?? PERFIL_FALHOU}
          </>
        )}
      </p>

      <div className="edicao__acoes">
        {/* aria-disabled em vez de disabled: o botão não perde o foco durante a espera. */}
        <button ref={botaoSalvar} type="submit" className="botao-conta botao-conta--principal" aria-disabled={travado || undefined}>
          <Save aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          {salvando ? "Salvando…" : "Salvar"}
        </button>
        <button
          type="button"
          className="botao-conta"
          aria-disabled={salvando || undefined}
          onClick={() => !salvando && aoCancelar()}
        >
          <X aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          Cancelar
        </button>
        {(precisaConsultar || perfil.fase === "falha") && !salvando && (
          <button ref={botaoConsultar} type="button" className="botao-conta" onClick={consultar}>
            <RotateCw aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            {precisaConsultar ? "Consultar situação" : "Tentar novamente"}
          </button>
        )}
      </div>
    </form>
  );
}

// "12 de 64": pontos de código, como o servidor conta. Só informa; nada é cortado.
function Contador({ id, total, maximo }: { id: string; total: number; maximo: number }) {
  return (
    <p id={id} className="campo__dica campo__contador" data-acima={total > maximo ? "" : undefined}>
      {total} de {maximo} caracteres
    </p>
  );
}
