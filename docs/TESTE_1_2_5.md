# 1.2.5 · Manutenção da API local

## O que mudou

- Rotas que não existem respondem 404 com `{"erro":"Rota não encontrada."}`, sem repetir o endereço pedido. Os 404 próprios dos convites continuam iguais.
- Toda resposta da API leva `X-Content-Type-Options: nosniff`, inclusive erros, 404 e preflight do CORS.
- Prazos HTTP finitos: 30 s para o cliente enviar a requisição inteira e 60 s de conexão parada durante uma requisição. Conexões ociosas entre requisições continuam com o prazo de 72 s do Fastify.
- Ctrl+C, SIGTERM e falha ao abrir a porta passam pelo mesmo encerramento. Um segundo Ctrl+C só mostra um aviso e o banco fecha uma vez. Respostas enviadas durante o encerramento fecham a conexão, então o servidor não fica esperando 72 s por um cliente parado.
- README.md na raiz, `.nvmrc` com 26.15.0 e `engines.node` `>=26.15.0 <27`.

## Teste rápido

Este teste só lê `/health` e uma rota inexistente. Ele usa o servidor habitual e não cria contas. Se o servidor já estiver aberto em outro terminal, use esse mesmo.

### Terminal 1 · na pasta raiz

```bash
npm run dev:server
```

Espere `Servidor pronto em http://127.0.0.1:3000`.

### Terminal 2 · na pasta raiz

Linux:

```bash
curl -i http://127.0.0.1:3000/health
```

```bash
curl -i "http://127.0.0.1:3000/rota-que-nao-existe?teste=1"
```

Windows (cmd ou PowerShell): os mesmos comandos, trocando `curl` por `curl.exe`.

### Resultado esperado

1. Primeiro comando: `HTTP/1.1 200 OK`, uma linha `x-content-type-options: nosniff` e o corpo `{"status":"ok"}`.
2. Segundo comando: `HTTP/1.1 404 Not Found`, a linha `x-content-type-options: nosniff` e o corpo `{"erro":"Rota não encontrada."}`. O texto `rota-que-nao-existe` não deve aparecer na resposta.
3. No terminal 1, aperte Ctrl+C. Deve aparecer `Recebido SIGINT. Encerrando o servidor…` e o terminal volta ao prompt em até 1 ou 2 segundos.
4. Opcional: abra o servidor de novo e aperte Ctrl+C duas vezes bem rápido. Pode aparecer `O servidor já está sendo encerrado. Aguarde…`. Não deve aparecer nenhuma linha começando com `Erro`.
5. Opcional, só se o desktop estiver instalado: com o servidor aberto, rode `npm run dev:desktop` e faça login. O app deve funcionar como antes.

### Limpeza

Nada a apagar. O teste não cria arquivos. O banco `apps/server/data/sapazana.sqlite` é o seu banco local e deve ficar onde está.

## Verificações da implementação

- Testes novos em `apps/server/test/api-geral.test.ts` e `apps/server/test/encerramento.test.ts`, com dados fictícios e bancos temporários: 404 genérico sem eco, 404 dos convites, nosniff em 200, 400, 401, 415, 429, 404 e preflight, CORS no 404, prazos do servidor efetivo, encerramento com requisição em andamento, encerramento normal, pedidos repetidos e falha simulada ao fechar.
- O teste de encerramento aguarda a chegada da requisição e a parada da escuta, sem pausas fixas. Na revisão inicial, o teste falhou (ficou preso) com a correção desligada e passou com ela.
- Processo real (`dist/server.js` e `src/server.ts`) numa cópia isolada do projeto, dentro de uma rede privada do Linux, sem tocar na porta 3000 do PC nem no banco pessoal: `/health`, 404, preflight, SIGINT, SIGTERM, sinais repetidos com requisição em andamento, porta ocupada (código 1 e o aviso de sempre). Um cliente que enviou cabeçalhos incompletos e outro que não enviou nada receberam `408 Request Timeout` após cerca de 30 s.
- Não houve teste manual no Windows.

## Limites conhecidos

- O Node confere os prazos a cada 30 s. Um cliente lento pode ser cortado entre 30 e 60 s depois de começar, não exatamente em 30 s.
- O encerramento ainda espera uma requisição que esteja chegando devagar, até o Node detectar o vencimento do prazo. A verificação periódica pode estender a espera além de 30 s.
- **Windows:** Ctrl+C no terminal funciona como no Linux. O Windows não envia SIGTERM: `taskkill /F` e o Gerenciador de Tarefas encerram o processo direto, sem o encerramento organizado. Fechar a janela do terminal também não garante o encerramento organizado. O SQLite protege o banco nesses casos, mas prefira sempre Ctrl+C.
- Prazos, proxy e conexões persistentes serão reavaliados no WebSocket (1.3) e na publicação do servidor (1.5).
