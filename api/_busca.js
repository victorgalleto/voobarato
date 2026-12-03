// Lógica compartilhada da busca (usada por /api/voos e /api/mcp).
// Arquivos que começam com "_" não viram rota no Vercel.

const MARKER = "815994";
const { tempoReal } = require("./_duffel");
const PRECOS = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates";
const LUGARES = "https://autocomplete.travelpayouts.com/places2";
const CUSTO_HORA = 50; // R$ por hora de viagem, usado no "melhor custo-benefício"
const CUSTO_ESCALA = 100; // R$ de penalidade por escala

class ErroBusca extends Error {
  constructor(status, mensagem, dica) {
    super(mensagem);
    this.status = status;
    this.dica = dica;
  }
}

const cacheLugar = new Map();

// "São Paulo" -> "SAO"; "GRU" -> "GRU"
async function resolverLugar(texto) {
  const t = String(texto || "").trim();
  if (!t) return null;
  if (/^[A-Za-z]{3}$/.test(t)) return { codigo: t.toUpperCase(), nome: t.toUpperCase() };
  const chave = t.toLowerCase();
  if (cacheLugar.has(chave)) return cacheLugar.get(chave);
  const url = `${LUGARES}?term=${encodeURIComponent(t)}&locale=pt&types[]=city&types[]=airport`;
  const r = await fetch(url);
  if (!r.ok) return null;
  const lista = await r.json();
  const p = Array.isArray(lista) && lista[0];
  const lugar = p ? { codigo: p.code, nome: p.name || p.city_name || p.code } : null;
  cacheLugar.set(chave, lugar);
  return lugar;
}

