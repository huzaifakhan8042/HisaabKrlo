import React, { useMemo, useState } from 'react';
import { Delete, Loader2, Trash2, X } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { formatPKR } from '../../shared/money.ts';
import { getTodayInTimezone } from '../../shared/schedule.ts';
import type {
  AccountWithBalance,
  LedgerEntry,
  PaymentMethod,
  TransactionType,
} from '../../shared/types.ts';

interface Props {
  accounts: AccountWithBalance[];
  timezone: string;
  initialAccountId?: string;
  initialType?: TransactionType;
  editingEntry?: { entry: LedgerEntry; accountId: string } | null;
  onClose: () => void;
  onAddPersonShortcut: () => void;
  onSaved: (info: {
    account: AccountWithBalance;
    transactionId?: string;
    updatedAt?: string;
    message: string;
    canUndo?: boolean;
  }) => void;
}

export const TransactionModal: React.FC<Props> = ({
  accounts,
  timezone,
  initialAccountId,
  initialType = 'given',
  editingEntry,
  onClose,
  onAddPersonShortcut,
  onSaved,
}) => {
  const isEdit = Boolean(editingEntry);
  const today = getTodayInTimezone(timezone);

  // Recent accounts first (PRD Section 9 Flow 3)
  const sortedAccounts = useMemo(() => {
    return [...accounts]
      .filter((a) => !a.archived_at || a.id === editingEntry?.accountId)
      .sort((a, b) => {
        const at = a.last_txn_at || a.created_at;
        const bt = b.last_txn_at || b.created_at;
        return bt.localeCompare(at);
      });
  }, [accounts, editingEntry]);

  const [accountId, setAccountId] = useState(
    editingEntry?.accountId ?? initialAccountId ?? sortedAccounts[0]?.id ?? ''
  );
  const [personQuery, setPersonQuery] = useState('');
  const [type, setType] = useState<TransactionType>(
    editingEntry?.entry.type ?? initialType
  );
  const [amountStr, setAmountStr] = useState(
    editingEntry?.entry.amount
      ? Number(editingEntry.entry.amount).toString()
      : ''
  );
  const [txnDate, setTxnDate] = useState(editingEntry?.entry.txn_date ?? today);
  const [method, setMethod] = useState<PaymentMethod>(
    editingEntry?.entry.method ?? 'cash'
  );
  const [note, setNote] = useState(editingEntry?.entry.note ?? '');
  const [reference, setReference] = useState(editingEntry?.entry.reference ?? '');
  const [showKeypad, setShowKeypad] = useState(!isEdit);

  // Stable client_request_id for idempotency across retries (SRS-023)
  const [clientRequestId] = useState(() => crypto.randomUUID());

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    kind: 'duplicate' | 'flip' | 'edit' | 'delete';
    message: string;
  } | null>(null);

  const filteredAccounts = useMemo(() => {
    const q = personQuery.trim().toLowerCase();
    if (!q) return sortedAccounts;
    return sortedAccounts.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.mobile ?? '').includes(q) ||
        (a.title ?? '').toLowerCase().includes(q)
    );
  }, [sortedAccounts, personQuery]);

  const pressKey = (k: string) => {
    setError(null);
    if (k === 'C') {
      setAmountStr('');
      return;
    }
    if (k === 'DEL') {
      setAmountStr((prev) => prev.slice(0, -1));
      return;
    }
    if (k === '.') {
      if (amountStr.includes('.')) return;
      setAmountStr((prev) => (prev === '' ? '0.' : prev + '.'));
      return;
    }
    // Check 2 decimal places max
    const dotIdx = amountStr.indexOf('.');
    if (dotIdx !== -1 && amountStr.length - dotIdx > 2) return;
    if (amountStr === '0') {
      setAmountStr(k);
    } else {
      setAmountStr((prev) => prev + k);
    }
  };

  const executeSave = async (opts: {
    confirmDuplicate?: boolean;
    confirmFlip?: boolean;
    confirmedEdit?: boolean;
  } = {}) => {
    setError(null);
    if (!accountId) {
      setError('Please select a person');
      return;
    }
    if (!amountStr || Number(amountStr) <= 0) {
      setError('Enter an amount greater than 0');
      return;
    }
    if (txnDate > today) {
      setError('Date cannot be in the future');
      return;
    }

    if (isEdit && !opts.confirmedEdit) {
      setConfirmState({
        kind: 'edit',
        message:
          'Save changes to this entry? Balances will recalculate and an audit record will be added.',
      });
      return;
    }

    setSaving(true);
    try {
      if (isEdit && editingEntry) {
        const res = await api.updateTransaction(editingEntry.entry.id, {
          account_id: accountId,
          type,
          amount: amountStr,
          txn_date: txnDate,
          method,
          note: note.trim() || null,
          reference: reference.trim() || null,
          updated_at: editingEntry.entry.updated_at,
        });
        onSaved({
          account: res.account,
          message: `Updated entry · Balance: ${formatPKR(res.account.balance, { abs: true })}`,
        });
      } else {
        const res = await api.createTransaction({
          account_id: accountId,
          type,
          amount: amountStr,
          txn_date: txnDate,
          method,
          note: note.trim() || null,
          reference: reference.trim() || null,
          client_request_id: clientRequestId,
          confirm_duplicate: opts.confirmDuplicate,
          confirm_flip: opts.confirmFlip,
        });
        onSaved({
          account: res.account,
          transactionId: res.transaction.id,
          updatedAt: res.transaction.updated_at,
          canUndo: !res.idempotent,
          message: `Saved ${formatPKR(res.transaction.amount)} ${
            type === 'given' ? 'Given' : 'Received'
          } · New balance: ${formatPKR(res.account.balance, { abs: true })} (${
            res.account.status
          })`,
        });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'DUPLICATE_WARNING') {
          setConfirmState({ kind: 'duplicate', message: err.message });
        } else if (err.code === 'BALANCE_FLIP_CONFIRM') {
          setConfirmState({ kind: 'flip', message: err.message });
        } else {
          setError(err.message);
        }
      } else {
        setError('Save failed. Your typed data is kept — please Retry.');
      }
    } finally {
      setSaving(false);
    }
  };

  const executeDelete = async () => {
    if (!editingEntry) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.deleteTransaction(
        editingEntry.entry.id,
        editingEntry.entry.updated_at
      );
      onSaved({
        account: res.account,
        message: `Entry deleted · Recalculated balance: ${formatPKR(res.account.balance, {
          abs: true,
        })}`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete entry');
    } finally {
      setSaving(false);
    }
  };

  if (sortedAccounts.length === 0) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-xl">
          <h3 className="text-base font-bold text-slate-900">No person added yet</h3>
          <p className="text-xs text-slate-500">
            Add a customer, supplier, or contact first before recording money.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 touch-target rounded-xl border border-slate-300 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onAddPersonShortcut}
              className="flex-1 touch-target rounded-xl bg-teal-700 text-white text-xs font-bold"
            >
              Add Person
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[94vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-base text-slate-900">
            {isEdit ? 'Edit Entry' : 'Record Money'}
          </h3>
          <div className="flex items-center gap-1">
            {isEdit && (
              <button
                type="button"
                onClick={() =>
                  setConfirmState({
                    kind: 'delete',
                    message:
                      'Delete this transaction? Balances will recalculate and an audit row will remain.',
                  })
                }
                className="touch-target px-3 rounded-lg text-red-600 text-xs font-bold inline-flex items-center gap-1 hover:bg-red-50"
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="touch-target flex items-center justify-center text-slate-500"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-3.5">
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-medium flex items-center justify-between gap-2">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void executeSave()}
                className="underline font-bold shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Given / Received Toggle */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('given')}
              className={`touch-target rounded-xl border-2 font-bold text-sm flex items-center justify-center gap-2 transition ${
                type === 'given'
                  ? 'bg-orange-600 border-orange-600 text-white shadow-sm'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <span>Money Given</span>
              <span className="font-urdu text-xs" dir="rtl">
                دیا
              </span>
            </button>
            <button
              type="button"
              onClick={() => setType('received')}
              className={`touch-target rounded-xl border-2 font-bold text-sm flex items-center justify-center gap-2 transition ${
                type === 'received'
                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <span>Money Received</span>
              <span className="font-urdu text-xs" dir="rtl">
                وصول کیا
              </span>
            </button>
          </div>

          {/* Person Picker */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Person *
            </label>
            {sortedAccounts.length > 5 && (
              <input
                type="text"
                value={personQuery}
                onChange={(e) => setPersonQuery(e.target.value)}
                placeholder="Filter people..."
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-xs mb-1.5"
              />
            )}
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium"
            >
              {filteredAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.category_name_en}
                  {a.mobile ? ` · ${a.mobile}` : ''} (
                  {formatPKR(a.balance, { abs: true })} {a.status})
                </option>
              ))}
            </select>
          </div>

          {/* Amount Input + Optional Keypad */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700">
                Amount (PKR) *
              </label>
              <button
                type="button"
                onClick={() => setShowKeypad((v) => !v)}
                className="text-[11px] font-semibold text-teal-700"
              >
                {showKeypad ? 'Hide Keypad' : 'Show Keypad'}
              </button>
            </div>
            <div className="relative">
              <span className="absolute left-3.5 top-3.5 text-sm font-bold text-slate-400">
                PKR
              </span>
              <input
                type="number"
                min="0.01"
                max="999999999.99"
                step="0.01"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0"
                className="w-full h-12 rounded-xl border-2 border-slate-300 pl-14 pr-4 text-xl font-extrabold text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
              />
            </div>

            {showKeypad && (
              <div className="mt-2 grid grid-cols-3 gap-1.5 bg-slate-100 p-2 rounded-xl">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'DEL'].map(
                  (k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => pressKey(k)}
                      className="h-12 rounded-lg bg-white border border-slate-200 font-bold text-base text-slate-800 active:bg-slate-200 flex items-center justify-center"
                    >
                      {k === 'DEL' ? <Delete className="w-5 h-5" /> : k}
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          {/* Date & Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Date * (Max today)
              </label>
              <input
                type="date"
                max={today}
                value={txnDate}
                onChange={(e) => setTxnDate(e.target.value)}
                className="w-full h-11 rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Method
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['cash', 'bank', 'other'] as PaymentMethod[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMethod(m)}
                    className={`h-11 rounded-xl border text-xs font-bold capitalize ${
                      method === m
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Reference & Note */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Reference (e.g. INV-1042)"
              className="h-11 rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note / item detail"
              className="h-11 rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          {/* Confirmation Dialog Box */}
          {confirmState && (
            <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3.5 space-y-2.5">
              <p className="text-xs font-semibold text-amber-900">
                {confirmState.message}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmState(null)}
                  className="flex-1 min-h-[42px] rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    const k = confirmState.kind;
                    setConfirmState(null);
                    if (k === 'duplicate') {
                      void executeSave({ confirmDuplicate: true });
                    } else if (k === 'flip') {
                      void executeSave({ confirmDuplicate: true, confirmFlip: true });
                    } else if (k === 'edit') {
                      void executeSave({ confirmedEdit: true });
                    } else if (k === 'delete') {
                      void executeDelete();
                    }
                  }}
                  className={`flex-1 min-h-[42px] rounded-lg text-white text-xs font-bold ${
                    confirmState.kind === 'delete'
                      ? 'bg-red-600'
                      : 'bg-teal-700'
                  }`}
                >
                  Confirm
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => void executeSave()}
            className={`w-full touch-target rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 ${
              type === 'given'
                ? 'bg-orange-600 hover:bg-orange-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {isEdit
              ? 'Update Entry'
              : type === 'given'
              ? 'Save Money Given (دیا)'
              : 'Save Money Received (وصول کیا)'}
          </button>
        </div>
      </div>
    </div>
  );
};
