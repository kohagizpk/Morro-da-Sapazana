import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import FormularioCredenciais, { TELAS, type Modo } from "./componentes/FormularioCredenciais";
import TelaEntrada from "./componentes/TelaEntrada";
import { aplicarTema, lerTemaSalvo, salvarTema, type Tema } from "./tema";

const TITULO = "Morro da Sapazana";

// Qual formulário está aberto. "versao" muda a cada troca e vira a key do
// formulário: assim ele é recriado limpo, mesmo voltando para o mesmo modo.
interface Entrada {
  modo: Modo;
  versao: number;
  foco: "nome" | "senha" | null;
  nomeInicial?: string;
  avisoInicial?: string;
}

export default function App() {
  const [erro, setErro] = useState<string | null>(null);
  const [tema, setTema] = useState<Tema>(lerTemaSalvo);
  // Sempre abre no login. Tudo isto fica só na memória (nada é salvo).
  const [entrada, setEntrada] = useState<Entrada>({ modo: "login", versao: 0, foco: null });
  // Fim do prazo de cada limite (429), separado por operação: um não trava o outro.
  const [bloqueios, setBloqueios] = useState<Record<Modo, number | null>>({ login: null, cadastro: null });
  const { modo } = entrada;

  useEffect(() => {
    try {
      getCurrentWindow()
        .setTitle(TITULO)
        .catch((motivo: unknown) => setErro(String(motivo)));
    } catch (motivo: unknown) {
      // Acontece, por exemplo, ao abrir a página num navegador comum, fora do Tauri.
      setErro(String(motivo));
    }
  }, []);

  function mudarTema(novo: Tema) {
    setTema(novo);
    aplicarTema(novo);
    salvarTema(novo);
  }

  function trocarDeTela() {
    setEntrada((atual) => ({
      modo: atual.modo === "login" ? "cadastro" : "login",
      versao: atual.versao + 1,
      foco: "nome",
    }));
  }

  // Conta criada: abre o login com o nome devolvido pelo servidor, senha
  // vazia e cursor na senha. Não entra sozinho.
  function contaCriada(username: string) {
    setEntrada((atual) => ({
      modo: "login",
      versao: atual.versao + 1,
      foco: "senha",
      nomeInicial: username,
      avisoInicial: "Conta criada. Entre com sua senha.",
    }));
  }

  function registrarLimite(operacao: Modo, segundos: number | null) {
    if (segundos === null) return;
    setBloqueios((atual) => ({ ...atual, [operacao]: Date.now() + segundos * 1000 }));
  }

  return (
    <TelaEntrada
      titulo={TELAS[modo].titulo}
      subtitulo={TELAS[modo].subtitulo}
      tema={tema}
      aoMudarTema={mudarTema}
      aviso={
        erro && (
          <p role="alert" className="aviso-erro">
            Não foi possível definir o título da janela: {erro}
          </p>
        )
      }
    >
      <FormularioCredenciais
        key={entrada.versao}
        modo={modo}
        aoTrocarModo={trocarDeTela}
        aoContaCriada={contaCriada}
        bloqueadoAte={bloqueios[modo]}
        aoLimitar={(segundos) => registrarLimite(modo, segundos)}
        focoInicial={entrada.foco}
        nomeInicial={entrada.nomeInicial}
        avisoInicial={entrada.avisoInicial}
      />
    </TelaEntrada>
  );
}
