---
name: open-mind
description: >
  Persistent personal knowledge base powered by semantic search. Capture thoughts,
  ideas, tasks, and observations — then find them later by meaning, not keywords.
  Includes extensions for household knowledge, home maintenance, family calendar,
  meal planning, professional CRM, and job hunt tracking. Use this skill whenever
  the user wants to remember something, recall information, track contacts, plan
  meals, manage home maintenance, or search their personal knowledge base.
version: 1.0.0
license: MIT
metadata:
  author: theippenguin
  homepage: https://github.com/theippenguin/open-mind
  openclaw:
    emoji: "🧠"
    primaryEnv: OPEN_MIND_API_KEY
    requires:
      env:
        - OPEN_MIND_URL
        - OPEN_MIND_API_KEY
    os:
      - darwin
      - linux
      - win32
---

# Open Mind — Personal Knowledge Infrastructure

You have access to Open Mind, a persistent personal knowledge base with semantic search.
It stores thoughts in PostgreSQL with vector embeddings so you can find information by
meaning, not just keywords.

## MCP Server Connection

This skill connects to a self-hosted Open Mind MCP server. The user has configured:
- **Server URL**: Available via the `OPEN_MIND_URL` environment variable
- **API Key**: Available via the `OPEN_MIND_API_KEY` environment variable

The MCP server exposes tools at the `/mcp` endpoint using Streamable HTTP transport.

## Core Tools — When and How to Use Them

### `capture_thought`
**When to use:** The user says something worth remembering — a fact, idea, decision,
observation, preference, or piece of information they may want later. Also use this
proactively when the user shares information that seems important to preserve.

**Parameters:**
- `content` (required) — The thought text. Be descriptive; this is what gets embedded for search.
- `source` (optional) — Where it came from: `mcp`, `slack`, `discord`, `api`. Default: `mcp`.
- `thought_type` (optional) — Classification: `note`, `idea`, `task`, `question`, `observation`, `reference`.

**Tips:**
- Capture the full context, not just fragments. "Sarah prefers the 2pm slot for standups" is better than "2pm standups".
- If the user asks you to "remember" something, always use this tool.
- Metadata (topics, people, action items) is extracted automatically — you don't need to provide it.

### `search_thoughts`
**When to use:** The user asks about something they previously stored, wants to recall
information, or asks "do I have anything about X?" or "what did I say about Y?".
Also use this to check for existing context before answering questions.

**Parameters:**
- `query` (required) — Natural language search. "career goals", "paint colors for kitchen", "meeting with Sarah".
- `limit` (optional) — Max results, default 10.
- `threshold` (optional) — Similarity threshold 0-1, default 0.7. Lower = more results, less precise.
- `thought_type` (optional) — Filter: `note`, `idea`, `task`, `question`, `observation`, `reference`.
- `topic` (optional) — Filter by topic keyword.

**Tips:**
- Semantic search finds meaning, not keywords. "career changes" will match "thinking about leaving my job".
- If the first search returns nothing, try lowering the threshold to 0.5 or rephrasing.
- Use topic/type filters to narrow results when the user is specific.

### `list_thoughts`
**When to use:** The user wants to browse recent thoughts chronologically, see what
they've captured lately, or filter by date range or type.

**Parameters:**
- `limit` (optional) — Max results, default 20.
- `offset` (optional) — For pagination.
- `thought_type` (optional) — Filter by type.
- `source` (optional) — Filter by source.
- `since` (optional) — ISO date, only thoughts after this date.
- `until` (optional) — ISO date, only thoughts before this date.

### `thought_stats`
**When to use:** The user asks "how many thoughts do I have?", "what topics come up
most?", or wants an overview of their knowledge base.

**Parameters:** None.

## Extension Tools

### Household Knowledge (`household-knowledge`)

Use these when the user asks about items in their home — paint colors, appliance models,
where things are stored, product details.

- `add_household_item` — Store info about a household item (name, category, location, details, notes)
- `search_household_items` — Find items by name, category, or location
- `get_household_item` — Get full details for a specific item
- `update_household_item` — Update item details
- `delete_household_item` — Remove an item

**Example triggers:** "What color did we paint the bedroom?", "Where's the manual for the dishwasher?",
"Remember the fridge model number is XYZ123"

### Home Maintenance (`home-maintenance`)

Use these when the user talks about home repairs, maintenance schedules, or contractor work.

- `add_maintenance_task` — Create a maintenance task (title, category, priority, recurrence, due date, cost estimate)
- `list_maintenance_tasks` — List tasks with filters (status, category, due date range)
- `complete_maintenance_task` — Mark a task done, log to history, auto-advance the next due date
- `get_due_maintenance` — Get tasks due within N days

**Example triggers:** "What maintenance is due this month?", "The HVAC filter was changed today",
"Remind me to service the furnace every 6 months"

### Family Calendar (`family-calendar`)

Use these for scheduling, events, and family coordination.

- `add_calendar_event` — Add an event (title, date/time, location, category, participants, recurrence)
- `list_calendar_events` — List events in a date range, optionally filter by category
- `update_calendar_event` — Change event details
- `delete_calendar_event` — Remove an event

**Example triggers:** "What's on the calendar this weekend?", "Add soccer practice Tuesdays at 4pm",
"When is the dentist appointment?"

### Meal Planning (`meal-planning`)

Use these when the user discusses recipes, meal plans, or grocery lists.

- `add_recipe` — Save a recipe (name, ingredients, instructions, tags, prep/cook time, servings)
- `search_recipes` — Find recipes by name, tags, ingredients, or max time
- `plan_meal` — Assign a recipe or custom meal to a date and meal type
- `get_meal_plan` — View the meal plan for a date range
- `add_grocery_item` — Add to the grocery list
- `get_grocery_list` — View unpurchased grocery items
- `mark_purchased` — Check off a grocery item

**Example triggers:** "What's for dinner this week?", "Save this recipe for chicken tikka masala",
"Add milk to the grocery list", "Find me a quick vegetarian recipe"

### Professional CRM (`professional-crm`)

Use these when the user mentions professional contacts, networking, or business relationships.

- `add_contact` — Add a professional contact (name, company, title, email, phone, linkedin, tags, notes)
- `search_contacts` — Find contacts by name, company, or tags
- `log_interaction` — Record a meeting, call, email, or other interaction with a contact
- `get_contact_history` — View a contact's full profile and interaction timeline
- `create_opportunity` — Track a business opportunity or deal
- `get_follow_ups_due` — See contacts that need follow-up
- `link_thought_to_contact` — Connect a captured thought to a CRM contact

**Example triggers:** "I met Sarah from Acme Corp at the conference", "Log that I had coffee with John",
"Who do I need to follow up with?", "What's the status of the deal with BigCo?"

### Job Hunt Pipeline (`job-hunt-pipeline`)

Use these when the user is tracking job applications, interviews, or career opportunities.

- `add_job_application` — Track a new application (company, role, URL, stage, salary, location, remote policy)
- `list_applications` — List applications with optional stage filter
- `update_application_stage` — Move an application to a new stage
- `add_interview` — Schedule an interview (type, date, interviewers, prep notes)
- `update_interview` — Add post-interview notes and outcome
- `get_pipeline_summary` — Overview of all applications by stage

**Example triggers:** "I applied to the SRE role at Google", "Move the Stripe application to interview stage",
"I have a phone screen with Meta on Friday", "Show me my job hunt pipeline"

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
