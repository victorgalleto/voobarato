// GET /api/clique?url=<link do vendedor>&origem=GRU&destino=GIG&data=2026-12-05
// Registra o clique (evento "clique") no Supabase e redireciona para o vendedor.
// O link de compra das buscas passa por aqui, então dá para medir o funil
// busca -> clique. Só redireciona para o vendedor afiliado (Aviasales).
const { identificar, registrar } = require("./_agente");

const HOSTS_PERMITIDOS = ["aviasales.com", "www.aviasales.com"];

module.exports = async (req, res) => {
  const q = req.query || {};
  const url = String(q.url || "");
  let destino;
  try {
    destino = new URL(url);
  } catch {
    res.status(400).json({ ok: false, erro: "url inválida." });
    return;
  }
  if (destino.protocol !== "https:" || !HOSTS_PERMITIDOS.includes(destino.hostname)) {
    res.status(400).json({ ok: false, erro: "destino não permitido." });
    return;
  }
  const quem = identificar(req, "api_clique");
  await registrar(
    quem,
    { origem: q.origem, destino: q.destino, data: q.data },
    { ok: true, resumo: `clique → ${destino.hostname}${destino.pathname}` },
    "clique"
  );
  res.setHeader("Cache-Control", "no-store");
  res.writeHead(302, { Location: url });
  res.end();
};
