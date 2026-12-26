import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  ExternalLink,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Square,
  XCircle,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { buildWhatsAppLink } from '../lib/statement.ts';
import { formatPKR, getBalanceStatus } from '../../shared/money.ts';
import { formatDateTimeInTimezone } from '../../shared/schedule.ts';
import type {
  AccountWithBalance,
  BusinessSettings,
  IntervalUnit,
  ReminderExecutionRecord,
  ReminderMode,
  ReminderRecord,
} from '../../shared/types.ts';

interface Props {
  accounts: AccountWithBalance[];
  settings: BusinessSettings;
  isOffline: boolean;
  preselectedAccountId?: string | null;
  onClearPreselect?: () => void;
  refreshSignal: number;
  onDataChanged: () => void;
}

const PRESET_FREQUENCIES: Array<{
  id: string;
  label: string;
  value: number;
  unit: IntervalUnit;
}> = [
  { id: '1h', label: 'Every 1 hour', value: 1, unit: 'hour' },
  { id: '5h', label: 'Every 5 hours', value: 5, unit: 'hour' },
  { id: '10h', label: 'Every 10 hours', value: 10, unit: 'hour' },
  { id: '1d', label: 'Every 1 day', value: 1, unit: 'day' },
  { id: '2d', label: 'Every 2 days', value: 2, unit: 'day' },
  { id: '5d', label: 'Every 5 days', value: 5, unit: 'day' },
  { id: '7d', label: 'Every 7 days', value: 7, unit: 'day' },
  { id: '15d', label: 'Every 15 days', value: 15, unit: 'day' },
  { id: '1m', label: 'Monthly', value: 1, unit: 'month' },
  { id: 'custom', label: 'Custom (1h–365d)', value: 3, unit: 'day' },
];

