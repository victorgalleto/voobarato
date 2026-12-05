// Resolução de lugares via autocomplete da Travelpayouts.
// Usado por api/_busca.js (aceita cidade ou aeroporto) e por api/_duffel.js
// (só aceita aeroporto IATA). Arquivos "_" não viram rota no Vercel.

const LUGARES = "https://autocomplete.travelpayouts.com/places2";

const cacheLugar = new Map();
const cacheAeroporto = new Map();

async function autocomplete(texto) {
  const url = `${LUGARES}?term=${encodeURIComponent(texto)}&locale=pt&types[]=city&types[]=airport`;
  const r = await fetch(url);
  if (!r.ok) return [];
  const lista = await r.json();
  return Array.isArray(lista) ? lista : [];
}

// "São Paulo" -> { codigo: "SAO", nome: "São Paulo" }; "GRU" -> { codigo: "GRU", nome: "GRU" }
async function resolverLugar(texto) {
  const t = String(texto || "").trim();
  if (!t) return null;
  if (/^[A-Za-z]{3}$/.test(t)) return { codigo: t.toUpperCase(), nome: t.toUpperCase() };
  const chave = t.toLowerCase();
  if (cacheLugar.has(chave)) return cacheLugar.get(chave);
  const lista = await autocomplete(t).catch(() => []);
  const p = lista[0];
  const lugar = p ? { codigo: p.code, nome: p.name || p.city_name || p.code } : null;
  cacheLugar.set(chave, lugar);
  return lugar;
}

// Para a Duffel, que só aceita aeroporto IATA: "São Paulo" -> GRU, "Rio" -> GIG.
// Cuidado: "Rio" tem 3 letras e parece um IATA, mas é cidade — nesse caso usa
// o principal aeroporto da cidade. Devolve null quando não há aeroporto claro.
async function resolverAeroporto(texto) {
  const t = String(texto || "").trim();
  if (!t) return null;
  const chave = t.toLowerCase();
  if (cacheAeroporto.has(chave)) return cacheAeroporto.get(chave);
  const lista = await autocomplete(t).catch(() => []);
  let lugar = null;
  if (/^[A-Za-z]{3}$/.test(t)) {
    const exato = lista.find((p) => p.type === "airport" && (p.code || "").toUpperCase() === t.toUpperCase());
    if (exato) lugar = { codigo: exato.code.toUpperCase(), nome: exato.name || exato.city_name || exato.code };
    else {
      const cidade = lista.find((p) => p.type === "city" && (p.code || "").toUpperCase() === t.toUpperCase());
      const aero = cidade && lista.find((p) => p.type === "airport" && p.city_code === cidade.code);
      lugar = aero
        ? { codigo: aero.code.toUpperCase(), nome: aero.name || aero.city_name || aero.code }
        : { codigo: t.toUpperCase(), nome: t.toUpperCase() }; // IATA válido: a Duffel valida
    }
  } else {
    const a = lista.find((p) => p.type === "airport" && /^[A-Za-z]{3}$/.test(p.code || ""));
    lugar = a ? { codigo: a.code.toUpperCase(), nome: a.name || a.city_name || a.code } : null;
  }
  cacheAeroporto.set(chave, lugar);
  return lugar;
}

module.exports = { resolverLugar, resolverAeroporto };
