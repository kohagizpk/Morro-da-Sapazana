import ConvitesNaDm, { type AcoesConvitesDaDm } from "./ConvitesNaDm";
import type { AcoesContatos } from "./Contatos";
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type MouseEvent as EventoMouse, type ReactNode } from "react";
import { ArrowLeft, Ban, Settings, CircleAlert, HeadphoneOff, MicOff, ShieldCheck, ShieldOff, UserX, Hash, ImagePlus, Pencil, Ticket, Trash2, UserPlus, LoaderCircle, LogOut, MessageCircle, MessageSquare, Plus, RotateCw, UserRound, Users, Volume2, X } from "lucide-react";
import { NOME_SERVIDOR_MAXIMO } from "@sapazana/shared";
import type { AlteracaoPerfil, Canal, MudancaDeMembro, PessoaAmizade, Servidor, TipoCanal } from "../api";
import { inicialDoNome } from "../mensagens";
import type { EstadoConversa } from "../conversa";
import type { EstadoAmizades } from "../amizades";
import type { Presenca } from "@sapazana/shared";
import { acompanharAtividade } from "../presenca";
import { RELOGIO_DO_SISTEMA } from "../sessao";
import { EstadoPessoa, NavegacaoAmigos, PainelAmigos, type AbaAmigos, type AcoesAmizades } from "./Amigos";
import type { EstadoTempoReal } from "../tempoReal";
import { DIRETA } from "../api";
import Conversa, { type AcoesConversa } from "./Conversa";
import type { AcoesMidia } from "./PainelGif";
import type { EstadoCanais, EstadoPerfil, EstadoServidores, EstadoSessao, GerenciadorSessao, ResultadoCriarServidor, ResultadoSalvar } from "../sessao";
import {
  contarCaracteres,
  nomesRepetidos,
  posicaoEntreHomonimos,
  problemaDoNomeDoServidor,
} from "../servidores";
import type { Tema } from "../tema";
const Configuracoes = lazy(() => import("./Configuracoes"));
import { lerIdioma, useIdioma } from "../idioma";
import Convites, { type AcoesConvites } from "./Convites";
import type { AcoesImagem, ImagemDoPerfil, VersoesDaConta } from "./TelaConta";
const TelaConta = lazy(() => import("./TelaConta"));
import { FormularioCanal, JanelaRenomearCanal, ListaCanais, VisaoCanal } from "./Canais";
import type { Chamada } from "../chamada";
import { IconeDoServidor, JanelaDoIcone, removerIcone, type AcoesIcone } from "./IconeDoServidor";
import PainelChamada, { BarraDaChamada, CenaDaChamada, SomDaChamada, useMembrosDaChamada, type AcoesMembros } from "./PainelChamada";
import Foto from "./Foto";
import { appCelular, fecharPorCima } from "../nativo";
import { JanelaApagarServidor, JanelaBanidos, type AcoesBanidos } from "./AdministrarServidor";
import AvisoVersaoNova from "./AvisoVersaoNova";
import CartaoPerfil, { type AcoesPerfil, type MenuDaPessoa, type RelacaoAmizade } from "./CartaoPerfil";
import ListaMembros from "./ListaMembros";
import Contagem, { NaoLidas } from "./Contagem";
import { itemSilenciar, MarcaSilenciado, Silenciados } from "./Silenciar";
import { tocarSom } from "../sons";
const TelaDaChamada = lazy(() => import("./TelaDaChamada"));
import { useFalando } from "./useFalando";
import { papelNo, useModeracao, type AcoesModeracao } from "../moderacao";
import { AvisosDeSom, type AcoesSons, type DadosDeSons } from "./Soundboard";
import MenuContexto, { posicaoDoMenu, type ItemMenu, type PosicaoMenu } from "./MenuContexto";
import { urlDaImagem } from "../api";

export type AcoesCanais = Pick<GerenciadorSessao, "abrirCanais" | "fecharCanais" | "carregarCanais" | "criarCanal" | "renomearCanal" | "apagarCanal">;

// Mesmo limite do CSS: abaixo dele a coluna de canais some e a lista vai para
// os detalhes. Só uma lista existe na página por vez.
const JANELA_ESTREITA = "(max-width: 760px)";
function assinarJanela(avisar: () => void) {
  const consulta = window.matchMedia(JANELA_ESTREITA);
  consulta.addEventListener("change", avisar);
  return () => consulta.removeEventListener("change", avisar);
}
const janelaEstreita = () => window.matchMedia(JANELA_ESTREITA).matches;

interface Props {
  definirPresenca: (estado: Presenca) => void;
  aoExcluir: (senha: string) => Promise<string>;
  aoTrocarSenha: (atual: string, nova: string) => Promise<string>;
  convites: AcoesConvites & AcoesConvitesDaDm;
  acoesCanais: AcoesCanais;
  canais: EstadoCanais;
  acoesConversa: AcoesConversa & Pick<GerenciadorSessao["conversas"], "abrir" | "fechar">;
  conversa: EstadoConversa;
  // Mensagens não lidas por conversa e como zerar (abrir a conversa zera).
  naoLidas?: ReadonlyMap<string, number>;
  // Servidores, canais e conversas sem som nem contador.
  silenciados?: ReadonlySet<string>;
  silenciar?: (id: string, ligar: boolean) => Promise<boolean>;
  marcarLido?: (serverId: string | null, channelId: string) => void;
  // Chat do canal de voz da chamada (como no Discord), ao lado do canal aberto.
  chatDaChamada?: { estado: EstadoConversa; acoes: AcoesConversa & Pick<GerenciadorSessao["conversas"], "abrir" | "fechar"> };
  bloqueioEnvio: number | null;
  tempoReal: EstadoTempoReal;
  aoReconectar: () => void;
  contatos: AcoesContatos;
  acoesAmizades: AcoesAmizades;
  amizades: EstadoAmizades;
  bloqueioAmizade: number | null;
  // Qualquer estado com sessão (nunca "fora": aí o App mostra o login).
  sessao: Exclude<EstadoSessao, { fase: "fora" }>;
  perfil: EstadoPerfil;
  servidores: EstadoServidores;
  tema: Tema;
  aoMudarTema: (tema: Tema) => void;
  aoTentarNovamente: () => void;
  aoCarregarPerfil: () => void;
  aoSalvarPerfil: (campos: AlteracaoPerfil) => Promise<ResultadoSalvar>;
  aoCarregarServidores: () => void;
  aoCriarServidor: (nome: string) => Promise<ResultadoCriarServidor>;
  aoSair: () => void;
  // Fotos, ícone e pessoas do servidor; a chamada de voz (null sem tempo real).
  imagens: AcoesImagem & AcoesIcone & AcoesMembros & AcoesPerfil & AcoesMidia & AcoesModeracao & AcoesSons & Pick<GerenciadorSessao, "alterarMembro" | "expulsarMembro" | "apagarServidor" | "sairDoServidor" | "baixarMeusDados"> & AcoesBanidos;
  chamada: Chamada | null;
}

const FALHA_AO_ADMINISTRAR = "Não foi possível fazer isso agora. Tente de novo.";

type Visao = "servidores" | "conta" | "amigos";

// Tela principal depois da confirmação da sessão: faixa de servidores à
// esquerda, coluna de canais e Minha conta no rodapé, e a área de conteúdo.
// A seleção, o formulário e a visão ficam só nesta tela (memória).
const SEM_NAO_LIDAS: ReadonlyMap<string, number> = new Map();
const SEM_SILENCIADOS: ReadonlySet<string> = new Set();

// Itens do menu da pessoa conforme a amizade. Pedido já enviado: nada a fazer aqui.
function itensDeAmizade(relacao: RelacaoAmizade, agir: { adicionar: () => void; conversar: () => void }): ItemMenu[] {
  if (relacao === "amigo") return [{ rotulo: "Enviar mensagem", icone: <MessageCircle aria-hidden="true" focusable="false" size={16} />, agir: agir.conversar }];
  if (relacao === "nenhuma") return [{ rotulo: "Adicionar amigo", icone: <UserPlus aria-hidden="true" focusable="false" size={16} />, agir: agir.adicionar }];
  if (relacao === "recebida") return [{ rotulo: "Aceitar pedido de amizade", icone: <UserPlus aria-hidden="true" focusable="false" size={16} />, agir: agir.adicionar }];
  return [];
}

