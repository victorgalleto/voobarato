// Identifica quem está chamando (agente de IA, robô ou humano) e registra no log do Vercel.
// Web Bot Auth: agentes assinados enviam os cabeçalhos Signature, Signature-Input e Signature-Agent.
// Aqui registramos a presença da assinatura; a verificação criptográfica entra numa próxima versão.

const AGENTES_CONHECIDOS = [
  ["Claude", /claude|anthropic/i],
  ["ChatGPT", /chatgpt|openai|gptbot|oai-/i],
  ["Gemini", /gemini|google-extended|googleother/i],
  ["Perplexity", /perplexity/i],
  ["Kernel", /kernel/i],
  ["Copilot", /copilot|bingbot/i],
];

function identificar(req, canal) {
  const h = req.headers || {};
  const ua = String(h["user-agent"] || "");
  const signatureAgent = h["signature-agent"] || null;
  const assinado = Boolean(h["signature"] && h["signature-input"]);
  const nome = (AGENTES_CONHECIDOS.find(([, re]) => re.test(ua) || re.test(String(signatureAgent || ""))) || [])[0];
  const tipo = assinado || nome ? "agente" : /bot|crawler|spider|python|curl|node|axios|fetch|go-http|java/i.test(ua) ? "robo" : "humano_ou_desconhecido";
  return {
    canal,
    tipo,
    agente: nome || null,
    web_bot_auth: assinado ? { assinado: true, signature_agent: signatureAgent, verificado: false } : null,
    user_agent: ua.slice(0, 200),
  };
}

function registrar(info, consulta, resultado) {
  // Uma linha JSON por chamada: vira o painel de "tráfego de robôs" nos logs do Vercel.
  console.log(
    JSON.stringify({
      evento: "consulta",
      em: new Date().toISOString(),
      ...info,
      consulta,
      ok: resultado && resultado.ok,
      opcoes: resultado && resultado.opcoes_do_dia ? resultado.opcoes_do_dia.length : 0,
    })
  );
}

module.exports = { identificar, registrar };
