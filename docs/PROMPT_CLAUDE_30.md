# Prompt 30 · 1.3.4b · Conversa em tempo real no desktop

Você é o Programador. Trabalhe somente na 1.3.4b. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, PRIVACIDADE.md, docs/PENDENCIAS.md e os roteiros 1.3.3b e 1.3.4a. Confira git status -sb e git log -3 --oneline. A 1.3.4a já está no diretório de trabalho e pode estar sem commit. Preserve integralmente as alterações do servidor, os testes da Chefe, os documentos anteriores e docs/DECISAO_HOSPEDAGEM_E_WEB.md.

## Resultado esperado

Ana e Bia abrem o mesmo canal em duas janelas. Ana manda uma mensagem e Bia a vê sem clicar em Atualizar. Cada janela mostra uma cópia. Quem está lendo acima mantém a posição. Quem está escrevendo mantém foco, seleção e rascunho. Caio, sem acesso, não recebe a conversa.

## Conexão e sessão

1. Examine apps/desktop/src/sessao.ts, conversa.ts, api.ts, App.tsx, componentes/Conversa.tsx, componentes/TelaServidores.tsx, packages/shared/src/index.ts e apps/server/src/tempoReal.ts. Reutilize os gerenciadores existentes. Isole o cliente WebSocket em TypeScript testável com transporte injetável. Use WebSocket nativo, sem dependências novas. Na CSP de tauri.conf.json acrescente somente ws://127.0.0.1:3000 a connect-src. Mantenha todas as restrições e permissões.
2. Use WS_CAMINHO e o endereço da API local para conectar a ws://127.0.0.1:3000/ws. No máximo uma conexão por sessão da janela, inclusive em StrictMode. No open, o gerenciador de sessão envia uma única vez {type:"auth",token} dentro de 5 s. Mantenha o JWT privado no gerenciador. Nunca exponha em React, URL, subprotocolo, cookies, armazenamento, registros, erros ou capturas. Não renove o prazo. O navegador responde ao ping.
3. Use ComandoWs, EventoWs e constantes compartilhadas. Valide em execução tipo, campos exatos, tamanho em bytes e UUIDs dos eventos recebidos. Diante de quadro inválido, interrompa o tempo real com segurança. Não exiba texto bruto da rede.
4. Após auth.ok envie subscribe com serverId e channelId do canal de texto aberto. Trocar de canal substitui a inscrição. Ao sair da conversa use unsubscribe e trate unsubscribe.ok. Espere uma confirmação por vez e consolide trocas rápidas pelo último destino desejado. Respeite 20 comandos em 10 s. Identifique a geração da sessão, conexão e conversa. Ignore respostas antigas, inclusive em A-B-A, saída, expiração e troca de conta. Remova listeners, timers, leituras e sockets ao encerrar.
5. Para subscribe.error com not-found ou subscription.ended do canal atual, aplique o tratamento de acesso perdido do HTTP 404. Limpe dados privados e impeça que leituras antigas os restaurem. Fechamentos 4001 e 4003 da conexão atual seguem o fluxo de sessão recusada. Para interrupção de rede, 1001, 4002, 4008, 4029 ou 4030, mantenha o HTTP disponível. Mostre aviso discreto e opção manual de reconectar, sem repetição em ciclo. Diferencie falha de conexão e falha de sessão.

## Sincronização e leitura

- Em condições normais espere subscribe.ok antes do GET inicial. Defina prazos finitos para conexão e confirmações. Se o socket falhar ou travar, carregue por HTTP mesmo assim. Preserve Atualizar e o envio por POST. Ao reconectar, inscreva novamente e sincronize o histórico.
- message.created contém somente serverId, channelId e messageId. Use o GET existente para conteúdo, ordem e acesso. Sem polling. Agrupe rajadas. Se chegar novidade durante qualquer leitura, inclusive páginas anteriores, programe uma atualização ao terminar. Nenhum GET em paralelo para a mesma conversa. Evite repetição infinita em falhas e respeite 429.
- Coordene a atualização pós-POST com o aviso da própria mensagem, que pode chegar antes da resposta. Remova duplicatas por ID, preserve clientMessageId em tentativas e mantenha paginação e ordem. Não reenvie mensagens automaticamente. Se uma rajada ultrapassar a página, evite lacunas silenciosas. Preserve o trecho em leitura e ofereça acesso às novas mensagens.
- Role automaticamente só quando a pessoa estiver perto do fim. Acima, mantenha a mensagem visível na mesma posição e ofereça um botão acessível de novas mensagens. Preserve rascunho, foco, seleção, temas, janela estreita e movimento reduzido. Mantenha a faixa de ícones e a coluna de canais.

## Verificação e entrega

- Teste com socket simulado e relógio controlado. Cubra ordem auth/subscribe/GET, comandos agrupados, eventos inválidos e duplicados, avisos durante GET e POST, paginação, troca rápida, perda de acesso, expiração, troca de conta, falha e retomada manual, limpeza e StrictMode. Inclua teste que conta leituras sem eventos.
- Faça integração com API real em 127.0.0.1, porta 0, banco temporário e contas fictícias. Teste duas contas no mesmo canal, terceiro sem acesso, outro canal e duas janelas da mesma conta. Não altere origens permitidas. Para testar a interface use ambiente isolado com a origem de desenvolvimento permitida. Não use o banco da criadora nem encerre processos alheios. Limpe recursos em finally.
- Crie docs/TESTE_1_3_4B.md com comandos copiáveis para um único PC. Confira se docs/servidor-teste-1-3-3b.mjs atende. Use Tauri via npm run dev:desktop e navegador em http://127.0.0.1:1420 com outra conta. Explique como conferir atualização, rascunho, leitura acima, troca de canal e saída. Se a porta estiver ocupada, pare o roteiro antes de usar qualquer API desconhecida. Informe como encerrar e verificar a limpeza.
- Rode npm run typecheck, npm run test:desktop, npm run test:server, npm run build, npm audit --omit=dev, Biome nos arquivos aplicáveis e git diff --check. Base após revisão da 1.3.4a de 331 testes do servidor e 343 do desktop. Separe resultados simulados, Chromium, Tauri Linux e Windows. Declare o que ficou sem teste.
- Não altere servidor, banco, protocolo, Rust, dependências ou lockfile. Se encontrar incompatibilidade, relate com reprodução. Deixe reconexão automática e testes prolongados para 1.3.5. Sem presença, DMs, mídia ou nuvem. Pare para revisão sem marcar roadmap, commit ou push.
