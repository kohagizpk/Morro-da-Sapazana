// Seção "Áudio da Live" do diagnóstico (1.1e.2 no Linux, 1.1e.3 no Windows).
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, Circle, ListMusic, Radio, Square, Volume2, X } from "lucide-react";
import { AudioLive, DURACAO_SOM_MS, FREQUENCIA_SOM, textoAviso, tocarComWebAudio } from "./audioLive";
import { abrirPonte } from "./ponteLive";
import ProvaLiveLocal from "./ProvaLiveLocal";

function textoNivel(rms: number): string {
  // Abaixo de cerca de -80 dBFS, chamamos de silêncio.
  if (rms < 0.0001) return "silêncio";
  return `${Math.round(20 * Math.log10(rms))} dB`;
}

export default function SecaoAudioLive() {
  const [audio] = useState(() => new AudioLive((comando, argumentos) => invoke(comando, argumentos), tocarComWebAudio, undefined, abrirPonte));
  const e = useSyncExternalStore(audio.assinar, audio.estado);
  const id = useId();

  useEffect(() => {
    const sair = () => audio.destruir();
    window.addEventListener("pagehide", sair);
    return () => {
      window.removeEventListener("pagehide", sair);
      sair();
    };
  }, [audio]);

  const nome = e.opcoes.find((o) => o.opcao === e.escolhida)?.nome ?? "";
  const medindo = e.fase === "ativa" || e.fase === "iniciando";

  return (
    <section className="diagnostico__bloco" aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`} className="diagnostico__subtitulo">Áudio da Live</h2>
      <p className="diagnostico__aviso">
        Mede o som de um aplicativo escolhido, como ele iria para a Live. O som continua nos fones. Na Live local, o áudio chega ao receptor neste computador. Nada é gravado. A janela escolhida no seletor de tela não define este
        som. No Windows, entram também os programas abertos pelo aplicativo escolhido: num navegador, todas as abas com
        som.
      </p>

      {e.aviso !== null && (
        <p className="diagnostico__alerta" role="alert">
          {textoAviso(e.aviso)}
        </p>
      )}

      {(e.fase === "parado" || e.fase === "listando") && (
        <div className="diagnostico__acoes diagnostico__espaco">
          <button type="button" className="botao-conta" aria-disabled={e.fase === "listando" || undefined} onClick={() => void audio.listar()}>
            <ListMusic aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            Listar aplicativos com som
          </button>
        </div>
      )}

      {e.fase === "escolhendo" && (
        <fieldset className="diagnostico__fontes">
          <legend>Qual aplicativo vai para a Live?</legend>
          {e.opcoes.length === 0 && <p className="diagnostico__nota">Nenhum aplicativo tocando som agora. Dê play e liste de novo.</p>}
          {e.opcoes.map((o) => (
            <button
              key={o.opcao}
              className="botao-conta diagnostico__fonte"
              type="button"
              disabled={o.recusa !== null}
              data-recusada={o.recusa !== null || undefined}
              aria-pressed={e.escolhida === o.opcao}
              onClick={() => audio.escolher(o.opcao)}
            >
              {e.escolhida === o.opcao && <Check aria-hidden="true" size={16} />}
              <span>
                {o.nome}
                {o.recusa !== null && <span className="diagnostico__nota">{textoAviso(o.recusa)}</span>}
              </span>
            </button>
          ))}
          <div className="diagnostico__acoes">
            <button
              type="button"
              className="botao-conta botao-conta--principal"
              aria-disabled={e.escolhida === null || undefined}
              onClick={() => audio.pedirConfirmacao()}
            >
              Medir este aplicativo
            </button>
            <button type="button" className="botao-conta" onClick={() => void audio.listar()}>
              Listar de novo
            </button>
          </div>
        </fieldset>
      )}

      <div className="diagnostico__captura" data-ativa={e.fase === "confirmando" || medindo}>
        <p id={`${id}-pergunta`} className="diagnostico__indicador" role="status" data-fase={e.fase === "ativa" ? "ativa" : "parado"}>
          {e.fase === "confirmando" && <>Medir o som de “{nome}”? Só esse aplicativo entra. A voz da chamada e os sons do Sapazana ficam de fora.</>}
          {e.fase === "iniciando" && <>Ligando a medição…</>}
          {e.fase === "ativa" && (
            <>
              <Circle aria-hidden="true" focusable="false" size={12} strokeWidth={0} fill="currentColor" />
              Medindo o som de “{nome}” agora
            </>
          )}
        </p>
        {e.fase === "confirmando" && (
          <div className="diagnostico__acoes">
            <button type="button" className="botao-conta" autoFocus onClick={() => audio.cancelar()}>
              <X aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              Cancelar
            </button>
            <button type="button" className="botao-conta botao-conta--principal" aria-describedby={`${id}-pergunta`} onClick={() => void audio.confirmar()}>
              <Check aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              Medir agora
            </button>
            <button type="button" className="botao-conta" aria-describedby={`${id}-pergunta`} onClick={() => void audio.confirmar(true)}>
              <Radio aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              Medir e enviar pela Live local
            </button>
          </div>
        )}
        {medindo && (
          <div className="diagnostico__acoes">
            <button type="button" className="botao-conta botao-conta--principal" autoFocus onClick={() => audio.parar()}>
              <Square aria-hidden="true" focusable="false" size={14} strokeWidth={2} />
              Parar
            </button>
          </div>
        )}
      </div>
      {e.fase === "ativa" && (
        <div className="diagnostico__medidor">
          <label htmlFor={`${id}-medidor`}>Nível da trilha da Live (não toca nos fones)</label>
          <meter id={`${id}-medidor`} min={0} max={1} value={Math.min(1, e.rms * 4)} />
          <span aria-live="off">{textoNivel(e.rms)}</span>
        </div>
      )}
      {e.fase === "ativa" && e.ponte !== null && <ProvaLiveLocal ponte={e.ponte} />}

      <h3 className="diagnostico__subtitulo diagnostico__espaco">Som de teste (faz o papel da voz recebida)</h3>
      <div className="diagnostico__captura" data-ativa={e.som !== "parado"}>
        <p className="diagnostico__indicador" role="status" data-fase={e.som === "tocando" ? "ativa" : "parado"}>
          {e.som === "avisando" &&
            `Vai tocar um bipe baixo de ${FREQUENCIA_SOM} Hz por ${DURACAO_SOM_MS / 1000} segundos nos seus fones. Ele não deve mexer no medidor da Live.`}
          {e.som === "tocando" && (
            <>
              <Volume2 aria-hidden="true" focusable="false" size={14} strokeWidth={2} />
              Tocando o som de teste
            </>
          )}
        </p>
        <div className="diagnostico__acoes">
          {e.som === "parado" && (
            <button type="button" className="botao-conta" onClick={() => audio.avisarSom()}>
              <Volume2 aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              Tocar som de teste
            </button>
          )}
          {e.som !== "parado" && (
            <button type="button" className="botao-conta" autoFocus onClick={() => audio.pararSom()}>
              <X aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              {e.som === "tocando" ? "Interromper" : "Cancelar"}
            </button>
          )}
          {e.som === "avisando" && (
            <button type="button" className="botao-conta botao-conta--principal" onClick={() => audio.tocarSom()}>
              <Check aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              Tocar
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
