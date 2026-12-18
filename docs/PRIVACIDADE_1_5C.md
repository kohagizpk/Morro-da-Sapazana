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

## Lacunas e situação

1. **Backups guardam a conta apagada** (backups até 7 dias; snapshots da Square até alguém apagar). **Corrigido:** o aviso de privacidade do app (`Privacidade.tsx`, que já aparece no login, no cadastro e em "Minha conta") agora diz isso.
2. **Dono de comunidade com outras pessoas não conseguia excluir a conta** (409). **Corrigido:** na exclusão, cada comunidade com outras pessoas passa ao membro que entrou primeiro (menor `rowid` em `server_members`), na mesma transação que apaga a conta; as que só têm a dona são apagadas. Se algo falhar, nada muda. A herdeira recebe `servers.changed` e pode, por sua vez, excluir a conta. Não existe transferência manual: quem quiser escolher a herdeira, por enquanto, não tem como.
3. **Aviso de privacidade:** já existia e é completo. Estava só desatualizado ("versão local"). **Corrigido:** menciona o piloto na Square Cloud e o acesso técnico da hospedagem.
4. **Qualquer pessoa pode se cadastrar.** Sem convite obrigatório. Decisão da Julia em 2026-12-18: manter cadastro livre no piloto.
5. **Fora do nosso controle:** a Square Cloud pode ter seus próprios registros de acesso (IP) no painel e no proxy. Não verifiquei.
