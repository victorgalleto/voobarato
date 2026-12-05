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

function dataValida(ano, mes, dia) {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

// Aceita AAAA-MM-DD, DD/MM, DD/MM/AAAA, "hoje", "amanhã".
// Tolera texto grudado depois da data (coletores já mandaram "2026-12-20/models"):
// a primeira data reconhecível é aproveitada e o resto é ignorado.
function normalizarData(texto) {
  const t = String(texto || "").trim().toLowerCase();
  if (!t) return null;
  if (t === "hoje" || t === "today" || t.startsWith("hoje/") || t.startsWith("today/")) return hojeBR();
  if (/^amanh[aã]/.test(t) || t.startsWith("tomorrow")) return somarDias(hojeBR(), 1);
  const iso = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const ano = +iso[1], mes = +iso[2], dia = +iso[3];
    return dataValida(ano, mes, dia) ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
  }
  const m = t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (m) {
    const hoje = hojeBR();
    const ano = m[3] ? (m[3].length === 2 ? "20" + m[3] : m[3]) : hoje.slice(0, 4);
    const mes = +m[2], dia = +m[1];
    if (!dataValida(+ano, mes, dia)) return null;
    let data = `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
    if (!m[3] && data < hoje) data = `${+ano + 1}${data.slice(4)}`;
    return data;
  }
  return null;
}

module.exports = { hojeBR, somarDias, normalizarData };
