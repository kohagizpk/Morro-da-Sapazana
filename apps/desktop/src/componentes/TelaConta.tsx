import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert, LoaderCircle, LogOut, Pencil, RotateCw, ShieldCheck } from "lucide-react";
import type { AlteracaoPerfil } from "../api";
import gatoPet from "../assets/gato-pet-v3.png";
import {
  formatarDataDaConta,
  inicialDoNome,
  mensagemDeFalhaDaSessao,
  PERFIL_CANCELADO,
  PERFIL_CARREGANDO,
  PERFIL_FALHOU,
  VERIFICANDO_SESSAO,
} from "../mensagens";
import type { EstadoPerfil, EstadoSessao, ResultadoSalvar } from "../sessao";
import { atualizarRascunho } from "../validacao";
import type { Tema } from "../tema";
import EdicaoPerfil, { type Edicao } from "./EdicaoPerfil";
import SeletorTema from "./SeletorTema";

interface Props {
  // Qualquer estado com sessão (nunca "fora": aí o App mostra o login).
  sessao: Exclude<EstadoSessao, { fase: "fora" }>;
  perfil: EstadoPerfil;
  tema: Tema;
  aoMudarTema: (tema: Tema) => void;
  aoTentarNovamente: () => void;
  aoCarregarPerfil: () => void;
  aoSalvarPerfil: (campos: AlteracaoPerfil) => Promise<ResultadoSalvar>;
  aoSair: () => void;
}

