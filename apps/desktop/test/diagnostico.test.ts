// Diagnóstico de mídia (1.1e.1) com recursos simulados. Nenhum microfone,
// câmera ou tela de verdade é acionado e nenhuma permissão é pedida.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DiagnosticoMidia,
  codigoSeguro,
  falhaAoAutorizar,
  INTERVALO_AMOSTRA_MS,
  lerAmbiente,
  pedidosRust,
  PRAZO_SELETOR_MS,
  PRAZO_SINAL_MS,
  resultadoDeErro,
  type AmbienteMidia,
  type Autorizador,
  type Captura,
  type PedidoRust,
  type RespostaAutorizacao,
  type DispositivoMidia,
  type FluxoMidia,
  type Relogio,
  type Sonda,
  type TrilhaMidia,
} from "../src/diagnostico/midia.ts";
import { textoPresenca, textoResultado, textoRust, textoTentativa } from "../src/diagnostico/textos.ts";

// ── Simulações ────────────────────────────────────────────────────────────

class TrilhaFalsa implements TrilhaMidia {
  readyState = "live";
  paradas = 0;
  readonly ouvintes = new Set<() => void>();
  stop() {
    this.paradas++;
    this.readyState = "ended";
  }
  addEventListener(_tipo: "ended", ouvinte: () => void) {
    this.ouvintes.add(ouvinte);
  }
  removeEventListener(_tipo: "ended", ouvinte: () => void) {
    this.ouvintes.delete(ouvinte);
  }
  // A fonte acabou fora do app (dispositivo removido, janela fechada).
  terminar() {
    this.readyState = "ended";
    for (const ouvinte of [...this.ouvintes]) ouvinte();
  }
}

function fluxoFalso(quantidade = 1): FluxoMidia & { trilhas: TrilhaFalsa[] } {
  const trilhas = Array.from({ length: quantidade }, () => new TrilhaFalsa());
  return { trilhas, getTracks: () => trilhas };
}

// Promessa controlada pelo teste: simula a janela de permissão aberta.
function adiada<T>() {
  let resolver!: (valor: T) => void;
  let rejeitar!: (erro: unknown) => void;
  const promessa = new Promise<T>((ok, falha) => {
    resolver = ok;
    rejeitar = falha;
  });
  return { promessa, resolver, rejeitar };
}

class RelogioFalso implements Relogio {
  #proximo = 1;
  readonly pendentes = new Map<number, () => void>();
  agendar(acao: () => void) {
    const id = this.#proximo++;
    this.pendentes.set(id, acao);
    return id;
  }
  cancelar(id: unknown) {
    this.pendentes.delete(id as number);
  }
  // Roda os temporizadores agendados até agora (um passo de amostragem).
  passo(vezes = 1) {
    for (let i = 0; i < vezes; i++) {
      const agora = [...this.pendentes];
      this.pendentes.clear();
      for (const [, acao] of agora) acao();
    }
  }
}

interface Pedido {
  tipo: "user" | "display";
  restricoes: { audio: boolean; video: boolean };
  adiado: ReturnType<typeof adiada<FluxoMidia>>;
}

function montar(
  opcoes: { semMediaDevices?: boolean; semTela?: boolean; dispositivos?: DispositivoMidia[]; autorizador?: Autorizador } = {},
) {
  const pedidos: Pedido[] = [];
  let listagens = 0;
  const listagemAdiada = adiada<readonly DispositivoMidia[]>();
  const sondas: { recurso: Captura; fechadas: number; sinal: boolean; nivel: number | null }[] = [];
  let sondaFalha: Error | null = null;
  const relogio = new RelogioFalso();

  const mediaDevices = {
    getUserMedia(restricoes: { audio: boolean; video: boolean }) {
      const adiado = adiada<FluxoMidia>();
      pedidos.push({ tipo: "user", restricoes, adiado });
      return adiado.promessa;
    },
    enumerateDevices() {
      listagens++;
      return opcoes.dispositivos ? Promise.resolve(opcoes.dispositivos) : listagemAdiada.promessa;
    },
    ...(opcoes.semTela
      ? {}
      : {
          getDisplayMedia(restricoes: { audio: boolean; video: boolean }) {
            const adiado = adiada<FluxoMidia>();
            pedidos.push({ tipo: "display", restricoes, adiado });
            return adiado.promessa;
          },
        }),
  };

  const ambiente: AmbienteMidia = {
    contextoSeguro: true,
    temRTCPeerConnection: true,
    temSetSinkId: false,
    mediaDevices: opcoes.semMediaDevices ? undefined : mediaDevices,
  };

  const diagnostico = new DiagnosticoMidia({
    ambiente,
    relogio,
    autorizador: opcoes.autorizador,
    criarSonda: (recurso): Sonda => {
      if (sondaFalha !== null) throw sondaFalha;
      const sonda = { recurso, fechadas: 0, sinal: false, nivel: recurso === "microfone" ? 0 : null };
      sondas.push(sonda);
      return {
        amostra: () => ({ nivel: sonda.nivel, sinal: sonda.sinal }),
        fechar: () => {
          sonda.fechadas++;
        },
      };
    },
  });

  return {
    diagnostico,
    pedidos,
    sondas,
    relogio,
    listagemAdiada,
    get listagens() {
      return listagens;
    },
    falharSonda(erro: Error) {
      sondaFalha = erro;
    },
  };
}

