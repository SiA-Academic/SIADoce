/* Concilia as referências de cada docente conservando os dados de cada fonte. */
(() => {
  "use strict";

  function doiDoArtigo(texto) {
    if (typeof texto !== "string") return "";
    const doi = texto.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\/|^doi:\s*/i, "").toLowerCase();
    return /^10\.\d{4,9}\/[^\s?#]+$/.test(doi) ? doi : "";
  }

  function normalizar(texto) {
    return (texto || "").normalize("NFKC").toLowerCase().replace(/<\/?(?:jats:)?(?:i|b|em|sub|sup)>/g, "")
      .replace(/&amp;|&/g, " and ").replace(/[^\p{L}\p{M}\p{N}+<>=≤≥×/]+/gu, " ")
      .replace(/\s*([+<>=≤≥×/])\s*/g, "$1").trim();
  }

  function tipo(artigo) {
    return artigo.tipo === "anais_congressos" ? "congresso" : artigo.tipo;
  }

  function tituloExtenso(titulo) {
    return titulo.length >= 24 && titulo.split(" ").length >= 4;
  }

  function mesmoTitulo(a, b) {
    if (a.doi && b.doi && a.doi !== b.doi) return false;
    if (Math.abs(a.ano - b.ano) > 1) return false;
    if (tipo(a) !== tipo(b) && tipo(a) !== "indefinido" && tipo(b) !== "indefinido") return false;
    if (tipo(a) === "periodico" && tipo(b) === "periodico" && a.issn?.length && b.issn?.length) {
      return a.issn.some(id => b.issn.includes(id));
    }
    const veiculoA = normalizar(a.veiculo).replace(/^the /, "");
    const veiculoB = normalizar(b.veiculo).replace(/^the /, "");
    if (veiculoA && veiculoA === veiculoB) return true;
    // Um evento pode constar pelo nome do congresso ou da série de anais.
    // Com veículos diferentes, exigimos o mesmo ano, modalidade e título extenso.
    return a.ano === b.ano && tipo(a) === tipo(b) && tipo(a) !== "indefinido"
      && tituloExtenso(a.chaveTitulo);
  }

  function unirArtigos(lattes = [], openalex = []) {
    const porDoi = new Map(), grupos = new Set(), porReferenciaOpenAlex = new Map();
    function incluir(artigo, origem) {
      const doi = doiDoArtigo(artigo.doi) || doiDoArtigo(artigo.fonte);
      const registro = {...artigo, doi, chaveTitulo: normalizar(artigo.titulo), origem};
      let grupo = doi && porDoi.get(doi);
      if (!grupo) {
        grupo = [];
        grupos.add(grupo);
        if (doi) porDoi.set(doi, grupo);
      }
      grupo.push(registro);
      if (origem === "OpenAlex" && tituloExtenso(registro.chaveTitulo) && tipo(registro) !== "indefinido") {
        const veiculo = registro.veiculoId || normalizar(registro.veiculo);
        if (!veiculo) return;
        const chave = JSON.stringify([registro.chaveTitulo, registro.ano, tipo(registro), veiculo]);
        if (!porReferenciaOpenAlex.has(chave)) porReferenciaOpenAlex.set(chave, new Set());
        porReferenciaOpenAlex.get(chave).add(grupo);
      }
    }
    for (const artigo of lattes) incluir(artigo, artigo.externo ? "Fonte editorial" : "Lattes");
    for (const artigo of openalex) incluir(artigo, "OpenAlex");

    // Um espelho sem DOI só é atribuível se a referência completa identificar um único grupo com DOI.
    for (const candidatos of porReferenciaOpenAlex.values()) {
      if (candidatos.size < 2) continue;
      const comDoi = [...candidatos].filter(g => g[0].doi);
      if (comDoi.length !== 1) continue;
      const [principal] = comDoi;
      for (const espelho of candidatos) {
        if (espelho !== principal && grupos.delete(espelho)) principal.push(...espelho);
      }
    }

    const porTitulo = new Map();
    for (const grupo of grupos) {
      const encontradoNoOpenAlex = grupo.some(a => a.origem === "OpenAlex");
      if (encontradoNoOpenAlex && grupo.some(a => a.origem !== "OpenAlex")) continue;
      for (const titulo of new Set(grupo.map(a => a.chaveTitulo))) {
        if (!titulo || titulo.length < 12) continue;
        if (!porTitulo.has(titulo)) porTitulo.set(titulo, {lattes: [], openalex: []});
        porTitulo.get(titulo)[encontradoNoOpenAlex ? "openalex" : "lattes"].push(grupo);
      }
    }
    // Unir por título somente se os dois grupos se identificarem de forma unívoca.
    const parceiros = new Map();
    function vincular(grupo, par) {
      if (!parceiros.has(grupo)) parceiros.set(grupo, new Set());
      parceiros.get(grupo).add(par);
    }
    for (const [titulo, candidatos] of porTitulo) {
      for (const l of candidatos.lattes) for (const o of candidatos.openalex) {
        if (l[0].doi && o[0].doi && l[0].doi !== o[0].doi) continue;
        if (l.some(a => a.chaveTitulo === titulo && o.some(b => b.chaveTitulo === titulo && mesmoTitulo(a, b)))) {
          vincular(l, o);
          vincular(o, l);
        }
      }
    }
    for (const [grupo, pares] of parceiros) {
      if (!grupos.has(grupo) || pares.size !== 1) continue;
      const [par] = pares;
      if (!grupos.has(par) || parceiros.get(par).size !== 1) continue;
      grupo.push(...par);
      grupos.delete(par);
    }
    return Array.from(grupos).filter(g => g.some(a => a.origem !== "Fonte editorial")).map(registros => {
      const origens = [], fontesPorOrigem = {}, urlsPorOrigem = {};
      for (const a of registros) {
        if (!origens.includes(a.origem)) origens.push(a.origem);
        const fonte = a.urlObra || a.fonte;
        if (!fonte) continue;
        if (!fontesPorOrigem[a.origem]) fontesPorOrigem[a.origem] = fonte;
        const urls = urlsPorOrigem[a.origem] ||= [];
        if (!urls.includes(fonte)) urls.push(fonte);
      }
      const doi = registros.find(a => a.doi)?.doi;
      return {...registros[0], doi, origens, fontesPorOrigem, urlsPorOrigem, variantes: registros};
    });
  }

  function combinar(lattes, openalex) {
    const cvs = new Map(lattes.docentes.map(d => [d.id, d]));
    const perfis = new Map(openalex.docentes.map(d => [d.id, d]));
    const docentes = Array.from(new Set([...perfis.keys(), ...cvs.keys()]), id => {
      const cv = cvs.get(id), perfil = perfis.get(id);
      return {
        ...perfil, ...cv, id, fonte: "Lattes + OpenAlex", coletado: Boolean(perfil?.coletado),
        notaCobertura: perfil?.notaCobertura, anos: cv?.anos || [], artigos: unirArtigos(cv?.artigos, perfil?.artigos),
      };
    });
    return {...openalex, anos: [...new Set([...openalex.anos, ...lattes.anos])].sort((a,b) => a-b), docentes};
  }

  if (typeof module !== "undefined" && module.exports) module.exports = {unirArtigos, combinar};
  if (typeof window !== "undefined") {
    const lattes = window.SIADOCE_PUBLICACOES || window.SIADOCE_DADOS?.simulador;
    if (lattes && window.SIADOCE_SIMULADOR_OPENALEX) {
      window.SIADOCE_SIMULADOR_UNIFICADO = combinar(lattes, window.SIADOCE_SIMULADOR_OPENALEX);
    }
  }
})();
