// POST /api/reservar
// { "oferta_id": "off_...", "passageiros": [ { "id": "pas_...", "nome": "Ana", "sobrenome": "Silva",
//   "nascimento": "1990-05-10", "genero": "f", "email": "ana@exemplo.com", "telefone": "+5511999999999" } ] }
const { reservar, ErroDuffel } = require("./_duffel");
const { identificar, registrar } = require("./_agente");

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, erro: "Use POST." });
  const quem = identificar(req, "api_reserva");
  let corpo = req.body;
  if (typeof corpo === "string") { try { corpo = JSON.parse(corpo); } catch { corpo = {}; } }
  try {
    const r = await reservar(corpo || {});
    await registrar(quem, { resumo: `${r.modo} ${r.codigo_reserva} ${r.moeda} ${r.preco}` }, r, "reserva");
    res.status(200).json(r);
  } catch (e) {
    await registrar(quem, {}, { ok: false, resumo: e.message }, "reserva");
    res.status(e instanceof ErroDuffel ? e.status : 500).json({ ok: false, erro: e.message, dica: e.dica });
  }
};
