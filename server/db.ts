import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';

export type DB = DatabaseSync;

const MIGRATIONS: Array<{ version: number; name: string; sql: string }> = [
  {
    version: 1,
    name: 'initial_khata_schema',
    sql: `
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        auth_provider TEXT NOT NULL DEFAULT 'email',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_settings (
        owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        business_name TEXT NOT NULL,
        language TEXT NOT NULL DEFAULT 'en_ur',
        timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
        send_start TEXT NOT NULL DEFAULT '09:00',
        send_end TEXT NOT NULL DEFAULT '21:00',
        wa_policy_cleared INTEGER NOT NULL DEFAULT 0,
        wa_phone_number_id TEXT,
        wa_business_id TEXT,
        wa_display_number TEXT,
        wa_token_secret_ref TEXT,
        wa_status TEXT NOT NULL DEFAULT 'disconnected',
        app_pin_hash TEXT
      );

      CREATE TABLE IF NOT EXISTS account_categories (
        id INTEGER PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name_en TEXT NOT NULL,
        name_ur TEXT NOT NULL
      );

      INSERT OR IGNORE INTO account_categories (id, code, name_en, name_ur) VALUES
        (1, 'customer', 'Customer', 'گاہک'),
        (2, 'supplier', 'Supplier', 'سپلائر'),
        (3, 'business_partner', 'Business Partner', 'کاروباری شراکت دار'),
        (4, 'personal_contact', 'Personal Contact', 'ذاتی رابطہ'),
        (5, 'other', 'Other', 'دیگر');

      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        category_id INTEGER NOT NULL REFERENCES account_categories(id),
        name TEXT NOT NULL,
        title TEXT,
        mobile TEXT,
        whatsapp TEXT,
        notes TEXT,
        opening_balance_paisa INTEGER NOT NULL DEFAULT 0,
        opening_date TEXT NOT NULL,
        wa_opt_in_at TEXT,
        wa_opt_in_method TEXT,
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_accounts_owner_name ON accounts(owner_id, name);
      CREATE INDEX IF NOT EXISTS idx_accounts_owner_mobile ON accounts(owner_id, mobile);
      CREATE INDEX IF NOT EXISTS idx_accounts_owner_category ON accounts(owner_id, category_id);

      CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK(type IN ('given', 'received')),
        amount_paisa INTEGER NOT NULL CHECK(amount_paisa > 0),
        txn_date TEXT NOT NULL,
        method TEXT NOT NULL CHECK(method IN ('cash', 'bank', 'other')),
        note TEXT,
        reference TEXT,
        client_request_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        UNIQUE(owner_id, client_request_id)
      );

      CREATE INDEX IF NOT EXISTS idx_txns_account_order ON transactions(account_id, txn_date, created_at, id);
      CREATE INDEX IF NOT EXISTS idx_txns_owner_date ON transactions(owner_id, txn_date);
      CREATE INDEX IF NOT EXISTS idx_txns_owner_ref ON transactions(owner_id, reference);

      CREATE TABLE IF NOT EXISTS transaction_audit (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
        account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
        action TEXT NOT NULL CHECK(action IN ('create', 'edit', 'delete', 'opening_balance_edit')),
        old_values TEXT,
        new_values TEXT,
        changed_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_txn ON transaction_audit(transaction_id, changed_at);
      CREATE INDEX IF NOT EXISTS idx_audit_account ON transaction_audit(account_id, changed_at);

      CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
      BEFORE UPDATE ON transaction_audit
      BEGIN
        SELECT RAISE(ABORT, 'Audit records are append-only and cannot be modified');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete
      BEFORE DELETE ON transaction_audit
      BEGIN
        SELECT RAISE(ABORT, 'Audit records are append-only and cannot be deleted');
      END;

      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        whatsapp TEXT NOT NULL,
        interval_value INTEGER NOT NULL CHECK(interval_value >= 1),
        interval_unit TEXT NOT NULL CHECK(interval_unit IN ('hour', 'day', 'month')),
        message TEXT,
        template_name TEXT,
        mode TEXT NOT NULL CHECK(mode IN ('assisted', 'automatic')),
        start_at TEXT NOT NULL,
        end_at TEXT,
        next_run_at TEXT,
        status TEXT NOT NULL CHECK(status IN ('active', 'paused', 'stopped', 'completed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(status, next_run_at);
      CREATE INDEX IF NOT EXISTS idx_reminders_account ON reminders(account_id);

      CREATE TABLE IF NOT EXISTS reminder_executions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reminder_id TEXT NOT NULL REFERENCES reminders(id) ON DELETE CASCADE,
        scheduled_for TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN (
          'pending', 'awaiting_owner', 'sent', 'delivered', 'read',
          'failed', 'skipped', 'unknown', 'expired'
        )),
        amount_paisa INTEGER,
        provider_message_id TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        next_retry_at TEXT,
        error_code TEXT,
        error_message TEXT,
        sent_at TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(reminder_id, scheduled_for)
      );

      CREATE INDEX IF NOT EXISTS idx_exec_provider_id ON reminder_executions(provider_message_id);
      CREATE INDEX IF NOT EXISTS idx_exec_owner_sched ON reminder_executions(owner_id, scheduled_for);

      CREATE TABLE IF NOT EXISTS device_tokens (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS deletion_requests (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        requested_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE VIEW IF NOT EXISTS account_balances AS
      SELECT
        a.id AS account_id,
        a.owner_id,
        a.opening_balance_paisa,
        COALESCE(SUM(CASE WHEN t.deleted_at IS NULL AND t.type = 'given' THEN t.amount_paisa ELSE 0 END), 0) AS total_given_paisa,
        COALESCE(SUM(CASE WHEN t.deleted_at IS NULL AND t.type = 'received' THEN t.amount_paisa ELSE 0 END), 0) AS total_received_paisa,
        a.opening_balance_paisa
          + COALESCE(SUM(CASE WHEN t.deleted_at IS NULL AND t.type = 'given' THEN t.amount_paisa ELSE 0 END), 0)
          - COALESCE(SUM(CASE WHEN t.deleted_at IS NULL AND t.type = 'received' THEN t.amount_paisa ELSE 0 END), 0) AS balance_paisa,
        COUNT(CASE WHEN t.deleted_at IS NULL THEN 1 END) AS transaction_count,
        MAX(CASE WHEN t.deleted_at IS NULL THEN t.created_at END) AS last_txn_at
      FROM accounts a
      LEFT JOIN transactions t ON t.account_id = a.id
      GROUP BY a.id;
    `,
  },
];

export function openDatabase(dbPath?: string): DB {
  const resolved =
    dbPath ?? path.join(process.cwd(), 'data', 'khata.db');
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }
  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  runMigrations(db);
  return db;
}

export function runMigrations(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations')
    .all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(migration.sql);
      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
      ).run(migration.version, migration.name, new Date().toISOString());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
}

export function withTransaction<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const res = fn();
    db.exec('COMMIT;');
    return res;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}
