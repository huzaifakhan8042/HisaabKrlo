import React, { useEffect, useState } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { formatPKR } from '../../shared/money.ts';
import type { AccountCategory, TransactionRecord } from '../../shared/types.ts';
import { TypePill } from './BalanceBadge.tsx';

interface Props {
  categories: AccountCategory[];
  showUrdu: boolean;
  refreshSignal: number;
  onOpenAccount: (accountId: string) => void;
}

export const TransactionsScreen: React.FC<Props> = ({
  categories,
  showUrdu,
  refreshSignal,
  onOpenAccount,
}) => {
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [category, setCategory] = useState('all');
  const [method, setMethod] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<{
    items: TransactionRecord[];
    total: number;
    total_given: string;
    total_received: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (from && to && from > to) {
      setError('From date cannot be after To date');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.listTransactions({
        q: q.trim() || undefined,
        type: type === 'all' ? undefined : type,
        category: category === 'all' ? undefined : category,
        method: method === 'all' ? undefined : method,
        from: from || undefined,
        to: to || undefined,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load transactions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 150);
    return () => clearTimeout(t);
  }, [q, type, category, method, from, to, refreshSignal]);

  return (
    <div className="space-y-3">
      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-4" />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search person, mobile, reference (e.g. INV-1042)..."
          className="w-full h-12 rounded-xl border border-slate-300 bg-white pl-10 pr-9 text-sm focus:border-teal-600 focus:outline-none"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQ('')}
            aria-label="Clear search"
            className="absolute right-1 top-0 h-12 w-9 flex items-center justify-center text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="khata-card p-3 space-y-2.5">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: 'All Types' },
            { id: 'given', label: 'Given (دیا)' },
            { id: 'received', label: 'Received (وصول کیا)' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setType(t.id)}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold border ${
                type === t.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Category filter"
            className="h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name_en}
              </option>
            ))}
          </select>

          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            aria-label="Method filter"
            className="h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium"
          >
            <option value="all">All Methods</option>
            <option value="cash">Cash</option>
            <option value="bank">Bank</option>
            <option value="other">Other</option>
          </select>

          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            aria-label="From date"
            className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-xs"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            aria-label="To date"
            className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-xs"
          />
        </div>

        {data && (
          <div className="flex flex-wrap items-center justify-between pt-2 border-t border-slate-100 text-xs">
            <span className="text-slate-500">{data.total} entries</span>
            <div className="flex gap-4">
              <span className="font-bold text-orange-600">
                Given: {formatPKR(data.total_given)}
              </span>
              <span className="font-bold text-emerald-700">
                Received: {formatPKR(data.total_received)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Results */}
      {loading && !data ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="khata-card h-16 skeleton" />
          ))}
        </div>
      ) : error ? (
        <div className="khata-card p-6 text-center">
          <p className="text-sm text-red-600 mb-3">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="touch-target px-4 rounded-xl bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-4 h-4" />
            Retry
          </button>
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="khata-card p-8 text-center text-sm text-slate-500">
          No transactions match these filters.
        </div>
      ) : (
        <div className="khata-card divide-y divide-slate-100 overflow-hidden">
          {data.items.map((txn) => (
            <button
              key={txn.id}
              type="button"
              onClick={() => onOpenAccount(txn.account_id)}
              className="w-full touch-target px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 text-left transition"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-slate-900 truncate">
                    {txn.account_name}
                  </span>
                  <TypePill type={txn.type} showUrdu={showUrdu} />
                </div>
                <div className="text-xs text-slate-500 mt-0.5 truncate">
                  {txn.txn_date} · {txn.method.toUpperCase()}
                  {txn.reference ? ` · Ref: ${txn.reference}` : ''}
                  {txn.note ? ` · ${txn.note}` : ''}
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
  );
};
