# Prompt 16 · 1.1e.4b — Dois clientes em rede virtual no mesmo computador

Usar após a confirmação do reteste Linux da 15A e o commit da 4a. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, docs/PENDENCIAS.md e docs/TESTE_1_1E_4.md. Confira o Git. Preserve docs/DECISAO_HOSPEDAGEM_E_WEB.md.

A criadora tem um único PC com dual boot. O objetivo desta rodada é verificar dois clientes independentes. A validação Linux e Windows simultâneos em hardware distinto continua aberta na 17c.

- Reutilize o caminho de mídia da 4a. Execute dois processos com sessões independentes e sinalização mínima de teste. Preferir dois ambientes de rede Linux isolados conectados apenas entre si. Se inviável, use dois processos em loopback e registre a cobertura reduzida. Sem servidor público, STUN, TURN, portas na rede doméstica, sudo, instalação global ou mudanças no firewall. Não altere servidor, banco, produção ou permissões do app.
- Use só tons sintéticos e saídas virtuais em sessões PipeWire privadas. Não acione tela, microfone, alto-falantes ou fontes pessoais. Não grave nem envie dados de sessão, nomes ou áudio para fora do ambiente isolado.
- A transmite a fonte escolhida enquanto recebe a voz sintética de B nos mesmos fones virtuais. B deve receber a fonte na Live, sem sua própria voz. Silencie a fonte mantendo a voz recebida ativa. Verifique silêncio na Live. Teste a voz de A em trilha separada. Inverta os papéis. Meça o sinal recebido, não apenas a conexão.
- Teste também troca de saída virtual, fonte encerrada, desconexão, parada e retomada com nova autorização. Preserve a barreira da 15A e o descarte ao perder a identidade da fonte. Sem captura da saída geral. Verifique que não ficam processos, ligações ou portas após o teste.
- Registre os caminhos reais e simulados, tolerâncias, perda, atraso, CPU e limitações. Na 4a, a fila esvaziou seis vezes em 2.069 blocos. Meça também a duração dessas faltas em cada receptor (17e). Distingua silêncio da fonte de falta de dados. Diferencie atraso de captura, fila e transporte. Não estime latência de ponta a ponta somando medianas. Documente o teste reproduzível em docs/TESTE_1_1E_4B.md e rode os testes pertinentes.
- Não marque 17a, 17b, 17c, 1.1e.4 ou 1.1e como concluídas. Sem commit ou push. Não comece vídeo, 4c ou perfil.
