# Preparar a versão 0.3.3

Execute os comandos na raiz do projeto com Node 26. Os testes usam contas e bancos descartáveis.

## Conferir as correções

```sh
npm ci --ignore-scripts
npm --prefix electron ci --ignore-scripts
npm run typecheck
npm run test:server
npm run test:desktop
npm --prefix electron test
npm audit
npm --prefix electron audit
```

No Linux, espere zero falhas nas três suítes e zero alertas nas duas auditorias. O teste do instalador Linux também precisa de OpenSSL, zip e unzip.

Para testar a Live, abra a interface atualizada em duas contas de teste no mesmo canal de voz. Comece uma transmissão com som. A segunda pessoa deve ver **Assistir à Live** antes de receber a tela. Ao assistir, deve receber vídeo e áudio. Ao parar de assistir, deve continuar ouvindo a voz. Encerre a Live e abra outra. A segunda pessoa precisa clicar de novo. Clientes antigos podem precisar recarregar a interface para ver o anúncio.

Para testar o microfone, troque de entrada duas vezes rapidamente e repita em mudo. A última entrada deve permanecer selecionada e o mudo deve continuar ativo. Cancele uma Live saindo da chamada com o seletor aberto. O indicador de captura de áudio deve apagar.

Para testar o chat, cole uma imagem grande, digite uma legenda e pressione Enter enquanto o clipe gira. A legenda deve continuar na caixa. Depois do carregamento, Enter envia a imagem e o texto juntos.

## TURN opcional para redes restritas

O app tenta conexão direta e pode usar um retransmissor. A opção de exigir exclusivamente retransmissão ainda não está disponível. Sem configuração ou se a consulta falhar, o app tenta conexão direta.

A API aceita um servidor compatível com a [API REST do coturn](https://github.com/coturn/coturn/blob/master/README.turnserver). No painel da hospedagem da API, abra as variáveis de ambiente e cadastre os dois campos abaixo. Substitua o domínio de exemplo pelo endereço real do seu retransmissor.

| Variável | Valor |
| --- | --- |
| `SAPAZANA_TURN_URLS` | `turn:turn.exemplo.com:3478?transport=udp,turns:turn.exemplo.com:5349?transport=tcp` |
| `SAPAZANA_TURN_SECRET` | Mesmo segredo de `static-auth-secret` no coturn com `use-auth-secret` ativo. Use pelo menos 32 caracteres aleatórios sem espaços. |

Se você administra o coturn, pode gerar um novo segredo com `openssl rand -hex 32`. Guarde-o apenas nos dois servidores. Use um valor diferente da chave JWT. Nunca coloque o segredo em variáveis VITE, no repositório ou em mensagens. Se só uma variável estiver definida, o piloto recusa a inicialização.

Configure limites de tráfego e alertas no provedor antes de ativar. A API limita a emissão a 30 pedidos por conta em 15 minutos. Isso não limita os bytes retransmitidos. As credenciais valem quatro horas a partir da entrada na chamada. Para obter novas credenciais depois desse prazo, saia e entre de novo.

Reinicie a API com as variáveis configuradas. Teste entre duas redes com conexão direta indisponível. No Chromium, abra `chrome://webrtc-internals` antes de entrar na chamada. Procure `relay` no par de candidatos selecionado e confirme a voz e a Live. Não compartilhe o relatório bruto, pois ele pode conter IPs e credenciais temporárias.

## Backup do banco em outra máquina

O piloto mantém a última cópia verificada de cada dia UTC dos últimos sete dias. O banco inclui as mensagens. Arquivos de anexos ficam fora da cópia de propósito: duram só 30 dias e o disco é pequeno. Ao restaurar um backup, anexos de mensagens antigas podem não abrir mais; o texto continua. Reiniciar o servidor várias vezes no mesmo dia não remove os backups dos outros dias.

Em um computador Linux de confiança, fora da hospedagem, conecte a CLI da Square Cloud à conta que administra o piloto. Copie o ID de 32 caracteres da aplicação no painel. Na raiz do projeto, rode os comandos abaixo. O terminal vai pedir o ID.

```sh
read -r -p "ID da aplicação na Square Cloud: " APP_ID
node scripts/baixar-backups-square.mjs "$APP_ID" --diario
```

O programa baixa as cópias novas em `~/sapazana-backups`, confere a integridade e restaura a mais recente em uma pasta temporária. Espere a mensagem de restauração conferida. Ele repete a cada 24 horas enquanto estiver aberto e tenta de novo em uma hora se falhar. Use Ctrl+C para parar. Para executar uma vez, omita `--diario`.

No computador da Julia isso já é automático: `~/sapazana-backups/iniciar.sh` abre junto com a sessão (linha em `~/.config/mango/local/autostart.sh`; apague a linha para desligar). O resultado fica em `~/sapazana-backups/ultima-execucao.log`.

Proteja o disco e controle a retenção das cópias externas. O programa nunca apaga cópias locais anteriores. Não use uma pasta compartilhada ou dentro do repositório. O teste de restauração não substitui o banco em uso.

## Publicação

Consulte [Atualizações](ATUALIZACOES.md). O fluxo valida a assinatura, instala em uma pasta temporária e confere a versão, a chave e o conteúdo do app antes de publicar. O teste do Windows roda no próprio Windows no fluxo manual. O pacote do AUR (`packaging/aur/PKGBUILD`) usa o hash do ZIP que o GitHub mostra na página do Release; ao lançar versão nova, suba o `pkgver` e troque o hash.
