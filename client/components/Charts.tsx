import React from 'react';
import { formatPKR, parsePaisa } from '../../shared/money.ts';

export const ComparisonBarChart: React.FC<{
  title: string;
  leftLabel: string;
  leftUrdu?: string;
  leftValue: string;
  leftColor: string;
  rightLabel: string;
  rightUrdu?: string;
  rightValue: string;
  rightColor: string;
}> = ({
  title,
  leftLabel,
  leftUrdu,
  leftValue,
  leftColor,
  rightLabel,
  rightUrdu,
  rightValue,
  rightColor,
}) => {
  const l = Math.max(0, parsePaisa(leftValue));
  const r = Math.max(0, parsePaisa(rightValue));
  const total = l + r;
  const leftPct = total === 0 ? 50 : Math.round((l / total) * 100);
  const rightPct = total === 0 ? 50 : 100 - leftPct;

  return (
    <div className="khata-card p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-slate-800">{title}</h3>
        <span className="text-xs text-slate-500">All-time PKR</span>
      </div>

      <div className="h-4 w-full rounded-full overflow-hidden bg-slate-100 flex">
        <div
          style={{ width: `${leftPct}%`, backgroundColor: leftColor }}
          className="h-full transition-all duration-500"
        />
        <div
          style={{ width: `${rightPct}%`, backgroundColor: rightColor }}
          className="h-full transition-all duration-500"
        />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
        <div className="flex flex-col">
          <div className="flex items-center gap-1.5 text-slate-600">
            <span
              className="w-2.5 h-2.5 rounded-full inline-block"
              style={{ backgroundColor: leftColor }}
            />
            <span className="font-medium">{leftLabel}</span>
            {leftUrdu && (
              <span className="font-urdu text-[11px]" dir="rtl">
                ({leftUrdu})
              </span>
            )}
          </div>
          <span className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
            {formatPKR(l)}
          </span>
        </div>

        <div className="flex flex-col items-end">
          <div className="flex items-center gap-1.5 text-slate-600">
            <span
              className="w-2.5 h-2.5 rounded-full inline-block"
              style={{ backgroundColor: rightColor }}
            />
            <span className="font-medium">{rightLabel}</span>
            {rightUrdu && (
              <span className="font-urdu text-[11px]" dir="rtl">
                ({rightUrdu})
              </span>
            )}
          </div>
          <span className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
            {formatPKR(r)}
          </span>
        </div>
      </div>
    </div>
  );
};

export const MonthlyActivityChart: React.FC<{
  data: Array<{ month: string; label: string; given: string; received: string }>;
}> = ({ data }) => {
  const parsed = data.map((d) => ({
    ...d,
    givenP: parsePaisa(d.given),
    receivedP: parsePaisa(d.received),
  }));
  const maxVal = Math.max(
    100,
    ...parsed.flatMap((d) => [d.givenP, d.receivedP])
  );

  return (
    <div className="khata-card p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-slate-800">
          6-Month Activity
        </h3>
        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-orange-500 inline-block" />
            Given
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 inline-block" />
            Received
          </span>
        </div>
      </div>

      <div className="grid grid-cols-6 gap-2 items-end h-36 pt-4">
        {parsed.map((item) => {
          const gH = Math.max(
            item.givenP > 0 ? 6 : 2,
            Math.round((item.givenP / maxVal) * 100)
          );
          const rH = Math.max(
            item.receivedP > 0 ? 6 : 2,
            Math.round((item.receivedP / maxVal) * 100)
          );
          return (
            <div
              key={item.month}
              className="flex flex-col items-center h-full justify-end group"
              title={`${item.label}: Given ${formatPKR(item.givenP)} / Received ${formatPKR(item.receivedP)}`}
            >
              <div className="w-full flex items-end justify-center gap-1 h-24">
                <div
                  className="w-3 sm:w-4 rounded-t bg-orange-500 transition-all duration-300"
                  style={{ height: `${gH}%` }}
                />
                <div
                  className="w-3 sm:w-4 rounded-t bg-emerald-600 transition-all duration-300"
                  style={{ height: `${rH}%` }}
                />
              </div>
              <span className="mt-2 text-[11px] font-medium text-slate-500">
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
