# 1.5b · Proxy, chave dos tokens, backup e carga

## O que mudou no servidor

- **Chave dos tokens fixa (pendência 14).** O piloto exige `SAPAZANA_JWT`: 64 caracteres hexadecimais, diferente de `SAPAZANA_PILOTO`. As sessões sobrevivem ao reinício. Localmente, a chave continua sorteada a cada início.
- **IP real atrás do proxy (pendência 15).** Sem configuração, todos os acessos chegam com o IP do proxy e dividem o mesmo limite de login e cadastro, então um abuso bloquearia todo mundo. `SAPAZANA_PROXIES` recebe os endereços do proxy: IP, faixa CIDR ou `uniquelocal`. Só uma conexão vinda deles tem o `X-Forwarded-For` lido, e só a entrada que o proxy acrescentou. O que o cliente escreve no cabeçalho é ignorado.
  - Contagem de saltos não é aceita. O Fastify a recusa porque ela não confere quem conectou.
  - Faixas que incluem a internet inteira (`0.0.0.0/0`) são recusadas.
- **Rota `/piloto/rede`.** Existe só no piloto e exige o segredo. Mostra o IP visto, o endereço que conectou e os cabeçalhos de encaminhamento da própria requisição.
- **Backup (pendência 20).** Uma cópia ao iniciar e outra a cada 24 h, em `dados-piloto/backups/`, guardando as 7 mais recentes.
  - A cópia usa a API de backup do SQLite, segura com o banco aberto em WAL. Cada cópia vira um arquivo único e passa pelo `integrity_check` antes de ganhar o nome final.
  - Limite: a cópia fica no mesmo disco. Baixe pelo snapshot do painel até haver armazenamento externo (R2).
- **Restauração.** `node apps/server/dist/restaurar.js <cópia> <destino>`, com o servidor parado. A cópia é conferida antes e o banco restaurado depois. O comando recusa sobrescrever um banco existente: mova o atual para outra pasta antes.
- **Autenticação do WebSocket na primeira mensagem.** Já valia e foi confirmada na 1.5a. Nada mudou.

## Testes automáticos

`apps/server/test/publicacao.test.ts`:

- Com o proxy confiável, o limite de um IP não bloqueia outro, e um IP forjado no cabeçalho não muda a identidade.
- Quem conecta direto, sem passar pelo proxy, não escolhe o próprio IP pelo cabeçalho.
- Sem proxy configurado, todos dividem o limite. Esse caso documenta o problema.
- Configurações perigosas ou inválidas são recusadas.
- `/piloto/rede` só funciona no piloto e com o segredo.
- O token vale depois de reiniciar com a mesma chave e não vale com outra.
- O backup é feito com o banco aberto, mantém 7 cópias, e a restauração tem login funcionando. Uma conta criada depois da cópia não aparece na restauração.
- Um arquivo que não é banco é recusado.

Também passou no piloto local, compilado: início com backup conferido, modos `criar`, `rede` e `carga`, e restauração pela linha de comando, incluindo a recusa de sobrescrever.

## Passos na Square Cloud (feitos pela dona da conta)

1. Gere um segredo novo para os tokens no seu terminal e guarde no gerenciador de senhas:

   ```bash
   node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
   ```

   Salve como `SAPAZANA_JWT` nas variáveis de ambiente da aplicação. Sem ela, a versão nova não inicia.
2. Gere um ZIP novo com `bash scripts/empacotar-piloto-square.sh <arquivo.zip>` e faça o commit/upload no painel. Nos logs, confira “Piloto pronto … proxies confiáveis: nenhum” e “Backup conferido”.
3. Descubra o endereço do proxy:

   ```bash
   read -rs SAPAZANA_PILOTO; export SAPAZANA_PILOTO
   node scripts/testar-piloto-square.mjs https://seu-subdominio.squareweb.app rede
   ```

   Anote `remoto` e `xForwardedFor` e me envie esses dois campos. Se `remoto` for um IP privado (10.x, 172.16–31.x, 192.168.x ou `fc00::/7`), o valor provável é `SAPAZANA_PROXIES=uniquelocal`. Eu confirmo antes de você salvar.
