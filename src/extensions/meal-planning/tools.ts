import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withUserContext } from '../../db/client.js';

export function registerTools(
  server: McpServer,
  databaseUrl: string,
  getUserId: () => string,
) {
  // ── add_recipe ──────────────────────────────────────────────
  server.tool(
    'add_recipe',
    'Add a recipe to your collection.',
    {
      name: z.string().describe('Recipe name'),
      description: z.string().optional().describe('Brief description of the dish'),
      servings: z.number().int().positive().optional().describe('Number of servings'),
      prep_time_minutes: z.number().int().nonnegative().optional().describe('Prep time in minutes'),
      cook_time_minutes: z.number().int().nonnegative().optional().describe('Cook time in minutes'),
      ingredients: z.array(z.object({
        item: z.string(),
        quantity: z.string().optional(),
        unit: z.string().optional(),
      })).optional().describe('List of ingredients with quantity and unit'),
      instructions: z.array(z.string()).optional().describe('Ordered list of instruction steps'),
      tags: z.array(z.string()).optional().describe('Tags (e.g. vegetarian, quick, comfort-food)'),
      source: z.string().optional().describe('Where the recipe came from (URL, cookbook, person)'),
      rating: z.number().int().min(1).max(5).optional().describe('Rating 1-5'),
      notes: z.string().optional().describe('Personal notes about the recipe'),
    },
    async ({ name, description, servings, prep_time_minutes, cook_time_minutes, ingredients, instructions, tags, source, rating, notes }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO recipes
             (user_id, name, description, servings, prep_time_minutes, cook_time_minutes,
              ingredients, instructions, tags, source, rating, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           RETURNING id, name`,
          [
            userId, name, description ?? null, servings ?? null,
            prep_time_minutes ?? null, cook_time_minutes ?? null,
            JSON.stringify(ingredients ?? []), instructions ?? null,
            tags ?? null, source ?? null, rating ?? null, notes ?? null,
          ],
        );
        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Added recipe "${result.name}" (${result.id}).` }],
      };
    },
  );

  // ── search_recipes ──────────────────────────────────────────
  server.tool(
    'search_recipes',
    'Search recipes by name, tags, or ingredients.',
    {
      query: z.string().optional().describe('Text search across recipe name, description, and notes'),
      tags: z.array(z.string()).optional().describe('Filter by tags (returns recipes matching ANY tag)'),
      ingredient: z.string().optional().describe('Search for recipes containing this ingredient'),
      max_time_minutes: z.number().int().optional().describe('Maximum total time (prep + cook)'),
    },
    async ({ query, tags, ingredient, max_time_minutes }) => {
      const userId = getUserId();
      const recipes = await withUserContext(databaseUrl, userId, async (client) => {
        const conditions: string[] = ['user_id = $1'];
        const params: unknown[] = [userId];
        let idx = 2;

        if (query) {
          conditions.push(`(name ILIKE $${idx} OR description ILIKE $${idx} OR notes ILIKE $${idx})`);
          params.push(`%${query}%`);
          idx++;
        }
        if (tags && tags.length > 0) {
          conditions.push(`tags && $${idx}`);
          params.push(tags);
          idx++;
        }
        if (ingredient) {
          conditions.push(`ingredients::text ILIKE $${idx}`);
          params.push(`%${ingredient}%`);
          idx++;
        }
        if (max_time_minutes !== undefined) {
          conditions.push(`(COALESCE(prep_time_minutes, 0) + COALESCE(cook_time_minutes, 0)) <= $${idx}`);
          params.push(max_time_minutes);
          idx++;
        }

        const res = await client.query(
          `SELECT id, name, description, servings, prep_time_minutes, cook_time_minutes,
                  ingredients, instructions, tags, source, rating, notes, created_at
           FROM recipes
           WHERE ${conditions.join(' AND ')}
           ORDER BY rating DESC NULLS LAST, name ASC
           LIMIT 50`,
          params,
        );
        return res.rows;
      });

      if (recipes.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No recipes found matching your search.' }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(recipes, null, 2) }] };
    },
  );

  // ── plan_meal ───────────────────────────────────────────────
  server.tool(
    'plan_meal',
    'Assign a recipe or custom meal to a specific date and meal type.',
    {
      plan_date: z.string().describe('Date for the meal (YYYY-MM-DD)'),
      meal_type: z.string().describe('Meal type (breakfast, lunch, dinner, snack)'),
      recipe_id: z.string().uuid().optional().describe('Recipe ID to assign (omit if using custom_meal)'),
      custom_meal: z.string().optional().describe('Custom meal description (if not using a recipe)'),
      notes: z.string().optional().describe('Notes about this planned meal'),
    },
    async ({ plan_date, meal_type, recipe_id, custom_meal, notes }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO meal_plans (user_id, plan_date, meal_type, recipe_id, custom_meal, notes)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, plan_date, meal_type`,
          [userId, plan_date, meal_type, recipe_id ?? null, custom_meal ?? null, notes ?? null],
        );
        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Planned ${result.meal_type} for ${result.plan_date} (${result.id}).` }],
      };
    },
  );

  // ── get_meal_plan ───────────────────────────────────────────
  server.tool(
    'get_meal_plan',
    'Get the meal plan for a date range, including linked recipe names.',
    {
      start_date: z.string().describe('Start date (YYYY-MM-DD)'),
      end_date: z.string().describe('End date (YYYY-MM-DD)'),
    },
    async ({ start_date, end_date }) => {
      const userId = getUserId();
      const plans = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `SELECT mp.id, mp.plan_date, mp.meal_type, mp.custom_meal, mp.notes,
                  r.id AS recipe_id, r.name AS recipe_name
           FROM meal_plans mp
           LEFT JOIN recipes r ON r.id = mp.recipe_id
           WHERE mp.user_id = $1 AND mp.plan_date >= $2 AND mp.plan_date <= $3
           ORDER BY mp.plan_date ASC,
             CASE mp.meal_type
               WHEN 'breakfast' THEN 1
               WHEN 'lunch' THEN 2
               WHEN 'dinner' THEN 3
               WHEN 'snack' THEN 4
               ELSE 5
             END`,
          [userId, start_date, end_date],
        );
        return res.rows;
      });

      if (plans.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No meal plans found for the specified date range.' }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(plans, null, 2) }] };
    },
  );

  // ── add_grocery_item ────────────────────────────────────────
  server.tool(
    'add_grocery_item',
    'Add an item to the grocery shopping list.',
    {
      name: z.string().describe('Item name'),
      quantity: z.string().optional().describe('Quantity (e.g. "2 lbs", "1 dozen")'),
      category: z.string().optional().describe('Aisle/category (produce, dairy, meat, pantry, etc.)'),
      meal_plan_id: z.string().uuid().optional().describe('Link to a meal plan entry'),
    },
    async ({ name, quantity, category, meal_plan_id }) => {
      const userId = getUserId();
      const result = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `INSERT INTO grocery_items (user_id, name, quantity, category, meal_plan_id)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, name`,
          [userId, name, quantity ?? null, category ?? null, meal_plan_id ?? null],
        );
        return res.rows[0];
      });
      return {
        content: [{ type: 'text' as const, text: `Added "${result.name}" to grocery list (${result.id}).` }],
      };
    },
  );

  // ── get_grocery_list ────────────────────────────────────────
  server.tool(
    'get_grocery_list',
    'Get the current grocery list (unpurchased items), grouped by category.',
    {},
    async () => {
      const userId = getUserId();
      const items = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `SELECT id, name, quantity, category, meal_plan_id, created_at
           FROM grocery_items
           WHERE user_id = $1 AND is_purchased = false
           ORDER BY category ASC NULLS LAST, name ASC`,
          [userId],
        );
        return res.rows;
      });

      if (items.length === 0) {
        return { content: [{ type: 'text' as const, text: 'Grocery list is empty.' }] };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(items, null, 2) }] };
    },
  );

  // ── mark_purchased ──────────────────────────────────────────
  server.tool(
    'mark_purchased',
    'Mark a grocery item as purchased.',
    {
      id: z.string().uuid().describe('The grocery item ID'),
    },
    async ({ id }) => {
      const userId = getUserId();
      const updated = await withUserContext(databaseUrl, userId, async (client) => {
        const res = await client.query(
          `UPDATE grocery_items SET is_purchased = true WHERE id = $1 AND user_id = $2 RETURNING id, name`,
          [id, userId],
        );
        return res.rows[0] ?? null;
      });

      if (!updated) {
        return { content: [{ type: 'text' as const, text: `Grocery item ${id} not found.` }] };
      }
      return { content: [{ type: 'text' as const, text: `Marked "${updated.name}" as purchased.` }] };
    },
  );
}