export const RemindersScreen: React.FC<Props> = ({
  accounts,
  settings,
  isOffline,
  preselectedAccountId,
  onClearPreselect,
  refreshSignal,
  onDataChanged,
}) => {
  const [tab, setTab] = useState<'schedules' | 'history'>('schedules');
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [history, setHistory] = useState<ReminderExecutionRecord[]>([]);
  const [historyFilter, setHistoryFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [freqPreset, setFreqPreset] = useState('5d');
  const [intervalVal, setIntervalVal] = useState(5);
  const [intervalUnit, setIntervalUnit] = useState<IntervalUnit>('day');
  const [mode, setMode] = useState<ReminderMode>('assisted');
  const [startAtLocal, setStartAtLocal] = useState('');
  const [endAtLocal, setEndAtLocal] = useState('');
  const [message, setMessage] = useState(
    'Assalam-o-Alaikum {{name}}, your khata with {{business_name}} shows {{status}} balance of {{balance}}. {{payment_request}}'
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [remRes, histRes] = await Promise.all([
        api.listReminders(),
        api.listReminderHistory(historyFilter === 'all' ? undefined : historyFilter),
      ]);
      setReminders(remRes.items);
      setHistory(histRes.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load reminders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [historyFilter, refreshSignal]);

  useEffect(() => {
    if (preselectedAccountId) {
      openCreateForm(preselectedAccountId);
      onClearPreselect?.();
    }
  }, [preselectedAccountId]);

  const toLocalInput = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  };

  const openCreateForm = (accId?: string) => {
    const defaultAcc =
      accounts.find((a) => a.id === accId) ??
      accounts.find((a) => !a.archived_at && (a.whatsapp || a.mobile)) ??
      accounts[0];
    setEditingId(null);
    setAccountId(defaultAcc?.id ?? '');
    setWhatsapp(defaultAcc?.whatsapp || defaultAcc?.mobile || '');
    setFreqPreset('5d');
    setIntervalVal(5);
    setIntervalUnit('day');
    setMode('assisted');
    setStartAtLocal(toLocalInput(new Date(Date.now() + 3600_000)));
    setEndAtLocal('');
    setMessage(
      'Assalam-o-Alaikum {{name}}, your khata with {{business_name}} shows {{status}} balance of {{balance}}. {{payment_request}}'
    );
    setFormError(null);
    setShowForm(true);
  };

  const openEditForm = (r: ReminderRecord) => {
    setEditingId(r.id);
    setAccountId(r.account_id);
    setWhatsapp(r.whatsapp);
    const match = PRESET_FREQUENCIES.find(
      (p) => p.id !== 'custom' && p.value === r.interval_value && p.unit === r.interval_unit
    );
    setFreqPreset(match ? match.id : 'custom');
    setIntervalVal(r.interval_value);
    setIntervalUnit(r.interval_unit);
    setMode(r.mode);
    setStartAtLocal(toLocalInput(new Date(r.start_at)));
    setEndAtLocal(r.end_at ? toLocalInput(new Date(r.end_at)) : '');
    setMessage(
      r.message ||
        'Assalam-o-Alaikum {{name}}, your khata with {{business_name}} shows {{status}} balance of {{balance}}. {{payment_request}}'
    );
    setFormError(null);
    setShowForm(true);
  };

  const handleSaveReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        account_id: accountId,
        whatsapp,
        interval_value: Number(intervalVal),
        interval_unit: intervalUnit,
        mode,
        start_at: new Date(startAtLocal).toISOString(),
        end_at: endAtLocal ? new Date(endAtLocal).toISOString() : null,
        message,
      };
      if (editingId) {
        await api.updateReminder(editingId, payload);
      } else {
        await api.createReminder(payload);
      }
      setShowForm(false);
      onDataChanged();
      void loadAll();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to save reminder');
    } finally {
      setSaving(false);
    }
  };

  const handleReminderAction = async (
    id: string,
    action: 'pause' | 'resume' | 'stop'
  ) => {
    try {
      await api.updateReminder(id, { action });
      onDataChanged();
      void loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed');
    }
  };

  const handleRunDueNow = async () => {
    try {
      await api.runDueReminders();
      onDataChanged();
      void loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to run due check');
    }
  };

  const handleConfirmAssisted = async (execId: string, sent: boolean) => {
    try {
      await api.confirmExecution(execId, sent);
      onDataChanged();
      void loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to record answer');
    }
  };

  const handleRetry = async (execId: string) => {
    try {
      await api.retryExecution(execId);
      onDataChanged();
      void loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Retry failed');
    }
  };

  const selectedAccount = accounts.find((a) => a.id === accountId);
  const autoReady =
    settings.wa_policy_cleared &&
    settings.wa_status === 'connected' &&
    Boolean(selectedAccount?.wa_opt_in_at);

  const previewMsg = message
    .replaceAll('{{name}}', selectedAccount?.name || 'Customer')
    .replaceAll(
      '{{balance}}',
      selectedAccount ? formatPKR(selectedAccount.balance, { abs: true }) : 'PKR 12,000'
    )
    .replaceAll(
      '{{status}}',
      selectedAccount ? getBalanceStatus(selectedAccount.balance) : 'receivable'
    )
    .replaceAll('{{business_name}}', settings.business_name)
    .replaceAll(
      '{{payment_request}}',
      'Please arrange payment at your convenience.'
    );

  return (
    <div className="space-y-3">
      {/* Top Tabs & Create */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-xl bg-white border border-slate-200 p-1">
          <button
            type="button"
            onClick={() => setTab('schedules')}
            className={`min-h-[42px] px-4 rounded-lg text-xs font-bold ${
              tab === 'schedules'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600'
            }`}
          >
            Schedules ({reminders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`min-h-[42px] px-4 rounded-lg text-xs font-bold ${
              tab === 'history'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600'
            }`}
          >
            History ({history.length})
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={isOffline}
            onClick={handleRunDueNow}
            className="touch-target px-3 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Check Due Now
          </button>
          <button
            type="button"
            disabled={isOffline || accounts.length === 0}
            onClick={() => openCreateForm()}
            className="touch-target px-4 rounded-xl bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-teal-800 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            New Reminder
          </button>
        </div>
      </div>

      {/* Policy notice banner */}
      {!settings.wa_policy_cleared && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Assisted Mode Active:</strong> Automatic WhatsApp Cloud API delivery stays disabled until written Meta policy clearance and WhatsApp Business setup are completed in Settings.
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 font-medium">
          {error}
        </div>
      )}

      {loading && reminders.length === 0 && history.length === 0 ? (
        <div className="space-y-2">
          <div className="khata-card h-24 skeleton" />
          <div className="khata-card h-24 skeleton" />
        </div>
      ) : tab === 'schedules' ? (
        reminders.length === 0 ? (
          <div className="khata-card p-8 text-center">
            <Bell className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-700">No reminders yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Schedule assisted WhatsApp follow-ups for receivable accounts.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {reminders.map((r) => {
              const bal = Number(r.account_balance ?? 0);
              const skipReason = r.account_archived
                ? 'Account is archived'
                : bal <= 0
                ? 'Won’t send while balance is Settled/Payable'
                : null;
              return (
                <div key={r.id} className="khata-card p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900">
                          {r.account_name}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full uppercase ${
                            r.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : r.status === 'paused'
                              ? 'bg-amber-50 text-amber-700'
                              : r.status === 'completed'
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {r.status}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                          {r.mode}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Every {r.interval_value} {r.interval_unit}
                        {r.interval_value > 1 ? 's' : ''} · {r.whatsapp}
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-xs font-bold text-slate-800">
                        {formatPKR(r.account_balance ?? '0', { abs: true })}
                      </div>
                      <div className="text-[11px] text-slate-500 uppercase">
                        {r.account_status}
                      </div>
                    </div>
                  </div>

                  {r.next_run_at && r.status === 'active' && (
                    <div className="text-xs text-teal-800 bg-teal-50 rounded-lg px-3 py-1.5 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      Next run: {formatDateTimeInTimezone(r.next_run_at, settings.timezone)}
                    </div>
                  )}

                  {skipReason && (
                    <div className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-1.5">
                      Note: {skipReason}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {r.status === 'active' && (
                      <button
                        type="button"
                        disabled={isOffline}
                        onClick={() => handleReminderAction(r.id, 'pause')}
                        className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        Pause
                      </button>
                    )}
                    {r.status === 'paused' && (
                      <button
                        type="button"
                        disabled={isOffline}
                        onClick={() => handleReminderAction(r.id, 'resume')}
                        className="min-h-[40px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Resume
                      </button>
                    )}
                    {(r.status === 'active' || r.status === 'paused') && (
                      <>
                        <button
                          type="button"
                          disabled={isOffline}
                          onClick={() => openEditForm(r)}
                          className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={isOffline}
                          onClick={() => handleReminderAction(r.id, 'stop')}
                          className="min-h-[40px] px-3 rounded-lg border border-red-200 text-xs font-semibold text-red-600 inline-flex items-center gap-1"
                        >
                          <Square className="w-3.5 h-3.5" />
                          Stop
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* History Tab (Screen 11) */
        <div className="space-y-3">
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {[
              'all',
              'awaiting_owner',
              'sent',
              'delivered',
              'failed',
              'skipped',
              'unknown',
              'expired',
            ].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setHistoryFilter(st)}
                className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold border whitespace-nowrap ${
                  historyFilter === st
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>

          {history.length === 0 ? (
            <div className="khata-card p-8 text-center text-sm text-slate-500">
              Nothing sent yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {history.map((ex) => {
                const waUrl =
                  ex.whatsapp && ex.message_preview
                    ? buildWhatsAppLink(ex.whatsapp, ex.message_preview)
                    : null;
                return (
                  <div key={ex.id} className="khata-card p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">
                            {ex.account_name}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full uppercase ${
                              ex.status === 'sent' ||
                              ex.status === 'delivered' ||
                              ex.status === 'read'
                                ? 'bg-emerald-50 text-emerald-700'
                                : ex.status === 'awaiting_owner'
                                ? 'bg-amber-50 text-amber-800'
                                : ex.status === 'failed'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {ex.status.replace('_', ' ')}
                          </span>
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            {ex.mode}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          Scheduled:{' '}
                          {formatDateTimeInTimezone(
                            ex.scheduled_for,
                            settings.timezone
                          )}
                        </div>
                      </div>

                      {ex.amount && (
                        <span className="text-sm font-bold text-slate-900 tabular-nums">
                          {formatPKR(ex.amount, { abs: true })}
                        </span>
                      )}
                    </div>

                    {ex.message_preview && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-xs text-slate-700">
                        {ex.message_preview}
                      </div>
                    )}

                    {ex.error_message && (
                      <div className="text-xs text-red-600 font-medium">
                        {ex.error_message}
                      </div>
                    )}

                    {ex.status === 'awaiting_owner' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="touch-target px-3.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-700"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Open WhatsApp
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={isOffline}
                          onClick={() => handleConfirmAssisted(ex.id, true)}
                          className="touch-target px-3.5 rounded-xl bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Mark Sent
                        </button>
                        <button
                          type="button"
                          disabled={isOffline}
                          onClick={() => handleConfirmAssisted(ex.id, false)}
                          className="touch-target px-3.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Not Sent
                        </button>
                      </div>
                    )}

                    {(ex.status === 'failed' || ex.status === 'unknown') && (
                      <button
                        type="button"
                        disabled={isOffline}
                        onClick={() => handleRetry(ex.id)}
                        className="touch-target px-3.5 rounded-xl border border-teal-600 text-teal-700 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Retry
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Reminder Editor Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">
                {editingId ? 'Edit Reminder' : 'Schedule Reminder'}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="touch-target px-3 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
            </div>

            <form onSubmit={handleSaveReminder} className="p-4 overflow-y-auto space-y-3.5">
              {formError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-medium">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Account
                </label>
                <select
                  disabled={Boolean(editingId)}
                  value={accountId}
                  onChange={(e) => {
                    setAccountId(e.target.value);
                    const acc = accounts.find((a) => a.id === e.target.value);
                    if (acc) setWhatsapp(acc.whatsapp || acc.mobile || '');
                  }}
                  className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm bg-white disabled:bg-slate-100"
                >
                  {accounts
                    .filter((a) => !a.archived_at)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatPKR(a.balance, { abs: true })} {a.status})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  WhatsApp Number
                </label>
                <input
                  type="text"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="+923001234567"
                  className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Frequency
                </label>
                <select
                  value={freqPreset}
                  onChange={(e) => {
                    const p = PRESET_FREQUENCIES.find((x) => x.id === e.target.value);
                    setFreqPreset(e.target.value);
                    if (p && p.id !== 'custom') {
                      setIntervalVal(p.value);
                      setIntervalUnit(p.unit);
                    }
                  }}
                  className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm bg-white"
                >
                  {PRESET_FREQUENCIES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              {freqPreset === 'custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    max={intervalUnit === 'hour' ? 8760 : 365}
                    value={intervalVal}
                    onChange={(e) => setIntervalVal(Number(e.target.value))}
                    className="h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <select
                    value={intervalUnit}
                    onChange={(e) => setIntervalUnit(e.target.value as IntervalUnit)}
                    className="h-11 rounded-lg border border-slate-300 px-3 text-sm bg-white"
                  >
                    <option value="hour">Hours</option>
                    <option value="day">Days</option>
                    <option value="month">Months</option>
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Start Date & Time
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={startAtLocal}
                    onChange={(e) => setStartAtLocal(e.target.value)}
                    className="w-full h-11 rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    End Date (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={endAtLocal}
                    onChange={(e) => setEndAtLocal(e.target.value)}
                    className="w-full h-11 rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Delivery Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('assisted')}
                    className={`touch-target rounded-xl border text-xs font-bold px-3 ${
                      mode === 'assisted'
                        ? 'bg-teal-50 border-teal-600 text-teal-800'
                        : 'bg-white border-slate-300 text-slate-700'
                    }`}
                  >
                    Assisted (Push + WhatsApp)
                  </button>
                  <button
                    type="button"
                    disabled={!autoReady}
                    onClick={() => setMode('automatic')}
                    className={`touch-target rounded-xl border text-xs font-bold px-3 disabled:opacity-50 ${
                      mode === 'automatic'
                        ? 'bg-teal-50 border-teal-600 text-teal-800'
                        : 'bg-white border-slate-300 text-slate-700'
                    }`}
                  >
                    Automatic API (C)
                  </button>
                </div>
                {!autoReady && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Automatic mode requires policy clearance + WhatsApp Business connection (Settings) + customer opt-in.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Message Template
                </label>
                <div className="flex flex-wrap gap-1 mb-1.5">
                  {[
                    '{{name}}',
                    '{{balance}}',
                    '{{status}}',
                    '{{business_name}}',
                    '{{payment_request}}',
                  ].map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => setMessage((m) => `${m} ${token}`)}
                      className="px-2 py-1 rounded bg-slate-100 text-[11px] font-mono text-slate-700 hover:bg-slate-200"
                    >
                      +{token}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-xs"
                />
                <div className="mt-1.5 rounded-lg bg-slate-50 border border-slate-200 p-2 text-[11px] text-slate-600">
                  <strong>Preview:</strong> {previewMsg}
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full touch-target rounded-xl bg-teal-700 text-white text-sm font-bold hover:bg-teal-800 disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingId ? 'Update Reminder' : 'Save Reminder'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
