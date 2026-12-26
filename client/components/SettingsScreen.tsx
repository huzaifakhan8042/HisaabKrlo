import React, { useEffect, useState } from 'react';
import {
  ArchiveRestore,
  Check,
  Download,
  Lock,
  LogOut,
  MessageSquare,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { AccountWithBalance, BusinessSettings } from '../../shared/types.ts';

interface Props {
  settings: BusinessSettings;
  isOffline: boolean;
  onSettingsUpdated: (s: BusinessSettings) => void;
  onSignOut: () => void;
  onOpenAccount: (id: string) => void;
  onAccountChanged: () => void;
}

export const SettingsScreen: React.FC<Props> = ({
  settings,
  isOffline,
  onSettingsUpdated,
  onSignOut,
  onOpenAccount,
  onAccountChanged,
}) => {
  const [businessName, setBusinessName] = useState(settings.business_name);
  const [language, setLanguage] = useState<'en_ur' | 'en'>(settings.language);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [sendStart, setSendStart] = useState(settings.send_start);
  const [sendEnd, setSendEnd] = useState(settings.send_end);
  const [policyCleared, setPolicyCleared] = useState(settings.wa_policy_cleared);
  const [pinInput, setPinInput] = useState('');

  // WhatsApp connection fields
  const [waPhoneId, setWaPhoneId] = useState(settings.wa_phone_number_id ?? '');
  const [waBusinessId, setWaBusinessId] = useState(settings.wa_business_id ?? '');
  const [waDisplayNum, setWaDisplayNum] = useState(settings.wa_display_number ?? '');

  const [archived, setArchived] = useState<AccountWithBalance[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [deletionReason, setDeletionReason] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const loadArchived = async () => {
    try {
      const res = await api.listAccounts({ archived: 'archived' });
      setArchived(res.items);
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    void loadArchived();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await api.updateSettings({
        business_name: businessName,
        language,
        timezone,
        send_start: sendStart,
        send_end: sendEnd,
        wa_policy_cleared: policyCleared,
      });
      onSettingsUpdated(res.settings);
      setMsg('Settings saved');
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSetPin = async () => {
    setMsg(null);
    setErr(null);
    try {
      const res = await api.updateSettings({ app_pin: pinInput });
      onSettingsUpdated(res.settings);
      setPinInput('');
      setMsg('App lock PIN updated');
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Failed to set PIN');
    }
  };

  const handleRemovePin = async () => {
    setMsg(null);
    setErr(null);
    try {
      const res = await api.updateSettings({ app_pin: null });
      onSettingsUpdated(res.settings);
      setMsg('App lock PIN removed');
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Failed to remove PIN');
    }
  };

  const handleConnectWA = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const res = await api.connectWhatsApp({
        wa_phone_number_id: waPhoneId,
        wa_business_id: waBusinessId,
        wa_display_number: waDisplayNum,
      });
      onSettingsUpdated(res.settings);
      setMsg('WhatsApp Business number connected');
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Connection failed');
    }
  };

  const handleDisconnectWA = async () => {
    setMsg(null);
    setErr(null);
    try {
      const res = await api.disconnectWhatsApp();
      onSettingsUpdated(res.settings);
      setWaPhoneId('');
      setWaBusinessId('');
      setWaDisplayNum('');
      setMsg('WhatsApp Business number disconnected');
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Disconnect failed');
    }
  };

  const handleExport = async () => {
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `digital-khata-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg('Data exported as JSON');
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Export failed');
    }
  };

  const handleUnarchive = async (accId: string) => {
    try {
      await api.updateAccount(accId, { archived: false });
      onAccountChanged();
      void loadArchived();
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Failed to unarchive');
    }
  };

  const handleDeleteRequest = async () => {
    try {
      const res = await api.requestDeletion(deletionReason);
      setShowDeleteConfirm(false);
      setMsg(res.message);
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Request failed');
    }
  };

  return (
    <div className="space-y-4">
      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4" />
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
          {err}
        </div>
      )}

      {/* Business Settings */}
      <form onSubmit={handleSaveSettings} className="khata-card p-4 space-y-3.5">
        <h3 className="text-sm font-bold text-slate-900">Business Profile & Preferences</h3>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Business Name (2–60 characters)
          </label>
          <input
            type="text"
            required
            minLength={2}
            maxLength={60}
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Interface Language
            </label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'en_ur' | 'en')}
              className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm bg-white"
            >
              <option value="en_ur">English + Urdu Labels (دیا / وصول کیا)</option>
              <option value="en">English Only</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Timezone
            </label>
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm bg-white"
            >
              <option value="Asia/Karachi">Asia/Karachi (PKT)</option>
              <option value="UTC">UTC</option>
              <option value="Asia/Dubai">Asia/Dubai (GST)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Send Hours Start
            </label>
            <input
              type="time"
              value={sendStart}
              onChange={(e) => setSendStart(e.target.value)}
              className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Send Hours End
            </label>
            <input
              type="time"
              value={sendEnd}
              onChange={(e) => setSendEnd(e.target.value)}
              className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
        </div>

        <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={policyCleared}
            onChange={(e) => setPolicyCleared(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-700"
          />
          <span>
            <strong>Meta Policy Clearance (Priority C):</strong> Written confirmation obtained allowing automatic WhatsApp balance reminders.
          </span>
        </label>

        <button
          type="submit"
          disabled={saving || isOffline}
          className="touch-target px-5 rounded-xl bg-teal-700 text-white text-sm font-bold hover:bg-teal-800 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </form>

      {/* WhatsApp Business Cloud API Connection (Priority C) */}
      <div className="khata-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-emerald-700" />
            WhatsApp Business API (Conditional)
          </h3>
          <span
            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full uppercase ${
              settings.wa_status === 'connected'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {settings.wa_status}
          </span>
        </div>

        {settings.wa_status === 'connected' ? (
          <div className="space-y-3">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <div>
                <strong>Display Number:</strong> {settings.wa_display_number}
              </div>
              <div>
                <strong>Phone Number ID:</strong> {settings.wa_phone_number_id}
              </div>
              <div>
                <strong>WABA ID:</strong> {settings.wa_business_id}
              </div>
            </div>
            <button
              type="button"
              disabled={isOffline}
              onClick={handleDisconnectWA}
              className="touch-target px-4 rounded-xl border border-red-200 text-red-600 text-xs font-bold"
            >
              Disconnect WhatsApp Business Number
            </button>
          </div>
        ) : (
          <form onSubmit={handleConnectWA} className="space-y-2.5">
            <input
              type="text"
              required
              value={waDisplayNum}
              onChange={(e) => setWaDisplayNum(e.target.value)}
              placeholder="Sending Number (e.g. +923001234567)"
              className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={waPhoneId}
                onChange={(e) => setWaPhoneId(e.target.value)}
                placeholder="Meta Phone Number ID"
                className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm"
              />
              <input
                type="text"
                required
                value={waBusinessId}
                onChange={(e) => setWaBusinessId(e.target.value)}
                placeholder="WhatsApp Business Account ID"
                className="w-full h-11 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={isOffline}
              className="touch-target px-4 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-50"
            >
              Connect WhatsApp Business
            </button>
          </form>
        )}
      </div>

      {/* App PIN Lock */}
      <div className="khata-card p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Lock className="w-4 h-4 text-slate-700" />
          App Lock PIN (Optional)
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder="4–6 digit PIN"
            className="h-11 w-40 rounded-lg border border-slate-300 px-3 text-sm"
          />
          <button
            type="button"
            disabled={isOffline || pinInput.length < 4}
            onClick={handleSetPin}
            className="touch-target px-4 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-50"
          >
            {settings.app_pin_enabled ? 'Change PIN' : 'Enable PIN'}
          </button>
          {settings.app_pin_enabled && (
            <button
              type="button"
              disabled={isOffline}
              onClick={handleRemovePin}
              className="touch-target px-4 rounded-xl border border-slate-300 text-xs font-bold text-slate-700"
            >
              Disable PIN
            </button>
          )}
        </div>
      </div>

      {/* Archived Accounts */}
      <div className="khata-card p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Archived Accounts ({archived.length})
        </h3>
        {archived.length === 0 ? (
          <p className="text-xs text-slate-500">No archived accounts.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {archived.map((acc) => (
              <div
                key={acc.id}
                className="py-2.5 flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => onOpenAccount(acc.id)}
                  className="text-left"
                >
                  <div className="text-sm font-semibold text-slate-900">
                    {acc.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {acc.category_name_en} · Settled
                  </div>
                </button>
                <button
                  type="button"
                  disabled={isOffline}
                  onClick={() => handleUnarchive(acc.id)}
                  className="touch-target px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                >
                  <ArchiveRestore className="w-3.5 h-3.5" />
                  Restore
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Data Export, Account Deletion, Sign Out */}
      <div className="khata-card p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Data & Account</h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="touch-target px-4 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            Export All Data (JSON)
          </button>

          <button
            type="button"
            disabled={isOffline}
            onClick={() => setShowDeleteConfirm(true)}
            className="touch-target px-4 rounded-xl border border-red-200 bg-red-50 text-xs font-bold text-red-700 inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" />
            Request Account Deletion
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="touch-target px-4 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5 ml-auto"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>

        {showDeleteConfirm && (
          <div className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-red-800">
              <ShieldAlert className="w-4 h-4" />
              Request permanent account & ledger deletion?
            </div>
            <input
              type="text"
              value={deletionReason}
              onChange={(e) => setDeletionReason(e.target.value)}
              placeholder="Optional reason"
              className="w-full h-10 rounded-lg border border-red-200 bg-white px-3 text-xs"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleDeleteRequest}
                className="min-h-[40px] px-3 rounded-lg bg-red-600 text-white text-xs font-bold"
              >
                Submit Deletion Request
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
