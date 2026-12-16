//! 1.1e.3 · Regras do medidor no Windows, sem chamar o Windows.
//!
//! O Windows captura o som de um processo e de todos os processos que ele
//! abriu (`PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE`). Por isso a
//! escolha é recusada quando essa árvore pode conter o Sapazana: o próprio
//! Sapazana e os filhos dele (a WebView2 que toca o bipe) nem entram na
//! lista, e um processo acima dele (Explorer, terminal) é recusado.
//!
//! A identidade é o par PID + horário de criação: um PID reaproveitado por
//! outro programa tem outro horário e não passa na conferência.

/// Um processo do retrato do sistema. `criado` é `None` quando o Windows não
/// deixou consultar o processo.
#[derive(Clone, Debug, PartialEq)]
pub struct Processo {
    pub pid: u32,
    pub pai: u32,
    pub criado: Option<u64>,
    pub nome: String,
}

/// Uma sessão de áudio de saída, como o Windows a descreve.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sessao {
    pub pid: u32,
    pub sons_do_sistema: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Identidade {
    pub pid: u32,
    pub criado: u64,
    pub nome: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Candidato {
    pub nome: String,
    /// `None` quando recusado: nunca vira alvo de medição.
    pub identidade: Option<Identidade>,
    pub recusa: Option<&'static str>,
}

const PROFUNDIDADE: usize = 64;

/// Só o nome do executável, sem caracteres de controle e curto. Nunca títulos
/// de janela, que podem ter dados pessoais.
pub fn nome_limpo(nome: &str) -> String {
    let nome: String = nome.chars().filter(|c| !c.is_control()).take(48).collect();
    if nome.trim().is_empty() {
        "Aplicativo sem nome".to_owned()
    } else {
        nome
    }
}

fn achar(processos: &[Processo], pid: u32) -> Option<&Processo> {
    processos.iter().find(|p| p.pid == pid)
}

/// Pai confirmado: existe e foi criado antes do filho. Um PID de pai já
/// reaproveitado por um processo mais novo não conta.
fn pai_de<'a>(processos: &'a [Processo], filho: &Processo) -> Option<&'a Processo> {
    let pai = achar(processos, filho.pai)?;
    match (pai.criado, filho.criado) {
        (Some(p), Some(f)) if p <= f && pai.pid != filho.pid && pai.pid != 0 => Some(pai),
        _ => None,
    }
}

/// O próprio processo e os ancestrais confirmados.
fn linhagem<'a>(processos: &'a [Processo], pid: u32) -> Vec<&'a Processo> {
    let mut atual = achar(processos, pid);
    let mut linha = Vec::new();
    while let Some(p) = atual {
        if linha.len() == PROFUNDIDADE || linha.iter().any(|q: &&Processo| q.pid == p.pid) {
            break;
        }
        linha.push(p);
        atual = pai_de(processos, p);
    }
    linha
}

fn mesmo(a: &Processo, b: &Processo) -> bool {
    a.pid == b.pid && a.criado == b.criado
}

