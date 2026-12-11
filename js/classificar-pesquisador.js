/* Aplica às obras da API OpenAlex as regras usadas na geração da base do programa. */
(() => {
  "use strict";
  const c = window.SIADOCE_CATALOGO_PESQUISADOR;
  if (!c) return;
  const normalizar = s => String(s || "").normalize("NFKD").toLowerCase()
    .replace(/ß/g, "ss").replace(/\p{M}+/gu, "").replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ").trim();
  const literal = (titulo, ano, veiculo) => JSON.stringify([titulo, ano, veiculo]);
  const semSuporte = s => s.replace(/\s*\((?:online|on-line|print|impresso|electronic|eletronico|eletrônico|dordrecht\.\s*online)\)\s*$/i, "");
  const tipos = new Set(["article", "conference-paper", "review", "book-chapter", "software-paper", "data-paper"]);
  const nomes = new Map(), identificadores = new Map();
  function agrupar(mapa, chave, valor) {
    if (!mapa.has(chave)) mapa.set(chave, []);
    mapa.get(chave).push(valor);
  }
  c.periodicos.forEach(([nome, impresso, eletronico], i) => {
    agrupar(nomes, nome, i);
    for (const issn of new Set([impresso, eletronico])) {
      if (issn) agrupar(identificadores, issn, i);
    }
  });
  const aliases = new Map(Object.entries(c.aliases));
  const homonimos = new Set(c.homonimos);
  const verificadas = new Map(), porDoi = new Map();
  for (const artigo of c.artigosVerificados) {
    const [titulo, ano, veiculo, doi] = artigo;
    verificadas.set(literal(titulo, ano, veiculo), artigo);
    porDoi.set(doi, artigo);
  }
  const edicoes = new Map(Object.entries(c.eventos));
  const revisoes = new Map(), porTitulo = new Map();
  for (const revisao of c.revisoesEventos) {
    const [titulo, ano, veiculo, autores] = revisao;
    revisoes.set(literal(titulo, ano, veiculo), revisao);
    if (autores.length) agrupar(porTitulo, ano + "|" + normalizar(titulo), revisao);
  }
  const complementos = new Map(Object.entries(c.complementos));

  function classificarPeriodico(obra, fonte, doi, registro) {
    const porIdentificador = porDoi.get(doi);
    const titulo = porIdentificador?.[0] ?? registro.titulo;
    const ano = porIdentificador?.[1] ?? registro.ano;
    const veiculo = porIdentificador?.[2] ?? registro.veiculo ?? "";
    const verificada = porIdentificador || verificadas.get(literal(titulo, ano, veiculo));
    if (verificada?.[5] === "noticia") return {...registro, foraEscopo: true, pendente: false,
      motivo: "Notícia identificada na fonte editorial; fora da contagem de artigos completos."};
    const pendente = motivo => ({...registro, motivo});
    const chave = normalizar(veiculo);
    const semQualificador = normalizar(semSuporte(veiculo));
    const candidatos = nomes.get(chave) || nomes.get(semQualificador) || (aliases.has(chave) ? [aliases.get(chave)] : []);
    const homonimo = homonimos.has(semQualificador);
    const issn = fonte.issn_l;
    let opcoes;
    if (issn != null && !(typeof issn === "string" && !issn.trim())) {
      if (typeof issn !== "string" || !/^\s*\d{4}[- ]?\d{3}[\dXx]\s*$/.test(issn)) {
        return pendente("ISSN/eISSN explícito malformado; correspondência por título não aplicada.");
      }
      opcoes = identificadores.get(issn.replace(/[^0-9Xx]/g, "").toUpperCase());
      if (!opcoes) return pendente("ISSN explícito não localizado no catálogo; correspondência por título não aplicada.");
      if (verificada && opcoes.some(id => id !== verificada[4])) {
        return pendente("ISSN explícito e identificação individual documentada apontam para periódicos diferentes.");
      }
    } else if (verificada) {
      opcoes = [verificada[4]];
      if (!homonimo && candidatos.length && !candidatos.includes(verificada[4])) {
        return pendente("Título do veículo e identificação individual documentada apontam para periódicos diferentes.");
      }
    } else if (homonimo) {
      return pendente("Título de periódico homônimo; é necessário confirmar o ISSN/eISSN ou a identificação individual do artigo.");
    } else {
      opcoes = candidatos;
    }
    if (!opcoes.length) return pendente("Periódico não localizado por correspondência exata no catálogo; não é prova de ausência de indicador.");
    if (opcoes.length !== 1) return pendente("Mais de um título candidato; revisão necessária.");
    if (issn && !homonimo && candidatos.length && !candidatos.includes(opcoes[0])) {
      return pendente("ISSN e título apontam para periódicos diferentes; revisão necessária.");
    }
    if (verificada?.[5] === "correcao_editorial" ||
        (/^\s*(?:correction|erratum|corrigendum)\s+to\s*:/i.test(titulo) && verificada?.[5] !== "artigo_completo")) {
      return pendente("Registro de correção/errata: confirmar se constitui artigo completo de pesquisa admissível na avaliação. O título ou o percentil do periódico não resolvem essa questão. Sem pontos enquanto a modalidade estiver em revisão; o artigo original continua sendo analisado separadamente.");
    }
    const faixa = c.periodicos[opcoes[0]][3];
    if (!faixa) return pendente("Periódico localizado, mas sem percentil numérico disponível nas exportações.");
    const biblio = obra.biblio || {};
    const documentado = porIdentificador?.[5] === "artigo_completo" ||
      (obra.type === "article" && doi && issn && (biblio.volume || biblio.issue || biblio.first_page));
    return {...registro, faixa, pendente: !documentado, motivo: documentado
      ? "Artigo identificado pelo DOI e dados editoriais; faixa de referência do catálogo de 2025."
      : "Faixa do periódico localizada. Conferir modalidade ou dados editoriais do artigo."};
  }

  window.SIADOCE_CLASSIFICAR_OBRA = obra => {
    const fonte = obra?.primary_location?.source || {};
    if (!obra || !tipos.has(obra.type)) return null;
    const titulo = obra.display_name || "", ano = obra.publication_year;
    const doi = String(obra.doi || "").toLowerCase().replace(/^https:\/\/doi\.org\//, "");
    const wid = String(obra.id || "").match(/^(?:https:\/\/openalex\.org\/)?(W[1-9]\d*)$/)?.[1];
    const registro = {titulo, ano, tipo: "indefinido", faixa: null, veiculo: fonte.display_name || null,
      fonte: wid ? "https://openalex.org/" + wid : null, motivo: "", pendente: true};
    function foraDaContagem(motivo, dados = registro) {
      if (obra.type === "book-chapter") return null;
      return {...dados, foraEscopo: true, pendente: false, motivo};
    }
    if (obra.is_retracted) return foraDaContagem("Obra sinalizada como retratada pelo OpenAlex.");
    if (fonte.type === "repository") return foraDaContagem("Registro de repositório, sem versão editorial identificada nesta obra.");
    if (!titulo || !Number.isInteger(ano) || ano < 1900 || ano > 2200) {
      return {...registro, motivo: "Título ou ano insuficiente para conferir o registro."};
    }
    if (complementos.has(doi)) {
      const [tipo, faixa, pendente, motivo, evidencia] = complementos.get(doi);
      return {...registro, tipo, faixa, pendente, motivo, fonte: evidencia || registro.fonte};
    }
    const candidatos = porTitulo.get(ano + "|" + normalizar(titulo)) || [];
    if (candidatos.length) {
      const autores = new Set((obra.authorships || []).map(a => String(a?.author?.id || "").split("/").pop()));
      const correspondencias = candidatos.filter(r => r[3].some(id => autores.has(id)));
      if (correspondencias.length === 1) {
        const [, , , , faixa, status, motivo, evidencia] = correspondencias[0];
        const artigo = {...registro, tipo: "congresso", faixa, pendente: status !== "confirmado",
          motivo, fonte: evidencia || registro.fonte};
        return status === "fora_escopo" ? foraDaContagem(motivo, artigo) : artigo;
      }
    }
    if (obra.type === "conference-paper" || fonte.type === "conference") {
      const exata = revisoes.get(literal(titulo, ano, registro.veiculo));
      const edicao = edicoes.get(normalizar(registro.veiculo))?.find(([inicio, fim]) => inicio <= ano && ano <= fim);
      return {...registro, tipo: "congresso", faixa: exata ? exata[4] : (edicao?.[2] ?? null),
        motivo: "Conferir a modalidade, a trilha e os critérios da edição do evento."};
    }
    if (fonte.type === "journal") return classificarPeriodico(obra, fonte, doi, {...registro, tipo: "periodico"});
    return obra.type === "book-chapter" ? null
      : {...registro, motivo: "Fonte primária sem identificação segura de periódico ou congresso."};
  };
})();
