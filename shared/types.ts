export type AccountCategoryCode =
  | 'customer'
  | 'supplier'
  | 'business_partner'
  | 'personal_contact'
  | 'other';

export interface AccountCategory {
  id: number;
  code: AccountCategoryCode;
  name_en: string;
  name_ur: string;
}

export type TransactionType = 'given' | 'received';
export type PaymentMethod = 'cash' | 'bank' | 'other';
export type BalanceStatus = 'receivable' | 'payable' | 'settled';

export type ReminderMode = 'assisted' | 'automatic';
export type IntervalUnit = 'hour' | 'day' | 'month';
export type ReminderStatus = 'active' | 'paused' | 'stopped' | 'completed';
export type ExecutionStatus =
  | 'pending'
  | 'awaiting_owner'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'skipped'
  | 'unknown'
  | 'expired';

export interface User {
  id: string;
  email: string;
  created_at: string;
}

export interface BusinessSettings {
  owner_id: string;
  business_name: string;
  language: 'en_ur' | 'en';
  timezone: string;
  send_start: string; // HH:mm
  send_end: string;   // HH:mm
  wa_policy_cleared: boolean;
  wa_phone_number_id: string | null;
  wa_business_id: string | null;
  wa_display_number: string | null;
  wa_status: 'disconnected' | 'connected';
  app_pin_enabled?: boolean;
}

export interface AccountWithBalance {
  id: string;
  owner_id: string;
  category_id: number;
  category_code: AccountCategoryCode;
  category_name_en: string;
  category_name_ur: string;
  name: string;
  title: string | null;
  mobile: string | null;
  whatsapp: string | null;
  notes: string | null;
  opening_balance: string; // decimal string
  opening_date: string;    // YYYY-MM-DD
  wa_opt_in_at: string | null;
  wa_opt_in_method: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  total_given: string;     // decimal string
  total_received: string;  // decimal string
  balance: string;         // signed decimal string
  status: BalanceStatus;
  transaction_count: number;
  last_txn_at: string | null;
}

export interface TransactionRecord {
  id: string;
  owner_id: string;
  account_id: string;
  account_name?: string;
  account_category_en?: string;
  account_mobile?: string | null;
  type: TransactionType;
  amount: string; // positive decimal string
  txn_date: string; // YYYY-MM-DD
  method: PaymentMethod;
  note: string | null;
  reference: string | null;
  client_request_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface LedgerEntry {
  id: string;
  kind: 'opening' | 'transaction';
  txn_date: string;
  description: string;
  method: PaymentMethod | null;
  note: string | null;
  reference: string | null;
  given: string | null;
  received: string | null;
  running_balance: string;
  status: BalanceStatus;
  created_at: string;
  updated_at: string;
  type?: TransactionType;
  amount?: string;
}

export interface TransactionAuditRecord {
  id: string;
  owner_id: string;
  transaction_id: string | null;
  account_id: string | null;
  action: 'create' | 'edit' | 'delete' | 'opening_balance_edit';
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  changed_at: string;
}

export interface ReminderRecord {
  id: string;
  owner_id: string;
  account_id: string;
  account_name?: string;
  account_balance?: string;
  account_status?: BalanceStatus;
  account_archived?: boolean;
  account_wa_opt_in_at?: string | null;
  whatsapp: string;
  interval_value: number;
  interval_unit: IntervalUnit;
  message: string | null;
  template_name: string | null;
  mode: ReminderMode;
  start_at: string;
  end_at: string | null;
  next_run_at: string | null;
  status: ReminderStatus;
  created_at: string;
  updated_at: string;
}

export interface ReminderExecutionRecord {
  id: string;
  owner_id: string;
  reminder_id: string;
  account_id?: string;
  account_name?: string;
  whatsapp?: string;
  mode?: ReminderMode;
  message_preview?: string;
  scheduled_for: string;
  status: ExecutionStatus;
  amount: string | null;
  provider_message_id: string | null;
  attempts: number;
  next_retry_at: string | null;
  error_code: string | null;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface DashboardSummary {
  total_receivable: string;
  total_payable: string;
  total_given: string;
  total_received: string;
  active_accounts: number;
  net_outstanding: string;
  net_status: BalanceStatus;
  recent_transactions: TransactionRecord[];
  monthly_activity: Array<{
    month: string; // YYYY-MM
    label: string;
    given: string;
    received: string;
  }>;
}
