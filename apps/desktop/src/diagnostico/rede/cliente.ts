// 1.1e.4b · Cliente de teste em rede virtual. Não faz parte do app: o teste
// `rede` do Rust abre esta página num Chromium sem tela, dentro de um
// namespace de rede isolado, e troca a oferta e a resposta entre os dois
// clientes (sinalização mínima). A mídia reutiliza a ponte da 4a. A voz é um
// tom sintético; a voz recebida toca nos fones virtuais do PipeWire privado.
import { abrirPonte, TAXA } from "../ponteLive";
import type { Ponte } from "../audioLive";

type Rotulo = "live" | "voz";
interface Sinal {
  sdp: string;
  rotulos: Record<string, Rotulo>;
}

const TONS = [440, 550, 660, 880];
const LIMIAR_SOM = 0.05;
const LIMIAR_SILENCIO = 0.01;

// Amplitude de um tom puro (Goertzel com janela de Hann: um tom forte não
// espalha energia para as frequências vizinhas medidas).
function amplitude(amostras: Float32Array, freq: number): number {
  const w = (2 * Math.PI * freq) / TAXA;
  const c = 2 * Math.cos(w);
  const n = amostras.length;
  let [s1, s2] = [0, 0];
  for (let i = 0; i < n; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    [s1, s2] = [amostras[i] * hann + c * s1 - s2, s1];
  }
  return (4 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2))) / n;
}

function rms(amostras: Float32Array): number {
  let soma = 0;
  for (const a of amostras) soma += a * a;
  return Math.sqrt(soma / amostras.length);
}

// Uma trilha recebida: medida pela Web Audio. A voz toca nos fones; a Live só é medida.
class Receptor {
  elemento = new Audio();
  contexto = new AudioContext({ sampleRate: TAXA });
  janela: AnalyserNode;
  rapido: AnalyserNode;
  inicios: number[] = [];
  #alto = false;
  #timer: number;

  constructor(
    readonly fluxo: MediaStream,
    tocar: boolean,
  ) {
    this.elemento.muted = !tocar;
    this.elemento.srcObject = fluxo;
    void this.elemento.play().catch(() => {});
    void this.contexto.resume().catch(() => {});
    const fonte = this.contexto.createMediaStreamSource(fluxo);
    this.janela = this.contexto.createAnalyser();
    this.janela.fftSize = 8192;
    this.rapido = this.contexto.createAnalyser();
    this.rapido.fftSize = 256;
    fonte.connect(this.janela);
    fonte.connect(this.rapido);
    // Detecta o começo de cada som para medir o atraso de ponta a ponta.
    const curta = new Float32Array(256);
    this.#timer = window.setInterval(() => {
      this.rapido.getFloatTimeDomainData(curta);
      const nivel = rms(curta);
      if (!this.#alto && nivel > LIMIAR_SOM) {
        this.#alto = true;
        this.inicios.push(performance.timeOrigin + performance.now());
      } else if (this.#alto && nivel < LIMIAR_SILENCIO) this.#alto = false;
    }, 2);
  }

  ler() {
    const amostras = new Float32Array(this.janela.fftSize);
    this.janela.getFloatTimeDomainData(amostras);
    return { rms: rms(amostras), tons: Object.fromEntries(TONS.map((f) => [f, amplitude(amostras, f)])) };
  }

  fechar() {
    clearInterval(this.#timer);
    this.elemento.srcObject = null;
    void this.contexto.close().catch(() => {});
  }
}

let voz: { contexto: AudioContext; ganho: GainNode; fluxo: MediaStream } | null = null;
let ponte: Ponte | null = null;
let pc: RTCPeerConnection | null = null;
let rotulosRemotos: Record<string, Rotulo> = {};
const receptores = new Map<Rotulo, Receptor>();

function iniciarVoz(hz: number) {
  const contexto = new AudioContext({ sampleRate: TAXA });
  void contexto.resume().catch(() => {});
  const osc = contexto.createOscillator();
  osc.frequency.value = hz;
  const ganho = contexto.createGain();
  ganho.gain.value = 0.3;
  const destino = contexto.createMediaStreamDestination();
  osc.connect(ganho).connect(destino);
  osc.start();
  voz = { contexto, ganho, fluxo: destino.stream };
}

