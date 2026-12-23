# Regras para as IAs — Morro da Sapazana

Leia estas regras antes de planejar, pesquisar ou escrever qualquer código para este projeto.

## 1. Perfil do Criador (OBRIGATÓRIO)
- O criador do projeto tem **0 experiência em programação** (projeto 100% vibe-coded).
- **Sempre** explique cada passo em linguagem simples e direta (em português).
- **Sempre** forneça comandos de terminal prontos para copiar e colar, dizendo em qual pasta rodar.
- **Sempre** diga exatamente **como testar** o que acabou de ser feito e **qual resultado esperado** confirma que funcionou.
- **Nunca** assuma que o criador sabe configurar variáveis de ambiente, instalar dependências ou resolver erros de terminal sem instruções passo a passo.

## 2. Escopo e Disciplina
- Trabalhe em **uma única micro-tarefa** do `ROADMAP.md` por vez.
- **Nunca** tente implementar várias fases ou reescrever o app inteiro de uma vez.
- Antes de criar algo novo, verifique o que já existe no projeto para não quebrar funcionalidades prontas.
- Não fazer fork de projetos existentes — reaproveitar apenas bibliotecas, SDKs e protocolos open-source padrão.

## 3. Compatibilidade Windows ↔ Linux
- O app instalado usa Electron (`electron/`) e abre a versão web. Mantenha o processo principal mínimo e conceda apenas as permissões necessárias à página do projeto. Isole integrações nativas e crie módulos apenas quando uma tarefa exigir.
- O app deve funcionar em **Linux (X11 e Wayland)** e **Windows 10/11**. (macOS pode ser ignorado.)
- Nunca use caminhos fixos de um sistema só (ex.: `C:\...` ou `/home/...`); use `path.join` e APIs multiplataforma.
- Para áudio e tela no Linux, priorize PipeWire e o portal ScreenCast no Wayland. Teste X11 separadamente.

## 4. Live e segurança

- A Live com som sem retorno das vozes da chamada é obrigatória no MVP. Nunca substituir a fonte autorizada pela mistura de áudio dos fones.
- Controle remoto está fora do escopo ativo. As regras abaixo só se aplicam se a criadora decidir retomar esse recurso.

- Oferecer **Acesso remoto** dentro da call, ao lado de **Live**. Assistir à live não concede controle. Revogar o acesso quando o dono do PC ou o participante autorizado sair ou perder a conexão.
- Controle remoto **nunca** pode ser ativado sem consentimento explícito do dono do PC na sessão atual.
- Sempre deve existir um **indicador visual claro** enquanto o controle remoto estiver ativo.
- Sempre deve existir um **atalho de pânico** local que corta o controle remoto imediatamente.

## 5. Código Limpo e Manutenção
- Testes automatizados usam dados fictícios, bancos temporários e serviços isolados. Nunca consultar nem copiar o banco pessoal. Confirmar que o processo de teste atende na porta usada antes de enviar qualquer cadastro.
- Antes de publicar, conferir arquivos individualmente e excluir segredos, bancos e resultados de compilação.
- Prefira código simples, modular e bem organizado a abstrações complexas.
- Evite dependências abandonadas ou obscuras.
- Ao concluir uma tarefa do `ROADMAP.md`, lembre o criador de testar e fazer um `git commit` antes de seguir para a próxima.
