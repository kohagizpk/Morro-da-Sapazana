# 1.2.4 · Convites no desktop

## Testar com três contas no mesmo PC

Abra dois terminais na raiz do projeto, onde fica ROADMAP.md. Se estiver usando o servidor habitual, encerre-o no terminal dele antes. Feche também o desktop anterior. Não apague pastas de outras execuções.

### Terminal 1

```bash
node --conditions=sapazana-fonte docs/testes/servidor-teste-1-2-4.mjs
```

Espere **API de teste pronta** antes de continuar. Se aparecer “Porta 3000 ocupada”, pare aqui. O script prepara três contas fictícias num banco temporário, dentro da própria instância do teste. Não usa o banco pessoal. Mantenha este terminal aberto enquanto troca de conta.

### Terminal 2

```bash
npm run dev:desktop
```

Use a senha fictícia `Senha ficticia 123` para as três contas. Copiar um convite substitui o conteúdo da área de transferência. Não envie o código pelo chat nem o mostre em capturas.

1. Entre como `ana_teste`. Veja três bolinhas, incluindo dois servidores com o mesmo nome. Troque de servidor, confira as seções de texto e voz e volte ao primeiro. Abra Minha conta pelo rodapé e volte pela bolinha.
2. Use **+** para criar um servidor com nome de sua escolha. Confira se ele fica selecionado. No teclado, use Tab até **Convites**, Enter para abrir e Escape para fechar. O foco deve voltar ao botão.
3. Abra **Convites** e clique em **Gerar convite**. Copie o código. Se a cópia falhar, selecione o código e pressione Ctrl+C. Guarde-o para os próximos passos. Ao fechar e reabrir o painel, confira se a lista exibe apenas referência e horários. A referência curta não serve para entrar.
4. Saia da conta pelo ícone no pé da faixa, sem fechar o terminal 1. Entre como `bia_teste`. Confira a lista vazia e escolha **Entrar com convite**. Cole com Ctrl+V e pressione Enter. A comunidade deve ser selecionada, com papel de membro e sem administração de convites.
5. Use o ícone de ingresso abaixo do + para entrar com o mesmo código. A lista deve continuar com uma bolinha. Troque o tema e diminua a janela para conferir a navegação.
6. Volte para `ana_teste`, selecione o servidor criado e abra **Convites**. Escolha **Revogar**, cancele e confira que o convite continua ativo. Repita e confirme. O convite deve desaparecer.
7. Entre como `caio_teste` e tente o código revogado. Espere “Convite inválido, vencido ou revogado.”. Volte para `bia_teste` e confirme que continua membro.
8. Feche o app. Encerre o terminal 2 com Ctrl+C se necessário. No terminal 1 use Ctrl+C e aguarde **Banco de teste apagado.** Somente a pasta dessa execução será removida.

## Verificações da implementação

- 305 testes de desktop e 274 do servidor passaram. Incluem integração com três contas, revogação, adesão repetida, bloqueios separados, troca de conta e respostas atrasadas. Compilação, tipos e git diff --check passaram.
- Automação com API e banco temporários em rede isolada. Chromium com a interface compilada e Tauri Linux compilado com WebKitGTK em Wayland virtual. Ambos validaram geração, cópia pelo botão, alternativa manual com falha simulada da área de transferência, entrada repetida, revogação, recusa da terceira conta e permanência da segunda. O teste usou o valor do campo para simular colagem. Conferir Ctrl+V no sistema real.
- Em ambos, Enter abriu o painel e o foco voltou após Escape e fechamento pelo botão. Simulações de perda de resposta e de 429 confirmaram um único POST no envio duplo e o bloqueio ao reabrir o painel.
- [Painel escuro](teste-1-2-4/painel-webkit.png), [entrada](teste-1-2-4/entrada-webkit.png) e [revogação no claro](teste-1-2-4/revogar-webkit.png) no Tauri Linux. [Janela estreita](teste-1-2-4/estreita-chrome.png) no Chromium. Somente dados fictícios, sem códigos de entrada.
- A criadora confirmou o fluxo de convites no Linux. A validação no Windows continua pendente. O teste não pressupõe comunicação pela internet.
