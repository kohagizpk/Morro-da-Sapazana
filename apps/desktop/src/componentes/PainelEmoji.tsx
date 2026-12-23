// Painel de emojis (texto e reações). Os desenhos são os do próprio sistema; a
// lista, os nomes e as palavras de busca vêm do Emojibase (MIT), baixados só ao abrir.
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useIdioma } from "../idioma";

interface Emoji {
  unicode: string;
  group?: number;
  label: string;
  tags?: string[];
}

const GRUPOS: { grupo: number; icone: string; nome: string }[] = [
  { grupo: 0, icone: "😀", nome: "Rostos e emoções" },
  { grupo: 1, icone: "👋", nome: "Pessoas e corpo" },
  { grupo: 3, icone: "🐸", nome: "Animais e natureza" },
  { grupo: 4, icone: "🍓", nome: "Comidas e bebidas" },
  { grupo: 5, icone: "🚗", nome: "Viagens e lugares" },
  { grupo: 6, icone: "🎉", nome: "Atividades" },
  { grupo: 7, icone: "💡", nome: "Objetos" },
  { grupo: 8, icone: "💜", nome: "Símbolos" },
  { grupo: 9, icone: "🏳️‍🌈", nome: "Bandeiras" },
];
const RESULTADOS_MAXIMO = 120;

const simples = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Emojis novos demais para este navegador apareceriam como quadrados.
function conhecidos(lista: Emoji[]): Emoji[] {
  let formato: RegExp | null = null;
  try {
    // biome-ignore lint/complexity/useRegexLiterals: o literal com "v" quebraria o app inteiro em navegador antigo.
    formato = new RegExp("^\\p{RGI_Emoji}$", "v");
  } catch {
    // Navegador antigo: mostra todos.
  }
  return lista.filter((e) => e.group !== undefined && e.group !== 2 && (formato?.test(e.unicode) ?? true));
}

export default function PainelEmoji({ titulo, aoEscolher, fechar }: { titulo: string; aoEscolher: (emoji: string) => void; fechar: () => void }) {
  const { idioma } = useIdioma();
  const [emojis, setEmojis] = useState<Emoji[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [grupo, setGrupo] = useState(0);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    let vale = true;
    const pedido = idioma === "en" ? import("emojibase-data/en/compact.json") : import("emojibase-data/pt/compact.json");
    pedido.then(
      (m) => vale && setEmojis(conhecidos(m.default as Emoji[])),
      () => vale && setFalhou(true),
    );
    return () => {
      vale = false;
    };
  }, [idioma]);

  const palavras = simples(busca).split(/\s+/).filter(Boolean);
  const visiveis = emojis?.filter((e) => {
    if (palavras.length === 0) return e.group === grupo;
    const texto = simples(`${e.label} ${e.tags?.join(" ") ?? ""}`);
    return palavras.every((p) => texto.includes(p));
  }).slice(0, palavras.length === 0 ? undefined : RESULTADOS_MAXIMO);

  return (
    <section className="painel-gif painel-emoji" aria-label={titulo} onKeyDown={(e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      fechar();
    }}>
      <div className="painel-emoji__cabeca">
        <h3>{titulo}</h3>
        <button type="button" className="conversa__ferramenta" aria-label="Fechar emojis" title="Fechar" onClick={fechar}>
          <X aria-hidden="true" focusable="false" size={16} />
        </button>
      </div>
      {/* biome-ignore lint/a11y/noAutofocus: o painel abre para pesquisar. No celular não: o teclado cobriria os emojis. */}
      <input className="painel-gif__busca" type="search" autoFocus={!window.matchMedia("(pointer: coarse)").matches} value={busca} maxLength={60} placeholder="Pesquisar emojis" aria-label="Pesquisar emojis"
        onChange={(e) => setBusca(e.target.value)} />
      <div className="painel-emoji__grupos">
        {GRUPOS.map((g) => (
          <button key={g.grupo} type="button" aria-label={g.nome} title={g.nome} aria-pressed={palavras.length === 0 && grupo === g.grupo}
            onClick={() => { setBusca(""); setGrupo(g.grupo); }}>
            {g.icone}
          </button>
        ))}
      </div>
      <div className="painel-gif__conteudo">
        {falhou ? (
          <p role="alert" className="painel-gif__vazio">Não foi possível carregar os emojis. Feche e abra de novo.</p>
        ) : visiveis === undefined ? (
          <p role="status" className="painel-gif__vazio">Carregando emojis…</p>
        ) : visiveis.length === 0 ? (
          <p className="painel-gif__vazio">Nada encontrado.</p>
        ) : (
          <div className="painel-emoji__grade" data-nao-traduzir="">
            {visiveis.map((e) => (
              <button key={e.unicode} type="button" aria-label={e.label} title={e.label} onClick={() => aoEscolher(e.unicode)}>
                {e.unicode}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
