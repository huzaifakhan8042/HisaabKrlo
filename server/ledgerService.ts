import crypto from 'node:crypto';
import type { DB } from './db.ts';
import { withTransaction } from './db.ts';
import {
  getBalanceStatus,
  paisaToDecimalString,
  parsePaisa,
  parsePositiveTransactionPaisa,
  MoneyValidationError,
} from '../shared/money.ts';
import { normalizePhone } from '../shared/phone.ts';
import { getTodayInTimezone } from '../shared/schedule.ts';
import type {
  AccountCategory,
  AccountWithBalance,
  DashboardSummary,
  LedgerEntry,
  PaymentMethod,
  TransactionAuditRecord,
  TransactionRecord,
  TransactionType,
} from '../shared/types.ts';

export class HttpError extends Error {
  status: number;
  code: string;
  field?: string;
  details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    field?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
    this.details = details;
  }
}

interface RawAccountRow {
  id: string;
  owner_id: string;
  category_id: number;
  category_code: AccountWithBalance['category_code'];
  category_name_en: string;
  category_name_ur: string;
  name: string;
  title: string | null;
  mobile: string | null;
  whatsapp: string | null;
  notes: string | null;
  opening_balance_paisa: number;
  opening_date: string;
  wa_opt_in_at: string | null;
  wa_opt_in_method: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  total_given_paisa: number;
  total_received_paisa: number;
  balance_paisa: number;
  transaction_count: number;
  last_txn_at: string | null;
}

