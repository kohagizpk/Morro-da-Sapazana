// Tradução da interface inteira para o inglês, sem mexer nos componentes: com o
// idioma em inglês, os textos e os atributos de acessibilidade (aria-label,
// title, placeholder, alt) que estão em traducoes.ts são trocados na tela, e
// voltam ao original ao trocar de volta. O que não está na lista fica como está.
import { aoMudarIdioma, lerIdioma } from "./idioma";
// A lista de traduções (cerca de 54 KB) só é baixada quando o idioma é o inglês.
let traduzirTexto: (texto: string) => string | null = () => null;

const ATRIBUTOS = ["aria-label", "title", "placeholder", "alt"] as const;
// Texto de outras pessoas (mensagens, nomes) nunca é traduzido.
const NAO_TRADUZIR = ".mensagem__texto, .mensagem__nome, .amigos__nome, .canais__nome, .cartao-perfil__nome, .membros__nome, .convites-servidor, [data-nao-traduzir]";
const PULAR = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "NOSCRIPT"]);

let originaisTexto = new WeakMap<Text, string>();
let ultimoTexto = new WeakMap<Text, string>();
let originaisAtributo = new WeakMap<Element, Map<string, string>>();
let ultimoAtributo = new WeakMap<Element, Map<string, string>>();

function ignorado(el: Element | null, texto = true): boolean {
  return el === null || (texto && PULAR.has(el.tagName)) || el.closest(NAO_TRADUZIR) !== null;
}

function traduzirNo(no: Text) {
  const valor = no.nodeValue ?? "";
  if (ultimoTexto.get(no) === valor || ignorado(no.parentElement)) return;
  const nova = traduzirTexto(valor);
  if (nova === null) {
    originaisTexto.delete(no);
    ultimoTexto.delete(no);
    return;
  }
  // Conserva os espaços de fora (o JSX às vezes deixa um espaço antes ou depois).
  const final = (valor.match(/^\s*/)?.[0] ?? "") + nova + (valor.match(/\s*$/)?.[0] ?? "");
  originaisTexto.set(no, valor);
  ultimoTexto.set(no, final);
  no.nodeValue = final;
}

function traduzirAtributos(el: Element) {
  if (ignorado(el, false)) return;
  for (const nome of ATRIBUTOS) {
    const valor = el.getAttribute(nome);
    if (valor === null || ultimoAtributo.get(el)?.get(nome) === valor) continue;
    const nova = traduzirTexto(valor);
    if (nova === null) {
      originaisAtributo.get(el)?.delete(nome);
      ultimoAtributo.get(el)?.delete(nome);
      continue;
    }
    if (!originaisAtributo.has(el)) originaisAtributo.set(el, new Map());
    if (!ultimoAtributo.has(el)) ultimoAtributo.set(el, new Map());
    originaisAtributo.get(el)?.set(nome, valor);
    ultimoAtributo.get(el)?.set(nome, nova);
    el.setAttribute(nome, nova);
  }
}

function traduzirArvore(raiz: Node) {
  if (raiz.nodeType === Node.TEXT_NODE) return traduzirNo(raiz as Text);
  if (raiz.nodeType !== Node.ELEMENT_NODE) return;
  const el = raiz as Element;
  traduzirAtributos(el);
  for (const filho of el.querySelectorAll(ATRIBUTOS.map((a) => `[${a}]`).join(","))) traduzirAtributos(filho);
  const andador = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let no = andador.nextNode(); no; no = andador.nextNode()) traduzirNo(no as Text);
}

function restaurar() {
  // Só a árvore ainda visível precisa ser restaurada. Os WeakMaps permitem
  // que o navegador descarte elementos removidos durante a sessão.
  const textos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let no = textos.nextNode() as Text | null; no; no = textos.nextNode() as Text | null) {
    const original = originaisTexto.get(no);
    if (original !== undefined && no.nodeValue === ultimoTexto.get(no)) no.nodeValue = original;
  }
  originaisTexto = new WeakMap();
  ultimoTexto = new WeakMap();
  for (const el of document.querySelectorAll(ATRIBUTOS.map((a) => `[${a}]`).join(","))) {
    const atributos = originaisAtributo.get(el);
    if (!atributos) continue;
    for (const [nome, original] of atributos) {
      if (el.getAttribute(nome) === ultimoAtributo.get(el)?.get(nome)) el.setAttribute(nome, original);
    }
  }
  originaisAtributo = new WeakMap();
  ultimoAtributo = new WeakMap();
}

const observador = new MutationObserver((mudancas) => {
  for (const m of mudancas) {
    if (m.type === "characterData") traduzirNo(m.target as Text);
    else if (m.type === "attributes") traduzirAtributos(m.target as Element);
    else for (const novo of m.addedNodes) traduzirArvore(novo);
  }
  observador.takeRecords();
});

async function aplicar(idioma: string) {
  observador.disconnect();
  if (idioma === "en") {
    traduzirTexto = (await import("./traducaoDeTexto")).traduzirTexto;
    // Trocou de idioma enquanto a lista baixava: vale o último.
    if (lerIdioma() !== "en") return;
    traduzirArvore(document.body);
    observador.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATRIBUTOS] });
  } else {
    restaurar();
  }
}

// Chamado uma vez ao abrir o app.
export function iniciarTraducaoDoDom(): void {
  void aplicar(lerIdioma());
  aoMudarIdioma((idioma) => void aplicar(idioma));
}
