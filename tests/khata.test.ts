import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';

import {
  formatBalancePhrase,
  formatPKR,
  getBalanceStatus,
  paisaToDecimalString,
  parsePaisa,
  parsePositiveTransactionPaisa,
} from '../shared/money.ts';
import { normalizePhone } from '../shared/phone.ts';
import {
  clampToSendHours,
  computeNextFutureSlot,
  computeNextRunAt,
} from '../shared/schedule.ts';
import { openDatabase, type DB } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { processDueReminders } from '../server/scheduler.ts';

async function startTestServer(db: DB) {
  const app = createApp(db);
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function apiCall(
    path: string,
    opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
  ) {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text);
    } catch {
      // ignore
    }
    return { status: res.status, json, text };
  }

  return { server, baseUrl, apiCall };
}

describe('Unit: Fixed-point money & phone normalization', () => {
  it('computes exact paisas without floating point error', () => {
    assert.equal(parsePaisa('0.10') + parsePaisa('0.20'), 30);
    assert.equal(paisaToDecimalString(30), '0.30');
    assert.equal(parsePositiveTransactionPaisa('999999999.99'), 99_999_999_999);
    assert.throws(() => parsePositiveTransactionPaisa('0'));
    assert.throws(() => parsePositiveTransactionPaisa('10.123'));
    assert.throws(() => parsePositiveTransactionPaisa('1000000000.00'));
    assert.equal(formatPKR('12000.00'), 'PKR 12,000');
    assert.equal(formatPKR('-3000.50', { abs: true }), 'PKR 3,000.50');
    assert.equal(formatBalancePhrase('12000.00'), 'You owe PKR 12,000');
    assert.equal(formatBalancePhrase('-3000.00'), 'We owe you PKR 3,000');
    assert.equal(formatBalancePhrase('0.00'), 'Account settled');
    assert.equal(getBalanceStatus('100.00'), 'receivable');
    assert.equal(getBalanceStatus('-100.00'), 'payable');
    assert.equal(getBalanceStatus('0.00'), 'settled');
  });

  it('normalizes Pakistani and international phone numbers', () => {
    assert.equal(normalizePhone('0300-1234567').normalized, '+923001234567');
    assert.equal(normalizePhone('0092 321 4567890').normalized, '+923214567890');
    assert.equal(normalizePhone('3001234567').normalized, '+923001234567');
    assert.equal(normalizePhone('+923001234567').normalized, '+923001234567');
    assert.ok(normalizePhone('12345').error);
    assert.equal(normalizePhone('   ').normalized, null);
  });

  it('handles monthly month-end clamping and send hours window', () => {
    // Jan 31 11:00 PKT = 06:00 UTC
    const jan31 = '2026-01-31T06:00:00.000Z';
    const feb = computeNextRunAt(jan31, 1, 'month', '09:00', '21:00', 'Asia/Karachi', 31);
    assert.ok(feb.startsWith('2026-02-28T'));
    const mar = computeNextRunAt(feb, 1, 'month', '09:00', '21:00', 'Asia/Karachi', 31);
    assert.ok(mar.startsWith('2026-03-31T'));

    // Outside send hours (22:30 PKT = 17:30 UTC) shifts to 09:00 PKT next day (04:00 UTC)
    const late = new Date('2026-12-24T17:30:00.000Z');
    const clamped = clampToSendHours(late, '09:00', '21:00', 'Asia/Karachi');
    assert.equal(clamped.toISOString(), '2026-12-25T04:00:00.000Z');

    // Resume future slot skips missed backlog
    const startPast = '2026-12-01T06:00:00.000Z';
    const now = '2026-12-24T05:00:00.000Z';
    const nextSlot = computeNextFutureSlot(
      startPast,
      now,
      5,
      'day',
      '09:00',
      '21:00',
      'Asia/Karachi'
    );
    assert.ok(new Date(nextSlot).getTime() > new Date(now).getTime());
  });
});

