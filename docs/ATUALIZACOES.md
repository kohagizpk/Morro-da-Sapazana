# Publicar atualizações verificadas do Electron

O fluxo manual `app-electron.yml` prepara o ZIP e o instalador Windows e só publica o rascunho depois de assinar ambos. A assinatura associa versão, nome do pacote e SHA-256. O app confere a assinatura antes de extrair ou executar o arquivo. Essa verificação é própria do atualizador e não substitui a assinatura Authenticode do Windows.

## Configuração inicial

Na raiz do projeto, em Linux ou WSL, com Node 26 e o GitHub CLI conectado a uma conta que administra o repositório, execute o comando abaixo.

```sh
node scripts/configurar-assinatura.mjs
```

O script configura o repositório `kohagizpk/Morro-da-Sapazana`. Na primeira execução, gera um par RSA de 3072 bits. Cadastra a chave pública na variável `SAPAZANA_UPDATE_PUBLIC_KEY` e a privada no segredo `SAPAZANA_UPDATE_PRIVATE_KEY` do GitHub Actions. Confere a assinatura de uma amostra local com a chave pública recuperada do GitHub. Repetir o comando preserva as chaves existentes.

Guarde uma cópia protegida da pasta `~/.config/sapazana/assinatura/`. A chave privada fica em `privada.pem`, fora do repositório, com leitura e escrita exclusivas do usuário. Não cole o conteúdo em chats, issues ou logs. Se mudar de computador, recupere o par original. Gerar outro par sem uma transição impede as instalações existentes de validar as próximas atualizações.

O GitHub permite confirmar a existência do segredo. A conferência do valor usado pelo Actions ocorre durante a assinatura de cada pacote no fluxo de publicação.

Restrinja a publicação a pessoas autorizadas. Revise alterações nos workflows e nos scripts de assinatura antes de executá-los. A chave pública entra nos pacotes. A privada só é passada aos passos de assinatura. O fluxo falha se as chaves estiverem ausentes ou forem incompatíveis.

## Conferência

Na raiz do projeto, em Linux com Node 26, OpenSSL, zip e unzip, rode o teste local. Ele gera um par temporário, recusa um ZIP modificado e confere a instalação válida sem acessar o GitHub.

```sh
npm --prefix electron test
```

Espere `fail 0`. Para publicar, escolha uma versão nova em `electron/package.json`, confira o commit na branch principal e rode **App Electron (Windows e Linux)** em **Actions**. A versão deve conter o ZIP, o EXE, os dois arquivos `.sig` e o instalador Linux gerado. O arquivo em `scripts/instalar-linux.sh` é um modelo sem chave. Use o instalador do release.

## Primeira versão assinada

O app antigo ainda não sabe verificar assinaturas. Distribua a primeira versão por um canal confiável. No Linux, execute de novo o instalador do release para substituir o atalho antigo e marcar a instalação como gerenciada. Para uma instalação local, coloque o ZIP e o arquivo de mesmo nome terminado em `.sig` na mesma pasta e execute `sh instalar-linux.sh Morro-da-Sapazana-linux-x64.zip` nessa pasta. No Windows, instale o novo EXE. Nas versões seguintes, o app já possui a chave pública para conferir as atualizações.

## API e interface

Publique a API e a interface na mesma janela de manutenção, nessa ordem. O servidor aplica a migração de índices `0016_leitura_anexos` ao iniciar. Clientes antigos precisam recarregar a interface para abrir anexos. A compilação web requer uma origem HTTPS sem caminho em `VITE_API_URL`. Se mudar de hospedagem, atualize também as origens HTTPS e WSS da política de segurança em `apps/web/vercel.json`.