const esperar = () => new Promise<void>((resolver) => setImmediate(resolver));

// Clique em "Testar", depois "Permitir uma vez" e, na tela, "Abrir seletor".
async function pedir(t: { diagnostico: DiagnosticoMidia }, recurso: Captura) {
  t.diagnostico.iniciar(recurso);
  t.diagnostico.permitirUmaVez();
  await esperar();
  if (recurso === "tela") t.diagnostico.abrirSeletor();
}

function erroNomeado(nome: string, mensagem = "detalhe interno do sistema") {
  const erro = new Error(mensagem);
  erro.name = nome;
  return erro;
}

// Nada de rótulos, identificadores ou mensagens de erro no estado.
function semDadosSensiveis(estado: unknown) {
  const texto = JSON.stringify(estado, (chave, valor) => (chave === "fluxo" ? undefined : valor));
  for (const proibido of ["Microfone USB da Fulana", "id-secreto", "grupo-secreto", "detalhe interno"]) {
    assert.ok(!texto.includes(proibido), `estado contém "${proibido}"`);
  }
}

// ── Ao abrir ──────────────────────────────────────────────────────────────

describe("ao abrir", () => {
  it("só detecta APIs: não pede permissão, não lista e não abre mídia", () => {
    const t = montar();
    const { linhas, captura } = t.diagnostico.estado();
    assert.equal(t.pedidos.length, 0);
    assert.equal(t.listagens, 0);
    assert.equal(captura, null);
    for (const linha of Object.values(linhas)) {
      assert.equal(linha.tentativa, "nao-testado");
      assert.equal(linha.resultado, null);
    }
    assert.equal(linhas.microfone.presente, true);
    assert.equal(linhas.tela.presente, true);
    assert.equal(linhas.saida.presente, false);
  });

  it("lerAmbiente lê presença sem chamar nenhuma função de mídia", () => {
    let chamadas = 0;
    const contar = () => {
      chamadas++;
      return Promise.reject(new Error("não deveria ser chamado"));
    };
    class ElementoComSaida {
      setSinkId() {}
    }
    const janela = {
      isSecureContext: true,
      RTCPeerConnection: function RTCPeerConnection() {},
      HTMLMediaElement: ElementoComSaida,
      navigator: { mediaDevices: { getUserMedia: contar, getDisplayMedia: contar, enumerateDevices: contar } },
    } as unknown as typeof globalThis;
    const ambiente = lerAmbiente(janela);
    assert.deepEqual(
      { seguro: ambiente.contextoSeguro, rtc: ambiente.temRTCPeerConnection, saida: ambiente.temSetSinkId },
      { seguro: true, rtc: true, saida: true },
    );
    assert.equal(chamadas, 0);

    const vazio = lerAmbiente({} as typeof globalThis);
    assert.deepEqual(
      [vazio.contextoSeguro, vazio.temRTCPeerConnection, vazio.temSetSinkId, vazio.mediaDevices],
      [false, false, false, undefined],
    );
  });
});

// ── Ausência de API ───────────────────────────────────────────────────────

describe("ausência de API", () => {
  it("sem mediaDevices: tudo ausente, nada é tentado e o texto não afirma ausência no sistema", async () => {
    const t = montar({ semMediaDevices: true });
    t.diagnostico.iniciar("microfone");
    t.diagnostico.iniciar("tela");
    await t.diagnostico.listarDispositivos();
    const { linhas, captura } = t.diagnostico.estado();
    assert.equal(captura, null);
    for (const recurso of ["dispositivos", "microfone", "camera", "tela"] as const) {
      assert.equal(linhas[recurso].presente, false);
      assert.equal(linhas[recurso].tentativa, "nao-testado");
      assert.equal(textoPresenca(recurso, linhas[recurso]), "Ausente na WebView");
    }
  });

  it("sem getDisplayMedia: só a tela fica ausente", async () => {
    const t = montar({ semTela: true });
    t.diagnostico.iniciar("tela");
    assert.equal(t.pedidos.length, 0);
    const { linhas } = t.diagnostico.estado();
    assert.equal(linhas.tela.presente, false);
    assert.equal(linhas.microfone.presente, true);
  });

  it("WebRTC e saída de som ficam como não testados", () => {
    const { linhas } = montar().diagnostico.estado();
    assert.equal(textoTentativa(linhas.webrtc.tentativa), "Não testado");
    assert.equal(textoTentativa(linhas.saida.tentativa), "Não testado");
  });
});

// ── Sucesso ───────────────────────────────────────────────────────────────

