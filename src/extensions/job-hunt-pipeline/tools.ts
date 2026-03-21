import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withUserContext } from '../../db/client.js';

export function registerTools(
  server: McpServer,
  databaseUrl: string,
  getUserId: () => string,
) {
  // ── add_job_application ─────────────────────────────────────
  server.tool(
    'add_job_application',
    'Add a new job application to your pipeline.',
    {
      company: z.string().describe('Company name'),
      role: z.string().describe('Job title / role'),
      url: z.string().optional().describe('Job posting URL'),
      stage: z.enum(['identified', 'applied', 'screening', 'interviewing', 'offer', 'accepted', 'rejected', 'withdrawn']).optional().describe('Current stage'),
      applied_date: z.string().optional().describe('Date applied (YYYY-MM-DD)'),
      salary_range: z.string().optional().describe('Salary range (e.g. "$150k-$180k")'),
      location: z.string().optional().describe('Job location'),
      remote_policy: z.string().optional().describe('Remote policy (remote, hybrid, onsite)'),
      excitement_level: z.number().int().min(1).max(5).optional().describe('How excited you are (1-5)'),
      contact_id: z.string().uuid().optional().describe('Linked CRM contact ID (referral, recruiter)'),
      notes: z.string().optional().describe('Notes about this application'),
    },
    async ({ company, role, url, stage, applied_date, salary_range, location, remote_policy, excitement_level, contact_id, notes }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO job_applications
             (user_id, company, role, url, stage, applied_date, salary_range,
              location, remote_policy, excitement_level, contact_id, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           RETURNING id, company, role`,
          [
            userId, company, role, url ?? null,
            stage ?? 'identified', applied_date ?? null,
            salary_range ?? null, location ?? null,
            remote_policy ?? null, excitement_level ?? null,
            contact_id ?? null, notes ?? null,
          ],
        );
        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Added application for ${result.role} at ${result.company} (${result.id}).` }],
      };
    },
  );

  // ── list_applications ───────────────────────────────────────
  server.tool(
    'list_applications',
    'List job applications, optionally filtered by stage.',
    {
      stage: z.string().optional().describe('Filter by stage (identified, applied, screening, interviewing, offer, accepted, rejected, withdrawn)'),
      active_only: z.boolean().optional().describe('Only show active applications (exclude rejected/withdrawn/accepted). Default true.'),
    },
    async ({ stage, active_only }) => {
      const showActiveOnly = active_only ?? true;
      const userId = getUserId();
      const apps = await withUserContext(databaseUrl, userId, async (client) => {
        const conditions: string[] = ['user_id = $1'];
        const params: unknown[] = [userId];
        let idx = 2;

        if (stage) {
          conditions.push(`stage = $${idx}`);
          params.push(stage);
          idx++;
        } else if (showActiveOnly) {
          conditions.push(`stage NOT IN ('rejected', 'withdrawn', 'accepted')`);
        }

        const res = await client.query(
          `SELECT id, company, role, url, stage, applied_date, salary_range,
                  location, remote_policy, excitement_level, contact_id, notes, created_at, updated_at
           FROM job_applications
           WHERE ${conditions.join(' AND ')}
           ORDER BY
             CASE stage
               WHEN 'offer' THEN 1
               WHEN 'interviewing' THEN 2
               WHEN 'screening' THEN 3
               WHEN 'applied' THEN 4
               WHEN 'identified' THEN 5
               ELSE 6
             END,
             excitement_level DESC NULLS LAST,
             updated_at DESC
           LIMIT 100`,
          params,
        );
        return res.rows;
      });

      if (apps.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No job applications found matching your filters.' }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(apps, null, 2) }] };
    },
  );

  // ── update_application_stage ────────────────────────────────
  server.tool(
    'update_application_stage',
    'Update the stage of a job application and optionally add notes.',
    {
      id: z.string().uuid().describe('The application ID'),
      stage: z.enum(['identified', 'applied', 'screening', 'interviewing', 'offer', 'accepted', 'rejected', 'withdrawn']).describe('New stage'),
      applied_date: z.string().optional().describe('Set the applied date if moving to "applied" (YYYY-MM-DD)'),
      notes: z.string().optional().describe('Notes about the stage change'),
    },
    async ({ id, stage, applied_date, notes }) => {
      const userId = getUserId();
      const updated = await withUserContext(databaseUrl, userId, async (client) => {
        const sets: string[] = [`stage = $1`, `updated_at = NOW()`];
        const params: unknown[] = [stage];
        let idx = 2;

        if (applied_date) {
          sets.push(`applied_date = $${idx}`);
          params.push(applied_date);
          idx++;
        }
        if (notes) {
          sets.push(`notes = CASE WHEN notes IS NULL THEN $${idx} ELSE notes || E'\\n' || $${idx} END`);
          params.push(notes);
          idx++;
        }

        const res = await client.query(
          `UPDATE job_applications SET ${sets.join(', ')} WHERE id = $${idx} AND user_id = $${idx + 1} RETURNING id, company, role, stage`,
          [...params, id, userId],
        );
        return res.rows[0] ?? null;
      });

      if (!updated) {
        return { content: [{ type: 'text' as const, text: `Application ${id} not found.` }] };
      }
      return {
        content: [{ type: 'text' as const, text: `Updated ${updated.role} at ${updated.company} to stage "${updated.stage}".` }],
      };
    },
  );

  // ── add_interview ───────────────────────────────────────────
  server.tool(
    'add_interview',
    'Schedule an interview for a job application.',
    {
      application_id: z.string().uuid().describe('The job application ID'),
      interview_type: z.string().optional().describe('Type of interview (phone, technical, behavioral, onsite, panel, final)'),
      scheduled_at: z.string().optional().describe('Scheduled date/time (ISO 8601)'),
      interviewer_names: z.array(z.string()).optional().describe('Names of interviewers'),
      prep_notes: z.string().optional().describe('Preparation notes'),
    },
    async ({ application_id, interview_type, scheduled_at, interviewer_names, prep_notes }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO job_interviews
             (user_id, application_id, interview_type, scheduled_at, interviewer_names, prep_notes)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, interview_type, scheduled_at`,
          [
            userId, application_id, interview_type ?? null,
            scheduled_at ?? null, interviewer_names ?? null, prep_notes ?? null,
          ],
        );
        return res.rows[0];
      });
      const when = result.scheduled_at ? ` scheduled for ${result.scheduled_at}` : '';
      return {
        content: [{ type: 'text' as const, text: `Added ${result.interview_type ?? 'interview'}${when} (${result.id}).` }],
      };
    },
  );

  // ── update_interview ────────────────────────────────────────
  server.tool(
    'update_interview',
    'Update an interview with post-interview notes and outcome.',
    {
      id: z.string().uuid().describe('The interview ID'),
      post_notes: z.string().optional().describe('Post-interview notes and reflections'),
      outcome: z.string().optional().describe('Outcome (passed, failed, pending, cancelled)'),
      prep_notes: z.string().optional().describe('Updated prep notes'),
      scheduled_at: z.string().optional().describe('Updated scheduled time (ISO 8601)'),
      interviewer_names: z.array(z.string()).optional().describe('Updated interviewer names'),
    },
    async ({ id, post_notes, outcome, prep_notes, scheduled_at, interviewer_names }) => {
      const userId = getUserId();
      const updated = await withUserContext(databaseUrl, userId, async (client) => {
        const sets: string[] = [];
        const params: unknown[] = [];
        let idx = 1;

        if (post_notes !== undefined) { sets.push(`post_notes = $${idx}`); params.push(post_notes); idx++; }
        if (outcome !== undefined) { sets.push(`outcome = $${idx}`); params.push(outcome); idx++; }
        if (prep_notes !== undefined) { sets.push(`prep_notes = $${idx}`); params.push(prep_notes); idx++; }
        if (scheduled_at !== undefined) { sets.push(`scheduled_at = $${idx}`); params.push(scheduled_at); idx++; }
        if (interviewer_names !== undefined) { sets.push(`interviewer_names = $${idx}`); params.push(interviewer_names); idx++; }

        if (sets.length === 0) return null;

        sets.push(`updated_at = NOW()`);

        const res = await client.query(
          `UPDATE job_interviews SET ${sets.join(', ')} WHERE id = $${idx} AND user_id = $${idx + 1} RETURNING id, interview_type, outcome`,
          [...params, id, userId],
        );
        return res.rows[0] ?? null;
      });

      if (!updated) {
        return { content: [{ type: 'text' as const, text: `Interview ${id} not found or no fields to update.` }] };
      }
      return {
        content: [{ type: 'text' as const, text: `Updated interview ${updated.id} (${updated.interview_type ?? 'interview'})${updated.outcome ? ` - outcome: ${updated.outcome}` : ''}.` }],
      };
    },
  );

  // ── get_pipeline_summary ────────────────────────────────────
  server.tool(
    'get_pipeline_summary',
    'Get a summary of your job hunt pipeline with counts by stage and upcoming interviews.',
    {},
    async () => {
      const userId = getUserId();
      const summary = await withUserContext(databaseUrl, userId, async (client) => {
        // Counts by stage
        const stageRes = await client.query(
          `SELECT stage, COUNT(*)::int AS count
           FROM job_applications
           WHERE user_id = $1
           GROUP BY stage
           ORDER BY
             CASE stage
               WHEN 'identified' THEN 1
               WHEN 'applied' THEN 2
               WHEN 'screening' THEN 3
               WHEN 'interviewing' THEN 4
               WHEN 'offer' THEN 5
               WHEN 'accepted' THEN 6
               WHEN 'rejected' THEN 7
               WHEN 'withdrawn' THEN 8
               ELSE 9
             END`,
          [userId],
        );

        // Total active
        const activeRes = await client.query(
          `SELECT COUNT(*)::int AS count
           FROM job_applications
           WHERE user_id = $1 AND stage NOT IN ('rejected', 'withdrawn', 'accepted')`,
          [userId],
        );

        // Upcoming interviews
        const interviewRes = await client.query(
          `SELECT ji.id, ji.interview_type, ji.scheduled_at, ji.interviewer_names,
                  ja.company, ja.role
           FROM job_interviews ji
           JOIN job_applications ja ON ja.id = ji.application_id
           WHERE ji.user_id = $1
             AND ji.scheduled_at >= NOW()
             AND ji.outcome IS NULL
           ORDER BY ji.scheduled_at ASC
           LIMIT 10`,
          [userId],
        );

        return {
          stages: stageRes.rows,
          active_count: activeRes.rows[0].count,
          upcoming_interviews: interviewRes.rows,
        };
      });

      return { content: [{ type: 'text' as const, text: JSON.stringify(summary, null, 2) }] };
    },
  );
}
