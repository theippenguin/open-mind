import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withUserContext } from '../../db/client.js';

export function registerListAgents(
  server: McpServer,
  databaseUrl: string,
  getUserId: () => string,
) {
  server.tool(
    'list_agents',
    'List all agents that have stored memories, with thought counts and last activity. Use this to see which agents are active and what they have been working on.',
    {},
    async () => {
      const userId = getUserId();

      const results = await withUserContext(databaseUrl, userId, async (client) => {
        const result = await client.query(
          `SELECT
             COALESCE(agent_name, 'unknown') AS agent_name,
             COUNT(*) AS thought_count,
             MAX(created_at) AS last_active,
             MIN(created_at) AS first_active
           FROM thoughts
           WHERE user_id = $1
           GROUP BY agent_name
           ORDER BY MAX(created_at) DESC`,
          [userId]
        );
        return result.rows;
      });

      if (results.length === 0) {
        return {
          content: [{ type: 'text' as const, text: 'No agents have stored any memories yet.' }],
        };
      }

      const formatted = results.map((r: any) => {
        return `• ${r.agent_name}: ${r.thought_count} thought(s), last active ${new Date(r.last_active).toLocaleDateString()}, first active ${new Date(r.first_active).toLocaleDateString()}`;
      }).join('\n');

      return {
        content: [{
          type: 'text' as const,
          text: `Active agents (${results.length}):\n\n${formatted}`,
        }],
      };
    }
  );
}