describe("captura com sucesso", () => {
  it("microfone: pede só áudio, espera sem chamar de sucesso e depois observa som", async () => {
    const t = montar();
    await pedir(t, "microfone");
    assert.deepEqual(t.pedidos[0]!.restricoes, { audio: true, video: false });

    let estado = t.diagnostico.estado();
    assert.equal(estado.captura?.fase, "aguardando");
    assert.equal(estado.linhas.microfone.tentativa, "aguardando");
    assert.equal(estado.linhas.microfone.resultado, null);

    const fluxo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    estado = t.diagnostico.estado();
    assert.equal(estado.captura?.fase, "ativa");
    assert.deepEqual(estado.linhas.microfone.resultado, { tipo: "trilha", situacao: "aberta", sinal: "aguardando" });

    // Trilha aberta ainda não é sinal observado.
    t.relogio.passo();
    assert.deepEqual(t.diagnostico.estado().linhas.microfone.resultado, { tipo: "trilha", situacao: "aberta", sinal: "aguardando" });

    t.sondas[0]!.sinal = true;
    t.sondas[0]!.nivel = 0.2;
    t.relogio.passo();
    estado = t.diagnostico.estado();
    assert.deepEqual(estado.linhas.microfone.resultado, { tipo: "trilha", situacao: "aberta", sinal: "observado" });
    assert.equal(estado.captura?.nivel, 0.2);
  });

  it("silêncio não é erro: sem sinal no prazo vira sem-sinal e a trilha segue aberta", async () => {
    const t = montar();
    await pedir(t, "microfone");
    t.pedidos[0]!.adiado.resolver(fluxoFalso());
    await esperar();
    t.relogio.passo(PRAZO_SINAL_MS / INTERVALO_AMOSTRA_MS - 1);
    assert.equal(t.diagnostico.estado().linhas.microfone.resultado?.tipo, "trilha");
    assert.deepEqual(t.diagnostico.estado().linhas.microfone.resultado, { tipo: "trilha", situacao: "aberta", sinal: "aguardando" });
    t.relogio.passo();
    const resultado = t.diagnostico.estado().linhas.microfone.resultado;
    assert.deepEqual(resultado, { tipo: "trilha", situacao: "aberta", sinal: "sem-sinal" });
    assert.match(textoResultado("microfone", resultado), /não é erro/);
  });

  it("câmera pede só vídeo e tela pede só vídeo (sem áudio)", async () => {
    const t = montar();
    await pedir(t, "camera");
    assert.deepEqual(t.pedidos[0]!.restricoes, { audio: false, video: true });
    t.pedidos[0]!.adiado.resolver(fluxoFalso());
    await esperar();
    t.diagnostico.parar();

    await pedir(t, "tela");
    assert.equal(t.pedidos[1]!.tipo, "display");
    assert.deepEqual(t.pedidos[1]!.restricoes, { audio: false, video: true });
  });

  it("uma captura por vez: um segundo pedido é ignorado", async () => {
    const t = montar();
    t.diagnostico.iniciar("microfone");
    t.diagnostico.iniciar("camera");
    assert.equal(t.diagnostico.estado().captura?.recurso, "microfone");
    t.diagnostico.permitirUmaVez();
    await esperar();
    t.diagnostico.iniciar("tela");
    t.diagnostico.abrirSeletor();
    assert.equal(t.pedidos.length, 1);
    t.pedidos[0]!.adiado.resolver(fluxoFalso());
    await esperar();
    t.diagnostico.iniciar("camera");
    t.diagnostico.permitirUmaVez();
    await esperar();
    assert.equal(t.pedidos.length, 1);
    assert.equal(t.diagnostico.estado().linhas.camera.tentativa, "nao-testado");
  });

  it("lista só contagens, sem rótulos nem identificadores", async () => {
    const t = montar({
      dispositivos: [
        { kind: "audioinput", label: "Microfone USB da Fulana", deviceId: "id-secreto", groupId: "grupo-secreto" },
        { kind: "audioinput" },
        { kind: "audiooutput" },
        { kind: "videoinput" },
      ] as DispositivoMidia[],
    });
    await t.diagnostico.listarDispositivos();
    const estado = t.diagnostico.estado();
    assert.deepEqual(estado.linhas.dispositivos.resultado, { tipo: "contagens", microfones: 2, saidas: 1, cameras: 1 });
    assert.equal(estado.linhas.dispositivos.tentativa, "testado");
    assert.equal(t.pedidos.length, 0, "listar não pede permissão");
    semDadosSensiveis(estado);
  });
});

// ── Recusa e erros ────────────────────────────────────────────────────────

