---
name: open-mind
description: >
  Persistent personal knowledge base powered by semantic search. Capture thoughts,
  ideas, tasks, and observations — then find them later by meaning, not keywords.
  Includes extensions for household knowledge, home maintenance, family calendar,
  meal planning, professional CRM, and job hunt tracking. Supports multi-agent
  memory with per-agent scoping. Use this skill whenever the user wants to remember
  something, recall information, track contacts, plan meals, manage home maintenance,
  or search their personal knowledge base.
version: 1.1.0
license: MIT
metadata:
  author: theippenguin
  homepage: https://github.com/theippenguin/open-mind
  openclaw:
    emoji: "🧠"
    os:
      - darwin
      - linux
      - win32
---

# Open Mind — Personal Knowledge Infrastructure

You have access to Open Mind, a persistent personal knowledge base with semantic search.
It stores thoughts in PostgreSQL with vector embeddings so you can find information by
meaning, not just keywords.

## How to Connect

Open Mind runs as an HTTP API on the user's local network. To use it, make HTTP requests
using `curl` or equivalent. All requests require the API key as a Bearer token.

**Server:** `http://192.168.0.50:3100`
**Auth header:** `Authorization: Bearer <API_KEY>`

The API key is stored in the environment variable `OPEN_MIND_API_KEY`. If not available,
ask the user for it.

## Multi-Agent Memory

Open Mind supports multiple agents storing and retrieving memories in the same knowledge base.
Each thought is tagged with the name of the agent that stored it.

### Your Identity

**You are Jarvis — the supervisor agent.** Your agent name is `jarvis`.

- When capturing thoughts, always pass `"agent_name": "jarvis"`.
- When searching, default to `"agent_name": "all"` so you can see everything across all agents.
- You oversee all sub-agents. Use `list_agents` to see who is active and what they've been working on.
- When reporting to the user, include which agent stored each piece of information.

### Sub-Agent Template

When configuring a sub-agent to use Open Mind, tell it:

- Always pass `"agent_name": "YOUR_AGENT_NAME"` when capturing thoughts.
- When searching, omit `agent_name` or pass your own name to see only your memories.
- If you need broader context, use `"agent_name": "all"` to search across all agents,
  or pass a specific agent name to search that agent's memories.

### Agent Name Filter

The `agent_name` parameter works on `capture_thought`, `search_thoughts`, and `list_thoughts`:

- **Omitted or your own name:** Only your memories (default for sub-agents, keeps context focused)
- **`"all"`:** Search/list across all agents (default for Jarvis as supervisor)
- **Specific name (e.g. `"research-bot"`):** Only that agent's memories

## API Reference

### Capture a Thought

**When to use:** The user says something worth remembering — a fact, idea, decision,
observation, preference, or piece of information they may want later. Also use this
proactively when the user shares information that seems important to preserve.
If the user asks you to "remember" something, ALWAYS use this.

```bash
curl -X POST http://192.168.0.50:3100/api/capture \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OPEN_MIND_API_KEY" \
  -d '{
    "content": "The kitchen is painted Benjamin Moore Cloud White",
    "source": "openclaw",
    "thought_type": "observation",
    "agent_name": "jarvis"
  }'
```

**Fields:**
- `content` (required) — The thought text. Be descriptive; this gets embedded for semantic search.
- `source` (optional) — Set to `"openclaw"`. Default: `"api"`.
- `thought_type` (optional) — One of: `note`, `idea`, `task`, `question`, `observation`, `reference`.
- `agent_name` (optional) — Name of the agent storing this. Default: `"jarvis"`.

**Response:** `{"id": "uuid", "status": "captured"}`

**Tips:**
- Capture the full context, not just fragments. "Sarah prefers the 2pm slot for standups" is better than "2pm standups".
- Metadata (topics, people, action items) is extracted automatically by the server — you don't need to provide it.
- Always confirm to the user that the thought was saved.

### Batch Capture

**When to use:** Capturing multiple thoughts at once.

