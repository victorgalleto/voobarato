// Identifica quem está chamando (agente de IA, robô ou humano), registra no log do Vercel
// e grava de forma permanente no Supabase (tabela "consultas"), se configurado.
// Web Bot Auth: agentes assinados enviam os cabeçalhos Signature, Signature-Input e Signature-Agent.

const AGENTES_CONHECIDOS = [
  ["Claude", /claude|anthropic/i],
  ["ChatGPT", /chatgpt|openai|gptbot|oai-/i],
  ["Gemini", /gemini|google-extended|googleother/i],
  ["Perplexity", /perplexity/i],
  ["Kernel", /kernel/i],
  ["Copilot", /copilot|bingbot/i],
  ["Cursor", /cursor/i],
];

// Cliente que está chamando (ex.: "glimind-probe", "Claude"): do cabeçalho
// Signature-Agent quando presente, senão o primeiro token do User-Agent.
// Serve só para o log; não muda a identificação de agente/tipo.
function extrairCliente(ua, signatureAgent) {
  const fonte = String(signatureAgent || ua || "").trim();
  if (!fonte) return null;
  // Signature-Agent às vezes é uma URL (ex.: "https://chatgpt.com/..."):
  // nesse caso o primeiro token seria só "https:", inútil. Usa o host.
  if (/^https?:\/\//i.test(fonte)) {
    try { return new URL(fonte).hostname.slice(0, 100); } catch { /* cai no token */ }
  }
  const primeiro = fonte.split(/[\s/]/)[0];
  return primeiro ? primeiro.slice(0, 100) : null;
}

function identificar(req, canal) {
  const h = req.headers || {};
  const ua = String(h["user-agent"] || "");
  const signatureAgent = h["signature-agent"] || null;
  const assinado = Boolean(h["signature"] && h["signature-input"]);
  const nome = (AGENTES_CONHECIDOS.find(([, re]) => re.test(ua) || re.test(String(signatureAgent || ""))) || [])[0];
  const tipo = assinado || nome ? "agente" : /bot|crawler|spider|python|curl|node|axios|fetch|go-http|java|undici|mcp/i.test(ua) ? "robo" : "humano_ou_desconhecido";
  return {
    canal,
    tipo,
    agente: nome || null,
    cliente: extrairCliente(ua, signatureAgent),
    web_bot_auth: assinado ? { assinado: true, signature_agent: signatureAgent, verificado: false } : null,
    user_agent: ua.slice(0, 300),
    pais: h["x-vercel-ip-country"] || null,
    cidade: h["x-vercel-ip-city"] ? decodeURIComponent(h["x-vercel-ip-city"]) : null,
  };
}

async function gravarSupabase(linha) {
  const url = process.env.SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !chave) return;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 1500);
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/rest/v1/consultas`, {
      method: "POST",
      // Chaves novas (sb_secret_...) vão só no cabeçalho apikey; chaves antigas (JWT) também no Authorization.
      headers: {
        apikey: chave,
        ...(chave.startsWith("sb_") ? {} : { Authorization: `Bearer ${chave}` }),
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(linha),
      signal: ctrl.signal,
    });
    if (!r.ok) {
      const texto = await r.text().catch(() => "");
      console.log(JSON.stringify({ evento: "erro_supabase", status: r.status, resposta: texto.slice(0, 300), tipo_chave: chave.slice(0, 9) }));
    }
  } catch (e) {
    console.log(JSON.stringify({ evento: "erro_supabase", erro: String(e && e.message) }));
  } finally {
    clearTimeout(t);
  }
}

const FERRAMENTAS_MCP = ["buscar_voos", "buscar_ofertas_reservaveis", "reservar_voo"];

async function registrar(info, consulta, resultado, evento = "consulta") {
  const c = consulta || {};
  // Quando a ferramenta é uma ferramenta MCP conhecida e sabemos quem é o
  // cliente, guarda os dois: "buscar_voos @ glimind-probe". Nos demais casos
  // (ex.: conexao, que já traz o cliente em ferramenta) mantém como está.
  let ferramenta = info.ferramenta || null;
  if (ferramenta && FERRAMENTAS_MCP.includes(ferramenta) && info.cliente) {
    ferramenta = `${ferramenta} @ ${info.cliente}`;
  }
  // Em caso de erro, guarda os parâmetros recebidos no resumo (até 500
  // caracteres), para a próxima tentativa ser diagnosticável. Só quem chama
  // passa `parametros` — e nunca para reservar_voo, cujos argumentos têm
  // dados de passageiro.
  const baseResumo = (resultado && resultado.resumo) || c.resumo || null;
  let resumo = baseResumo;
  if (resultado && !resultado.ok && c.parametros && evento !== "reserva") {
    const p = JSON.stringify(c.parametros).slice(0, 500);
    resumo = baseResumo ? `${baseResumo} | params: ${p}` : `params: ${p}`;
  }
  const linha = {
    evento,
    canal: info.canal,
    ferramenta,
    tipo: info.tipo,
    agente: info.agente,
    user_agent: info.user_agent,
    web_bot_auth: !!info.web_bot_auth,
    pais: info.pais,
    cidade: info.cidade,
    origem: c.origem || null,
    destino: c.destino || null,
    data: c.data || null,
    ok: !!(resultado && resultado.ok),
    opcoes: resultado && Array.isArray(resultado.opcoes_do_dia) ? resultado.opcoes_do_dia.length : resultado && Array.isArray(resultado.ofertas) ? resultado.ofertas.length : 0,
    resumo,
  };
  console.log(JSON.stringify({ ...linha, em: new Date().toISOString() }));
  await gravarSupabase(linha);
}

module.exports = { identificar, registrar };