describe("recusa e erros", () => {
  it("recusa: não abre sonda, não é sucesso e diz que a causa não é conhecida", async () => {
    const t = montar();
    await pedir(t, "camera");
    t.pedidos[0]!.adiado.rejeitar(erroNomeado("NotAllowedError"));
    await esperar();
    const estado = t.diagnostico.estado();
    assert.equal(estado.captura, null);
    assert.deepEqual(estado.linhas.camera, {
      presente: true,
      tentativa: "testado",
      resultado: { tipo: "recusada" },
      rust: { estado: "sem-tratador" },
    });
    assert.equal(t.sondas.length, 0);
    assert.match(textoResultado("camera", estado.linhas.camera.resultado), /não informa/);
    semDadosSensiveis(estado);
  });

  it("cada erro vira uma categoria; a mensagem do sistema nunca entra no estado", () => {
    assert.deepEqual(resultadoDeErro(erroNomeado("SecurityError")), { tipo: "recusada" });
    assert.deepEqual(resultadoDeErro(erroNomeado("NotFoundError")), { tipo: "sem-dispositivo" });
    assert.deepEqual(resultadoDeErro(erroNomeado("OverconstrainedError")), { tipo: "sem-dispositivo" });
    assert.deepEqual(resultadoDeErro(erroNomeado("NotReadableError")), { tipo: "indisponivel" });
    assert.deepEqual(resultadoDeErro(erroNomeado("AbortError")), { tipo: "erro", nome: "AbortError" });
    assert.deepEqual(resultadoDeErro(erroNomeado("nome com espaço /home/fulana")), { tipo: "erro", nome: "Erro" });
    assert.deepEqual(resultadoDeErro("texto solto"), { tipo: "erro", nome: "Erro" });
    assert.deepEqual(resultadoDeErro(null), { tipo: "erro", nome: "Erro" });
  });

  it("erro lançado na hora do pedido é tratado como falha", async () => {
    const t = montar();
    const ambiente: AmbienteMidia = {
      contextoSeguro: true,
      temRTCPeerConnection: false,
      temSetSinkId: false,
      mediaDevices: {
        getUserMedia: () => {
          throw erroNomeado("TypeError");
        },
      },
    };
    const diagnostico = new DiagnosticoMidia({ ambiente, relogio: t.relogio, criarSonda: () => assert.fail("sem sonda") });
    diagnostico.iniciar("microfone");
    diagnostico.permitirUmaVez();
    await esperar();
    assert.deepEqual(diagnostico.estado().linhas.microfone.resultado, { tipo: "erro", nome: "TypeError" });
    assert.equal(diagnostico.estado().captura, null);
  });

  it("resposta sem trilha não conta como captura", async () => {
    const t = montar();
    await pedir(t, "tela");
    t.pedidos[0]!.adiado.resolver(fluxoFalso(0));
    await esperar();
    assert.deepEqual(t.diagnostico.estado().linhas.tela.resultado, { tipo: "sem-trilha" });
    assert.equal(t.diagnostico.estado().captura, null);
  });

  it("falha da sonda libera a trilha e informa erro", async () => {
    const t = montar();
    t.falharSonda(erroNomeado("InvalidStateError"));
    await pedir(t, "microfone");
    const fluxo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    assert.equal(fluxo.trilhas[0]!.paradas, 1);
    assert.equal(fluxo.trilhas[0]!.ouvintes.size, 0);
    assert.equal(t.relogio.pendentes.size, 0);
    assert.deepEqual(t.diagnostico.estado().linhas.microfone.resultado, { tipo: "erro", nome: "InvalidStateError" });
  });

  it("falha ao listar dispositivos", async () => {
    const t = montar();
    const promessa = t.diagnostico.listarDispositivos();
    assert.equal(t.diagnostico.estado().listando, true);
    t.listagemAdiada.rejeitar(erroNomeado("NotAllowedError"));
    await promessa;
    assert.deepEqual(t.diagnostico.estado().linhas.dispositivos.resultado, { tipo: "recusada" });
    assert.equal(t.diagnostico.estado().listando, false);
  });
});

// ── Interrupção e limpeza ─────────────────────────────────────────────────

function conferirLimpo(t: ReturnType<typeof montar>, fluxo: ReturnType<typeof fluxoFalso>) {
  for (const trilha of fluxo.trilhas) {
    assert.equal(trilha.paradas >= 1, true, "trilha parada");
    assert.equal(trilha.ouvintes.size, 0, "ouvinte removido");
  }
  for (const sonda of t.sondas) assert.equal(sonda.fechadas, 1, "sonda fechada uma vez");
  assert.equal(t.relogio.pendentes.size, 0, "nenhum temporizador pendente");
  assert.equal(t.diagnostico.estado().captura, null);
}

