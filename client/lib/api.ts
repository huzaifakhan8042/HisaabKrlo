import type {
  AccountCategory,
  AccountWithBalance,
  BusinessSettings,
  DashboardSummary,
  LedgerEntry,
  ReminderExecutionRecord,
  ReminderRecord,
  TransactionAuditRecord,
  TransactionRecord,
  User,
} from '../../shared/types.ts';

const TOKEN_KEY = 'khata_session_token';
const CACHE_PREFIX = 'khata_cache_v1_';

export class ApiError extends Error {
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

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearLocalSessionData(): void {
  localStorage.removeItem(TOKEN_KEY);
  const toRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(CACHE_PREFIX)) {
      toRemove.push(k);
    }
  }
  toRemove.forEach((k) => localStorage.removeItem(k));
}

export function readOfflineCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeOfflineCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { cacheKey?: string } = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers ?? {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(path, { ...options, headers });
  } catch (networkErr) {
    if (options.method === undefined || options.method === 'GET') {
      if (options.cacheKey) {
        const cached = readOfflineCache<T>(options.cacheKey);
        if (cached) return cached;
      }
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Unable to connect. Check your internet connection and retry.'
    );
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { message: text };
    }
  }

  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/signin') {
      // keep token removal explicit on auth failure
    }
    throw new ApiError(
      res.status,
      String(json.code ?? 'API_ERROR'),
      String(json.message ?? 'Request failed'),
      typeof json.field === 'string' ? json.field : undefined,
      typeof json.details === 'object' && json.details !== null
        ? (json.details as Record<string, unknown>)
        : undefined
    );
  }

  if ((options.method === undefined || options.method === 'GET') && options.cacheKey) {
    writeOfflineCache(options.cacheKey, json);
  }
  return json as T;
}

