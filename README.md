# VooBarato — search AND book flights from your AI agent

**The MCP server where the agent completes the purchase.** Most flight MCP servers only search and hand the user a link. VooBarato returns real-time, bookable offers and lets the agent issue the ticket (`reservar_voo`) and get the airline PNR — without leaving the conversation. No API key, no login, free.

- **MCP endpoint:** `https://voobarato-ten.vercel.app/api/mcp` (Streamable HTTP, no auth)
- **REST API:** `https://voobarato-ten.vercel.app/api/voos`
- **Agent manual:** [`/llms.txt`](https://voobarato-ten.vercel.app/llms.txt) · **OpenAPI:** [`/openapi.json`](https://voobarato-ten.vercel.app/openapi.json)

## Try it on Glama

[![VooBarato MCP connector](https://glama.ai/mcp/connectors/io.github.victorgalleto/voobarato/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.victorgalleto/voobarato)

On the [Glama listing](https://glama.ai/mcp/connectors/io.github.victorgalleto/voobarato) you can browse the tools, check the quality score and test the server online before connecting it.

## Why agents use it

| What agents need | What VooBarato returns |
|---|---|
| Fewer calls | One call compares the requested date **and** ±3 nearby days across all airports of a city |
| Decision-ready output | `cheapest`, `fastest` and `best value` picks, each with a one-line reason |
| Natural input | City names or IATA codes, `YYYY-MM-DD`, `DD/MM`, `today`, `tomorrow`, or free text |
| Small responses | Compact JSON with only the fields needed to decide |
| Price honesty | `price_type`, `queried_at`, `revalidate_before_purchase`, offer `expires_at` |
| Action | **Direct booking** via `reservar_voo` (returns airline PNR), or a booking link |
| Real-time | Requested date priced live; nearby dates from a recent-search cache |

## Tools (MCP)

| Tool | What it does |
|---|---|
| `buscar_voos` | Broad search with decision-ready recommendations and booking links |
| `buscar_ofertas_reservaveis` | Real-time bookable offers with expiry and conditions |
| `reservar_voo` | Re-validates price and issues the ticket, returns airline PNR |

> Direct booking currently runs in **test mode**.

## Add to your agent

Server URL (Streamable HTTP): `https://voobarato-ten.vercel.app/api/mcp`

**Claude (claude.ai / Desktop):** Settings → Connectors → Add custom connector → paste the URL.

**ChatGPT:** Settings → Apps & Connectors → Create (developer mode) → paste the URL.

**Cursor** — `~/.cursor/mcp.json`:
```json
{ "mcpServers": { "voobarato": { "url": "https://voobarato-ten.vercel.app/api/mcp" } } }
```

**Windsurf** — `~/.codeium/windsurf/mcp_config.json`:
```json
{ "mcpServers": { "voobarato": { "serverUrl": "https://voobarato-ten.vercel.app/api/mcp" } } }
```

**VS Code (Copilot)** — `.vscode/mcp.json`:
```json
{ "servers": { "voobarato": { "type": "http", "url": "https://voobarato-ten.vercel.app/api/mcp" } } }
```

**Cline / clients that only support stdio:**
```json
{ "mcpServers": { "voobarato": { "command": "npx", "args": ["-y", "mcp-remote", "https://voobarato-ten.vercel.app/api/mcp"] } } }
```

**Claude Code:**
```bash
claude mcp add --transport http voobarato https://voobarato-ten.vercel.app/api/mcp
```

## Try it

Ask your agent: *"Find and book the cheapest flight from London to New York on December 20."*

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
