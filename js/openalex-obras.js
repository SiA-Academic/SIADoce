(() => {
  "use strict";

  const porId = (id) => document.getElementById(id);
  const base = window.SIADOCE_OPENALEX_OBRAS;
  const form = porId("ob-filtros");
  if (!base || !Array.isArray(base.obras) || !Array.isArray(base.docentes)) {
    form.hidden = true;
    porId("ob-erro").hidden = false;
    return;
  }

  const campos = form.elements;
  const numeros = new Intl.NumberFormat("pt-BR");
  const ordenarTexto = new Intl.Collator("pt-BR", { sensitivity: "base" }).compare;
  const normalizar = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const rotulos = {
    article: "Artigo", "conference-paper": "Trabalho em congresso", "conference-abstract": "Resumo em congresso",
    preprint: "Preprint", "book-chapter": "Capítulo de livro", dissertation: "Dissertação ou tese",
    book: "Livro", editorial: "Editorial", dataset: "Conjunto de dados", report: "Relatório",
    review: "Artigo de revisão", "supplementary-materials": "Material suplementar", software: "Software",
    "book-review": "Resenha de livro", erratum: "Errata", other: "Outro", "study-registration": "Registro de estudo",
    "software-paper": "Artigo sobre software", paratext: "Paratexto", "peer-review": "Parecer", "data-paper": "Artigo de dados"
  };
  const docentes = new Map(base.docentes.map((d) => [d.id, d.nome]));
  const buscaPorId = new Map(base.obras.map((o) => [o.id, normalizar([o.titulo, o.doi, o.veiculo].join(" "))]));
  const porPagina = 20;
  const navegacao = document.querySelector(".ob-paginas");
  let selecao = [];
  let pagina = 1;

  function tipo(obra) {
    return rotulos[obra.tipo] || obra.tipo || "Tipo não informado";
  }

  function faixa(obra) {
    if (obra.classificacao?.status === "confirmado") return obra.classificacao.faixa || "Confirmado";
    return obra.classificacao?.status === "fora_escopo" ? "Fora do escopo" : "A conferir";
  }

  function acesso(obra) {
    if (obra.acesso_aberto === true) return "Acesso aberto";
    if (obra.acesso_aberto === false) return "Acesso fechado";
    return "Acesso não informado";
  }

  function link(texto, endereco) {
    const a = document.createElement("a");
    a.textContent = texto;
    a.href = endereco;
    return a;
  }

  function item(obra) {
    const artigo = document.createElement("article");
    artigo.className = "ob-item";
    const titulo = document.createElement("h3");
    titulo.append(link(obra.titulo || "Obra sem título", obra.url));
    const publicacao = document.createElement("p");
    publicacao.textContent = [obra.ano ?? "Ano não informado", tipo(obra), obra.veiculo].filter(Boolean).join(" · ");
    const autores = document.createElement("p");
    autores.className = "ob-autores";
    autores.textContent = obra.docentes.map((id) => docentes.get(id)).join(" · ");
    autores.setAttribute("aria-label", "Docentes do programa: " + autores.textContent);
    const indicadores = document.createElement("div");
    indicadores.className = "ob-indicadores";
    const citacoes = document.createElement("span");
    citacoes.textContent = obra.citacoes == null ? "Citações não informadas" :
      numeros.format(obra.citacoes) + (obra.citacoes === 1 ? " citação" : " citações");
    const classificacao = document.createElement("span");
    classificacao.textContent = faixa(obra);
    classificacao.title = obra.classificacao?.motivo || "";
    const aberto = document.createElement("span");
    aberto.textContent = acesso(obra);
    indicadores.append(citacoes, classificacao, aberto);
    if (obra.retratada) {
      const aviso = document.createElement("strong");
      aviso.textContent = "Retratada";
      indicadores.append(aviso);
    }
    if (obra.doi && /^https?:\/\/(?:dx\.)?doi\.org\//i.test(obra.doi)) indicadores.append(link("DOI", obra.doi));
    artigo.append(titulo, publicacao, autores, indicadores);
    return artigo;
  }

  function mostrarPagina() {
    const total = Math.ceil(selecao.length / porPagina);
    const inicio = (pagina - 1) * porPagina;
    porId("ob-lista").replaceChildren(...selecao.slice(inicio, inicio + porPagina).map(item));
    navegacao.hidden = total <= 1;
    porId("ob-anterior").disabled = pagina <= 1;
    porId("ob-proxima").disabled = pagina >= total;
    porId("ob-pagina").textContent = total ? "Página " + pagina + " de " + total : "";
  }

  function filtrar() {
    const inicio = campos.inicio.value;
    const fim = campos.fim.value;
    const faixaEscolhida = campos.faixa.value;
    const palavras = normalizar(campos.busca.value.trim()).split(/\s+/).filter(Boolean);
    const minimo = campos.citacoes.value === "" ? null : campos.citacoes.valueAsNumber;
    let erro = "";
    if (inicio && fim && Number(inicio) > Number(fim)) erro = "O ano inicial deve ser anterior ou igual ao ano final.";
    if (!campos.citacoes.validity.valid) erro = "Informe um número inteiro de citações maior ou igual a zero.";
    porId("ob-aviso").textContent = erro;
    porId("ob-aviso").hidden = !erro;
    selecao = erro ? [] : base.obras.filter((o) => {
      if ((inicio || fim) && o.ano == null) return false;
      if ((inicio && o.ano < Number(inicio)) || (fim && o.ano > Number(fim))) return false;
      if (campos.docente.value && !o.docentes.includes(campos.docente.value)) return false;
      if (campos.tipo.value && o.tipo !== campos.tipo.value) return false;
      const classificacao = o.classificacao?.status === "confirmado" ? o.classificacao.faixa : o.classificacao?.status;
      if (faixaEscolhida && classificacao !== faixaEscolhida) return false;
      if (minimo !== null && (o.citacoes == null || o.citacoes < minimo)) return false;
      const modoDeAcesso = o.acesso_aberto == null ? "nd" : o.acesso_aberto ? "aberto" : "fechado";
      if (campos.acesso.value && campos.acesso.value !== modoDeAcesso) return false;
      const autoria = o.docentes.length > 1 ? "varios" : "um";
      if (campos.autoria.value && campos.autoria.value !== autoria) return false;
      return palavras.every((p) => buscaPorId.get(o.id).includes(p));
    });
    const ordem = campos.ordem.value;
    selecao.sort((a, b) => {
      if (ordem === "citadas" && a.citacoes !== b.citacoes) return (b.citacoes ?? -1) - (a.citacoes ?? -1);
      if (ordem !== "titulo" && a.ano !== b.ano) return (b.ano ?? -1) - (a.ano ?? -1);
      return ordenarTexto(a.titulo || "", b.titulo || "") || a.id.localeCompare(b.id);
    });
    const autores = new Set(selecao.flatMap((o) => o.docentes)).size;
    porId("ob-contagem").textContent = erro ? "" : selecao.length ?
      numeros.format(selecao.length) + (selecao.length === 1 ? " obra" : " obras") + " · " + autores +
      (autores === 1 ? " docente representado" : " docentes representados") : "Nenhuma obra corresponde aos filtros.";
    porId("ob-csv").disabled = !selecao.length;
    pagina = 1;
    mostrarPagina();
  }

  function exportar() {
    const dados = [["ID OpenAlex", "Título", "Ano", "Tipo OpenAlex", "Veículo", "DOI", "Citações",
      "Acesso", "Classificação SiADoCe", "Motivo da classificação", "Retratada", "Docentes do programa", "URL OpenAlex"]];
    for (const o of selecao) {
      dados.push([o.id, o.titulo, o.ano, tipo(o), o.veiculo, o.doi, o.citacoes, acesso(o), faixa(o),
        o.classificacao?.motivo, o.retratada == null ? "" : o.retratada ? "Sim" : "Não",
        o.docentes.map((id) => docentes.get(id)).join(" | "), o.url]);
    }
    const escapar = (valor) => {
      let s = String(valor ?? "");
      if (/^\s*[=+@-]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const csv = dados.map((linha) => linha.map(escapar).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv, "\r\n"], { type: "text/csv;charset=utf-8" }));
    const a = link("", url);
    a.download = "publicacoes-openalex-selecao.csv";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  for (const d of [...base.docentes].sort((a, b) => ordenarTexto(a.nome, b.nome))) {
    campos.docente.add(new Option(d.nome, d.id));
  }
  const anos = [...new Set(base.obras.map((o) => o.ano).filter(Number.isInteger))].sort((a, b) => b - a);
  for (const ano of anos) {
    campos.inicio.add(new Option(ano, ano));
    campos.fim.add(new Option(ano, ano));
  }
  const tipos = [...new Set(base.obras.map((o) => o.tipo).filter(Boolean))];
  tipos.sort((a, b) => ordenarTexto(rotulos[a] || a, rotulos[b] || b));
  for (const t of tipos) campos.tipo.add(new Option(rotulos[t] || t, t));
  for (let i = 1; i <= 8; i++) campos.faixa.querySelector("optgroup").append(new Option("A" + i, "A" + i));
  const inicial = new URLSearchParams(location.search).get("docente");
  if (docentes.has(inicial)) campos.docente.value = inicial;
  form.addEventListener("input", filtrar);
  form.addEventListener("reset", () => setTimeout(filtrar, 0));
  form.addEventListener("submit", (e) => e.preventDefault());
  for (const [id, passo] of [["ob-anterior", -1], ["ob-proxima", 1]]) {
    porId(id).addEventListener("click", () => {
      pagina += passo;
      mostrarPagina();
      porId("ob-contagem").scrollIntoView({ block: "start" });
      porId("ob-contagem").focus({ preventScroll: true });
    });
  }
  porId("ob-contagem").tabIndex = -1;
  porId("ob-csv").addEventListener("click", exportar);
  filtrar();
})();
