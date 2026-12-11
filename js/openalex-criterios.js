/* Adapta registros únicos de obras ao motor usado pelos dois simuladores. */
(() => {
  "use strict";
  const base = window.SIADOCE_OPENALEX_OBRAS;
  if (!Array.isArray(base?.obras) || !Array.isArray(base.docentes)) return;
  const coleta = String(base.atualizado_em || window.SIADOCE_OPENALEX?.atualizado_em || "");
  const anoColeta = Number(coleta.slice(0, 4));
  if (!Number.isInteger(anoColeta) || anoColeta < 1900) return;
  const fimAnosCompletos = anoColeta - 1;
  const referencia = (base.anosReferencia || []).filter(ano => Number.isInteger(ano) && ano <= anoColeta);
  const anosPadrao = referencia.length ? referencia : [fimAnosCompletos - 3, anoColeta];
  let inicio = anosPadrao[0];
  const pessoas = new Map(base.docentes.map(d => {
    const notas = [d.nota_cobertura];
    if (!d.coletado) notas.push("Coleta de obras indisponível para este docente.");
    else if (d.estado === "desatualizado") notas.push("A consulta utiliza a última coleta disponível do docente.");
    return [d.id, {
      id: d.id, nome: d.nome, categoria: d.categoria, grupoAnalise: d.grupoAnalise,
      janus: d.janus, fonte: "OpenAlex", coletado: d.coletado, notaCobertura: notas.filter(Boolean).join(" "),
      perfilOpenAlex: /^A\d+$/.test(d.openalex_id) ? "https://openalex.org/" + d.openalex_id : null,
      anos: [], artigos: []
    }];
  }));
  for (const obra of base.obras) {
    const c = obra.classificacao;
    if (!Number.isInteger(obra.ano) || obra.ano > anoColeta || obra.ano < 1000) continue;
    inicio = Math.min(inicio, obra.ano);
    if (!c) continue;
    const foraEscopo = c.status === "fora_escopo";
    if (foraEscopo && !["article", "conference-paper", "review", "software-paper", "data-paper"].includes(obra.tipo)) continue;
    const registro = {
      titulo: obra.titulo, ano: obra.ano, tipo: c.tipo || "indefinido", faixa: c.faixa,
      veiculo: obra.veiculo, fonte: c.fonte || (/^W\d+$/.test(obra.id) ? "https://openalex.org/" + obra.id : null),
      doi: obra.doi, urlObra: obra.url, veiculoId: obra.veiculo_id,
      issn: [...new Set([...(obra.issn || []), obra.issn_l].filter(Boolean))], retratada: Boolean(obra.retratada),
      motivo: c.motivo, foraEscopo, pendente: !foraEscopo && c.status !== "confirmado"
    };
    for (const id of obra.docentes) pessoas.get(id)?.artigos.push(registro);
  }
  const anos = Array.from({ length: anoColeta - inicio + 1 }, (_, i) => inicio + i);
  window.SIADOCE_SIMULADOR_OPENALEX = {
    anos, anosPadrao, fimAnosCompletos, docentes: [...pessoas.values()], periodoJanus: base.periodoJanus,
    gruposCredenciamento: base.gruposCredenciamento
  };
})();
