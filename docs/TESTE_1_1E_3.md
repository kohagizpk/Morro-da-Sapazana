# 1.1e.3 · Medidor de áudio seletivo no Windows

Roteiro para testar no Windows real, no dual boot. Repete no Windows o teste da [1.1e.2](TESTE_1_1E_2.md): medir o som de **um** aplicativo escolhido, sem o som do Sapazana. Nada é gravado, enviado ou tocado. A tela mostra só o nível do som.

## Como funciona, em palavras simples

- O Windows tem uma captura de som por aplicativo. O Sapazana pede o som de um programa e de todos os programas que ele abriu. Num navegador, isso inclui **todas as abas com som**.
- A lista mostra só o nome do programa (por exemplo, `Spotify.exe`), nunca o título da janela.
- O Sapazana e a WebView2 dele ficam fora da lista. Por isso o bipe de teste não deve mexer no medidor.
- Alguns itens aparecem desligados, com o motivo:
  - "Sons do sistema";
  - a WebView2 de outro aplicativo;
  - o programa que abriu o Sapazana (por exemplo, o Explorador de Arquivos), porque a medição dele incluiria o bipe;
  - programas que o Windows não deixa consultar.
- Se o programa escolhido fechar, a medição para e avisa. Ela nunca troca de programa sozinha.
- A Microsoft indica o Windows build **20348 ou mais novo**. No teste, o build 19044 (Windows 10 21H2 LTSC) também funcionou. Se um Windows recusar, a medição para com uma mensagem clara.

## Antes de começar

- Use fones.
- Tenha um aplicativo com som que não seja privado, como o Spotify com uma música qualquer. Não use chamadas ou áudio pessoal.
- Leve no pendrive o arquivo `Morro-da-Sapazana-1.1e.3-teste-audio-Windows-x64.zip`. No Linux, ele está em `/home/julia/Downloads`.
- Não é preciso instalar nada nem abrir servidor.
- Não desligue proteções do Windows. Se o Windows mostrar um aviso de segurança ao abrir o programa, anote o aviso e pare.

## Passo a passo no Windows

1. **Versão.** Aperte `Windows + R`, digite `winver` e Enter. Anote a versão e o build (por exemplo, "Windows 11 24H2, build 26100").
2. **Extração.** Clique com o botão direito no ZIP e escolha **Extrair tudo** para uma **pasta nova**. Abra `Sapazana-teste-audio.exe`.
3. Na entrada, clique em **Diagnóstico de mídia**, ao lado do selo "teste". Desça até **Áudio da Live**.
4. **Lista.** Toque uma música no Spotify. Clique em **Listar aplicativos com som**.
   - Esperado: o Spotify aparece.
   - O Sapazana não aparece.
   - Se aparecerem itens desligados, anote os nomes e os motivos.
5. **Confirmação da fonte.** Escolha o Spotify, clique em **Medir este aplicativo** e depois em **Medir agora**.
   - Esperado: a tela pergunta antes de medir.
   - Depois, o medidor se mexe com a música.
   - A música continua normal nos fones.
6. **Som nos fones.** Confirme que a música não mudou de volume nem cortou.
7. **Bipe fora do medidor.**
   1. Pause a música. O medidor deve mostrar "silêncio".
   2. Clique em **Tocar som de teste** e depois em **Tocar**.
   - Esperado: você ouve um bipe baixo de 2 segundos.
   - O medidor continua em "silêncio".
8. **Pausa.** Com a música pausada, espere 10 segundos.
   - Esperado: a medição **continua ativa**, mostrando "silêncio".
   - Silêncio não encerra a medição.
   - Dê play de novo: o medidor volta a se mexer.
9. **Encerramento.** Feche o Spotify durante a medição.
   - Esperado: o aviso "O aplicativo fechou o som. A medição parou e nada foi trocado."
