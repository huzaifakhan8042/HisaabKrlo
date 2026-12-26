import crypto from 'node:crypto';
import type { DB } from './db.ts';
import { hashPassword } from './auth.ts';
import { getTodayInTimezone } from '../shared/schedule.ts';

function daysAgo(baseYmd: string, days: number): string {
  const [y, m, d] = baseYmd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - days));
  return dt.toISOString().slice(0, 10);
}

export function seedDemoOwnerIfEmpty(db: DB): void {
  const existing = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get('zeeshan@khata.pk') as { id: string } | undefined;
  if (existing) return;

  const ownerId = '11111111-1111-4111-8111-111111111111';
  const nowIso = new Date().toISOString();
  const today = getTodayInTimezone('Asia/Karachi');

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(
      `INSERT INTO users (id, email, password_hash, auth_provider, created_at)
       VALUES (?, ?, ?, 'email', ?)`
    ).run(ownerId, 'zeeshan@khata.pk', hashPassword('Khata1234!'), nowIso);

    db.prepare(
      `INSERT INTO business_settings (
         owner_id, business_name, language, timezone, send_start, send_end,
         wa_policy_cleared, wa_status
       ) VALUES (?, ?, 'en_ur', 'Asia/Karachi', '09:00', '21:00', 0, 'disconnected')`
    ).run(ownerId, 'Zeeshan Traders & Hardware');

    const accAli = 'aaaa1111-1111-4111-8111-111111111111';
    const accBilal = 'aaaa2222-2222-4222-8222-222222222222';
    const accTariq = 'aaaa3333-3333-4333-8333-333333333333';
    const accUsman = 'aaaa4444-4444-4444-8444-444444444444';
    const accAslam = 'aaaa5555-5555-4555-8555-555555555555';

    const insertAcc = db.prepare(
      `INSERT INTO accounts (
         id, owner_id, category_id, name, title, mobile, whatsapp, notes,
         opening_balance_paisa, opening_date, wa_opt_in_at, wa_opt_in_method,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    // Worked example from PRD & SRS: Ali Khan opening +10,000, Given 5,000, Received 3,000 => 12,000 Receivable
    insertAcc.run(
      accAli,
      ownerId,
      1,
      'Ali Khan',
      'Khan Electric Store',
      '+923001234567',
      '+923001234567',
      'Private note: prefers evening calls after 5 PM',
      1_000_000,
      daysAgo(today, 30),
      nowIso,
      'in_person',
      nowIso,
      nowIso
    );

    // Supplier with Payable balance
    insertAcc.run(
      accBilal,
      ownerId,
      2,
      'Bilal Wholesale Mart',
      'Hall Road Wholesale',
      '+923214567890',
      '+923214567890',
      'Private note: settlement every 15 days',
      -2_500_000,
      daysAgo(today, 45),
      null,
      null,
      nowIso,
      nowIso
    );

    // Customer with multi-month activity for dashboard charts
    insertAcc.run(
      accTariq,
      ownerId,
      1,
      'Tariq Electronics',
      'Main Bazar Shop #14',
      '+923339876543',
      '+923339876543',
      null,
      0,
      daysAgo(today, 150),
      nowIso,
      'whatsapp_reply',
      nowIso,
      nowIso
    );

    // Settled Business Partner
    insertAcc.run(
      accUsman,
      ownerId,
      3,
      'Usman Raza',
      'Partner Share Account',
      '+923451122334',
      '+923451122334',
      null,
      0,
      daysAgo(today, 60),
      null,
      null,
      nowIso,
      nowIso
    );

    // High-value Receivable Customer
    insertAcc.run(
      accAslam,
      ownerId,
      1,
      'Haji Aslam Kiryana',
      'Model Town Store',
      '+923017654321',
      '+923017654321',
      'Monthly bulk flour & oil credit',
      1_500_000,
      daysAgo(today, 90),
      nowIso,
      'in_person',
      nowIso,
      nowIso
    );

    const insertTxn = db.prepare(
      `INSERT INTO transactions (
         id, owner_id, account_id, type, amount_paisa, txn_date, method,
         note, reference, client_request_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const insertAudit = db.prepare(
      `INSERT INTO transaction_audit (id, owner_id, transaction_id, account_id, action, old_values, new_values, changed_at)
       VALUES (?, ?, ?, ?, 'create', NULL, ?, ?)`
    );

    const txns: Array<{
      id: string;
      account_id: string;
      type: 'given' | 'received';
      amount_paisa: number;
      txn_date: string;
      method: 'cash' | 'bank' | 'other';
      note: string | null;
      reference: string | null;
      created_at: string;
    }> = [
      // Ali Khan
      {
        id: 'tttt1111-1111-4111-8111-111111111111',
        account_id: accAli,
        type: 'given',
        amount_paisa: 500_000,
        txn_date: daysAgo(today, 4),
        method: 'cash',
        note: 'Copper wire & switches bundle',
        reference: 'INV-1042',
        created_at: new Date(Date.now() - 4 * 86400_000).toISOString(),
      },
      {
        id: 'tttt2222-2222-4222-8222-222222222222',
        account_id: accAli,
        type: 'received',
        amount_paisa: 300_000,
        txn_date: daysAgo(today, 1),
        method: 'bank',
        note: 'Meezan Bank transfer',
        reference: 'MB-8831',
        created_at: new Date(Date.now() - 1 * 86400_000).toISOString(),
      },
      // Bilal Wholesale
      {
        id: 'tttt3333-3333-4333-8333-333333333333',
        account_id: accBilal,
        type: 'given',
        amount_paisa: 1_000_000,
        txn_date: daysAgo(today, 2),
        method: 'bank',
        note: 'Partial supplier payment',
        reference: 'HBL-4410',
        created_at: new Date(Date.now() - 2 * 86400_000).toISOString(),
      },
      // Tariq Electronics across 5 months
      {
        id: 'tttt4444-4444-4444-8444-444444444444',
        account_id: accTariq,
        type: 'given',
        amount_paisa: 4_500_000,
        txn_date: daysAgo(today, 135),
        method: 'cash',
        note: 'LED panels consignment',
        reference: 'INV-0812',
        created_at: new Date(Date.now() - 135 * 86400_000).toISOString(),
      },
      {
        id: 'tttt5555-5555-4555-8555-555555555555',
        account_id: accTariq,
        type: 'received',
        amount_paisa: 3_000_000,
        txn_date: daysAgo(today, 100),
        method: 'bank',
        note: 'Installment 1',
        reference: 'UBL-2219',
        created_at: new Date(Date.now() - 100 * 86400_000).toISOString(),
      },
      {
        id: 'tttt6666-6666-4666-8666-666666666666',
        account_id: accTariq,
        type: 'given',
        amount_paisa: 2_200_000,
        txn_date: daysAgo(today, 65),
        method: 'cash',
        note: 'Breaker boxes',
        reference: 'INV-0918',
        created_at: new Date(Date.now() - 65 * 86400_000).toISOString(),
      },
      {
        id: 'tttt7777-7777-4777-8777-777777777777',
        account_id: accTariq,
        type: 'received',
        amount_paisa: 1_850_000,
        txn_date: daysAgo(today, 35),
        method: 'cash',
        note: 'Cash collection',
        reference: 'REC-512',
        created_at: new Date(Date.now() - 35 * 86400_000).toISOString(),
      },
      // Usman settled
      {
        id: 'tttt8888-8888-4888-8888-888888888888',
        account_id: accUsman,
        type: 'given',
        amount_paisa: 800_000,
        txn_date: daysAgo(today, 20),
        method: 'cash',
        note: 'Generator fuel & maintenance',
        reference: null,
        created_at: new Date(Date.now() - 20 * 86400_000).toISOString(),
      },
      {
        id: 'tttt9999-9999-4999-8999-999999999999',
        account_id: accUsman,
        type: 'received',
        amount_paisa: 800_000,
        txn_date: daysAgo(today, 10),
        method: 'bank',
        note: 'Full settlement',
        reference: 'JC-9021',
        created_at: new Date(Date.now() - 10 * 86400_000).toISOString(),
      },
      // Haji Aslam
      {
        id: 'ttttaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        account_id: accAslam,
        type: 'given',
        amount_paisa: 2_750_000,
        txn_date: daysAgo(today, 3),
        method: 'cash',
        note: 'Hardware & paint drums',
        reference: 'INV-1055',
        created_at: new Date(Date.now() - 3 * 86400_000).toISOString(),
      },
    ];

    for (const t of txns) {
      insertTxn.run(
        t.id,
        ownerId,
        t.account_id,
        t.type,
        t.amount_paisa,
        t.txn_date,
        t.method,
        t.note,
        t.reference,
        crypto.randomUUID(),
        t.created_at,
        t.created_at
      );
      insertAudit.run(
        crypto.randomUUID(),
        ownerId,
        t.id,
        t.account_id,
        JSON.stringify({
          type: t.type,
          amount: (t.amount_paisa / 100).toFixed(2),
          txn_date: t.txn_date,
          method: t.method,
        }),
        t.created_at
      );
    }

    // Assisted reminder for Ali Khan + one awaiting_owner execution for immediate demo
    const remId = 'rrrr1111-1111-4111-8111-111111111111';
    const nextRun = new Date(Date.now() + 2 * 3600_000).toISOString();
    const pastSlot = new Date(Date.now() - 3600_000).toISOString();

    db.prepare(
      `INSERT INTO reminders (
         id, owner_id, account_id, whatsapp, interval_value, interval_unit,
         message, template_name, mode, start_at, end_at, next_run_at, status,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, 5, 'day', ?, 'balance_utility_v1', 'assisted', ?, NULL, ?, 'active', ?, ?)`
    ).run(
      remId,
      ownerId,
      accAli,
      '+923001234567',
      'Assalam-o-Alaikum {{name}}, your khata with {{business_name}} has a {{status}} balance of {{balance}}. {{payment_request}}',
      pastSlot,
      nextRun,
      nowIso,
      nowIso
    );

    db.prepare(
      `INSERT INTO reminder_executions (
         id, owner_id, reminder_id, scheduled_for, status, amount_paisa, attempts, created_at
       ) VALUES (?, ?, ?, ?, 'awaiting_owner', 1200000, 1, ?)`
    ).run(crypto.randomUUID(), ownerId, remId, pastSlot, nowIso);

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