4. Depois de salvar `SAPAZANA_PROXIES` e reiniciar, rode `rede` de novo. `ip` deve ser o seu IP público.
5. Carga leve: rode `carga` e anote os tempos. No painel, anote memória e CPU durante o teste. Espere 15 minutos antes de repetir, por causa do limite de login por IP.
6. Restauração de verdade: baixe um snapshot, extraia `dados-piloto/backups/` e rode `restaurar.js` numa pasta nova no seu PC. Depois suba o servidor local apontando para o banco restaurado e entre com a conta fictícia.

## Resultado na Square Cloud (2026-12-18)

- Envio pela CLI (`squarecloud commit <appID> --file <zip> --snapshot --restart`). O `empacotar-piloto-square.sh <zip> <subdominio>` mantém o endereço do piloto.
- `SAPAZANA_JWT` e `SAPAZANA_PILOTO` são definidos sem aparecer na tela por `scripts/definir-jwt-square.mjs` e `scripts/trocar-segredo-piloto-square.mjs <appID>`. O segundo guarda o segredo em `~/.config/sapazana/piloto.key` (só o dono lê), de onde `testar-piloto-square.mjs` lê quando a variável de ambiente não existe.
- Proxy: `remoto` = `172.20.0.1`, então `SAPAZANA_PROXIES=172.20.0.0/16`. Depois disso, `/piloto/rede` devolve o IP público real em `ip`.
- Início: "Piloto pronto … proxies confiáveis: 172.20.0.0/16" e "Backup conferido".
- Carga (um IP, 512 MB): 8 logins simultâneos com mediana de 806 ms e máximo de 925 ms; 50 leituras com mediana de 351 ms. HTTP, Argon2id, SQLite e WSS confirmados.

- Restauração real: `squarecloud app file read /dados-piloto/backups/<cópia>.sqlite --app <appID> -y -o <arquivo>` baixa a cópia (172 KB). `restaurar.js` a conferiu e restaurou num destino novo; o piloto local subiu sobre ela, o login da conta fictícia deu 200 e a comunidade fictícia estava lá.
- Snapshots da Square (`app snapshot`) só criam e restauram dentro da plataforma; não há download pela CLI. Para ter a cópia na sua máquina, use `app file read` nos backups.

## 1.5c · Servidor aberto ao público (2026-12-18)

- `SAPAZANA_ABERTO=sim` (e só esse valor) faz o piloto dispensar o segredo `x-sapazana-piloto`. Sem a variável, continua fechado. Em modo aberto `SAPAZANA_PILOTO` é opcional e `/piloto/rede` não existe.
- Está ligado na aplicação desde o envio com o snapshot `f67d292b-1cc5-4bf9-8513-d2efb8af223b`. Para voltar a fechar: `squarecloud app env set SAPAZANA_ABERTO=nao --app <appID>` e reiniciar.
- Proteções que seguem valendo: limites de cadastro e login por IP, tokens com chave fixa, CORS e validação.
- Não há convite obrigatório para criar conta. Qualquer pessoa com o endereço pode se cadastrar.
- Para usar o app: `VITE_API_URL=https://sapazana-piloto-9c27ad6b.squareweb.app` no build; a CSP do Tauri já aceita esse endereço.

## Operação do piloto aberto

- Cadastro: 5 contas por hora por IP (antes, 10 a cada 15 min). Só vale na Square depois de um novo envio.
- `node scripts/baixar-backups-square.mjs <appID> [pasta]` baixa, confere e guarda em `~/sapazana-backups` (modo 700) as cópias que ainda não estão aqui. Rode de vez em quando, até haver cópia automática para fora.
- `node scripts/vigiar-piloto-square.mjs <url>` faz uma checagem de `/health` e sai com erro se o piloto não responder. Serve para tarefa agendada.

## Pendente

- Cópia automática fora da instância (R2).
- Medir com mais de um IP (outra rede) que um bloqueio não afeta o outro. Essa parte faz parte da 1.5c.
