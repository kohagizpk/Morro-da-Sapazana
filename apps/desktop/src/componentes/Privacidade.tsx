import { useRef, useState } from "react";
import { appCelular, salvarNoCelular } from "../nativo";
import type { GerenciadorSessao } from "../sessao";
import "./privacidade.css";

interface Conta {
  aoExcluir: (senha: string) => Promise<string>;
  aoBaixar: GerenciadorSessao["baixarMeusDados"];
}

function Dados({ aoExcluir, aoBaixar }: Conta) {
  const [confirmar, mudar] = useState(false);
  const [enviando, enviar] = useState(false);
  const [erro, avisar] = useState("");
  const senha = useRef<HTMLInputElement>(null);
  const texto = useRef<HTMLInputElement>(null);
  const [baixando, setBaixando] = useState(false);
  const [falhouCopia, setFalhouCopia] = useState(false);

  async function baixar() {
    setBaixando(true);
    const r = await aoBaixar();
    setBaixando(false);
    setFalhouCopia(!r?.ok);
    if (!r?.ok) return;
    const copia = new Blob([JSON.stringify(r.dados, null, 2)], { type: "application/json" });
    if (appCelular) return void salvarNoCelular(copia, "meus-dados-sapazana.json");
    const url = URL.createObjectURL(copia);
    const link = document.createElement("a");
    link.href = url;
    link.download = "meus-dados-sapazana.json";
    link.click();
    // O navegador precisa de um instante para começar a ler o arquivo.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function excluir() {
    if (!senha.current || enviando) return;
    if (!senha.current.value || texto.current?.value !== "EXCLUIR") {
      avisar("Informe a senha e digite EXCLUIR.");
      return;
    }
    enviar(true);
    avisar("");
    const pedido = aoExcluir(senha.current.value);
    senha.current.value = "";
    texto.current.value = "";
    const resultado = await pedido;
    if (senha.current) {
      enviar(false);
      avisar(resultado);
    }
  }

  return <>
    <p>O arquivo traz sua conta, servidores, amizades, bloqueios, reações e as mensagens que você enviou e ainda estão guardadas. Guarde em um lugar só seu.</p>
    <button type="button" className="botao-conta" disabled={baixando} onClick={() => void baixar()}>{baixando ? "Preparando…" : "Baixar meus dados"}</button>
    {falhouCopia && <p role="alert">Não foi possível baixar seus dados agora. Tente de novo mais tarde.</p>}
    {confirmar ? <section>
      <h3>Excluir minha conta</h3>
      <p>Esta ação é permanente. Apaga seu perfil, as mensagens que você enviou em qualquer servidor, suas conversas privadas inteiras para os dois participantes, seus vínculos e seus servidores sem outros membros, incluindo canais, convites e o histórico desses canais. Servidores seus com outros membros continuam existindo e passam para o membro que entrou primeiro.</p>
      <label>Senha atual<input ref={senha} disabled={enviando} type="password" autoComplete="current-password" /></label>
      <label>Digite EXCLUIR<input ref={texto} disabled={enviando} autoComplete="off" /></label>
      <p role="alert">{erro}</p>
      <div className="convites-acoes">
        <button type="button" className="botao-conta" disabled={enviando} onClick={() => { mudar(false); avisar(""); }}>Cancelar</button>
        <button type="button" className="botao-conta apagar" disabled={enviando} onClick={excluir}>{enviando ? "Excluindo…" : "Excluir definitivamente"}</button>
      </div>
    </section> : <button type="button" className="botao-conta apagar" onClick={() => mudar(true)}>Excluir minha conta</button>}
  </>;
}

export default function Privacidade({ conta }: { conta?: Conta }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [aberta, abrir] = useState(false);
  const [ocupada, bloquear] = useState(false);
  return <div className="privacidade">
    <button type="button" className="troca__botao" onClick={() => {
      abrir(true);
      caixa.current?.showModal();
    }}>{conta ? "Privacidade e meus dados" : "Como usamos seus dados"}</button>
    <dialog ref={caixa} className="convites" aria-label="Privacidade" onClose={() => abrir(false)}
      onCancel={e => { if (ocupada) e.preventDefault(); }}>
      <header><h2>Privacidade</h2>
        <button type="button" className="convites-fechar" disabled={ocupada} onClick={() => caixa.current?.close()}>Fechar</button>
      </header>
      <p>Responsável pelo projeto: Julia. Para pedir acesso, correção, exclusão ou falar sobre privacidade, escreva para <strong>juliazpk@tutamail.com</strong>. Nunca envie sua senha ou código de convite.</p>
      <p>O servidor do projeto fica na Square Cloud. Quem o administra pode acessar o banco, e a hospedagem tem acesso técnico ao servidor. Cópias diárias do banco também são baixadas para um computador de quem administra. Em outra instalação, procure o responsável por ela.</p>
      <p>Para entrar e participar de comunidades, guardamos identificador, @, senha protegida por hash, data de cadastro, nome, bio, vínculos e dados dos servidores. A bio é opcional. Evite informações sensíveis. Edite seu perfil em Minha conta.</p>
      <p>Mensagens dos canais: o servidor guarda o texto, o canal, a data e quem enviou. Quem participa do servidor, inclusive quem entrar depois, lê as mensagens dos últimos 30 dias. Quem administra a instalação também pode ler: não há criptografia de ponta a ponta. Cada mensagem é apagada 30 dias após o envio, menos as fixadas, que ficam até alguém desafixar ou apagar. Reações mostram quantas pessoas reagiram, e o servidor guarda quem foi. Evite mandar senhas, documentos e outros dados sensíveis.</p>
      <p>Amigos e conversas privadas. Guardamos solicitações, amizades e mensagens com autor e data. Só os dois amigos podem conversar pelo app. Quem administra a instalação pode ler o conteúdo. Não há criptografia de ponta a ponta. As mensagens saem do histórico após 30 dias, menos as fixadas. Excluir uma das contas apaga a conversa dos dois.</p>
      <p>Os dados da conta permanecem até a exclusão. O servidor guarda a impressão digital dos convites e limpa os inativos há pelo menos sete dias ao iniciar e diariamente. Os vínculos continuam após o convite vencer. Se um servidor banir você, ele guarda sua conta na lista de banidos até alguém desfazer.</p>
      <p>Nas chamadas, os participantes e o serviço de conexão podem ver seu IP. Quando configurado, o servidor TURN pode retransmitir a mídia criptografada. A Live envia imagem e som para quem pede para assistir. Os outros participantes veem quem está assistindo.</p>
      <p>Usamos IP ou identificador em memória para limitar abusos. O login se renova sozinho enquanto você usa e termina depois de 90 dias sem uso ou quando você sai. No app e no navegador, guardamos as preferências e um código de renovação neste dispositivo para manter o login após fechar a janela. Só quem enviou um anexo ou ainda pode ler uma mensagem com ele pode baixá-lo. Use Sair da conta em computadores de outras pessoas. No piloto hospedado, o servidor guarda cópias de segurança por até 7 dias, e a hospedagem pode manter pontos de restauração. Uma conta excluída continua nessas cópias até elas serem trocadas ou apagadas. Excluir a conta não apaga cópias externas já feitas.</p>
      {aberta && conta && <Dados {...conta} aoExcluir={async senha => {
        bloquear(true);
        try { return await conta.aoExcluir(senha); }
        finally { bloquear(false); }
      }} />}
    </dialog>
  </div>;
}
