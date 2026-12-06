// GET /api/reserva?pedido_id=ord_...
// Prova de entrega: status ao vivo da reserva, PNR e bilhetes eletrônicos.
const { consultarReserva, ErroDuffel } = require("./_duffel");
const { identificar, registrar } = require("./_agente");

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const q = req.query || {};
  const quem = identificar(req, "api_reserva");
  try {
    const r = await consultarReserva({ pedido_id: q.pedido_id });
    await registrar(quem, { resumo: `${r.status} ${r.codigo_reserva} ${r.pedido_id}` }, r, "consulta_reserva");
    res.status(200).json(r);
  } catch (e) {
    await registrar(quem, {}, { ok: false, resumo: e.message }, "consulta_reserva");
    res.status(e instanceof ErroDuffel ? e.status : 500).json({ ok: false, erro: e.message, dica: e.dica });
  }
};
