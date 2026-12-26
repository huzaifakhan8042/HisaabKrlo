import React, { useEffect, useState } from 'react';
import { ChevronRight, RefreshCw, Search, UserPlus, X } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { AccountCategory, AccountWithBalance } from '../../shared/types.ts';
import { BalanceBadge } from './BalanceBadge.tsx';

interface Props {
  categories: AccountCategory[];
  showUrdu: boolean;
  isOffline: boolean;
  refreshSignal: number;
  onAddPerson: () => void;
  onOpenAccount: (accountId: string) => void;
}

export const AccountsScreen: React.FC<Props> = ({
  categories,
  showUrdu,
  isOffline,
  refreshSignal,
  onAddPerson,
  onOpenAccount,
}) => {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('balance_desc');
  const [items, setItems] = useState<AccountWithBalance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAccounts({
        q: q.trim() || undefined,
        category: category === 'all' ? undefined : category,
        status: status === 'all' ? undefined : status,
        sort,
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load accounts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 150);
    return () => clearTimeout(timer);
  }, [q, category, status, sort, refreshSignal]);

  const clearFilters = () => {
    setQ('');
    setCategory('all');
    setStatus('all');
    setSort('balance_desc');
  };

  const hasFilters = Boolean(q.trim() || category !== 'all' || status !== 'all');

  return (
    <div className="space-y-3">
      {/* Search & Add Row */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-4" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, title, or +92 phone..."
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
        <button
          type="button"
          disabled={isOffline}
          onClick={onAddPerson}
          className="touch-target px-4 rounded-xl bg-teal-700 text-white text-sm font-bold flex items-center gap-1.5 hover:bg-teal-800 disabled:opacity-50 shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          <span className="hidden sm:inline">Add Person</span>
        </button>
      </div>

      {/* Category Chips */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setCategory('all')}
          className={`touch-target px-3.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
            category === 'all'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200'
          }`}
        >
          All Categories
        </button>
        {categories.map((cat) => (
          <button
            key={cat.code}
            type="button"
            onClick={() => setCategory(cat.code)}
            className={`touch-target px-3.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
              category === cat.code
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            {cat.name_en}
            {showUrdu && (
              <span className="font-urdu mr-1 ml-1 text-[11px]" dir="rtl">
                {cat.name_ur}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Status Filter & Sort */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {[
            { id: 'all', label: 'All' },
            { id: 'receivable', label: 'Receivable' },
            { id: 'payable', label: 'Payable' },
            { id: 'settled', label: 'Settled' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatus(s.id)}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold border ${
                status === s.id
                  ? 'bg-teal-50 text-teal-800 border-teal-300'
                  : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          aria-label="Sort accounts"
          className="h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
        >
          <option value="balance_desc">Sort: Highest Receivable</option>
          <option value="balance_asc">Sort: Highest Payable</option>
          <option value="abs_desc">Sort: Largest Balance</option>
          <option value="name_asc">Sort: Name (A–Z)</option>
          <option value="recent">Sort: Recent Activity</option>
        </select>
      </div>

      {/* List */}
      {loading && items.length === 0 ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="khata-card h-20 skeleton" />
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
      ) : items.length === 0 ? (
        <div className="khata-card p-8 text-center">
          <p className="text-sm font-semibold text-slate-700">
            {hasFilters ? 'No matches found' : 'No accounts yet'}
          </p>
          {hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-3 touch-target px-4 rounded-xl border border-slate-300 text-xs font-bold text-slate-700"
            >
              Clear filters
            </button>
          ) : (
            <button
              type="button"
              disabled={isOffline}
              onClick={onAddPerson}
              className="mt-3 touch-target px-5 rounded-xl bg-teal-700 text-white text-xs font-bold disabled:opacity-50"
            >
              Add your first person
            </button>
          )}
        </div>
      ) : (
        <div className="khata-card divide-y divide-slate-100 overflow-hidden">
          {items.map((acc) => (
            <button
              key={acc.id}
              type="button"
              onClick={() => onOpenAccount(acc.id)}
              className="w-full touch-target px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 text-left transition"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-slate-900 truncate">
                    {acc.name}
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                    {acc.category_name_en}
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-0.5 truncate">
                  {[acc.title, acc.mobile || acc.whatsapp].filter(Boolean).join(' · ') ||
                    'No phone number'}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <BalanceBadge balance={acc.balance} showUrdu={showUrdu} size="sm" />
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