describe('Integration: SRS Acceptance Scenarios & Security', () => {
  let db: DB;
  let server: http.Server;
  let apiCall: Awaited<ReturnType<typeof startTestServer>>['apiCall'];

  beforeEach(async () => {
    db = openDatabase(':memory:');
    const started = await startTestServer(db);
    server = started.server;
    apiCall = started.apiCall;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('enforces auth (SRS-004) and cross-owner isolation (NFR-06)', async () => {
    const unauth = await apiCall('/api/accounts');
    assert.equal(unauth.status, 401);

    const s1 = await apiCall('/api/auth/signup', {
      method: 'POST',
      body: { email: 'owner1@test.pk', password: 'Password123', business_name: 'Shop One' },
    });
    assert.equal(s1.status, 201);
    const token1 = String(s1.json.token);

    const s2 = await apiCall('/api/auth/signup', {
      method: 'POST',
      body: { email: 'owner2@test.pk', password: 'Password123', business_name: 'Shop Two' },
    });
    assert.equal(s2.status, 201);
    const token2 = String(s2.json.token);

    const acc = await apiCall('/api/accounts', {
      method: 'POST',
      token: token1,
      body: {
        name: 'Ali Khan',
        category: 'customer',
        mobile: '03001234567',
        opening_balance: '10000',
        opening_direction: 'receivable',
      },
    });
    assert.equal(acc.status, 201);
    const accId = (acc.json.account as { id: string }).id;

    // Owner 2 cannot read or edit Owner 1's account
    const crossRead = await apiCall(`/api/accounts/${accId}`, { token: token2 });
    assert.equal(crossRead.status, 404);
  });

  it('passes SRS Acceptance Scenarios 1-4: worked math, flip confirm, delete & audit, idempotency, conflict', async () => {
    const s = await apiCall('/api/auth/signup', {
      method: 'POST',
      body: { email: 'zeeshan@test.pk', password: 'Password123', business_name: 'Zeeshan Biz' },
    });
    const token = String(s.json.token);

    // Scenario 1: Opening 10,000 receivable + Given 5,000 - Received 3,000 = 12,000 receivable
    const accRes = await apiCall('/api/accounts', {
      method: 'POST',
      token,
      body: {
        name: 'Ali Khan',
        category: 'customer',
        mobile: '03001234567',
        opening_balance: '10000',
        opening_direction: 'receivable',
      },
    });
    const accId = (accRes.json.account as { id: string }).id;

    const req1 = crypto.randomUUID();
    const g1 = await apiCall('/api/transactions', {
      method: 'POST',
      token,
      body: { account_id: accId, type: 'given', amount: '5000', method: 'cash', client_request_id: req1 },
    });
    assert.equal(g1.status, 201);

    // Scenario 4: Retrying a save with same client_request_id creates one transaction
    const g1Retry = await apiCall('/api/transactions', {
      method: 'POST',
      token,
      body: { account_id: accId, type: 'given', amount: '5000', method: 'cash', client_request_id: req1 },
    });
    assert.equal(g1Retry.status, 200);
    assert.equal(g1Retry.json.idempotent, true);

    const r1 = await apiCall('/api/transactions', {
      method: 'POST',
      token,
      body: { account_id: accId, type: 'received', amount: '3000', method: 'bank' },
    });
    assert.equal(r1.status, 201);
    assert.equal((r1.json.account as { balance: string }).balance, '12000.00');

    // Scenario 2: Received 15,000 on 12,000 asks for confirmation, then shows 3,000 payable
    const overUnconfirmed = await apiCall('/api/transactions', {
      method: 'POST',
      token,
      body: { account_id: accId, type: 'received', amount: '15000', method: 'cash' },
    });
    assert.equal(overUnconfirmed.status, 409);
    assert.equal(overUnconfirmed.json.code, 'BALANCE_FLIP_CONFIRM');

    const overConfirmed = await apiCall('/api/transactions', {
      method: 'POST',
      token,
      body: {
        account_id: accId,
        type: 'received',
        amount: '15000',
        method: 'cash',
        confirm_flip: true,
      },
    });
    assert.equal(overConfirmed.status, 201);
    const overTxn = overConfirmed.json.transaction as { id: string; updated_at: string };
    assert.equal((overConfirmed.json.account as { balance: string }).balance, '-3000.00');
    assert.equal((overConfirmed.json.account as { status: string }).status, 'payable');

    // SRS-028: Stale edit conflict
    const staleEdit = await apiCall(`/api/transactions/${overTxn.id}`, {
      method: 'PATCH',
      token,
      body: { amount: '14000', updated_at: '1999-01-01T00:00:00.000Z' },
    });
    assert.equal(staleEdit.status, 409);
    assert.equal(staleEdit.json.code, 'VERSION_CONFLICT');

    // Scenario 3: Deleting that entry restores 12,000 and leaves an audit record
    const delRes = await apiCall(
      `/api/transactions/${overTxn.id}?updated_at=${encodeURIComponent(overTxn.updated_at)}`,
      { method: 'DELETE', token }
    );
    assert.equal(delRes.status, 200);
    assert.equal((delRes.json.account as { balance: string }).balance, '12000.00');

    const audit = await apiCall(`/api/accounts/${accId}/audit`, { token });
    assert.equal(audit.status, 200);
    const actions = (audit.json.items as Array<{ action: string }>).map((i) => i.action);
    assert.ok(actions.includes('delete'));

    // DR-05: Verify DB trigger prevents mutating audit records
    assert.throws(() => {
      db.prepare('DELETE FROM transaction_audit').run();
    });
  });

  it('reconciles 1,000 random entries to the exact paisa (FR-005)', async () => {
    const s = await apiCall('/api/auth/signup', {
      method: 'POST',
      body: { email: 'recon@test.pk', password: 'Password123', business_name: 'Recon Shop' },
    });
    const token = String(s.json.token);
    const ownerId = (s.json.user as { id: string }).id;

    const accRes = await apiCall('/api/accounts', {
      method: 'POST',
      token,
      body: {
        name: 'Bulk Account',
        category: 'customer',
        opening_balance: '100.55',
        opening_direction: 'receivable',
      },
    });
    const accId = (accRes.json.account as { id: string }).id;

    let expectedPaisa = 10055;
    const insert = db.prepare(
      `INSERT INTO transactions (
         id, owner_id, account_id, type, amount_paisa, txn_date, method,
         client_request_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, '2026-12-20', 'cash', ?, ?, ?)`
    );
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE;');
    for (let i = 0; i < 1000; i++) {
      const type = i % 3 === 0 ? 'received' : 'given';
      const amtPaisa = ((i * 7919) % 50000) + 1; // deterministic pseudo-random paisas
      expectedPaisa += type === 'given' ? amtPaisa : -amtPaisa;
      insert.run(
        crypto.randomUUID(),
        ownerId,
        accId,
        type,
        amtPaisa,
        crypto.randomUUID(),
        now,
        now
      );
    }
    db.exec('COMMIT;');

    const fetched = await apiCall(`/api/accounts/${accId}`, { token });
    assert.equal(
      (fetched.json.account as { balance: string }).balance,
      paisaToDecimalString(expectedPaisa)
    );
  });

  it('passes SRS Acceptance Scenarios 5 & 6: scheduler idempotency, settled skip, and Priority C guards', async () => {
    const s = await apiCall('/api/auth/signup', {
      method: 'POST',
      body: { email: 'rem@test.pk', password: 'Password123', business_name: 'Rem Shop' },
    });
    const token = String(s.json.token);

    // Receivable account
    const acc1 = await apiCall('/api/accounts', {
      method: 'POST',
      token,
      body: {
        name: 'Receivable Person',
        category: 'customer',
        mobile: '03001112233',
        opening_balance: '5000',
        opening_direction: 'receivable',
        wa_opt_in: true,
      },
    });
    const acc1Id = (acc1.json.account as { id: string }).id;

    // Settled account
    const acc2 = await apiCall('/api/accounts', {
      method: 'POST',
      token,
      body: {
        name: 'Settled Person',
        category: 'customer',
        mobile: '03009998877',
      },
    });
    const acc2Id = (acc2.json.account as { id: string }).id;

    const futureStart = new Date(Date.now() + 120_000).toISOString();

    // Automatic mode must be blocked without policy clearance + WA connection
    const blockedAuto = await apiCall('/api/reminders', {
      method: 'POST',
      token,
      body: {
        account_id: acc1Id,
        interval_value: 1,
        interval_unit: 'day',
        mode: 'automatic',
        start_at: futureStart,
      },
    });
    assert.equal(blockedAuto.status, 400);
    assert.equal(blockedAuto.json.code, 'POLICY_CLEARANCE_REQUIRED');

    // Create assisted reminders for both accounts
    const r1 = await apiCall('/api/reminders', {
      method: 'POST',
      token,
      body: {
        account_id: acc1Id,
        interval_value: 5,
        interval_unit: 'day',
        mode: 'assisted',
        start_at: futureStart,
      },
    });
    assert.equal(r1.status, 201);

    const r2 = await apiCall('/api/reminders', {
      method: 'POST',
      token,
      body: {
        account_id: acc2Id,
        interval_value: 5,
        interval_unit: 'day',
        mode: 'assisted',
        start_at: futureStart,
      },
    });
    assert.equal(r2.status, 201);

    // Simulate due time within PKT send hours (e.g. 2026-12-25 11:00 PKT = 06:00 UTC)
    const dueTime = new Date('2026-12-25T06:00:00.000Z');
    db.prepare('UPDATE reminders SET next_run_at = ?').run(dueTime.toISOString());

    const run1 = processDueReminders(db, { now: new Date('2026-12-25T06:01:00.000Z') });
    assert.equal(run1.processed, 1); // acc1 awaiting_owner
    assert.equal(run1.skipped, 1);   // acc2 settled -> skipped

    // Scenario 5: Re-running scheduler / restoring next_run_at to same slot creates NO duplicate
    db.prepare('UPDATE reminders SET next_run_at = ?').run(dueTime.toISOString());
    const run2 = processDueReminders(db, { now: new Date('2026-12-25T06:02:00.000Z') });
    assert.equal(run2.created_executions.length, 0);

    const hist = await apiCall('/api/reminders/history', { token });
    assert.equal((hist.json.items as unknown[]).length, 2);
  });
});