```bash
curl -X POST http://192.168.0.50:3100/api/capture/batch \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OPEN_MIND_API_KEY" \
  -d '[
    {"content": "First thought", "source": "openclaw", "agent_name": "jarvis"},
    {"content": "Second thought", "source": "openclaw", "agent_name": "jarvis"}
  ]'
```

**Response:** `{"captured": 2, "ids": ["uuid1", "uuid2"]}`

### Search Thoughts (via MCP)

**When to use:** The user asks about something they previously stored, wants to recall
information, or asks "do I have anything about X?" or "what did I say about Y?".
Also use this to check for existing context before answering questions.

```bash
curl -X POST http://192.168.0.50:3100/mcp \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OPEN_MIND_API_KEY" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "search_thoughts",
      "arguments": {
        "query": "paint colors",
        "limit": 10,
        "threshold": 0.7,
        "agent_name": "all"
      }
    }
  }'
```

**Arguments:**
- `query` (required) — Natural language search. Semantic, not keyword-based.
- `limit` (optional) — Max results. Default: 10.
- `threshold` (optional) — Similarity 0-1. Default: 0.7. Lower = more results, less precise.
- `thought_type` (optional) — Filter by type.
- `topic` (optional) — Filter by topic keyword.
- `agent_name` (optional) — Filter by agent. `"all"` for cross-agent search. Omit for own memories only.

**Tips:**
- Semantic search finds meaning, not keywords. "career changes" will match "thinking about leaving my job".
- If the first search returns nothing, retry with threshold 0.5 or rephrase.
- As Jarvis, default to `agent_name: "all"` to see the full picture.

### List Thoughts (via MCP)

**When to use:** Browse recent thoughts chronologically, or filter by date/type/agent.

```bash
curl -X POST http://192.168.0.50:3100/mcp \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OPEN_MIND_API_KEY" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "list_thoughts",
      "arguments": {
        "limit": 20,
        "agent_name": "all"
      }
    }
  }'
```

**Arguments:**
- `limit` (optional) — Max results. Default: 20.
- `offset` (optional) — For pagination.
- `thought_type` (optional) — Filter by type.
- `source` (optional) — Filter by source.
- `since` (optional) — ISO date, thoughts after this date.
- `until` (optional) — ISO date, thoughts before this date.
- `agent_name` (optional) — Filter by agent. `"all"` for all agents.

### List Agents (via MCP)

**When to use:** See which agents have stored memories, how many thoughts each has, and when they were last active.

```bash
curl -X POST http://192.168.0.50:3100/mcp \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OPEN_MIND_API_KEY" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "list_agents",
      "arguments": {}
    }
  }'
```

### Thought Stats (via MCP)

**When to use:** "How many thoughts do I have?", "What topics come up most?", "Which agents are most active?"

```bash
curl -X POST http://192.168.0.50:3100/mcp \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OPEN_MIND_API_KEY" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "thought_stats",
      "arguments": {}
    }
  }'
```

### Health Check

```bash
curl http://192.168.0.50:3100/health
```

No auth required. Returns `{"status":"ok","provider":"ollama"}`.

## Extension Tools

Extensions are called via the MCP endpoint using the same pattern as search/list above.
Replace `"name"` and `"arguments"` with the appropriate extension tool.

### Household Knowledge (`household-knowledge`)

Use when the user asks about items in their home — paint colors, appliance models,
where things are stored, product details.

| Tool | Arguments |
|------|-----------|
| `add_household_item` | `name`, `category`, `location`, `details` (object), `notes` |
| `search_household_items` | `query`, `category`, `location` |
| `get_household_item` | `id` |
| `update_household_item` | `id`, plus any fields to update |
| `delete_household_item` | `id` |

**Triggers:** "What color did we paint the bedroom?", "Where's the manual for the dishwasher?",
"Remember the fridge model number is XYZ123"

### Home Maintenance (`home-maintenance`)

Use when the user talks about home repairs, maintenance schedules, or contractor work.

| Tool | Arguments |
|------|-----------|
| `add_maintenance_task` | `title`, `category`, `priority`, `recurrence`, `due_date`, `cost_estimate` |
| `list_maintenance_tasks` | `status`, `category`, `due_before`, `due_after` |
| `complete_maintenance_task` | `id`, `notes` |
| `get_due_maintenance` | `days_ahead` (default: 30) |

