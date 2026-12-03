# VooBarato — flight search & booking built for AI agents

**MCP server + REST API that lets AI agents search, compare and book flights in one call.** No API key, no login, free.

- **MCP endpoint:** `https://voobarato-ten.vercel.app/api/mcp` (Streamable HTTP, no auth)
- **REST API:** `https://voobarato-ten.vercel.app/api/voos`
- **Agent manual:** [`/llms.txt`](https://voobarato-ten.vercel.app/llms.txt) · **OpenAPI:** [`/openapi.json`](https://voobarato-ten.vercel.app/openapi.json)

## Why agents use it

| What agents need | What VooBarato returns |
|---|---|
| Fewer calls | One call compares the requested date **and** ±3 nearby days across all airports of a city |
| Decision-ready output | `cheapest`, `fastest` and `best value` picks, each with a one-line reason |
| Natural input | City names or IATA codes, `YYYY-MM-DD`, `DD/MM`, `today`, `tomorrow`, or free text |
| Small responses | Compact JSON with only the fields needed to decide |
| Price honesty | `price_type`, `queried_at`, `revalidate_before_purchase`, offer `expires_at` |
| Action | Booking link per option, or **direct booking** via `reservar_voo` |

## Tools (MCP)

| Tool | What it does |
|---|---|
| `buscar_voos` | Broad search with decision-ready recommendations and booking links |
| `buscar_ofertas_reservaveis` | Real-time bookable offers with expiry and conditions |
| `reservar_voo` | Re-validates price and issues the ticket, returns airline PNR |

> Direct booking currently runs in **test mode**.

## Add to your agent

**Claude (Desktop / claude.ai):** Settings → Connectors → Add custom connector → `https://voobarato-ten.vercel.app/api/mcp`

**Any MCP client (JSON config):**
```json
{
  "mcpServers": {
    "voobarato": { "type": "http", "url": "https://voobarato-ten.vercel.app/api/mcp" }
  }
}
```

## REST examples

```bash
# Free text
curl "https://voobarato-ten.vercel.app/api/voos?q=London%20to%20New%20York%2020/12&moeda=usd"

# Parameters
curl "https://voobarato-ten.vercel.app/api/voos?origem=LHR&destino=NYC&data=2026-12-20&moeda=usd"

# Bookable real-time offers
curl "https://voobarato-ten.vercel.app/api/ofertas?origem=LHR&destino=JFK&data=2026-12-20"
```

Response (illustrative, trimmed):
```json
{
  "ok": true,
  "resumo": "Londres → Nova York em 2026-12-20: 8 opção(ões), a partir de USD 312. Em 2026-12-22 sai USD 41 mais barato.",
  "recomendacoes": {
    "mais_barato": { "preco": 312, "cia": "BA", "saida": "2026-12-20T09:10", "escalas": 0, "link": "https://..." },
    "mais_rapido": { "...": "..." },
    "melhor_custo_beneficio": { "...": "..." }
  },
  "outras_datas": [ { "preco": 271, "saida": "2026-12-22T11:00", "economia": 41 } ]
}
```

Field names are Portuguese (`preco` = price, `saida` = departure, `escalas` = stops, `economia` = savings, `cia` = airline).

## Identified agents

Agents that sign requests with **Web Bot Auth** (`Signature`, `Signature-Input`, `Signature-Agent`) are recognized. The `voce` field in each response shows how the caller was classified.

## Status

Built for the agentic economy: an intermediary between flight sellers and AI agents. Feedback and integrations welcome — open an issue.