10. **Repetição.**
    1. Abra o Spotify de novo e toque uma música.
    2. Liste, escolha e meça outra vez.
    3. Clique em **Parar**: a medição deve parar.
    4. Repita uma vez e clique em **Voltar** durante a medição.
    5. Volte ao diagnóstico: nada deve continuar medindo.
11. **Troca de saída** (só se houver duas saídas, como fones e caixas).
    1. Durante a medição, troque a saída de som no ícone de volume da barra de tarefas.
    - Esperado: o medidor continua, porque a captura segue o aplicativo e não a saída.
    - Sem uma segunda saída, anote "sem segunda saída".
12. **Aplicativo com subprocessos.**
    1. Abra o navegador com duas abas tocando som não privado (dois vídeos públicos, por exemplo).
    2. Liste e anote quantas vezes o navegador aparece.
    3. Meça o navegador e pause uma aba de cada vez.
    - Esperado: o som das duas abas entra no medidor. É assim que o Windows funciona.
    - Anote o comportamento.
13. **Fechar durante a medição.** Comece outra medição e feche a janela do Sapazana. A música deve continuar normal nos fones.

Se a mensagem do passo 5 disser que o Windows não ofereceu a captura por aplicativo, anote o build do passo 1. Os passos 6 a 12 ficam "não disponíveis" nesse Windows.

## Resultados

| Passo | Esperado | Windows real |
|---|---|---|
| 1. winver | versão e build anotados | Windows 10 IoT Enterprise LTSC 21H2, build 19044.7807 |
| 2. Extração e abertura | abre sem servidor | ok (R2) |
| 4. Lista | Spotify aparece; Sapazana fora | ok (R2; o primeiro ZIP fechava ao escolher) |
| 5. Confirmação | pergunta antes; medidor se mexe | ok: o medidor acompanhou a música |
| 6. Som nos fones | música normal | ok, relato geral |
| 7. Bipe | ouvido nos fones; medidor em silêncio | ok |
| 8. Pausa | continua ativa em silêncio | ok |
| 9. Encerramento | para e avisa | ok |
| 10. Repetição, Parar e Voltar | para sempre | ok, relato geral |
| 11. Troca de saída | medidor continua | não informado |
| 12. Subprocessos | abas juntas; anotar quantas entradas | ok: as abas entraram juntas; número de entradas não anotado |
| 13. Fechar a janela | música continua | ok, relato geral |

## O que já foi verificado, por tipo

| Tipo | O que foi feito | Resultado |
|---|---|---|
| Testes automáticos (Linux) | Regras do Windows com listas simuladas de processos: exclusão do Sapazana e da WebView2 dele, recusa do programa que abriu o Sapazana, WebView2 alheia, sons do sistema, processo desconhecido, PID reaproveitado, fonte perdida, nome trocado e ciclo de pais. Na interface (`audioLive.test.ts`): parada, cancelamento, respostas atrasadas e erro de consulta. | ok |
| Compilação Windows x64 | Versão de teste (feature `diagnostico-teste`) e versão comum, as duas compiladas daqui. | ok; a versão comum não contém comandos, textos nem `mmdevapi` do diagnóstico |
| Wine (isolado, sem áudio, sem WebView2) | 30 testes Rust da versão Windows. Sonda: leu a lista de processos e iniciou o COM; a ativação por processo foi recusada com `sem-suporte`, sem travar. | ok; o Wine não tem a captura por processo e não abre a janela (sem WebView2), então não prova o medidor |
| Windows real (R2) | Este roteiro, no build 19044 | ok: medidor, bipe fora, pausa, encerramento, abas do navegador e microfone confirmados pela criadora |

## Limites conhecidos

