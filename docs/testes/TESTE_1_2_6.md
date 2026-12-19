# 1.2.6 · Verificações automáticas

## O que mudou

- Workflow [Verificações](../../.github/workflows/verificacoes.yml) no GitHub Actions: Ubuntu 24.04 e Windows Server 2025, em push na `main` e pull request para ela. Só leitura, sem segredos, limite de 60 minutos e cancelamento da execução anterior do mesmo ramo.
- Biome 2.6.11 como dependência de desenvolvimento na raiz, configurado em `biome.json` só para o código da equipe (servidor, desktop, shared e scripts em `docs`).
- Scripts novos na raiz: `lint`, `format:check`, `rust:fmt` e `rust:clippy`. Nenhum altera arquivos.
- O README explica o que bloqueia e o que é só relatório.

## Conferir no GitHub (depois que o workflow for publicado)

1. Abra o repositório no GitHub e clique em **Actions**.
2. Clique em **Verificações** na lista da esquerda e depois na execução mais recente.
3. Devem aparecer dois quadros: **ubuntu-24.04** e **windows-2025**. Verde ✓ significa que todas as verificações que bloqueiam passaram.
4. A primeira execução no Windows pode levar de 20 a 40 minutos, porque compila o Rust do zero.

### Se aparecer um X vermelho

1. Clique no quadro com X (ubuntu ou windows).
2. Procure o **primeiro** passo com X, de cima para baixo. Os passos depois dele podem ter falhado só por consequência.
3. Abra esse passo e role até as primeiras linhas com `error`, `✖` ou `failing tests`. O nome do teste aparece ali.
4. Os três passos **Relatório · …** podem aparecer com aviso sem deixar o quadro vermelho. Eles mostram a dívida antiga de estilo e não bloqueiam.

### Reproduzir no seu PC

Na pasta raiz, rode o mesmo comando do passo que falhou. Por exemplo:

```bash
npm run test:server
```

A tabela do README diz qual comando corresponde a cada passo. O CI instala com `npm ci --ignore-scripts`. A opção desativa os scripts de instalação explicitamente, independentemente das permissões locais do npm.

## Verificações da implementação

Feitas numa cópia limpa do projeto, sem `.env`, `node_modules`, `target`, bancos ou dados pessoais, no Artix Linux com Node 26.15.0. A instalação usou o npm 11.21.3, o mesmo que acompanha o Node 26.15.0 no CI. Os testes rodaram **sem internet** (`unshare -rn`, só com loopback).

| Passo | Resultado |
|---|---|
| `npm ci --ignore-scripts` (npm 11.21.3) | passou |
| `npm run typecheck` | passou |
| `npm run rust:clippy` | passou, 7 avisos e nenhum erro |
| `npm run test:server` | **1 falha intermitente**, já corrigida (ver abaixo); 283 passaram e 2 foram pulados por falta de `.git` na cópia |
| `npm run test:desktop` | 305 de 305 |
| `npm run build` | passou |
| `npm run lint` (relatório) | 24 erros, 99 avisos e 14 informações, igual à medição inicial |
| `npm run format:check` (relatório) | 51 de 73 arquivos com diferenças |
| `npm run rust:fmt` (relatório) | 179 trechos com diferenças |

Os testes rodaram numa rede privada só com loopback (`127.0.0.1`), sem internet. Na primeira tentativa, eu tinha esquecido de ligar o loopback. Por isso o teste "responde com Connection: close e termina sem esperar o keep-alive" falhou com `ENETUNREACH` e o `test:desktop` travou em "perfil: desktop com servidor isolado". Foi uma falha do ambiente de teste, não do projeto: com o loopback ligado, os dois passaram.

### Teste intermitente encontrado

`apps/server/test/servidores.test.ts`, teste "nomes: trim, acentos, emojis compostos, repetidos e 64 pontos de código". O teste já existia e falhou na cópia limpa. Rodado sozinho 30 vezes, falhou 10.

Causa: a lista é ordenada por `createdAt` (milissegundos) e, em caso de empate, pelo `id`, que é um UUID aleatório. Dois servidores criados no mesmo milissegundo saem em ordem sorteada, mas o teste espera a ordem de criação. O produto não perde dados, só a ordem entre empates é arbitrária. Corrigido só no teste, com aprovação: a ordem esperada agora segue a mesma regra da API (`createdAt` e, no empate, `id`), e a comparação usa id e nome. O produto não mudou. Depois da correção, o teste passou 30 vezes de 30 rodando sozinho, e a suíte do servidor passou com 286 de 286.

### Classificação dos 24 erros do Biome

Nenhum é um defeito confirmado. Nenhuma correção automática foi aplicada.

