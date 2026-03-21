# Open Mind

Self-hosted personal knowledge infrastructure for AI agents. Inspired by [OB1 (Open Brain)](https://github.com/NateBJones-Projects/OB1), built to run on Unraid with Docker.

Store thoughts, ideas, and knowledge in PostgreSQL with pgvector for semantic search. Any MCP-compatible AI tool (OpenClaw, Claude, ChatGPT, Cursor) can read and write to your knowledge base.

## Features

- **Semantic search** via pgvector embeddings — find thoughts by meaning, not keywords
- **Configurable embeddings** — Ollama (local/free), OpenAI (OAuth or API key), or OpenRouter
- **4 core MCP tools** — capture, search, browse, and stats
- **6 extensions** — Household Knowledge, Home Maintenance, Family Calendar, Meal Planning, Professional CRM, Job Hunt Pipeline
- **Capture integrations** — Slack, Discord, and REST API
- **Multi-user support** with Row-Level Security
- **OpenAI OAuth PKCE** — authenticate without raw API keys

## Quick Start

```bash
# 1. Clone and configure
cp .env.example .env
# Edit .env with your Ollama server IP, API key, etc.

# 2. Start services
docker compose up -d

# 3. Connect from OpenClaw
# Add to ~/.openclaw/openclaw.json:
# {
#   "mcpServers": {
#     "open-mind": {
#       "command": "npx",
#       "args": ["-y", "mcp-remote", "http://YOUR_UNRAID_IP:3100/mcp"],
#       "env": { "MCP_AUTH_TOKEN": "your-api-key" }
#     }
#   }
# }
```

## Architecture

```
OpenClaw ◄──MCP──► Express:3100 ◄──► PostgreSQL+pgvector
                        │
                   Ollama / OpenAI / OpenRouter
```

## Configuration

See `.env.example` for all options. Key settings:

| Variable | Description |
|----------|-------------|
| `EMBEDDING_PROVIDER` | `ollama`, `openai`, or `openrouter` |
| `OLLAMA_BASE_URL` | Your Ollama server URL |
| `API_KEY` | Bearer token for MCP authentication |
| `ENABLED_EXTENSIONS` | Comma-separated list of extensions to load |

## License

MIT
