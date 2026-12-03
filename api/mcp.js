// Servidor MCP (Streamable HTTP, sem estado) em POST /api/mcp
// Agentes (Claude, ChatGPT, etc.) adicionam https://voobarato-ten.vercel.app/api/mcp como conector.
const { buscar, ErroBusca } = require("./_busca");
const { identificar, registrar } = require("./_agente");

const FERRAMENTA = {
  name: "buscar_voos",
  title: "Buscar passagens aéreas",
  description:
    "Busca passagens aéreas e devolve já decidido: mais barato, mais rápido e melhor custo-benefício na data pedida, " +
    "as datas próximas mais baratas e o link de compra de cada opção. Aceita nome de cidade ou código IATA. " +
    "Use 'q' com texto livre (ex.: 'São Paulo para Rio 17/12') OU origem/destino/data.",
  inputSchema: {
    type: "object",
    properties: {
      q: { type: "string", description: "Pedido em texto livre, ex.: 'São Paulo para Rio 17/12'" },
      origem: { type: "string", description: "Cidade ou IATA de origem, ex.: 'São Paulo' ou 'GRU'" },
      destino: { type: "string", description: "Cidade ou IATA de destino, ex.: 'Rio de Janeiro' ou 'RIO'" },
      data: { type: "string", description: "Data de ida: AAAA-MM-DD, DD/MM, 'hoje' ou 'amanhã'" },
      volta: { type: "string", description: "Data de volta (opcional). Omitir para só ida." },
      direto: { type: "boolean", description: "true = só voos sem escala" },
      flex: { type: "integer", minimum: 0, maximum: 7, description: "Dias de flexibilidade para comparar datas próximas (padrão 3)" },
      moeda: { type: "string", description: "Moeda, padrão 'brl'" },
    },
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
};

function rpc(id, result) {
  return { jsonrpc: "2.0", id, result };
}
function rpcErro(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

async function tratar(msg, quem) {
  const { id, method, params } = msg || {};
  if (method === "initialize")
    return rpc(id, {
      protocolVersion: (params && params.protocolVersion) || "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "voobarato", title: "VooBarato", version: "2.0.0" },
      instructions: "Use buscar_voos para achar passagens. A resposta já traz a recomendação e o link de compra.",
    });
  if (method === "ping") return rpc(id, {});
  if (method === "tools/list") return rpc(id, { tools: [FERRAMENTA] });
  if (method === "tools/call") {
    if (!params || params.name !== "buscar_voos") return rpcErro(id, -32602, "Ferramenta desconhecida.");
    try {
      const r = await buscar(params.arguments || {}, process.env.TRAVELPAYOUTS_TOKEN);
      registrar(quem, r.consulta, r);
      return rpc(id, { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r, isError: false });
    } catch (e) {
      registrar(quem, params.arguments || {}, { ok: false });
      const erro ={ ok: false, erro: e.message, dica: e instanceof ErroBusca ? e.dica : undefined };
      return rpc(id, { content: [{ type: "text", text: JSON.stringify(erro) }], isError: true });
    }
  }
  if (typeof method === "string" && method.startsWith("notifications/")) return null;
  return rpcErro(id, -32601, `Método não suportado: ${method}`);
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "content-type, mcp-protocol-version, mcp-session-id, authorization");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET")
    return res.status(405).setHeader("Allow", "POST").json({ info: "Servidor MCP do VooBarato. Use POST com JSON-RPC.", ferramenta: FERRAMENTA.name });
  if (req.method !== "POST") return res.status(405).end();

  let corpo = req.body;
  if (typeof corpo === "string") {
    try { corpo = JSON.parse(corpo); } catch { return res.status(400).json(rpcErro(null, -32700, "JSON inválido.")); }
  }

  const quem = identificar(req, "mcp");
  if (Array.isArray(corpo)) {
    const respostas = (await Promise.all(corpo.map((m) => tratar(m, quem)))).filter(Boolean);
    return respostas.length ? res.status(200).json(respostas) : res.status(202).end();
  }
  const resposta = await tratar(corpo, quem);
  if (!resposta) return res.status(202).end();
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(200).json(resposta);
};