enum Avaliacao {
    /// O Sapazana ou um filho dele: fica fora da lista.
    Proprio,
    Recusa(&'static str, String),
    Aceito(Identidade),
}

fn avaliar(pid: u32, sons_do_sistema: bool, processos: &[Processo], proprio: u32) -> Avaliacao {
    if pid == 0 || sons_do_sistema {
        return Avaliacao::Recusa("mistura-do-sistema", "Sons do sistema".to_owned());
    }
    let sapazana = linhagem(processos, proprio);
    let Some(eu) = sapazana.first() else {
        // Sem saber quem é o Sapazana, nenhuma árvore é segura.
        return Avaliacao::Recusa("processo-desconhecido", "Aplicativo sem nome".to_owned());
    };
    let Some(processo) = achar(processos, pid) else {
        return Avaliacao::Recusa("processo-desconhecido", "Aplicativo sem nome".to_owned());
    };
    let nome = nome_limpo(&processo.nome);
    if linhagem(processos, pid).iter().any(|p| mesmo(p, eu)) {
        return Avaliacao::Proprio;
    }
    let Some(criado) = processo.criado else {
        return Avaliacao::Recusa("processo-desconhecido", nome);
    };
    if processo.nome.eq_ignore_ascii_case("msedgewebview2.exe") {
        // WebView2 de outro aplicativo: não dá para saber de quem é o som.
        return Avaliacao::Recusa("webview-alheia", nome);
    }
    if sapazana.iter().any(|p| mesmo(p, processo)) {
        // A árvore dele contém o Sapazana e o bipe entraria na medição.
        return Avaliacao::Recusa("inclui-o-sapazana", nome);
    }
    Avaliacao::Aceito(Identidade { pid, criado, nome })
}

/// Lista para a pessoa escolher: uma entrada por processo, sem o Sapazana.
pub fn candidatos(sessoes: &[Sessao], processos: &[Processo], proprio: u32) -> Vec<Candidato> {
    let mut vistos = Vec::new();
    let mut lista = Vec::new();
    for s in sessoes {
        if vistos.contains(&(s.pid, s.sons_do_sistema)) {
            continue;
        }
        vistos.push((s.pid, s.sons_do_sistema));
        match avaliar(s.pid, s.sons_do_sistema, processos, proprio) {
            Avaliacao::Proprio => {}
            Avaliacao::Recusa(motivo, nome) => lista.push(Candidato { nome, identidade: None, recusa: Some(motivo) }),
            Avaliacao::Aceito(id) => lista.push(Candidato { nome: id.nome.clone(), identidade: Some(id), recusa: None }),
        }
    }
    lista
}

/// Confere, num retrato novo, se o processo ainda é o escolhido e se as
/// regras continuam valendo.
pub fn conferir(alvo: &Identidade, processos: &[Processo], proprio: u32) -> Result<(), &'static str> {
    let atual = achar(processos, alvo.pid).ok_or("fonte-sumiu")?;
    if atual.criado != Some(alvo.criado) || nome_limpo(&atual.nome) != alvo.nome {
        return Err("fonte-mudou");
    }
    match avaliar(alvo.pid, false, processos, proprio) {
        Avaliacao::Aceito(id) if id == *alvo => Ok(()),
        Avaliacao::Aceito(_) => Err("fonte-mudou"),
        Avaliacao::Proprio => Err("inclui-o-sapazana"),
        Avaliacao::Recusa(motivo, _) => Err(motivo),
    }
}

