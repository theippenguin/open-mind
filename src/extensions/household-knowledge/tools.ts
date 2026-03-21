import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withUserContext } from '../../db/client.js';

export function registerTools(
  server: McpServer,
  databaseUrl: string,
  getUserId: () => string,
) {
  // ── add_household_item ──────────────────────────────────────
  server.tool(
    'add_household_item',
    'Add an item to your household knowledge base (appliances, furniture, documents, supplies, etc.)',
    {
      name: z.string().describe('Name of the item'),
      category: z.string().optional().describe('Category (e.g. appliance, furniture, document, tool)'),
      location: z.string().optional().describe('Where the item is located (e.g. garage, kitchen cabinet)'),
      details: z.record(z.string(), z.any()).optional().describe('Structured details as key-value pairs (model number, purchase date, warranty info, etc.)'),
      notes: z.string().optional().describe('Free-form notes about the item'),
    },
    async ({ name, category, location, details, notes }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO household_items (user_id, name, category, location, details, notes)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, name`,
          [userId, name, category ?? null, location ?? null, JSON.stringify(details ?? {}), notes ?? null],
        );
        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Added household item "${result.name}" (${result.id}).` }],
      };
    },
  );

  // ── search_household_items ──────────────────────────────────
  server.tool(
    'search_household_items',
    'Search household items by name, category, or location using text matching.',
    {
      query: z.string().optional().describe('Text to search for in name, category, location, and notes'),
      category: z.string().optional().describe('Filter by exact category'),
      location: z.string().optional().describe('Filter by exact location'),
    },
    async ({ query, category, location }) => {
      const userId = getUserId();
      const items = await withUserContext(databaseUrl, userId, async (client) => {
        const conditions: string[] = ['user_id = $1'];
        const params: unknown[] = [userId];
        let idx = 2;

        if (query) {
          conditions.push(`(name ILIKE $${idx} OR category ILIKE $${idx} OR location ILIKE $${idx} OR notes ILIKE $${idx})`);
          params.push(`%${query}%`);
          idx++;
        }
        if (category) {
          conditions.push(`category = $${idx}`);
          params.push(category);
          idx++;
        }
        if (location) {
          conditions.push(`location = $${idx}`);
          params.push(location);
          idx++;
        }

        const res = await client.query(
          `SELECT id, name, category, location, details, notes, created_at, updated_at
           FROM household_items
           WHERE ${conditions.join(' AND ')}
           ORDER BY updated_at DESC
           LIMIT 50`,
          params,
        );
        return res.rows;
      });

      return {
        content: [{ type: 'text' as const, text: items.length ? JSON.stringify(items, null, 2) : 'No household items found matching your search.' }],
      };
    },
  );

  // ── get_household_item ──────────────────────────────────────
  server.tool(
    'get_household_item',
    'Get a specific household item by its ID.',
    {
      id: z.string().uuid().describe('The household item ID'),
    },
    async ({ id }) => {
      const userId = getUserId();
      const item = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `SELECT id, name, category, location, details, notes, created_at, updated_at
           FROM household_items
           WHERE id = $1 AND user_id = $2`,
          [id, userId],
        );
        return res.rows[0] ?? null;
      });

      if (!item) {
        return { content: [{ type: 'text' as const, text: `Household item ${id} not found.` }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(item, null, 2) }] };
    },
  );

  // ── update_household_item ───────────────────────────────────
  server.tool(
    'update_household_item',
    'Update fields on an existing household item.',
    {
      id: z.string().uuid().describe('The household item ID'),
      name: z.string().optional().describe('Updated name'),
      category: z.string().optional().describe('Updated category'),
      location: z.string().optional().describe('Updated location'),
      details: z.record(z.string(), z.any()).optional().describe('Updated details (replaces existing)'),
      notes: z.string().optional().describe('Updated notes'),
    },
    async ({ id, name, category, location, details, notes }) => {
      const userId = getUserId();
      const updated = await withUserContext(databaseUrl, userId, async (client) => {
        const sets: string[] = [];
        const params: unknown[] = [];
        let idx = 1;

        if (name !== undefined) { sets.push(`name = $${idx}`); params.push(name); idx++; }
        if (category !== undefined) { sets.push(`category = $${idx}`); params.push(category); idx++; }
        if (location !== undefined) { sets.push(`location = $${idx}`); params.push(location); idx++; }
        if (details !== undefined) { sets.push(`details = $${idx}`); params.push(JSON.stringify(details)); idx++; }
        if (notes !== undefined) { sets.push(`notes = $${idx}`); params.push(notes); idx++; }

        if (sets.length === 0) {
          return null;
        }

        sets.push(`updated_at = NOW()`);

        const res = await client.query(
          `UPDATE household_items SET ${sets.join(', ')} WHERE id = $${idx} AND user_id = $${idx + 1} RETURNING id, name`,
          [...params, id, userId],
        );
        return res.rows[0] ?? null;
      });

      if (!updated) {
        return { content: [{ type: 'text' as const, text: `Household item ${id} not found or no fields to update.` }] };
      }
      return { content: [{ type: 'text' as const, text: `Updated household item "${updated.name}" (${updated.id}).` }] };
    },
  );

  // ── delete_household_item ───────────────────────────────────
  server.tool(
    'delete_household_item',
    'Delete a household item by ID.',
    {
      id: z.string().uuid().describe('The household item ID to delete'),
    },
    async ({ id }) => {
      const userId = getUserId();
      const deleted = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `DELETE FROM household_items WHERE id = $1 AND user_id = $2 RETURNING id, name`,
          [id, userId],
        );
        return res.rows[0] ?? null;
      });

      if (!deleted) {
        return { content: [{ type: 'text' as const, text: `Household item ${id} not found.` }] };
      }
      return { content: [{ type: 'text' as const, text: `Deleted household item "${deleted.name}" (${deleted.id}).` }] };
    },
  );
}
