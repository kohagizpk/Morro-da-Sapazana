# Privacidade e correções antes do chat

## Teste sem dados pessoais

Na raiz, execute `npm run build -w @sapazana/shared` e depois `node --test apps/server/test/privacidade.test.ts apps/desktop/test/privacidade.test.ts`. Espere 7 testes e nenhuma falha. Usam arquivos temporários ou respostas simuladas.

Para verificar na interface, use exclusivamente o [ambiente temporário da 1.3.2](TESTE_1_3_2.md). Pare se a porta estiver ocupada. Não faça exclusões no banco habitual.

1. Em Criar conta, abra Como usamos seus dados. Confira o contato e feche.
2. Entre com ana_teste. Em Minha conta, abra Privacidade e meus dados. Confira perfil e dois servidores na cópia, sem senha ou token. A exclusão dessa conta fictícia deve informar o bloqueio por propriedade e preservar ambos os servidores.
3. Saia e entre com caio_teste. Teste Cancelar, senha errada e, por fim, senha fictícia correta com EXCLUIR. Deve voltar ao login e recusar novo acesso. Não publique a cópia.
4. Com ana_teste, abra Convites. Durante a criação, Escape e Fechar devem aguardar a resposta. Não divulgue o código. Revogue o convite de teste.
5. Feche a janela e pressione Ctrl+C no terminal do servidor temporário. Confira a mensagem de limpeza.

## Decisões técnicas desta rodada

Limites iniciais por conta em janelas de 15 minutos, independentes por operação. Perfil e canais admitem 60 tentativas cada, servidores 30, exclusão 5. Tetos de 50 servidores por dono, 200 canais e 500 membros por comunidade, incluindo o dono. Lotação impede nova entrada com o mesmo erro genérico de convite inválido. O vínculo existente continua válido. Os tetos não removem dados existentes. Os contadores reiniciam com o processo.

A criação de convite verifica a propriedade no próprio INSERT. Uma leitura com LEFT JOIN filtra por membro sem reservar escrita. Canais continuam diferenciando maiúsculas. O painel bloqueia o fechamento durante operações, descarta resultados após desmontagem e anuncia a atualização. O bloqueio não cobre encerrar o processo, perder conexão ou expirar a sessão. Confira convites ativos e revogue qualquer convite incerto.

## Procedimento mínimo para quem operar a instalação

- Manter o [inventário da revisão](../REVISAO_LGPD.md) atualizado. Antes do piloto identificar controlador e operadores reais. Avaliar e registrar a base legal por finalidade. Execução de contrato para funções solicitadas e legítimo interesse para prevenção de abusos são hipóteses a validar. Documentar necessidade, alternativas e balanceamento quando aplicável. O aviso local não cobre a operação na nuvem.
- Receber solicitações em privado. Registrar data, instalação, tipo de pedido e prazo. Confirmar a identidade pelo canal autenticado sem solicitar senhas. Não excluir uma conta só porque alguém enviou e-mail. Para propriedade compartilhada, preservar a comunidade e tratar o caso individualmente. Não há transferência automática.
- Para confirmação e acesso, seguir o art. 19 da LGPD. Responder de forma simplificada imediatamente ou fornecer declaração completa em até 15 dias pela regra geral. Distinguir outros pedidos, explicar impedimentos e registrar solução. Guardar apenas evidência necessária com acesso restrito e prazo justificado.
- Em incidente, conter o acesso, invalidar credenciais afetadas, preservar evidência mínima, definir responsáveis e registrar descoberta, categorias, alcance, impacto e medidas. Avaliar risco ou dano relevante e documentar a decisão de comunicação. Quando aplicável, notificar ANPD e titulares no prazo legal. Conferir as regras e prazos na [revisão](../REVISAO_LGPD.md). Simular resposta antes da hospedagem.
- Antes de usar dados reais na nuvem, verificar fornecedores, regiões, registros, HTTPS/WSS, backups e expurgo. Testar restauração e reaplicar exclusões antes de abrir acesso. Atualizar o aviso para a operação real e rever o escopo legal do público atendido. Não armazenar solicitações reais neste repositório.