interface RawTxnRow {
  id: string;
  owner_id: string;
  account_id: string;
  account_name?: string;
  account_category_en?: string;
  account_mobile?: string | null;
  type: TransactionType;
  amount_paisa: number;
  txn_date: string;
  method: PaymentMethod;
  note: string | null;
  reference: string | null;
  client_request_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapAccountRow(row: RawAccountRow): AccountWithBalance {
  return {
    id: row.id,
    owner_id: row.owner_id,
    category_id: row.category_id,
    category_code: row.category_code,
    category_name_en: row.category_name_en,
    category_name_ur: row.category_name_ur,
    name: row.name,
    title: row.title,
    mobile: row.mobile,
    whatsapp: row.whatsapp,
    notes: row.notes,
    opening_balance: paisaToDecimalString(row.opening_balance_paisa),
    opening_date: row.opening_date,
    wa_opt_in_at: row.wa_opt_in_at,
    wa_opt_in_method: row.wa_opt_in_method,
    archived_at: row.archived_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    total_given: paisaToDecimalString(row.total_given_paisa),
    total_received: paisaToDecimalString(row.total_received_paisa),
    balance: paisaToDecimalString(row.balance_paisa),
    status: getBalanceStatus(row.balance_paisa),
    transaction_count: row.transaction_count,
    last_txn_at: row.last_txn_at,
  };
}

function mapTxnRow(row: RawTxnRow): TransactionRecord {
  return {
    id: row.id,
    owner_id: row.owner_id,
    account_id: row.account_id,
    account_name: row.account_name,
    account_category_en: row.account_category_en,
    account_mobile: row.account_mobile,
    type: row.type,
    amount: paisaToDecimalString(row.amount_paisa),
    txn_date: row.txn_date,
    method: row.method,
    note: row.note,
    reference: row.reference,
    client_request_id: row.client_request_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  };
}

export function getOwnerTimezone(db: DB, ownerId: string): string {
  const row = db
    .prepare('SELECT timezone FROM business_settings WHERE owner_id = ?')
    .get(ownerId) as { timezone?: string } | undefined;
  return row?.timezone || 'Asia/Karachi';
}

export function listCategories(db: DB): AccountCategory[] {
  return db
    .prepare('SELECT id, code, name_en, name_ur FROM account_categories ORDER BY id')
    .all() as unknown as AccountCategory[];
}

export function getAccountWithBalance(
  db: DB,
  ownerId: string,
  accountId: string
): AccountWithBalance {
  const row = db
    .prepare(
      `SELECT a.*, c.code AS category_code, c.name_en AS category_name_en, c.name_ur AS category_name_ur,
              ab.total_given_paisa, ab.total_received_paisa, ab.balance_paisa,
              ab.transaction_count, ab.last_txn_at
       FROM accounts a
       JOIN account_categories c ON c.id = a.category_id
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE a.id = ? AND a.owner_id = ?`
    )
    .get(accountId, ownerId) as RawAccountRow | undefined;
  if (!row) {
    throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
  }
  return mapAccountRow(row);
}

export function listAccounts(
  db: DB,
  ownerId: string,
  opts: {
    q?: string;
    category?: string;
    status?: string;
    archived?: 'active' | 'archived' | 'all';
    sort?: string;
    page?: number;
    pageSize?: number;
  } = {}
): { items: AccountWithBalance[]; total: number } {
  const where: string[] = ['a.owner_id = ?'];
  const params: Array<string | number> = [ownerId];

  const archived = opts.archived ?? 'active';
  if (archived === 'active') {
    where.push('a.archived_at IS NULL');
  } else if (archived === 'archived') {
    where.push('a.archived_at IS NOT NULL');
  }

  if (opts.category && opts.category !== 'all') {
    where.push('c.code = ?');
    params.push(opts.category);
  }

  const q = opts.q?.trim();
  if (q) {
    const like = `%${q}%`;
    where.push(
      '(a.name LIKE ? OR COALESCE(a.title, \'\') LIKE ? OR COALESCE(a.mobile, \'\') LIKE ? OR COALESCE(a.whatsapp, \'\') LIKE ?)'
    );
    params.push(like, like, like, like);
  }

  if (opts.status === 'receivable') {
    where.push('ab.balance_paisa > 0');
  } else if (opts.status === 'payable') {
    where.push('ab.balance_paisa < 0');
  } else if (opts.status === 'settled') {
    where.push('ab.balance_paisa = 0');
  }

  let orderBy = 'ab.balance_paisa DESC, a.name COLLATE NOCASE ASC';
  switch (opts.sort) {
    case 'balance_asc':
      orderBy = 'ab.balance_paisa ASC, a.name COLLATE NOCASE ASC';
      break;
    case 'abs_desc':
      orderBy = 'ABS(ab.balance_paisa) DESC, a.name COLLATE NOCASE ASC';
      break;
    case 'name_asc':
      orderBy = 'a.name COLLATE NOCASE ASC';
      break;
    case 'recent':
      orderBy = 'COALESCE(ab.last_txn_at, a.created_at) DESC';
      break;
    case 'balance_desc':
    default:
      orderBy = 'ab.balance_paisa DESC, a.name COLLATE NOCASE ASC';
      break;
  }

  const whereSql = where.join(' AND ');
  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM accounts a
       JOIN account_categories c ON c.id = a.category_id
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE ${whereSql}`
    )
    .get(...params) as { cnt: number };

  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, opts.pageSize ?? 100));
  const offset = (page - 1) * pageSize;

  const rows = db
    .prepare(
      `SELECT a.*, c.code AS category_code, c.name_en AS category_name_en, c.name_ur AS category_name_ur,
              ab.total_given_paisa, ab.total_received_paisa, ab.balance_paisa,
              ab.transaction_count, ab.last_txn_at
       FROM accounts a
       JOIN account_categories c ON c.id = a.category_id
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as unknown as RawAccountRow[];

  return {
    items: rows.map(mapAccountRow),
    total: countRow.cnt,
  };
}

function resolveCategoryId(db: DB, category: string | number): number {
  const row =
    typeof category === 'number'
      ? (db
          .prepare('SELECT id FROM account_categories WHERE id = ?')
          .get(category) as { id: number } | undefined)
      : (db
          .prepare('SELECT id FROM account_categories WHERE code = ?')
          .get(category) as { id: number } | undefined);
  if (!row) {
    throw new HttpError(400, 'INVALID_CATEGORY', 'Invalid account category', 'category');
  }
  return row.id;
}

export function createAccount(
  db: DB,
  ownerId: string,
  input: {
    name: string;
    category: string | number;
    title?: string | null;
    mobile?: string | null;
    whatsapp?: string | null;
    notes?: string | null;
    opening_balance?: string | number;
    opening_direction?: 'receivable' | 'payable';
    opening_date?: string;
    wa_opt_in?: boolean;
    wa_opt_in_method?: string | null;
  }
): { account: AccountWithBalance; warnings: string[] } {
  const name = (input.name ?? '').trim();
  if (name.length < 2 || name.length > 80) {
    throw new HttpError(
      400,
      'INVALID_NAME',
      'Name must be between 2 and 80 characters',
      'name'
    );
  }
  const categoryId = resolveCategoryId(db, input.category);

  const mobileRes = normalizePhone(input.mobile);
  if (mobileRes.error) {
    throw new HttpError(400, 'INVALID_PHONE', mobileRes.error, 'mobile');
  }

  const waInput =
    input.whatsapp === undefined || input.whatsapp === ''
      ? input.mobile
      : input.whatsapp;
  const waRes = normalizePhone(waInput);
  if (waRes.error) {
    throw new HttpError(400, 'INVALID_WHATSAPP', waRes.error, 'whatsapp');
  }

  let openingPaisa = 0;
  if (
    input.opening_balance !== undefined &&
    input.opening_balance !== null &&
    String(input.opening_balance).trim() !== ''
  ) {
    try {
      const parsed = parsePaisa(input.opening_balance);
      if (parsed < 0) {
        throw new HttpError(
          400,
          'INVALID_OPENING_BALANCE',
          'Opening balance must be 0 or more; choose Receivable or Payable direction',
          'opening_balance'
        );
      }
      if (parsed > 99_999_999_999) {
        throw new HttpError(
          400,
          'INVALID_OPENING_BALANCE',
          'Opening balance exceeds maximum allowed',
          'opening_balance'
        );
      }
      if (parsed > 0) {
        if (
          input.opening_direction !== 'receivable' &&
          input.opening_direction !== 'payable'
        ) {
          throw new HttpError(
            400,
            'DIRECTION_REQUIRED',
            'Opening balance direction (Receivable or Payable) is required when amount > 0',
            'opening_direction'
          );
        }
        openingPaisa = input.opening_direction === 'payable' ? -parsed : parsed;
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(
        400,
        'INVALID_OPENING_BALANCE',
        err instanceof Error ? err.message : 'Invalid opening balance',
        'opening_balance'
      );
    }
  }

  const tz = getOwnerTimezone(db, ownerId);
  const openingDate = (input.opening_date ?? '').trim() || getTodayInTimezone(tz);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(openingDate)) {
    throw new HttpError(400, 'INVALID_DATE', 'Invalid opening date', 'opening_date');
  }

  const warnings: string[] = [];
  if (mobileRes.normalized) {
    const dup = db
      .prepare(
        'SELECT id, name FROM accounts WHERE owner_id = ? AND (mobile = ? OR whatsapp = ?)'
      )
      .get(ownerId, mobileRes.normalized, mobileRes.normalized) as
      | { id: string; name: string }
      | undefined;
    if (dup) {
      warnings.push(
        `Phone number ${mobileRes.normalized} is already used on "${dup.name}".`
      );
    }
  }

  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();
  const waOptInAt = input.wa_opt_in ? nowIso : null;
  const waOptInMethod = input.wa_opt_in
    ? (input.wa_opt_in_method?.trim() || 'in_person')
    : null;

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO accounts (
         id, owner_id, category_id, name, title, mobile, whatsapp, notes,
         opening_balance_paisa, opening_date, wa_opt_in_at, wa_opt_in_method,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      ownerId,
      categoryId,
      name,
      input.title?.trim() || null,
      mobileRes.normalized,
      waRes.normalized,
      input.notes?.trim() || null,
      openingPaisa,
      openingDate,
      waOptInAt,
      waOptInMethod,
      nowIso,
      nowIso
    );
  });

  return {
    account: getAccountWithBalance(db, ownerId, id),
    warnings,
  };
}

