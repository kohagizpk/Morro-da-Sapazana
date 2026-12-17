# Prompt 22 · 1.2.4 · Convites no desktop

Após publicar a 1.2.3, leia RULES.md, ARCHITECTURE.md, ROADMAP.md, docs/PENDENCIAS.md e os roteiros TESTE_1_2_2.md e TESTE_1_2_3.md em docs/. Confira o Git e o contrato em apps/server/src/convites.ts. Preserve alterações alheias e docs/DECISAO_HOSPEDAGEM_E_WEB.md. Faça apenas a 1.2.4 no desktop, testes e roteiro. Sem mudanças na API, banco, dependências, permissões, CSP, Rust ou mídia.

## Experiência

- Preserve a faixa aprovada de bolinhas, a coluna exclusiva de canais de texto e voz e o perfil no rodapé. Não reintroduza uma lista lateral de nomes. Mantenha o botão + para criar servidor. Adicione outra ação com ícone distinto, dica e nome acessível “Entrar com convite”. Ela também deve estar disponível quando a lista estiver vazia e em janela estreita.
- Ao entrar, permita colar manualmente o código e confirmar com Enter ou botão. Remova apenas espaços externos, respeite maiúsculas e minúsculas. Não leia a área de transferência automaticamente. Após sucesso, selecione o servidor e mostre a visão geral. Garanta uma só bolinha por UUID, inclusive para quem já participava. Preserve propriedade, ordem e distinção de servidores homônimos. Evite que leituras antigas apaguem o servidor recém-adicionado.
- Só para o dono, mostre “Convites” na visão geral do servidor. Permita gerar, copiar e revogar. Explique que o convite funciona para várias pessoas por 24 horas. Mostre o código apenas no resultado da criação e avise que não será possível recuperá-lo ao fechar. Botão “Copiar código” por clique explícito. Se a WebView negar a cópia, permita selecionar e copiar manualmente, sem anunciar sucesso falso. Não altere permissões.
- Liste convites ativos com criação e vencimento em horário local, permitindo distinguir convites simultâneos por uma referência curta do ID administrativo. Cada linha permite revogar o convite certo com confirmação. Informe que os membros atuais ficam. Atualize a lista depois de revogar. Não ofereça copiar um código antigo.
- Textos em português, temas claro e escuro, componentes existentes e teclado. Preserve foco, Escape e retorno ao acionador. Não deixe Enter enviar duas vezes. Mostre carregamento, vazio, erro e nova tentativa. Sem botões fictícios, chat ou criação de canais.

## API e sessão

- GET e POST /servers/:serverId/invites, POST /servers/:serverId/invites/:inviteId/revoke (204 sem JSON) e POST /invites/accept com apenas { code }. Para gerar e revogar, envie {} se usar Content-Type application/json. Confira os formatos de resposta em execução e reutilize o cliente e o gerenciador de sessão.
- Token somente no gerenciador. Código só em memória durante o uso. Nada de URLs com códigos, logs, persistência local, capturas com códigos legíveis ou leitura automática do clipboard. Limpe campos e resultados ao fechar, mudar de servidor, sair, perder a sessão ou trocar de conta. Ignore respostas tardias. Um alerta de tempo limite precisa deixar claro que a ação pode ter ocorrido. Não repita POST automaticamente. Ofereça consultar a lista correspondente. Se a resposta da geração se perder, o código não é recuperável.
- Trate 401 com o fluxo de sessão atual. Para 404 ao entrar, use a mesma mensagem para código inválido, expirado ou revogado. Trate separadamente 404 administrativo. Em 429, respeite Retry-After com bloqueios distintos para geração e entrada por conta, sem reiniciar o tempo ao trocar de servidor ou fechar o painel. Não confie no relógio do cliente para autorizar entradas.

## Validação

- Testes automatizados, inclusive integração com API isolada, banco temporário e contas fictícias. Confira conta A dona, B entrando duas vezes e C tentando entrar após revogação. Verifique que B permanece membro e não administra convites. Confira também dono entrando novamente, múltiplos convites, 204, 401, 404, 429, envio duplo, rede interrompida, respostas atrasadas, troca de conta e reabertura. Nenhuma leitura do banco pessoal ou encerramento de processos de terceiros.
- Rode npm run typecheck, npm run test:desktop, npm run test:server, npm run build e git diff --check. Se algo falhar, registre o teste e a causa. Teste a interface nos dois temas e em janela estreita. Compare com docs/teste-1-2-2/8-canais.png. Diferencie Chromium, Tauri Linux e Windows.
- Escreva docs/TESTE_1_2_4.md com comandos copiáveis e um roteiro para a criadora testar em um PC, alternando contas sem reiniciar a API. Inclua os passos essenciais da 1.2.2, cópia manual se necessária e limpeza exclusiva da pasta desta execução. Não use remoção com curingas.
- Entregue relatório, capturas sem segredos e comandos para testar. Aguarde revisão sem marcar o roadmap, sem commit ou push da 1.2.4. Não comece a 1.3.