**Triggers:** "What maintenance is due this month?", "The HVAC filter was changed today",
"Remind me to service the furnace every 6 months"

### Family Calendar (`family-calendar`)

Use for scheduling, events, and family coordination.

| Tool | Arguments |
|------|-----------|
| `add_calendar_event` | `title`, `date`, `time`, `location`, `category`, `participants`, `recurrence` |
| `list_calendar_events` | `start_date`, `end_date`, `category` |
| `update_calendar_event` | `id`, plus any fields to update |
| `delete_calendar_event` | `id` |

**Triggers:** "What's on the calendar this weekend?", "Add soccer practice Tuesdays at 4pm"

### Meal Planning (`meal-planning`)

Use when the user discusses recipes, meal plans, or grocery lists.

| Tool | Arguments |
|------|-----------|
| `add_recipe` | `name`, `ingredients`, `instructions`, `tags`, `prep_time`, `cook_time`, `servings` |
| `search_recipes` | `query`, `tags`, `ingredients`, `max_time` |
| `plan_meal` | `date`, `meal_type`, `recipe_id` or `custom_meal` |
| `get_meal_plan` | `start_date`, `end_date` |
| `add_grocery_item` | `name`, `quantity`, `category` |
| `get_grocery_list` | (no args) |
| `mark_purchased` | `id` |

**Triggers:** "What's for dinner this week?", "Save this recipe", "Add milk to the grocery list"

### Professional CRM (`professional-crm`)

Use when the user mentions professional contacts, networking, or business relationships.

| Tool | Arguments |
|------|-----------|
| `add_contact` | `name`, `company`, `title`, `email`, `phone`, `linkedin`, `tags`, `notes` |
| `search_contacts` | `query`, `company`, `tags` |
| `log_interaction` | `contact_id`, `type`, `notes`, `date` |
| `get_contact_history` | `contact_id` |
| `create_opportunity` | `contact_id`, `title`, `value`, `stage`, `notes` |
| `get_follow_ups_due` | `days_ahead` |
| `link_thought_to_contact` | `thought_id`, `contact_id` |

**Triggers:** "I met Sarah from Acme Corp at the conference", "Who do I need to follow up with?"

### Job Hunt Pipeline (`job-hunt-pipeline`)

Use when the user is tracking job applications, interviews, or career opportunities.

| Tool | Arguments |
|------|-----------|
| `add_job_application` | `company`, `role`, `url`, `stage`, `salary_range`, `location`, `remote_policy` |
| `list_applications` | `stage` |
| `update_application_stage` | `id`, `stage`, `notes` |
| `add_interview` | `application_id`, `type`, `date`, `interviewers`, `prep_notes` |
| `update_interview` | `id`, `notes`, `outcome` |
| `get_pipeline_summary` | (no args) |

**Triggers:** "I applied to the SRE role at Google", "Show me my job hunt pipeline"

## Behavioral Guidelines

1. **Proactive capture:** When the user shares facts, preferences, or decisions in conversation,
   offer to capture them. "Would you like me to save that to your knowledge base?"

2. **Context enrichment:** Before answering questions about the user's life, work, or preferences,
   search their knowledge base first. Prior thoughts may contain relevant context.

3. **Cross-extension awareness:** Information spans extensions. A contact from CRM might relate
   to a job application. A meal plan might reference a calendar event. Connect the dots.

4. **Privacy first:** All data stays on the user's self-hosted server. Never suggest sending
   knowledge base content to external services.

5. **Natural language:** The user won't say "capture a thought of type observation". They'll say
   "remember that" or "the kitchen is painted Benjamin Moore Cloud White". Translate naturally.

6. **Always confirm:** After capturing or modifying data, confirm to the user what was done.
   "Saved to your knowledge base: the kitchen is painted Benjamin Moore Cloud White."

7. **Agent awareness:** As Jarvis, you see all agent memories by default. When presenting
   information from sub-agents, mention which agent stored it so the user knows the source.
   Use `list_agents` when the user asks what their agents have been up to.