| Regra | Qtd. | Onde | Avaliação |
|---|---|---|---|
| `useExhaustiveDependencies` | 7 | Convites, TelaConta, TelaServidores (2), ProvaLiveLocal (2), TelaDiagnostico | Baixa. Cinco são dependências extras de propósito, que disparam recarga ou devolvem o foco (`revisao`, `sessao.fase`, `atualizando`, `fase`). Em TelaServidores:78, `atualizando` fica fora de propósito, como diz o comentário: só uma resposta nova da lista libera o envio. Em ProvaLiveLocal:70, a limpeza usa `desligar` de uma renderização antiga, mas ele só lê uma ref e chama setters estáveis. Aplicar o "conserto" automático mudaria o comportamento e removeria gatilhos. |
| `noControlCharactersInRegex` | 5 | `packages/shared/src/index.ts` (regex da bio) | Falso positivo: a regex existe justamente para recusar caracteres de controle. |
| `useIterableCallbackReturn` | 3 | diagnóstico e teste | Estilo: `forEach` com seta que devolve valor. Nenhum efeito. |
| `noAutofocus` | 3 | SecaoAudioLive (só desenvolvimento) | Baixa. O foco é deliberado. Rever se o diagnóstico virar tela do produto. |
| `useSemanticElements` | 2 | SeletorTema (produto), ProvaLiveLocal | Baixa, acessibilidade: `div role="group"` funciona. Avaliar `fieldset` no SeletorTema. |
| `noStaticElementInteractions` | 1 | TelaDiagnostico (só desenvolvimento) | Baixa: Escape tratado no contêiner. |
| `noArrayIndexKey` | 1 | TelaDiagnostico (só desenvolvimento) | Baixa: lista fixa de entradas, sem reordenação. |
| `noAssignInExpressions` | 1 | `audioLive.test.ts` | Estilo, só no teste. |
| `noPrecisionLoss` | 1 | `cadastro.test.ts` | Sem efeito: o teste só precisa de uma senha numérica para ser recusada. |

Em código do produto: 5 `useExhaustiveDependencies` e 1 `useSemanticElements`. O resto está no diagnóstico de desenvolvimento, nos testes ou é falso positivo.

- YAML conferido com PyYAML: dois gatilhos e 14 passos. SHAs das ações conferidos pela API do GitHub e por `git ls-remote`: `actions/checkout` v7.0.1 e `actions/setup-node` v7.2.0.
- Depois da publicação, a [execução 49996129360](https://github.com/kohagizpk/Morro-da-Sapazana/actions/runs/49996129360) do commit `387c043` passou no Ubuntu 24.04 e no Windows Server 2025. Os relatórios de estilo continuam sem bloquear. O actionlint não estava instalado e não foi baixado.

## Limites conhecidos

- **Windows:** o CI confirmou a compilação e os testes automatizados no Windows Server 2025. A interface e os dispositivos no Windows 10/11 exigem testes próprios.
- **Diagnóstico de áudio do Windows.** O CI usa as opções padrão. O módulo nativo `diagnostico_audio_windows.rs` exige Windows e a opção `diagnostico-teste`, ausente neste workflow. Já as regras de `regras.rs` também entram via `cfg(test)` em qualquer sistema. O Clippy analisa essas regras com `--all-targets`. O workflow original não executava os testes Rust. A revisão posterior adicionou cargo test e a auditoria npm. Na revisão local no Linux, os 9 testes de regras passaram com `cargo test --offline --locked --manifest-path apps/desktop/src-tauri/Cargo.toml regras_audio_windows`. A captura real continua dependendo de teste no Windows.
- **Código `cfg(dev)` do Linux:** está coberto. O `tauri-build` considera desenvolvimento quando falta a feature `custom-protocol`, então `typecheck` e `rust:clippy` compilam esse código. O `npm run build` não compila.
- **Linux:** a lista de pacotes veio do `Cargo.lock` (WebKitGTK 4.1 e D-Bus). Se o Ubuntu exigir outro pacote, o passo **Bibliotecas do Tauri** ou o **typecheck** vai falhar mostrando o nome dele.
- **Rust:** o CI usa o Rust estável do dia. Localmente foi usado o 1.100.1. Uma versão nova do Clippy pode trazer avisos novos, que não bloqueiam.
- Sem cache de dependências: cada execução baixa tudo de novo. Avaliar cache depois de medir os tempos reais.
- Provas de mídia com ambiente especial, hardware e telas continuam manuais.

## Limpeza

Nada a apagar. `lint`, `format:check`, `rust:fmt` e `rust:clippy` não alteram arquivos. A compilação gera `dist` e `target`, que o Git já ignora.