describe("interrupção e limpeza", () => {
  it("fonte encerrada fora do app: interrompida, com tudo liberado", async () => {
    const t = montar();
    await pedir(t, "tela");
    const fluxo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    t.sondas[0]!.sinal = true;
    t.relogio.passo();
    fluxo.trilhas[0]!.terminar();
    conferirLimpo(t, fluxo);
    assert.deepEqual(t.diagnostico.estado().linhas.tela, {
      presente: true,
      tentativa: "testado",
      resultado: { tipo: "trilha", situacao: "interrompida", sinal: "observado" },
      rust: { estado: "sem-tratador" },
    });
  });

  it("Parar libera todas as trilhas, a sonda e o temporizador", async () => {
    const t = montar();
    await pedir(t, "camera");
    const fluxo = fluxoFalso(2);
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    t.diagnostico.parar();
    conferirLimpo(t, fluxo);
    assert.deepEqual(t.diagnostico.estado().linhas.camera.resultado, { tipo: "trilha", situacao: "parada", sinal: "aguardando" });
    // Não retoma sozinho.
    t.relogio.passo(100);
    assert.equal(t.pedidos.length, 1);
    assert.equal(t.diagnostico.estado().captura, null);
  });

  it("Voltar (destruir) com captura ativa libera tudo e pode repetir (StrictMode)", async () => {
    const t = montar();
    await pedir(t, "microfone");
    const fluxo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    t.diagnostico.destruir();
    t.diagnostico.destruir();
    conferirLimpo(t, fluxo);
    assert.equal(fluxo.trilhas[0]!.paradas, 1, "parada só uma vez");
  });

  it("depois de limpar, uma nova captura funciona", async () => {
    const t = montar();
    t.diagnostico.destruir();
    await pedir(t, "microfone");
    t.pedidos[0]!.adiado.resolver(fluxoFalso());
    await esperar();
    assert.equal(t.diagnostico.estado().captura?.fase, "ativa");
  });
});

// ── Resultado atrasado ────────────────────────────────────────────────────

describe("resultado atrasado", () => {
  it("permissão que chega depois de Cancelar: trilha parada na hora, sem sonda nem mudança", async () => {
    const t = montar();
    await pedir(t, "camera");
    t.diagnostico.parar();
    assert.deepEqual(t.diagnostico.estado().linhas.camera.resultado, { tipo: "cancelada", antesDoPedido: false });
    const antes = t.diagnostico.estado();

    const fluxo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    assert.equal(fluxo.trilhas[0]!.paradas, 1);
    assert.equal(t.sondas.length, 0);
    assert.equal(t.relogio.pendentes.size, 0);
    assert.equal(t.diagnostico.estado(), antes);
  });

  it("permissão que chega depois de Voltar: trilha parada na hora", async () => {
    const t = montar();
    await pedir(t, "tela");
    t.diagnostico.destruir();
    const fluxo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    assert.equal(fluxo.trilhas[0]!.paradas, 1);
    assert.equal(t.sondas.length, 0);
    assert.equal(t.diagnostico.estado().captura, null);
  });

  it("recusa que chega depois de Cancelar não muda o resultado", async () => {
    const t = montar();
    await pedir(t, "microfone");
    t.diagnostico.parar();
    t.pedidos[0]!.adiado.rejeitar(erroNomeado("NotAllowedError"));
    await esperar();
    assert.deepEqual(t.diagnostico.estado().linhas.microfone.resultado, { tipo: "cancelada", antesDoPedido: false });
  });

  it("resposta antiga não atrapalha uma captura nova", async () => {
    const t = montar();
    await pedir(t, "camera");
    t.diagnostico.parar();
    await pedir(t, "camera");
    const novo = fluxoFalso();
    t.pedidos[1]!.adiado.resolver(novo);
    await esperar();
    const antigo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(antigo);
    await esperar();
    assert.equal(antigo.trilhas[0]!.paradas, 1);
    assert.equal(novo.trilhas[0]!.paradas, 0);
    assert.equal(t.diagnostico.estado().captura?.fluxo, novo);
  });

  it("lista que chega depois de Voltar é descartada", async () => {
    const t = montar();
    const promessa = t.diagnostico.listarDispositivos();
    t.diagnostico.destruir();
    t.listagemAdiada.resolver([{ kind: "audioinput" }]);
    await promessa;
    const estado = t.diagnostico.estado();
    assert.equal(estado.listando, false);
    assert.equal(estado.linhas.dispositivos.resultado, null);
    assert.equal(estado.linhas.dispositivos.tentativa, "nao-testado");
  });
});

// ── Avisos ────────────────────────────────────────────────────────────────

it("avisa os assinantes a cada mudança e para de avisar ao cancelar a assinatura", async () => {
  const t = montar();
  let avisos = 0;
  const cancelar = t.diagnostico.assinar(() => avisos++);
  t.diagnostico.iniciar("microfone");
  assert.equal(avisos, 1);
  cancelar();
  t.diagnostico.parar();
  assert.equal(avisos, 1);
});

// ── Confirmação do app e tratador nativo (Prompt 12A) ─────────────────────

// Tratador simulado: cada autorização e cada encerramento ficam pendentes
// até o teste decidir.
function autorizadorFalso() {
  const autorizacoes: { recurso: Captura; adiado: ReturnType<typeof adiada<RespostaAutorizacao>> }[] = [];
  const encerramentos: { tentativa: number; adiado: ReturnType<typeof adiada<PedidoRust[]>> }[] = [];
  const autorizador: Autorizador = {
    autorizar(recurso) {
      const adiado = adiada<RespostaAutorizacao>();
      autorizacoes.push({ recurso, adiado });
      return adiado.promessa;
    },
    encerrar(tentativa) {
      const adiado = adiada<PedidoRust[]>();
      encerramentos.push({ tentativa, adiado });
      return adiado.promessa;
    },
  };
  return { autorizador, autorizacoes, encerramentos };
}

