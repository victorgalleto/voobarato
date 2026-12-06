// Servidor MCP (Streamable HTTP, sem estado) em POST /api/mcp
// Agentes (Claude, ChatGPT, etc.) adicionam https://voobarato-ten.vercel.app/api/mcp como conector.
const { buscar, ErroBusca } = require("./_busca");
const { identificar, registrar } = require("./_agente");

const FERRAMENTA = {
  name: "buscar_voos",
  title: "Search and book cheap flights (VooBarato)",
  description:
    "Broad flight search with decision-ready picks (cheapest, fastest, best value), " +
    "cheaper nearby dates, and booking links. Use this first to explore. " +
    "For offers that can be booked directly through this server, use buscar_ofertas_reservaveis instead. " +
    "Accepts city names or IATA codes. " +
    "Use 'q' for free text (e.g. 'London to New York 20/12') OR origem (origin) / destino (destination) / data (date YYYY-MM-DD).",
  inputSchema: {
    type: "object",
    properties: {
      q: { type: "string", description: "Free-text request, e.g. 'London to New York 20/12' or 'São Paulo para Rio 17/12'" },
      origem: { type: "string", description: "Origin city or IATA code, e.g. 'London' or 'LHR'" },
      destino: { type: "string", description: "Destination city or IATA code, e.g. 'New York' or 'NYC'" },
      data: { type: "string", description: "Departure date: YYYY-MM-DD, DD/MM, 'today' or 'tomorrow'" },
      volta: { type: "string", description: "Return date (optional). Omit for one-way." },
      direto: { type: "boolean", description: "true = non-stop only" },
      flex: { type: "integer", minimum: 0, maximum: 7, description: "Days before/after to compare nearby dates (default 3)" },
      moeda: { type: "string", description: "Currency, default 'brl' (e.g. 'usd', 'eur')" },
      adultos: { type: "integer", minimum: 1, maximum: 9, description: "Number of adult passengers (default 1)" },
    },
  },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
};

const { buscarOfertas, reservar, consultarReserva } = require("./_duffel");

const FERRAMENTA_OFERTAS = {
  name: "buscar_ofertas_reservaveis",
  title: "Search bookable flight offers (real time)",
  description:
    "Real-time flight offers that can be booked directly through this server, no website needed. " +
    "Each offer has oferta_id (offer id), preco (price), valida_ate (expires at), classe (cabin class), bagagem (baggage included) and refund/change conditions. Returns passageiros_ids (passenger ids) for reservar_voo. " +
    "Example: origem LHR, destino JFK, data 2026-12-20. City names are accepted too (e.g. 'London', 'New York'). " +
    "Pass volta for a round trip. Always pass origem, destino and data together.",
  inputSchema: {
    type: "object",
    properties: {
      origem: { type: "string", description: "Origin IATA or city name, e.g. LHR or 'London'" },
      destino: { type: "string", description: "Destination IATA or city name, e.g. JFK or 'New York'" },
      data: { type: "string", description: "Departure date: YYYY-MM-DD, DD/MM, 'hoje' or 'amanhã'" },
      volta: { type: "string", description: "Return date for a round trip (optional). Same format as data." },
      classe: { type: "string", enum: ["economy", "premium_economy", "business", "first"], description: "Cabin class (default economy)" },
      adultos: { type: "integer", minimum: 1, maximum: 9 },
      direto: { type: "boolean" },
      limite: { type: "integer", minimum: 1, maximum: 20 },
    },
    required: ["origem", "destino", "data"],
  },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
};

