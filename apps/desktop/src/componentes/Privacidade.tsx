import { useRef, useState } from "react";
import type { Usuario } from "../api";
import type { EstadoPerfil, EstadoServidores } from "../sessao";
import "./privacidade.css";

interface Conta {
  usuario: Usuario;
  perfil: EstadoPerfil;
  servidores: EstadoServidores;
  aoExcluir: (senha: string) => Promise<string>;
}

function Dados({ usuario, perfil, servidores, aoExcluir }: Conta) {
  const [confirmar, mudar] = useState(false);
  const [enviando, enviar] = useState(false);
  const [erro, avisar] = useState("");
  const senha = useRef<HTMLInputElement>(null);
  const texto = useRef<HTMLInputElement>(null);
  const copia = perfil.fase === "pronto" && servidores.fase === "pronto" ? JSON.stringify({
    id: usuario.id, username: perfil.perfil.username, createdAt: usuario.createdAt,
    displayName: perfil.perfil.displayName, bio: perfil.perfil.bio,
    servers: servidores.servidores.map(({ id, name, isOwner, createdAt }) => ({ id, name, isOwner, createdAt })),
  }, null, 2) : null;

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
    <details>
      <summary>Consultar e copiar meus dados</summary>
      {copia ? <>
        <p>Última leitura da conta, perfil e comunidades. Mensagens, amizades e solicitações ainda não entram nesta cópia. Selecione e copie para um arquivo privado. A área de transferência pode guardar uma cópia.</p>
        <textarea aria-label="Meus dados em JSON" readOnly value={copia} onFocus={e => e.currentTarget.select()} />
      </> : <p>Carregue o perfil e a lista de servidores para consultar os dados.</p>}
    </details>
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
      <p>Neste teste, a API pode rodar neste computador ou no piloto hospedado na Square Cloud. Em ambos, quem administra a instalação pode acessar o banco, e no piloto a hospedagem também tem acesso técnico ao servidor. Julia não recebe sua conta automaticamente. Em outra instalação, procure também o responsável por ela.</p>
      <p>Para entrar e participar de comunidades, guardamos identificador, @, senha protegida por hash, data de cadastro, nome, bio, vínculos e dados dos servidores. A bio é opcional. Evite informações sensíveis. Edite seu perfil em Minha conta.</p>
      <p>Mensagens dos canais: o servidor guarda o texto, o canal, a data e quem enviou. Quem participa do servidor, inclusive quem entrar depois, lê as mensagens dos últimos 30 dias. Quem administra a instalação também pode ler: não há criptografia de ponta a ponta. Cada mensagem é apagada 30 dias após o envio, menos as fixadas, que ficam até alguém desafixar ou apagar. Reações mostram quantas pessoas reagiram, e o servidor guarda quem foi. Use só dados fictícios neste teste.</p>
      <p>Amigos e conversas privadas. Guardamos solicitações, amizades e mensagens com autor e data. Só os dois amigos podem conversar pelo app. Quem administra a instalação pode ler o conteúdo. Não há criptografia de ponta a ponta. As mensagens saem do histórico após 30 dias, menos as fixadas. Excluir uma das contas apaga a conversa dos dois.</p>
      <p>Os dados da conta permanecem até a exclusão. O servidor guarda a impressão digital dos convites e limpa os inativos há pelo menos sete dias ao iniciar e diariamente. Os vínculos continuam após o convite vencer.</p>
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
