import { useEffect, useRef } from "react";
import { CircleAlert, LoaderCircle, LogOut, RotateCw, ShieldCheck } from "lucide-react";
import gatoPet from "../assets/gato-pet-v3.png";
import {
  formatarDataDaConta,
  inicialDoNome,
  mensagemDeFalhaDaSessao,
  VERIFICANDO_SESSAO,
} from "../mensagens";
import type { EstadoSessao } from "../sessao";
import type { Tema } from "../tema";
import SeletorTema from "./SeletorTema";

interface Props {
  // Qualquer estado com sessão (nunca "fora": aí o App mostra o login).
  sessao: Exclude<EstadoSessao, { fase: "fora" }>;
  tema: Tema;
  aoMudarTema: (tema: Tema) => void;
  aoTentarNovamente: () => void;
  aoSair: () => void;
}

// Tela "Minha conta" (1.1c.5). Mostra só o que o servidor confirmou em
// GET /auth/me: @username e data de criação. O id interno e o token nunca
// aparecem. Edição de perfil fica para a 1.1d.
export default function TelaConta({ sessao, tema, aoMudarTema, aoTentarNovamente, aoSair }: Props) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const usuario = sessao.fase === "ativa" || sessao.fase === "verificando" ? sessao.usuario : null;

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
            <CartaoConta
              username={usuario.username}
              criadaEm={usuario.createdAt}
              verificando={sessao.fase === "verificando"}
              aoSair={aoSair}
            />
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

function CartaoConta({
  username,
  criadaEm,
  verificando,
  aoSair,
}: {
  username: string;
  criadaEm: string;
  verificando: boolean;
  aoSair: () => void;
}) {
  return (
    <div className="conta">
      <FaixaArte />

      <div className="conta__identidade">
        {/* Avatar padrão: a inicial do @. A foto de perfil vem na 1.1d. */}
        <span className="conta__avatar" aria-hidden="true">
          {inicialDoNome(username)}
        </span>
        <h2 className="conta__nome">@{username}</h2>
      </div>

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
