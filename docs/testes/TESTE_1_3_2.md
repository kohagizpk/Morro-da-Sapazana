# 1.3.2 · Canais de texto no desktop

## O que mudou

- Ao abrir um servidor, a coluna ao lado da faixa mostra os canais de texto reais, na ordem da API. Na janela estreita (até 760 px) a mesma lista aparece nos detalhes do servidor. Só uma lista existe na tela por vez.
- Estados: carregando, lista vazia ("Sem canais de texto"), erro com **Tentar novamente** e "Servidor indisponível ou sem permissão" com **Atualizar servidores**. O botão de setas circulares ao lado do título **Canais de texto** atualiza a lista. O app não consulta sozinho de tempos em tempos.
- Clicar num canal mostra o nome dele no topo da área principal. **Voltar aos detalhes** devolve os detalhes do servidor, com **Convites**, e o foco volta ao canal.
- Só o dono vê o **+** pequeno ao lado de **Canais de texto**. O nome acessível é "Criar canal de texto", diferente do **+** grande da faixa, que cria servidor.
- No formulário, Enter cria e Escape cancela. O contador conta emojis como 1 caractere. O nome vai como foi digitado, sem `#` acrescentado. Um nome repetido mostra o erro junto ao campo e mantém o texto. Se a resposta se perder, o app pede **Atualizar lista** antes de deixar criar de novo.
- Os canais ficam só na memória. Sair, trocar de conta ou expirar a sessão apaga a lista.

## Testar com duas contas no mesmo PC

Abra dois terminais na raiz do projeto, onde fica `ROADMAP.md`. Se estiver usando o servidor habitual, encerre-o no terminal dele antes. Feche também o desktop anterior.

### Terminal 1

```bash
node --conditions=sapazana-fonte docs/testes/servidor-teste-1-3-2.mjs
```

Espere **API de teste pronta**. Se aparecer "Porta 3000 ocupada", pare aqui. O script cria um banco temporário com dados fictícios e não abre o banco pessoal:

- `ana_teste`: dona de **Morro dos Sapos 🐸**, com 25 canais (inclui um nome com 64 emojis e um nome comprido), e de **Jogatina**, sem canais;
- `bia_teste`: membro do Morro, pelo convite;
- `caio_teste`: sem servidores.

### Terminal 2

```bash
npm run dev:desktop
```

A senha das três contas é `Senha ficticia 123`.

1. Entre como `ana_teste`. Na coluna ao lado da faixa aparecem os canais do Morro. Role até o fim: os nomes longos terminam em "…" sem empurrar a coluna. Clique em **Jogatina** e confira "Sem canais de texto". Volte ao Morro.
2. Use Tab até o **+** pequeno ao lado de **Canais de texto** e pressione Enter. Digite `geral` e Enter: aparece "Já existe um canal com esse nome neste servidor." e o texto continua no campo. Troque por `anúncios 📣` e Enter. O canal aparece uma vez no fim da lista, destacado, e o nome vai para o topo.
3. Abra o formulário de novo, digite algo e pressione Escape. O formulário fecha e o foco volta ao **+**.
4. Escolha um canal e troque o tema. O canal continua selecionado. Clique em **Voltar aos detalhes** e confira **Convites**.
5. Diminua a janela até a coluna sumir. A lista passa para os detalhes do servidor. Escolha um canal e use **Voltar aos detalhes**: a lista volta e o foco fica no canal.
6. Saia pelo ícone no pé da faixa. Entre como `bia_teste`. A lista aparece, sem o **+** de canal e sem **Convites**.
7. Saia, entre como `ana_teste`, crie o canal `novidades`, saia de novo e entre como `bia_teste`. O canal novo aparece para a membro. Com a conta já aberta, um canal criado por outra pessoa só aparece depois do botão de atualizar ao lado de **Canais de texto**.
8. Entre como `caio_teste`: nenhum servidor, nenhuma lista de canais.
9. Feche o app. No terminal 2 use Ctrl+C se necessário. No terminal 1 use Ctrl+C e aguarde **Banco de teste apagado.**

### Resultado esperado

Tudo como descrito acima, sem mensagens de exemplo nem campo de envio. Nada fica salvo: ao reabrir o app, só o tema permanece.

## Testes automáticos

Na raiz do projeto:

```bash
npm run test:desktop
```

Resultado esperado: `tests 320`, `pass 320` e `fail 0`. Os testes novos estão em `apps/desktop/test/canais.test.ts` e `apps/desktop/test/canais-integracao.test.ts`.

### Limpeza

É automática. O teste de integração abre o servidor de verdade numa porta sorteada (nunca a 3000), com um banco numa pasta temporária (`sapazana-teste-…`) que é apagada no fim.

## O que os testes cobrem

- Cliente da API: URL só com UUID (recusa antes do fetch), corpo só com `{ name }` sem `#`, token só no cabeçalho, ordem da API, campos extras descartados. A lista inteira é recusada com canal de outro servidor, ID repetido, nome fora das regras (espaço nas pontas, 65 pontos de código, quebra de linha, vazio), data impossível ou formato errado. 64 emojis são aceitos. Status 201, 401, 404, 409 e 500.
- Gerenciador: uma leitura por abertura (mesmo com StrictMode), atualização mantendo a lista na tela, sequência A, B, A com respostas fora de ordem, leitura atrasada que não apaga a criação confirmada, clique duplo com um POST só, conflito, recusa, 404 (fica "sem acesso"), criação incerta que bloqueia até uma atualização bem-sucedida (inclusive quando a primeira falha e ao trocar de servidor), sessão recusada na leitura e na criação, troca de conta com resposta atrasada da anterior.
- Integração com o servidor real: dona cria em dois servidores (o mesmo nome vale nos dois), membro que entrou por convite só vê o canal novo depois de atualizar e recebe 404 ao tentar criar, terceira conta recebe 404, emoji composto, 64 e 65 pontos de código, conflito e saída.

## Verificações da implementação inicial

A revisão posterior acrescentou o [teste de privacidade com as mesmas contas](TESTE_PRIVACIDADE.md). Faça as exclusões de teste por último.

- `npm run typecheck`, `npm run test:server` (300/300), `npm run test:desktop` (320/320), `npm run build` e `git diff --check` passaram no Artix Linux.
- O Biome não aponta nada nos arquivos novos, que foram os únicos formatados por ele. Nos arquivos alterados continuam só os 3 avisos que já existiam antes.
- No Chromium (navegador do app Claude, com a interface do `vite` e a API isolada acima), em 1024 × 720 e 320 px, nos temas escuro e claro: lista sem rolagem lateral, conflito com o nome preservado e foco no campo, criação com o canal selecionado e foco no título, Escape devolvendo o foco ao **+**, tema preservando a seleção, **Voltar aos detalhes** nas duas larguras, membro sem **+** e sem **Convites**, e um único GET de canais por abertura.

## Validação manual no Linux

A criadora confirmou a criação de canal, as permissões de convites e a visualização de canais pela conta de membro sem permissão para criar. Também confirmou os temas claro e escuro, a cópia dos dados, a exclusão de caio_teste e o bloqueio da exclusão da dona de uma comunidade com outros membros.

## Limites

- A interface ainda não foi testada manualmente no Windows. O CI executa verificações automáticas nos dois sistemas.
- Os estados de falha de rede e resposta incerta foram testados só nos testes automáticos, não na tela.
- A revisão posterior definiu o limite de 200 canais por servidor. Ainda falta rolagem automática até o canal selecionado ao trocar de largura.