/// RMS e pico de amostras já em -1..1.
pub fn nivel(amostras: &[f32]) -> (f32, f32) {
    if amostras.is_empty() {
        return (0.0, 0.0);
    }
    let soma: f32 = amostras.iter().map(|a| a * a).sum();
    let pico = amostras.iter().fold(0.0f32, |m, a| m.max(a.abs()));
    ((soma / amostras.len() as f32).sqrt(), pico)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn p(pid: u32, pai: u32, criado: u64, nome: &str) -> Processo {
        Processo { pid, pai, criado: Some(criado), nome: nome.to_owned() }
    }

    const SAPAZANA: u32 = 500;

    // explorer(100) ─┬─ morro-da-sapazana(500) ─ msedgewebview2(510) ─ msedgewebview2(520, áudio)
    //                ├─ Spotify(600) ─ Spotify(610, áudio)
    //                └─ msedgewebview2(700, de outro app)
    fn sistema() -> Vec<Processo> {
        vec![
            p(4, 0, 1, "System"),
            p(100, 4, 10, "explorer.exe"),
            p(500, 100, 50, "morro-da-sapazana.exe"),
            p(510, 500, 51, "msedgewebview2.exe"),
            p(520, 510, 52, "msedgewebview2.exe"),
            p(600, 100, 60, "Spotify.exe"),
            p(610, 600, 61, "Spotify.exe"),
            p(700, 100, 70, "msedgewebview2.exe"),
        ]
    }

    fn sessao(pid: u32) -> Sessao {
        Sessao { pid, sons_do_sistema: false }
    }

    fn recusas(lista: &[Candidato]) -> Vec<(&str, Option<&str>)> {
        lista.iter().map(|c| (c.nome.as_str(), c.recusa)).collect()
    }

    #[test]
    fn sapazana_e_webview2_dele_ficam_fora_e_ancestral_e_recusado() {
        let sessoes = [sessao(520), sessao(500), sessao(610), sessao(100), sessao(700)];
        let lista = candidatos(&sessoes, &sistema(), SAPAZANA);
        assert_eq!(
            recusas(&lista),
            vec![
                ("Spotify.exe", None),
                ("explorer.exe", Some("inclui-o-sapazana")),
                ("msedgewebview2.exe", Some("webview-alheia")),
            ]
        );
        assert_eq!(lista[0].identidade, Some(Identidade { pid: 610, criado: 61, nome: "Spotify.exe".into() }));
        assert!(lista[1..].iter().all(|c| c.identidade.is_none()));
    }

    #[test]
    fn sons_do_sistema_desconhecido_e_duplicado() {
        let mut processos = sistema();
        processos.push(Processo { pid: 800, pai: 100, criado: None, nome: "protegido.exe".into() });
        let sessoes = [
            Sessao { pid: 0, sons_do_sistema: true },
            sessao(610),
            sessao(610),
            sessao(800),
            sessao(9999),
        ];
        assert_eq!(
            recusas(&candidatos(&sessoes, &processos, SAPAZANA)),
            vec![
                ("Sons do sistema", Some("mistura-do-sistema")),
                ("Spotify.exe", None),
                ("protegido.exe", Some("processo-desconhecido")),
                ("Aplicativo sem nome", Some("processo-desconhecido")),
            ]
        );
    }

    #[test]
    fn sem_saber_quem_e_o_sapazana_recusa_tudo() {
        let lista = candidatos(&[sessao(610)], &sistema(), 4242);
        assert_eq!(recusas(&lista), vec![("Aplicativo sem nome", Some("processo-desconhecido"))]);
    }

    #[test]
    fn pai_com_pid_reaproveitado_nao_conta() {
        // O pai original do 900 morreu e o PID 500 foi dado ao Sapazana,
        // criado depois do 900: o 900 não é filho do Sapazana.
        let mut processos = sistema();
        processos.push(p(900, 500, 40, "jogo.exe"));
        let lista = candidatos(&[sessao(900)], &processos, SAPAZANA);
        assert_eq!(recusas(&lista), vec![("jogo.exe", None)]);
        // E o Sapazana não é ancestral confirmado de um PID reaproveitado.
        assert!(linhagem(&processos, 900).len() == 1);
    }

    #[test]
    fn ciclo_de_pais_nao_trava() {
        let processos = vec![p(500, 1, 5, "morro-da-sapazana.exe"), p(1, 2, 5, "a.exe"), p(2, 1, 5, "b.exe")];
        let lista = candidatos(&[sessao(2)], &processos, SAPAZANA);
        assert_eq!(lista[0].recusa, Some("inclui-o-sapazana"));
    }

    #[test]
    fn conferencia_pega_pid_reaproveitado_e_fonte_perdida() {
        let alvo = Identidade { pid: 610, criado: 61, nome: "Spotify.exe".into() };
        assert_eq!(conferir(&alvo, &sistema(), SAPAZANA), Ok(()));

        let sem_spotify: Vec<_> = sistema().into_iter().filter(|q| q.pid != 610).collect();
        assert_eq!(conferir(&alvo, &sem_spotify, SAPAZANA), Err("fonte-sumiu"));

        // Mesmo PID, outro programa (criado depois).
        let mut reaproveitado = sem_spotify.clone();
        reaproveitado.push(p(610, 100, 99, "Spotify.exe"));
        assert_eq!(conferir(&alvo, &reaproveitado, SAPAZANA), Err("fonte-mudou"));

        let mut renomeado = sem_spotify;
        renomeado.push(p(610, 600, 61, "outro.exe"));
        assert_eq!(conferir(&alvo, &renomeado, SAPAZANA), Err("fonte-mudou"));
    }

    #[test]
    fn conferencia_recusa_se_o_sapazana_entrou_na_arvore() {
        // Lista antiga: o 600 foi aceito. Agora o Sapazana roda como filho dele.
        let alvo = Identidade { pid: 600, criado: 60, nome: "Spotify.exe".into() };
        let mut processos = sistema();
        processos.retain(|q| q.pid != 500);
        processos.push(p(500, 600, 65, "morro-da-sapazana.exe"));
        assert_eq!(conferir(&alvo, &processos, SAPAZANA), Err("inclui-o-sapazana"));
    }

    #[test]
    fn nome_sem_controle_e_curto() {
        assert_eq!(nome_limpo("a\u{7}b\nc.exe"), "abc.exe");
        assert_eq!(nome_limpo(&"x".repeat(80)).len(), 48);
        assert_eq!(nome_limpo("\u{1b}"), "Aplicativo sem nome");
    }

    #[test]
    fn nivel_de_seno_e_silencio() {
        let seno: Vec<f32> = (0..4800).map(|i| 0.3 * (i as f32 * 0.0576).sin()).collect();
        let (rms, pico) = nivel(&seno);
        assert!((rms - 0.212).abs() < 0.005 && (pico - 0.3).abs() < 0.005);
        assert_eq!(nivel(&[0.0; 10]), (0.0, 0.0));
        assert_eq!(nivel(&[]), (0.0, 0.0));
    }
}
