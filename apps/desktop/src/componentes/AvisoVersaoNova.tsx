// Depois de publicar uma versão, os arquivos da anterior saem do ar: quem ficou
// com a janela aberta não consegue baixar as telas que abrem sob demanda. Sem
// isto, o erro derrubava a página inteira (e a chamada junto).
import { Component, type ReactNode } from "react";
import { RotateCw } from "lucide-react";

export default class AvisoVersaoNova extends Component<{ children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() {
    return { falhou: true };
  }
  render() {
    if (!this.state.falhou) return this.props.children;
    return (
      <div className="servidores__vazio" role="alert">
        <p>Não foi possível abrir esta parte. Pode ter saído uma versão nova do Morro da Sapazana. Recarregar encerra a chamada em andamento.</p>
        <button type="button" className="botao-conta botao-conta--principal" onClick={() => window.location.reload()}>
          <RotateCw aria-hidden="true" focusable="false" size={16} />
          Recarregar
        </button>
      </div>
    );
  }
}
