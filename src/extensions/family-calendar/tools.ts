import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withUserContext } from '../../db/client.js';

export function registerTools(
  server: McpServer,
  databaseUrl: string,
  getUserId: () => string,
) {
  // ── add_calendar_event ──────────────────────────────────────
  server.tool(
    'add_calendar_event',
    'Add an event to the family calendar.',
    {
      title: z.string().describe('Event title'),
      start_time: z.string().describe('Start time (ISO 8601 datetime string)'),
      end_time: z.string().optional().describe('End time (ISO 8601 datetime string)'),
      location: z.string().optional().describe('Event location'),
      description: z.string().optional().describe('Event description'),
      category: z.string().optional().describe('Category (e.g. school, medical, sports, social, work, holiday)'),
      participants: z.array(z.string()).optional().describe('List of participant names'),
      all_day: z.boolean().optional().describe('Whether this is an all-day event'),
      recurrence: z.string().optional().describe('Recurrence rule (e.g. "weekly", "monthly", "every 2 weeks")'),
    },
    async ({ title, start_time, end_time, location, description, category, participants, all_day, recurrence }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO calendar_events
             (user_id, title, start_time, end_time, location, description, category, participants, all_day, recurrence)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id, title, start_time`,
          [
            userId, title, start_time, end_time ?? null,
            location ?? null, description ?? null, category ?? null,
            participants ?? null, all_day ?? false, recurrence ?? null,
          ],
        );
        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Created calendar event "${result.title}" on ${result.start_time} (${result.id}).` }],
      };
    },
  );

  // ── list_calendar_events ────────────────────────────────────
  server.tool(
    'list_calendar_events',
    'List calendar events within a date range, optionally filtered by category.',
    {
      start_date: z.string().describe('Range start date (YYYY-MM-DD or ISO 8601)'),
      end_date: z.string().describe('Range end date (YYYY-MM-DD or ISO 8601)'),
      category: z.string().optional().describe('Filter by category'),
    },
    async ({ start_date, end_date, category }) => {
      const userId = getUserId();
      const events = await withUserContext(databaseUrl, userId, async (client) => {
        const conditions: string[] = [
          'user_id = $1',
          'start_time >= $2::timestamptz',
          'start_time < $3::timestamptz',
        ];
        const params: unknown[] = [userId, start_date, end_date];
        let idx = 4;

        if (category) {
          conditions.push(`category = $${idx}`);
          params.push(category);
          idx++;
        }

        const res = await client.query(
          `SELECT id, title, description, location, start_time, end_time, all_day,
                  recurrence, category, participants, created_at
           FROM calendar_events
           WHERE ${conditions.join(' AND ')}
           ORDER BY start_time ASC
           LIMIT 200`,
          params,
        );
        return res.rows;
      });

      if (events.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No calendar events found in the specified range.' }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(events, null, 2) }] };
    },
  );

  // ── update_calendar_event ───────────────────────────────────
  server.tool(
    'update_calendar_event',
    'Update fields on an existing calendar event.',
    {
      id: z.string().uuid().describe('The calendar event ID'),
      title: z.string().optional().describe('Updated title'),
      start_time: z.string().optional().describe('Updated start time (ISO 8601)'),
      end_time: z.string().optional().describe('Updated end time (ISO 8601)'),
      location: z.string().optional().describe('Updated location'),
      description: z.string().optional().describe('Updated description'),
      category: z.string().optional().describe('Updated category'),
      participants: z.array(z.string()).optional().describe('Updated participants list'),
      all_day: z.boolean().optional().describe('Updated all-day flag'),
      recurrence: z.string().optional().describe('Updated recurrence'),
    },
    async ({ id, title, start_time, end_time, location, description, category, participants, all_day, recurrence }) => {
      const userId = getUserId();
      const updated = await withUserContext(databaseUrl, userId, async (client) => {
        const sets: string[] = [];
        const params: unknown[] = [];
        let idx = 1;

        if (title !== undefined) { sets.push(`title = $${idx}`); params.push(title); idx++; }
        if (start_time !== undefined) { sets.push(`start_time = $${idx}`); params.push(start_time); idx++; }
        if (end_time !== undefined) { sets.push(`end_time = $${idx}`); params.push(end_time); idx++; }
        if (location !== undefined) { sets.push(`location = $${idx}`); params.push(location); idx++; }
        if (description !== undefined) { sets.push(`description = $${idx}`); params.push(description); idx++; }
        if (category !== undefined) { sets.push(`category = $${idx}`); params.push(category); idx++; }
        if (participants !== undefined) { sets.push(`participants = $${idx}`); params.push(participants); idx++; }
        if (all_day !== undefined) { sets.push(`all_day = $${idx}`); params.push(all_day); idx++; }
        if (recurrence !== undefined) { sets.push(`recurrence = $${idx}`); params.push(recurrence); idx++; }

        if (sets.length === 0) return null;

        sets.push(`updated_at = NOW()`);

        const res = await client.query(
          `UPDATE calendar_events SET ${sets.join(', ')} WHERE id = $${idx} AND user_id = $${idx + 1} RETURNING id, title`,
          [...params, id, userId],
        );
        return res.rows[0] ?? null;
      });

      if (!updated) {
        return { content: [{ type: 'text' as const, text: `Calendar event ${id} not found or no fields to update.` }] };
      }
      return { content: [{ type: 'text' as const, text: `Updated calendar event "${updated.title}" (${updated.id}).` }] };
    },
  );

  // ── delete_calendar_event ───────────────────────────────────
  server.tool(
    'delete_calendar_event',
    'Delete a calendar event by ID.',
    {
      id: z.string().uuid().describe('The calendar event ID to delete'),
    },
    async ({ id }) => {
      const userId = getUserId();
      const deleted = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `DELETE FROM calendar_events WHERE id = $1 AND user_id = $2 RETURNING id, title`,
          [id, userId],
        );
        return res.rows[0] ?? null;
      });

      if (!deleted) {
        return { content: [{ type: 'text' as const, text: `Calendar event ${id} not found.` }] };
      }
      return { content: [{ type: 'text' as const, text: `Deleted calendar event "${deleted.title}" (${deleted.id}).` }] };
    },
  );
}
