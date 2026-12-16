# Prompt 14 · 1.1e.3 — Medidor de áudio seletivo no Windows

Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, a pendência 17 e os roteiros 1.1e.1 e 1.1e.2. Confira o Git. Preserve docs/DECISAO_HOSPEDAGEM_E_WEB.md fora dos commits. A prova de vídeo em Xorg real segue pendente e não bloqueia este teste independente.

## Única entrega desta rodada

Reproduza no Windows x64 o teste local de áudio seletivo do diagnóstico Linux. A criadora usa dual boot. Prepare um jeito de testar sem instalar ferramentas de programação no Windows. Não implemente transmissão, login, rede, chamadas, acesso remoto ou mudanças na captura de vídeo do Linux.

- Examine primeiro os módulos e testes atuais. Reaproveite a interface, o bipe e os testes comuns. Mantenha a implementação nativa específica do Windows. Preserve o funcionamento no Linux. Não amplie a CSP nem as permissões gerais. Explique as dependências e limite-as ao alvo necessário.
- Consulte a [amostra oficial da Microsoft](https://learn.microsoft.com/en-us/samples/microsoft/windows-classic-samples/applicationloopbackaudio-sample/). A amostra indica build 20348 ou posterior. Detecte o suporte real e apresente uma limitação clara quando indisponível. Não presuma que todo Windows 10 seja compatível.
- Avalie WASAPI com ActivateAudioInterfaceAsync e PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE. Capture só a árvore escolhida. Nunca use a mistura da saída nem o modo de excluir o Sapazana de todo o áudio do sistema. Recuse o próprio Sapazana, WebView2 e fontes ambíguas. Explique que abas ou subprocessos podem compartilhar áudio.
- Liste fontes apenas por ação explícita, sem títulos privados. Exija escolha e confirmação. Vincule à identidade da fonte selecionada, proteja contra reutilização de PID e listas desatualizadas. Não grave, envie ou reproduza a captura. Mostre só níveis agregados e indicador de atividade. O bipe é opcional, curto, baixo e acionado pela pessoa.
- Ao perder a fonte ou a certeza da identidade, interrompa a medição e avise. Não mude de fonte automaticamente. Trate silêncio sem confundir com encerramento. Libere também na recusa, cancelamento, erro de consulta, navegação e fechamento. Ignore respostas tardias.
- O diagnóstico deve permanecer ausente da distribuição normal. Para o dual boot, prepare um ZIP local de teste separado e identificado, com recursos locais e sem depender de Vite ou servidor em execução. Use uma opção de compilação exclusiva do teste, desligada por padrão, se necessária. Restrinja comandos à janela e origem locais esperadas. Não exponha o diagnóstico em builds comuns. Não publique o ZIP, nem adicione binários ao Git. Se não conseguir gerar o pacote, relate o bloqueio e as tentativas sem alterar o sistema.

## Verificação

Use somente fontes simuladas nos testes automáticos. Não acione dispositivos ou áudio pessoais. Inclua recusa de fonte própria, PID reaproveitado, perda da fonte, parada, cancelamento e respostas tardias. Rode testes do desktop e Rust, teste PipeWire isolado, typecheck, build e git diff --check. Confira a compilação Windows e a ausência do diagnóstico na produção. Diferencie compilação, Wine e Windows real.

Crie docs/TESTE_1_1E_3.md em português para a criadora. Inclua winver, extração em pasta nova, confirmação da fonte, som nos fones, bipe fora do medidor, pausa, encerramento, repetição e troca de saída quando disponível. Registre o comportamento de aplicativos com subprocessos. Não peça redução das proteções do Windows. Deixe casos ainda não executados em aberto.

Entregue relatório, caminho do ZIP se gerado e instruções simples. Não marque 1.1e.2, 1.1e.3 ou a pendência 17. Sem commit ou push da 1.1e.3.
