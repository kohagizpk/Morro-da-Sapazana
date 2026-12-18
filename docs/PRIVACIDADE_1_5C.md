# 1.5c · Revisão de privacidade e exclusão de conta (2026-12-18)

Revisão do código do servidor com o piloto aberto ao público. Não é revisão jurídica.

## O que o servidor guarda

- Conta: nome de login, nome de exibição, bio, data de criação e hash Argon2id da senha. Sem e-mail, telefone, IP ou dispositivo.
- Conteúdo: comunidades, canais, convites, amizades, bloqueios e mensagens. Mensagens somem após 30 dias.
- Sem registro de requisições: o Fastify roda sem logger e os `console.*` só escrevem o nome do erro, sem corpo, senha, token ou IP.
- Sem diretório de usuários: nenhuma rota lista ou busca contas. Só é possível alcançar alguém pelo @ exato, em pedido de amizade ou convite direto.
- O IP real só é lido para o limite de tentativas, e fica na memória.

## Exclusão de conta (`POST /auth/me/delete`)

- Exige sessão, a palavra `EXCLUIR` e a senha de novo; limite de 5 por conta; corpo com exatamente dois campos.
- Apaga as comunidades de que a pessoa é dona, desde que ninguém mais esteja nelas, e depois a conta, num único lote. As mensagens, amizades, bloqueios, convites e participações caem pelas chaves `ON DELETE CASCADE`.
- Tokens antigos passam a dar 401. Existem testes para a exclusão e para as chaves.

## Lacunas encontradas (nada corrigido ainda)

1. **Backups guardam a conta apagada.** Os backups do servidor ficam até 7 dias, e os snapshots da Square (`53feec04…`, `f67d292b…`) ficam até alguém apagar. Uma conta excluída continua nessas cópias. Precisa ser dito a quem se cadastra.
2. **Dono de comunidade com outras pessoas não consegue excluir a conta.** A resposta é 409 genérica, "Exclusão bloqueada". Falta transferir a propriedade ou apagar a comunidade antes, e dizer isso na tela.
3. **Sem aviso de privacidade.** Com o servidor aberto, falta um texto curto no cadastro: o que é guardado, por quanto tempo, as cópias de segurança e como excluir.
4. **Qualquer pessoa pode se cadastrar.** Não há convite obrigatório. O limite por IP reduz o abuso, mas não impede.
5. **Fora do nosso controle:** a Square Cloud pode ter seus próprios registros de acesso (IP) no painel e no proxy. Não verifiquei.

## Próximos passos sugeridos

- Aviso de privacidade no cadastro (lacunas 1 e 3).
- Mensagem clara, ou transferência de dono, para a lacuna 2.
- Decidir se o cadastro passa a exigir convite (lacuna 4).