function montarComTratador() {
  const falso = autorizadorFalso();
  return { ...montar({ autorizador: falso.autorizador }), ...falso };
}

describe("confirmação do app", () => {
  it("Testar só abre a confirmação: nada é pedido ao Rust nem à WebView", () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("microfone");
    assert.equal(t.diagnostico.estado().captura?.fase, "confirmando");
    assert.equal(t.autorizacoes.length, 0);
    assert.equal(t.pedidos.length, 0);
    assert.equal(t.diagnostico.estado().linhas.microfone.tentativa, "nao-testado");
  });

  it("Cancelar na confirmação: nada é pedido e o resultado diz isso", () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("camera");
    t.diagnostico.parar();
    assert.equal(t.autorizacoes.length, 0);
    assert.equal(t.pedidos.length, 0);
    const resultado = t.diagnostico.estado().linhas.camera.resultado;
    assert.deepEqual(resultado, { tipo: "cancelada", antesDoPedido: true });
    assert.match(textoResultado("camera", resultado), /Nada foi pedido/);
  });

  it("Voltar na confirmação também não pede nada", () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("tela");
    t.diagnostico.destruir();
    t.diagnostico.permitirUmaVez();
    assert.equal(t.autorizacoes.length, 0);
    assert.equal(t.pedidos.length, 0);
  });
});

