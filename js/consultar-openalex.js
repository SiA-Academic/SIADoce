(() => {
  "use strict";
  const origem = "https://api.openalex.org/";
  const limiteSemCursor = 10000;
  const camposAutor = "id,display_name,orcid,last_known_institutions,topics,works_count,cited_by_count";
  const camposObra = "id,display_name,doi,ids,publication_year,publication_date,type,language,cited_by_count,primary_location,open_access,authorships,is_authors_truncated,biblio,is_retracted,updated_date";

  function erro(code, mensagem) {
    return Object.assign(new Error(mensagem), {code});
  }

  async function consultar(recurso, parametros, chave, signal) {
    const url = new URL(recurso, origem);
    url.search = new URLSearchParams(parametros).toString();
    const headers = chave ? {Authorization: "Bearer " + chave} : {};
    let resposta;
    try {
      resposta = await fetch(url, {headers, signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store"});
    } catch (falha) {
      if (signal?.aborted || falha.name === "AbortError") throw falha;
      throw erro("rede", "Não foi possível conectar ao OpenAlex. Confira sua conexão e tente novamente.");
    }
    if (resposta.status === 401 || resposta.status === 403) {
      throw erro("chave", chave ? "O OpenAlex recusou a chave. Confira se ela está correta e ativa na sua conta."
        : "O OpenAlex solicitou uma chave. Informe a chave pessoal da sua conta OpenAlex e tente novamente.");
    }
    if (resposta.status === 429 || resposta.status === 402) {
      throw erro("cota", chave ? "O OpenAlex atingiu um limite de consultas. Aguarde e confira a cota da sua conta antes de tentar novamente."
        : "O OpenAlex atingiu um limite de consultas sem chave. Aguarde ou informe sua chave pessoal para usar a cota da sua conta.");
    }
    if (!resposta.ok) throw erro("api", "O OpenAlex não concluiu a consulta (HTTP " + resposta.status + "). Tente novamente.");
    let pagina;
    try {
      pagina = await resposta.json();
    } catch (falha) {
      if (signal?.aborted || falha.name === "AbortError") throw falha;
      throw erro("dados", "A resposta do OpenAlex não pôde ser lida. Repita a consulta.");
    }
    if (!Array.isArray(pagina?.results) || !Number.isSafeInteger(pagina.meta?.count) || pagina.meta.count < 0) {
      throw erro("dados", "O OpenAlex devolveu uma página de resultados incompleta. Repita a consulta.");
    }
    return pagina;
  }

  function idAutor(valor) {
    return /^(?:https:\/\/openalex\.org\/)?(A[1-9]\d*)\/?$/i.exec(String(valor || "").trim())?.[1].toUpperCase();
  }

  function perfil(autor) {
    const id = idAutor(autor.id);
    if (!id) throw erro("dados", "O OpenAlex retornou um perfil sem identificador válido.");
    const orcid = /^(?:https?:\/\/orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\/?$/i.exec(autor.orcid || "");
    const nomes = itens => [...new Set((itens || []).map(item => item.display_name).filter(Boolean))];
    return {id, nome: autor.display_name || id, url: "https://openalex.org/" + id,
      orcid: orcid ? "https://orcid.org/" + orcid[1].toUpperCase() : "",
      instituicoes: nomes(autor.last_known_institutions), areas: nomes(autor.topics),
      obras: autor.works_count, citacoes: autor.cited_by_count};
  }

  async function buscar(nome, {chave = "", signal, pagina = 1} = {}) {
    const termo = String(nome || "").trim();
    if (!termo) throw erro("dados", "Digite o nome do pesquisador.");
    const porPagina = 20;
    if (!Number.isSafeInteger(pagina) || pagina < 1 || pagina * porPagina > limiteSemCursor) {
      throw erro("dados", "Refine o nome para procurar entre os perfis retornados pelo OpenAlex.");
    }
    const dados = await consultar("authors", {search: termo, select: camposAutor, page: pagina, per_page: porPagina}, chave.trim(), signal);
    const total = dados.meta.count;
    const temMais = dados.results.length > 0 && pagina * porPagina < Math.min(total, limiteSemCursor);
    return {perfis: dados.results.map(perfil), total, pagina, proximaPagina: temMais ? pagina + 1 : null};
  }

  async function obras(identificador, {chave = "", signal, progresso} = {}) {
    const id = idAutor(identificador);
    if (!id) throw erro("dados", "Selecione um perfil com identificador de autor válido do OpenAlex.");
    const token = chave.trim();
    const porPagina = 100;
    const parametros = {filter: "authorships.author.id:" + id, select: camposObra, sort: "publication_date:desc", per_page: porPagina};
    const unicas = new Map();
    const cursores = new Set();
    let esperado;
    let cursor = "*";
    // O OpenAlex libera páginas numeradas sem chave e exige chave para seguir um cursor.
    for (let numero = 1; ; numero++) {
      const paginacao = token ? {cursor} : {page: numero};
      const dados = await consultar("works", {...parametros, ...paginacao}, token, signal);
      const total = dados.meta.count;
      if (!token && total > limiteSemCursor) {
        throw erro("chave", "Este perfil ultrapassa 10 mil obras. Informe sua chave pessoal do OpenAlex para baixar todas as páginas.");
      }
      if (esperado !== undefined && total !== esperado) {
        throw erro("dados", "O total de obras mudou no OpenAlex durante o download. Repita a consulta para obter a lista completa.");
      }
      esperado = total;
      for (const obra of dados.results) {
        const codigo = /^https:\/\/openalex\.org\/(W[1-9]\d*)$/i.exec(obra?.id);
        if (!codigo) throw erro("dados", "O OpenAlex retornou uma obra sem identificador válido. Repita a consulta.");
        unicas.set(codigo[1].toUpperCase(), obra);
      }
      progresso?.({baixadas: unicas.size, total});
      if (unicas.size === total) return [...unicas.values()];
      cursor = dados.meta.next_cursor;
      if (!dados.results.length || unicas.size > total || (token ? !cursor || cursores.has(cursor) : numero * porPagina >= total)) {
        throw erro("dados", "O OpenAlex não entregou todas as obras informadas para o perfil. Repita a consulta.");
      }
      if (token) cursores.add(cursor);
    }
  }

  window.SIADOCE_CONSULTA_OPENALEX = Object.freeze({buscar, obras});
})();