// Tela "Minha conta". Mostra só o que o servidor confirmou: @ e data em
// GET /auth/me, nome de exibição e bio em GET /auth/me/profile (1.1d.2). O id
// interno e o token nunca aparecem.
export default function TelaConta({
  sessao,
  perfil,
  tema,
  aoMudarTema,
  aoTentarNovamente,
  aoCarregarPerfil,
  aoSalvarPerfil,
  aoSair,
}: Props) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const botaoEditar = useRef<HTMLButtonElement>(null);
  const usuario = sessao.fase === "ativa" || sessao.fase === "verificando" ? sessao.usuario : null;
  // Rascunho só na memória desta tela: some ao sair, ao expirar ou ao trocar de conta.
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [focarEditar, setFocarEditar] = useState(0);

  // Sincronize antes de exibir o formulário com uma nova leitura da conta.
  if (edicao && perfil.fase === "pronto" && perfil.perfil !== edicao.base) {
    setEdicao({
      ...edicao,
      base: perfil.perfil,
      rascunho: atualizarRascunho(edicao.base, edicao.rascunho, perfil.perfil),
    });
  }

  // Depois de salvar ou cancelar, o foco volta para "Editar perfil".
  useEffect(() => {
    if (focarEditar > 0) botaoEditar.current?.focus();
  }, [focarEditar]);

  function abrirEdicao() {
    if (perfil.fase !== "pronto") return;
    setAnuncio("");
    setEdicao({ base: perfil.perfil, rascunho: { ...perfil.perfil }, erros: {}, alerta: null, precisaConsultar: false, salvando: false });
  }

  function fecharEdicao(aviso: string) {
    setEdicao(null);
    setAnuncio(aviso);
    setFocarEditar((n) => n + 1);
  }

  // Ao abrir a tela o foco vai para o título. Se um botão focado sumir
  // (por exemplo, "Tentar novamente" durante a conferência), o foco volta
  // para o título em vez de se perder.
  useEffect(() => {
    const focado = document.activeElement;
    if (focado === null || focado === document.body || !focado.isConnected) titulo.current?.focus();
  }, [sessao.fase]);

  return (
    <div className="tela-conta">
      <header className="tela-conta__topo">
        <Marca />
        <SeletorTema tema={tema} aoMudar={aoMudarTema} />
      </header>

      <main className="tela-conta__conteudo">
        <section className="tela-conta__coluna" aria-labelledby="titulo-conta">
          <h1 id="titulo-conta" ref={titulo} className="tela-conta__titulo" tabIndex={-1}>
            Minha conta
          </h1>

          {usuario === null ? (
            <PainelSessao sessao={sessao} aoTentarNovamente={aoTentarNovamente} aoSair={aoSair} />
          ) : (
            <div className="conta">
              <FaixaArte />
              <Identidade username={usuario.username} perfil={perfil} />

              {edicao !== null ? (
                <EdicaoPerfil
                  edicao={edicao}
                  aoMudar={(mudar) => setEdicao((atual) => (atual === null ? null : mudar(atual)))}
                  perfil={perfil}
                  aoSalvar={aoSalvarPerfil}
                  aoConsultar={aoCarregarPerfil}
                  aoConcluir={fecharEdicao}
                  aoCancelar={() => fecharEdicao(PERFIL_CANCELADO)}
                />
              ) : (
                <SecaoPerfil perfil={perfil} aoTentarNovamente={aoCarregarPerfil} />
              )}

              <p role="status" className="conta__anuncio">
                {anuncio}
              </p>

              <RodapeConta
                criadaEm={usuario.createdAt}
                verificando={sessao.fase === "verificando"}
                aoSair={aoSair}
              >
                {edicao === null && perfil.fase === "pronto" && (
                  <button ref={botaoEditar} type="button" className="botao-conta" onClick={abrirEdicao}>
                    <Pencil aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                    Editar perfil
                  </button>
                )}
              </RodapeConta>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

// Nome do app em duas linhas, como no painel de arte, em tamanho pequeno.
function Marca() {
  return (
    <p className="marca" role="img" aria-label="Morro da Sapazana">
      <span className="marca__linha" aria-hidden="true">
        Morro da
      </span>
      <span className="marca__linha marca__linha--destaque" aria-hidden="true">
        Sapazana
      </span>
    </p>
  );
}

// Sem dados confirmados: "Verificando sessão…" ou a falha com as duas saídas.
function PainelSessao({
  sessao,
  aoTentarNovamente,
  aoSair,
}: {
  sessao: Props["sessao"];
  aoTentarNovamente: () => void;
  aoSair: () => void;
}) {
  const falhou = sessao.fase === "falha";
  return (
    <div className="painel-sessao" aria-busy={!falhou}>
      <p role="status" className="painel-sessao__status">
        {!falhou && (
          <>
            <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
            {VERIFICANDO_SESSAO}
          </>
        )}
      </p>
      <p role="alert" className="painel-sessao__alerta">
        {falhou && (
          <>
            <CircleAlert aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
            {mensagemDeFalhaDaSessao(sessao.falha)}
          </>
        )}
      </p>
      <div className="painel-sessao__acoes">
        {falhou && (
          <button type="button" className="botao-conta botao-conta--principal" onClick={aoTentarNovamente}>
            <RotateCw aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            Tentar novamente
          </button>
        )}
        <BotaoSair aoSair={aoSair} />
      </div>
    </div>
  );
}

// Avatar padrão (a inicial do @), nome de exibição e @. Sem o perfil
// confirmado, só o @ da sessão.
function Identidade({ username, perfil }: { username: string; perfil: EstadoPerfil }) {
  const nome = perfil.fase === "pronto" ? perfil.perfil.displayName : null;
  return (
    <div className="conta__identidade">
      <span className="conta__avatar" aria-hidden="true">
        {inicialDoNome(username)}
      </span>
      <div className="conta__nomes">
        <h2 className="conta__nome">{nome ?? `@${username}`}</h2>
        {nome !== null && <p className="conta__arroba">@{username}</p>}
      </div>
    </div>
  );
}

// Bio como texto simples (as quebras de linha aparecem; HTML não é
// interpretado) ou o estado da leitura do perfil.
function SecaoPerfil({ perfil, aoTentarNovamente }: { perfil: EstadoPerfil; aoTentarNovamente: () => void }) {
  if (perfil.fase === "pronto") {
    const { bio } = perfil.perfil;
    return (
      <section className="conta__perfil" aria-labelledby="titulo-bio">
        <h3 id="titulo-bio" className="conta__secao">
          Bio
        </h3>
        <p className={bio === "" ? "conta__bio conta__bio--vazia" : "conta__bio"}>{bio === "" ? "Sem bio." : bio}</p>
      </section>
    );
  }
  const falhou = perfil.fase === "falha";
  return (
    <div className="conta__perfil">
      <p role="status" className="painel-sessao__status">
        {!falhou && (
          <>
            <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
            {PERFIL_CARREGANDO}
          </>
        )}
      </p>
      <p role="alert" className="painel-sessao__alerta">
        {falhou && (
          <>
            <CircleAlert aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
            {PERFIL_FALHOU}
          </>
        )}
      </p>
      {falhou && (
        <div className="painel-sessao__acoes">
          <button type="button" className="botao-conta botao-conta--principal" onClick={aoTentarNovamente}>
            <RotateCw aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            Tentar novamente
          </button>
        </div>
      )}
    </div>
  );
}

function RodapeConta({
  criadaEm,
  verificando,
  aoSair,
  children,
}: {
  criadaEm: string;
  verificando: boolean;
  aoSair: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="conta__rodape">
      <div className="conta__sessao">
        <p role="status" className="conta__estado">
          {verificando ? (
            <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          ) : (
            <ShieldCheck aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          )}
          {verificando ? VERIFICANDO_SESSAO : "Sessão ativa"}
        </p>
        <p className="conta__criada">
          Conta criada em <time dateTime={criadaEm}>{formatarDataDaConta(criadaEm)}</time>
        </p>
      </div>
      <div className="conta__acoes">
        {children}
        <BotaoSair aoSair={aoSair} />
      </div>
    </div>
  );
}

function BotaoSair({ aoSair }: { aoSair: () => void }) {
  return (
    <button type="button" className="botao-conta" onClick={aoSair}>
      <LogOut aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
      Sair da conta
    </button>
  );
}

// Arte padrão do perfil: o mesmo papel, título e gato do painel de entrada,
// em faixa. Decorativa: o leitor de tela pula.
function FaixaArte() {
  return (
    <div className="faixa-arte" aria-hidden="true">
      <span className="faixa-arte__listras" />
      <p className="faixa-arte__titulo">
        <span className="faixa-arte__linha">Morro da</span>
        <span className="faixa-arte__linha faixa-arte__linha--destaque">Sapazana</span>
      </p>
      <img className="faixa-arte__gato" src={gatoPet} alt="" width={1254} height={1254} decoding="async" draggable={false} />
    </div>
  );
}
