#!/bin/bash
# Open Mind Skill Setup
# Configures the MCP server connection in OpenClaw

set -e

echo "🧠 Open Mind — Skill Setup"
echo "=========================="
echo ""

# Check for required env vars
if [ -z "$OPEN_MIND_URL" ]; then
  read -p "Enter your Open Mind server URL (e.g. http://192.168.1.100:3100): " OPEN_MIND_URL
fi

if [ -z "$OPEN_MIND_API_KEY" ]; then
  read -p "Enter your Open Mind API key: " OPEN_MIND_API_KEY
fi

# Validate URL
if ! curl -sf "${OPEN_MIND_URL}/health" > /dev/null 2>&1; then
  echo "⚠️  Warning: Could not reach ${OPEN_MIND_URL}/health"
  echo "   Make sure your Open Mind server is running."
  echo ""
fi

# Detect config file location
OPENCLAW_CONFIG="${HOME}/.openclaw/config.json"
if [ ! -f "$OPENCLAW_CONFIG" ]; then
  OPENCLAW_CONFIG="${HOME}/.openclaw/openclaw.json"
fi

echo ""
echo "Add the following to your OpenClaw config (${OPENCLAW_CONFIG}):"
echo ""
echo "  \"mcpServers\": {"
echo "    \"open-mind\": {"
echo "      \"command\": \"npx\","
echo "      \"args\": [\"-y\", \"mcp-remote\", \"${OPEN_MIND_URL}/mcp\"],"
echo "      \"env\": {"
echo "        \"MCP_AUTH_TOKEN\": \"${OPEN_MIND_API_KEY}\""
echo "      }"
echo "    }"
echo "  }"
echo ""
echo "Then set these environment variables (e.g. in ~/.zshrc or ~/.bashrc):"
echo ""
echo "  export OPEN_MIND_URL=\"${OPEN_MIND_URL}\""
echo "  export OPEN_MIND_API_KEY=\"${OPEN_MIND_API_KEY}\""
echo ""
echo "Finally, restart OpenClaw:"
echo "  openclaw gateway restart"
echo ""
echo "✅ Done! The open-mind skill will be active in your next conversation."
