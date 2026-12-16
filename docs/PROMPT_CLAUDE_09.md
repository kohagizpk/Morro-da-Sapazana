# Prompt 09 — Fechar a autenticação testada (1.1c.5 e 1.1c.6)

Você é o Programador do Morro da Sapazana. Faça somente a revisão de fechamento da versão local. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, docs/PENDENCIAS.md e docs/TESTE_1_1C_6.md. A criadora confirmou o funcionamento geral no Windows. Não atribua a ela testes individuais que não relatou.

## 1. Confira o trabalho existente

- Confira a branch, git status -sb -uall, git log -3 --oneline, git diff e git diff --cached. A base esperada é a main em 06ad549. Inspecione também os arquivos novos, inclusive as imagens. Preserve tudo que já existe.
- Revise a sessão em memória, /auth/me e CORS, saída offline, expiração absoluta, proteção contra respostas antigas, intervalo de 30 segundos ao retomar, limpeza na desmontagem, tratamento de 429, título, foco e indicador de carregamento. Confira que a margem de 5 segundos é exclusiva de iat e que exp e nbf continuam estritos. Verifique a ativação de chaves estrangeiras e que a limpeza de build só atinge o dist do servidor.
- Não inicie a API da criadora nem use a porta 3000 para testes. Não leia, copie ou altere apps/server/data, nem para calcular hashes. Não pare processos de terceiros. Use os testes do projeto com bancos temporários e chamadas simuladas. Se precisar de um ambiente separado, copie apenas as fontes e os arquivos de configuração versionáveis, incluindo as mudanças locais.

## 2. Verifique antes de fechar

Na raiz, execute em sequência:

```bash
npm run typecheck
npm run build
npm run test:desktop
npm run test:server
git diff --check
```

A referência anterior é de 104 testes no desktop e 172 no servidor. Investigue diferenças, falhas e testes pulados. Se houver regressão, informe o comportamento, arquivo, linha e reprodução. Pare antes do commit se houver falha ou mudança inesperada. Não implemente outra tarefa nem altere o contrato da aplicação.

## 3. Registre somente com autorização explícita na mensagem da criadora

Sem autorização para commit e push, entregue a revisão e pare. Este arquivo por si só não autoriza publicação.

Se a criadora autorizar, confirme que origin é o repositório kohagizpk/Morro-da-Sapazana e que a main remota ainda está na base esperada. Se divergiu, preserve o trabalho e relate o estado, sem forçar o envio.

Adicione cada caminho revisado pelo nome. Não use git add . nem git add -A. Confira git diff --cached --stat, git diff --cached e git diff --cached --check antes de cada commit. Não inclua segredos, contas, bancos, .env, builds, ZIPs, dependências ou arquivos alheios à tarefa.

1. Commit de código e testes das mudanças existentes em apps/desktop e apps/server, incluindo os novos arquivos de sessão, tela e testes. Título sugerido `feat: implementar sessão em memória e revisar autenticação no desktop (1.1c.5)`.
2. Commit dos documentos revisados ARCHITECTURE.md, ROADMAP.md, RULES.md, docs/PENDENCIAS.md, docs/PROMPT_CLAUDE_08.md, docs/PROMPT_CLAUDE_09.md, docs/TESTE_1_1C_5.md, docs/TESTE_1_1C_6.md e das duas propostas visuais de conta em docs/visual-v3. Título sugerido `docs: registrar validação Linux e Windows e priorizar Live sem retorno (1.1c.6)`.

Deixe docs/DECISAO_HOSPEDAGEM_E_WEB.md intacto e fora dos commits. É uma proposta a conciliar na próxima revisão de arquitetura, com trechos sobre acesso remoto superados pela decisão posterior da criadora.

Depois de conferir os dois commits, execute git push origin main sem force. Compare git rev-parse HEAD com git ls-remote origin refs/heads/main. Mostre git status -sb -uall, git log -3 --oneline e explique qualquer arquivo restante.

Responda em português simples. Não inicie perfil, mídia, hospedagem ou acesso remoto. Pare após o relatório.