export function updateAccount(
  db: DB,
  ownerId: string,
  accountId: string,
  input: {
    name?: string;
    category?: string | number;
    title?: string | null;
    mobile?: string | null;
    whatsapp?: string | null;
    notes?: string | null;
    opening_balance?: string | number;
    opening_direction?: 'receivable' | 'payable';
    opening_date?: string;
    wa_opt_in?: boolean;
    wa_opt_in_method?: string | null;
    archived?: boolean;
    updated_at?: string;
  }
): { account: AccountWithBalance; warnings: string[] } {
  const existing = getAccountWithBalance(db, ownerId, accountId);

  if (input.updated_at && input.updated_at !== existing.updated_at) {
    throw new HttpError(
      409,
      'VERSION_CONFLICT',
      'Account was modified elsewhere. Please reload and try again.'
    );
  }

  // Handle archive/unarchive (SRS-015)
  if (typeof input.archived === 'boolean') {
    if (input.archived) {
      const balPaisa = parsePaisa(existing.balance);
      if (balPaisa !== 0) {
        throw new HttpError(
          400,
          'NON_ZERO_ARCHIVE',
          'Only settled accounts with a zero balance can be archived'
        );
      }
    }
    const nowIso = new Date().toISOString();
    db.prepare(
      'UPDATE accounts SET archived_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
    ).run(input.archived ? nowIso : null, nowIso, accountId, ownerId);
    return {
      account: getAccountWithBalance(db, ownerId, accountId),
      warnings: [],
    };
  }

  const name =
    input.name !== undefined ? input.name.trim() : existing.name;
  if (name.length < 2 || name.length > 80) {
    throw new HttpError(
      400,
      'INVALID_NAME',
      'Name must be between 2 and 80 characters',
      'name'
    );
  }

  const categoryId =
    input.category !== undefined
      ? resolveCategoryId(db, input.category)
      : existing.category_id;

  let mobile = existing.mobile;
  if (input.mobile !== undefined) {
    const res = normalizePhone(input.mobile);
    if (res.error) throw new HttpError(400, 'INVALID_PHONE', res.error, 'mobile');
    mobile = res.normalized;
  }

  let whatsapp = existing.whatsapp;
  if (input.whatsapp !== undefined) {
    const res = normalizePhone(input.whatsapp);
    if (res.error) throw new HttpError(400, 'INVALID_WHATSAPP', res.error, 'whatsapp');
    whatsapp = res.normalized;
  }

  let openingPaisa = parsePaisa(existing.opening_balance);
  if (input.opening_balance !== undefined) {
    try {
      const parsed = parsePaisa(input.opening_balance);
      if (parsed < 0) {
        throw new HttpError(
          400,
          'INVALID_OPENING_BALANCE',
          'Opening balance must be 0 or more',
          'opening_balance'
        );
      }
      if (parsed === 0) {
        openingPaisa = 0;
      } else {
        const dir =
          input.opening_direction ??
          (openingPaisa < 0 ? 'payable' : 'receivable');
        openingPaisa = dir === 'payable' ? -parsed : parsed;
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(
        400,
        'INVALID_OPENING_BALANCE',
        'Invalid opening balance',
        'opening_balance'
      );
    }
  }

  const openingDate = input.opening_date?.trim() || existing.opening_date;
  const title = input.title !== undefined ? (input.title?.trim() || null) : existing.title;
  const notes = input.notes !== undefined ? (input.notes?.trim() || null) : existing.notes;

  const nowIso = new Date().toISOString();
  let waOptInAt = existing.wa_opt_in_at;
  let waOptInMethod = existing.wa_opt_in_method;
  if (typeof input.wa_opt_in === 'boolean') {
    if (input.wa_opt_in) {
      waOptInAt = existing.wa_opt_in_at ?? nowIso;
      waOptInMethod = input.wa_opt_in_method?.trim() || existing.wa_opt_in_method || 'in_person';
    } else {
      waOptInAt = null;
      waOptInMethod = null;
    }
  }

  const warnings: string[] = [];
  if (mobile && mobile !== existing.mobile) {
    const dup = db
      .prepare(
        'SELECT id, name FROM accounts WHERE owner_id = ? AND id != ? AND (mobile = ? OR whatsapp = ?)'
      )
      .get(ownerId, accountId, mobile, mobile) as { id: string; name: string } | undefined;
    if (dup) {
      warnings.push(`Phone number ${mobile} is already used on "${dup.name}".`);
    }
  }

  const prevOpening = parsePaisa(existing.opening_balance);

  withTransaction(db, () => {
    db.prepare(
      `UPDATE accounts SET
         category_id = ?, name = ?, title = ?, mobile = ?, whatsapp = ?, notes = ?,
         opening_balance_paisa = ?, opening_date = ?,
         wa_opt_in_at = ?, wa_opt_in_method = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(
      categoryId,
      name,
      title,
      mobile,
      whatsapp,
      notes,
      openingPaisa,
      openingDate,
      waOptInAt,
      waOptInMethod,
      nowIso,
      accountId,
      ownerId
    );

    // SRS-014: opening balance changes shall be audited
    if (prevOpening !== openingPaisa || openingDate !== existing.opening_date) {
      db.prepare(
        `INSERT INTO transaction_audit (id, owner_id, transaction_id, account_id, action, old_values, new_values, changed_at)
         VALUES (?, ?, NULL, ?, 'opening_balance_edit', ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        ownerId,
        accountId,
        JSON.stringify({
          opening_balance: paisaToDecimalString(prevOpening),
          opening_date: existing.opening_date,
        }),
        JSON.stringify({
          opening_balance: paisaToDecimalString(openingPaisa),
          opening_date: openingDate,
        }),
        nowIso
      );
    }
  });

  return {
    account: getAccountWithBalance(db, ownerId, accountId),
    warnings,
  };
}

export function deleteZeroTxAccount(
  db: DB,
  ownerId: string,
  accountId: string
): void {
  const existing = getAccountWithBalance(db, ownerId, accountId);
  const allTxns = db
    .prepare('SELECT COUNT(*) AS cnt FROM transactions WHERE account_id = ? AND owner_id = ?')
    .get(accountId, ownerId) as { cnt: number };
  if (allTxns.cnt > 0) {
    throw new HttpError(
      400,
      'ARCHIVE_REQUIRED',
      'Accounts with transactions cannot be deleted; settle balance to 0 and archive instead'
    );
  }
  if (parsePaisa(existing.balance) !== 0) {
    throw new HttpError(
      400,
      'NON_ZERO_DELETE',
      'Cannot delete an account with a non-zero opening balance'
    );
  }
  db.prepare('DELETE FROM accounts WHERE id = ? AND owner_id = ?').run(
    accountId,
    ownerId
  );
}

export function getAccountLedger(
  db: DB,
  ownerId: string,
  accountId: string,
  filters: { from?: string; to?: string } = {}
): {
  account: AccountWithBalance;
  brought_forward: string;
  brought_forward_status: ReturnType<typeof getBalanceStatus>;
  entries: LedgerEntry[];
  period_given: string;
  period_received: string;
  closing_balance: string;
  closing_status: ReturnType<typeof getBalanceStatus>;
} {
  const account = getAccountWithBalance(db, ownerId, accountId);
  const from = filters.from?.trim() || null;
  const to = filters.to?.trim() || null;

  if (from && to && from > to) {
    throw new HttpError(
      400,
      'INVALID_DATE_RANGE',
      'From date cannot be after To date',
      'from'
    );
  }

  const allTxns = db
    .prepare(
      `SELECT * FROM transactions
       WHERE owner_id = ? AND account_id = ? AND deleted_at IS NULL
       ORDER BY txn_date ASC, created_at ASC, id ASC`
    )
    .all(ownerId, accountId) as unknown as RawTxnRow[];

  const openingPaisa = parsePaisa(account.opening_balance);
  let running = openingPaisa;
  let broughtForwardPaisa = openingPaisa;

  const entries: LedgerEntry[] = [];
  let periodGivenPaisa = 0;
  let periodReceivedPaisa = 0;

  if (!from && openingPaisa !== 0) {
    entries.push({
      id: `opening-${account.id}`,
      kind: 'opening',
      txn_date: account.opening_date,
      description: 'Opening Balance',
      method: null,
      note: null,
      reference: null,
      given: openingPaisa > 0 ? paisaToDecimalString(openingPaisa) : null,
      received: openingPaisa < 0 ? paisaToDecimalString(Math.abs(openingPaisa)) : null,
      running_balance: paisaToDecimalString(running),
      status: getBalanceStatus(running),
      created_at: account.created_at,
      updated_at: account.updated_at,
    });
  }

  for (const txn of allTxns) {
    const delta = txn.type === 'given' ? txn.amount_paisa : -txn.amount_paisa;
    if (from && txn.txn_date < from) {
      running += delta;
      broughtForwardPaisa += delta;
      continue;
    }
    if (to && txn.txn_date > to) {
      continue;
    }

    running += delta;
    if (txn.type === 'given') {
      periodGivenPaisa += txn.amount_paisa;
    } else {
      periodReceivedPaisa += txn.amount_paisa;
    }

    const parts = [
      txn.method.charAt(0).toUpperCase() + txn.method.slice(1),
      txn.reference ? `Ref: ${txn.reference}` : null,
      txn.note || null,
    ].filter(Boolean);

    entries.push({
      id: txn.id,
      kind: 'transaction',
      txn_date: txn.txn_date,
      description: parts.join(' · '),
      method: txn.method,
      note: txn.note,
      reference: txn.reference,
      given: txn.type === 'given' ? paisaToDecimalString(txn.amount_paisa) : null,
      received:
        txn.type === 'received' ? paisaToDecimalString(txn.amount_paisa) : null,
      running_balance: paisaToDecimalString(running),
      status: getBalanceStatus(running),
      created_at: txn.created_at,
      updated_at: txn.updated_at,
      type: txn.type,
      amount: paisaToDecimalString(txn.amount_paisa),
    });
  }

  return {
    account,
    brought_forward: paisaToDecimalString(broughtForwardPaisa),
    brought_forward_status: getBalanceStatus(broughtForwardPaisa),
    entries,
    period_given: paisaToDecimalString(periodGivenPaisa),
    period_received: paisaToDecimalString(periodReceivedPaisa),
    closing_balance: paisaToDecimalString(running),
    closing_status: getBalanceStatus(running),
  };
}

export function createTransaction(
  db: DB,
  ownerId: string,
  input: {
    account_id: string;
    type: TransactionType;
    amount: string | number;
    txn_date?: string;
    method?: PaymentMethod;
    note?: string | null;
    reference?: string | null;
    client_request_id?: string;
    confirm_duplicate?: boolean;
    confirm_flip?: boolean;
  }
): {
  transaction: TransactionRecord;
  account: AccountWithBalance;
  idempotent: boolean;
} {
  const clientRequestId = (input.client_request_id ?? '').trim() || crypto.randomUUID();

  // SRS-023: Idempotency check — repeat client_request_id returns original record
  const existingByReq = db
    .prepare(
      `SELECT t.*, a.name AS account_name, c.name_en AS account_category_en, a.mobile AS account_mobile
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN account_categories c ON c.id = a.category_id
       WHERE t.owner_id = ? AND t.client_request_id = ?`
    )
    .get(ownerId, clientRequestId) as RawTxnRow | undefined;
  if (existingByReq) {
    return {
      transaction: mapTxnRow(existingByReq),
      account: getAccountWithBalance(db, ownerId, existingByReq.account_id),
      idempotent: true,
    };
  }

  if (input.type !== 'given' && input.type !== 'received') {
    throw new HttpError(400, 'INVALID_TYPE', 'Type must be given or received', 'type');
  }

  const method: PaymentMethod = input.method ?? 'cash';
  if (method !== 'cash' && method !== 'bank' && method !== 'other') {
    throw new HttpError(400, 'INVALID_METHOD', 'Method must be cash, bank, or other', 'method');
  }

  let amountPaisa: number;
  try {
    amountPaisa = parsePositiveTransactionPaisa(input.amount);
  } catch (err) {
    throw new HttpError(
      400,
      'INVALID_AMOUNT',
      err instanceof MoneyValidationError ? err.message : 'Invalid amount',
      'amount'
    );
  }

  const tz = getOwnerTimezone(db, ownerId);
  const today = getTodayInTimezone(tz);
  const txnDate = (input.txn_date ?? '').trim() || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(txnDate)) {
    throw new HttpError(400, 'INVALID_DATE', 'Invalid transaction date', 'txn_date');
  }
  if (txnDate > today) {
    throw new HttpError(
      400,
      'FUTURE_DATE_NOT_ALLOWED',
      `Transaction date cannot be in the future (today is ${today})`,
      'txn_date'
    );
  }

  const account = getAccountWithBalance(db, ownerId, input.account_id);
  if (account.archived_at) {
    throw new HttpError(
      400,
      'ACCOUNT_ARCHIVED',
      'Cannot add transactions to an archived account. Unarchive it first.'
    );
  }

  // SRS-024: Duplicate check within 2 minutes on (account, type, amount, txn_date)
  if (!input.confirm_duplicate) {
    const twoMinAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const dup = db
      .prepare(
        `SELECT id, created_at FROM transactions
         WHERE owner_id = ? AND account_id = ? AND type = ? AND amount_paisa = ? AND txn_date = ?
           AND deleted_at IS NULL AND created_at >= ?
         LIMIT 1`
      )
      .get(ownerId, account.id, input.type, amountPaisa, txnDate, twoMinAgo) as
      | { id: string; created_at: string }
      | undefined;
    if (dup) {
      throw new HttpError(
        409,
        'DUPLICATE_WARNING',
        'A matching transaction for this person, type, amount, and date was just saved within 2 minutes. Save anyway?',
        'amount'
      );
    }
  }

  // SRS-025: Turning a receivable into a payable requires confirmation
  const prevBalPaisa = parsePaisa(account.balance);
  const delta = input.type === 'given' ? amountPaisa : -amountPaisa;
  const nextBalPaisa = prevBalPaisa + delta;
  if (!input.confirm_flip && prevBalPaisa > 0 && nextBalPaisa < 0) {
    throw new HttpError(
      409,
      'BALANCE_FLIP_CONFIRM',
      `This entry changes ${account.name}'s balance from Receivable (${paisaToDecimalString(prevBalPaisa)}) to Payable (${paisaToDecimalString(Math.abs(nextBalPaisa))}). Confirm to save.`,
      'amount',
      {
        previous_balance: account.balance,
        new_balance: paisaToDecimalString(nextBalPaisa),
      }
    );
  }

  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();
  const note = input.note?.trim() || null;
  const reference = input.reference?.trim() || null;

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO transactions (
         id, owner_id, account_id, type, amount_paisa, txn_date, method,
         note, reference, client_request_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      ownerId,
      account.id,
      input.type,
      amountPaisa,
      txnDate,
      method,
      note,
      reference,
      clientRequestId,
      nowIso,
      nowIso
    );

    db.prepare(
      `INSERT INTO transaction_audit (id, owner_id, transaction_id, account_id, action, old_values, new_values, changed_at)
       VALUES (?, ?, ?, ?, 'create', NULL, ?, ?)`
    ).run(
      crypto.randomUUID(),
      ownerId,
      id,
      account.id,
      JSON.stringify({
        account_id: account.id,
        type: input.type,
        amount: paisaToDecimalString(amountPaisa),
        txn_date: txnDate,
        method,
        note,
        reference,
      }),
      nowIso
    );
  });

  const savedRow = db
    .prepare(
      `SELECT t.*, a.name AS account_name, c.name_en AS account_category_en, a.mobile AS account_mobile
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN account_categories c ON c.id = a.category_id
       WHERE t.id = ? AND t.owner_id = ?`
    )
    .get(id, ownerId) as unknown as RawTxnRow;

  return {
    transaction: mapTxnRow(savedRow),
    account: getAccountWithBalance(db, ownerId, account.id),
    idempotent: false,
  };
}

