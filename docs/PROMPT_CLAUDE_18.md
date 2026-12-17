# Prompt 18 · 1.1d.2 · Editar perfil no desktop

Após publicar a 1.1d.1, leia RULES.md, ARCHITECTURE.md, ROADMAP.md, docs/TESTE_1_1D_1.md e docs/visual-v3/README.md. Confira o Git. Preserve a proposta docs/DECISAO_HOSPEDAGEM_E_WEB.md e as mudanças alheias. Trabalhe só no desktop e no roteiro desta etapa. Sem alterar servidor, banco, permissões, CSP, Rust, mídia ou dependências. Sem upload de imagens, chat ou servidores nesta etapa.

## Minha conta

- Reutilize TelaConta, o avatar padrão, a arte e os temas claro e escuro. Mostre nome de exibição, @, bio como texto simples com quebras de linha, data e saída. Adicione Editar perfil. Mantenha Sair disponível mesmo com erro de rede.
- Abra a edição na mesma tela com os dados atuais. Nome de exibição, usuário com @ visual fora do valor editável e bio multilinha. Explique junto ao @ que mudar esse campo muda o próximo login. Use Salvar e Cancelar. Cancelar descarta alterações sem PATCH. Salvar envia só campos alterados. Bloqueie envio duplicado e evite mandar um objeto vazio.
- Reutilize @sapazana/shared para validação, limites e contadores por pontos de código. Preserve emojis compostos. Não corte texto. Bio vazia apaga a bio. Use rótulos, navegação por teclado, foco visível, erros associados ao campo e anúncio acessível do resultado. Teste textos longos sem cortar conteúdo, janela estreita e os dois temas.

## API e sessão

- Use GET e PATCH /auth/me/profile com o cliente existente. Valide a resposta em tempo de execução. Mantenha o token privado no gerenciador, sem expor ao React, logs ou armazenamento. Preserve /auth/me, UUID e vencimento original. Depois de salvar, use o perfil confirmado pelo servidor e sincronize o username na sessão sem novo login.
- Preserve rascunho ao trocar tema, voltar à janela ou receber 409. Em 409, indique o conflito no @. Em 401 ou expiração, encerre a sessão. Cancele requisições ao sair, expirar ou trocar conta. Ignore respostas antigas, inclusive GET pendente após PATCH. Nunca mostre dados da conta anterior.
- Se a leitura falhar, permita tentar de novo. Se o PATCH perder a resposta, avise que a alteração pode ter sido aplicada. Ofereça consultar a situação antes de repetir. Não reenvie automaticamente. Não grave perfil ou rascunho em disco.

## Verificação

- Testes automatizados com dados fictícios, incluindo concorrência de respostas, sessão expirada, validação Unicode, troca de @, conflitos, bio apagada e falhas de rede. Integração com servidor isolado e banco temporário confirmado. Nunca use o banco pessoal. Não encerre processos alheios.
- Verifique salvar, cancelar, sair, reabrir, entrar pelo novo @ e persistência dos dados. Teste no Tauri Linux se possível. Registre separadamente o que rodou em navegador, Tauri e Windows.
- Rode npm run typecheck, npm run test:desktop, npm run test:server, npm run build e git diff --check. Prepare docs/TESTE_1_1D_2.md com comandos simples para a criadora testar sem tocar no banco pessoal, resultados esperados e limpeza. Entregue relatório. Pare sem marcar roadmap, commit ou push.
