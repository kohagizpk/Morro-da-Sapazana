// 1.6b · Escolher, enquadrar e salvar uma imagem (foto, banner ou ícone).
// A imagem escolhida fica só na memória desta tela. Só o recorte, já refeito
// no tamanho final, vai para o servidor; Cancelar não envia nada.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CircleAlert, ImagePlus, LoaderCircle, Save, X } from "lucide-react";
import { arrastar, RECORTE_INICIAL, retanguloVisivel, ZOOM_MAXIMO, type Recorte } from "../recorte";

export type TipoDaImagem = "avatar" | "banner" | "icone";

// saida: o tamanho que o servidor grava. moldura: o tamanho na tela.
const MEDIDAS: Record<TipoDaImagem, { saida: [number, number]; moldura: [number, number] }> = {
  avatar: { saida: [512, 512], moldura: [240, 240] },
  icone: { saida: [512, 512], moldura: [240, 240] },
  banner: { saida: [1500, 500], moldura: [480, 160] },
};
const FORMATOS = ["image/jpeg", "image/png", "image/webp"];
const ARQUIVO_MAXIMO_BYTES = 20 * 1024 * 1024;
const PIXELS_MAXIMOS = 100_000_000;
// Uma seta move 5% da moldura.
const PASSO_TECLADO = 0.05;

function paraBlob(tela: HTMLCanvasElement, tipo: string): Promise<Blob | null> {
  return new Promise((resolver) => tela.toBlob(resolver, tipo, 0.9));
}

interface Props {
  tipo: TipoDaImagem;
  titulo: string;
  // null: deu certo. Texto: o motivo da falha, mostrado aqui sem fechar.
  aoSalvar: (imagem: Blob) => Promise<string | null>;
  aoCancelar: () => void;
}