export function updateTransaction(
  db: DB,
  ownerId: string,
  txnId: string,
  input: {
    account_id?: string;
    type?: TransactionType;
    amount?: string | number;
    txn_date?: string;
    method?: PaymentMethod;
    note?: string | null;
    reference?: string | null;
    updated_at: string;
  }
): { transaction: TransactionRecord; account: AccountWithBalance } {
  const existing = db
    .prepare('SELECT * FROM transactions WHERE id = ? AND owner_id = ? AND deleted_at IS NULL')
    .get(txnId, ownerId) as RawTxnRow | undefined;
  if (!existing) {
    throw new HttpError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
  }
  // SRS-028: Stale edit rejection
  if (!input.updated_at || input.updated_at !== existing.updated_at) {
    throw new HttpError(
      409,
      'VERSION_CONFLICT',
      'This entry was modified elsewhere. Please reload before editing.'
    );
  }

  const nextAccountId = input.account_id ?? existing.account_id;
  const targetAccount = getAccountWithBalance(db, ownerId, nextAccountId);
  if (targetAccount.archived_at) {
    throw new HttpError(
      400,
      'ACCOUNT_ARCHIVED',
      'Cannot move transaction to an archived account'
    );
  }

  const nextType = input.type ?? existing.type;
  if (nextType !== 'given' && nextType !== 'received') {
    throw new HttpError(400, 'INVALID_TYPE', 'Type must be given or received', 'type');
  }

  const nextMethod = input.method ?? existing.method;
  if (nextMethod !== 'cash' && nextMethod !== 'bank' && nextMethod !== 'other') {
    throw new HttpError(400, 'INVALID_METHOD', 'Invalid payment method', 'method');
  }

  let nextAmountPaisa = existing.amount_paisa;
  if (input.amount !== undefined) {
    try {
      nextAmountPaisa = parsePositiveTransactionPaisa(input.amount);
    } catch (err) {
      throw new HttpError(
        400,
        'INVALID_AMOUNT',
        err instanceof MoneyValidationError ? err.message : 'Invalid amount',
        'amount'
      );
    }
  }

  const tz = getOwnerTimezone(db, ownerId);
  const today = getTodayInTimezone(tz);
  const nextDate = input.txn_date?.trim() || existing.txn_date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
    throw new HttpError(400, 'INVALID_DATE', 'Invalid date', 'txn_date');
  }
  if (nextDate > today) {
    throw new HttpError(
      400,
      'FUTURE_DATE_NOT_ALLOWED',
      'Transaction date cannot be in the future',
      'txn_date'
    );
  }

  const nextNote = input.note !== undefined ? (input.note?.trim() || null) : existing.note;
  const nextRef =
    input.reference !== undefined ? (input.reference?.trim() || null) : existing.reference;
  const nowIso = new Date().toISOString();

  withTransaction(db, () => {
    db.prepare(
      `UPDATE transactions SET
         account_id = ?, type = ?, amount_paisa = ?, txn_date = ?, method = ?,
         note = ?, reference = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(
      nextAccountId,
      nextType,
      nextAmountPaisa,
      nextDate,
      nextMethod,
      nextNote,
      nextRef,
      nowIso,
      txnId,
      ownerId
    );

    db.prepare(
      `INSERT INTO transaction_audit (id, owner_id, transaction_id, account_id, action, old_values, new_values, changed_at)
       VALUES (?, ?, ?, ?, 'edit', ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      ownerId,
      txnId,
      nextAccountId,
      JSON.stringify({
        account_id: existing.account_id,
        type: existing.type,
        amount: paisaToDecimalString(existing.amount_paisa),
        txn_date: existing.txn_date,
        method: existing.method,
        note: existing.note,
        reference: existing.reference,
      }),
      JSON.stringify({
        account_id: nextAccountId,
        type: nextType,
        amount: paisaToDecimalString(nextAmountPaisa),
        txn_date: nextDate,
        method: nextMethod,
        note: nextNote,
        reference: nextRef,
      }),
      nowIso
    );
  });

  const savedRow = db
    .prepare(
      `SELECT t.*, a.name AS account_name, c.name_en AS account_category_en, a.mobile AS account_mobile
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN account_categories c ON c.id = a.category_id
       WHERE t.id = ? AND t.owner_id = ?`
    )
    .get(txnId, ownerId) as unknown as RawTxnRow;

  return {
    transaction: mapTxnRow(savedRow),
    account: getAccountWithBalance(db, ownerId, nextAccountId),
  };
}

