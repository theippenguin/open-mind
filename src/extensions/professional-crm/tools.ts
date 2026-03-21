import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withUserContext } from '../../db/client.js';

export function registerTools(
  server: McpServer,
  databaseUrl: string,
  getUserId: () => string,
) {
  // ── add_contact ─────────────────────────────────────────────
  server.tool(
    'add_contact',
    'Add a professional contact to your CRM.',
    {
      name: z.string().describe('Contact full name'),
      company: z.string().optional().describe('Company or organization'),
      title: z.string().optional().describe('Job title'),
      email: z.string().optional().describe('Email address'),
      phone: z.string().optional().describe('Phone number'),
      linkedin_url: z.string().optional().describe('LinkedIn profile URL'),
      how_we_met: z.string().optional().describe('How you met this person'),
      tags: z.array(z.string()).optional().describe('Tags (e.g. investor, mentor, recruiter, colleague)'),
      notes: z.string().optional().describe('Notes about this contact'),
    },
    async ({ name, company, title, email, phone, linkedin_url, how_we_met, tags, notes }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO crm_contacts
             (user_id, name, company, title, email, phone, linkedin_url, how_we_met, tags, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id, name`,
          [
            userId, name, company ?? null, title ?? null,
            email ?? null, phone ?? null, linkedin_url ?? null,
            how_we_met ?? null, tags ?? null, notes ?? null,
          ],
        );
        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Added contact "${result.name}" (${result.id}).` }],
      };
    },
  );

  // ── search_contacts ─────────────────────────────────────────
  server.tool(
    'search_contacts',
    'Search professional contacts by name, company, or tags.',
    {
      query: z.string().optional().describe('Text search across name, company, title, and notes'),
      tags: z.array(z.string()).optional().describe('Filter by tags (returns contacts matching ANY tag)'),
      company: z.string().optional().describe('Filter by company name (exact match)'),
    },
    async ({ query, tags, company }) => {
      const userId = getUserId();
      const contacts = await withUserContext(databaseUrl, userId, async (client) => {
        const conditions: string[] = ['user_id = $1'];
        const params: unknown[] = [userId];
        let idx = 2;

        if (query) {
          conditions.push(`(name ILIKE $${idx} OR company ILIKE $${idx} OR title ILIKE $${idx} OR notes ILIKE $${idx})`);
          params.push(`%${query}%`);
          idx++;
        }
        if (tags && tags.length > 0) {
          conditions.push(`tags && $${idx}`);
          params.push(tags);
          idx++;
        }
        if (company) {
          conditions.push(`company = $${idx}`);
          params.push(company);
          idx++;
        }

        const res = await client.query(
          `SELECT id, name, company, title, email, phone, linkedin_url, how_we_met,
                  tags, notes, last_contacted, follow_up_date, created_at
           FROM crm_contacts
           WHERE ${conditions.join(' AND ')}
           ORDER BY last_contacted DESC NULLS LAST, name ASC
           LIMIT 50`,
          params,
        );
        return res.rows;
      });

      if (contacts.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No contacts found matching your search.' }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(contacts, null, 2) }] };
    },
  );

  // ── log_interaction ─────────────────────────────────────────
  server.tool(
    'log_interaction',
    'Log an interaction with a professional contact (meeting, email, call, coffee, etc.).',
    {
      contact_id: z.string().uuid().describe('The contact ID'),
      interaction_type: z.string().describe('Type of interaction (meeting, email, call, coffee, event, linkedin, referral)'),
      summary: z.string().optional().describe('Summary of the interaction'),
      follow_up_needed: z.boolean().optional().describe('Whether follow-up is needed'),
      follow_up_notes: z.string().optional().describe('Notes about what to follow up on'),
      follow_up_date: z.string().optional().describe('When to follow up (YYYY-MM-DD), updates the contact record'),
    },
    async ({ contact_id, interaction_type, summary, follow_up_needed, follow_up_notes, follow_up_date }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        // Insert the interaction
        const res = await client.query(
          `INSERT INTO crm_interactions
             (user_id, contact_id, interaction_type, summary, follow_up_needed, follow_up_notes)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [
            userId, contact_id, interaction_type,
            summary ?? null, follow_up_needed ?? false, follow_up_notes ?? null,
          ],
        );

        // Update the contact's last_contacted and optionally follow_up_date
        const updateSets = ['last_contacted = NOW()', 'updated_at = NOW()'];
        const updateParams: unknown[] = [contact_id, userId];
        let idx = 3;
        if (follow_up_date) {
          updateSets.push(`follow_up_date = $${idx}`);
          updateParams.push(follow_up_date);
          idx++;
        }

        await client.query(
          `UPDATE crm_contacts SET ${updateSets.join(', ')} WHERE id = $1 AND user_id = $2`,
          updateParams,
        );

        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Logged ${interaction_type} interaction (${result.id}) for contact ${contact_id}.` }],
      };
    },
  );

  // ── get_contact_history ─────────────────────────────────────
  server.tool(
    'get_contact_history',
    'Get a contact and all their interaction history.',
    {
      contact_id: z.string().uuid().describe('The contact ID'),
    },
    async ({ contact_id }) => {
      const userId = getUserId();
      const data = await withUserContext(databaseUrl, userId, async (client) => {
        const contactRes = await client.query(
          `SELECT id, name, company, title, email, phone, linkedin_url, how_we_met,
                  tags, notes, last_contacted, follow_up_date, created_at
           FROM crm_contacts
           WHERE id = $1 AND user_id = $2`,
          [contact_id, userId],
        );
        if (contactRes.rows.length === 0) return null;

        const interactionsRes = await client.query(
          `SELECT id, interaction_type, occurred_at, summary, follow_up_needed, follow_up_notes, thought_id, created_at
           FROM crm_interactions
           WHERE contact_id = $1 AND user_id = $2
           ORDER BY occurred_at DESC`,
          [contact_id, userId],
        );

        return {
          contact: contactRes.rows[0],
          interactions: interactionsRes.rows,
        };
      });

      if (!data) {
        return { content: [{ type: 'text' as const, text: `Contact ${contact_id} not found.` }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    },
  );

  // ── create_opportunity ──────────────────────────────────────
  server.tool(
    'create_opportunity',
    'Create a deal or business opportunity linked to a contact.',
    {
      title: z.string().describe('Opportunity title'),
      contact_id: z.string().uuid().optional().describe('Associated contact ID'),
      description: z.string().optional().describe('Description of the opportunity'),
      value: z.string().optional().describe('Estimated value (decimal string)'),
      stage: z.string().optional().describe('Pipeline stage (identified, qualified, proposal, negotiation, closed-won, closed-lost)'),
      expected_close_date: z.string().optional().describe('Expected close date (YYYY-MM-DD)'),
      notes: z.string().optional().describe('Additional notes'),
    },
    async ({ title, contact_id, description, value, stage, expected_close_date, notes }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO crm_opportunities
             (user_id, contact_id, title, description, value, stage, expected_close_date, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, title`,
          [
            userId, contact_id ?? null, title, description ?? null,
            value ?? null, stage ?? 'identified',
            expected_close_date ?? null, notes ?? null,
          ],
        );
        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Created opportunity "${result.title}" (${result.id}).` }],
      };
    },
  );

  // ── get_follow_ups_due ──────────────────────────────────────
  server.tool(
    'get_follow_ups_due',
    'Get contacts that need follow-up, either past due or coming up soon.',
    {
      days_ahead: z.number().int().nonnegative().optional().describe('Include follow-ups due within this many days (default 7)'),
    },
    async ({ days_ahead }) => {
      const lookAhead = days_ahead ?? 7;
      const userId = getUserId();
      const contacts = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `SELECT c.id, c.name, c.company, c.title, c.email, c.follow_up_date, c.last_contacted,
                  i.summary AS last_interaction_summary, i.follow_up_notes
           FROM crm_contacts c
           LEFT JOIN LATERAL (
             SELECT summary, follow_up_notes
             FROM crm_interactions
             WHERE contact_id = c.id AND user_id = $1
             ORDER BY occurred_at DESC
             LIMIT 1
           ) i ON true
           WHERE c.user_id = $1
             AND c.follow_up_date IS NOT NULL
             AND c.follow_up_date <= (CURRENT_DATE + $2::int)
           ORDER BY c.follow_up_date ASC`,
          [userId, lookAhead],
        );
        return res.rows;
      });

      if (contacts.length === 0) {
        return { content: [{ type: 'text' as const, text: `No follow-ups due in the next ${lookAhead} days.` }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(contacts, null, 2) }] };
    },
  );

  // ── link_thought_to_contact ─────────────────────────────────
  server.tool(
    'link_thought_to_contact',
    'Link a captured thought to a contact interaction, creating a connection between your knowledge base and CRM.',
    {
      thought_id: z.string().uuid().describe('The thought ID to link'),
      interaction_id: z.string().uuid().describe('The interaction ID to link the thought to'),
    },
    async ({ thought_id, interaction_id }) => {
      const userId = getUserId();
      const msg = await withUserContext(databaseUrl, userId, async (client) => {
        // Verify the thought exists
        const thoughtRes = await client.query(
          `SELECT id FROM thoughts WHERE id = $1 AND user_id = $2`,
          [thought_id, userId],
        );
        if (thoughtRes.rows.length === 0) return 'Thought not found.';

        // Update the interaction with the thought reference
        const res = await client.query(
          `UPDATE crm_interactions SET thought_id = $1 WHERE id = $2 AND user_id = $3 RETURNING id, contact_id`,
          [thought_id, interaction_id, userId],
        );
        if (res.rows.length === 0) return 'Interaction not found.';

        return `Linked thought ${thought_id} to interaction ${res.rows[0].id} (contact ${res.rows[0].contact_id}).`;
      });

      return { content: [{ type: 'text' as const, text: msg }] };
    },
  );
}