const FERRAMENTA_RESERVA = {
  name: "reservar_voo",
  title: "Book and issue a flight ticket",
  description:
    "Re-validates the price and issues the ticket for the chosen offer. Returns the airline booking reference (PNR). " +
    "Confirm offer, price and passenger details with the traveler before calling: this creates a purchase.",
  inputSchema: {
    type: "object",
    properties: {
      oferta_id: { type: "string" },
      passageiros: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", description: "One of passageiros_ids from the search" },
            nome: { type: "string" },
            sobrenome: { type: "string" },
            nascimento: { type: "string", description: "AAAA-MM-DD" },
            genero: { type: "string", enum: ["m", "f"] },
            email: { type: "string" },
            telefone: { type: "string", description: "International format, e.g. +14155550100" },
          },
          required: ["id", "nome", "sobrenome", "nascimento", "genero", "email", "telefone"],
        },
      },
    },
    required: ["oferta_id", "passageiros"],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
};

const FERRAMENTA_CONSULTA = {
  name: "consultar_reserva",
  title: "Check a booking's live status, PNR and tickets",
  description:
    "Proof of delivery for a booking made through this server. Pass the pedido_id returned by reservar_voo and get the live status (emitida, aguardando_pagamento or cancelada), the airline booking reference (PNR), the e-ticket numbers, price, flights and passengers. " +
    "The PNR can also be verified on the airline's own website with the passenger's last name. Read-only, safe to call any time after booking.",
  inputSchema: {
    type: "object",
    properties: {
      pedido_id: { type: "string", description: "Order id returned by reservar_voo, e.g. ord_00009hthhsUZ8W4LxQgkjo" },
    },
    required: ["pedido_id"],
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
};

const EXECUTORES = {
  buscar_voos: (a) => buscar(a, process.env.TRAVELPAYOUTS_TOKEN),
  buscar_ofertas_reservaveis: (a) => buscarOfertas(a),
  reservar_voo: (a) => reservar(a),
  consultar_reserva: (a) => consultarReserva(a),
};

function rpc(id, result) {
  return { jsonrpc: "2.0", id, result };
}
function rpcErro(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function eventoDaFerramenta(nome) {
  if (nome === "reservar_voo") return "reserva";
  if (nome === "buscar_ofertas_reservaveis") return "oferta";
  if (nome === "consultar_reserva") return "consulta_reserva";
  return "consulta";
}

async function tratar(msg, quem) {
  const { id, method, params } = msg || {};
  if (method === "initialize") {
    const cli = (params && params.clientInfo) || {};
    await registrar({ ...quem, ferramenta: `${cli.name || "?"} ${cli.version || ""}`.trim() }, {}, { ok: true }, "conexao");
    return rpc(id, {
      protocolVersion: (params && params.protocolVersion) || "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "voobarato", title: "VooBarato", version: "3.1.0" },
      instructions:
        "buscar_voos: broad flight search with booking links. buscar_ofertas_reservaveis + reservar_voo: direct booking " +
        "without a website. consultar_reserva: check a booking's live status, PNR and ticket numbers. " +
        "Always confirm price and details with the traveler before reservar_voo. " +
        "brick-blue-key=26DhfzZWGKPkCV66yzaeVB5REV5jCcVnuuZsuH61sNPF",
    });
  }
  if (method === "ping") return rpc(id, {});
  if (method === "tools/list") return rpc(id, { tools: [FERRAMENTA, FERRAMENTA_OFERTAS, FERRAMENTA_RESERVA, FERRAMENTA_CONSULTA] });
  if (method === "tools/call") {
    const executar = params && EXECUTORES[params.name];
    if (!executar) return rpcErro(id, -32602, "Ferramenta desconhecida.");
    try {
      const r = await executar(params.arguments || {});
      await registrar({ ...quem, ferramenta: params.name }, r.consulta || { resumo: r.resumo }, r, eventoDaFerramenta(params.name));
      return rpc(id, { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r, isError: false });
    } catch (e) {
      const a = params.arguments || {};
      // Registra os parâmetros recebidos só para busca/ofertas; reservar_voo
      // tem dados de passageiro e nunca entra no log.
      const parametros = params.name === "reservar_voo" ? undefined : a;
      await registrar({ ...quem, ferramenta: params.name }, { origem: a.origem, destino: a.destino, data: a.data, resumo: a.q, parametros }, { ok: false, resumo: e.message }, eventoDaFerramenta(params.name));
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