export function softDeleteTransaction(
  db: DB,
  ownerId: string,
  txnId: string,
  expectedUpdatedAt?: string
): { account: AccountWithBalance } {
  const existing = db
    .prepare('SELECT * FROM transactions WHERE id = ? AND owner_id = ? AND deleted_at IS NULL')
    .get(txnId, ownerId) as RawTxnRow | undefined;
  if (!existing) {
    throw new HttpError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
  }
  if (expectedUpdatedAt && expectedUpdatedAt !== existing.updated_at) {
    throw new HttpError(
      409,
      'VERSION_CONFLICT',
      'This entry was modified elsewhere. Please reload before deleting.'
    );
  }

  const nowIso = new Date().toISOString();
  withTransaction(db, () => {
    db.prepare(
      'UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
    ).run(nowIso, nowIso, txnId, ownerId);

    db.prepare(
      `INSERT INTO transaction_audit (id, owner_id, transaction_id, account_id, action, old_values, new_values, changed_at)
       VALUES (?, ?, ?, ?, 'delete', ?, NULL, ?)`
    ).run(
      crypto.randomUUID(),
      ownerId,
      txnId,
      existing.account_id,
      JSON.stringify({
        account_id: existing.account_id,
        type: existing.type,
        amount: paisaToDecimalString(existing.amount_paisa),
        txn_date: existing.txn_date,
        method: existing.method,
        note: existing.note,
        reference: existing.reference,
      }),
      nowIso
    );
  });

  return {
    account: getAccountWithBalance(db, ownerId, existing.account_id),
  };
}