function hojeBR() {
  const d = new Date(Date.now() - 3 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

function somarDias(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Aceita AAAA-MM-DD, DD/MM, DD/MM/AAAA, "hoje", "amanhã"
function normalizarData(texto) {
  const t = String(texto || "").trim().toLowerCase();
  if (!t) return null;
  if (t === "hoje" || t === "today") return hojeBR();
  if (/^amanh[aã]$|^tomorrow$/.test(t)) return somarDias(hojeBR(), 1);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (m) {
    const hoje = hojeBR();
    let ano = m[3] ? (m[3].length === 2 ? "20" + m[3] : m[3]) : hoje.slice(0, 4);
    let iso = `${ano}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    if (!m[3] && iso < hoje) iso = `${+ano + 1}${iso.slice(4)}`;
    return iso;
  }
  return null;
}

// "São Paulo para Rio 17/12" -> { origem, destino, data }
function interpretarTexto(q) {
  const t = String(q || "").trim();
  const m = t.match(/^(.+?)\s+(?:para|pra|->|→|to|a)\s+(.+?)(?:\s+(?:em|no dia|dia|on))?\s+(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|hoje|amanh[aã]|today|tomorrow)\s*$/i);
  if (!m) return null;
  return { origem: m[1], destino: m[2], data: m[3] };
}

function compactar(v, moeda) {
  return {
    preco: v.price,
    moeda: moeda.toUpperCase(),
    cia: v.airline,
    voo: v.flight_number,
    de: v.origin_airport || v.origin,
    para: v.destination_airport || v.destination,
    saida: v.departure_at,
    volta: v.return_at || undefined,
    duracao_min: v.duration_to ?? v.duration ?? null,
    escalas: v.transfers,
    link: v.link
      ? `https://www.aviasales.com${v.link}${v.link.includes("?") ? "&" : "?"}marker=${MARKER}&currency=${moeda}&locale=pt_br`
      : null,
  };
}

async function precosDoMes(token, { origem, destino, mes, volta, direto, moeda }) {
  const p = new URLSearchParams({
    origin: origem,
    destination: destino,
    departure_at: mes,
    currency: moeda,
    sorting: "price",
    direct: String(direto),
    one_way: String(!volta),
    limit: "1000",
    page: "1",
    token,
  });
  if (volta) p.set("return_at", volta.slice(0, 7));
  const r = await fetch(`${PRECOS}?${p}`);
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok || corpo.success === false) throw new ErroBusca(502, "Fonte de preços indisponível.", corpo.error);
  return corpo.data || [];
}

function custoBeneficio(v) {
  return v.preco + ((v.duracao_min || 0) / 60) * CUSTO_HORA + (v.escalas || 0) * CUSTO_ESCALA;
}

async function buscar(entrada, token) {
  if (!token) throw new ErroBusca(500, "Servidor sem token configurado.");

  let { q, origem, destino, data, volta, direto, moeda, flex } = entrada;
  if (q && (!origem || !destino || !data)) {
    const i = interpretarTexto(q);
    if (!i) throw new ErroBusca(400, "Não entendi o texto.", 'Use o formato "Cidade para Cidade DD/MM", ex.: "São Paulo para Rio 17/12".');
    origem = origem || i.origem;
    destino = destino || i.destino;
    data = data || i.data;
  }
  moeda = String(moeda || "brl").toLowerCase();
  direto = ["1", "true", "sim", true].includes(typeof direto === "string" ? direto.toLowerCase() : direto);
  flex = Math.min(Math.max(parseInt(flex ?? 3, 10) || 0, 0), 7);

  const dataISO = normalizarData(data);
  if (!dataISO) throw new ErroBusca(400, "Data inválida.", "Use AAAA-MM-DD, DD/MM, 'hoje' ou 'amanhã'.");
  const voltaISO = volta ? normalizarData(volta) : null;
  if (volta && !voltaISO) throw new ErroBusca(400, "Data de volta inválida.", "Use AAAA-MM-DD ou DD/MM.");

  const [o, d] = await Promise.all([resolverLugar(origem), resolverLugar(destino)]);
  if (!o) throw new ErroBusca(400, `Origem não encontrada: ${origem}`, "Use nome da cidade ou código IATA (ex.: SAO, GRU).");
  if (!d) throw new ErroBusca(400, `Destino não encontrado: ${destino}`, "Use nome da cidade ou código IATA (ex.: RIO, GIG).");

  // Janela de datas: ±flex dias. Uma consulta por mês envolvido (normalmente 1).
  const inicio = somarDias(dataISO, -flex) < hojeBR() ? hojeBR() : somarDias(dataISO, -flex);
  const fim = somarDias(dataISO, flex);
  const meses = [...new Set([inicio.slice(0, 7), fim.slice(0, 7)])];
  // Em paralelo: tempo real (Duffel) para a data pedida + cache (Aviasales) para a janela de datas.
  const [cacheRes, realRes] = await Promise.allSettled([
    Promise.all(meses.map((mes) => precosDoMes(token, { origem: o.codigo, destino: d.codigo, mes, volta: voltaISO, direto, moeda }))),
    tempoReal({ origem: o.codigo, destino: d.codigo, data: dataISO, volta: voltaISO, adultos: entrada.adultos, direto }),
  ]);
  const brutos = cacheRes.status === "fulfilled" ? cacheRes.value.flat() : [];
  const real = realRes.status === "fulfilled" && realRes.value && realRes.value.ofertas.length ? realRes.value : null;
  if (!real && cacheRes.status === "rejected") throw cacheRes.reason;

  const todos = brutos
    .map((v) => compactar(v, moeda))
    .filter((v) => v.saida && v.saida.slice(0, 10) >= inicio && v.saida.slice(0, 10) <= fim);

  const doDia = (real ? real.ofertas : todos.filter((v) => v.saida.slice(0, 10) === dataISO)).sort((a, b) => a.preco - b.preco);
  const base = doDia.length ? doDia : [];

  const maisBarato = base[0] || null;
  const maisRapido = base.length ? [...base].sort((a, b) => (a.duracao_min ?? 1e9) - (b.duracao_min ?? 1e9) || a.preco - b.preco)[0] : null;
  const melhor = base.length ? [...base].sort((a, b) => custoBeneficio(a) - custoBeneficio(b))[0] : null;

  // Mais barato de cada outra data na janela
  const porDia = new Map();
  for (const v of todos) {
    const dia = v.saida.slice(0, 10);
    if (dia === dataISO) continue;
    if (!porDia.has(dia) || v.preco < porDia.get(dia).preco) porDia.set(dia, v);
  }
  const outrasDatas = [...porDia.values()]
    .sort((a, b) => a.preco - b.preco)
    .slice(0, 3)
    // Economia só é comparável quando as moedas batem (tempo real pode vir em outra moeda).
    .map((v) => ({ ...v, economia: maisBarato && maisBarato.moeda === v.moeda ? maisBarato.preco - v.preco : null }));

  const recomendacoes = {};
  if (maisBarato) recomendacoes.mais_barato = { ...maisBarato, motivo: "Menor preço na data pedida." };
  if (maisRapido) recomendacoes.mais_rapido = { ...maisRapido, motivo: `Menor duração na data pedida (${maisRapido.duracao_min} min).` };
  if (melhor)
    recomendacoes.melhor_custo_beneficio = {
      ...melhor,
      motivo: `Menor custo total: preço + ${CUSTO_HORA}/hora de viagem + ${CUSTO_ESCALA}/escala (na moeda da oferta).`,
    };

  let resumo;
  if (maisBarato) {
    resumo = `${o.nome} → ${d.nome} em ${dataISO}: ${doDia.length} opção(ões)${real ? " em tempo real, reserváveis aqui" : ""}, a partir de ${maisBarato.moeda} ${maisBarato.preco}.`;
    const melhorOutra = outrasDatas[0];
    if (melhorOutra && melhorOutra.economia > 0)
      resumo += ` Em ${melhorOutra.saida.slice(0, 10)} sai ${melhorOutra.moeda} ${melhorOutra.economia} mais barato.`;
  } else if (outrasDatas.length) {
    resumo = `Sem preços em cache para ${dataISO}. Há opções em datas próximas a partir de ${moeda.toUpperCase()} ${outrasDatas[0].preco}.`;
  } else {
    resumo = `Sem preços em cache para ${o.nome} → ${d.nome} entre ${inicio} e ${fim}.`;
  }

  return {
    ok: true,
    resumo,
    oferta: real
      ? {
          tipo_preco: "tempo_real",
          modo: real.modo,
          consultado_em: new Date().toISOString(),
          valida_ate: maisBarato && maisBarato.valida_ate,
          revalidar_antes_de_comprar: true,
          passageiros_ids: real.passageiros_ids,
          como_comprar:
            "Compra direta: chame reservar_voo (ou POST /api/reservar) com oferta_id, passageiros_ids e os dados dos passageiros antes de valida_ate.",
        }
      : {
          tipo_preco: "estimado",
          consultado_em: new Date().toISOString(),
          revalidar_antes_de_comprar: true,
          como_comprar: "Abra o 'link' da opção escolhida; o preço final é confirmado no vendedor antes do pagamento.",
        },
    consulta: { origem: o.codigo, destino: d.codigo, data: dataISO, volta: voltaISO, direto, flex_dias: flex, moeda: moeda.toUpperCase() },
    recomendacoes,
    outras_datas: outrasDatas,
    opcoes_do_dia: doDia.slice(0, 10),
    fonte: real
      ? "Data pedida: tempo real (reservável aqui). Datas próximas: cache de buscas recentes do Aviasales."
      : "Cache de buscas recentes do Aviasales. Preço final confirmado no link.",
  };
}

module.exports = { buscar, ErroBusca, interpretarTexto, normalizarData };
