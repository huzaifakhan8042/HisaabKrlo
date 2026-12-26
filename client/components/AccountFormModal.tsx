import React, { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { parsePaisa } from '../../shared/money.ts';
import { normalizePhone } from '../../shared/phone.ts';
import { getTodayInTimezone } from '../../shared/schedule.ts';
import type { AccountCategory, AccountWithBalance } from '../../shared/types.ts';

interface Props {
  categories: AccountCategory[];
  timezone: string;
  editingAccount?: AccountWithBalance | null;
  onClose: () => void;
  onSaved: (account: AccountWithBalance, warnings: string[]) => void;
}

export const AccountFormModal: React.FC<Props> = ({
  categories,
  timezone,
  editingAccount,
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(editingAccount);
  const initialOpening = editingAccount ? parsePaisa(editingAccount.opening_balance) : 0;

  const [name, setName] = useState(editingAccount?.name ?? '');
  const [category, setCategory] = useState<string>(
    editingAccount?.category_code ?? categories[0]?.code ?? 'customer'
  );
  const [title, setTitle] = useState(editingAccount?.title ?? '');
  const [mobile, setMobile] = useState(editingAccount?.mobile ?? '');
  const [sameAsMobile, setSameAsMobile] = useState(
    !editingAccount || editingAccount.whatsapp === editingAccount.mobile
  );
  const [whatsapp, setWhatsapp] = useState(editingAccount?.whatsapp ?? '');
  const [notes, setNotes] = useState(editingAccount?.notes ?? '');
  const [openingBalance, setOpeningBalance] = useState(
    initialOpening === 0 ? '' : (Math.abs(initialOpening) / 100).toString()
  );
  const [openingDirection, setOpeningDirection] = useState<'receivable' | 'payable'>(
    initialOpening < 0 ? 'payable' : 'receivable'
  );
  const [openingDate, setOpeningDate] = useState(
    editingAccount?.opening_date ?? getTodayInTimezone(timezone)
  );
  const [waOptIn, setWaOptIn] = useState(Boolean(editingAccount?.wa_opt_in_at));
  const [waOptInMethod, setWaOptInMethod] = useState(
    editingAccount?.wa_opt_in_method ?? 'in_person'
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mobilePreview = mobile.trim() ? normalizePhone(mobile) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setError('Name must be between 2 and 80 characters');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: trimmedName,
        category,
        title: title.trim() || null,
        mobile: mobile.trim() || null,
        whatsapp: sameAsMobile ? mobile.trim() || null : whatsapp.trim() || null,
        notes: notes.trim() || null,
        opening_balance: openingBalance.trim() === '' ? '0' : openingBalance.trim(),
        opening_direction: openingDirection,
        opening_date: openingDate,
        wa_opt_in: waOptIn,
        wa_opt_in_method: waOptIn ? waOptInMethod : null,
      };
      if (editingAccount) {
        payload.updated_at = editingAccount.updated_at;
        const res = await api.updateAccount(editingAccount.id, payload);
        onSaved(res.account, res.warnings);
      } else {
        const res = await api.createAccount(payload);
        onSaved(res.account, res.warnings);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save person');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-base text-slate-900">
            {isEdit ? 'Edit Person' : 'Add Person'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="touch-target flex items-center justify-center text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 overflow-y-auto space-y-4">
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Full Name * (2–80 characters)
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Ali Khan"
              className="w-full h-12 rounded-xl border border-slate-300 px-3.5 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Category *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setCategory(c.code)}
                  className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold border transition ${
                    category === c.code
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  {c.name_en}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Business / Shop Title (Optional)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Khan Electric Store"
                className="w-full h-11 rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mobile Number (Default +92)
              </label>
              <input
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="03001234567 or +923001234567"
                className="w-full h-11 rounded-xl border border-slate-300 px-3 text-sm"
              />
              {mobilePreview && (
                <div
                  className={`mt-1 text-[11px] ${
                    mobilePreview.error ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {mobilePreview.error
                    ? mobilePreview.error
                    : `Normalized: ${mobilePreview.normalized}`}
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 mb-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={sameAsMobile}
                onChange={(e) => setSameAsMobile(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-teal-700"
              />
              WhatsApp number is same as mobile
            </label>
            {!sameAsMobile && (
              <input
                type="tel"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="WhatsApp number (+92...)"
                className="w-full h-11 rounded-xl border border-slate-300 px-3 text-sm"
              />
            )}
          </div>

          {/* Opening Balance */}
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2.5">
            <div className="text-xs font-bold text-slate-800">
              Opening Balance (Optional)
              {isEdit && (
                <span className="font-normal text-slate-500 ml-1">
                  — changes are audited
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="number"
                min="0"
                step="0.01"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                placeholder="0.00 PKR"
                className="h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
              <div className="grid grid-cols-2 gap-1.5 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setOpeningDirection('receivable')}
                  className={`min-h-[44px] rounded-lg border text-xs font-bold ${
                    openingDirection === 'receivable'
                      ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                      : 'bg-white border-slate-300 text-slate-600'
                  }`}
                >
                  Receivable (لینے ہیں)
                </button>
                <button
                  type="button"
                  onClick={() => setOpeningDirection('payable')}
                  className={`min-h-[44px] rounded-lg border text-xs font-bold ${
                    openingDirection === 'payable'
                      ? 'bg-red-50 border-red-600 text-red-700'
                      : 'bg-white border-slate-300 text-slate-600'
                  }`}
                >
                  Payable (دینے ہیں)
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Opening Date
              </label>
              <input
                type="date"
                value={openingDate}
                onChange={(e) => setOpeningDate(e.target.value)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              />
            </div>
          </div>

          {/* Private Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Private Notes (Never shared on statements)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Internal notes only visible to you..."
              className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
            />
          </div>

          {/* WhatsApp Consent Opt-in (SRS-072) */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={waOptIn}
                onChange={(e) => setWaOptIn(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-teal-700"
              />
              Recipient opted in for WhatsApp reminders
            </label>
            {waOptIn && (
              <select
                value={waOptInMethod}
                onChange={(e) => setWaOptInMethod(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 px-2.5 text-xs bg-white"
              >
                <option value="in_person">Opt-in Method: In Person</option>
                <option value="whatsapp_reply">Opt-in Method: WhatsApp Reply</option>
                <option value="signed_form">Opt-in Method: Signed Form</option>
              </select>
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 touch-target rounded-xl border border-slate-300 text-sm font-bold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 touch-target rounded-xl bg-teal-700 text-white text-sm font-bold hover:bg-teal-800 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {isEdit ? 'Save Changes' : 'Create Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
