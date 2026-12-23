# App Android

O app em `android/` abre a versão web publicada, como o do computador. Mudou a interface, basta publicar o site. Só é preciso gerar outro app quando `android/` muda.

O que ele acrescenta ao site: microfone e câmera, chamada viva com a tela bloqueada (`ChamadaService`), botão voltar, escolha de arquivos, salvar em Downloads e tela cheia. A conversa entre a página e o app está em `apps/desktop/src/nativo.ts`.

## Gerar

Precisa do JDK 17 ou mais novo, do Gradle 9 e do Android SDK 36, com `ANDROID_HOME` apontando para ele. Dentro de `android/`:

```sh
gradle assembleRelease
```

O instalador sai em `build/outputs/apk/release/`. Antes de cada versão nova, aumente `versionCode` e `versionName` em `build.gradle`.

## Chave de assinatura

Fica em `~/.sapazana-android/` (`sapazana.p12` e `assinatura.properties`), fora do projeto. **Guarde uma cópia protegida dessa pasta.** Sem ela, o Android recusa a atualização e cada pessoa precisa desinstalar o app para instalar o novo. Não cole o conteúdo em chats, issues ou logs.

## Testar com o site deste computador

Com o servidor e a tela de desenvolvimento ligados e um celular ou simulador conectado:

```sh
gradle installDebug -Psite=http://127.0.0.1:1420/
adb reverse tcp:1420 tcp:1420
adb reverse tcp:3000 tcp:3000
```

## Publicar

1. Publique o site: sem as telas novas, o app abre a versão antiga e o botão voltar não funciona.
2. Crie um Release separado, com a tag `android-v<versão>`, o arquivo `Morro-da-Sapazana-android.apk` e **sem** marcar como o mais recente (`--latest=false`). O app de computador procura a própria atualização no Release mais recente.
3. Troque a versão no link de `apps/web/public/index.html`.

O app não avisa quando sai uma versão nova dele.