export const api = {
  // Auth
  signup: (data: { email: string; password: string; business_name: string }) =>
    request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  signin: (data: { email: string; password: string }) =>
    request<{ token: string; user: User }>('/api/auth/signin', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  googleSignIn: (email?: string) =>
    request<{ token: string; user: User }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetRequest: (email: string) =>
    request<{ message: string; demo_reset_code?: string }>('/api/auth/reset-request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetConfirm: (data: { email: string; code: string; new_password: string }) =>
    request<{ message: string }>('/api/auth/reset-confirm', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  me: () =>
    request<{ user: User; settings: BusinessSettings }>('/api/auth/me', {
      cacheKey: 'auth_me',
    }),
  signout: () => request<{ ok: boolean }>('/api/auth/signout', { method: 'POST' }),

  // Categories & Dashboard
  categories: () =>
    request<{ items: AccountCategory[] }>('/api/categories', {
      cacheKey: 'categories',
    }),
  dashboard: () =>
    request<DashboardSummary>('/api/dashboard', { cacheKey: 'dashboard' }),
  search: (q: string) =>
    request<{ accounts: AccountWithBalance[]; transactions: TransactionRecord[] }>(
      `/api/search?q=${encodeURIComponent(q)}`
    ),

  // Accounts
  listAccounts: (params: Record<string, string | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return request<{ items: AccountWithBalance[]; total: number }>(
      `/api/accounts?${qs.toString()}`,
      { cacheKey: `accounts_${qs.toString()}` }
    );
  },
  createAccount: (data: Record<string, unknown>) =>
    request<{ account: AccountWithBalance; warnings: string[] }>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getAccount: (id: string) =>
    request<{ account: AccountWithBalance }>(`/api/accounts/${id}`, {
      cacheKey: `account_${id}`,
    }),
  updateAccount: (id: string, data: Record<string, unknown>) =>
    request<{ account: AccountWithBalance; warnings: string[] }>(`/api/accounts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteAccount: (id: string) =>
    request<{ deleted: boolean }>(`/api/accounts/${id}`, { method: 'DELETE' }),
  getLedger: (id: string, from?: string, to?: string) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return request<{
      account: AccountWithBalance;
      brought_forward: string;
      brought_forward_status: 'receivable' | 'payable' | 'settled';
      entries: LedgerEntry[];
      period_given: string;
      period_received: string;
      closing_balance: string;
      closing_status: 'receivable' | 'payable' | 'settled';
    }>(`/api/accounts/${id}/ledger?${qs.toString()}`, {
      cacheKey: `ledger_${id}_${qs.toString()}`,
    });
  },
  getAudit: (accountId: string) =>
    request<{ items: TransactionAuditRecord[] }>(`/api/accounts/${accountId}/audit`),

  // Transactions
  listTransactions: (params: Record<string, string | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return request<{
      items: TransactionRecord[];
      total: number;
      total_given: string;
      total_received: string;
    }>(`/api/transactions?${qs.toString()}`, {
      cacheKey: `txns_${qs.toString()}`,
    });
  },
  createTransaction: (data: Record<string, unknown>) =>
    request<{
      transaction: TransactionRecord;
      account: AccountWithBalance;
      idempotent: boolean;
    }>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateTransaction: (id: string, data: Record<string, unknown>) =>
    request<{ transaction: TransactionRecord; account: AccountWithBalance }>(
      `/api/transactions/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      }
    ),
  deleteTransaction: (id: string, updatedAt?: string) =>
    request<{ account: AccountWithBalance }>(
      `/api/transactions/${id}${updatedAt ? `?updated_at=${encodeURIComponent(updatedAt)}` : ''}`,
      { method: 'DELETE' }
    ),

  // Reminders
  listReminders: () =>
    request<{ items: ReminderRecord[] }>('/api/reminders', {
      cacheKey: 'reminders',
    }),
  createReminder: (data: Record<string, unknown>) =>
    request<{ reminder: ReminderRecord }>('/api/reminders', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateReminder: (id: string, data: Record<string, unknown>) =>
    request<{ reminder: ReminderRecord }>(`/api/reminders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  runDueReminders: (simulateOutcome?: string) =>
    request<{
      processed: number;
      skipped: number;
      created_executions: ReminderExecutionRecord[];
    }>('/api/reminders/run-due', {
      method: 'POST',
      body: JSON.stringify({ simulate_outcome: simulateOutcome }),
    }),
  listReminderHistory: (status?: string) =>
    request<{ items: ReminderExecutionRecord[] }>(
      `/api/reminders/history${status ? `?status=${encodeURIComponent(status)}` : ''}`,
      { cacheKey: `rem_history_${status ?? 'all'}` }
    ),
  confirmExecution: (id: string, sent: boolean) =>
    request<{ execution: ReminderExecutionRecord }>(`/api/executions/${id}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ sent }),
    }),
  retryExecution: (id: string) =>
    request<{ execution: ReminderExecutionRecord }>(`/api/executions/${id}/retry`, {
      method: 'POST',
    }),
  notifications: () =>
    request<{
      due_assisted: ReminderExecutionRecord[];
      failed: ReminderExecutionRecord[];
      upcoming: ReminderRecord[];
      completed_or_settled: ReminderRecord[];
    }>('/api/notifications'),

  // Settings
  getSettings: () =>
    request<{ settings: BusinessSettings }>('/api/settings', {
      cacheKey: 'settings',
    }),
  updateSettings: (data: Record<string, unknown>) =>
    request<{ settings: BusinessSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  verifyPin: (pin: string) =>
    request<{ valid: boolean }>('/api/settings/verify-pin', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),
  connectWhatsApp: (data: Record<string, unknown>) =>
    request<{ settings: BusinessSettings }>('/api/whatsapp/connection', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  disconnectWhatsApp: () =>
    request<{ settings: BusinessSettings }>('/api/whatsapp/connection', {
      method: 'DELETE',
    }),
  exportData: () => request<Record<string, unknown>>('/api/export'),
  requestDeletion: (reason?: string) =>
    request<{ request_id: string; status: string; message: string }>(
      '/api/account-deletion',
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),
};