async function abrir(): Promise<number> {
  ponte?.fechar();
  ponte = await abrirPonte();
  return (ponte.canal as { id: number }).id;
}

function novaConexao(comLive: boolean): Record<string, Rotulo> {
  pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: "max-bundle" });
  pc.ontrack = (e) => {
    const fluxo = e.streams[0];
    const rotulo = fluxo && rotulosRemotos[fluxo.id];
    if (!rotulo || receptores.has(rotulo)) return;
    receptores.set(rotulo, new Receptor(fluxo, rotulo === "voz"));
  };
  const rotulos: Record<string, Rotulo> = {};
  if (voz) {
    pc.addTrack(voz.fluxo.getAudioTracks()[0], voz.fluxo);
    rotulos[voz.fluxo.id] = "voz";
  }
  if (comLive) {
    if (!ponte) throw new Error("ponte fechada");
    const fluxo = new MediaStream([ponte.trilha]);
    pc.addTrack(ponte.trilha, fluxo);
    rotulos[fluxo.id] = "live";
  }
  return rotulos;
}

// Sem trickle: a descrição só sai com os candidatos já reunidos.
async function descricaoCompleta(conexao: RTCPeerConnection): Promise<string> {
  if (conexao.iceGatheringState !== "complete") {
    await new Promise<void>((resolver) => {
      const prazo = setTimeout(resolver, 5000);
      conexao.addEventListener("icegatheringstatechange", () => {
        if (conexao.iceGatheringState === "complete") {
          clearTimeout(prazo);
          resolver();
        }
      });
    });
  }
  return conexao.localDescription!.sdp;
}

async function oferecer(comLive: boolean): Promise<Sinal> {
  const rotulos = novaConexao(comLive);
  await pc!.setLocalDescription();
  return { sdp: await descricaoCompleta(pc!), rotulos };
}

async function responder(oferta: Sinal, comLive: boolean): Promise<Sinal> {
  rotulosRemotos = oferta.rotulos;
  pc = null;
  const rotulos = novaConexao(comLive);
  await pc!.setRemoteDescription({ type: "offer", sdp: oferta.sdp });
  await pc!.setLocalDescription();
  return { sdp: await descricaoCompleta(pc!), rotulos };
}

async function concluir(resposta: Sinal) {
  rotulosRemotos = resposta.rotulos;
  await pc!.setRemoteDescription({ type: "answer", sdp: resposta.sdp });
}

async function ler() {
  const recebidas = Object.fromEntries([...receptores].map(([r, rec]) => [r, rec.ler()]));
  const rtp: Record<string, Record<string, unknown>> = {};
  let par: Record<string, unknown> | null = null;
  if (pc) {
    const relatorio = await pc.getStats();
    const trilhas = new Map([...receptores].map(([r, rec]) => [rec.fluxo.getAudioTracks()[0]?.id, r]));
    relatorio.forEach((s: Record<string, unknown>) => {
      if (s.type === "inbound-rtp") {
        const rotulo = trilhas.get(s.trackIdentifier as string);
        if (rotulo) rtp[rotulo] = s;
      }
      if (s.type === "transport" && typeof s.selectedCandidatePairId === "string") {
        const p = relatorio.get(s.selectedCandidatePairId);
        const local = relatorio.get(p?.localCandidateId);
        const remoto = relatorio.get(p?.remoteCandidateId);
        par = {
          local: `${local?.address}:${local?.port} ${local?.candidateType}`,
          remoto: `${remoto?.address}:${remoto?.port} ${remoto?.candidateType}`,
          rttMs: typeof p?.currentRoundTripTime === "number" ? p.currentRoundTripTime * 1000 : null,
        };
      }
    });
  }
  return { estado: pc?.connectionState ?? "fechada", recebidas, rtp, par, ponte: ponte?.metricas() ?? null };
}

function inicios(rotulo: Rotulo): number[] {
  return receptores.get(rotulo)?.inicios ?? [];
}

function desligar() {
  pc?.close();
  pc = null;
  receptores.forEach((r) => { r.fechar(); });
  receptores.clear();
  ponte?.fechar();
  ponte = null;
}

function mudarVoz(ligada: boolean) {
  if (voz) voz.ganho.gain.value = ligada ? 0.3 : 0;
}

Object.assign(window, { cliente: { iniciarVoz, abrir, oferecer, responder, concluir, ler, inicios, desligar, mudarVoz } });
