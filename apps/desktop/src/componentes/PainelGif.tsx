// Painel de GIFs do campo de mensagem: pesquisa (Tenor e Klipy, pela nossa API)
// e favoritos da conta. Clicar num GIF envia; a estrela favorita ou desfavorita.
import { useEffect, useState } from "react";
import { LoaderCircle, Star } from "lucide-react";
import type { Gif } from "../api";
import type { GerenciadorSessao } from "../sessao";

export type AcoesMidia = Pick<
  GerenciadorSessao,
  "pesquisarGifs" | "favoritosGif" | "favoritarGif" | "desfavoritarGif" | "enviarAnexo" | "baixarAnexo"
>;

const ESPERA_DIGITACAO_MS = 400;

type Fonte = { nome: string; gifs: Gif[] | null };

export default function PainelGif({ acoes, aoEscolher }: { acoes: AcoesMidia; aoEscolher: (gif: Gif) => void }) {
  const [aba, setAba] = useState<"pesquisa" | "favoritos">("pesquisa");
  const [busca, setBusca] = useState("");
  const [fontes, setFontes] = useState<Fonte[] | null>(null);
  const [favoritos, setFavoritos] = useState<Gif[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const sinal = new AbortController();
    void acoes.favoritosGif(sinal.signal).then((r) => {
      if (r?.ok) setFavoritos(r.favoritos);
      else if (!sinal.signal.aborted) setAviso("Não foi possível carregar os favoritos.");
    });
    return () => sinal.abort();
  }, [acoes]);

  // Pesquisa depois de uma pausa na digitação; a anterior é cancelada.
  useEffect(() => {
    const q = busca.trim();
    if (q === "") {
      setFontes(null);
      return;
    }
    const sinal = new AbortController();
    const espera = setTimeout(() => {
      setCarregando(true);
      void acoes.pesquisarGifs(q, sinal.signal).then((r) => {
        if (sinal.signal.aborted) return;
        setCarregando(false);
        if (r?.ok) {
          setAviso(null);
          const todas = [
            { nome: "Tenor", gifs: r.tenor },
            { nome: "Klipy", gifs: r.klipy },
          ];
          // Fonte sem chave no servidor some, a não ser que nenhuma funcione.
          const ativas = todas.filter((f) => f.gifs !== null);
          setFontes(ativas.length > 0 ? ativas : todas);
        } else
          setAviso(
            r?.ok === false && r.falha.tipo === "limite"
              ? "Muitas pesquisas seguidas. Espere um pouco."
              : "Não foi possível pesquisar agora.",
          );
      });
    }, ESPERA_DIGITACAO_MS);
    return () => {
      clearTimeout(espera);
      sinal.abort();
    };
  }, [busca, acoes]);

  const favorito = (gif: Gif) => favoritos?.some((f) => f.id === gif.id) ?? false;

  async function alternar(gif: Gif) {
    const era = favorito(gif);
    const r = era ? await acoes.desfavoritarGif(gif.id) : await acoes.favoritarGif(gif);
    if (!r?.ok) {
      setAviso(
        r?.ok === false && r.falha.tipo === "cota"
          ? "Você já tem 100 favoritos. Tire algum antes."
          : "Não foi possível mudar o favorito.",
      );
      return;
    }
    setAviso(null);
    setFavoritos((atual) => (era ? (atual ?? []).filter((f) => f.id !== gif.id) : [gif, ...(atual ?? [])]));
  }

  const grade = (gifs: Gif[]) => (
    <ul className="painel-gif__grade">
      {gifs.map((gif) => (
        <li key={gif.id} className="painel-gif__item">
          <button
            type="button"
            className="painel-gif__escolher"
            onClick={() => aoEscolher(gif)}
            aria-label="Enviar este GIF"
          >
            <img
              src={gif.preview}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              width={gif.width}
              height={gif.height}
            />
          </button>
          <button
            type="button"
            className={favorito(gif) ? "painel-gif__estrela painel-gif__estrela--ativa" : "painel-gif__estrela"}
            aria-pressed={favorito(gif)}
            aria-label={favorito(gif) ? "Tirar dos favoritos" : "Favoritar"}
            onClick={() => void alternar(gif)}
          >
            <Star aria-hidden="true" focusable="false" size={14} />
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <section className="painel-gif" aria-label="GIFs">
      <div className="painel-gif__abas" role="tablist">
        <button type="button" role="tab" aria-selected={aba === "pesquisa"} onClick={() => setAba("pesquisa")}>
          Pesquisar
        </button>
        <button type="button" role="tab" aria-selected={aba === "favoritos"} onClick={() => setAba("favoritos")}>
          Favoritos
        </button>
      </div>
      {aviso && (
        <p role="alert" className="painel-sessao__alerta">
          {aviso}
        </p>
      )}
      <div className="painel-gif__conteudo">
        {aba === "pesquisa" ? (
          <>
            <input
              className="painel-gif__busca"
              type="search"
              value={busca}
              maxLength={100}
              placeholder="Pesquisar GIFs"
              aria-label="Pesquisar GIFs"
              // biome-ignore lint/a11y/noAutofocus: o painel abre para pesquisar.
              autoFocus
              onChange={(e) => setBusca(e.target.value)}
            />
            {carregando && (
              <p role="status" className="conversa__estado">
                <LoaderCircle className="painel-sessao__girando" aria-hidden="true" focusable="false" size={14} />
                Pesquisando…
              </p>
            )}
            {fontes?.map((fonte) => (
              <div key={fonte.nome}>
                <h3 className="painel-gif__fonte">{fonte.nome}</h3>
                {fonte.gifs === null ? (
                  <p className="painel-gif__vazio">{fonte.nome} indisponível no momento.</p>
                ) : fonte.gifs.length === 0 ? (
                  <p className="painel-gif__vazio">Nada encontrado.</p>
                ) : (
                  grade(fonte.gifs)
                )}
              </div>
            ))}
          </>
        ) : favoritos === null ? (
          <p className="painel-gif__vazio">Carregando favoritos…</p>
        ) : favoritos.length === 0 ? (
          <p className="painel-gif__vazio">Nenhum favorito ainda. Toque na estrela de um GIF para guardar.</p>
        ) : (
          grade(favoritos)
        )}
      </div>
    </section>
  );
}
