/* Sugestões de grafia entre nomes disponíveis, sem inferir identidade de autor. */
(() => {
  "use strict";
  const particulas = new Set(["da", "das", "de", "del", "do", "dos", "e", "la", "van", "von"]);
  const normalizar = nome => String(nome || "").normalize("NFKD").toLowerCase()
    .replace(/\p{M}/gu, "").replace(/['’]/g, "").replace(/[^\p{L}]+/gu, " ").trim();
  const palavras = nome => nome.split(" ").filter(p => p && !particulas.has(p));
  function equivalente(a, b) {
    const chave = normalizar(a);
    return Boolean(chave) && chave === normalizar(b);
  }

  // Distância de edição com transposição de letras vizinhas.
  function distancia(a, b) {
    if (a === b) return 0;
    const menor = Math.min(a.length, b.length);
    const limite = menor >= 7 ? 2 : 1;
    if (menor < 4 || Math.abs(a.length - b.length) > limite) return Infinity;
    let anterior = Array.from({length: b.length + 1}, (_, i) => i);
    let penultima;
    for (let i = 1; i <= a.length; i++) {
      const linha = [i];
      for (let j = 1; j <= b.length; j++) {
        linha[j] = Math.min(anterior[j] + 1, linha[j - 1] + 1, anterior[j - 1] + Number(a[i - 1] !== b[j - 1]));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          linha[j] = Math.min(linha[j], penultima[j - 2] + 1);
        }
      }
      penultima = anterior;
      anterior = linha;
    }
    return anterior[b.length] <= limite ? anterior[b.length] : Infinity;
  }

  function custo(consulta, candidato) {
    const [curto, longo] = consulta.length <= candidato.length ? [consulta, candidato] : [candidato, consulta];
    if (curto.length < 2 || [curto[0], longo[0], curto.at(-1), longo.at(-1)].some(p => p.length < 2)) return Infinity;
    const primeiro = distancia(curto[0], longo[0]);
    const ultimo = distancia(curto.at(-1), longo.at(-1));
    if (primeiro + ultimo > 2 || (primeiro && ultimo && curto.length === 2)) return Infinity;

    // Alinha os nomes do meio em ordem. Um nome omitido é aceitável;
    // duas pessoas com prenomes intermediários conflitantes não são equivalentes.
    const meio = curto.slice(1, -1);
    const custos = [0, ...meio.map(() => Infinity)];
    for (const termo of longo.slice(1, -1)) {
      for (let i = meio.length; i > 0; i--) {
        const outro = meio[i - 1];
        const inicial = (termo.length === 1 || outro.length === 1) && termo[0] === outro[0];
        custos[i] = Math.min(custos[i], custos[i - 1] + (inicial ? 0.5 : distancia(outro, termo)));
      }
    }
    const edicoes = primeiro + ultimo + custos.at(-1);
    return edicoes <= 2 ? 4 * edicoes + longo.length - curto.length : Infinity;
  }

  function sugerir(termo, nomes) {
    const chave = normalizar(termo);
    const consulta = palavras(chave);
    if (consulta.length < 2) return [];
    const vistos = new Set(), opcoes = [];
    for (const nome of nomes) {
      if (typeof nome !== "string") continue;
      const forma = normalizar(nome);
      if (forma === chave) return [];
      if (!forma || vistos.has(forma)) continue;
      vistos.add(forma);
      const pontos = custo(consulta, palavras(forma));
      if (Number.isFinite(pontos)) opcoes.push({nome: nome.trim(), pontos});
    }
    return opcoes.sort((a, b) => a.pontos - b.pontos || a.nome.localeCompare(b.nome, "pt-BR"))
      .slice(0, 3).map(opcao => opcao.nome);
  }

  window.SIADOCE_NOMES = {equivalente, sugerir};
})();
