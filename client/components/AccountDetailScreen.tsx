import React, { useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BellPlus,
  Edit3,
  FileText,
  History,
  Lock,
  Phone,
  RefreshCw,
  Share2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { formatPKR, parsePaisa } from '../../shared/money.ts';
import { getTodayInTimezone } from '../../shared/schedule.ts';
import type {
  AccountWithBalance,
  LedgerEntry,
  TransactionAuditRecord,
} from '../../shared/types.ts';
import { BalanceBadge } from './BalanceBadge.tsx';

interface Props {
  accountId: string;
  timezone: string;
  showUrdu: boolean;
  isOffline: boolean;
  refreshSignal: number;
  onBack: () => void;
  onEditAccount: (acc: AccountWithBalance) => void;
  onAddTransaction: (accountId: string, type: 'given' | 'received') => void;
  onEditTransaction: (entry: LedgerEntry, accountId: string) => void;
  onOpenStatement: (acc: AccountWithBalance, from?: string, to?: string) => void;
  onCreateReminder: (acc: AccountWithBalance) => void;
  onAccountChanged: () => void;
}

type DatePreset = 'all' | 'today' | '7d' | '30d' | 'month' | 'custom';

function subtractDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
}

export const AccountDetailScreen: React.FC<Props> = ({
  accountId,
  timezone,
  showUrdu,
  isOffline,
  refreshSignal,
  onBack,
  onEditAccount,
  onAddTransaction,
  onEditTransaction,
  onOpenStatement,
  onCreateReminder,
  onAccountChanged,
}) => {
  const today = getTodayInTimezone(timezone);
  const [preset, setPreset] = useState<DatePreset>('all');
  const [customFrom, setCustomFrom] = useState(subtractDays(today, 30));
  const [customTo, setCustomTo] = useState(today);
  const [ledger, setLedger] = useState<{
    account: AccountWithBalance;
    brought_forward: string;
    brought_forward_status: 'receivable' | 'payable' | 'settled';
    entries: LedgerEntry[];
    period_given: string;
    period_received: string;
    closing_balance: string;
    closing_status: 'receivable' | 'payable' | 'settled';
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAudit, setShowAudit] = useState(false);
  const [auditItems, setAuditItems] = useState<TransactionAuditRecord[]>([]);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const resolveDates = (): { from?: string; to?: string } => {
    switch (preset) {
      case 'today':
        return { from: today, to: today };
      case '7d':
        return { from: subtractDays(today, 6), to: today };
      case '30d':
        return { from: subtractDays(today, 29), to: today };
      case 'month':
        return { from: `${today.slice(0, 7)}-01`, to: today };
      case 'custom':
        return { from: customFrom, to: customTo };
      default:
        return {};
    }
  };

  const loadLedger = async () => {
    setLoading(true);
    setError(null);
    const { from, to } = resolveDates();
    if (from && to && from > to) {
      setError('From date cannot be after To date');
      setLoading(false);
      return;
    }
    try {
      const data = await api.getLedger(accountId, from, to);
      setLedger(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load ledger');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLedger();
  }, [accountId, preset, customFrom, customTo, refreshSignal]);

  const handleToggleArchive = async () => {
    if (!ledger) return;
    const isArchived = Boolean(ledger.account.archived_at);
    setActionMsg(null);
    try {
      await api.updateAccount(ledger.account.id, { archived: !isArchived });
      onAccountChanged();
      void loadLedger();
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Failed to update archive status');
    }
  };

  const openAuditDrawer = async () => {
    setShowAudit(true);
    try {
      const res = await api.getAudit(accountId);
      setAuditItems(res.items);
    } catch {
      setAuditItems([]);
    }
  };

  if (loading && !ledger) {
    return (
      <div className="space-y-3">
        <div className="khata-card h-40 skeleton" />
        <div className="khata-card h-64 skeleton" />
      </div>
    );
  }

  if (error && !ledger) {
    return (
      <div className="khata-card p-6 text-center space-y-3">
        <p className="text-sm text-red-600 font-medium">{error}</p>
        <div className="flex justify-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="touch-target px-4 rounded-xl border border-slate-300 text-xs font-bold"
          >
            Back
          </button>
          <button
            type="button"
            onClick={() => void loadLedger()}
            className="touch-target px-4 rounded-xl bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1"
          >
            <RefreshCw className="w-4 h-4" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!ledger) return null;
  const { account } = ledger;
  const { from, to } = resolveDates();
  const isZeroBalance = parsePaisa(account.balance) === 0;
  const hasWhatsApp = Boolean(account.whatsapp || account.mobile);

  return (
    <div className="space-y-3">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="touch-target px-3 rounded-xl bg-white border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <div className="flex items-center gap-1.5">
          {account.mobile && (
            <a
              href={`tel:${account.mobile}`}
              className="touch-target px-3 rounded-xl bg-white border border-slate-200 text-slate-700 inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <Phone className="w-4 h-4 text-teal-700" />
              Call
            </a>
          )}
          <button
            type="button"
            disabled={isOffline}
            onClick={() => onEditAccount(account)}
            className="touch-target px-3 rounded-xl bg-white border border-slate-200 text-slate-700 inline-flex items-center gap-1.5 text-xs font-semibold disabled:opacity-50"
          >
            <Edit3 className="w-4 h-4" />
            Edit
          </button>
          <button
            type="button"
            onClick={openAuditDrawer}
            title="Audit History"
            className="touch-target px-3 rounded-xl bg-white border border-slate-200 text-slate-700 inline-flex items-center gap-1.5 text-xs font-semibold"
          >
            <History className="w-4 h-4" />
            Audit
          </button>
        </div>
      </div>

      {actionMsg && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800">
          {actionMsg}
        </div>
      )}

      {/* Account Summary Card (Screen 5) */}
      <div className="khata-card p-4 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900 break-words">
                {account.name}
              </h2>
              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                {account.category_name_en}
              </span>
              {account.archived_at && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                  Archived
                </span>
              )}
            </div>
            {account.title && (
              <p className="text-xs text-slate-500 mt-0.5">{account.title}</p>
            )}
            <div className="text-xs text-slate-600 mt-1 space-x-3">
              {account.mobile && <span>Mobile: {account.mobile}</span>}
              {account.whatsapp && <span>WhatsApp: {account.whatsapp}</span>}
              {account.wa_opt_in_at && (
                <span className="text-emerald-700 font-semibold">• Auto Opt-In</span>
              )}
            </div>
          </div>

          <BalanceBadge balance={account.balance} showUrdu={showUrdu} size="lg" />
        </div>

        {/* Private notes */}
        {account.notes && (
          <div className="rounded-lg bg-amber-50/70 border border-amber-200/80 px-3 py-2 text-xs text-amber-900 flex items-start gap-2">
            <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700" />
            <div>
              <span className="font-semibold">Private Note (never shared): </span>
              {account.notes}
            </div>
          </div>
        )}

        {/* Three Totals */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center">
          <div className="rounded-lg bg-slate-50 p-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Opening</div>
            <div className="text-xs sm:text-sm font-bold text-slate-800 mt-0.5 tabular-nums">
              {formatPKR(account.opening_balance, { abs: true })}
            </div>
          </div>
          <div className="rounded-lg bg-orange-50/70 p-2.5">
            <div className="text-[11px] text-orange-700 font-medium">
              Total Given {showUrdu ? '(دیا)' : ''}
            </div>
            <div className="text-xs sm:text-sm font-bold text-orange-700 mt-0.5 tabular-nums">
              {formatPKR(account.total_given)}
            </div>
          </div>
          <div className="rounded-lg bg-emerald-50/70 p-2.5">
            <div className="text-[11px] text-emerald-700 font-medium">
              Total Received {showUrdu ? '(وصول کیا)' : ''}
            </div>
            <div className="text-xs sm:text-sm font-bold text-emerald-700 mt-0.5 tabular-nums">
              {formatPKR(account.total_received)}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <button
            type="button"
            disabled={isOffline || Boolean(account.archived_at)}
            onClick={() => onAddTransaction(account.id, 'given')}
            className="touch-target rounded-xl bg-orange-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-orange-700 disabled:opacity-50"
          >
            <ArrowUpRight className="w-4 h-4" />
            <span>Given</span>
            {showUrdu && (
              <span className="font-urdu" dir="rtl">
                دیا
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={isOffline || Boolean(account.archived_at)}
            onClick={() => onAddTransaction(account.id, 'received')}
            className="touch-target rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50"
          >
            <ArrowDownLeft className="w-4 h-4" />
            <span>Received</span>
            {showUrdu && (
              <span className="font-urdu" dir="rtl">
                وصول کیا
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onOpenStatement(account, from, to)}
            className="touch-target rounded-xl bg-teal-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-teal-800"
          >
            <Share2 className="w-4 h-4" />
            <span>Share Statement</span>
          </button>

          <button
            type="button"
            disabled={isOffline || !hasWhatsApp}
            title={
              hasWhatsApp
                ? 'Schedule payment reminder'
                : 'Add a WhatsApp number first'
            }
            onClick={() => onCreateReminder(account)}
            className="touch-target rounded-xl bg-slate-100 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-slate-200 disabled:opacity-50"
          >
            <BellPlus className="w-4 h-4" />
            <span>Remind</span>
          </button>

          <button
            type="button"
            disabled={isOffline || (!account.archived_at && !isZeroBalance)}
            title={
              !account.archived_at && !isZeroBalance
                ? 'Only settled (zero-balance) accounts can be archived'
                : ''
            }
            onClick={handleToggleArchive}
            className="touch-target col-span-2 sm:col-span-1 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-slate-50 disabled:opacity-50"
          >
            {account.archived_at ? (
              <>
                <ArchiveRestore className="w-4 h-4" />
                <span>Unarchive</span>
              </>
            ) : (
              <>
                <Archive className="w-4 h-4" />
                <span>Archive</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Individual Ledger (Screen 6) */}
      <div className="khata-card overflow-hidden">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-teal-700" />
              Ledger History
            </h3>
            <div className="text-xs text-slate-500">
              Period Given:{' '}
              <strong className="text-orange-600">{formatPKR(ledger.period_given)}</strong> ·
              Received:{' '}
              <strong className="text-emerald-700">
                {formatPKR(ledger.period_received)}
              </strong>
            </div>
          </div>

          {/* Date Filters (SRS-034) */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All Time'],
                ['today', 'Today'],
                ['7d', 'Last 7 Days'],
                ['30d', 'Last 30 Days'],
                ['month', 'This Month'],
                ['custom', 'Custom'],
              ] as Array<[DatePreset, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPreset(id)}
                className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold border ${
                  preset === id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label className="text-xs font-medium text-slate-600">
                From:
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="ml-1.5 h-10 rounded-lg border border-slate-300 px-2 text-xs"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                To:
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="ml-1.5 h-10 rounded-lg border border-slate-300 px-2 text-xs"
                />
              </label>
            </div>
          )}

          {error && (
            <div className="text-xs text-red-600 font-medium">{error}</div>
          )}
        </div>

        {/* Brought Forward row when date-filtered (SRS-035) */}
        {preset !== 'all' && (
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">
              Brought-Forward Balance (before {from})
            </span>
            <BalanceBadge
              balance={ledger.brought_forward}
              showUrdu={false}
              size="sm"
            />
          </div>
        )}

        {/* Entries Table */}
        {ledger.entries.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {preset === 'all'
              ? 'No transactions yet.'
              : 'No entries in this period.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 px-4">Date & Details</th>
                  <th className="py-2.5 px-3 text-right text-orange-700">Given (دیا)</th>
                  <th className="py-2.5 px-3 text-right text-emerald-700">
                    Received (وصول کیا)
                  </th>
                  <th className="py-2.5 px-4 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {ledger.entries.map((entry) => {
                  const clickable = entry.kind === 'transaction' && !isOffline;
                  return (
                    <tr
                      key={entry.id}
                      onClick={() => {
                        if (clickable) onEditTransaction(entry, account.id);
                      }}
                      className={
                        clickable
                          ? 'hover:bg-teal-50/40 cursor-pointer transition'
                          : 'bg-slate-50/40'
                      }
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {entry.txn_date}
                        </div>
                        <div className="text-slate-500 mt-0.5 break-words max-w-[220px]">
                          {entry.description}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-orange-600 tabular-nums whitespace-nowrap">
                        {entry.given ? formatPKR(entry.given, { prefix: false }) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                        {entry.received
                          ? formatPKR(entry.received, { prefix: false })
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <BalanceBadge
                          balance={entry.running_balance}
                          showUrdu={false}
                          size="sm"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audit History Modal */}
      {showAudit && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">
                Append-Only Audit Trail ({account.name})
              </h3>
              <button
                type="button"
                onClick={() => setShowAudit(false)}
                className="touch-target px-3 text-xs font-bold text-slate-600"
              >
                Close
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2.5">
              {auditItems.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">
                  No audit records yet.
                </p>
              ) : (
                auditItems.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-xl border border-slate-200 p-3 text-xs space-y-1 bg-slate-50"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold uppercase text-teal-800">
                        {a.action.replace(/_/g, ' ')}
                      </span>
                      <span className="text-slate-500">
                        {new Date(a.changed_at).toLocaleString()}
                      </span>
                    </div>
                    {a.old_values && (
                      <div className="text-red-700 font-mono text-[11px] break-all">
                        Old: {JSON.stringify(a.old_values)}
                      </div>
                    )}
                    {a.new_values && (
                      <div className="text-emerald-700 font-mono text-[11px] break-all">
                        New: {JSON.stringify(a.new_values)}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
