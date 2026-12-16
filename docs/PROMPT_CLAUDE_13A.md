# Prompt 13A · 1.1e.2 — Diagnóstico de captura em X11

Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, docs/PENDENCIAS.md e os dois roteiros da 1.1e. Confira o Git. Preserve docs/DECISAO_HOSPEDAGEM_E_WEB.md e as mudanças da criadora.

Trabalhe apenas no teste X11 da 1.1e.2. O medidor do Spotify e a prévia de tela já funcionaram no Artix Wayland. Nesta máquina não encontrei Xorg ou uma sessão em /usr/share/xsessions. Não altere a sessão da criadora, não instale pacotes no sistema e não peça que ela saia do Wayland.

1. Verifique se é possível executar o diagnóstico de desenvolvimento do Tauri em um servidor X11 virtual isolado, como Xvfb. Use diretórios, barramento de sessão, portal e PipeWire privados. Se precisar de uma ferramenta, use pacote oficial verificado extraído em pasta temporária. Não conecte o teste ao monitor, áudio, portal ou banco pessoais. Não conceda permissões em nome da criadora.
2. Use apenas imagens animadas e sons sintéticos nesse ambiente. Confira se a janela abre e se a API de captura existe. Verifique separadamente se há um portal compatível. Não aceite seletores nem simule consentimento real. Se um teste exigir a criadora, deixe o passo no roteiro. Classifique separadamente testes automatizados com fontes simuladas, X11 virtual, XWayland e Xorg real.
3. Verifique captura seletiva de áudio com o teste Rust isolado já existente. Esse teste independe da sessão gráfica. Não conte esse resultado como prova de vídeo. Se conseguir exercitar a interface com fontes simuladas, registre exatamente o que foi medido.
4. Atualize docs/TESTE_1_1E_2.md com resultados, limites e roteiro de X11 real para uma máquina que já tenha essa sessão. Se o portal estiver indisponível, documente a causa observada e a menor alternativa para avaliação. Não troque automaticamente para captura irrestrita.
5. Não altere produção, permissões, CSP, servidor ou configuração global. Não implemente transporte de áudio, Windows ou chamadas. Não marque a 1.1e.2 nem a pendência 17. Rode git diff --check. Relate os arquivos e resultados. Sem commit ou push desta rodada.
