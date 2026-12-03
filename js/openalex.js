(() => {
  "use strict";

  const indice = window.SIADOCE_OPENALEX;
  const porId = (id) => document.getElementById(id);
  if (!Array.isArray(indice?.docentes)) {
    porId("oa-error").hidden = false;
    return;
  }

  const pasta = new URL("../../dados/openalex/", document.baseURI);
  const busca = porId("oa-search");
  const filtro = porId("oa-filter");
  const corpo = porId("oa-rows");
  const numeros = new Intl.NumberFormat("pt-BR");
  const datas = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
  const docentes = [...indice.docentes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const datasDasColetas = docentes.filter((d) => d.arquivo && d.atualizado_em).map((d) => d.atualizado_em).sort();
  const ultimaColeta = dataLocal(datasDasColetas.at(-1));
  const normalizar = (nome) => nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const fmtNumero = (n) => Number.isInteger(n) ? numeros.format(n) : "—";

  function dataLocal(valor) {
    if (!valor) return "—";
    const data = new Date(valor.length === 10 ? valor + "T12:00:00Z" : valor);
    return Number.isNaN(data.getTime()) ? "—" : datas.format(data);
  }

  function link(texto, url, descricao) {
    const a = document.createElement("a");
    a.href = url;
    a.textContent = texto;
    if (descricao) a.setAttribute("aria-label", descricao);
    return a;
  }

  function detalhe(celula, texto) {
    const nota = document.createElement("small");
    nota.textContent = texto;
    celula.append(nota);
  }

  // Páginas abertas do disco não conseguem ler JSON com fetch em todos os navegadores.
  // O script local fornece os mesmos bytes para um download iniciado nesta página.
  async function baixarJsonLocal(evento, docente) {
    evento.preventDefault();
    const botao = evento.currentTarget;
    if (botao.getAttribute("aria-busy") === "true") return;
    botao.setAttribute("aria-busy", "true");
    const aviso = porId("oa-download-status");
    aviso.textContent = "";
    try {
      if (typeof window.SIADOCE_OPENALEX_JSON?.[docente.id] !== "string") {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = new URL(docente.arquivo.replace(/\.json$/, ".js"), pasta);
          script.onload = () => { script.remove(); resolve(); };
          script.onerror = () => { script.remove(); reject(new Error()); };
          document.head.append(script);
        });
      }
      const texto = window.SIADOCE_OPENALEX_JSON?.[docente.id];
      if (typeof texto !== "string") throw new Error();
      const url = URL.createObjectURL(new Blob([texto], { type: "application/json" }));
      const arquivo = document.createElement("a");
      arquivo.href = url;
      arquivo.download = botao.download;
      document.body.append(arquivo);
      arquivo.click();
      arquivo.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      aviso.textContent = "Não foi possível baixar o JSON de " + docente.nome + ". ";
      aviso.append(link("Abrir o arquivo diretamente", botao.href));
    } finally {
      botao.removeAttribute("aria-busy");
    }
  }

  function linha(docente) {
    const tr = document.createElement("tr");
    const nome = document.createElement("th");
    nome.scope = "row";
    tr.append(nome);
    nome.append(docente.nome);

    const id = (docente.openalex_id || "").split("/").pop();
    if (/^A\d+$/.test(id)) {
      const perfis = document.createElement("div");
      perfis.className = "oa-perfis";
      perfis.append(link("OpenAlex", "https://openalex.org/" + id, "Perfil de " + docente.nome + " no OpenAlex"));
      const orcid = (docente.orcid || "").split("/").pop();
      if (/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid)) {
        perfis.append(link("ORCID", "https://orcid.org/" + orcid, "ORCID de " + docente.nome));
      }
      nome.append(perfis);
    }
    if (docente.nota_cobertura) detalhe(nome, docente.nota_cobertura);

    for (const [rotulo, valor] of [["Obras", docente.total_obras], ["Citações", docente.cited_by_count]]) {
      const td = tr.insertCell();
      td.textContent = docente.arquivo ? fmtNumero(valor) : "—";
      td.dataset.rotulo = rotulo;
    }

    const arquivos = tr.insertCell();
    arquivos.className = "oa-arquivos";
    if (docente.arquivo) {
      const grupo = document.createElement("div");
      grupo.className = "oa-downloads";
      for (const [formato, arquivo] of [["CSV", docente.arquivo_csv], ["JSON", docente.arquivo]]) {
        if (!arquivo) continue;
        const a = link(formato, new URL(arquivo, pasta), "Baixar " + formato + " de " + docente.nome);
        a.download = "openalex-" + normalizar(docente.nome).replace(/[^a-z0-9]+/g, "-") + "." + formato.toLowerCase();
        if (formato === "JSON" && location.protocol === "file:") {
          a.addEventListener("click", (evento) => baixarJsonLocal(evento, docente));
        }
        grupo.append(a);
      }
      arquivos.append(grupo);
      if (docente.estado === "desatualizado") {
        detalhe(arquivos, "Coleta anterior · " + dataLocal(docente.atualizado_em));
      } else if (dataLocal(docente.atualizado_em) !== ultimaColeta) {
        detalhe(arquivos, "Coleta de " + dataLocal(docente.atualizado_em));
      }
    } else {
      arquivos.textContent = docente.estado === "erro" ? "Falha na coleta" : "Identificação pendente";
    }
    return tr;
  }

  function renderizar() {
    const consulta = normalizar(busca.value.trim());
    const visiveis = docentes.filter((d) => {
      if (!normalizar(d.nome).includes(consulta)) return false;
      if (filtro.value === "disponivel") return Boolean(d.arquivo);
      if (filtro.value === "pendente") return !d.arquivo || d.estado === "desatualizado" || Boolean(d.nota_cobertura);
      return true;
    });
    corpo.replaceChildren(...visiveis.map(linha));
    porId("oa-count").textContent = visiveis.length === 1 ? "1 docente" : visiveis.length + " docentes";
    porId("oa-empty").hidden = visiveis.length > 0;
  }

  const escolhido = new URLSearchParams(location.search).get("docente");
  const inicial = docentes.find((d) => d.id === escolhido);
  if (inicial) busca.value = inicial.nome;
  const comArquivo = docentes.filter((d) => d.arquivo).length;
  const consulta = window.SIADOCE_OPENALEX_OBRAS;
  porId("oa-coverage").textContent = Array.isArray(consulta?.docentes)
    ? consulta.docentes.filter((d) => d.coletado).length + " de " + consulta.docentes.length
    : comArquivo + " de " + docentes.length;
  porId("oa-works").textContent = fmtNumero(consulta?.total_obras_distintas ?? indice.total_obras_distintas);
  porId("oa-date").textContent = ultimaColeta;
  porId("oa-summary").hidden = false;
  if (indice.arquivo_zip && comArquivo > 0) {
    const pacote = porId("oa-zip");
    pacote.href = new URL(indice.arquivo_zip, pasta);
    pacote.hidden = false;
  }
  busca.addEventListener("input", renderizar);
  filtro.addEventListener("change", renderizar);
  renderizar();
})();