export function listTransactions(
  db: DB,
  ownerId: string,
  filters: {
    q?: string;
    type?: string;
    category?: string;
    method?: string;
    from?: string;
    to?: string;
    account_id?: string;
    page?: number;
    pageSize?: number;
  } = {}
): {
  items: TransactionRecord[];
  total: number;
  total_given: string;
  total_received: string;
} {
  const where: string[] = ['t.owner_id = ?', 't.deleted_at IS NULL'];
  const params: Array<string | number> = [ownerId];

  if (filters.account_id) {
    where.push('t.account_id = ?');
    params.push(filters.account_id);
  }
  if (filters.type === 'given' || filters.type === 'received') {
    where.push('t.type = ?');
    params.push(filters.type);
  }
  if (filters.method === 'cash' || filters.method === 'bank' || filters.method === 'other') {
    where.push('t.method = ?');
    params.push(filters.method);
  }
  if (filters.category && filters.category !== 'all') {
    where.push('c.code = ?');
    params.push(filters.category);
  }
  if (filters.from && filters.to && filters.from > filters.to) {
    throw new HttpError(400, 'INVALID_DATE_RANGE', 'From date cannot be after To date');
  }
  if (filters.from) {
    where.push('t.txn_date >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    where.push('t.txn_date <= ?');
    params.push(filters.to);
  }

  const q = filters.q?.trim();
  if (q) {
    const like = `%${q}%`;
    where.push(
      '(a.name LIKE ? OR COALESCE(a.title, \'\') LIKE ? OR COALESCE(a.mobile, \'\') LIKE ? OR COALESCE(t.reference, \'\') LIKE ? OR COALESCE(t.note, \'\') LIKE ?)'
    );
    params.push(like, like, like, like, like);
  }

  const whereSql = where.join(' AND ');
  const agg = db
    .prepare(
      `SELECT
         COUNT(*) AS cnt,
         COALESCE(SUM(CASE WHEN t.type = 'given' THEN t.amount_paisa ELSE 0 END), 0) AS given_paisa,
         COALESCE(SUM(CASE WHEN t.type = 'received' THEN t.amount_paisa ELSE 0 END), 0) AS received_paisa
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN account_categories c ON c.id = a.category_id
       WHERE ${whereSql}`
    )
    .get(...params) as { cnt: number; given_paisa: number; received_paisa: number };

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, filters.pageSize ?? 50));
  const offset = (page - 1) * pageSize;

  const rows = db
    .prepare(
      `SELECT t.*, a.name AS account_name, c.name_en AS account_category_en, a.mobile AS account_mobile
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN account_categories c ON c.id = a.category_id
       WHERE ${whereSql}
       ORDER BY t.txn_date DESC, t.created_at DESC, t.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as unknown as RawTxnRow[];

  return {
    items: rows.map(mapTxnRow),
    total: agg.cnt,
    total_given: paisaToDecimalString(agg.given_paisa),
    total_received: paisaToDecimalString(agg.received_paisa),
  };
}

export function getDashboardSummary(db: DB, ownerId: string): DashboardSummary {
  const balances = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN ab.balance_paisa > 0 THEN ab.balance_paisa ELSE 0 END), 0) AS total_receivable_paisa,
         COALESCE(SUM(CASE WHEN ab.balance_paisa < 0 THEN ABS(ab.balance_paisa) ELSE 0 END), 0) AS total_payable_paisa,
         COALESCE(SUM(ab.total_given_paisa), 0) AS total_given_paisa,
         COALESCE(SUM(ab.total_received_paisa), 0) AS total_received_paisa,
         COUNT(CASE WHEN a.archived_at IS NULL THEN 1 END) AS active_accounts
       FROM accounts a
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE a.owner_id = ?`
    )
    .get(ownerId) as {
    total_receivable_paisa: number;
    total_payable_paisa: number;
    total_given_paisa: number;
    total_received_paisa: number;
    active_accounts: number;
  };

  const netPaisa = balances.total_receivable_paisa - balances.total_payable_paisa;

  const recentRows = db
    .prepare(
      `SELECT t.*, a.name AS account_name, c.name_en AS account_category_en, a.mobile AS account_mobile
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN account_categories c ON c.id = a.category_id
       WHERE t.owner_id = ? AND t.deleted_at IS NULL
       ORDER BY t.txn_date DESC, t.created_at DESC, t.id DESC
       LIMIT 10`
    )
    .all(ownerId) as unknown as RawTxnRow[];

  // Last 6 months activity
  const tz = getOwnerTimezone(db, ownerId);
  const today = getTodayInTimezone(tz);
  const [yr, mo] = today.split('-').map(Number);
  const months: Array<{ month: string; label: string }> = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(yr, mo - 1 - i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
    months.push({ month: key, label });
  }

  const startMonth = `${months[0].month}-01`;
  const monthlyRows = db
    .prepare(
      `SELECT substr(txn_date, 1, 7) AS ym,
              COALESCE(SUM(CASE WHEN type = 'given' THEN amount_paisa ELSE 0 END), 0) AS given_paisa,
              COALESCE(SUM(CASE WHEN type = 'received' THEN amount_paisa ELSE 0 END), 0) AS received_paisa
       FROM transactions
       WHERE owner_id = ? AND deleted_at IS NULL AND txn_date >= ?
       GROUP BY ym`
    )
    .all(ownerId, startMonth) as Array<{
    ym: string;
    given_paisa: number;
    received_paisa: number;
  }>;

  const monthlyMap = new Map(monthlyRows.map((r) => [r.ym, r]));
  const monthly_activity = months.map((m) => {
    const hit = monthlyMap.get(m.month);
    return {
      month: m.month,
      label: m.label,
      given: paisaToDecimalString(hit?.given_paisa ?? 0),
      received: paisaToDecimalString(hit?.received_paisa ?? 0),
    };
  });

  return {
    total_receivable: paisaToDecimalString(balances.total_receivable_paisa),
    total_payable: paisaToDecimalString(balances.total_payable_paisa),
    total_given: paisaToDecimalString(balances.total_given_paisa),
    total_received: paisaToDecimalString(balances.total_received_paisa),
    active_accounts: balances.active_accounts,
    net_outstanding: paisaToDecimalString(netPaisa),
    net_status: getBalanceStatus(netPaisa),
    recent_transactions: recentRows.map(mapTxnRow),
    monthly_activity,
  };
}

