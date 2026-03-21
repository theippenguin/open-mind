import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withUserContext } from '../../db/client.js';

export function registerListThoughts(
  server: McpServer,
  databaseUrl: string,
  getUserId: () => string,
) {
  server.tool(
    'list_thoughts',
    'Browse your recent thoughts chronologically. Filter by type, source, or date range.',
    {
      limit: z.number().min(1).max(100).optional().describe('Max results (default 20)'),
      offset: z.number().min(0).optional().describe('Skip N results for pagination'),
      thought_type: z.string().optional().describe('Filter by type: note, idea, task, question, observation, reference'),
      source: z.string().optional().describe('Filter by source: mcp, slack, discord, api'),
      since: z.string().optional().describe('Only thoughts after this date (ISO format, e.g. 2024-01-01)'),
      until: z.string().optional().describe('Only thoughts before this date (ISO format)'),
      agent_name: z.string().optional().describe('Filter by agent name. Use "all" to list all agents. Omit to list only your own.'),
    },
    async ({ limit, offset, thought_type, source, since, until, agent_name }) => {
      const userId = getUserId();

      const conditions: string[] = ['user_id = $1'];
      const params: any[] = [userId];
      let paramIdx = 2;

      if (thought_type) {
        conditions.push(`thought_type = $${paramIdx++}`);
        params.push(thought_type);
      }
      if (source) {
        conditions.push(`source = $${paramIdx++}`);
        params.push(source);
      }
      if (since) {
        conditions.push(`created_at >= $${paramIdx++}`);
        params.push(since);
      }
      if (until) {
        conditions.push(`created_at <= $${paramIdx++}`);
        params.push(until);
      }
      if (agent_name && agent_name !== 'all') {
        conditions.push(`agent_name = $${paramIdx++}`);
        params.push(agent_name);
      }

      const where = conditions.join(' AND ');
      const lim = limit ?? 20;
      const off = offset ?? 0;

      const results = await withUserContext(databaseUrl, userId, async (client) => {
        const result = await client.query(
          `SELECT id, content, thought_type, source, metadata, is_processed, created_at, agent_name
           FROM thoughts
           WHERE ${where}
           ORDER BY created_at DESC
           LIMIT $${paramIdx++} OFFSET $${paramIdx++}`,
          [...params, lim, off]
        );
        return result.rows;
      });

      if (results.length === 0) {
        return {
          content: [{ type: 'text' as const, text: 'No thoughts found matching the criteria.' }],
        };
      }

      const formatted = results.map((r: any, i: number) => {
        const meta = typeof r.metadata === 'string' ? JSON.parse(r.metadata) : r.metadata;
        const topics = meta?.topics?.length ? ` [${meta.topics.join(', ')}]` : '';
        const processed = r.is_processed ? '' : ' (processing...)';
        const agent = r.agent_name ? ` | Agent: ${r.agent_name}` : '';
        return `${off + i + 1}. ${r.content}\n   Type: ${r.thought_type ?? 'unknown'} | Source: ${r.source}${agent} | ${new Date(r.created_at).toLocaleDateString()}${topics}${processed}`;
      }).join('\n\n');

      return {
        content: [{
          type: 'text' as const,
          text: `Showing ${results.length} thought(s) (offset ${off}):\n\n${formatted}`,
        }],
      };
    }
  );
}
