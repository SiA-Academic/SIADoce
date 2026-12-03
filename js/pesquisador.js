(() => {
  "use strict";

  const porId = id => document.getElementById("pesquisador-" + id);
  const form = porId("form");
  const nome = porId("nome");
  const chave = porId("chave");
  const lista = porId("perfis");
  const status = porId("status");
  const mais = porId("mais");
  const cancelar = porId("cancelar");
  const voltar = porId("voltar");
  const api = window.SIADOCE_CONSULTA_OPENALEX;
  const grafias = window.SIADOCE_NOMES;
  const nomesDoPrograma = (window.SIADOCE_OPENALEX_OBRAS?.docentes || []).map(docente => docente.nome);
  const simulador = window.SIADOCE_ANALISE_INDIVIDUAL;
  const numero = new Intl.NumberFormat("pt-BR");
  let consulta;
  let proximaPagina = null;
  let termo = "";
  let perfilAtivo = "";

  function texto(tag, valor) {
    const el = document.createElement(tag);
    el.textContent = valor;
    return el;
  }

  function link(rotulo, url) {
    const a = texto("a", rotulo);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }

  function interromper() {
    consulta?.abort();
    consulta = null;
    cancelar.hidden = true;
    mais.hidden = !proximaPagina;
  }

  function iniciar(mensagem) {
    interromper();
    consulta = new AbortController();
    cancelar.hidden = false;
    mais.hidden = true;
    status.textContent = mensagem;
    return { signal: consulta.signal, chave: chave.value.trim() };
  }

  function concluir(signal) {
    if (consulta?.signal !== signal) return;
    cancelar.hidden = true;
    mais.hidden = !proximaPagina;
    consulta = null;
  }

  function falha(erro, signal) {
    if (signal.aborted) return;
    status.textContent = erro.message || "A consulta falhou. Tente novamente.";
    if (erro.code === "chave" || erro.code === "cota") porId("acesso").open = true;
  }

  function limparPerfis() {
    proximaPagina = null;
    mais.hidden = true;
    lista.replaceChildren();
    mostrarSugestoes([]);
  }

  function mostrarSugestoes(nomes) {
    porId("sugestoes").hidden = !nomes.length;
    porId("grafias").replaceChildren(...nomes.map(sugestao => {
      const botao = texto("button", sugestao);
      botao.type = "button";
      botao.className = "button quiet";
      botao.addEventListener("click", () => {
        nome.value = sugestao;
        nome.focus();
        buscar(1);
      });
      return botao;
    }));
  }

  async function oferecerGrafias(perfis, opcoes) {
    const nomes = [...perfis.map(perfil => perfil.nome), ...nomesDoPrograma];
    if (nomes.some(candidato => grafias.equivalente(termo, candidato))) return;
    let alternativas = grafias.sugerir(termo, nomes);
    if (!alternativas.length && (termo.match(/\p{L}{2,}/gu) || []).length >= 2) {
      if (!perfis.length) status.textContent = "Procurando grafias próximas…";
      const outrosNomes = await api.nomesParecidos(termo, opcoes);
      if (opcoes.signal.aborted) return;
      alternativas = grafias.sugerir(termo, outrosNomes);
    }
    mostrarSugestoes(alternativas);
    if (alternativas.length) {
      status.textContent = perfis.length ? "Confira as sugestões de grafia ou escolha um perfil."
        : "Nenhum perfil encontrado com essa grafia. Selecione uma sugestão para buscar novamente.";
    } else if (!perfis.length) {
      status.textContent = "Nenhum perfil encontrado. Tente outra grafia do nome.";
    }
  }

  async function analisar(perfil) {
    const opcoes = iniciar("Buscando as obras de " + perfil.nome + " no OpenAlex…");
    try {
      const obras = await api.obras(perfil.id, { ...opcoes, progresso({baixadas, total}) {
        if (!opcoes.signal.aborted) status.textContent = perfil.nome + " · " + numero.format(baixadas)
          + (Number.isInteger(total) ? " de " + numero.format(total) : "") + " obras recebidas.";
      }});
      if (opcoes.signal.aborted) return;
      const anoAtual = new Date().getFullYear();
      const artigos = obras.map(obra => window.SIADOCE_CLASSIFICAR_OBRA(obra))
        .filter(item => Number.isInteger(item?.ano) && item.ano >= 1000 && item.ano <= anoAtual);
      const temJanus = simulador.mostrar(perfil, obras, artigos);
      limparPerfis();
      perfilAtivo = perfil.nome;
      voltar.hidden = false;
      status.textContent = "Análise de " + perfil.nome + " · " + numero.format(obras.length)
        + (obras.length === 1 ? " obra consultada." : " obras consultadas.")
        + (temJanus ? "" : " Para este perfil, aplicam-se apenas os critérios de publicação.");
      const resultado = document.getElementById("sim-titulo-resultados");
      if (!document.getElementById("sim-resultados").hidden) {
        resultado.tabIndex = -1;
        resultado.focus();
      }
    } catch (erro) { falha(erro, opcoes.signal); }
    finally { concluir(opcoes.signal); }
  }

  function linha(perfil) {
    const li = document.createElement("li");
    const ficha = document.createElement("div");
    ficha.append(texto("strong", perfil.nome));
    const resumo = [...perfil.instituicoes, ...perfil.areas.slice(0, 2),
      numero.format(perfil.obras) + (perfil.obras === 1 ? " obra" : " obras")];
    ficha.append(texto("small", resumo.join(" · ")));
    const ids = document.createElement("small");
    ids.append(link(perfil.id, "https://openalex.org/" + perfil.id));
    if (perfil.orcid) ids.append(" · ", texto("span", "ORCID " + perfil.orcid.replace(/^https?:\/\/orcid\.org\//i, "")));
    ficha.append(ids);
    const botao = texto("button", "Analisar");
    botao.type = "button";
    botao.className = "button quiet";
    botao.setAttribute("aria-label", "Analisar " + perfil.nome + " (" + perfil.id + ")");
    botao.addEventListener("click", () => analisar(perfil));
    li.append(ficha, botao);
    return li;
  }

  async function buscar(pagina) {
    if (pagina === 1) {
      limparPerfis();
      termo = nome.value.trim();
    }
    const opcoes = iniciar("Procurando perfis no OpenAlex…");
    try {
      const resultado = await api.buscar(termo, { ...opcoes, pagina });
      if (opcoes.signal.aborted) return;
      lista.append(...resultado.perfis.map(linha));
      proximaPagina = resultado.proximaPagina;
      status.textContent = lista.childElementCount ? "Escolha o perfil para analisar."
        : "Nenhum perfil encontrado. Tente outra grafia do nome.";
      if (pagina === 1) await oferecerGrafias(resultado.perfis, opcoes);
      else if (resultado.perfis.some(perfil => grafias.equivalente(termo, perfil.nome))) mostrarSugestoes([]);
    } catch (erro) {
      if (!opcoes.signal.aborted && pagina === 1 && !lista.childElementCount) {
        mostrarSugestoes(grafias.sugerir(termo, nomesDoPrograma));
      }
      falha(erro, opcoes.signal);
      if (!opcoes.signal.aborted && pagina === 1 && lista.childElementCount) {
        status.textContent = "Você já pode escolher um dos perfis abaixo. Sugestões de grafia indisponíveis. " + status.textContent;
      }
    }
    finally { concluir(opcoes.signal); }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!nome.value.trim()) { nome.focus(); return; }
    buscar(1);
  });
  nome.addEventListener("input", () => {
    interromper();
    limparPerfis();
    status.textContent = perfilAtivo ? "Análise atual de " + perfilAtivo + "." : "";
  });
  mais.addEventListener("click", () => buscar(proximaPagina));
  cancelar.addEventListener("click", () => {
    interromper();
    status.textContent = "Consulta cancelada.";
  });
  voltar.addEventListener("click", () => {
    interromper();
    limparPerfis();
    simulador.voltar();
    perfilAtivo = "";
    nome.value = "";
    voltar.hidden = true;
    status.textContent = "Exibindo os docentes do programa.";
    nome.focus();
  });
})();
