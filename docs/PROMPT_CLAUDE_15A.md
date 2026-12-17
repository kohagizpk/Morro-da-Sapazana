# Prompt 15A · 1.1e.4a — Atraso do monitor do PipeWire

Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, docs/PENDENCIAS.md, docs/PROMPT_CLAUDE_15.md e docs/TESTE_1_1E_4.md. Confira git status -sb. A criadora confirmou a Live local no Linux e no Windows. Preserve todo o trabalho da 4a em andamento e deixe docs/DECISAO_HOSPEDAGEM_E_WEB.md intacto.

## Única tarefa

Corrija a pendência 17d no diagnóstico Linux antes da 4b. Não abra portas, não inicie comunicação entre máquinas e não use a sessão pessoal do PipeWire. Mantenha Windows e produção fora da mudança.

Em apps/desktop/src-tauri/src/diagnostico_audio.rs, Portao::vigiado registra o primeiro retrato. Portao::liberar verifica a passagem do tempo e um retrato posterior. Um monitor atrasado pode ter eventos anteriores ainda na fila. Um retrato limpo posterior não exclui uma ligação transitória.

1. Escreva primeiro um teste determinístico com tempo simulado. Monitor iniciado em 0 ms, ligação indevida entre 10 e 70 ms, bloco em 40 ms, retrato limpo em 100 ms, tentativa de liberação em 200 ms e evento tardio em 250 ms. Hoje sai um bloco. Exija zero blocos indevidos. Teste também monitor congelado, encerrado, eventos inválidos e recuperação com nova autorização.
2. Garanta que cada lote só saia após confirmação ordenada de que os eventos relevantes foram processados. Avalie uma barreira de sincronização com os eventos do próprio PipeWire na mesma conexão ou outra garantia equivalente. Aumentar o tempo de espera ou exigir um evento arbitrário recente não resolve. Um grafo estável pode ficar sem mudanças por longos períodos. Se não conseguir provar a cobertura, suspenda a entrega com aviso, preserve o medidor local e relate a limitação. Não invente sucesso.
3. Confira a corrida entre retirar blocos da fila, encerrar e enviar. Teste uma fila com vários blocos e encerramento durante a entrega. Não retenha um bloqueio durante uma operação de envio que possa travar a parada.
4. No PipeWire privado, teste com tons sintéticos e atraso controlado no processamento de eventos. Confirme exclusão do tom indevido, continuidade do som autorizado em grafo estável, silêncio, limpeza e latência. Registre medições e limites no roteiro. Não grave áudio. Se precisar de nova dependência nativa, justifique e restrinja ao diagnóstico Linux.
5. Rode testes do desktop, Rust e servidor isolados, typecheck, build e git diff --check. Confira que a produção continua sem diagnóstico. Informe o teste que falhava antes e o resultado após a correção.

Sem commit, push ou marcação de conclusão. Não comece a 1.1e.4b. Entregue o relatório à Chefe.
