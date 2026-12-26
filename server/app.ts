import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import express, { type Request, type Response, type NextFunction } from 'express';
import type { DB } from './db.ts';
import { withTransaction } from './db.ts';
import {
  createSessionToken,
  hashPassword,
  requireAuth,
  SignInRateLimiter,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  createAccount,
  createTransaction,
  deleteZeroTxAccount,
  getAccountLedger,
  getAccountWithBalance,
  getAuditLogForAccount,
  getDashboardSummary,
  globalSearch,
  HttpError,
  listAccounts,
  listCategories,
  listTransactions,
  softDeleteTransaction,
  updateAccount,
  updateTransaction,
} from './ledgerService.ts';
import {
  confirmAssistedExecution,
  createReminder,
  getNotificationsFeed,
  listReminderHistory,
  listReminders,
  processDueReminders,
  retryExecution,
  updateReminder,
} from './scheduler.ts';
import { normalizePhone } from '../shared/phone.ts';
import type { BusinessSettings } from '../shared/types.ts';

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function mapSettings(row: {
  owner_id: string;
  business_name: string;
  language: 'en_ur' | 'en';
  timezone: string;
  send_start: string;
  send_end: string;
  wa_policy_cleared: number;
  wa_phone_number_id: string | null;
  wa_business_id: string | null;
  wa_display_number: string | null;
  wa_status: 'disconnected' | 'connected';
  app_pin_hash: string | null;
}): BusinessSettings {
  return {
    owner_id: row.owner_id,
    business_name: row.business_name,
    language: row.language,
    timezone: row.timezone,
    send_start: row.send_start,
    send_end: row.send_end,
    wa_policy_cleared: Boolean(row.wa_policy_cleared),
    wa_phone_number_id: row.wa_phone_number_id,
    wa_business_id: row.wa_business_id,
    wa_display_number: row.wa_display_number,
    wa_status: row.wa_status,
    app_pin_enabled: Boolean(row.app_pin_hash),
  };
}

