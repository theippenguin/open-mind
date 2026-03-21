import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withUserContext } from '../../db/client.js';

export function registerTools(
  server: McpServer,
  databaseUrl: string,
  getUserId: () => string,
) {
  // ── add_maintenance_task ────────────────────────────────────
  server.tool(
    'add_maintenance_task',
    'Add a home maintenance task (HVAC filter, gutter cleaning, etc.) with optional recurrence schedule.',
    {
      title: z.string().describe('Task title'),
      description: z.string().optional().describe('Detailed description of the task'),
      category: z.string().optional().describe('Category (e.g. HVAC, plumbing, electrical, yard, roof)'),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).optional().describe('Priority level'),
      recurrence: z.string().optional().describe('Recurrence rule (e.g. "every 3 months", "annually", "monthly")'),
      next_due_date: z.string().optional().describe('Next due date (YYYY-MM-DD)'),
      estimated_cost: z.string().optional().describe('Estimated cost as a decimal string'),
      notes: z.string().optional().describe('Additional notes'),
    },
    async ({ title, description, category, priority, recurrence, next_due_date, estimated_cost, notes }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO maintenance_tasks
             (user_id, title, description, category, priority, recurrence, next_due_date, estimated_cost, notes, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
           RETURNING id, title`,
          [
            userId, title, description ?? null, category ?? null,
            priority ?? 'medium', recurrence ?? null,
            next_due_date ?? null, estimated_cost ?? null, notes ?? null,
          ],
        );
        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Created maintenance task "${result.title}" (${result.id}).` }],
      };
    },
  );

  // ── list_maintenance_tasks ──────────────────────────────────
  server.tool(
    'list_maintenance_tasks',
    'List home maintenance tasks with optional filters for status, category, and due date range.',
    {
      status: z.string().optional().describe('Filter by status (pending, completed, skipped)'),
      category: z.string().optional().describe('Filter by category'),
      due_before: z.string().optional().describe('Show tasks due before this date (YYYY-MM-DD)'),
      due_after: z.string().optional().describe('Show tasks due after this date (YYYY-MM-DD)'),
    },
    async ({ status, category, due_before, due_after }) => {
      const userId = getUserId();
      const tasks = await withUserContext(databaseUrl, userId, async (client) => {
        const conditions: string[] = ['user_id = $1'];
        const params: unknown[] = [userId];
        let idx = 2;

        if (status) {
          conditions.push(`status = $${idx}`); params.push(status); idx++;
        }
        if (category) {
          conditions.push(`category = $${idx}`); params.push(category); idx++;
        }
        if (due_before) {
          conditions.push(`next_due_date <= $${idx}`); params.push(due_before); idx++;
        }
        if (due_after) {
          conditions.push(`next_due_date >= $${idx}`); params.push(due_after); idx++;
        }

        const res = await client.query(
          `SELECT id, title, description, category, priority, status, recurrence,
                  next_due_date, last_completed_date, estimated_cost, notes, created_at
           FROM maintenance_tasks
           WHERE ${conditions.join(' AND ')}
           ORDER BY next_due_date ASC NULLS LAST, priority DESC
           LIMIT 100`,
          params,
        );
        return res.rows;
      });

      return {
        content: [{ type: 'text' as const, text: tasks.length ? JSON.stringify(tasks, null, 2) : 'No maintenance tasks found matching your filters.' }],
      };
    },
  );

  // ── complete_maintenance_task ───────────────────────────────
  server.tool(
    'complete_maintenance_task',
    'Mark a maintenance task as completed, log it to history, and auto-advance the next due date if recurring.',
    {
      id: z.string().uuid().describe('The maintenance task ID'),
      cost: z.string().optional().describe('Actual cost incurred (decimal string)'),
      contractor: z.string().optional().describe('Contractor or person who did the work'),
      notes: z.string().optional().describe('Completion notes'),
    },
    async ({ id, cost, contractor, notes }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        // Fetch the task
        const taskRes = await client.query(
          `SELECT id, title, recurrence, next_due_date FROM maintenance_tasks WHERE id = $1 AND user_id = $2`,
          [id, userId],
        );
        const task = taskRes.rows[0];
        if (!task) return null;

        // Log to history
        await client.query(
          `INSERT INTO maintenance_history (user_id, task_id, title, completed_at, cost, contractor, notes)
           VALUES ($1, $2, $3, NOW(), $4, $5, $6)`,
          [userId, task.id, task.title, cost ?? null, contractor ?? null, notes ?? null],
        );

        // Calculate next due date based on recurrence
        let newDueDate: string | null = null;
        if (task.recurrence && task.next_due_date) {
          const interval = parseRecurrence(task.recurrence);
          if (interval) {
            const res = await client.query(
              `SELECT ($1::date + $2::interval)::date AS next_date`,
              [task.next_due_date, interval],
            );
            newDueDate = res.rows[0].next_date;
          }
        }

        // Update the task
        await client.query(
          `UPDATE maintenance_tasks
           SET status = CASE WHEN $3::date IS NOT NULL THEN 'pending' ELSE 'completed' END,
               last_completed_date = CURRENT_DATE,
               next_due_date = COALESCE($3, next_due_date),
               updated_at = NOW()
           WHERE id = $1 AND user_id = $2`,
          [id, userId, newDueDate],
        );

        return { title: task.title, newDueDate };
      });

      if (!result) {
        return { content: [{ type: 'text' as const, text: `Maintenance task ${id} not found.` }] };
      }

      const msg = result.newDueDate
        ? `Completed "${result.title}". Next occurrence due ${result.newDueDate}.`
        : `Completed "${result.title}".`;
      return { content: [{ type: 'text' as const, text: msg }] };
    },
  );

  // ── get_due_maintenance ─────────────────────────────────────
  server.tool(
    'get_due_maintenance',
    'Get maintenance tasks due within the next N days.',
    {
      days: z.number().int().positive().optional().describe('Number of days to look ahead (default 14)'),
    },
    async ({ days }) => {
      const lookAhead = days ?? 14;
      const userId = getUserId();
      const tasks = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `SELECT id, title, description, category, priority, status, recurrence,
                  next_due_date, estimated_cost, notes
           FROM maintenance_tasks
           WHERE user_id = $1
             AND status = 'pending'
             AND next_due_date <= (CURRENT_DATE + $2::int)
           ORDER BY next_due_date ASC`,
          [userId, lookAhead],
        );
        return res.rows;
      });

      if (tasks.length === 0) {
        return { content: [{ type: 'text' as const, text: `No maintenance tasks due in the next ${lookAhead} days.` }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(tasks, null, 2) }] };
    },
  );
}

/** Convert friendly recurrence strings to PostgreSQL interval strings. */
function parseRecurrence(recurrence: string): string | null {
  const r = recurrence.toLowerCase().trim();
  if (r === 'daily') return '1 day';
  if (r === 'weekly') return '1 week';
  if (r === 'biweekly' || r === 'every 2 weeks') return '2 weeks';
  if (r === 'monthly') return '1 month';
  if (r === 'quarterly' || r === 'every 3 months') return '3 months';
  if (r === 'semi-annually' || r === 'every 6 months') return '6 months';
  if (r === 'annually' || r === 'yearly') return '1 year';
  // Try to parse "every N <unit>" patterns
  const match = r.match(/^every\s+(\d+)\s+(day|week|month|year)s?$/);
  if (match) return `${match[1]} ${match[2]}s`;
  return null;
}
