import React from 'react';
import {
  formatPKR,
  getBalanceStatus,
  getStatusLabel,
  parsePaisa,
} from '../../shared/money.ts';
import type { BalanceStatus } from '../../shared/types.ts';

export const BalanceBadge: React.FC<{
  balance: string | number;
  showUrdu?: boolean;
  size?: 'sm' | 'md' | 'lg';
}> = ({ balance, showUrdu = true, size = 'md' }) => {
  const paisa = typeof balance === 'string' ? parsePaisa(balance) : balance;
  const status: BalanceStatus = getBalanceStatus(paisa);
  const label = getStatusLabel(status);

  const colorClasses =
    status === 'receivable'
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : status === 'payable'
      ? 'text-red-700 bg-red-50 border-red-200'
      : 'text-slate-600 bg-slate-100 border-slate-200';

  const amountColor =
    status === 'receivable'
      ? 'text-emerald-700'
      : status === 'payable'
      ? 'text-red-600'
      : 'text-slate-600';

  const amountSize =
    size === 'lg'
      ? 'text-2xl font-extrabold'
      : size === 'sm'
      ? 'text-sm font-bold'
      : 'text-base font-bold';

  return (
    <div className="flex flex-col items-end gap-0.5">
      <span className={`${amountSize} ${amountColor} tabular-nums`}>
        {formatPKR(paisa, { abs: true })}
      </span>
      <span
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${colorClasses}`}
      >
        <span>{label.en}</span>
        {showUrdu && (
          <span className="font-urdu text-[11px]" dir="rtl">
            {label.ur}
          </span>
        )}
      </span>
    </div>
  );
};

export const TypePill: React.FC<{
  type: 'given' | 'received';
  showUrdu?: boolean;
}> = ({ type, showUrdu = true }) => {
  if (type === 'given') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-orange-50 border border-orange-200 px-2 py-0.5 text-xs font-semibold text-orange-700">
        <span>Given</span>
        {showUrdu && (
          <span className="font-urdu text-[11px]" dir="rtl">
            دیا
          </span>
        )}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-semibold text-emerald-700">
      <span>Received</span>
      {showUrdu && (
        <span className="font-urdu text-[11px]" dir="rtl">
          وصول کیا
        </span>
      )}
    </span>
  );
};