- **Árvore de processos.** Entram o programa escolhido e todos os que ele abriu: num navegador, todas as abas; num jogo com iniciador, o que o iniciador abrir.
- **Programa que abriu o Sapazana.** Sempre recusado, porque a árvore dele inclui o Sapazana e o bipe.
- **Fonte encerrada.** Se o programa escolhido fechar, a medição para, mesmo que algum processo filho continue tocando.
- **Identidade.** A identidade da fonte é o PID mais o horário de criação. Durante a medição, o processo fica aberto pelo Sapazana, e o Windows não pode dar o mesmo PID a outro programa. Uma lista antiga é conferida de novo antes de medir.
- **Sem transmissão.** O teste não envia áudio. Antes de integrar o transporte, vale a mesma ressalva da 1.1e.2: nenhum trecho de fonte indevida pode chegar ao receptor.
- **Microfone, câmera e tela.** A tabela de cima usa a decisão da própria WebView2. O teste de permissões nativas da 1.1e.1 é só do Linux.

## Como o ZIP foi gerado (para a revisão)

- O ZIP fica fora do Git, em `~/Downloads`.
- O frontend foi compilado com `npm run build:frontend:diagnostico` (`vite build --mode diagnostico`).
- O Rust foi compilado com `cargo build --release --target x86_64-pc-windows-gnu --features tauri/custom-protocol,diagnostico-teste`.
- Ferramentas usadas, todas numa pasta temporária, sem instalar nada:
  - compilador e bibliotecas padrão oficiais do Rust 1.100.1, conferidos pelo SHA-256 do manifesto oficial;
  - bibliotecas `mingw-w64` assinadas da Artix;
  - `clang` e `lld` do sistema.
- O Rust da Artix não aceita a biblioteca padrão oficial: o commit é o mesmo, mas o texto de versão é outro.
- O exe usa só o `msvcrt` do Windows. Uma primeira tentativa que misturava o UCRT travava no Wine e foi descartada.
- Conteúdo do ZIP: o exe, o `WebView2Loader.dll`, o `LEIA-ME.txt`, a licença GPLv3 e as licenças das fontes e dos ícones.

## Reteste R2 no Windows 10 IoT Enterprise LTSC

No primeiro ZIP, a criadora confirmou o Windows 10 21H2, build 19044.7807. O medidor do microfone abriu e permaneceu em silêncio. O app fechou ao selecionar o nome na lista. A seleção sozinha altera apenas a interface. A ativação de áudio por processo ocorre depois, ao confirmar. A causa do fechamento inicial continua sem confirmação.

Na R2, a escolha usa botões e o teste de microfone permite listar entradas numeradas, testar outra entrada e conferir o estado do medidor. A ativação WASAPI não deve chamar PropVariantClear nos parâmetros emprestados da pilha. A amostra da Microsoft exige build 20348 ou posterior. Testar o suporte efetivo separadamente do microfone e registrar a mensagem exata. Não recorrer à captura da saída geral.

Compilação da R2 no Linux com Rust 1.100.1 e MinGW-w64 GCC usando msvcrt, sem instalar ferramentas no sistema. Teste da interface no Chromium com chamada simulada e tom sintético. No Wine, a sonda sem suporte à captura retornou sem-suporte. Com os drivers de som desligados, a enumeração demorou cerca de um minuto e outra execução excedeu o limite de 28 segundos. A sonda com saída nula terminou normalmente. Windows real pendente para a R2.

## Resultado no Windows real (R2)

Em 16 de dezembro de 2026, a criadora testou a R2 no Windows 10 IoT Enterprise LTSC 21H2, build 19044.7807, e relatou que tudo funcionou. Ela confirmou estes pontos:

- O medidor acompanhou o Spotify depois da confirmação.
- O bipe tocou nos fones e não mexeu no medidor.
- Com a música pausada, a medição ficou ativa em silêncio. Ao fechar o Spotify, ela parou com aviso.
- No navegador, as abas com som entraram juntas na medição.
- O teste de microfone mostrou nível ao falar.

A captura por processo funcionou num build anterior ao 20348 indicado pela Microsoft. A troca de saída não foi informada. A causa do fechamento no primeiro ZIP continua sem confirmação; a R2 trocou a lista por botões e deixou de limpar os parâmetros da ativação.

