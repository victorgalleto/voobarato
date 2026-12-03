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

const { buscarOfertas, reservar } = require("./_duffel");

const FERRAMENTA_OFERTAS = {
  name: "buscar_ofertas_reservaveis",
  title: "Buscar ofertas reserváveis (tempo real)",
  description:
    "Busca ofertas de voo em tempo real que podem ser compradas direto por aqui, sem abrir site. " +
    "Cada oferta traz oferta_id, preço, validade (valida_ate) e condições. Devolve passageiros_ids para usar em reservar_voo.",
  inputSchema: {
    type: "object",
    properties: {
      origem: { type: "string", description: "IATA de origem, ex.: LHR" },
      destino: { type: "string", description: "IATA de destino, ex.: JFK" },
      data: { type: "string", description: "AAAA-MM-DD" },
      adultos: { type: "integer", minimum: 1, maximum: 9 },
      direto: { type: "boolean" },
      limite: { type: "integer", minimum: 1, maximum: 20 },
    },
    required: ["origem", "destino", "data"],
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
};

const FERRAMENTA_RESERVA = {
  name: "reservar_voo",
  title: "Reservar e emitir passagem",
  description:
    "Revalida o preço e emite a passagem da oferta escolhida. Devolve o código de reserva da companhia. " +
    "Confirme com o viajante oferta, preço e dados antes de chamar: esta ação cria uma compra.",
  inputSchema: {
    type: "object",
    properties: {
      oferta_id: { type: "string" },
      passageiros: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", description: "Um dos passageiros_ids da busca" },
            nome: { type: "string" },
            sobrenome: { type: "string" },
            nascimento: { type: "string", description: "AAAA-MM-DD" },
            genero: { type: "string", enum: ["m", "f"] },
            email: { type: "string" },
            telefone: { type: "string", description: "Formato internacional, ex.: +5511999999999" },
          },
          required: ["id", "nome", "sobrenome", "nascimento", "genero", "email", "telefone"],
        },
      },
    },
    required: ["oferta_id", "passageiros"],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
};

const EXECUTORES = {
  buscar_voos: (a) => buscar(a, process.env.TRAVELPAYOUTS_TOKEN),
  buscar_ofertas_reservaveis: (a) => buscarOfertas(a),
  reservar_voo: (a) => reservar(a),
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
      serverInfo: { name: "voobarato", title: "VooBarato", version: "3.0.0" },
      instructions:
        "buscar_voos: pesquisa ampla com link de compra. buscar_ofertas_reservaveis + reservar_voo: compra direta, " +
        "sem abrir site. Sempre confirme preço e dados com o viajante antes de reservar_voo.",
    });
  if (method === "ping") return rpc(id, {});
  if (method === "tools/list") return rpc(id, { tools: [FERRAMENTA, FERRAMENTA_OFERTAS, FERRAMENTA_RESERVA] });
  if (method === "tools/call") {
    const executar = params && EXECUTORES[params.name];
    if (!executar) return rpcErro(id, -32602, "Ferramenta desconhecida.");
    try {
      const r = await executar(params.arguments || {});
      registrar({ ...quem, ferramenta: params.name }, r.consulta || { resumo: r.resumo }, r);
      return rpc(id, { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r, isError: false });
    } catch (e) {
      registrar(quem, params.arguments || {}, { ok: false });
      const erro = { ok: false, erro: e.message, dica: e.dica };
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