describe("autorização no tratador nativo", () => {
  it("microfone: autoriza só o microfone, pede depois da autorização e encerra ao responder", async () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("microfone");
    t.diagnostico.permitirUmaVez();
    t.diagnostico.permitirUmaVez(); // clique duplo não repete
    assert.equal(t.autorizacoes.length, 1);
    assert.equal(t.autorizacoes[0]!.recurso, "microfone");
    assert.equal(t.pedidos.length, 0, "a WebView só é chamada depois da autorização");
    assert.equal(t.diagnostico.estado().captura?.fase, "autorizando");

    t.autorizacoes[0]!.adiado.resolver({ tipo: "autorizado", tentativa: 7 });
    await esperar();
    assert.equal(t.pedidos.length, 1);
    assert.deepEqual(t.pedidos[0]!.restricoes, { audio: true, video: false });
    assert.equal(t.encerramentos.length, 0, "ainda aguardando a WebView");

    const fluxo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    assert.equal(t.encerramentos.length, 1);
    assert.equal(t.encerramentos[0]!.tentativa, 7);
    assert.deepEqual(t.diagnostico.estado().linhas.microfone.rust, { estado: "consultando" });
    assert.equal(t.diagnostico.estado().captura?.fase, "ativa");

    t.encerramentos[0]!.adiado.resolver([{ tipo: "microfone", decisao: "permitido", daTentativa: true }]);
    await esperar();
    const rust = t.diagnostico.estado().linhas.microfone.rust;
    assert.deepEqual(rust, { estado: "chegou", pedidos: [{ tipo: "microfone", decisao: "permitido", daTentativa: true }] });
    assert.match(textoRust(rust)!, /microfone: permitido/);

    // Parar depois não encerra de novo: a autorização já acabou.
    t.diagnostico.parar();
    assert.equal(t.encerramentos.length, 1);
    assert.equal(fluxo.trilhas[0]!.paradas, 1);
  });

  it("recusa da WebView sem pedido no Rust: diz que não chegou, sem inventar causa", async () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("camera");
    t.diagnostico.permitirUmaVez();
    t.autorizacoes[0]!.adiado.resolver({ tipo: "autorizado", tentativa: 1 });
    await esperar();
    t.pedidos[0]!.adiado.rejeitar(erroNomeado("NotAllowedError"));
    await esperar();
    t.encerramentos[0]!.adiado.resolver([]);
    await esperar();
    const linha = t.diagnostico.estado().linhas.camera;
    assert.deepEqual(linha.resultado, { tipo: "recusada" });
    assert.deepEqual(linha.rust, { estado: "nao-chegou" });
    assert.match(textoRust(linha.rust)!, /causa não é conhecida/);
  });

  it("tratador recusa autorizar (janela ou origem): nada é pedido à WebView", async () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("microfone");
    t.diagnostico.permitirUmaVez();
    t.autorizacoes[0]!.adiado.resolver({ tipo: "recusado", motivo: "origem-invalida" });
    await esperar();
    const estado = t.diagnostico.estado();
    assert.equal(t.pedidos.length, 0);
    assert.equal(estado.captura, null);
    assert.deepEqual(estado.linhas.microfone.resultado, { tipo: "nao-autorizado" });
    assert.deepEqual(estado.linhas.microfone.rust, { estado: "autorizacao-recusada", motivo: "origem-invalida" });
    assert.match(textoRust(estado.linhas.microfone.rust)!, /origem inesperada/);
  });

  it("falha ao autorizar (exceção) também não pede nada", async () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("camera");
    t.diagnostico.permitirUmaVez();
    t.autorizacoes[0]!.adiado.rejeitar(new Error("algo /home/fulana"));
    await esperar();
    assert.equal(t.pedidos.length, 0);
    assert.deepEqual(t.diagnostico.estado().linhas.camera.rust, { estado: "autorizacao-recusada", motivo: "erro" });
  });

  it("sem tratador nesta plataforma: segue para a WebView e não encerra nada", async () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("microfone");
    t.diagnostico.permitirUmaVez();
    t.autorizacoes[0]!.adiado.resolver(falhaAoAutorizar("Command diagnostico_autorizar not found"));
    await esperar();
    assert.equal(t.pedidos.length, 1);
    t.pedidos[0]!.adiado.rejeitar(erroNomeado("NotAllowedError"));
    await esperar();
    assert.equal(t.encerramentos.length, 0);
    assert.deepEqual(t.diagnostico.estado().linhas.microfone.rust, { estado: "sem-tratador" });
  });

  it("Cancelar enquanto autoriza: a autorização tardia é encerrada e nada é pedido", async () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("camera");
    t.diagnostico.permitirUmaVez();
    t.diagnostico.parar();
    assert.deepEqual(t.diagnostico.estado().linhas.camera.resultado, { tipo: "cancelada", antesDoPedido: true });
    t.autorizacoes[0]!.adiado.resolver({ tipo: "autorizado", tentativa: 3 });
    await esperar();
    assert.equal(t.pedidos.length, 0);
    assert.deepEqual(t.encerramentos.map((e) => e.tentativa), [3]);
    assert.equal(t.diagnostico.estado().captura, null);
  });

  it("Cancelar aguardando a WebView: encerra no Rust na hora e para a trilha tardia", async () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("camera");
    t.diagnostico.permitirUmaVez();
    t.autorizacoes[0]!.adiado.resolver({ tipo: "autorizado", tentativa: 4 });
    await esperar();
    t.diagnostico.parar();
    assert.deepEqual(t.encerramentos.map((e) => e.tentativa), [4]);
    assert.deepEqual(t.diagnostico.estado().linhas.camera.resultado, { tipo: "cancelada", antesDoPedido: false });
    const fluxo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    assert.equal(fluxo.trilhas[0]!.paradas, 1);
    assert.equal(t.sondas.length, 0);
  });

  it("repetição: cada tentativa tem a própria autorização e o relato antigo não sobrescreve o novo", async () => {
    const t = montarComTratador();
    for (const tentativa of [1, 2]) {
      t.diagnostico.iniciar("microfone");
      t.diagnostico.permitirUmaVez();
      t.autorizacoes.at(-1)!.adiado.resolver({ tipo: "autorizado", tentativa });
      await esperar();
      t.pedidos.at(-1)!.adiado.rejeitar(erroNomeado("NotAllowedError"));
      await esperar();
    }
    assert.deepEqual(t.autorizacoes.map((a) => a.recurso), ["microfone", "microfone"]);
    assert.deepEqual(t.encerramentos.map((e) => e.tentativa), [1, 2]);
    t.encerramentos[1]!.adiado.resolver([]);
    t.encerramentos[0]!.adiado.resolver([{ tipo: "microfone", decisao: "permitido", daTentativa: true }]);
    await esperar();
    assert.deepEqual(t.diagnostico.estado().linhas.microfone.rust, { estado: "nao-chegou" });
  });

  it("erro ao consultar o tratador não libera nada e é informado", async () => {
    const t = montarComTratador();
    t.diagnostico.iniciar("microfone");
    t.diagnostico.permitirUmaVez();
    t.autorizacoes[0]!.adiado.resolver({ tipo: "autorizado", tentativa: 9 });
    await esperar();
    t.pedidos[0]!.adiado.rejeitar(erroNomeado("NotAllowedError"));
    await esperar();
    t.encerramentos[0]!.adiado.rejeitar(new Error("falhou"));
    await esperar();
    assert.deepEqual(t.diagnostico.estado().linhas.microfone.rust, { estado: "erro-consulta" });
  });
});

