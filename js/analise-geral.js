(() => {
  "use strict";

  const openAlex = document.body.dataset.fonte === "OpenAlex";
  const combinada = document.body.dataset.fonte === "Combinada";
  const bases = {
    OpenAlex: window.SIADOCE_SIMULADOR_OPENALEX,
    Combinada: window.SIADOCE_SIMULADOR_UNIFICADO,
    Lattes: window.SIADOCE_DADOS?.simulador || window.SIADOCE_PUBLICACOES,
  };
  const programa = bases[document.body.dataset.fonte || "Lattes"];
  if (!Array.isArray(programa?.docentes)) {
    document.getElementById("sim-sem-base").hidden = false;
    return;
  }
  const engine = window.SiADoceSimulador;
  const rootUrl = new URL("../", document.currentScript.src);
  let data = programa;
  const defaults = engine.padrao(programa.anosPadrao || programa.anos);
  let regrasDoPrograma = null;
  const individual = () => data !== programa;
  const semJanus = () => individual() && !data.docentes[0].janus;
  const form = document.getElementById("sim-regras");
  const results = document.getElementById("sim-resultados");
  const list = document.getElementById("sim-lista");
  const search = document.getElementById("sim-busca");
  const category = document.getElementById("sim-categoria");
  const status = document.getElementById("sim-situacao");
  const curriculoIndisponivel = "Currículo Lattes indisponível";
  const semLattes = openAlex || combinada ? [] : (programa.docentesSemLattes || [])
    .map(person => ({ ...person, situacao: "sem_lattes" }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const balance = document.getElementById("sim-balanco");
  const error = document.getElementById("sim-erro");
  const count = document.getElementById("sim-exibidos");
  const situationNames = { atingiu: "Atingiu os critérios", em_aberto: "Em aberto", abaixo: "Abaixo dos critérios" };
  const categories = { pleno: "Pleno", especifico: "Específico", vencido_com_orientando: "Vencido com orientando" };
  const numerical = ["inicio", "fim", "minTotal", "minPeriodicos", "minCongressos", "maxEvasao", "minTitulados", "minAtivos", "minEncerrados"];
  const bands = ["faixasPeriodicos", "faixasCongressos"];
  const percent = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  let faculty = [];
  let appliedRules = defaults;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function link(label, url) {
    const node = element("a", label);
    node.href = url;
    return node;
  }

  function numberLabel(value, singular, plural) {
    return value + " " + (value === 1 ? singular : plural);
  }

  function rotuloEvasao(janus) {
    if (janus.evasaoAplicavel === false) return "Evasão não avaliada (" + numberLabel(janus.alunosDistintos, "aluno", "alunos") + ")";
    return "Evasão " + (janus.evasao == null ? "indisponível" : percent.format(janus.evasao) + "%");
  }

  function normalized(text) {
    return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }

  function shortDate(date) {
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split("-").reverse().join("/") : date;
  }

  function controls(name) {
    return form.querySelectorAll('input[name="' + name + '"]');
  }

  function writeRules(values) {
    for (const key of numerical) form.elements[key].value = values[key] ?? "";
    if (form.elements.incluirExternos) form.elements.incluirExternos.checked = values.incluirExternos;
    for (const key of bands) {
      for (const input of controls(key)) input.checked = values[key].includes(input.value);
    }
  }

  function readRules() {
    const rules = { incluirExternos: Boolean(form.elements.incluirExternos?.checked) };
    for (const key of numerical) {
      const value = form.elements[key].value;
      rules[key] = value === "" ? null : Number(value);
    }
    for (const key of bands) {
      rules[key] = [...controls(key)].filter(input => input.checked).map(input => input.value);
    }
    return rules;
  }

  function fontesDoArtigo(record, container) {
    const porUrl = new Map();
    function urlValida(fonte) {
      if (!fonte) return null;
      try {
        const url = new URL(fonte, rootUrl);
        return ["http:", "https:", "file:"].includes(url.protocol) ? url.href : null;
      } catch { return null; }
    }
    for (const origem of record.origens || []) {
      const candidatas = record.urlsPorOrigem?.[origem] || [record.fontesPorOrigem?.[origem]];
      const urls = [...new Set(candidatas.map(urlValida).filter(Boolean))];
      if (!urls.length) {
        if (container.textContent) container.append(" · ");
        container.append(origem);
        continue;
      }
      urls.forEach((url, indice) => {
        if (!porUrl.has(url)) porUrl.set(url, []);
        porUrl.get(url).push(urls.length === 1 ? origem : origem + " (" + (indice + 1) + ")");
      });
    }
    const fonte = urlValida(record.fonte);
    if (fonte && !porUrl.has(fonte)) porUrl.set(fonte, [record.externo ? "Fonte editorial" : "Consultar fonte"]);
    for (const [url, rotulos] of porUrl) {
      if (container.textContent) container.append(" · ");
      container.append(link(rotulos.join(" e "), url));
    }
  }

  function publications(title, records, showReason) {
    const section = element("details", null, "sim-pubs");
    if (records == null) {
      section.append(element("summary", title + " (sem dados)"),
        element("p", "Esta análise precisa do currículo Lattes para identificar os artigos do período.", "sim-note"));
      return section;
    }
    section.append(element("summary", title + " (" + records.length + ")"));
    if (!records.length) {
      section.append(element("p", "Nenhum artigo fora da seleção neste período.", "sim-note"));
      return section;
    }
    const items = element("ul");
    for (const record of records) {
      const item = element("li");
      item.append(element("strong", record.titulo));
      const kind = {periodico: "Periódico", congresso: "Congresso", anais_congressos: "Congresso"}[record.tipo] || "Tipo a conferir";
      const faixa = record.faixa && record.origemClassificacao
        ? record.faixa + " (" + record.origemClassificacao + ")" : record.faixa;
      const ano = record.anosNasFontes?.length > 1 ? record.anosNasFontes.join(" e ") + " (anos nas fontes)" : record.ano;
      const meta = [ano, kind, faixa, record.veiculo].filter(Boolean).join(" · ");
      const source = element("span", meta, "sim-sources");
      fontesDoArtigo(record, source);
      item.append(source);
      if (showReason) {
        for (const motivo of new Set([record.motivoExclusao, record.motivo].filter(Boolean))) {
          item.append(element("span", motivo, "sim-sources"));
        }
      }
      items.append(item);
    }
    section.append(items);
    return section;
  }

  function personDetails(person) {
    const detail = element("div", null, "sim-detail");
    const intro = element("p", categories[person.categoria] || person.categoria, "sim-note");
    if (person.dataCV) intro.append((intro.textContent ? " · " : "") + "Lattes de " + shortDate(person.dataCV));
    if (person.lattes) intro.append(intro.textContent ? " · " : "", link("Abrir Lattes", new URL(person.lattes, rootUrl).href));
    if (person.perfilOpenAlex) intro.append(intro.textContent ? " · " : "", link("Perfil no OpenAlex", person.perfilOpenAlex));
    if (person.situacao !== "sem_lattes" && (!individual() || data.docenteDoPrograma)) {
      const consultas = [];
      if (!openAlex) consultas.push(["Histórico por ano no Lattes", "producao/index.html"]);
      if (openAlex || combinada) consultas.push(["Explorar obras no OpenAlex", "producao/openalex/index.html"]);
      for (const [rotulo, caminho] of consultas) {
        const consulta = new URL(caminho, rootUrl);
        consulta.searchParams.set("docente", person.id);
        intro.append(intro.textContent ? " · " : "", link(rotulo, consulta.href));
      }
    }
    if (intro.textContent) detail.append(intro);
    if (person.notaCobertura) detail.append(element("p", person.notaCobertura, "sim-note"));
    if (person.motivos?.length) {
      const why = element("ul");
      for (const reason of person.motivos) why.append(element("li", reason));
      detail.append(why);
    }
    if (person.situacao === "sem_lattes") {
      detail.append(publications("Artigos fora da seleção", null, true));
    } else {
      detail.append(element("p", [
        numberLabel(person.periodicos, "artigo em periódico", "artigos em periódicos"),
        numberLabel(person.congressos, "em congresso", "em congressos"),
        numberLabel(person.pendentes, "pendência", "pendências")
      ].join(" · ")));
      if (person.artigos.length) detail.append(publications("Artigos confirmados", person.artigos, false));
      if (person.aConferir.length) detail.append(publications("Publicações a conferir", person.aConferir, true));
      detail.append(publications("Artigos fora da seleção", person.foraDaSelecao || [], true));
    }
    if (semJanus() || !person.janus) return detail;
    const j = person.janus;
    const dataJanus = [
      "Titulações " + (j.titulados ?? "—"), "Desligamentos " + (j.desligados ?? "—"),
      "Orientandos ativos " + (j.ativos ?? "—")
    ];
    if (person.situacao !== "sem_lattes") dataJanus.push("Encerradas " + (j.encerrados ?? "—"), rotuloEvasao(j));
    detail.append(element("p", dataJanus.join(" · "), "sim-note"));
    return detail;
  }

  function personMetrics(person) {
    const metrics = element("span", null, "sim-pubcount");
    metrics.append(element("strong", numberLabel(person.total, "artigo", "artigos")));
    if (person.pendentes) metrics.append(element("span", numberLabel(person.pendentes, "pendência", "pendências")));
    if (appliedRules.minPeriodicos) metrics.append(element("span", "Periódicos " + person.periodicos));
    if (appliedRules.minCongressos) metrics.append(element("span", "Congressos " + person.congressos));
    const j = person.janus;
    if (appliedRules.maxEvasao != null) metrics.append(element("span", rotuloEvasao(j)));
    if (appliedRules.minTitulados) metrics.append(element("span", "Titulações " + (j.titulados ?? "—")));
    if (appliedRules.minAtivos) metrics.append(element("span", "Ativos " + (j.ativos ?? "—")));
    if (appliedRules.minEncerrados) metrics.append(element("span", "Encerradas " + (j.encerrados ?? "—")));
    return metrics;
  }

  function personRow(person) {
    const row = element("details", null, "sim-person");
    row.dataset.docenteId = person.id;
    row.dataset.situacao = person.situacao;
    const summary = element("summary");
    const name = element("span", null, "sim-name");
    if (person.atualizar) {
      name.append(element("span", person.nome, "quadrienio-nome-destacado"),
                  element("small", "Atualizar Lattes", "quadrienio-acao-lattes"));
    } else {
      name.textContent = person.nome;
    }
    if (person.grupoAnalise === "plenos" && person.categoria === "vencido_com_orientando") {
      name.append(element("small", "Credenciamento vencido", "quadrienio-credenciamento-vencido"));
    }
    const semCurriculo = person.situacao === "sem_lattes";
    name.append(element("small", semCurriculo ? curriculoIndisponivel : situationNames[person.situacao], "sim-status"));
    summary.append(name);
    if (!semCurriculo) summary.append(personMetrics(person));
    row.append(summary);
    row.addEventListener("toggle", () => {
      if (row.open && row.childElementCount === 1) row.append(personDetails(person));
    });
    if (individual()) row.open = true;
    return row;
  }

  function showList() {
    if (individual()) {
      list.replaceChildren(...faculty.map(personRow));
      count.textContent = "";
      return;
    }
    const terms = normalized(search.value).split(/\s+/).filter(Boolean);
    const docentes = faculty.concat(semLattes);
    const visible = docentes.filter(person => {
      const name = normalized(person.nome);
      return (!category.value || person.categoria === category.value || category.value === "grupo:" + person.grupoAnalise) &&
        (!status.value || person.situacao === status.value) && terms.every(term => name.includes(term));
    });
    list.replaceChildren(...visible.map(personRow));
    if (visible.length !== docentes.length) {
      count.textContent = visible.length + " de " + docentes.length + " docentes";
    } else if (semLattes.length) {
      count.textContent = numberLabel(docentes.length, "docente", "docentes") + " · " +
        faculty.length + " com Lattes · " + semLattes.length + " sem Lattes";
    } else {
      count.textContent = openAlex || combinada ? numberLabel(faculty.length, "docente", "docentes")
        : numberLabel(faculty.length, "docente com Lattes", "docentes com Lattes");
    }
    if (!visible.length) list.append(element("p", "Nenhum docente corresponde aos filtros.", "sim-empty"));
  }

  function evaluate() {
    const rules = readRules();
    if (semJanus()) Object.assign(rules, { maxEvasao: null, minTitulados: 0, minAtivos: 0, minEncerrados: 0 });
    const end = form.elements.fim;
    end.setCustomValidity(rules.fim < rules.inicio ? "O ano final deve ser igual ou posterior ao inicial." : "");
    const invalid = form.querySelector("input:invalid, select:invalid");
    error.hidden = !invalid;
    results.hidden = Boolean(invalid);
    balance.hidden = Boolean(invalid) || individual();
    if (invalid) {
      error.textContent = invalid.validationMessage;
      faculty = [];
      list.replaceChildren();
      count.textContent = "";
      balance.querySelector("tbody").replaceChildren();
      return;
    }
    const bandSummary = key => rules[key].length ? rules[key].join(", ") : "nenhuma faixa";
    document.getElementById("sim-resumo-regras").textContent =
      "Periódicos " + bandSummary("faixasPeriodicos") + " · Congressos " + bandSummary("faixasCongressos") +
      (rules.fim > data.fimAnosCompletos ? " · " + rules.fim + " parcial" : "");
    appliedRules = rules;
    faculty = engine.avaliar(data, rules);
    const scoreBody = balance.querySelector("tbody");
    scoreBody.replaceChildren();
    for (const cohort of data.gruposCredenciamento) {
      const people = faculty.filter(person => person.grupoAnalise === cohort.id);
      const scoreRow = scoreBody.insertRow();
      scoreRow.dataset.grupo = cohort.id;
      const heading = element("th");
      heading.scope = "row";
      if (people.length) {
        const atalho = link(cohort.nome, "#sim-resultados");
        atalho.setAttribute("aria-label", "Listar docentes do grupo " + cohort.nome);
        atalho.addEventListener("click", () => {
          category.value = "grupo:" + cohort.id;
          document.getElementById("sim-filtros").hidden = false;
          document.getElementById("sim-abrir-filtros").setAttribute("aria-expanded", "true");
          showList();
        });
        heading.append(atalho);
      } else {
        heading.textContent = cohort.nome;
      }
      scoreRow.append(heading);
      for (const key of Object.keys(situationNames)) {
        const score = scoreRow.insertCell();
        score.dataset.placar = key;
        score.textContent = people.filter(person => person.situacao === key).length;
      }
    }
    showList();
  }

  function carregarAnos() {
    for (const key of ["inicio", "fim"]) {
      form.elements[key].replaceChildren(...data.anos.map(year => new Option(String(year), String(year))));
    }
  }
  carregarAnos();
  document.getElementById("sim-periodo-janus").textContent = data.periodoJanus;
  const available = [...new Set(data.docentes.concat(semLattes).map(person => person.categoria))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const janusOptions = element("optgroup");
  janusOptions.label = "Credenciamento Janus";
  for (const key of available) janusOptions.append(new Option(categories[key] || key, key));
  const groupOptions = element("optgroup");
  groupOptions.label = "Grupo da análise";
  for (const cohort of data.gruposCredenciamento) groupOptions.append(new Option(cohort.nome, "grupo:" + cohort.id));
  category.append(janusOptions, groupOptions);
  if (semLattes.length) status.append(new Option(curriculoIndisponivel, "sem_lattes"));

  writeRules(defaults);
  form.querySelector(".sim-advanced").open = true;
  form.hidden = false;
  evaluate();
  form.addEventListener("input", evaluate);
  form.addEventListener("submit", event => event.preventDefault());
  form.addEventListener("reset", event => {
    event.preventDefault();
    writeRules(defaults);
    evaluate();
  });
  search.addEventListener("input", showList);
  const toggleFilters = document.getElementById("sim-abrir-filtros");
  const filters = document.getElementById("sim-filtros");
  filters.hidden = false;
  toggleFilters.setAttribute("aria-expanded", "true");
  toggleFilters.addEventListener("click", () => {
    filters.hidden = !filters.hidden;
    toggleFilters.setAttribute("aria-expanded", String(!filters.hidden));
  });
  category.addEventListener("change", showList);
  status.addEventListener("change", showList);

  if (openAlex) {
    const titulo = document.getElementById("sim-titulo-resultados");
    const tituloPrograma = titulo.textContent;
    let filtrosAbertos = false;

    function exibir(base, regras) {
      data = base;
      carregarAnos();
      writeRules(regras);
      const janus = document.getElementById("sim-orientacoes");
      janus.hidden = semJanus();
      for (const input of janus.querySelectorAll("input")) input.disabled = semJanus();
      search.closest(".sim-search").hidden = individual();
      filters.hidden = individual() || !filtrosAbertos;
      titulo.textContent = individual() ? "Resultado da análise individual" : tituloPrograma;
      evaluate();
    }

    window.SIADOCE_ANALISE_INDIVIDUAL = {
      mostrar(perfil, obras, artigos) {
        const perfilURL = "https://openalex.org/" + perfil.id;
        const docente = programa.docentes.find(p => p.perfilOpenAlex === perfilURL);
        const regras = readRules();
        if (!individual()) {
          regrasDoPrograma = regras;
          filtrosAbertos = !filters.hidden;
        }
        const anoAtual = new Date().getFullYear();
        const inicio = obras.reduce((ano, obra) => {
          const y = obra.publication_year;
          return Number.isInteger(y) && y >= 1000 ? Math.min(ano, y) : ano;
        }, Math.min(defaults.inicio, regras.inicio || defaults.inicio));
        const fim = Math.max(anoAtual, programa.anos.at(-1));
        const pessoa = { ...docente, id: docente?.id || perfil.id, nome: perfil.nome, perfilOpenAlex: perfilURL,
          fonte: "OpenAlex", coletado: true, anos: [], artigos };
        exibir({ anos: Array.from({length: fim - inicio + 1}, (_, i) => inicio + i),
          fimAnosCompletos: anoAtual - 1, gruposCredenciamento: [], docentes: [pessoa],
          docenteDoPrograma: Boolean(docente) }, regras);
        return Boolean(docente?.janus);
      },
      voltar() {
        if (individual()) exibir(programa, regrasDoPrograma);
      }
    };
  }
})();
