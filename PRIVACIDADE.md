# Privacidade na versão local do Morro da Sapazana

Atualização de 17 de dezembro de 2026. Este aviso descreve a instalação local até a conversa nos canais de texto do desktop (1.3.3b). A operação pública ainda está em preparação. As mensagens só podem ser usadas com dados fictícios: ainda não use o chat com dados reais.

**Contato do projeto** — Julia, juliazpk@tutamail.com. O aplicativo usa o servidor local deste computador. Quem administra a instalação pode acessar o banco. Julia não recebe automaticamente contas ou dados de instalações independentes. Em outra instalação, peça também ao administrador a identificação do responsável, seus contatos e o aviso daquela operação.

## Informações e uso

- Ao criar uma conta você fornece o @ e a senha. O servidor cria um identificador e registra a data. Guarda uma representação protegida da senha com Argon2id para verificar o acesso. A sessão tem validade de 15 minutos e o aplicativo mantém o token em memória.
- Nome de exibição e bio personalizam seu perfil. A bio pode ficar vazia. Evite dados sensíveis e informações particulares de terceiros. Altere esses campos e seu @ em **Minha conta**.
- Para organizar comunidades, o servidor mantém nomes, datas, canais, propriedade e vínculos de participação. Membros podem consultar os canais do servidor. Quem recebe um convite válido pode entrar. O código aparece ao criá-lo e só sua impressão digital fica no banco.
- **Mensagens de texto.** O servidor guarda o texto, o canal, a data e a conta que enviou, para entregar a conversa às pessoas do servidor. Todos os membros atuais podem ler todo o histórico guardado do canal, inclusive quem acabou de entrar. Quem administra a instalação consegue ler o texto: não há criptografia de ponta a ponta. O aplicativo avisa isso ao entrar com convite e junto à caixa de envio, antes da primeira mensagem, e também em **Privacidade**. O histórico, os rascunhos e os envios sem confirmação ficam só na memória do aplicativo e somem ao sair da conta ou quando a sessão expira. A mensagem mostra seu @ e seu nome de exibição atuais; trocar o perfil muda o que aparece nas mensagens antigas.
- Para limitar abuso, o servidor usa IP ou identificador da conta em contadores temporários em memória. O aplicativo salva a preferência de tema no dispositivo. O código da API não registra o conteúdo das requisições no terminal.
- A versão local usa o SQLite no computador. O fluxo de conta não depende de hospedagem externa. A cópia manual, a área de transferência e os backups que você fizer ficam sob seu controle.

## Duração e controle

A conta permanece até a exclusão. Vínculos são removidos ao excluir a conta. Nesta versão local, cada mensagem fica guardada por 30 dias corridos desde o envio: depois disso some das leituras e é apagada ao iniciar o servidor e a cada 24 horas. Revogar um convite impede novas entradas, preservando os membros existentes. Convites valem 24 horas. O servidor descarta registros vencidos ou revogados há pelo menos sete dias ao iniciar e a cada 24 horas em execução.

Em **Minha conta → Privacidade e meus dados**, consulte e copie em JSON o último perfil e os vínculos carregados. Proteja sua cópia. A exclusão exige a senha atual e a confirmação EXCLUIR. A operação apaga a conta, as mensagens que você enviou em qualquer servidor e seus servidores sem outros membros, incluindo canais, convites e o histórico desses canais. Apagar um canal ou servidor apaga o histórico dele. A cópia em JSON ainda não inclui as mensagens. Se você possuir uma comunidade com outros membros, a exclusão é bloqueada por inteiro. Solicite atendimento para resolver a propriedade. Sair da conta só encerra a sessão local.

O descarte remove registros do banco ativo. Cópias externas, arquivos antigos e vestígios físicos no armazenamento não são eliminados por esse comando.

Para solicitar confirmação, acesso completo, correção, informações sobre compartilhamento, exclusão ou outros direitos aplicáveis, use o contato privado acima. Informe a instalação e o pedido. Nunca envie senha, token, convite, banco ou documentos em uma issue pública. O atendimento é gratuito e pode exigir confirmação de identidade proporcional ao pedido.