describe("tela: seletor ligado ao clique", () => {
  async function autorizarTela(t: ReturnType<typeof montarComTratador>, tentativa = 5) {
    t.diagnostico.iniciar("tela");
    t.diagnostico.permitirUmaVez();
    assert.equal(t.autorizacoes[0]!.recurso, "tela");
    t.autorizacoes[0]!.adiado.resolver({ tipo: "autorizado", tentativa });
    await esperar();
  }

  it("depois de autorizar, espera o clique; o pedido sai no próprio clique, só vídeo", async () => {
    const t = montarComTratador();
    await autorizarTela(t);
    assert.equal(t.diagnostico.estado().captura?.fase, "pronta");
    assert.equal(t.pedidos.length, 0, "não abre o seletor sozinho");
    t.diagnostico.abrirSeletor();
    // Sem nenhum await entre o clique e o pedido.
    assert.equal(t.pedidos.length, 1);
    assert.equal(t.pedidos[0]!.tipo, "display");
    assert.deepEqual(t.pedidos[0]!.restricoes, { audio: false, video: true });
    assert.equal(t.relogio.pendentes.size, 0, "prazo do seletor cancelado");
    t.diagnostico.abrirSeletor();
    assert.equal(t.pedidos.length, 1, "um clique, um pedido");
  });

  it("autorização vence sem clique: expira, encerra no Rust e não abre nada", async () => {
    const t = montarComTratador();
    await autorizarTela(t, 6);
    t.relogio.passo();
    assert.equal(PRAZO_SELETOR_MS < 30_000, true, "o app desiste antes do Rust");
    assert.deepEqual(t.diagnostico.estado().linhas.tela.resultado, { tipo: "expirada" });
    assert.deepEqual(t.encerramentos.map((e) => e.tentativa), [6]);
    t.diagnostico.abrirSeletor();
    assert.equal(t.pedidos.length, 0);
  });

  it("Cancelar com o seletor ainda fechado: encerra e não pede", async () => {
    const t = montarComTratador();
    await autorizarTela(t, 8);
    t.diagnostico.parar();
    assert.deepEqual(t.encerramentos.map((e) => e.tentativa), [8]);
    assert.deepEqual(t.diagnostico.estado().linhas.tela.resultado, { tipo: "cancelada", antesDoPedido: true });
    assert.equal(t.relogio.pendentes.size, 0);
    assert.equal(t.pedidos.length, 0);
  });

  it("Voltar com o seletor aberto: encerra sem mostrar e para a trilha tardia", async () => {
    const t = montarComTratador();
    await autorizarTela(t, 10);
    t.diagnostico.abrirSeletor();
    t.diagnostico.destruir();
    assert.deepEqual(t.encerramentos.map((e) => e.tentativa), [10]);
    const fluxo = fluxoFalso();
    t.pedidos[0]!.adiado.resolver(fluxo);
    await esperar();
    assert.equal(fluxo.trilhas[0]!.paradas, 1);
  });
});

describe("dados vindos do tratador", () => {
  it("falhaAoAutorizar separa comando inexistente de recusa e nunca guarda texto livre", () => {
    assert.deepEqual(falhaAoAutorizar("Command diagnostico_autorizar not found"), { tipo: "sem-tratador" });
    assert.deepEqual(falhaAoAutorizar("janela-invalida"), { tipo: "recusado", motivo: "janela-invalida" });
    assert.deepEqual(falhaAoAutorizar("Command x not allowed by ACL"), { tipo: "recusado", motivo: "erro" });
    assert.deepEqual(falhaAoAutorizar(new Error("/home/fulana")), { tipo: "recusado", motivo: "erro" });
    assert.equal(codigoSeguro("Origem Invalida"), "erro");
    assert.equal(codigoSeguro("a".repeat(31)), "erro");
  });

  it("pedidosRust aceita só o formato esperado, com limite", () => {
    const bruto = [
      ["microfone", "permitido", true],
      ["tela", "sem-autorizacao", false],
      ["http://127.0.0.1:1420/segredo", "permitido", true],
      ["camera", "permitido"],
      "lixo",
      ...Array.from({ length: 30 }, () => ["camera", "tipo-diferente", true]),
    ];
    const pedidos = pedidosRust(bruto);
    assert.equal(pedidos.length <= 16, true);
    assert.deepEqual(pedidos[0], { tipo: "microfone", decisao: "permitido", daTentativa: true });
    assert.deepEqual(pedidos[1], { tipo: "tela", decisao: "sem-autorizacao", daTentativa: false });
    assert.deepEqual(pedidos[2], { tipo: "erro", decisao: "permitido", daTentativa: true });
    assert.deepEqual(pedidosRust("nada"), []);
    assert.deepEqual(pedidosRust(null), []);
  });
});

it("erro 4 libera a tela e uma falha anterior não derruba a segunda tentativa", async () => {
  const t = montar();
  await pedir(t, "tela");
  const a = fluxoFalso();
  t.pedidos[0]!.adiado.resolver(a);
  await esperar();
  t.diagnostico.falhaNaPrevia(a, 4);
  assert.equal(a.trilhas[0]!.paradas, 1);
  assert.equal(t.relogio.pendentes.size, 0);
  assert.equal(t.diagnostico.estado().captura, null);
  assert.match(textoResultado("tela", t.diagnostico.estado().linhas.tela.resultado), /vídeo 4/);
  await pedir(t, "tela");
  assert.equal(t.pedidos.length, 2);
  const b = fluxoFalso();
  t.pedidos[1]!.adiado.resolver(b);
  await esperar();
  t.diagnostico.falhaNaPrevia(a, 4);
  assert.equal(t.diagnostico.estado().captura?.fluxo, b);
  t.diagnostico.parar();
  assert.equal(b.trilhas[0]!.paradas, 1);
});
