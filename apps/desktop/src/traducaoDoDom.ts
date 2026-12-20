// Tradução da interface inteira para o inglês, sem mexer nos componentes: com o
// idioma em inglês, os textos e os atributos de acessibilidade (aria-label,
// title, placeholder, alt) que estão em traducoes.ts são trocados na tela, e
// voltam ao original ao trocar de volta. O que não está na lista fica como está.
import { aoMudarIdioma, lerIdioma } from "./idioma";
import { traduzirTexto } from "./traducaoDeTexto";

const ATRIBUTOS = ["aria-label", "title", "placeholder", "alt"] as const;
// Texto de outras pessoas (mensagens, nomes) nunca é traduzido.
const NAO_TRADUZIR = ".mensagem__texto, .mensagem__nome, .amigos__nome, [data-nao-traduzir]";
const PULAR = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "NOSCRIPT"]);

const originaisTexto = new Map<Text, string>();
const ultimoTexto = new WeakMap<Text, string>();
const originaisAtributo = new Map<Element, Map<string, string>>();
const ultimoAtributo = new WeakMap<Element, Map<string, string>>();

function ignorado(el: Element | null, texto = true): boolean {
  return el === null || (texto && PULAR.has(el.tagName)) || el.closest(NAO_TRADUZIR) !== null;
}

function traduzirNo(no: Text) {
  const valor = no.nodeValue ?? "";
  if (ultimoTexto.get(no) === valor || ignorado(no.parentElement)) return;
  const nova = traduzirTexto(valor);
  if (nova === null) return;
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
    if (nova === null) continue;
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
  for (const [no, original] of originaisTexto) {
    if (no.isConnected && no.nodeValue === ultimoTexto.get(no)) no.nodeValue = original;
  }
  originaisTexto.clear();
  for (const [el, atributos] of originaisAtributo) {
    if (!el.isConnected) continue;
    for (const [nome, original] of atributos) {
      if (el.getAttribute(nome) === ultimoAtributo.get(el)?.get(nome)) el.setAttribute(nome, original);
    }
  }
  originaisAtributo.clear();
}

const observador = new MutationObserver((mudancas) => {
  for (const m of mudancas) {
    if (m.type === "characterData") traduzirNo(m.target as Text);
    else if (m.type === "attributes") traduzirAtributos(m.target as Element);
    else for (const novo of m.addedNodes) traduzirArvore(novo);
  }
});

function aplicar(idioma: string) {
  observador.disconnect();
  if (idioma === "en") {
    traduzirArvore(document.body);
    observador.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATRIBUTOS] });
  } else {
    restaurar();
  }
}

// Chamado uma vez ao abrir o app.
export function iniciarTraducaoDoDom(): void {
  aplicar(lerIdioma());
  aoMudarIdioma(aplicar);
}