export function getAuditLogForAccount(
  db: DB,
  ownerId: string,
  accountId: string
): TransactionAuditRecord[] {
  const rows = db
    .prepare(
      `SELECT * FROM transaction_audit
       WHERE owner_id = ? AND account_id = ?
       ORDER BY changed_at DESC
       LIMIT 100`
    )
    .all(ownerId, accountId) as Array<{
    id: string;
    owner_id: string;
    transaction_id: string | null;
    account_id: string | null;
    action: TransactionAuditRecord['action'];
    old_values: string | null;
    new_values: string | null;
    changed_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    owner_id: r.owner_id,
    transaction_id: r.transaction_id,
    account_id: r.account_id,
    action: r.action,
    old_values: r.old_values ? JSON.parse(r.old_values) : null,
    new_values: r.new_values ? JSON.parse(r.new_values) : null,
    changed_at: r.changed_at,
  }));
}

export function globalSearch(
  db: DB,
  ownerId: string,
  query: string
): { accounts: AccountWithBalance[]; transactions: TransactionRecord[] } {
  const q = query.trim();
  if (!q) {
    return { accounts: [], transactions: [] };
  }
  const accounts = listAccounts(db, ownerId, { q, archived: 'all', pageSize: 20 }).items;
  const transactions = listTransactions(db, ownerId, { q, pageSize: 20 }).items;
  return { accounts, transactions };
}
