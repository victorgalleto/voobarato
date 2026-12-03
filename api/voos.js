// VooBarato API para agentes/robôs.
// GET /api/voos?origem=GRU&destino=RIO&data=2026-12-17[&volta=2026-12-20][&direto=1][&limite=30][&moeda=brl]
// Retorna voos ordenados do mais barato para o mais caro, com link de compra já com o marker de afiliado.

const MARKER = "815994";
const API = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates";

const IATA = /^[A-Z]{3}$/;
const DATA = /^\d{4}-\d{2}(-\d{2})?$/;

function erro(res, status, mensagem, dica) {
  res.status(status).json({ ok: false, erro: mensagem, dica });
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  const token = process.env.TRAVELPAYOUTS_TOKEN;
  if (!token) return erro(res, 500, "Servidor sem token configurado.");

  const q = req.query || {};
  const origem = String(q.origem || q.origin || "").toUpperCase();
  const destino = String(q.destino || q.destination || "").toUpperCase();
  const data = String(q.data || q.departure_at || "");
  const volta = q.volta || q.return_at ? String(q.volta || q.return_at) : "";
  const direto = ["1", "true", "sim"].includes(String(q.direto || q.direct || "").toLowerCase());
  const moeda = String(q.moeda || q.currency || "brl").toLowerCase();
  const limite = Math.min(Math.max(parseInt(q.limite || q.limit || "30", 10) || 30, 1), 1000);

  if (!IATA.test(origem) || !IATA.test(destino))
    return erro(res, 400, "origem e destino devem ser códigos IATA de 3 letras.", "Ex.: origem=GRU&destino=RIO (cidade ou aeroporto).");
  if (!DATA.test(data))
    return erro(res, 400, "data inválida.", "Use AAAA-MM-DD (dia exato) ou AAAA-MM (mês inteiro).");
  if (volta && !DATA.test(volta))
    return erro(res, 400, "volta inválida.", "Use AAAA-MM-DD ou AAAA-MM.");

  const params = new URLSearchParams({
    origin: origem,
    destination: destino,
    departure_at: data,
    currency: moeda,
    sorting: "price",
    direct: String(direto),
    one_way: String(!volta),
    limit: String(limite),
    page: "1",
    market: "br",
    token,
  });
  if (volta) params.set("return_at", volta);

  let corpo;
  try {
    const r = await fetch(`${API}?${params}`, { headers: { "Accept-Encoding": "gzip" } });
    corpo = await r.json();
    if (!r.ok || corpo.success === false)
      return erro(res, 502, "Fonte de preços indisponível.", corpo && corpo.error);
  } catch (e) {
    return erro(res, 502, "Falha ao consultar a fonte de preços.");
  }

  const voos = (corpo.data || [])
    .map((v) => ({
      preco: v.price,
      moeda: moeda.toUpperCase(),
      companhia: v.airline,
      numero_voo: v.flight_number,
      origem: v.origin_airport || v.origin,
      destino: v.destination_airport || v.destination,
      partida: v.departure_at,
      volta: v.return_at || null,
      escalas: v.transfers,
      escalas_volta: v.return_transfers ?? null,
      duracao_min: v.duration_to ?? v.duration ?? null,
      duracao_volta_min: v.duration_back ?? null,
      link_compra: v.link
        ? `https://www.aviasales.com${v.link}${v.link.includes("?") ? "&" : "?"}marker=${MARKER}&currency=${moeda}&locale=pt_br`
        : null,
    }))
    .sort((a, b) => a.preco - b.preco);

  // Cache na borda do Vercel: 10 min fresco, até 1 h servindo enquanto revalida.
  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");

  res.status(200).json({
    ok: true,
    consulta: { origem, destino, data, volta: volta || null, direto, moeda: moeda.toUpperCase() },
    total: voos.length,
    mais_barato: voos[0] || null,
    voos,
    aviso: "Preços vêm do cache de buscas recentes do Aviasales e podem mudar. Confirme no link_compra.",
  });
};
