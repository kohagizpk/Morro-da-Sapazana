# 001 · Um cliente Web e um servidor compartilhado

**Decisão de projeto · 16/12/2026.** A publicação é uma etapa futura. Esta nota consolida a proposta de hospedagem com a decisão posterior de adiar o controle remoto.

## O que queremos preservar

Uma conta deve funcionar no Desktop e no navegador. O primeiro grupo de amigos deve conseguir conversar antes de depender de um editor de imagens ou de infraestrutura de mídia paga. Quem hospedar o projeto por conta própria deve poder trocar de provedor sem reescrever a interface.

## Escolhas iniciais

| Parte | Escolha planejada | Como validar ou substituir |
| --- | --- | --- |
| Site e aplicativo | Um projeto Vite em `apps/web`, hospedado na [Vercel](https://vercel.com/docs/frameworks/frontend/vite). Página inicial em `/`, downloads em `/download` e cliente em `/app`. | Carregar o cliente sob demanda. Testar acesso direto, atualização de rotas internas e hospedagem estática alternativa. Rever [condições do Hobby](https://vercel.com/docs/limits/fair-use-guidelines) antes de publicar. |
| API, WebSocket e sinalização | Uma instância de `apps/server` na [Square Cloud](https://squarecloud.app/pt-br/pricing), inicialmente Hobby. | Medir latência, memória, CPU, limites e reconexão. Preservar execução própria com Node.js e configuração por ambiente. |
| Dados | SQLite com Drizzle e `node:sqlite` em disco persistente. | Confirmar compatibilidade do disco com [WAL](https://sqlite.org/wal.html), restauração e persistência após atualização. Reavaliar PostgreSQL se houver contenção ou necessidade de múltiplas instâncias. |
| Imagens | [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) através de uma interface compatível com S3. | Oferecer configuração de endpoint e armazenamento local para testes. Somente o servidor recebe as chaves. |
| Mídia | WebRTC direto quando permitido, STUN e [Cloudflare Realtime TURN](https://developers.cloudflare.com/realtime/pricing/) para retransmissão quando necessária. | Separar a emissão de credenciais da lógica da chamada. Permitir configuração alternativa com coturn. |
| Distribuição | GitHub Releases para os instaladores. | Validar integridade e assinatura antes de apontar a página de download para cada versão. |

## Consequências

Um único projeto Web reduz o trabalho de publicação. A API continua em outra origem. Registrar origens de produção explicitamente e separar prévias de teste. Um domínio próprio é opcional.

Na primeira versão, preservar o token de acesso em memória. Antes de implementar renovação, testar um [proxy de autenticação na mesma origem](https://vercel.com/docs/rewrites) com cookies HttpOnly e Secure, proteção contra CSRF e respostas privadas sem cache. Não depender de cookies de terceiros entre `vercel.app` e `squareweb.app`. No Desktop, avaliar o cofre nativo. Não persistir tokens no armazenamento local da WebView.

O servidor de publicação precisa de uma chave JWT estável e privada por ambiente. Manter o comportamento local de chave temporária para desenvolvimento. Não embutir segredos no cliente nem em variáveis `VITE_*`.

Rever a escolha se o armazenamento não suportar SQLite com WAL, o consumo exceder o orçamento, as condições de uso mudarem ou a latência prejudicar os testes. Confirmar preços, franquias e alertas antes de contratar. Não publicar o banco local, as contas de teste ou as credenciais da criadora.
