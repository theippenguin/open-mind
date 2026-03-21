import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withUserContext } from '../../db/client.js';

export function registerThoughtStats(
  server: McpServer,
  databaseUrl: string,
  getUserId: () => string,
) {
  server.tool(
    'thought_stats',
    'Get statistics about your knowledge base: total thoughts, breakdown by type/source, top topics, and more.',
    {},
    async () => {
      const userId = getUserId();

      const stats = await withUserContext(databaseUrl, userId, async (client) => {
        const result = await client.query('SELECT thought_stats($1) as stats', [userId]);
        return result.rows[0].stats;
      });

      const s = typeof stats === 'string' ? JSON.parse(stats) : stats;

      let text = `Knowledge Base Statistics:\n\n`;
      text += `Total thoughts: ${s.total_count ?? 0}\n`;
      text += `Embedded: ${s.embedded_count ?? 0}\n`;
      text += `Pending processing: ${s.unprocessed_count ?? 0}\n`;
      text += `Date range: ${s.earliest ? new Date(s.earliest).toLocaleDateString() : 'N/A'} - ${s.latest ? new Date(s.latest).toLocaleDateString() : 'N/A'}\n`;

      if (s.by_type && Object.keys(s.by_type).length > 0) {
        text += `\nBy type:\n`;
        for (const [type, count] of Object.entries(s.by_type)) {
          text += `  ${type}: ${count}\n`;
        }
      }

      if (s.by_source && Object.keys(s.by_source).length > 0) {
        text += `\nBy source:\n`;
        for (const [source, count] of Object.entries(s.by_source)) {
          text += `  ${source}: ${count}\n`;
        }
      }

      if (s.by_agent && Object.keys(s.by_agent).length > 0) {
        text += `\nBy agent:\n`;
        for (const [agent, count] of Object.entries(s.by_agent)) {
          text += `  ${agent}: ${count}\n`;
        }
      }

      if (s.top_topics && s.top_topics.length > 0) {
        text += `\nTop topics: ${s.top_topics.join(', ')}\n`;
      }

      return {
        content: [{ type: 'text' as const, text }],
      };
    }
  );
}
