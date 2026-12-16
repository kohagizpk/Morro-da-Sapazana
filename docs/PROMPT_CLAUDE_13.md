# Prompt 13 · 1.1e.2 — Primeiro teste de áudio seletivo no Linux

Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, a pendência 17 de docs/PENDENCIAS.md e docs/TESTE_1_1E_1.md. Confira o estado do Git. Comece após o commit da 1.1e.1. Preserve docs/DECISAO_HOSPEDAGEM_E_WEB.md fora do Git.

## Uma entrega nesta rodada

Prove que o diagnóstico de desenvolvimento consegue medir o áudio de um aplicativo escolhido no PipeWire sem incluir o som do próprio Sapazana. O experimento isolado com dois tons já foi feito. O avanço agora é usar um fluxo de reprodução selecionado e a própria interface de desenvolvimento do Tauri. Preserve a prévia de vídeo pelo portal que funcionou com npm run dev:desktop. Não altere a produção, o servidor, o banco, o Windows nem implemente chamadas ou transmissão em rede.

1. Inspecione o código existente e escolha a menor integração viável. Isole a lógica nativa em Rust apenas no Linux em desenvolvimento, sem exigir scripts de /tmp, plugins modificados, sudo ou flags gráficas. Explique e justifique qualquer dependência nova. Não abra permissões genéricas ou execução arbitrária de comandos.
2. No diagnóstico, ofereça uma ação explícita para listar fluxos de reprodução de aplicativos. Não liste microfones, monitores da saída geral ou o próprio Sapazana e seus subprocessos como fontes da Live. Mostre apenas informações mínimas para a escolha local. Se não puder diferenciar uma fonte com segurança, recuse e explique. Não suponha que a janela escolhida no portal identifica o fluxo de áudio.
3. Exija escolha e confirmação antes de iniciar. Mantenha o áudio normal nos fones. Mostre um medidor da trilha candidata da Live, indicador ativo e Parar. Não reproduza a captura localmente. Não grave, transmita ou registre áudio, nomes ou IDs. Não envie áudio bruto ao React. Use só medições agregadas.
4. Quando a fonte sumir, mudar de identidade ou ficar ambígua, interrompa a captura e avise. Nunca passe para o áudio geral ou selecione outro aplicativo sozinho. Teste também troca de saída, reutilização de ID, cancelamento e limpeza ao voltar e fechar. Preserve configurações, volumes e conexões do sistema.
5. Para representar a voz recebida, permita que a criadora acione e interrompa um som de teste baixo e curto no próprio Sapazana, com aviso antes de tocar. Não reproduza nada por conta própria. Sem chamada real nesta rodada.

## Como comprovar o resultado

- Automatize com PipeWire isolado e fontes sintéticas usando o mesmo caminho seletivo do protótipo. Comprove que a saída local recebe os dois tons e que a captura recebe apenas o escolhido. Com a fonte escolhida em silêncio e o outro tom ativo, a captura deve ficar silenciosa. Informe medições e tolerâncias. Não toque em dispositivos reais da criadora nem modifique a sessão de áudio pessoal.
- Rode typecheck, testes do desktop e Rust, testes do servidor isolados, build e git diff --check. Confirme que o diagnóstico e os comandos nativos de teste ficam fora da produção.
- Crie docs/TESTE_1_1E_2.md com passos para a criadora testar no Wayland usando fones e um aplicativo com áudio não privado. Diferencie pausa com fluxo ativo de fechamento da fonte. Registre separadamente o que foi simulado, o que foi medido e o que falta testar em X11 e entre dois PCs.
- Não marque 1.1e.2, 17 ou 17a como concluídas. Um medidor local ainda não comprova uma chamada entre duas pessoas. Sem commit ou push desta rodada. Pare e relate resultados, limitações e arquivos.