export function createApp(db: DB) {
  const app = express();
  const rateLimiter = new SignInRateLimiter(5, 15 * 60 * 1000);
  const webhookSecret = process.env.WA_WEBHOOK_SECRET ?? 'khata-wa-webhook-secret';

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // --- Authentication (SRS-001 to SRS-004) ---
  app.post('/api/auth/signup', (req, res, next) => {
    try {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const businessName = String(req.body?.business_name ?? '').trim() || 'My Business Khata';

      if (!isValidEmail(email)) {
        throw new HttpError(400, 'INVALID_EMAIL', 'Please enter a valid email address', 'email');
      }
      if (password.length < 8) {
        throw new HttpError(
          400,
          'WEAK_PASSWORD',
          'Password must be at least 8 characters',
          'password'
        );
      }
      if (businessName.length < 2 || businessName.length > 60) {
        throw new HttpError(
          400,
          'INVALID_BUSINESS_NAME',
          'Business name must be between 2 and 60 characters',
          'business_name'
        );
      }

      const exists = db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(email) as { id: string } | undefined;
      if (exists) {
        // SRS-003: avoid enumeration where possible, or return generic conflict on signup
        throw new HttpError(
          400,
          'SIGNUP_FAILED',
          'Unable to register with this email. Try signing in or resetting password.',
          'email'
        );
      }

      const userId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO users (id, email, password_hash, auth_provider, created_at)
           VALUES (?, ?, ?, 'email', ?)`
        ).run(userId, email, hashPassword(password), nowIso);

        db.prepare(
          `INSERT INTO business_settings (owner_id, business_name, language, timezone, send_start, send_end, wa_policy_cleared, wa_status)
           VALUES (?, ?, 'en_ur', 'Asia/Karachi', '09:00', '21:00', 0, 'disconnected')`
        ).run(userId, businessName);
      });

      const token = createSessionToken({ id: userId, email });
      res.status(201).json({
        token,
        user: { id: userId, email, created_at: nowIso },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/signin', (req, res, next) => {
    try {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const key = `${req.ip}:${email}`;

      if (rateLimiter.isBlocked(key)) {
        throw new HttpError(
          429,
          'RATE_LIMITED',
          'Too many failed sign-in attempts. Please wait 15 minutes before trying again.'
        );
      }

      if (!isValidEmail(email) || !password) {
        rateLimiter.recordFailure(key);
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
      }

      const user = db
        .prepare('SELECT id, email, password_hash, created_at FROM users WHERE email = ?')
        .get(email) as
        | { id: string; email: string; password_hash: string; created_at: string }
        | undefined;

      // SRS-003: never reveal whether email is registered
      if (!user || !verifyPassword(password, user.password_hash)) {
        rateLimiter.recordFailure(key);
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
      }

      rateLimiter.reset(key);
      const token = createSessionToken({ id: user.id, email: user.email });
      res.json({
        token,
        user: { id: user.id, email: user.email, created_at: user.created_at },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/google', (req, res, next) => {
    try {
      const email = String(req.body?.email ?? 'zeeshan@khata.pk').trim().toLowerCase();
      if (!isValidEmail(email)) {
        throw new HttpError(400, 'INVALID_EMAIL', 'Invalid Google account email');
      }

      let user = db
        .prepare('SELECT id, email, created_at FROM users WHERE email = ?')
        .get(email) as { id: string; email: string; created_at: string } | undefined;

      if (!user) {
        const userId = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        const nameGuess = email.split('@')[0].replace(/[._]/g, ' ');
        const biz = `${nameGuess.charAt(0).toUpperCase() + nameGuess.slice(1)} Business`;
        withTransaction(db, () => {
          db.prepare(
            `INSERT INTO users (id, email, password_hash, auth_provider, created_at)
             VALUES (?, ?, ?, 'google', ?)`
          ).run(userId, email, hashPassword(crypto.randomUUID()), nowIso);

          db.prepare(
            `INSERT INTO business_settings (owner_id, business_name, language, timezone, send_start, send_end, wa_policy_cleared, wa_status)
             VALUES (?, ?, 'en_ur', 'Asia/Karachi', '09:00', '21:00', 0, 'disconnected')`
          ).run(userId, biz.slice(0, 60));
        });
        user = { id: userId, email, created_at: nowIso };
      }

      const token = createSessionToken({ id: user.id, email: user.email });
      res.json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/reset-request', (req, res, next) => {
    try {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      if (!isValidEmail(email)) {
        throw new HttpError(400, 'INVALID_EMAIL', 'Please enter a valid email address', 'email');
      }

      const user = db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(email) as { id: string } | undefined;

      let devResetCode: string | undefined;
      if (user) {
        const code = String(crypto.randomInt(100000, 999999));
        const tokenHash = crypto.createHash('sha256').update(code).digest('hex');
        const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
        db.prepare(
          `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`
        ).run(crypto.randomUUID(), user.id, tokenHash, expiresAt, new Date().toISOString());
        if (process.env.NODE_ENV !== 'production') {
          devResetCode = code;
        }
      }

      // SRS-003: Always return generic response so registration status is never disclosed
      res.json({
        message: 'If an account matches that email, a password reset code has been sent.',
        ...(devResetCode ? { demo_reset_code: devResetCode } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/reset-confirm', (req, res, next) => {
    try {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const code = String(req.body?.code ?? '').trim();
      const newPassword = String(req.body?.new_password ?? '');

      if (newPassword.length < 8) {
        throw new HttpError(400, 'WEAK_PASSWORD', 'Password must be at least 8 characters');
      }
      const user = db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(email) as { id: string } | undefined;
      if (!user) {
        throw new HttpError(400, 'INVALID_CODE', 'Invalid or expired reset code');
      }
      const tokenHash = crypto.createHash('sha256').update(code).digest('hex');
      const nowIso = new Date().toISOString();
      const row = db
        .prepare(
          `SELECT id FROM password_reset_tokens
           WHERE user_id = ? AND token_hash = ? AND used_at IS NULL AND expires_at > ?
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(user.id, tokenHash, nowIso) as { id: string } | undefined;
      if (!row) {
        throw new HttpError(400, 'INVALID_CODE', 'Invalid or expired reset code');
      }

      withTransaction(db, () => {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
          hashPassword(newPassword),
          user.id
        );
        db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(
          nowIso,
          row.id
        );
      });

      res.json({ message: 'Password updated successfully. Please sign in.' });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/signout', (_req, res) => {
    res.json({ ok: true });
  });

  // --- WhatsApp Cloud API Webhook (no bearer token, uses HMAC signature check) ---
  app.get('/api/webhooks/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const verifyToken = process.env.WA_VERIFY_TOKEN ?? 'khata-verify-token';
    if (mode === 'subscribe' && token === verifyToken) {
      res.status(200).send(String(challenge ?? ''));
      return;
    }
    res.status(403).json({ code: 'FORBIDDEN', message: 'Verification failed' });
  });

  app.post('/api/webhooks/whatsapp', (req, res, next) => {
    try {
      const sigHeader = String(req.headers['x-hub-signature-256'] ?? '');
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
      const expected =
        'sha256=' +
        crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');

      const a = Buffer.from(sigHeader);
      const b = Buffer.from(expected);
      if (!sigHeader || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new HttpError(403, 'INVALID_SIGNATURE', 'Webhook signature verification failed');
      }

      const statuses = req.body?.statuses as Array<{
        id: string;
        status: 'sent' | 'delivered' | 'read' | 'failed';
        error_code?: string;
        error_message?: string;
      }> | undefined;

      if (Array.isArray(statuses)) {
        for (const st of statuses) {
          if (!st.id) continue;
          db.prepare(
            `UPDATE reminder_executions
             SET status = ?, error_code = COALESCE(?, error_code), error_message = COALESCE(?, error_message)
             WHERE provider_message_id = ?`
          ).run(st.status, st.error_code ?? null, st.error_message ?? null, st.id);
        }
      }

      res.json({ received: true });
    } catch (err) {
      next(err);
    }
  });

  // --- Protected API routes (SRS-004: deny every data request without valid session) ---
  const authMiddleware = requireAuth(db);

  app.get('/api/auth/me', authMiddleware, (req: AuthenticatedRequest, res) => {
    const ownerId = req.auth!.sub;
    const user = db
      .prepare('SELECT id, email, created_at FROM users WHERE id = ?')
      .get(ownerId);
    const settingsRow = db
      .prepare('SELECT * FROM business_settings WHERE owner_id = ?')
      .get(ownerId) as Parameters<typeof mapSettings>[0];
    res.json({ user, settings: mapSettings(settingsRow) });
  });

  app.get('/api/categories', authMiddleware, (_req, res) => {
    res.json({ items: listCategories(db) });
  });

  app.get('/api/dashboard', authMiddleware, (req: AuthenticatedRequest, res) => {
    res.json(getDashboardSummary(db, req.auth!.sub));
  });

  app.get('/api/search', authMiddleware, (req: AuthenticatedRequest, res) => {
    const q = String(req.query.q ?? '');
    res.json(globalSearch(db, req.auth!.sub, q));
  });

  // --- Accounts ---
  app.get('/api/accounts', authMiddleware, (req: AuthenticatedRequest, res) => {
    const result = listAccounts(db, req.auth!.sub, {
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      archived:
        req.query.archived === 'archived' || req.query.archived === 'all'
          ? req.query.archived
          : 'active',
      sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : undefined,
    });
    res.json(result);
  });

  app.post('/api/accounts', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const result = createAccount(db, req.auth!.sub, req.body ?? {});
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/accounts/:id', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const account = getAccountWithBalance(db, req.auth!.sub, String(req.params.id));
      res.json({ account });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/accounts/:id', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const result = updateAccount(db, req.auth!.sub, String(req.params.id), req.body ?? {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/accounts/:id', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      deleteZeroTxAccount(db, req.auth!.sub, String(req.params.id));
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/accounts/:id/ledger', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const ledger = getAccountLedger(db, req.auth!.sub, String(req.params.id), {
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
      });
      res.json(ledger);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/accounts/:id/audit', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const id = String(req.params.id);
      getAccountWithBalance(db, req.auth!.sub, id);
      const items = getAuditLogForAccount(db, req.auth!.sub, id);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  // --- Transactions ---
  app.get('/api/transactions', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const result = listTransactions(db, req.auth!.sub, {
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        type: typeof req.query.type === 'string' ? req.query.type : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        method: typeof req.query.method === 'string' ? req.query.method : undefined,
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
        account_id: typeof req.query.account_id === 'string' ? req.query.account_id : undefined,
        page: req.query.page ? Number(req.query.page) : undefined,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : undefined,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/transactions', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const result = createTransaction(db, req.auth!.sub, req.body ?? {});
      res.status(result.idempotent ? 200 : 201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/transactions/:id', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const result = updateTransaction(db, req.auth!.sub, String(req.params.id), req.body ?? {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/transactions/:id', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const expectedUpdatedAt =
        typeof req.query.updated_at === 'string'
          ? req.query.updated_at
          : typeof req.body?.updated_at === 'string'
          ? req.body.updated_at
          : undefined;
      const result = softDeleteTransaction(db, req.auth!.sub, String(req.params.id), expectedUpdatedAt);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Reminders & Executions ---
  app.get('/api/reminders', authMiddleware, (req: AuthenticatedRequest, res) => {
    res.json({ items: listReminders(db, req.auth!.sub) });
  });

  app.post('/api/reminders', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const reminder = createReminder(db, req.auth!.sub, req.body ?? {});
      res.status(201).json({ reminder });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/reminders/:id', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const reminder = updateReminder(db, req.auth!.sub, String(req.params.id), req.body ?? {});
      res.json({ reminder });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/reminders/history', authMiddleware, (req: AuthenticatedRequest, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ items: listReminderHistory(db, req.auth!.sub, status) });
  });

  app.post('/api/reminders/run-due', authMiddleware, (req: AuthenticatedRequest, res) => {
    const result = processDueReminders(db, {
      ownerId: req.auth!.sub,
      simulateOutcome: req.body?.simulate_outcome,
    });
    res.json(result);
  });

  app.post('/api/executions/:id/confirm', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const sent = Boolean(req.body?.sent);
      const execution = confirmAssistedExecution(db, req.auth!.sub, String(req.params.id), sent);
      res.json({ execution });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/executions/:id/retry', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const execution = retryExecution(db, req.auth!.sub, String(req.params.id));
      res.json({ execution });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/notifications', authMiddleware, (req: AuthenticatedRequest, res) => {
    res.json(getNotificationsFeed(db, req.auth!.sub));
  });

  // --- Settings & WhatsApp Connection ---
  app.get('/api/settings', authMiddleware, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare('SELECT * FROM business_settings WHERE owner_id = ?')
      .get(req.auth!.sub) as Parameters<typeof mapSettings>[0];
    res.json({ settings: mapSettings(row) });
  });

  app.patch('/api/settings', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const ownerId = req.auth!.sub;
      const current = db
        .prepare('SELECT * FROM business_settings WHERE owner_id = ?')
        .get(ownerId) as Parameters<typeof mapSettings>[0];

      const businessName =
        req.body?.business_name !== undefined
          ? String(req.body.business_name).trim()
          : current.business_name;
      if (businessName.length < 2 || businessName.length > 60) {
        throw new HttpError(
          400,
          'INVALID_BUSINESS_NAME',
          'Business name must be between 2 and 60 characters',
          'business_name'
        );
      }

      const language =
        req.body?.language === 'en' || req.body?.language === 'en_ur'
          ? req.body.language
          : current.language;
      const timezone =
        typeof req.body?.timezone === 'string' && req.body.timezone.trim()
          ? req.body.timezone.trim()
          : current.timezone;
      const sendStart =
        typeof req.body?.send_start === 'string' && /^\d{2}:\d{2}$/.test(req.body.send_start)
          ? req.body.send_start
          : current.send_start;
      const sendEnd =
        typeof req.body?.send_end === 'string' && /^\d{2}:\d{2}$/.test(req.body.send_end)
          ? req.body.send_end
          : current.send_end;

      if (sendStart >= sendEnd) {
        throw new HttpError(
          400,
          'INVALID_SEND_HOURS',
          'Send end time must be after send start time',
          'send_end'
        );
      }

      const waPolicyCleared =
        typeof req.body?.wa_policy_cleared === 'boolean'
          ? req.body.wa_policy_cleared
            ? 1
            : 0
          : current.wa_policy_cleared;

      let appPinHash = current.app_pin_hash;
      if (req.body?.app_pin === null) {
        appPinHash = null;
      } else if (typeof req.body?.app_pin === 'string' && req.body.app_pin.trim()) {
        const pin = req.body.app_pin.trim();
        if (!/^\d{4,6}$/.test(pin)) {
          throw new HttpError(400, 'INVALID_PIN', 'App PIN must be 4 to 6 digits', 'app_pin');
        }
        appPinHash = hashPassword(pin);
      }

      db.prepare(
        `UPDATE business_settings SET
           business_name = ?, language = ?, timezone = ?,
           send_start = ?, send_end = ?, wa_policy_cleared = ?, app_pin_hash = ?
         WHERE owner_id = ?`
      ).run(
        businessName,
        language,
        timezone,
        sendStart,
        sendEnd,
        waPolicyCleared,
        appPinHash,
        ownerId
      );

      const updated = db
        .prepare('SELECT * FROM business_settings WHERE owner_id = ?')
        .get(ownerId) as Parameters<typeof mapSettings>[0];
      res.json({ settings: mapSettings(updated) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/settings/verify-pin', authMiddleware, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare('SELECT app_pin_hash FROM business_settings WHERE owner_id = ?')
      .get(req.auth!.sub) as { app_pin_hash: string | null };
    if (!row?.app_pin_hash) {
      res.json({ valid: true });
      return;
    }
    const pin = String(req.body?.pin ?? '');
    res.json({ valid: verifyPassword(pin, row.app_pin_hash) });
  });

  app.post('/api/whatsapp/connection', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const ownerId = req.auth!.sub;
      const phoneId = String(req.body?.wa_phone_number_id ?? '').trim();
      const businessId = String(req.body?.wa_business_id ?? '').trim();
      const displayNum = normalizePhone(req.body?.wa_display_number ?? '');

      if (!phoneId || !businessId) {
        throw new HttpError(
          400,
          'MISSING_WA_CONFIG',
          'Phone Number ID and WhatsApp Business Account ID are required'
        );
      }
      if (displayNum.error || !displayNum.normalized) {
        throw new HttpError(
          400,
          'INVALID_PHONE',
          displayNum.error || 'Valid WhatsApp Business sending number is required',
          'wa_display_number'
        );
      }

      // Server-side secret ref only (never stored or returned in client responses)
      const secretRef = `vault:wa_${ownerId.slice(0, 8)}_${Date.now()}`;
      db.prepare(
        `UPDATE business_settings SET
           wa_phone_number_id = ?, wa_business_id = ?, wa_display_number = ?,
           wa_token_secret_ref = ?, wa_status = 'connected'
         WHERE owner_id = ?`
      ).run(phoneId, businessId, displayNum.normalized, secretRef, ownerId);

      const updated = db
        .prepare('SELECT * FROM business_settings WHERE owner_id = ?')
        .get(ownerId) as Parameters<typeof mapSettings>[0];
      res.json({ settings: mapSettings(updated) });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/whatsapp/connection', authMiddleware, (req: AuthenticatedRequest, res) => {
    const ownerId = req.auth!.sub;
    db.prepare(
      `UPDATE business_settings SET
         wa_phone_number_id = NULL, wa_business_id = NULL, wa_display_number = NULL,
         wa_token_secret_ref = NULL, wa_status = 'disconnected'
       WHERE owner_id = ?`
    ).run(ownerId);
    const updated = db
      .prepare('SELECT * FROM business_settings WHERE owner_id = ?')
      .get(ownerId) as Parameters<typeof mapSettings>[0];
    res.json({ settings: mapSettings(updated) });
  });

  app.post('/api/devices', authMiddleware, (req: AuthenticatedRequest, res, next) => {
    try {
      const token = String(req.body?.token ?? '').trim();
      if (!token) throw new HttpError(400, 'INVALID_TOKEN', 'Device token required');
      db.prepare(
        `INSERT INTO device_tokens (id, owner_id, token, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(token) DO UPDATE SET owner_id = excluded.owner_id, updated_at = excluded.updated_at`
      ).run(crypto.randomUUID(), req.auth!.sub, token, new Date().toISOString());
      res.json({ registered: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/export', authMiddleware, (req: AuthenticatedRequest, res) => {
    const ownerId = req.auth!.sub;
    const settings = db
      .prepare('SELECT * FROM business_settings WHERE owner_id = ?')
      .get(ownerId) as Parameters<typeof mapSettings>[0];
    const accounts = listAccounts(db, ownerId, { archived: 'all', pageSize: 200 }).items;
    const transactions = listTransactions(db, ownerId, { pageSize: 200 }).items;
    const reminders = listReminders(db, ownerId);
    res.json({
      exported_at: new Date().toISOString(),
      settings: mapSettings(settings),
      accounts,
      transactions,
      reminders,
    });
  });

  app.post('/api/account-deletion', authMiddleware, (req: AuthenticatedRequest, res) => {
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO deletion_requests (id, owner_id, reason, status, requested_at)
       VALUES (?, ?, ?, 'pending', ?)`
    ).run(id, req.auth!.sub, String(req.body?.reason ?? '').trim() || null, nowIso);
    res.status(201).json({
      request_id: id,
      status: 'pending',
      requested_at: nowIso,
      message: 'Account deletion request recorded. Export your data before final processing.',
    });
  });

  // Serve built frontend in production/preview mode
  const distDir = path.join(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Error handler (PRD Section 16: {code, message, field})
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({
        code: err.code,
        message: err.message,
        ...(err.field ? { field: err.field } : {}),
        ...(err.details ? { details: err.details } : {}),
      });
      return;
    }
    console.error('Unhandled server error:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
    });
  });

  return app;
}
