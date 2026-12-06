// Integração com a Duffel: ofertas reserváveis e emissão de passagem.
// Segurança: só funciona com token de TESTE, a menos que PERMITIR_VENDA_REAL=1 esteja configurado.

const BASE = "https://api.duffel.com";
const { normalizarData } = require("./_data");
const { resolverAeroporto } = require("./_lugares");

class ErroDuffel extends Error {
  constructor(status, mensagem, dica) {
    super(mensagem);
    this.status = status;
    this.dica = dica;
  }
}

function token() {
  const t = process.env.DUFFEL_TOKEN;
  if (!t) throw new ErroDuffel(500, "Reserva indisponível: servidor sem token da Duffel.");
  const teste = t.startsWith("duffel_test_");
  if (!teste && process.env.PERMITIR_VENDA_REAL !== "1")
    throw new ErroDuffel(403, "Venda real ainda não liberada neste servidor.");
  return { t, teste };
}

async function chamar(metodo, caminho, corpo) {
  const { t } = token();
  const r = await fetch(BASE + caminho, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${t}`,
      "Duffel-Version": "v2",
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: corpo ? JSON.stringify({ data: corpo }) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = (json.errors && json.errors[0]) || {};
    throw new ErroDuffel(r.status >= 500 ? 502 : 400, e.message || "Erro no fornecedor.", e.title || e.code);
  }
  return json.data;
}

function margem(valor) {
  const pct = parseFloat(process.env.MARGEM_PERCENTUAL || "0");
  return Math.round(valor * (1 + pct / 100) * 100) / 100;
}

const CLASSES = {
  economy: "economy",
  economica: "economy",
  premium_economy: "premium_economy",
  premium: "premium_economy",
  business: "business",
  executiva: "business",
  first: "first",
  primeira: "first",
};

function normalizarClasse(c) {
  if (!c) return "economy";
  const k = String(c).trim().toLowerCase().replace(/[\s-]/g, "_");
  return CLASSES[k] || null;
}

// Bagagem do primeiro passageiro do trecho: { despachada, de_mao } (quantidades) ou null.
function bagagemDe(segmento) {
  const bags = segmento && segmento.passengers && segmento.passengers[0] && segmento.passengers[0].baggages;
  if (!Array.isArray(bags) || !bags.length) return null;
  const q = (tipo) => {
    const b = bags.find((x) => x.type === tipo);
    return b ? b.quantity : 0;
  };
  return { despachada: q("checked"), de_mao: q("carry_on") };
}

function resumirTrecho(slice) {
  const seg = slice.segments;
  return {
    de: seg[0].origin.iata_code,
    para: seg[seg.length - 1].destination.iata_code,
    saida: seg[0].departing_at,
    chegada: seg[seg.length - 1].arriving_at,
    duracao: slice.duration,
    escalas: seg.length - 1,
    voos: seg.map((s) => `${s.marketing_carrier.iata_code}${s.marketing_carrier_flight_number}`),
    bagagem: bagagemDe(seg[0]),
  };
}

function resumirOferta(o) {
  const ida = resumirTrecho(o.slices[0]);
  const volta = o.slices[1] ? resumirTrecho(o.slices[1]) : null;
  const seg = o.slices[0].segments;
  const custo = parseFloat(o.total_amount);
  return {
    oferta_id: o.id,
    preco: margem(custo),
    moeda: o.total_currency,
    cia: o.owner && o.owner.iata_code,
    cia_nome: o.owner && o.owner.name,
    classe: (seg[0].passengers && seg[0].passengers[0] && seg[0].passengers[0].cabin_class) || null,
    ...ida,
    volta,
    valida_ate: o.expires_at,
    reembolsavel: !!(o.conditions && o.conditions.refund_before_departure && o.conditions.refund_before_departure.allowed),
    alteravel: !!(o.conditions && o.conditions.change_before_departure && o.conditions.change_before_departure.allowed),
  };
}

// Quando a Duffel falha (ou não tem oferta), devolve o cache do Aviasales
// em vez de erro — o agente sempre recebe algo comprável, marcado como afiliado.
// O require é preguiçoso para não criar import circular (_busca.js usa _duffel.js).
async function fallbackAfiliado({ origem, destino, data, volta, motivo }) {
  const tokenTp = process.env.TRAVELPAYOUTS_TOKEN;
  if (!tokenTp) return null;
  let r;
  try {
    const { buscar } = require("./_busca");
    r = await buscar({ origem, destino, data, volta, moeda: "usd", flex: 0 }, tokenTp);
  } catch {
    return null;
  }
  const opcoes = (r.opcoes_do_dia || []).slice(0, 10).map((v) => ({
    preco: v.preco,
    moeda: v.moeda,
    cia: v.cia,
    voo: v.voo,
    de: v.de,
    para: v.para,
    saida: v.saida,
    volta: v.volta,
    duracao_min: v.duracao_min,
    escalas: v.escalas,
    link: v.link,
    fonte: "afiliado",
  }));
  if (!opcoes.length) return null;
  return {
    ok: true,
    modo: "afiliado",
    fallback: true,
    aviso: `Tempo real indisponível (${motivo}). Preços do cache do Aviasales; o preço final é confirmado no vendedor.`,
    resumo: r.resumo,
    ofertas: opcoes,
    como_comprar: "Abra o 'link' da opção escolhida; o preço final é confirmado no vendedor antes do pagamento.",
  };
}

// Busca ofertas reserváveis em tempo real.
// Aceita IATA (LHR) ou nome da cidade ("São Paulo" -> GRU, "Rio" -> GIG).
// volta (opcional) = ida e volta; classe (opcional) = economy, premium_economy, business ou first.
async function buscarOfertas({ origem, destino, data, volta, classe: classeEntrada, adultos = 1, direto = false, limite = 5 }) {
  const [o, d] = await Promise.all([resolverAeroporto(origem), resolverAeroporto(destino)]);
  if (!o) throw new ErroDuffel(400, `Origem não encontrada: ${origem}`, "Use nome da cidade ou código IATA (ex.: São Paulo, LHR).");
  if (!d) throw new ErroDuffel(400, `Destino não encontrado: ${destino}`, "Use nome da cidade ou código IATA (ex.: Rio, JFK).");
  const origemCodigo = o.codigo, destinoCodigo = d.codigo;
  const dataISO = normalizarData(data);
  if (!dataISO) throw new ErroDuffel(400, "data inválida.", "Use AAAA-MM-DD, DD/MM, 'hoje' ou 'amanhã'.");
  const voltaISO = volta ? normalizarData(volta) : null;
  if (volta && !voltaISO) throw new ErroDuffel(400, "Data de volta inválida.", "Use AAAA-MM-DD, DD/MM, 'hoje' ou 'amanhã'.");
  if (voltaISO && voltaISO < dataISO) throw new ErroDuffel(400, "Data de volta anterior à ida.", "A volta precisa ser na mesma data da ida ou depois.");
  const classe = normalizarClasse(classeEntrada);
  if (!classe) throw new ErroDuffel(400, `Classe inválida: ${classeEntrada}`, "Use economy, premium_economy, business ou first (ou econômica, executiva, primeira).");
  const n = Math.min(Math.max(parseInt(adultos, 10) || 1, 1), 9);
  const ehTeste = token().teste;

  const slices = [{ origin: origemCodigo, destination: destinoCodigo, departure_date: dataISO }];
  if (voltaISO) slices.push({ origin: destinoCodigo, destination: origemCodigo, departure_date: voltaISO });

  const req = await (async () => {
    try {
      return await chamar("POST", "/air/offer_requests?return_offers=true&supplier_timeout=15000", {
        slices,
        passengers: Array.from({ length: n }, () => ({ type: "adult" })),
        cabin_class: classe,
        ...(direto ? { max_connections: 0 } : {}),
      });
    } catch (e) {
      if (e instanceof ErroDuffel && e.status < 500) throw e; // erro de validação/config: não mascara
      const fb = await fallbackAfiliado({ origem: origemCodigo, destino: destinoCodigo, data: dataISO, volta: voltaISO, motivo: e.message || "erro no fornecedor" });
      if (fb) return { __fallback: fb };
      throw e;
    }
  })();
  if (req.__fallback) return req.__fallback;

  const agora = new Date();
  const ofertas = (req.offers || [])
    .sort((a, b) => parseFloat(a.total_amount) - parseFloat(b.total_amount))
    .slice(0, Math.min(Math.max(parseInt(limite, 10) || 5, 1), 20))
    .map(resumirOferta)
    .filter((o) => !o.valida_ate || new Date(o.valida_ate) > agora) // nunca mostrar oferta vencida
    .map((o) => ({ ...o, teste: ehTeste }));

  if (!ofertas.length) {
    const fb = await fallbackAfiliado({ origem: origemCodigo, destino: destinoCodigo, data: dataISO, volta: voltaISO, motivo: "sem ofertas em tempo real" });
    if (fb) return fb;
  }

  const resumoBase = ofertas.length
    ? `${ofertas.length} oferta(s) reservável(is) ${origemCodigo} → ${destinoCodigo}${voltaISO ? ` → ${origemCodigo}` : ""} em ${dataISO}${voltaISO ? `, volta ${voltaISO}` : ""}${classe !== "economy" ? `, classe ${classe}` : ""}, a partir de ${ofertas[0].moeda} ${ofertas[0].preco}.`
    : "Nenhuma oferta reservável encontrada.";

  return {
    ok: true,
    modo: ehTeste ? "teste" : "real",
    aviso: ehTeste
      ? "Ofertas em modo de teste: companhia e preços simulados pela Duffel. Preços reais estão nos links de afiliado da busca principal (buscar_voos)."
      : undefined,
    resumo: ehTeste && ofertas.length ? resumoBase + " Modo de teste: oferta simulada." : resumoBase,
    passageiros_ids: (req.passengers || []).map((p) => p.id),
    ofertas,
    como_reservar:
      "Chame reservar_voo com oferta_id, passageiros_ids e os dados de cada passageiro antes de 'valida_ate'. O preço é revalidado na hora da reserva.",
  };
}

// Revalida o preço e emite a passagem.
async function reservar({ oferta_id, passageiros }) {
  if (!oferta_id) throw new ErroDuffel(400, "oferta_id é obrigatório.");
  if (!Array.isArray(passageiros) || !passageiros.length)
    throw new ErroDuffel(400, "passageiros é obrigatório.", "Lista com id, nome, sobrenome, nascimento, genero (m/f), email e telefone.");

  // 1. Revalida a oferta (preço e disponibilidade atuais)
  const oferta = await chamar("GET", `/air/offers/${encodeURIComponent(oferta_id)}?return_available_services=false`);
  if (new Date(oferta.expires_at) < new Date())
    throw new ErroDuffel(409, "Oferta expirada.", "Busque ofertas novamente.");

  // 2. Emite o pedido
  const pedido = await chamar("POST", "/air/orders", {
    type: "instant",
    selected_offers: [oferta.id],
    passengers: passageiros.map((p) => ({
      id: p.id,
      given_name: p.nome,
      family_name: p.sobrenome,
      born_on: p.nascimento,
      gender: String(p.genero || "").toLowerCase().startsWith("f") ? "f" : "m",
      title: String(p.genero || "").toLowerCase().startsWith("f") ? "ms" : "mr",
      email: p.email,
      phone_number: p.telefone,
    })),
    payments: [{ type: "balance", currency: oferta.total_currency, amount: oferta.total_amount }],
  });

  return {
    ok: true,
    modo: token().teste ? "teste" : "real",
    resumo: `Passagem emitida. Código de reserva ${pedido.booking_reference}.`,
    codigo_reserva: pedido.booking_reference,
    pedido_id: pedido.id,
    bilhetes: bilhetesDe(pedido),
    preco: margem(parseFloat(pedido.total_amount)),
    moeda: pedido.total_currency,
    cia: pedido.owner && pedido.owner.name,
    passageiros: (pedido.passengers || []).map((p) => `${p.given_name} ${p.family_name}`),
  };
}

// Bilhetes eletrônicos emitidos (número do e-ticket por passageiro).
function bilhetesDe(pedido) {
  return (pedido.documents || [])
    .filter((d) => d && d.type === "electronic_ticket")
    .map((d) => d.unique_identifier)
    .filter(Boolean);
}

// A Duffel não tem campo de status no pedido; deriva do cancelamento e do pagamento:
// cancelada se cancelled_at; aguardando_pagamento se payment_status.awaiting_payment;
// emitida nos demais casos (pago e bilhetes emitidos).
function statusPedido(pedido) {
  if (pedido.cancelled_at) return "cancelada";
  if (pedido.payment_status && pedido.payment_status.awaiting_payment) return "aguardando_pagamento";
  return "emitida";
}

// Prova de entrega: consulta o status ao vivo de uma reserva pelo pedido_id.
// O robô comprador confere sozinho, sem e-mail, que a passagem existe e foi emitida.
// O código de reserva (PNR) também pode ser conferido no site da companhia aérea.
async function consultarReserva({ pedido_id }) {
  if (!pedido_id || !String(pedido_id).startsWith("ord_"))
    throw new ErroDuffel(400, "pedido_id inválido.", "Use o pedido_id devolvido por reservar_voo (começa com ord_).");
  const pedido = await chamar("GET", `/air/orders/${encodeURIComponent(pedido_id)}`);
  const status = statusPedido(pedido);
  const codigos = (pedido.booking_references || [])
    .map((b) => (typeof b === "string" ? b : b && b.booking_reference))
    .filter(Boolean);
  if (pedido.booking_reference && !codigos.includes(pedido.booking_reference)) codigos.unshift(pedido.booking_reference);
  return {
    ok: true,
    modo: token().teste ? "teste" : "real",
    resumo: `Reserva ${status}. Código de reserva ${pedido.booking_reference}.`,
    pedido_id: pedido.id,
    codigo_reserva: pedido.booking_reference,
    codigos_reserva: codigos,
    status,
    pago: !(pedido.payment_status && pedido.payment_status.awaiting_payment),
    bilhetes: bilhetesDe(pedido),
    preco: margem(parseFloat(pedido.total_amount)),
    moeda: pedido.total_currency,
    cia: pedido.owner && pedido.owner.name,
    passageiros: (pedido.passengers || []).map((p) => `${p.given_name} ${p.family_name}`),
    voos: (pedido.slices || []).flatMap((s) =>
      s.segments.map((seg) => ({
        de: seg.origin.iata_code,
        para: seg.destination.iata_code,
        saida: seg.departing_at,
        chegada: seg.arriving_at,
        voo: `${seg.marketing_carrier.iata_code}${seg.marketing_carrier_flight_number}`,
      }))
    ),
    cancelada_em: pedido.cancelled_at || null,
    acoes_disponiveis: pedido.available_actions || [],
    criado_em: pedido.created_at,
    verificado_em: new Date().toISOString(),
    como_verificar: "Confira o código de reserva no site da companhia aérea com o sobrenome do passageiro.",
  };
}

// "PT8H30M" -> 510
function minutos(iso) {
  const m = String(iso || "").match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/);
  if (!m) return null;
  return (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

// Busca em tempo real no formato usado pela busca principal. Devolve null se indisponível.
async function tempoReal({ origem, destino, data, volta, adultos = 1, direto = false }) {
  if (!process.env.DUFFEL_TOKEN) return null;
  const slices = [{ origin: origem, destination: destino, departure_date: data }];
  if (volta) slices.push({ origin: destino, destination: origem, departure_date: volta });
  const n = Math.min(Math.max(parseInt(adultos, 10) || 1, 1), 9);
  const req = await chamar("POST", "/air/offer_requests?return_offers=true&supplier_timeout=10000", {
    slices,
    passengers: Array.from({ length: n }, () => ({ type: "adult" })),
    cabin_class: "economy",
    ...(direto ? { max_connections: 0 } : {}),
  });
  const agora = new Date();
  const ofertas = (req.offers || []).map((o) => {
    const ida = o.slices[0];
    const seg = ida.segments;
    return {
      preco: margem(parseFloat(o.total_amount)),
      moeda: o.total_currency,
      cia: o.owner && o.owner.iata_code,
      voo: seg.map((s) => `${s.marketing_carrier.iata_code}${s.marketing_carrier_flight_number}`).join(" + "),
      de: seg[0].origin.iata_code,
      para: seg[seg.length - 1].destination.iata_code,
      saida: seg[0].departing_at,
      volta: o.slices[1] ? o.slices[1].segments[0].departing_at : undefined,
      duracao_min: minutos(ida.duration),
      escalas: seg.length - 1,
      oferta_id: o.id,
      valida_ate: o.expires_at,
      teste: token().teste,
      reembolsavel: !!(o.conditions && o.conditions.refund_before_departure && o.conditions.refund_before_departure.allowed),
    };
  }).filter((o) => !o.valida_ate || new Date(o.valida_ate) > agora); // nunca mostrar oferta vencida
  return { ofertas, passageiros_ids: (req.passengers || []).map((p) => p.id), modo: token().teste ? "teste" : "real" };
}

module.exports = { buscarOfertas, reservar, consultarReserva, tempoReal, ErroDuffel };
