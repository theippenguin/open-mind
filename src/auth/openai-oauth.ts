import { Router } from 'express';
import crypto from 'crypto';
import type { Config } from '../config.js';
import { TokenStore } from './token-store.js';
import { getPool } from '../db/client.js';

// In-memory store for PKCE state (short-lived, per-session)
const pendingAuth = new Map<string, { codeVerifier: string; userId: string; createdAt: number }>();

// Clean up expired pending auth entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [state, entry] of pendingAuth) {
    if (now - entry.createdAt > 10 * 60 * 1000) { // 10-minute expiry
      pendingAuth.delete(state);
    }
  }
}, 5 * 60 * 1000);

function base64URLEncode(buffer: Buffer): string {
  return buffer.toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

function sha256(buffer: string): Buffer {
  return crypto.createHash('sha256').update(buffer).digest();
}

export function createOpenAIOAuthRouter(config: Config, tokenStore: TokenStore): Router {
  const router = Router();

  /**
   * GET /auth/openai - Start OAuth flow
   * Redirects to OpenAI's authorization page
   */
  router.get('/openai', async (req, res) => {
    if (!config.openaiClientId) {
      res.status(400).json({
        error: 'OpenAI OAuth not configured',
        help: 'Set OPENAI_CLIENT_ID and OPENAI_CLIENT_SECRET in your .env file',
      });
      return;
    }

    // For single-user setup, use the default user
    const pool = getPool(config.databaseUrl);
    const userResult = await pool.query('SELECT id FROM users LIMIT 1');
    if (userResult.rows.length === 0) {
      res.status(500).json({ error: 'No users found. Database may not be initialized.' });
      return;
    }
    const userId = userResult.rows[0].id;

    // Generate PKCE code verifier and challenge
    const codeVerifier = base64URLEncode(crypto.randomBytes(32));
    const codeChallenge = base64URLEncode(sha256(codeVerifier));
    const state = base64URLEncode(crypto.randomBytes(16));

    pendingAuth.set(state, { codeVerifier, userId, createdAt: Date.now() });

    const params = new URLSearchParams({
      client_id: config.openaiClientId,
      redirect_uri: config.openaiRedirectUri,
      response_type: 'code',
      scope: 'openid profile email',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    const authUrl = `https://auth.openai.com/authorize?${params.toString()}`;

    // Show the user a page with the auth link
    res.send(`
      <!DOCTYPE html>
      <html>
      <head><title>Open Mind - OpenAI Authentication</title></head>
      <body style="font-family: sans-serif; max-width: 600px; margin: 50px auto; padding: 20px;">
        <h1>Open Mind - OpenAI Authentication</h1>
        <p>Click the button below to authenticate with OpenAI:</p>
        <a href="${authUrl}" style="display:inline-block;padding:12px 24px;background:#10a37f;color:white;text-decoration:none;border-radius:6px;font-size:16px;">
          Authenticate with OpenAI
        </a>
        <hr style="margin-top:30px;">
        <p style="color:#666;font-size:14px;">
          After authenticating, you'll be redirected back here and your tokens will be stored securely.
        </p>
      </body>
      </html>
    `);
  });

  /**
   * GET /auth/openai/callback - Handle OAuth callback
   */
  router.get('/openai/callback', async (req, res) => {
    const { code, state, error } = req.query;

    if (error) {
      res.status(400).json({ error: `OAuth error: ${error}` });
      return;
    }

    if (!code || !state) {
      res.status(400).json({ error: 'Missing code or state parameter' });
      return;
    }

    const pending = pendingAuth.get(state as string);
    if (!pending) {
      res.status(400).json({ error: 'Invalid or expired state. Please restart the OAuth flow at /auth/openai' });
      return;
    }

    pendingAuth.delete(state as string);

    try {
      // Exchange code for tokens
      const tokenResponse = await fetch('https://auth.openai.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          client_id: config.openaiClientId,
          client_secret: config.openaiClientSecret,
          code,
          redirect_uri: config.openaiRedirectUri,
          code_verifier: pending.codeVerifier,
        }),
      });

      if (!tokenResponse.ok) {
        const body = await tokenResponse.text();
        throw new Error(`Token exchange failed (${tokenResponse.status}): ${body}`);
      }

      const tokenData = await tokenResponse.json() as {
        access_token: string;
        refresh_token?: string;
        token_type: string;
        expires_in?: number;
        scope?: string;
      };

      // Store tokens
      await tokenStore.saveToken(pending.userId, 'openai', {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        tokenType: tokenData.token_type,
        expiresAt: tokenData.expires_in
          ? new Date(Date.now() + tokenData.expires_in * 1000)
          : undefined,
        scope: tokenData.scope,
      });

      res.send(`
        <!DOCTYPE html>
        <html>
        <head><title>Open Mind - Authentication Successful</title></head>
        <body style="font-family: sans-serif; max-width: 600px; margin: 50px auto; padding: 20px;">
          <h1>Authentication Successful!</h1>
          <p>Your OpenAI tokens have been stored securely. You can close this window.</p>
          <p>Open Mind will now use OpenAI for embeddings and metadata extraction.</p>
        </body>
        </html>
      `);
    } catch (err) {
      console.error('OAuth callback error:', err);
      res.status(500).json({ error: 'Failed to exchange authorization code for tokens' });
    }
  });

  /**
   * GET /auth/openai/status - Check if we have valid tokens
   */
  router.get('/openai/status', async (req, res) => {
    const pool = getPool(config.databaseUrl);
    const userResult = await pool.query('SELECT id FROM users LIMIT 1');
    if (userResult.rows.length === 0) {
      res.json({ authenticated: false, error: 'No users found' });
      return;
    }

    const token = await tokenStore.getValidAccessToken(userResult.rows[0].id, 'openai');
    res.json({
      authenticated: !!token,
      hasApiKey: !!config.openaiApiKey,
    });
  });

  return router;
}
