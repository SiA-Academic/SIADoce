/* Motor usado pela Análise geral, sem acesso a serviços externos. */
(function () {
  "use strict";
  const base = typeof document !== "undefined" && document.currentScript
    ? new URL("../", document.currentScript.src)
    : null;
  const faixasAceitas = new Set(["A1", "A2", "A3", "A4"]);
  const ordenarNome = new Intl.Collator("pt-BR", { sensitivity: "base" });

  function padrao(anos) {
    return {
      inicio: Math.min(...anos), fim: Math.max(...anos),
      minTotal: 4, minPeriodicos: 0, minCongressos: 0,
      faixasPeriodicos: ["A1", "A2", "A3"], faixasCongressos: ["A1", "A2"],
      incluirExternos: true, maxEvasao: null, minTitulados: 0, minAtivos: 0, minEncerrados: 0,
    };
  }

  function faixasDoTipo(tipo, regras) {
    if (tipo === "indefinido") return [...regras.faixasPeriodicos, ...regras.faixasCongressos];
    return tipo === "periodico" ? regras.faixasPeriodicos : regras.faixasCongressos;
  }

  function selecionarArtigo(obra, regras, lattes) {
    const variantes = obra.variantes || [obra];
    const noPeriodo = variantes.filter(a => a.ano >= regras.inicio && a.ano <= regras.fim);
    if (!noPeriodo.length || (obra.variantes && noPeriodo.every(a => a.externo))) return null;
    const habilitadas = obra.variantes ? [...noPeriodo, ...variantes.filter(a => !noPeriodo.includes(a))]
      : noPeriodo.filter(a => !a.externo || regras.incluirExternos);
    const validas = habilitadas.filter(a => !a.foraEscopo);
    const confirmadas = validas.filter(a => !a.pendente && a.faixa);
    const candidatas = confirmadas.length ? confirmadas : validas;
    const selecionada = candidatas.find(a => {
      const faixas = faixasDoTipo(a.tipo, regras);
      return faixas.length && (!a.faixa || faixas.includes(a.faixa));
    });
    const r = selecionada || candidatas[0] || habilitadas[0] || noPeriodo[0];
    let motivoExclusao;
    if (variantes.some(a => a.retratada)) motivoExclusao = "Retratação registrada para esta obra.";
    else if (!habilitadas.length) motivoExclusao = "Complementos externos desativados.";
    else if (!validas.length) motivoExclusao = r.motivo || "Modalidade fora dos critérios de contagem.";
    else if (!selecionada) motivoExclusao = faixasDoTipo(r.tipo, regras).length
      ? "Estrato fora da seleção." : "Nenhum estrato selecionado para este tipo de publicação.";
    const item = {...r, fonte: r.fonte || lattes, motivoExclusao};
    if (obra.variantes) {
      if (!noPeriodo.includes(r)) item.ano = noPeriodo[0].ano;
      item.origens = obra.origens;
      item.doi = obra.doi;
      item.fontesPorOrigem = obra.fontesPorOrigem;
      item.urlsPorOrigem = obra.urlsPorOrigem;
      item.origemClassificacao = r.origem;
      item.anosNasFontes = [...new Set(variantes.map(a => a.ano))].sort();
    }
    return item;
  }

  function avaliarDocente(docente, regras, fimAnosCompletos) {
    const artigos = [], aConferir = [], foraDaSelecao = [];
    const lattes = docente.lattes && base ? new URL(docente.lattes, base).href : docente.lattes;
    let periodicos = 0, periodicosPendentes = 0, congressosPendentes = 0;
    for (const obra of docente.artigos) {
      const item = selecionarArtigo(obra, regras, lattes);
      if (!item) continue;
      const periodico = item.tipo === "periodico";
      const indefinido = item.tipo === "indefinido";
      if (item.motivoExclusao) {
        foraDaSelecao.push(item);
      } else if (item.pendente) {
        aConferir.push(item);
        if (periodico || indefinido) periodicosPendentes++;
        if (!periodico) congressosPendentes++;
      } else if (item.faixa) {
        artigos.push(item);
        if (periodico) periodicos++;
      }
    }
    const total = artigos.length, pendentes = aConferir.length;
    const congressos = total - periodicos;
    const motivos = [];
    let situacao = "atingiu";
    function registrar(motivo, aberta) {
      motivos.push(motivo);
      if (!aberta) situacao = "abaixo";
      else if (situacao === "atingiu") situacao = "em_aberto";
    }

    const fimFechado = Math.min(fimAnosCompletos, regras.fim);
    const semAno = Array.from({ length: Math.max(0, fimFechado - regras.inicio + 1) },
      (_, i) => regras.inicio + i).some(ano => !docente.anos.includes(ano));
    const dataMinima = fimFechado >= regras.inicio ? fimFechado + "-12-31" : regras.inicio + "-01-01";
    const anoLimite = fimFechado >= regras.inicio ? docente.ultimoAnoCompleto : docente.anoCV;
    const cobrePeriodo = Object.hasOwn(docente, "ultimoAnoCompleto")
      ? anoLimite != null && anoLimite >= (fimFechado >= regras.inicio ? fimFechado : regras.inicio)
      : Boolean(docente.dataCV && docente.dataCV >= dataMinima);
    const parcialLattes = semAno || !cobrePeriodo;
    const parcialOpenAlex = Boolean(docente.notaCobertura || !docente.coletado || regras.fim > fimAnosCompletos);
    const combinada = docente.fonte === "Lattes + OpenAlex";
    const coberturaParcial = combinada ? parcialLattes || parcialOpenAlex
      : docente.fonte === "OpenAlex" ? parcialOpenAlex : parcialLattes;
    const fontesParciais = combinada
      ? [parcialLattes && "do Lattes", parcialOpenAlex && "do OpenAlex"].filter(Boolean).join(" e ")
      : docente.fonte === "OpenAlex" ? "do OpenAlex" : "do Lattes";
    const avisoCobertura = "Cobertura parcial " + fontesParciais + " no período selecionado.";

    function testarArtigos(nome, confirmados, pendentesDoTipo, minimo, habilitado) {
      if (confirmados >= minimo) return;
      const aberta = habilitado && (confirmados + pendentesDoTipo >= minimo || coberturaParcial);
      registrar(nome + ": " + confirmados + " de " + minimo + " confirmados.", aberta);
      if (aberta && coberturaParcial && confirmados + pendentesDoTipo < minimo) {
        if (!motivos.includes(avisoCobertura)) {
          motivos.push(avisoCobertura);
        }
      }
    }
    testarArtigos("Artigos", total, pendentes, regras.minTotal,
      regras.faixasPeriodicos.length + regras.faixasCongressos.length > 0);
    testarArtigos("Periódicos", periodicos, periodicosPendentes, regras.minPeriodicos, regras.faixasPeriodicos.length > 0);
    testarArtigos("Congressos", congressos, congressosPendentes, regras.minCongressos, regras.faixasCongressos.length > 0);

    const janus = { ...docente.janus };
    janus.encerrados = Number.isInteger(janus.titulados) && Number.isInteger(janus.desligados)
      ? janus.titulados + janus.desligados : null;
    if (!Number.isInteger(janus.alunosDistintos)) {
      janus.alunosDistintos = Number.isInteger(janus.ativos) && janus.encerrados != null ? janus.ativos + janus.encerrados : null;
    }
    janus.evasaoAplicavel = janus.alunosDistintos == null ? null : janus.alunosDistintos >= 3;
    janus.evasao = janus.evasaoAplicavel && janus.encerrados > 0 ? 100 * janus.desligados / janus.encerrados : null;
    for (const [campo, minimo, rotulo] of [
      ["titulados", regras.minTitulados, "Titulações"], ["ativos", regras.minAtivos, "Orientandos ativos"],
      ["encerrados", regras.minEncerrados, "Orientações encerradas"],
    ]) {
      if (minimo <= 0) continue;
      if (janus[campo] == null) registrar(rotulo + " sem informação no Janus.", true);
      else if (janus[campo] < minimo) registrar(rotulo + ": " + janus[campo] + " de " + minimo + ".", false);
    }
    if (regras.maxEvasao != null && janus.evasaoAplicavel !== false) {
      if (janus.alunosDistintos == null) registrar("Total de alunos indisponível no Janus para avaliar a evasão.", true);
      else if (janus.evasao == null) registrar("Evasão indisponível sem um total positivo de orientações encerradas.", true);
      else if (janus.evasao > regras.maxEvasao) registrar("Evasão acima do limite de " + regras.maxEvasao + "%.", false);
    }
    return { id: docente.id, nome: docente.nome, categoria: docente.categoria, grupoAnalise: docente.grupoAnalise, situacao,
      periodicos, congressos, total, pendentes, atualizar: artigos.some(a => a.externo),
      motivos, artigos, aConferir, foraDaSelecao, janus, dataCV: docente.dataCV, lattes,
      perfilOpenAlex: docente.perfilOpenAlex, notaCobertura: docente.notaCobertura };
  }

  function avaliar(dados, regras) {
    const selecao = {
      ...regras,
      faixasPeriodicos: regras.faixasPeriodicos.filter(faixa => faixasAceitas.has(faixa)),
      faixasCongressos: regras.faixasCongressos.filter(faixa => faixasAceitas.has(faixa)),
    };
    return dados.docentes.map(docente => avaliarDocente(docente, selecao, dados.fimAnosCompletos))
      .sort((a, b) => b.total - a.total || ordenarNome.compare(a.nome, b.nome));
  }

  const api = { padrao, avaliar };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.SiADoceSimulador = api;
})();