export default function TelaServidores({
  aoExcluir,
  aoTrocarSenha,
  convites,
  acoesCanais,
  canais,
  acoesConversa,
  conversa,
  chatDaChamada: conversaDaChamada,
  naoLidas = SEM_NAO_LIDAS,
  silenciados = SEM_SILENCIADOS,
  silenciar,
  marcarLido,
  bloqueioEnvio,
  definirPresenca,
  tempoReal,
  aoReconectar,
  contatos,
  acoesAmizades,
  amizades,
  bloqueioAmizade,
  sessao,
  perfil,
  servidores,
  tema,
  aoMudarTema,
  aoTentarNovamente,
  aoCarregarPerfil,
  aoSalvarPerfil,
  aoCarregarServidores,
  aoCriarServidor,
  aoSair,
  imagens,
  chamada,
}: Props) {
  const usuario = sessao.fase === "ativa" || sessao.fase === "verificando" ? sessao.usuario : null;
  const [painel, setPainel] = useState<"entrar" | Servidor | null>(null);
  const [chatChamadaAberto, setChatChamadaAberto] = useState(false);
  // Chat de um canal de voz aberto sem estar na chamada dele (ícone ao passar o mouse no canal).
  const [chatVisto, setChatVisto] = useState<{ serverId: string; channelId: string } | null>(null);
  const [configAberta, setConfigAberta] = useState(false);
  const { t } = useIdioma();
  // Tela da chamada (grade de pessoas, câmeras e Lives) no lugar do canal aberto.
  const [verChamada, setVerChamada] = useState(false);
  useEffect(() => {
    if (!usuario) setPainel(null);
  }, [usuario]);
  const [visao, setVisao] = useState<Visao>("servidores");
  const [modo, setModo] = useState<Presenca>("online");
  const [presenca, setPresenca] = useState<Presenca>("online");
  useEffect(() => {
    function publicar(estado: Presenca) {
      setPresenca(estado);
      definirPresenca(estado);
    }
    publicar(modo);
    if (modo !== "online") return;
    const monitor = acompanharAtividade(RELOGIO_DO_SISTEMA, publicar);
    const eventos = ["pointerdown", "pointermove", "keydown", "wheel", "focus"];
    for (const evento of eventos) window.addEventListener(evento, monitor.atividade, { passive: true });
    return () => {
      for (const evento of eventos) window.removeEventListener(evento, monitor.atividade);
      monitor.encerrar();
    };
  }, [definirPresenca, modo]);
  const [abaAmigos, setAbaAmigos] = useState<AbaAmigos>("todos");
  const mostrarAmigos = visao === "amigos" && usuario !== null;
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  // Depois de um envio sem resposta, o próximo envio só com a lista atualizada.
  const [confirmar, setConfirmar] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const atualizacaoConvite = useRef(false);
  const [anuncio, setAnuncio] = useState("");
  // Elemento que abriu o formulário: é ele que recebe o foco ao cancelar.
  const acionador = useRef<HTMLElement | null>(null);
  const [canalId, setCanalId] = useState<string | null>(null);
  const [criandoCanal, setCriandoCanal] = useState<false | TipoCanal>(false);
  // Botão + que abriu o formulário de canal (recebe o foco ao cancelar).
  const acionadorCanal = useRef<HTMLElement | null>(null);
  const estreita = useSyncExternalStore(assinarJanela, janelaEstreita);
  // Na janela estreita, os membros abrem por cima do canal ou da lista onde o botão foi tocado.
  const [membrosEm, setMembrosEm] = useState<string | null>(null);
  // Versões das imagens trocadas nesta janela (a foto nova aparece na hora).
  const [versoesConta, setVersoesConta] = useState<VersoesDaConta>({});
  const [versoesIcone, setVersoesIcone] = useState<Record<string, string>>({});
  const titulo = useRef<HTMLHeadingElement>(null);
  const botaoCriar = useRef<HTMLButtonElement>(null);

  const lista = usuario !== null && servidores.fase === "pronto" ? servidores.servidores : [];
  const ativo = lista.find((servidor) => servidor.id === selecionado) ?? lista[0] ?? null;
  // Servidor aberto agora, para uma criação que termina depois de uma troca.
  const ativoAgora = useRef(ativo?.id);
  ativoAgora.current = ativo?.id;
  const canalAtivo =
    ativo !== null && canais.fase === "pronto" && canais.serverId === ativo.id ? canais.canais.find((canal) => canal.id === canalId && canal.kind === "text") ?? null : null;

  // Uma leitura por abertura do servidor; sem servidor, a lista é apagada.
  const idAtivo = ativo?.id ?? null;
  useEffect(() => {
    if (idAtivo) acoesCanais.abrirCanais(idAtivo);
    else acoesCanais.fecharCanais();
  }, [acoesCanais, idAtivo]);

  // Como no Discord: ao abrir um servidor, o primeiro canal já abre. Na janela
  // estreita a lista de canais ocupa a área, então nada abre sozinho.
  useEffect(() => {
    if (estreita || canalId !== null || criando || criandoCanal || visao !== "servidores") return;
    const primeiro = canais.fase === "pronto" && canais.serverId === idAtivo ? canais.canais.find((canal) => canal.kind === "text") : undefined;
    if (primeiro) setCanalId(primeiro.id);
  }, [estreita, canalId, criando, criandoCanal, visao, canais, idAtivo]);

  // O canal aberto sumiu (apagado, ou a pessoa saiu do servidor): libera a escolha do primeiro.
  useEffect(() => {
    if (canalId !== null && canais.fase === "pronto" && canais.serverId === idAtivo && !canais.canais.some((c) => c.id === canalId)) setCanalId(null);
  }, [canalId, canais, idAtivo]);

  // Cartão de perfil de quem foi clicado (membros, chamada). "Conversar" leva à DM.
  const [cartao, setCartao] = useState<{ pessoa: PessoaAmizade; gatilho: HTMLElement } | null>(null);
  const falando = useFalando(chamada, usuario?.id ?? "");
  // Administração: do servidor aberto (menus e selos) e do da chamada (silêncio e ensurdecimento valem nela).
  const moderacao = useModeracao(usuario !== null && ativo !== null ? ativo.id : "", imagens);
  const idServidorDaChamada = chamada?.fase.fase !== undefined && chamada.fase.fase !== "fora" ? chamada.fase.serverId : "";
  const moderacaoDaChamada = useModeracao(usuario !== null ? idServidorDaChamada : "", imagens);
  const idDaConta = usuario?.id ?? "";
  useEffect(() => chamada?.definirModeracao(idServidorDaChamada === "" ? null : moderacaoDaChamada, idDaConta), [chamada, moderacaoDaChamada, idServidorDaChamada, idDaConta]);
  // Botão direito numa pessoa (menu): Ver perfil e Adicionar amigo, mais o que
  // quem chamou acrescentar (o volume, na chamada).
  const [menuPessoa, setMenuPessoa] = useState<(MenuDaPessoa & { pessoa: PessoaAmizade; origem: HTMLElement }) | null>(null);
  function abrirCartao(pessoa: PessoaAmizade, gatilho: HTMLElement, menu?: MenuDaPessoa) {
    if (menu) setMenuPessoa({ ...menu, pessoa, origem: gatilho });
    else setCartao({ pessoa, gatilho });
  }
  function fecharMenuPessoa(devolverFoco = true) {
    const origem = menuPessoa?.origem;
    setMenuPessoa(null);
    if (devolverFoco) requestAnimationFrame(() => (origem?.isConnected ? origem : null)?.focus());
  }
  // Itens de admin no menu da pessoa: só para admin e dono, só sobre quem está abaixo.
  function itensDeAdmin(pessoa: PessoaAmizade, servidorId: string | undefined): ItemMenu[] {
    const id = servidorId ?? ativo?.id ?? "";
    const m = id === ativo?.id ? moderacao : id === idServidorDaChamada ? moderacaoDaChamada : null;
    if (m === null || usuario === null || pessoa.id === usuario.id) return [];
    const [meu, dele] = [papelNo(m, usuario.id), papelNo(m, pessoa.id)];
    if (meu < 1) return [];
    const icone = (Icone: typeof MicOff) => <Icone aria-hidden="true" focusable="false" size={16} />;
    const mudar = (mudanca: MudancaDeMembro) => void imagens.alterarMembro(id, pessoa.id, mudanca);
    const itens: ItemMenu[] = [];
    if (meu > dele) {
      const [silenciado, ensurdecido] = [m.muted.has(pessoa.id), m.deafened.has(pessoa.id)];
      itens.push(
        { rotulo: silenciado ? "Tirar silêncio no servidor" : "Silenciar no servidor", icone: icone(MicOff), agir: () => mudar({ muted: !silenciado }) },
        { rotulo: ensurdecido ? "Tirar ensurdecimento no servidor" : "Ensurdecer no servidor", icone: icone(HeadphoneOff), agir: () => mudar({ deafened: !ensurdecido }) },
      );
    }
    if (dele === 0) itens.push({ rotulo: "Tornar admin", icone: icone(ShieldCheck), agir: () => mudar({ admin: true }) });
    if (dele === 1 && meu === 2) itens.push({ rotulo: "Remover cargo de admin", icone: icone(ShieldOff), agir: () => mudar({ admin: false }) });
    if (meu > dele) {
      itens.push({
        rotulo: "Expulsar do servidor",
        icone: icone(UserX),
        perigo: true,
        agir: () => {
          if (window.confirm(lerIdioma() === "en" ? `Kick ${pessoa.displayName} from the server? The person can only return with a new invite.` : `Expulsar ${pessoa.displayName} do servidor? A pessoa só volta com um convite novo.`)) void imagens.expulsarMembro(id, pessoa.id);
        },
      });
      itens.push({
        rotulo: "Banir do servidor",
        icone: icone(Ban),
        perigo: true,
        agir: () => {
          if (!window.confirm(lerIdioma() === "en" ? `Ban ${pessoa.displayName} from the server? The person leaves now and no invite works until you unban them.` : `Banir ${pessoa.displayName} do servidor? A pessoa sai agora e nenhum convite funciona para ela até você desfazer.`)) return;
          void imagens.mudarBanimento(id, pessoa.id, true).then((r) => r && setAnuncio(r.ok ? `${pessoa.displayName} não entra mais neste servidor.` : FALHA_AO_ADMINISTRAR));
        },
      });
    }
    return itens;
  }
  function relacaoCom(id: string): RelacaoAmizade {
    if (id === usuario?.id) return "voce";
    if (amizades.amigos.some((a) => a.user.id === id)) return "amigo";
    if (amizades.enviadas.some((s) => s.user.id === id)) return "enviada";
    if (amizades.recebidas.some((s) => s.user.id === id)) return "recebida";
    return "nenhuma";
  }
  // Envia o pedido (ou aceita o que a pessoa já mandou). Devolve o aviso para mostrar.
  async function adicionarAmigo(pessoa: PessoaAmizade): Promise<string> {
    const recebida = amizades.recebidas.find((s) => s.user.id === pessoa.id);
    if (recebida) {
      const r = await acoesAmizades.responder(recebida.id, "accept");
      return r.tipo === "feito" || r.tipo === "resolvida" ? `Agora você e @${pessoa.username} são amigos.` : "Não foi possível aceitar o pedido agora. Tente de novo.";
    }
    const r = await acoesAmizades.enviar(pessoa.username);
    switch (r.tipo) {
      case "enviada":
        return `Pedido de amizade enviado para @${pessoa.username}.`;
      case "conflito":
        return `Já existe um pedido ou amizade com @${pessoa.username}.`;
      case "limite":
      case "cota":
        return "Você mandou muitos pedidos. Tente mais tarde.";
      case "nao-encontrada":
        return "Esta conta não existe mais.";
      default:
        return "Não foi possível enviar o pedido agora. Tente de novo.";
    }
  }
  async function adicionarPeloMenu(pessoa: PessoaAmizade) {
    setAnuncio(await adicionarAmigo(pessoa));
  }
  function fecharCartao() {
    const gatilho = cartao?.gatilho;
    setCartao(null);
    requestAnimationFrame(() => (gatilho?.isConnected ? gatilho : null)?.focus());
  }
  function conversarCom(pessoa: PessoaAmizade) {
    const amizade = amizades.amigos.find((a) => a.user.id === pessoa.id);
    if (amizade === undefined) return;
    setCartao(null);
    abrirAmigos();
    setDmId(amizade.id);
    requestAnimationFrame(() => titulo.current?.focus());
  }

  // Menu do botão direito num servidor da faixa, e a janela do ícone que ele abre.
  const [menu, setMenu] = useState<{ servidor: Servidor; x: number; y: number; origem: HTMLElement } | null>(null);
  const [janelaIcone, setJanelaIcone] = useState<Servidor | null>(null);
  function abrirMenu(servidor: Servidor, evento: EventoMouse<HTMLElement>) {
    evento.preventDefault();
    const origem = evento.currentTarget;
    // Pelo teclado (tecla de menu) não há posição do mouse: usa o lado do ícone.
    const caixa = origem.getBoundingClientRect();
    const peloTeclado = evento.clientX === 0 && evento.clientY === 0;
    setMenu({ servidor, origem, x: peloTeclado ? caixa.right + 8 : evento.clientX, y: peloTeclado ? caixa.top : evento.clientY });
  }
  function fecharMenu(devolverFoco = true) {
    const origem = menu?.origem;
    setMenu(null);
    if (devolverFoco) requestAnimationFrame(() => origem?.focus());
  }
  async function alternarSilencio(id: string) {
    const ligar = !silenciados.has(id);
    const deu = (await silenciar?.(id, ligar)) ?? false;
    setAnuncio(!deu ? "Não foi possível mudar as notificações agora. Tente de novo." : ligar ? "Silenciado: sem som e sem contador de mensagens." : "Notificações ligadas de novo.");
  }
  // Botão direito num canal: silenciar e, só para o dono, renomear (abre uma janela) e apagar.
  const [menuCanal, setMenuCanal] = useState<(PosicaoMenu & { canal: Canal }) | null>(null);
  const [renomeando, setRenomeando] = useState<Canal | null>(null);
  function abrirMenuCanal(canal: Canal, evento: EventoMouse<HTMLElement>) {
    evento.preventDefault();
    setMenuCanal({ canal, ...posicaoDoMenu(evento) });
  }
  function fecharMenuCanal(devolverFoco = true) {
    const origem = menuCanal?.origem;
    setMenuCanal(null);
    if (devolverFoco) requestAnimationFrame(() => origem?.focus());
  }

  const [janelaBanidos, setJanelaBanidos] = useState<Servidor | null>(null);
  const [apagando, setApagando] = useState<Servidor | null>(null);
  async function sairDoServidor(servidor: Servidor) {
    if (!window.confirm(lerIdioma() === "en" ? `Leave ${servidor.name}? You can only return with a new invite. Your messages stay there.` : `Sair de ${servidor.name}? Você só volta com um convite novo. Suas mensagens continuam lá.`)) return;
    const r = await imagens.sairDoServidor(servidor.id);
    if (r) setAnuncio(r.ok ? `Você saiu de ${servidor.name}.` : FALHA_AO_ADMINISTRAR);
  }
  async function apagarCanal(canal: Canal) {
    if (!window.confirm(lerIdioma() === "en" ? `Delete the channel ${canal.name}? All its messages are deleted for everyone. This can't be undone.` : `Apagar o canal ${canal.name}? Todas as mensagens dele somem para todo mundo. Não dá para desfazer.`)) return;
    const r = await acoesCanais.apagarCanal(canal.serverId, canal.id);
    if (r) setAnuncio(r.ok ? `Canal ${canal.name} apagado.` : FALHA_AO_ADMINISTRAR);
  }

  async function tirarIcone(servidor: Servidor) {
    const aviso = await removerIcone(servidor, imagens, (versao) => setVersoesIcone((atual) => ({ ...atual, [servidor.id]: versao })));
    if (aviso !== null) setAnuncio(aviso);
  }

  // Quem está em cada chamada do servidor aberto. Depois, os avisos do servidor
  // mantêm a lista; ao reconectar, o efeito pede de novo.
  const tempoRealLigado = tempoReal.fase === "ligado";
  useEffect(() => {
    if (chamada !== null && idAtivo !== null && tempoRealLigado) chamada.acompanhar(idAtivo);
  }, [chamada, idAtivo, tempoRealLigado]);

  // Servidores, canais e convites se atualizam pelos avisos do tempo real e ao
  // reconectar (1.4.8c, no gerenciador da sessão). Sem botão de atualizar.

  // Um histórico aberto por vez. O destino privado vem da lista de amizades aceitas.
  const [dmId, setDmId] = useState<string | null>(null);
  const amigo = mostrarAmigos ? amizades.amigos.find((a) => a.id === dmId) : undefined;
  const diretaId = amigo?.id;
  function escolherAba(aba: AbaAmigos) {
    setDmId(null);
    setAbaAmigos(aba);
  }
  const idCanal = mostrarAmigos ? null : (canalAtivo?.id ?? null);
  useEffect(() => {
    if (diretaId) acoesConversa.abrir(DIRETA, diretaId);
    else if (idAtivo && idCanal) acoesConversa.abrir(idAtivo, idCanal);
    else acoesConversa.fechar();
  }, [acoesConversa, diretaId, idAtivo, idCanal]);

  // Só sincroniza as listas enquanto Amigos ou um cartão de perfil (que mostra
  // "Conversar" para amigos) está aberto.
  const precisaDeAmigos = mostrarAmigos || cartao !== null || menuPessoa !== null;
  useEffect(() => {
    if (!precisaDeAmigos) return;
    acoesAmizades.abrir();
    return () => acoesAmizades.fechar();
  }, [acoesAmizades, precisaDeAmigos]);

  // Quando chega uma resposta nova da lista depois de um envio incerto, libera
  // o envio. Só reage à troca do estado (não ao clique), por isso não depende de "atualizando".
  // biome-ignore lint/correctness/useExhaustiveDependencies: só uma nova resposta pode liberar o envio incerto.
  useEffect(() => {
    if (atualizacaoConvite.current && (servidores.fase === "pronto" || servidores.fase === "falha")) {
      atualizacaoConvite.current = false;
      setAnuncio(servidores.fase === "pronto" ? "Lista de servidores atualizada." : "Não foi possível atualizar os servidores.");
    }
    if (!atualizando) return;
    // Só uma lista confirmada libera o envio; se a leitura falhar, continua bloqueado.
    if (servidores.fase === "pronto") {
      setAtualizando(false);
      setConfirmar(false);
      setAnuncio("");
    } else if (servidores.fase === "falha") {
      setAtualizando(false);
    }
  }, [servidores]);

  function abrirCriacao(gatilho: HTMLElement) {
    if (usuario === null || enviando) return;
    acionador.current = gatilho;
    setVisao("servidores");
    setCriandoCanal(false);
    setCriando(true);
    setAnuncio("");
  }

  function fecharCriacao(aviso: string) {
    setCriando(false);
    // Cancelar fecha a tela, mas não desfaz um POST que pode ter sido aceito.
    setAnuncio(confirmar ? "Criação sem confirmação. Atualize a lista antes de tentar de novo." : aviso);
    const destino = acionador.current;
    // Se o acionador sumiu, o foco vai para o botão + da faixa.
    requestAnimationFrame(() => (destino?.isConnected ? destino : botaoCriar.current)?.focus());
  }

  function escolherServidor(servidor: Servidor) {
    setVerChamada(false);
    acionador.current = null;
    setVisao("servidores");
    setCriando(false);
    setCriandoCanal(false);
    setCanalId(null);
    setSelecionado(servidor.id);
    setAnuncio("");
  }

  function abrirConta() {
    setVerChamada(false);
    acionador.current = null;
    setCriando(false);
    setCriandoCanal(false);
    setVisao("conta");
    setAnuncio("");
  }

  function abrirAmigos() {
    setVerChamada(false);
    setDmId(null);
    acionador.current = null;
    setCriando(false);
    setCriandoCanal(false);
    setVisao("amigos");
    setAnuncio("");
  }

  async function enviarCriacao(nome: string) {
    setEnviando(true);
    try {
      const resultado = await aoCriarServidor(nome);
      if (resultado.tipo === "incerto") setConfirmar(true);
      return resultado;
    } finally {
      setEnviando(false);
    }
  }

  function criadoComSucesso(servidor: Servidor) {
    // Não force a navegação de volta se a pessoa saiu durante o envio.
    if (!acionador.current) return;
    setSelecionado(servidor.id);
    setCriando(false);
    setConfirmar(false);
    setAnuncio(`Servidor ${servidor.name} criado.`);
    requestAnimationFrame(() => {
      // O servidor novo pode ficar fora da área visível da faixa.
      document.querySelector(".servidores__icone--ativo")?.scrollIntoView({ block: "nearest" });
      titulo.current?.focus();
    });
  }

  function escolherCanal(canal: Canal) {
    setVerChamada(false);
    // Vindo de Minha conta, o canal escolhido substitui a tela da conta.
    setVisao("servidores");
    setCriandoCanal(false);
    setCanalId(canal.id);
    setAnuncio("");
    // Na janela estreita a lista dá lugar ao canal: o foco vai para o título.
    if (estreita) requestAnimationFrame(() => titulo.current?.focus());
  }

  // Só na janela estreita, onde a lista de canais ocupa a área no lugar do canal.
  function voltarAosCanais() {
    const id = canalId;
    setCanalId(null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-canal="${id}"]`)?.focus());
  }

  function abrirCriacaoCanal(gatilho: HTMLElement, tipo: TipoCanal = "text") {
    acionadorCanal.current = gatilho;
    setCriando(false);
    setCriandoCanal(tipo);
    setAnuncio("");
  }

  function fecharCriacaoCanal(aviso: string) {
    setCriandoCanal(false);
    setAnuncio(aviso);
    const destino = acionadorCanal.current;
    requestAnimationFrame(() => (destino?.isConnected ? destino : titulo.current)?.focus());
  }

  function canalCriado(canal: Canal) {
    // A pessoa trocou de servidor durante o envio: não puxa a tela de volta.
    if (ativoAgora.current !== canal.serverId) return;
    setCriandoCanal(false);
    setAnuncio(`Canal ${canal.name} criado.`);
    // Canal de voz não abre na área: o foco vai para ele na lista.
    if (canal.kind === "voice") {
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-canal="${canal.id}"]`)?.focus());
      return;
    }
    setCanalId(canal.id);
    requestAnimationFrame(() => {
      document.querySelector(`[data-canal="${canal.id}"]`)?.scrollIntoView({ block: "nearest" });
      titulo.current?.focus();
    });
  }

  function atualizarServidoresECanais(serverId: string) {
    aoCarregarServidores();
    acoesCanais.carregarCanais(serverId);
  }

  function atualizarLista() {
    setAtualizando(true);
    aoCarregarServidores();
  }

  const mostrarConta = visao === "conta" || usuario === null;
  const tituloDaArea = mostrarAmigos
    ? amigo ? amigo.user.displayName : "Amigos"
    : criando || !ativo
      ? "Meus servidores"
      : canalAtivo && !criandoCanal
        ? canalAtivo.name
        : ativo.name;
  const navegacaoAmigos = (
    <NavegacaoAmigos modo={modo} presenca={presenca} conectado={tempoReal.fase === "ligado"} aoMudar={setModo} estado={amizades} aba={abaAmigos} aoEscolher={escolherAba} />
  );
  const membrosDe = (serverId: string) => imagens.listarMembros(serverId, new AbortController().signal).then((r) => (r?.ok ? r.membros : []));
  const repetidos = nomesRepetidos(lista);
  const faseChamada = chamada?.fase;
  const telaDaChamada = verChamada && chamada !== null && faseChamada !== undefined && faseChamada.fase !== "fora" && usuario !== null;
  // A chamada pode continuar em segundo plano. Só o canal na área principal fica destacado.
  const canalVisivel = telaDaChamada
    ? faseChamada.channelId
    : mostrarConta || mostrarAmigos || criando || criandoCanal ? null : canalAtivo?.id ?? null;
  const listaCanais: ReactNode = ativo && (
    <ListaCanais
      estado={canais}
      servidor={ativo}
      selecionado={canalVisivel}
      aoSelecionar={escolherCanal}
      aoCriar={abrirCriacaoCanal}
      aoMenu={abrirMenuCanal}
      aoAtualizar={() => acoesCanais.carregarCanais(ativo.id)}
      aoAtualizarServidores={() => atualizarServidoresECanais(ativo.id)}
      voz={
        chamada !== null && usuario !== null ? (
          <PainelChamada
            selecionado={canalVisivel}
            servidor={ativo}
            canais={canais.fase === "pronto" && canais.serverId === ativo.id ? canais.canais.filter((canal) => canal.kind === "voice") : []}
            aoCriar={ativo.isOwner ? (gatilho) => abrirCriacaoCanal(gatilho, "voice") : undefined}
            aoMenu={abrirMenuCanal}
            falando={falando}
            aoAbrirPessoa={abrirCartao}
            aoAbrirChamada={() => setVerChamada(true)}
            aoVerChat={verChat}
            chamada={chamada}
            idConta={usuario.id}
            acoes={imagens}
            moderacao={moderacao}
            conectado={tempoRealLigado}
          />
        ) : null
      }
    />
  );

  // Onde a chamada acontece, para a barra: canal (se for deste servidor) e servidor.
  const servidorDaChamada = faseChamada && faseChamada.fase !== "fora" ? lista.find((s) => s.id === faseChamada.serverId) : undefined;
  const canalDaChamada =
    faseChamada && faseChamada.fase !== "fora" && canais.fase === "pronto" && canais.serverId === faseChamada.serverId
      ? canais.canais.find((c) => c.id === faseChamada.channelId)
      : undefined;
  // Lista de membros na direita: só com o servidor aberto e a janela larga.
  const mostrarMembros = !estreita && usuario !== null && ativo !== null && visao === "servidores" && !criando;
  const localDosMembros = estreita && usuario !== null && ativo !== null && visao === "servidores" && !criando && !criandoCanal && !telaDaChamada ? `${ativo.id}/${canalAtivo?.id ?? ""}` : null;
  const membrosPorCima = localDosMembros !== null && membrosEm === localDosMembros;
  const ondeDaChamada = [canalDaChamada?.name, servidorDaChamada?.name].filter(Boolean).join(" · ") || "voz";
  const { membros: membrosDaChamada, nomes: nomesDaChamada } = useMembrosDaChamada(chamada, imagens);
  const emChamada = chamada !== null && chamada.fase.fase === "dentro";
  // O chat da chamada abre na coluna da direita, no lugar dos membros (em tela estreita, na área principal).
  const chatDaChamada = emChamada && chatChamadaAberto;
  // Soundboard: quem pode adicionar e apagar sons é dono e admin do servidor da chamada.
  const dadosDeSons: DadosDeSons | undefined = usuario === null ? undefined : { acoes: imagens, idConta: usuario.id, administra: papelNo(moderacaoDaChamada, usuario.id) >= 1 };
  const barraDaChamada = chamada !== null && (
    <BarraDaChamada chamada={chamada} onde={ondeDaChamada} sons={dadosDeSons} aoAbrir={() => setVerChamada(true)} />
  );
  const alvoDaChamada = chatDaChamada && faseChamada && faseChamada.fase === "dentro" ? faseChamada : null;
  // Ao trocar de servidor, o chat visto de fora fecha.
  const visto = chatVisto !== null && chatVisto.serverId === ativo?.id ? chatVisto : null;
  const alvoDoChat = alvoDaChamada ?? visto;
  const fecharChat = () => {
    setChatChamadaAberto(false);
    setChatVisto(null);
  };
  function verChat(canal: Canal) {
    if (emChamada && faseChamada?.fase === "dentro" && faseChamada.channelId === canal.id) {
      setChatVisto(null);
      setChatChamadaAberto(true);
    } else if (ativo) {
      setChatChamadaAberto(false);
      setChatVisto({ serverId: ativo.id, channelId: canal.id });
    }
  }
  // Janela estreita: o que está aberto ocupa a tela toda, e isto volta um passo.
  const voltar = !estreita || usuario === null ? null
    : alvoDoChat ? fecharChat
    : telaDaChamada ? () => setVerChamada(false)
    : visao === "conta" ? () => setVisao("servidores")
    : mostrarAmigos ? (amigo ? () => {
        const id = amigo.id;
        escolherAba("todos");
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-amizade="${id}"]`)?.focus());
      } : null)
    : criando ? () => fecharCriacao("Criação cancelada.")
    : criandoCanal ? () => fecharCriacaoCanal("Criação de canal cancelada.")
    : membrosPorCima ? () => setMembrosEm(null)
    : canalAtivo ? voltarAosCanais
    : null;
  // Botão voltar do Android: o app pergunta aqui; "false" deixa o app ir para o fundo.
  useEffect(() => {
    if (!appCelular) return;
    const alvo = globalThis as { sapazanaVoltar?: () => boolean };
    alvo.sapazanaVoltar = () => {
      if (fecharPorCima()) return true;
      voltar?.();
      return voltar !== null;
    };
    return () => { delete alvo.sapazanaVoltar; };
  });
  // O app de celular mantém a chamada viva com a tela bloqueada.
  const fase = faseChamada?.fase ?? "fora";
  useEffect(() => {
    appCelular?.postMessage(JSON.stringify({ tipo: "chamada", ativa: fase !== "fora" }));
  }, [fase]);
  useEffect(() => () => appCelular?.postMessage(JSON.stringify({ tipo: "chamada", ativa: false })), []);
  const acoesDoChat = conversaDaChamada?.acoes;
  const chatServidor = alvoDoChat?.serverId;
  const chatCanal = alvoDoChat?.channelId;
  useEffect(() => {
    if (chatServidor && chatCanal) acoesDoChat?.abrir(chatServidor, chatCanal);
    else acoesDoChat?.fechar();
  }, [acoesDoChat, chatServidor, chatCanal]);
  // Sons da chamada: alguém entrou ou saiu dela (e você mesmo ao entrar e sair).
  const meuCanal = faseChamada?.fase === "dentro" ? `${faseChamada.serverId}/${faseChamada.channelId}` : "";
  const naChamada =
    faseChamada?.fase === "dentro" && chamada
      ? [...(chamada.chamadasDo(faseChamada.serverId).find((c) => c.channelId === faseChamada.channelId)?.participants ?? [])]
          .sort()
          .join(",")
      : "";
  const surdo = chamada?.surdo ?? false;
  const anterior = useRef({ canal: "", pessoas: new Set<string>() });
  useEffect(() => {
    const antes = anterior.current;
    const agora = new Set(naChamada === "" ? [] : naChamada.split(","));
    anterior.current = { canal: meuCanal, pessoas: agora };
    if (surdo) return;
    if (meuCanal !== antes.canal) {
      if (meuCanal !== "") tocarSom("entrou");
      else tocarSom("saiu");
      return;
    }
    // A primeira lista depois de entrar só marca quem já estava.
    if (antes.pessoas.size === 0) return;
    if ([...agora].some((id) => !antes.pessoas.has(id))) tocarSom("entrou");
    else if ([...antes.pessoas].some((id) => !agora.has(id))) tocarSom("saiu");
  }, [meuCanal, naChamada, surdo]);

  // Conversas à vista (a aberta e o chat da chamada) não ficam com não lidas:
  // zera ao abrir e ao voltar para a janela.
  const vistas = [conversa, conversaDaChamada?.estado]
    .flatMap((e) => (e && e.fase !== "vazio" ? [`${e.serverId}/${e.channelId}`] : []))
    .join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: naoLidas só pede para zerar de novo o que chegou com a conversa à vista e a janela escondida.
  useEffect(() => {
    if (!marcarLido || vistas === "") return;
    const ler = () => {
      if (document.visibilityState !== "visible") return;
      for (const chave of vistas.split(",")) {
        const [servidor, canal] = chave.split("/") as [string, string];
        marcarLido(servidor === DIRETA ? null : servidor, canal);
      }
    };
    ler();
    document.addEventListener("visibilitychange", ler);
    return () => document.removeEventListener("visibilitychange", ler);
  }, [marcarLido, vistas, naoLidas]);
  const nomeDoChat = (alvoDaChamada ? canalDaChamada : canais.fase === "pronto" ? canais.canais.find((c) => c.id === alvoDoChat?.channelId) : undefined)?.name ?? "voz";
  const chat = alvoDoChat && conversaDaChamada && usuario && (
    <aside className="chamada__lateral" aria-label={`Chat de ${nomeDoChat}`}>
      <header className="chamada__lateral-cabeca">
        <MessageSquare aria-hidden="true" focusable="false" size={18} />
        <h2 data-nao-traduzir>{nomeDoChat}</h2>
        <button type="button" className="chamada__lateral-fechar" aria-label="Fechar o chat da chamada" title="Fechar" onClick={fecharChat}>
          <X aria-hidden="true" focusable="false" size={18} />
        </button>
      </header>
      <Conversa
        key={`voz/${alvoDoChat.channelId}`}
        midia={imagens}
        moderacao={alvoDaChamada ? moderacaoDaChamada : moderacao}
        eu={usuario.username}
        carregarMarcaveis={() => membrosDe(alvoDoChat.serverId)}
        canal={{ id: alvoDoChat.channelId, name: nomeDoChat }}
        estado={conversaDaChamada.estado}
        bloqueio={bloqueioEnvio}
        idConta={usuario.id}
        acoes={conversaDaChamada.acoes}
        tempoReal={tempoReal}
        aoReconectar={aoReconectar}
        aoAbrirPessoa={abrirCartao}
        barra={() => null}
      />
    </aside>
  );

  return (
    <NaoLidas.Provider value={naoLidas}>
    <Silenciados.Provider value={{ ids: silenciados, alternar: (id) => void alternarSilencio(id) }}>
    <div className={chat && !estreita ? "servidores servidores--chat-chamada" : mostrarMembros && !telaDaChamada ? "servidores servidores--membros" : voltar ? "servidores servidores--aberto" : "servidores"}>
      {chamada !== null && <SomDaChamada chamada={chamada} />}
      <nav className="servidores__faixa" aria-label="Servidores">
        <button
          type="button"
          className="servidores__amigos"
          aria-label="Amigos"
          title="Amigos"
          aria-current={mostrarAmigos ? "page" : undefined}
          disabled={usuario === null}
          onClick={abrirAmigos}
        >
          <Users aria-hidden="true" focusable="false" size={21} strokeWidth={2} />
          <Contagem prefixo={`${DIRETA}/`} />
        </button>
        <span className="servidores__separador" aria-hidden="true" />
        <ul className="servidores__lista-faixa">
          {lista.map((servidor) => (
            <li key={servidor.id}>
              <BotaoServidorFaixa
                servidor={servidor}
                ativo={!mostrarConta && !mostrarAmigos && servidor.id === ativo?.id}
                posicao={repetidos.has(servidor.name) ? posicaoEntreHomonimos(lista, servidor) : null}
                versaoIcone={versoesIcone[servidor.id]}
                aoEscolher={() => escolherServidor(servidor)}
                aoMenu={(evento) => abrirMenu(servidor, evento)}
              />
              <MarcaSilenciado id={servidor.id} />
              <Contagem prefixo={`${servidor.id}/`} />
            </li>
          ))}
        </ul>
        <button
          ref={botaoCriar}
          disabled={usuario === null || enviando}
          type="button"
          className="servidores__criar"
          aria-label="Criar servidor"
          title="Criar servidor"
          onClick={(evento) => abrirCriacao(evento.currentTarget)}
        >
          <Plus aria-hidden="true" focusable="false" size={20} strokeWidth={2} />
        </button>
        <button type="button" className="servidores__criar" disabled={!usuario || enviando}
          title="Entrar com convite" aria-label="Entrar com convite" onClick={() => setPainel("entrar")}>
          <Ticket aria-hidden="true" size={21} />
        </button>
        <div className="servidores__faixa-rodape">
          {usuario !== null && (
            <button
              type="button"
              className="servidores__conta-faixa"
              aria-label="Minha conta"
              aria-current={mostrarConta ? "page" : undefined}
              title="Minha conta"
              onClick={abrirConta}
            >
              <AvatarDaConta id={usuario.id} username={usuario.username} versao={versoesConta.avatar} />
            </button>
          )}
          <button type="button" className="servidores__sair" aria-label={t("abrirConfiguracoes")} title={t("abrirConfiguracoes")} onClick={() => setConfigAberta(true)}>
              <Settings aria-hidden="true" focusable="false" size={20} strokeWidth={2} />
            </button>
          <button type="button" className="servidores__sair" aria-label="Sair da conta" title="Sair da conta" onClick={aoSair}>
            <LogOut aria-hidden="true" focusable="false" size={20} strokeWidth={2} />
          </button>
        </div>
      </nav>

      <aside className="servidores__secundaria" aria-label={mostrarAmigos ? "Navegação de amigos" : "Canais do servidor"}>
        <p className="servidores__cabeca" data-nao-traduzir={!mostrarAmigos ? "" : undefined} title={mostrarAmigos ? "Amigos" : ativo?.name}>
          <span className="servidores__cabeca-nome">{mostrarAmigos ? "Amigos" : (ativo?.name ?? "Morro da Sapazana")}</span>
        </p>
        <div className="servidores__painel-canais">
          {!estreita && (mostrarAmigos ? navegacaoAmigos : listaCanais)}
        </div>
        {!estreita && barraDaChamada}
        {usuario !== null && (
          <div className="servidores__painel-conta">
            <button type="button" className="servidores__conta" title="Minha conta"
              aria-label={`Minha conta, ${perfil.fase === "pronto" ? `${perfil.perfil.displayName}, ` : ""}@${usuario.username}`}
              onClick={abrirConta} aria-current={mostrarConta ? "page" : undefined}>
              <AvatarDaConta id={usuario.id} username={usuario.username} versao={versoesConta.avatar} />
              <span className="servidores__conta-texto">
                <span className="servidores__conta-titulo" data-nao-traduzir={perfil.fase === "pronto" ? "" : undefined}>{perfil.fase === "pronto" ? perfil.perfil.displayName : "Minha conta"}</span>
                <span className="servidores__conta-arroba">@{usuario.username}</span>
              </span>
            </button>
            <button type="button" className="servidores__sair" aria-label={t("abrirConfiguracoes")} title={t("abrirConfiguracoes")} onClick={() => setConfigAberta(true)}>
              <Settings aria-hidden="true" focusable="false" size={18} strokeWidth={2} />
            </button>
          <button type="button" className="servidores__sair" aria-label="Sair da conta" title="Sair da conta" onClick={aoSair}>
              <LogOut aria-hidden="true" focusable="false" size={18} strokeWidth={2} />
            </button>
          </div>
        )}
      </aside>

      <section className="servidores__area" aria-labelledby={mostrarConta ? "titulo-conta" : "titulo-area"}>
        <header className="servidores__topo">
          {voltar && (
            <button type="button" className="servidores__topo-botao" aria-label="Voltar" title="Voltar" onClick={voltar}>
              <ArrowLeft aria-hidden="true" focusable="false" size={22} />
            </button>
          )}
          {/* Em "Minha conta" o título vem da própria tela da conta. */}
          {!mostrarConta && (
            <h1 id="titulo-area" data-nao-traduzir={telaDaChamada || (mostrarAmigos ? amigo : !criando && ativo) ? "" : undefined} ref={titulo} className="servidores__titulo" tabIndex={-1} title={telaDaChamada ? canalDaChamada?.name ?? "voz" : tituloDaArea}>
              {telaDaChamada ? (
                <Volume2 aria-hidden="true" focusable="false" size={20} />
              ) : (
                canalAtivo && !criandoCanal && !criando && !mostrarAmigos && <Hash aria-hidden="true" focusable="false" size={20} />
              )}
              {telaDaChamada ? canalDaChamada?.name ?? "voz" : tituloDaArea}
            </h1>
          )}
          {localDosMembros !== null && (
            <button type="button" className="servidores__topo-botao" aria-label="Membros do servidor" title="Membros do servidor"
              aria-pressed={membrosPorCima} onClick={() => setMembrosEm(membrosPorCima ? null : localDosMembros)}>
              <Users aria-hidden="true" focusable="false" size={20} />
            </button>
          )}
        </header>

        <p role="status" className="servidores__anuncio">
          {anuncio}
        </p>

        {estreita && !telaDaChamada && barraDaChamada}
        {estreita && chat}
        {configAberta && (
          <AvisoVersaoNova>
          <Suspense fallback={null}>
            <Configuracoes tema={tema} aoMudarTema={aoMudarTema} chamada={chamada} aoFechar={() => setConfigAberta(false)} />
          </Suspense>
          </AvisoVersaoNova>
        )}
        {chamada !== null && <CenaDaChamada chamada={chamada} />}
        {chamada !== null && usuario !== null && <AvisosDeSom chamada={chamada} nomes={nomesDaChamada} idConta={usuario.id} />}

        {telaDaChamada ? (
          <div className="servidores__conteudo servidores__conteudo--chamada">
            <AvisoVersaoNova>
            <Suspense fallback={null}>
            <TelaDaChamada
              chamada={chamada}
              nomes={nomesDaChamada}
              membros={membrosDaChamada}
              aoAbrirPessoa={abrirCartao}
              idConta={usuario.id}
              falando={falando}
              nomeDoCanal={ondeDaChamada}
              chatAberto={chatDaChamada}
              aoAlternarChat={() => setChatChamadaAberto(!chatDaChamada)}
              sons={dadosDeSons}
            />
            </Suspense>
            </AvisoVersaoNova>
          </div>
        ) : mostrarConta ? (
          <div className="servidores__conteudo">
            <AvisoVersaoNova>
            <Suspense fallback={null}>
            <TelaConta
              key={usuario?.id}
              aoBaixar={imagens.baixarMeusDados}
              aoExcluir={aoExcluir}
              aoTrocarSenha={aoTrocarSenha}
              sessao={sessao}
              perfil={perfil}
              aoTentarNovamente={aoTentarNovamente}
              aoCarregarPerfil={aoCarregarPerfil}
              aoSalvarPerfil={aoSalvarPerfil}
              aoSair={aoSair}
              imagens={imagens}
              versoes={versoesConta}
              aoMudarVersao={(tipo: ImagemDoPerfil, versao: string) => setVersoesConta((atual) => ({ ...atual, [tipo]: versao }))}
            />
            </Suspense>
            </AvisoVersaoNova>
          </div>
        ) : amigo && usuario ? (
          <div className="servidores__conteudo servidores__conteudo--conversa">
            <Conversa
              key={`dm/${amigo.id}`}
              midia={imagens}
              privada
              eu={usuario.username}
              carregarMarcaveis={async () => [amigo.user]}
              canal={{ id: amigo.id, name: `@${amigo.user.username}` }}
              estado={conversa}
              bloqueio={bloqueioEnvio}
              idConta={usuario.id}
              acoes={acoesConversa}
              tempoReal={tempoReal}
              aoReconectar={aoReconectar}
              aoAbrirPessoa={abrirCartao}
              barra={() => (
                <>
                  <div className="conversa__barra">
                    <p className="canais__origem"><span>Conversa privada com <strong>@{amigo.user.username}</strong></span></p>
                    <EstadoPessoa estado={amigo.presence} disponivel={tempoReal.fase === "ligado" && !amizades.falhaLeitura} />
                    {!estreita && <button type="button" className="botao-conta" onClick={() => {
                      escolherAba("todos");
                      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-amizade="${amigo.id}"]`)?.focus());
                    }}>Voltar aos amigos</button>}
                  </div>
                  <ConvitesNaDm key={amigo.id} amizadeId={amigo.id}
                    servidores={lista} acoes={convites} abrirServidor={escolherServidor} />
                </>
              )}
            />
          </div>
        ) : mostrarAmigos ? (
          <div className="servidores__conteudo">
            {estreita && navegacaoAmigos}
            {tempoReal.fase === "reconectando" && <p role="status">Reconectando…</p>}
            {tempoReal.fase === "pausado" && (
              <div className="amigos__problema">
                <p role="status">A sincronização de amigos está pausada.</p>
                <button type="button" className="botao-conta" onClick={aoReconectar}>Reconectar</button>
              </div>
            )}
            <PainelAmigos
              contatos={contatos}
              conectado={tempoReal.fase === "ligado"}
              aoConversar={(id) => {
                setDmId(id);
                requestAnimationFrame(() => titulo.current?.focus());
              }}
              key={usuario?.id}
              estado={amizades}
              aba={abaAmigos}
              bloqueio={bloqueioAmizade}
              acoes={acoesAmizades}
              aoEscolher={escolherAba}
            />
          </div>
        ) : criando ? (
          <FormularioServidor
            enviando={enviando}
            confirmar={confirmar}
            atualizando={atualizando}
            listaFalhou={servidores.fase === "falha"}
            aoCriar={enviarCriacao}
            aoCriado={criadoComSucesso}
            aoCancelar={() => fecharCriacao("Criação cancelada.")}
            aoAtualizar={atualizarLista}
          />
        ) : criandoCanal && ativo ? (
          <div className="servidores__conteudo">
            <FormularioCanal
              key={ativo.id + criandoCanal}
              servidor={ativo}
              estado={canais}
              tipo={criandoCanal}
              aoCriar={(nome) => acoesCanais.criarCanal(ativo.id, nome, criandoCanal)}
              aoCriado={canalCriado}
              aoSemAcesso={() => fecharCriacaoCanal("Servidor indisponível ou sem permissão. Atualize seus servidores.")}
              aoCancelar={() => fecharCriacaoCanal("Criação de canal cancelada.")}
              aoAtualizar={() => acoesCanais.carregarCanais(ativo.id)}
            />
          </div>
        ) : canalAtivo && ativo && usuario ? (
          <div className="servidores__conteudo servidores__conteudo--conversa">
            <VisaoCanal
              servidor={ativo}
              canal={canalAtivo}
              conversa={conversa}
              bloqueio={bloqueioEnvio}
              idConta={usuario.id}
              acoes={acoesConversa}
              tempoReal={tempoReal}
              aoReconectar={aoReconectar}
              midia={imagens}
              moderacao={moderacao}
              eu={usuario.username}
              carregarMarcaveis={() => membrosDe(ativo.id)}
              aoAbrirPessoa={abrirCartao}
            />
          </div>
        ) : (
          <div className="servidores__conteudo">
            <ConteudoServidores
              canais={estreita ? listaCanais : null}
              aoAbrirConvites={setPainel}
              servidores={servidores}
              ativo={ativo}
              temServidores={lista.length > 0}
              aoCarregar={confirmar ? atualizarLista : aoCarregarServidores}
              aoCriar={(evento) => abrirCriacao(evento.currentTarget)}
            />
          </div>
        )}
      </section>
      {chat && !estreita ? chat : ((mostrarMembros && !telaDaChamada) || membrosPorCima) && ativo && usuario && (
        <ListaMembros servidor={ativo} acoes={imagens} falando={falando} atualizar={canais} meuEstado={`${tempoReal.fase} ${presenca}`} aoAbrir={abrirCartao} moderacao={moderacao} />
      )}
      {cartao && usuario && (
        <CartaoPerfil
          key={cartao.pessoa.id}
          pessoa={cartao.pessoa}
          relacao={relacaoCom(cartao.pessoa.id)}
          acoes={imagens}
          aoConversar={() => conversarCom(cartao.pessoa)}
          aoAdicionar={() => adicionarAmigo(cartao.pessoa)}
          fechar={fecharCartao}
        />
      )}
      {menuPessoa && (
        <MenuContexto
          rotulo={`Opções de @${menuPessoa.pessoa.username}`}
          x={menuPessoa.x}
          y={menuPessoa.y}
          fechar={fecharMenuPessoa}
          itens={[
            { rotulo: "Ver perfil", icone: <UserRound aria-hidden="true" focusable="false" size={16} />, agir: () => setCartao({ pessoa: menuPessoa.pessoa, gatilho: menuPessoa.origem }) },
            ...itensDeAmizade(relacaoCom(menuPessoa.pessoa.id), {
              adicionar: () => void adicionarPeloMenu(menuPessoa.pessoa),
              conversar: () => conversarCom(menuPessoa.pessoa),
            }),
            ...(menuPessoa.extras ?? []),
            ...itensDeAdmin(menuPessoa.pessoa, menuPessoa.servidorId),
          ]}
        />
      )}
      {menu && (
        <MenuContexto
          rotulo="Opções do servidor"
          x={menu.x}
          y={menu.y}
          fechar={fecharMenu}
          itens={[
            itemSilenciar(silenciados, (id) => void alternarSilencio(id), menu.servidor.id, "servidor"),
            ...(menu.servidor.isOwner ? [
            { rotulo: "Convidar pessoas", icone: <UserPlus aria-hidden="true" focusable="false" size={16} />, agir: () => setPainel(menu.servidor) },
            { rotulo: "Alterar ícone", icone: <ImagePlus aria-hidden="true" focusable="false" size={16} />, agir: () => setJanelaIcone(menu.servidor) },
            { rotulo: "Remover ícone", icone: <Trash2 aria-hidden="true" focusable="false" size={16} />, agir: () => void tirarIcone(menu.servidor), perigo: true },
            ] : []),
            // O cargo de admin só é conhecido no servidor aberto.
            ...(menu.servidor.isOwner || (menu.servidor.id === ativo?.id && papelNo(moderacao, idDaConta) >= 1)
              ? [{ rotulo: "Pessoas banidas", icone: <Ban aria-hidden="true" focusable="false" size={16} />, agir: () => setJanelaBanidos(menu.servidor) }] : []),
            menu.servidor.isOwner
              ? { rotulo: "Apagar servidor", icone: <Trash2 aria-hidden="true" focusable="false" size={16} />, agir: () => setApagando(menu.servidor), perigo: true }
              : { rotulo: "Sair do servidor", icone: <LogOut aria-hidden="true" focusable="false" size={16} />, agir: () => void sairDoServidor(menu.servidor), perigo: true },
          ]}
        />
      )}
      {menuCanal && (
        <MenuContexto
          rotulo={`Opções do canal ${menuCanal.canal.name}`}
          x={menuCanal.x}
          y={menuCanal.y}
          fechar={fecharMenuCanal}
          itens={[
            itemSilenciar(silenciados, (id) => void alternarSilencio(id), menuCanal.canal.id, "canal"),
            ...(ativo?.isOwner ? [{ rotulo: "Renomear canal", icone: <Pencil aria-hidden="true" focusable="false" size={16} />, agir: () => setRenomeando(menuCanal.canal) },
              { rotulo: "Apagar canal", icone: <Trash2 aria-hidden="true" focusable="false" size={16} />, agir: () => void apagarCanal(menuCanal.canal), perigo: true }] : []),
          ]}
        />
      )}
      {renomeando && (
        <JanelaRenomearCanal
          key={renomeando.id}
          canal={renomeando}
          aoRenomear={(nome) => acoesCanais.renomearCanal(renomeando.serverId, renomeando.id, nome)}
          aoRenomeado={(nome) => setAnuncio(`Canal renomeado para ${nome}.`)}
          fechar={() => {
            const id = renomeando.id;
            setRenomeando(null);
            requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-canal="${id}"]`)?.focus());
          }}
        />
      )}
      {janelaBanidos && <JanelaBanidos key={janelaBanidos.id} servidor={janelaBanidos} acoes={imagens} fechar={() => setJanelaBanidos(null)} />}
      {apagando && (
        <JanelaApagarServidor
          key={apagando.id}
          servidor={apagando}
          aoApagar={async () => {
            const r = await imagens.apagarServidor(apagando.id);
            if (r && !r.ok) return FALHA_AO_ADMINISTRAR;
            setAnuncio(`Servidor ${apagando.name} apagado.`);
            return null;
          }}
          fechar={() => setApagando(null)}
        />
      )}
      {janelaIcone && (
        <JanelaDoIcone
          key={janelaIcone.id}
          servidor={janelaIcone}
          acoes={imagens}
          aoMudarVersao={(versao) => setVersoesIcone((atual) => ({ ...atual, [janelaIcone.id]: versao }))}
          aoAnunciar={setAnuncio}
          fechar={() => setJanelaIcone(null)}
        />
      )}
      {usuario && painel && (
        <Convites key={usuario.id + (painel === "entrar" ? ":entrar" : painel.id)} acoes={convites} painel={painel}
          fechar={() => setPainel(null)}
          consultarServidores={() => {
            atualizacaoConvite.current = true;
            setAnuncio("Atualizando servidores…");
            setPainel(null);
            setCriando(false);
            setCriandoCanal(false);
            setVisao("servidores");
            aoCarregarServidores();
          }}
          aoEntrar={(servidor, jaParticipava) => {
            setPainel(null);
            escolherServidor(servidor);
            setAnuncio(jaParticipava ? "Você já participa deste servidor." : "Você entrou no servidor.");
            requestAnimationFrame(() => {
              document.querySelector(".servidores__icone--ativo")?.scrollIntoView({ block: "nearest" });
              titulo.current?.focus();
            });
          }}
        />
      )}
    </div>
    </Silenciados.Provider>
    </NaoLidas.Provider>
  );
}

function BotaoServidorFaixa({
  servidor,
  ativo,
  posicao,
  versaoIcone,
  aoEscolher,
  aoMenu,
}: {
  servidor: Servidor;
  ativo: boolean;
  posicao: { posicao: number; total: number } | null;
  versaoIcone?: string;
  aoEscolher: () => void;
  aoMenu: (evento: EventoMouse<HTMLElement>) => void;
}) {
  // Homônimos ganham a posição na lista no nome acessível, já que o ID não aparece.
  const papel = servidor.isOwner ? "dono" : "membro";
  const nomeAcessivel = posicao === null ? `${servidor.name}, ${papel}` : `${servidor.name}, ${posicao.posicao} de ${posicao.total} com este nome, ${papel}`;
  return (
    <button
      type="button"
      className={ativo ? "servidores__icone servidores__icone--ativo" : "servidores__icone"}
      aria-label={nomeAcessivel}
      aria-current={ativo ? "true" : undefined}
      aria-haspopup="menu"
      title={nomeAcessivel}
      onClick={aoEscolher}
      onContextMenu={aoMenu}
    >
      <IconeDoServidor servidor={servidor} versao={versaoIcone} />
    </button>
  );
}

// Foto da conta (ou a inicial) nos dois botões de "Minha conta".
function AvatarDaConta({ id, username, versao }: { id: string; username: string; versao?: string }) {
  return (
    <Foto
      url={urlDaImagem({ tipo: "avatar", id }, versao)}
      className="servidores__avatar servidores__foto"
      fallback={
        <span className="servidores__avatar" aria-hidden="true">
          {inicialDoNome(username)}
        </span>
      }
    />
  );
}

// Carregando, falha com nova tentativa, lista vazia ou nenhum servidor escolhido.
// Só mostra o que o servidor confirmou.
function ConteudoServidores({
  canais,
  aoAbrirConvites,
  servidores,
  ativo,
  temServidores,
  aoCarregar,
  aoCriar,
}: {
  // Lista de canais, só na janela estreita (na larga ela fica na coluna).
  canais: ReactNode;
  aoAbrirConvites: (painel: "entrar" | Servidor) => void;
  servidores: EstadoServidores;
  ativo: Servidor | null;
  temServidores: boolean;
  aoCarregar: () => void;
  aoCriar: (evento: { currentTarget: HTMLElement }) => void;
}) {
  if (servidores.fase === "carregando" || servidores.fase === "vazio") {
    return (
      <p role="status" className="painel-sessao__status">
        <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
        Carregando seus servidores…
      </p>
    );
  }
  if (servidores.fase === "falha") {
    return (
      <div className="servidores__vazio">
        <p role="alert" className="painel-sessao__alerta">
          <CircleAlert aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
          Não foi possível carregar seus servidores.
        </p>
        <button type="button" className="botao-conta botao-conta--principal" onClick={aoCarregar}>
          <RotateCw aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          Tentar novamente
        </button>
      </div>
    );
  }
  if (!temServidores) {
    return (
      <div className="servidores__vazio">
        <p>Você ainda não participa de nenhum servidor</p>
        <button type="button" className="botao-conta botao-conta--principal" onClick={(evento) => aoCriar(evento)}>
          <Plus aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          Criar servidor
        </button>
        <button type="button" className="botao-conta" onClick={() => aoAbrirConvites("entrar")}>
          <Ticket size={17} aria-hidden="true" /> Entrar com convite
        </button>
      </div>
    );
  }
  if (ativo === null) {
    return <p className="servidores__dica">Escolha um servidor na lista.</p>;
  }
  // O servidor é só os canais: na janela larga o primeiro abre sozinho; aqui
  // fica a lista (janela estreita) ou o aviso de servidor sem canais.
  return canais ?? <p className="servidores__dica">Escolha um canal na lista ao lado.</p>;
}

// Formulário de criação. Enter envia, Escape cancela antes do envio. Um envio
// sem resposta libera o próximo só depois de atualizar a lista.
function FormularioServidor({
  enviando,
  confirmar,
  atualizando,
  listaFalhou,
  aoCriar,
  aoCriado,
  aoCancelar,
  aoAtualizar,
}: {
  enviando: boolean;
  confirmar: boolean;
  atualizando: boolean;
  listaFalhou: boolean;
  aoCriar: (nome: string) => Promise<ResultadoCriarServidor>;
  aoCriado: (servidor: Servidor) => void;
  aoCancelar: () => void;
  aoAtualizar: () => void;
}) {
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [recusado, setRecusado] = useState(false);
  const alerta = confirmar
    ? "Não foi possível confirmar se o servidor foi criado. Atualize a lista antes de tentar de novo."
    : recusado ? "O servidor não aceitou este nome. Confira o texto e tente de novo." : null;
  // Guarda síncrona contra clique duplo, antes de o estado mudar.
  const enviandoRef = useRef(false);
  const campo = useRef<HTMLInputElement>(null);
  const contador = contarCaracteres(nome);

  const botaoAtualizar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (atualizando) return;
    if (confirmar) botaoAtualizar.current?.focus();
    else campo.current?.focus();
  }, [confirmar, atualizando]);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviandoRef.current || confirmar) return;
    const problema = problemaDoNomeDoServidor(nome);
    if (problema !== null) {
      setErro(problema);
      campo.current?.focus();
      return;
    }
    enviandoRef.current = true;
    setErro(null);
    setRecusado(false);
    const resultado = await aoCriar(nome);
    enviandoRef.current = false;
    switch (resultado.tipo) {
      case "criado":
        aoCriado(resultado.servidor);
        return;
      case "encerrada":
        // Saiu da conta ou o prazo acabou: a tela de login assume.
        return;
      case "ocupado":
        return;
      case "restricao":
        setErro(resultado.mensagem);
        return;
      case "recusado":
        setRecusado(true);
        return;
      case "incerto":
        return;
    }
  }

  function aoTecla(evento: KeyboardEvent<HTMLFormElement>) {
    if (evento.key === "Escape" && !enviandoRef.current) {
      evento.preventDefault();
      aoCancelar();
    }
  }

  const bloqueado = enviando || confirmar;

  return (
    <form className="servidores__formulario" onSubmit={enviar} onKeyDown={aoTecla} noValidate>
      <h2 className="servidores__formulario-titulo">Criar servidor</h2>
      <label className="servidores__rotulo" htmlFor="nome-servidor">
        Nome do servidor
      </label>
      <input
        ref={campo}
        id="nome-servidor"
        className="servidores__campo"
        type="text"
        autoComplete="off"
        spellCheck={false}
        value={nome}
        disabled={bloqueado}
        aria-invalid={erro !== null}
        aria-describedby={erro !== null ? "erro-nome-servidor contador-nome-servidor" : "contador-nome-servidor"}
        onChange={(evento) => {
          setRecusado(false);
          setNome(evento.target.value);
          if (erro !== null) setErro(null);
        }}
      />
      <p id="contador-nome-servidor" className={contador > NOME_SERVIDOR_MAXIMO ? "servidores__contador servidores__contador--excesso" : "servidores__contador"}>
        {contador} de {NOME_SERVIDOR_MAXIMO}
      </p>
      {erro !== null && (
        <p id="erro-nome-servidor" className="servidores__erro" role="alert">
          <CircleAlert aria-hidden="true" size={17} />
          {erro}
        </p>
      )}
      <p role="alert" className="painel-sessao__alerta">
        {alerta !== null && (
          <>
            <CircleAlert aria-hidden="true" focusable="false" size={17} strokeWidth={2} />
            {alerta}
          </>
        )}
      </p>
      {confirmar && listaFalhou && !atualizando && (
        <p className="servidores__erro" role="alert"><CircleAlert aria-hidden="true" size={17} />Não foi possível atualizar a lista. Confira a conexão e tente de novo.</p>
      )}
      <div className="servidores__acoes">
        {confirmar ? (
          <button type="button" className="botao-conta botao-conta--principal" ref={botaoAtualizar} onClick={aoAtualizar} disabled={atualizando}>
            <RotateCw aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            {atualizando ? "Atualizando lista…" : "Atualizar lista"}
          </button>
        ) : (
          <button type="submit" className="botao-conta botao-conta--principal" disabled={bloqueado}>
            {enviando ? "Criando…" : "Criar"}
          </button>
        )}
        <button type="button" className="botao-conta" onClick={aoCancelar} disabled={enviando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
