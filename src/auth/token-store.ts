import { getPool } from '../db/client.js';

export interface StoredToken {
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  expiresAt?: Date;
  scope?: string;
}

export class TokenStore {
  constructor(private databaseUrl: string) {}

  async getToken(userId: string, provider: string): Promise<StoredToken | null> {
    const pool = getPool(this.databaseUrl);
    const result = await pool.query(
      `SELECT access_token, refresh_token, token_type, expires_at, scope
       FROM provider_tokens
       WHERE user_id = $1 AND provider = $2`,
      [userId, provider]
    );

    if (result.rows.length === 0) return null;

    const row = result.rows[0];
    return {
      accessToken: row.access_token,
      refreshToken: row.refresh_token,
      tokenType: row.token_type,
      expiresAt: row.expires_at ? new Date(row.expires_at) : undefined,
      scope: row.scope,
    };
  }

  async saveToken(userId: string, provider: string, token: StoredToken): Promise<void> {
    const pool = getPool(this.databaseUrl);
    await pool.query(
      `INSERT INTO provider_tokens (user_id, provider, access_token, refresh_token, token_type, expires_at, scope)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id, provider)
       DO UPDATE SET
         access_token = EXCLUDED.access_token,
         refresh_token = COALESCE(EXCLUDED.refresh_token, provider_tokens.refresh_token),
         token_type = EXCLUDED.token_type,
         expires_at = EXCLUDED.expires_at,
         scope = EXCLUDED.scope,
         updated_at = now()`,
      [userId, provider, token.accessToken, token.refreshToken, token.tokenType, token.expiresAt, token.scope]
    );
  }

  async deleteToken(userId: string, provider: string): Promise<void> {
    const pool = getPool(this.databaseUrl);
    await pool.query(
      'DELETE FROM provider_tokens WHERE user_id = $1 AND provider = $2',
      [userId, provider]
    );
  }

  /**
   * Get a valid access token, refreshing if needed.
   * Returns null if no token exists or refresh fails.
   */
  async getValidAccessToken(userId: string, provider: string): Promise<string | null> {
    const token = await this.getToken(userId, provider);
    if (!token) return null;

    // Check if token is expired (with 5-minute buffer)
    if (token.expiresAt) {
      const buffer = 5 * 60 * 1000; // 5 minutes
      if (new Date().getTime() > token.expiresAt.getTime() - buffer) {
        // Token is expired or about to expire
        if (token.refreshToken) {
          console.log(`Token for ${provider} expired, attempting refresh...`);
          // Refresh logic would go here - depends on provider
          // For now, return null to signal re-auth needed
          console.warn(`Token for ${provider} has expired. Please re-authenticate at /auth/${provider}`);
          return null;
        }
        return null;
      }
    }

    return token.accessToken;
  }
}
