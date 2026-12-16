import { useEffect, useState, useSyncExternalStore } from "react";
import { consultarConta } from "./api";
import FormularioCredenciais, { TELAS, type Aviso, type Modo } from "./componentes/FormularioCredenciais";
import TelaConta from "./componentes/TelaConta";
import TelaEntrada from "./componentes/TelaEntrada";
import { avisoDeFim } from "./mensagens";
import { GerenciadorSessao } from "./sessao";
import { aplicarTema, lerTemaSalvo, salvarTema, type Tema } from "./tema";

// Qual formulário está aberto. "versao" muda a cada troca e vira a key do
// formulário: assim ele é recriado limpo, mesmo voltando para o mesmo modo.
interface Entrada {
  modo: Modo;
  versao: number;
  foco: "nome" | "senha" | null;
  nomeInicial?: string;
  avisoInicial?: Aviso;
}

export default function App() {
  const [tema, setTema] = useState<Tema>(lerTemaSalvo);
  // Sempre abre no login. Tudo isto fica só na memória (nada é salvo).
  const [entrada, setEntrada] = useState<Entrada>({ modo: "login", versao: 0, foco: null });
  // Fim do prazo de cada limite (429), separado por operação: um não trava o
  // outro, e sair da conta não os reinicia.
  const [bloqueios, setBloqueios] = useState<Record<Modo, number | null>>({ login: null, cadastro: null });

  // A sessão (com o token) vive só neste objeto, na memória. Quando ela acaba
  // por qualquer motivo, o login volta limpo, com o aviso do motivo.
  const [gerenciador] = useState(
    () =>
      new GerenciadorSessao({
        consultar: (token, { sinal }) => consultarConta(token, { sinal }),
        aoEncerrar: (motivo) =>
          setEntrada((atual) => ({
            modo: "login",
            versao: atual.versao + 1,
            foco: "nome",
            avisoInicial: avisoDeFim(motivo) ?? undefined,
          })),
      }),
  );
  const sessao = useSyncExternalStore(gerenciador.assinar, gerenciador.estado);
  const { modo } = entrada;

  // Conferir o prazo ao retomar, mesmo nos 30 s após uma confirmação.
  useEffect(() => {
    const aoFocar = () => gerenciador.retomar();
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === "visible") gerenciador.retomar();
    };
    window.addEventListener("focus", aoFocar);
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    return () => {
      gerenciador.destruir();
      window.removeEventListener("focus", aoFocar);
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
    };
  }, [gerenciador]);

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
      avisoInicial: { tipo: "sucesso", texto: "Conta criada. Entre com sua senha." },
    }));
  }

  function registrarLimite(operacao: Modo, segundos: number | null) {
    if (segundos === null) return;
    setBloqueios((atual) => ({ ...atual, [operacao]: Date.now() + segundos * 1000 }));
  }

  if (sessao.fase !== "fora") {
    return (
      <TelaConta
        sessao={sessao}
        tema={tema}
        aoMudarTema={mudarTema}
        aoTentarNovamente={() => gerenciador.tentarNovamente()}
        aoSair={() => gerenciador.sair()}
      />
    );
  }

  return (
    <TelaEntrada titulo={TELAS[modo].titulo} subtitulo={TELAS[modo].subtitulo} tema={tema} aoMudarTema={mudarTema}>
      <FormularioCredenciais
        key={entrada.versao}
        modo={modo}
        aoTrocarModo={trocarDeTela}
        aoContaCriada={contaCriada}
        aoEntrar={(dados) => gerenciador.iniciar(dados)}
        bloqueadoAte={bloqueios[modo]}
        aoLimitar={(segundos) => registrarLimite(modo, segundos)}
        focoInicial={entrada.foco}
        nomeInicial={entrada.nomeInicial}
        avisoInicial={entrada.avisoInicial}
      />
    </TelaEntrada>
  );
}
