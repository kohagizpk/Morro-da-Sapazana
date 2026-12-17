# Prompt 31 · 1.3.5 · Reconexão e recuperação de mensagens

Leia RULES.md, ROADMAP.md, ARCHITECTURE.md, PRIVACIDADE.md, docs/PENDENCIAS.md e os roteiros 1.3.4a e 1.3.4b. Confira git status -sb e git log -3 --oneline. Preserve as alterações locais, inclusive a correção da Chefe para a volta ao canal confirmado durante o limite de comandos. Trabalhe apenas na 1.3.5.

## Resultado esperado

Ana e Bia conversam. Só o WebSocket da Bia cai. Enquanto ela escreve, Ana envia mensagens. Ao voltar a conexão, Bia vê as mensagens uma vez, na ordem do servidor, sem clicar em Atualizar. Mantém o rascunho, foco e posição de leitura. Se tiver perdido o acesso, a conversa deve ser limpa.

## Implementação

1. Revise tempoReal.ts, sessao.ts, conversa.ts e os componentes envolvidos. Reutilize o WebSocket nativo, o relógio injetável, a fila de inscrições e o protocolo atual. Uma conexão e no máximo uma tentativa agendada por sessão.
2. Em falha transitória de rede, prazo ou fechamento 1001, tente novamente com espera crescente de 1, 2, 4, 8 e 16 segundos e pequena variação aleatória testável. Depois, deixe Reconectar manual disponível. Não reinicie o contador só porque a conexão abriu. Exija estabilidade após autenticação e confirmação do canal desejado. O clique manual cancela a espera anterior. Não crie tempestade de tentativas ao alternar foco, retomar da suspensão ou usar StrictMode.
3. Sem tentativa automática em erro de protocolo, quadro inválido, 4008, 4029 ou 4030. Preserve limites. Em 4001, 4003 ou 401 siga o encerramento da sessão. Nunca renove o prazo. Cancele timers e ignore respostas tardias ao sair, expirar, desmontar ou trocar de conta. Não mostre credenciais, dados da rede ou conteúdo de mensagens em logs. Mantenha toda a autenticação dentro do gerenciador existente.
4. Após auth.ok, inscreva somente o último canal desejado. Após subscribe.ok, sincronize pelo GET, mesmo se não chegar aviso. Se a pessoa mudou de canal enquanto estava offline, sincronize o novo. Trate subscription.ended, subscribe.error e 404 como perda de acesso. Não deixe uma resposta velha restaurar dados. HTTP continua utilizável durante a queda. Sem polling, sem repetir POST automático.
5. Teste lacunas maiores que uma página. Preserve o trecho em leitura e permita recuperar todas as mensagens por paginação sem buracos, duplicatas ou saltos silenciosos. Mantenha o agrupamento de avisos durante GET e POST, idempotência, 429 e a recuperação manual. Mostre estado discreto e acessível da reconexão nos dois temas, inclusive em janela estreita.

## Provas e entrega

- Use relógio e aleatoriedade controlados. Teste falhas repetidas, reconexão instável, clique durante a espera, fim das tentativas, conexão antiga, A-B-A, troca de conta, logout, expiração, perda de acesso e ausência de timers órfãos. Atualize testes de reconexão manual da 1.3.4b somente onde o requisito mudou. Preserve os demais cenários.
- Faça integração com API real em 127.0.0.1, porta 0 e banco temporário. Interrompa apenas o socket da Bia no ambiente de teste. Mantenha o processo e o JWT válidos. Ana envia durante a queda. Confira recuperação, outra conta sem acesso, remoção do vínculo e conta apagada. Teste reinício com chave diferente separadamente. Nesse caso o login pode ser solicitado. Sem rotas de teste no produto, sem acessar o banco pessoal e sem matar processos alheios.
- Crie docs/TESTE_1_3_5.md com roteiro para um único PC, comandos copiáveis e dados fictícios. Separe testes simulados, integração, Chromium, Tauri Linux e Windows. Explique como distinguir queda do socket e reinício do servidor.
- Rode npm run typecheck, npm run test:desktop, npm run test:server, npm run build, Biome nos arquivos alterados e git diff --check. Base de 360 testes desktop e 331 servidor. Relate falhas e limitações.
- Sem novas dependências, alterações de protocolo, servidor, banco, permissões, CSP ou Rust. Sem hospedagem, mensagens diretas ou presença. Pare para revisão sem commit, push ou marcação do roadmap.
