import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert, ImagePlus, LoaderCircle, LogOut, Pencil, RotateCw, ShieldCheck, Trash2 } from "lucide-react";
import { urlDaImagem, type AlteracaoPerfil } from "../api";
import gatoPet from "../assets/gato-pet-v3.webp";
import {
  formatarDataDaConta,
  inicialDoNome,
  mensagemDeFalhaDaImagem,
  mensagemDeFalhaDaSessao,
  PERFIL_CANCELADO,
  PERFIL_CARREGANDO,
  PERFIL_FALHOU,
  VERIFICANDO_SESSAO,
} from "../mensagens";
import Privacidade from "./Privacidade";
import TrocarSenha from "./TrocarSenha";
import type { EstadoServidores, EstadoPerfil, EstadoSessao, GerenciadorSessao, ResultadoSalvar } from "../sessao";
import { atualizarRascunho } from "../validacao";
import EdicaoPerfil, { type Edicao } from "./EdicaoPerfil";
import EditorImagem from "./EditorImagem";
import Foto from "./Foto";

export type AcoesImagem = Pick<GerenciadorSessao, "enviarImagem" | "removerImagem">;
export type ImagemDoPerfil = "avatar" | "banner";
export type VersoesDaConta = Partial<Record<ImagemDoPerfil, string>>;
const NOME_DA_IMAGEM: Record<ImagemDoPerfil, string> = { avatar: "Foto de perfil", banner: "Banner" };

interface Props {
  servidores: EstadoServidores;
  aoExcluir: (senha: string) => Promise<string>;
  aoTrocarSenha: (atual: string, nova: string) => Promise<string>;
  // Qualquer estado com sessão (nunca "fora": aí o App mostra o login).
  sessao: Exclude<EstadoSessao, { fase: "fora" }>;
  perfil: EstadoPerfil;
  aoTentarNovamente: () => void;
  aoCarregarPerfil: () => void;
  aoSalvarPerfil: (campos: AlteracaoPerfil) => Promise<ResultadoSalvar>;
  aoSair: () => void;
  imagens: AcoesImagem;
  // A versão devolvida pelo envio troca o endereço da imagem na hora, sem
  // esperar o cache de 5 minutos do servidor. Fica na tela principal, para a
  // lista e as mensagens também mostrarem a foto nova.
  versoes: VersoesDaConta;
  aoMudarVersao: (tipo: ImagemDoPerfil, versao: string) => void;
}

