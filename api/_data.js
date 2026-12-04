// Datas compartilhadas (usadas por api/_busca.js e api/_duffel.js).
// Arquivos que começam com "_" não viram rota no Vercel.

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

module.exports = { hojeBR, somarDias, normalizarData };
