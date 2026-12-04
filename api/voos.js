// GET /api/voos?q=São Paulo para Rio 17/12
// GET /api/voos?origem=GRU&destino=RIO&data=2026-12-17[&volta=..][&direto=1][&flex=3][&moeda=brl]
const { buscar, ErroBusca } = require("./_busca");
const { identificar, registrar } = require("./_agente");

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const q = req.query || {};
  const quem = identificar(req, "api");
  try {
    const resultado = await buscar(
      {
        q: q.q,
        origem: q.origem || q.origin,
        destino: q.destino || q.destination,
        data: q.data || q.date || q.departure_at,
        volta: q.volta || q.return_at,
        direto: q.direto || q.direct,
        moeda: q.moeda || q.currency,
        flex: q.flex,
        adultos: q.adultos || q.adults,
      },
      process.env.TRAVELPAYOUTS_TOKEN
    );
    await registrar(quem, resultado.consulta, resultado);
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
    res.setHeader("Vary", "Signature-Agent");
    res.status(200).json({ ...resultado, voce: { tipo: quem.tipo, agente: quem.agente, web_bot_auth: !!quem.web_bot_auth } });
  } catch (e) {
    await registrar(quem, { origem: q.origem, destino: q.destino, data: q.data, resumo: q.q, parametros: q }, { ok: false, resumo: e.message });
    const status = e instanceof ErroBusca ? e.status : 500;
    res.status(status).json({ ok: false, erro: e.message, dica: e.dica });
  }
};