export default function EditorImagem({ tipo, titulo, aoSalvar, aoCancelar }: Props) {
  const id = useId();
  const [pw, ph] = MEDIDAS[tipo].moldura;
  const [lw, la] = MEDIDAS[tipo].saida;
  const tela = useRef<HTMLCanvasElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const toque = useRef<{ x: number; y: number } | null>(null);
  const [imagem, setImagem] = useState<ImageBitmap | null>(null);
  const [recorte, setRecorte] = useState<Recorte>(RECORTE_INICIAL);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  // Desenha a moldura. O fundo da tela tem o dobro de pixels, para ficar nítida.
  useEffect(() => {
    const contexto = tela.current?.getContext("2d");
    if (!contexto || !tela.current) return;
    contexto.clearRect(0, 0, tela.current.width, tela.current.height);
    if (!imagem) return;
    const r = retanguloVisivel(imagem.width, imagem.height, pw, ph, recorte);
    contexto.drawImage(imagem, r.x, r.y, r.largura, r.altura, 0, 0, tela.current.width, tela.current.height);
  }, [imagem, recorte, pw, ph]);

  // Solta a memória da imagem ao trocar ou fechar.
  useEffect(() => () => imagem?.close(), [imagem]);

  async function escolher(evento: { target: HTMLInputElement }) {
    const escolhido = evento.target.files?.[0];
    evento.target.value = ""; // o mesmo arquivo pode ser escolhido de novo
    if (!escolhido) return;
    if (!FORMATOS.includes(escolhido.type)) {
      setAviso("Use uma imagem JPEG, PNG ou WebP.");
      return;
    }
    if (escolhido.size > ARQUIVO_MAXIMO_BYTES) {
      setAviso("Esta imagem é grande demais. Escolha uma de até 20 MB.");
      return;
    }
    try {
      const aberta = await createImageBitmap(escolhido);
      if (aberta.width * aberta.height > PIXELS_MAXIMOS) {
        aberta.close();
        setAviso("Esta imagem é grande demais. Escolha uma menor.");
        return;
      }
      setImagem(aberta);
      setRecorte(RECORTE_INICIAL);
      setAviso(null);
    } catch {
      setAviso("Não foi possível abrir esta imagem. Tente outro arquivo.");
    }
  }

  function mover(dx: number, dy: number) {
    if (imagem) setRecorte((atual) => arrastar(imagem.width, imagem.height, pw, ph, atual, dx, dy));
  }

  function aoPressionar(evento: PointerEvent<HTMLCanvasElement>) {
    if (!imagem || salvando) return;
    evento.currentTarget.setPointerCapture(evento.pointerId);
    toque.current = { x: evento.clientX, y: evento.clientY };
  }

  function aoArrastar(evento: PointerEvent<HTMLCanvasElement>) {
    const anterior = toque.current;
    if (!anterior) return;
    // O tamanho na tela pode diferir do lógico (janela estreita): converte.
    const caixa = evento.currentTarget.getBoundingClientRect();
    mover(((evento.clientX - anterior.x) * pw) / caixa.width, ((evento.clientY - anterior.y) * ph) / caixa.height);
    toque.current = { x: evento.clientX, y: evento.clientY };
  }

  function aoTecla(evento: KeyboardEvent<HTMLCanvasElement>) {
    const passos: Record<string, [number, number]> = {
      ArrowLeft: [PASSO_TECLADO * pw, 0],
      ArrowRight: [-PASSO_TECLADO * pw, 0],
      ArrowUp: [0, PASSO_TECLADO * ph],
      ArrowDown: [0, -PASSO_TECLADO * ph],
    };
    const passo = passos[evento.key];
    if (passo === undefined || salvando) return;
    evento.preventDefault();
    mover(passo[0], passo[1]);
  }

  function aoTeclaDoFormulario(evento: KeyboardEvent<HTMLFormElement>) {
    if (evento.key === "Escape" && !salvando) {
      evento.preventDefault();
      aoCancelar();
    }
  }

  async function salvar(evento: { preventDefault(): void }) {
    evento.preventDefault();
    if (!imagem || salvando) return;
    setSalvando(true);
    setAviso(null);
    // Refaz o recorte no tamanho final, a partir da imagem original.
    const final = document.createElement("canvas");
    final.width = lw;
    final.height = la;
    const r = retanguloVisivel(imagem.width, imagem.height, pw, ph, recorte);
    final.getContext("2d")?.drawImage(imagem, r.x, r.y, r.largura, r.altura, 0, 0, lw, la);
    let blob = await paraBlob(final, "image/webp");
    if (blob?.type !== "image/webp") blob = await paraBlob(final, "image/jpeg");
    if (blob === null) {
      setSalvando(false);
      setAviso("Não foi possível preparar a imagem. Tente outra.");
      return;
    }
    const motivo = await aoSalvar(blob);
    setSalvando(false);
    if (motivo !== null) setAviso(motivo);
  }

  return (
    <form className="editor-imagem" noValidate onSubmit={salvar} onKeyDown={aoTeclaDoFormulario} aria-busy={salvando} aria-labelledby={`${id}-titulo`}>
      <h3 id={`${id}-titulo`} className="edicao__titulo">
        {titulo}
      </h3>

      <input ref={arquivo} id={`${id}-arquivo`} className="sr-only" type="file" accept={FORMATOS.join(",")} onChange={escolher} tabIndex={-1} aria-hidden="true" />

      <div className={`editor-imagem__moldura editor-imagem__moldura--${tipo}`} data-vazia={imagem === null ? "" : undefined}>
        <canvas
          ref={tela}
          className="editor-imagem__tela"
          width={pw * 2}
          height={ph * 2}
          style={{ aspectRatio: `${pw} / ${ph}` }}
          tabIndex={imagem === null ? -1 : 0}
          aria-label={imagem === null ? "Nenhuma imagem escolhida" : "Enquadramento. Arraste ou use as setas para mover a imagem."}
          onPointerDown={aoPressionar}
          onPointerMove={aoArrastar}
          onPointerUp={() => {
            toque.current = null;
          }}
          onPointerCancel={() => {
            toque.current = null;
          }}
          onKeyDown={aoTecla}
        />
        {imagem === null && <p className="editor-imagem__vazio">Escolha uma imagem para ver como ela vai ficar.</p>}
      </div>

      {imagem !== null && (
        <div className="campo">
          <label className="campo__rotulo" htmlFor={`${id}-zoom`}>
            Aproximar
          </label>
          <input
            id={`${id}-zoom`}
            className="editor-imagem__zoom"
            type="range"
            min={1}
            max={ZOOM_MAXIMO}
            step={0.05}
            value={recorte.zoom}
            disabled={salvando}
            onChange={(evento) => setRecorte((atual) => ({ ...atual, zoom: Number(evento.target.value) }))}
          />
        </div>
      )}

      <p role="status" className="edicao__status">
        {salvando && (
          <>
            <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            Salvando…
          </>
        )}
      </p>
      <p role="alert" className="edicao__status edicao__status--alerta">
        {aviso !== null && (
          <>
            <CircleAlert aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            {aviso}
          </>
        )}
      </p>

      <div className="edicao__acoes">
        <button type="button" className="botao-conta" aria-disabled={salvando || undefined} onClick={() => !salvando && arquivo.current?.click()}>
          <ImagePlus aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          {imagem === null ? "Escolher imagem" : "Escolher outra"}
        </button>
        <button type="submit" className="botao-conta botao-conta--principal" aria-disabled={imagem === null || salvando || undefined}>
          <Save aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          {salvando ? "Salvando…" : "Usar esta imagem"}
        </button>
        <button type="button" className="botao-conta" aria-disabled={salvando || undefined} onClick={() => !salvando && aoCancelar()}>
          <X aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          Cancelar
        </button>
      </div>
    </form>
  );
}
