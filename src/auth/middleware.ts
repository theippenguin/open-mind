import type { Request, Response, NextFunction } from 'express';
import type pg from 'pg';
import { getPool } from '../db/client.js';

export interface AuthenticatedRequest extends Request {
  userId?: string;
  userName?: string;
}

/**
 * Authenticate requests via Bearer token (API key).
 * Looks up the user by api_key and attaches userId to the request.
 */
export function createAuthMiddleware(databaseUrl: string, masterApiKey: string) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    const queryKey = req.query.key as string | undefined;
    const apiKey = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7)
      : queryKey;

    if (!apiKey) {
      res.status(401).json({ error: 'Missing API key. Use Authorization: Bearer <key> or ?key=<key>' });
      return;
    }

    // Check against master API key first (for single-user setup)
    if (apiKey === masterApiKey) {
      try {
        const pool = getPool(databaseUrl);
        const result = await pool.query(
          'SELECT id, name FROM users WHERE api_key = $1 LIMIT 1',
          [apiKey]
        );
        if (result.rows.length > 0) {
          req.userId = result.rows[0].id;
          req.userName = result.rows[0].name;
          next();
          return;
        }
      } catch {
        // Fall through to error
      }
    }

    // Look up user by API key
    try {
      const pool = getPool(databaseUrl);
      const result = await pool.query(
        'SELECT id, name FROM users WHERE api_key = $1 LIMIT 1',
        [apiKey]
      );

      if (result.rows.length === 0) {
        res.status(401).json({ error: 'Invalid API key' });
        return;
      }

      req.userId = result.rows[0].id;
      req.userName = result.rows[0].name;
      next();
    } catch (err) {
      console.error('Auth error:', err);
      res.status(500).json({ error: 'Authentication failed' });
    }
  };
}
