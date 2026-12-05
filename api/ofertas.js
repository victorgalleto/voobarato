// GET /api/ofertas?origem=LHR&destino=JFK&data=2026-12-20[&volta=2026-12-27][&classe=business][&adultos=1][&direto=1]
// Ofertas reserváveis em tempo real (Duffel), com validade e IDs para reservar.
const { buscarOfertas, ErroDuffel } = require("./_duffel");
const { identificar, registrar } = require("./_agente");

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const q = req.query || {};
  const quem = identificar(req, "api_ofertas");
  try {
    const r = await buscarOfertas({ origem: q.origem, destino: q.destino, data: q.data, volta: q.volta, classe: q.classe, adultos: q.adultos, direto: q.direto === "1", limite: q.limite });
    await registrar(quem, { origem: q.origem, destino: q.destino, data: q.data }, r, "oferta");
    res.status(200).json(r);
  } catch (e) {
    await registrar(quem, { origem: q.origem, destino: q.destino, data: q.data, parametros: q }, { ok: false, resumo: e.message }, "oferta");
    res.status(e instanceof ErroDuffel ? e.status : 500).json({ ok: false, erro: e.message, dica: e.dica });
  }
};
