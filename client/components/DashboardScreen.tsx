import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ListOrdered,
  RefreshCw,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatPKR, getStatusLabel, parsePaisa } from '../../shared/money.ts';
import type { DashboardSummary } from '../../shared/types.ts';
import { TypePill } from './BalanceBadge.tsx';
import { ComparisonBarChart, MonthlyActivityChart } from './Charts.tsx';

interface Props {
  data: DashboardSummary | null;
  loading: boolean;
  error: string | null;
  showUrdu: boolean;
  isOffline: boolean;
  onRetry: () => void;
  onAddPerson: () => void;
  onRecordMoney: (type: 'given' | 'received') => void;
  onNavigateTab: (tab: 'accounts' | 'transactions') => void;
  onOpenAccount: (accountId: string) => void;
}

export const DashboardScreen: React.FC<Props> = ({
  data,
  loading,
  error,
  showUrdu,
  isOffline,
  onRetry,
  onAddPerson,
  onRecordMoney,
  onNavigateTab,
  onOpenAccount,
}) => {
  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="khata-card p-4 h-24 skeleton" />
          ))}
        </div>
        <div className="khata-card p-4 h-40 skeleton" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="khata-card p-6 text-center">
        <p className="text-sm text-red-600 font-medium mb-3">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="touch-target px-5 rounded-xl bg-teal-700 text-white text-sm font-semibold inline-flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" />
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const netPaisa = parsePaisa(data.net_outstanding);
  const netLabel = getStatusLabel(data.net_status);

  if (data.active_accounts === 0 && data.recent_transactions.length === 0) {
    return (
      <div className="khata-card p-8 text-center">
        <div className="w-14 h-14 rounded-full bg-teal-50 text-teal-700 mx-auto flex items-center justify-center mb-3">
          <UserPlus className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Add your first person</h2>
        <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
          Start recording money given (دیا) and received (وصول کیا) for your customers, suppliers, or partners.
        </p>
        <button
          type="button"
          disabled={isOffline}
          onClick={onAddPerson}
          className="mt-5 touch-target px-6 rounded-xl bg-teal-700 text-white text-sm font-bold hover:bg-teal-800 disabled:opacity-50 inline-flex items-center gap-2"
        >
          <UserPlus className="w-4 h-4" />
          Add Person
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 6 Metric Cards (PRD Section 11 / SRS-040) */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onNavigateTab('accounts')}
          className="khata-card p-3.5 text-left hover:border-emerald-300 transition"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Receivable</span>
            {showUrdu && (
              <span className="font-urdu text-xs text-emerald-700" dir="rtl">
                لینے ہیں
              </span>
            )}
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-emerald-700 tabular-nums">
            {formatPKR(data.total_receivable)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('accounts')}
          className="khata-card p-3.5 text-left hover:border-red-300 transition"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Payable</span>
            {showUrdu && (
              <span className="font-urdu text-xs text-red-600" dir="rtl">
                دینے ہیں
              </span>
            )}
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-red-600 tabular-nums">
            {formatPKR(data.total_payable)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('transactions')}
          className="khata-card p-3.5 text-left hover:border-orange-300 transition"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Given</span>
            {showUrdu && (
              <span className="font-urdu text-xs text-orange-600" dir="rtl">
                دیا
              </span>
            )}
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-orange-600 tabular-nums">
            {formatPKR(data.total_given)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('transactions')}
          className="khata-card p-3.5 text-left hover:border-emerald-300 transition"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Received</span>
            {showUrdu && (
              <span className="font-urdu text-xs text-emerald-700" dir="rtl">
                وصول کیا
              </span>
            )}
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-emerald-700 tabular-nums">
            {formatPKR(data.total_received)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('accounts')}
          className="khata-card p-3.5 text-left hover:border-teal-300 transition"
        >
          <span className="text-xs font-semibold text-slate-500">Active Accounts</span>
          <div className="mt-1.5 text-lg font-extrabold text-slate-900 tabular-nums">
            {data.active_accounts}
          </div>
        </button>

        <div className="khata-card p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Net Outstanding</span>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                netPaisa > 0
                  ? 'bg-emerald-50 text-emerald-700'
                  : netPaisa < 0
                  ? 'bg-red-50 text-red-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {netLabel.en}
            </span>
          </div>
          <div
            className={`mt-1.5 text-lg font-extrabold tabular-nums ${
              netPaisa > 0
                ? 'text-emerald-700'
                : netPaisa < 0
                ? 'text-red-600'
                : 'text-slate-700'
            }`}
          >
            {formatPKR(netPaisa, { abs: true })}
          </div>
        </div>
      </div>

      {/* Quick Actions (SRS-043) */}
      <div className="khata-card p-3">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <button
            type="button"
            disabled={isOffline}
            onClick={() => onRecordMoney('given')}
            className="touch-target rounded-xl bg-orange-600 text-white px-3 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-orange-700 disabled:opacity-50 transition"
          >
            <ArrowUpRight className="w-4 h-4" />
            <span>Money Given</span>
            {showUrdu && (
              <span className="font-urdu text-[11px]" dir="rtl">
                دیا
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={isOffline}
            onClick={() => onRecordMoney('received')}
            className="touch-target rounded-xl bg-emerald-600 text-white px-3 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50 transition"
          >
            <ArrowDownLeft className="w-4 h-4" />
            <span>Received</span>
            {showUrdu && (
              <span className="font-urdu text-[11px]" dir="rtl">
                وصول کیا
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={isOffline}
            onClick={onAddPerson}
            className="touch-target rounded-xl bg-teal-50 text-teal-800 border border-teal-200 px-3 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-teal-100 disabled:opacity-50 transition"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Person</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('accounts')}
            className="touch-target rounded-xl bg-slate-100 text-slate-800 px-3 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-slate-200 transition"
          >
            <Users className="w-4 h-4" />
            <span>All Accounts</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('transactions')}
            className="touch-target col-span-2 sm:col-span-1 rounded-xl bg-slate-100 text-slate-800 px-3 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-slate-200 transition"
          >
            <ListOrdered className="w-4 h-4" />
            <span>Transactions</span>
          </button>
        </div>
      </div>

      {/* 3 Charts (SRS-042) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <ComparisonBarChart
          title="Given vs Received"
          leftLabel="Given"
          leftUrdu={showUrdu ? 'دیا' : undefined}
          leftValue={data.total_given}
          leftColor="#EA580C"
          rightLabel="Received"
          rightUrdu={showUrdu ? 'وصول کیا' : undefined}
          rightValue={data.total_received}
          rightColor="#16A34A"
        />
        <ComparisonBarChart
          title="Receivable vs Payable"
          leftLabel="Receivable"
          leftUrdu={showUrdu ? 'لینے ہیں' : undefined}
          leftValue={data.total_receivable}
          leftColor="#16A34A"
          rightLabel="Payable"
          rightUrdu={showUrdu ? 'دینے ہیں' : undefined}
          rightValue={data.total_payable}
          rightColor="#DC2626"
        />
      </div>

      <MonthlyActivityChart data={data.monthly_activity} />

      {/* 10 Latest Transactions (SRS-041) */}
      <div className="khata-card overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800">Latest Transactions</h3>
          <button
            type="button"
            onClick={() => onNavigateTab('transactions')}
            className="text-xs font-semibold text-teal-700 py-1 px-2"
          >
            View all
          </button>
        </div>
        {data.recent_transactions.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No transactions recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.recent_transactions.map((txn) => (
              <button
                key={txn.id}
                type="button"
                onClick={() => onOpenAccount(txn.account_id)}
                className="w-full touch-target px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 text-left transition"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900 truncate">
                      {txn.account_name}
                    </span>
                    <TypePill type={txn.type} showUrdu={showUrdu} />
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 truncate">
                    {txn.txn_date} · {txn.method.toUpperCase()}
                    {txn.reference ? ` · Ref: ${txn.reference}` : ''}
                  </div>
                </div>
                <span
                  className={`text-sm font-bold tabular-nums shrink-0 ${
                    txn.type === 'given' ? 'text-orange-600' : 'text-emerald-700'
                  }`}
                >
                  {formatPKR(txn.amount)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