// Conteúdo de "Minha conta" dentro da tela principal (1.2.2). Mostra só o que
// o servidor confirmou: @ e data em GET /auth/me, nome de exibição e bio em
// GET /auth/me/profile (1.1d.2). O id interno e o token nunca aparecem.
export default function TelaConta({
  servidores, aoExcluir, aoTrocarSenha,
  sessao,
  perfil,
  aoTentarNovamente,
  aoCarregarPerfil,
  aoSalvarPerfil,
  aoSair,
  imagens,
  versoes,
  aoMudarVersao,
}: Props) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const botaoEditar = useRef<HTMLButtonElement>(null);
  const usuario = sessao.fase === "ativa" || sessao.fase === "verificando" ? sessao.usuario : null;
  // Rascunho só na memória desta tela: some ao sair, ao expirar ou ao trocar de conta.
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [focarEditar, setFocarEditar] = useState(0);
  // Foto e banner (1.6b).
  const [editorImagem, setEditorImagem] = useState<ImagemDoPerfil | null>(null);
  const [falhaImagem, setFalhaImagem] = useState<string | null>(null);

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

  async function salvarImagem(tipo: ImagemDoPerfil, imagem: Blob): Promise<string | null> {
    const resultado = await imagens.enviarImagem({ tipo }, imagem);
    if (resultado === null) return null; // a sessão acabou: a tela de login assume
    if (!resultado.ok) return mensagemDeFalhaDaImagem(resultado.falha);
    aoMudarVersao(tipo, resultado.version);
    setEditorImagem(null);
    setAnuncio(`${NOME_DA_IMAGEM[tipo]} salvo.`);
    setFocarEditar((n) => n + 1);
    return null;
  }

  async function removerImagem(tipo: ImagemDoPerfil) {
    setFalhaImagem(null);
    setAnuncio("");
    const resultado = await imagens.removerImagem({ tipo });
    if (resultado === null) return;
    if (!resultado.ok) {
      setFalhaImagem(mensagemDeFalhaDaImagem(resultado.falha));
      return;
    }
    // Endereço novo só para escapar do cache; o servidor responde 404 e volta o padrão.
    aoMudarVersao(tipo, crypto.randomUUID());
    setAnuncio(`${NOME_DA_IMAGEM[tipo]} removido.`);
  }

  function fecharEdicao(aviso: string) {
    setEdicao(null);
    setAnuncio(aviso);
    setFocarEditar((n) => n + 1);
  }

  // Ao abrir a tela o foco vai para o título. Se um botão focado sumir
  // (por exemplo, "Tentar novamente" durante a conferência), o foco volta
  // para o título em vez de se perder.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a transição da sessão pode desmontar o controle com foco.
  useEffect(() => {
    const focado = document.activeElement;
    if (focado === null || focado === document.body || !focado.isConnected) titulo.current?.focus();
  }, [sessao.fase]);

  return (
    <section className="tela-conta__coluna" aria-labelledby="titulo-conta">
          <h1 id="titulo-conta" ref={titulo} className="tela-conta__titulo" tabIndex={-1}>
            Minha conta
          </h1>

          {usuario === null ? (
            <PainelSessao sessao={sessao} aoTentarNovamente={aoTentarNovamente} aoSair={aoSair} />
          ) : (
            <div className="conta">
              <Foto
                url={urlDaImagem({ tipo: "banner", id: usuario.id }, versoes.banner)}
                className="conta__banner"
                fallback={<FaixaArte />}
              />
              <Identidade usuarioId={usuario.id} username={usuario.username} perfil={perfil} versao={versoes.avatar} />

              {editorImagem !== null ? (
                <EditorImagem
                  key={editorImagem}
                  tipo={editorImagem}
                  titulo={editorImagem === "avatar" ? "Foto de perfil" : "Banner do perfil"}
                  aoSalvar={(imagem) => salvarImagem(editorImagem, imagem)}
                  aoCancelar={() => {
                    setEditorImagem(null);
                    setFocarEditar((n) => n + 1);
                  }}
                />
              ) : edicao !== null ? (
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

              {edicao === null && editorImagem === null && (
                <>
                  <section className="conta__imagens" aria-labelledby="titulo-imagens">
                    <h3 id="titulo-imagens" className="conta__secao">
                      Foto e banner
                    </h3>
                    <div className="conta__imagens-acoes">
                      {(["avatar", "banner"] as const).map((tipo) => (
                        <div key={tipo} className="conta__imagens-grupo">
                          <button type="button" className="botao-conta" onClick={() => setEditorImagem(tipo)}>
                            <ImagePlus aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                            {tipo === "avatar" ? "Alterar foto" : "Alterar banner"}
                          </button>
                          <button type="button" className="botao-conta" onClick={() => void removerImagem(tipo)}>
                            <Trash2 aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                            {tipo === "avatar" ? "Remover foto" : "Remover banner"}
                          </button>
                        </div>
                      ))}
                    </div>
                    <p role="alert" className="painel-sessao__alerta">
                      {falhaImagem !== null && (
                        <>
                          <CircleAlert aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                          {falhaImagem}
                        </>
                      )}
                    </p>
                  </section>
                  <TrocarSenha usuario={usuario.username} aoTrocar={aoTrocarSenha} />
                  <Privacidade conta={{ usuario, perfil, servidores, aoExcluir }} />
                </>
              )}
              <p role="status" className="conta__anuncio">
                {anuncio}
              </p>

              <RodapeConta
                criadaEm={usuario.createdAt}
                verificando={sessao.fase === "verificando"}
                aoSair={aoSair}
              >
                {edicao === null && editorImagem === null && perfil.fase === "pronto" && (
                  <button ref={botaoEditar} type="button" className="botao-conta" onClick={abrirEdicao}>
                    <Pencil aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                    Editar perfil
                  </button>
                )}
              </RodapeConta>
            </div>
          )}
    </section>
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
function Identidade({ usuarioId, username, perfil, versao }: { usuarioId: string; username: string; perfil: EstadoPerfil; versao?: string }) {
  const nome = perfil.fase === "pronto" ? perfil.perfil.displayName : null;
  return (
    <div className="conta__identidade">
      <Foto
        url={urlDaImagem({ tipo: "avatar", id: usuarioId }, versao)}
        className="conta__avatar"
        fallback={
          <span className="conta__avatar" aria-hidden="true">
            {inicialDoNome(username)}
          </span>
        }
      />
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
      <img className="faixa-arte__gato" src={gatoPet} alt="" width={1000} height={1000} decoding="async" draggable={false} />
    </div>
  );
}
