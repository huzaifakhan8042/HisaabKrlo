import React, { useEffect, useState } from 'react';
import {
  Bell,
  BookOpen,
  CheckCircle2,
  Home,
  ListOrdered,
  Lock,
  Plus,
  Search,
  Settings,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  api,
  clearLocalSessionData,
  getStoredToken,
} from './lib/api.ts';
import { formatPKR } from '../shared/money.ts';
import type {
  AccountCategory,
  AccountWithBalance,
  BusinessSettings,
  DashboardSummary,
  LedgerEntry,
  ReminderExecutionRecord,
  ReminderRecord,
  TransactionRecord,
  TransactionType,
  User,
} from '../shared/types.ts';
import { LoginScreen } from './components/LoginScreen.tsx';
import { DashboardScreen } from './components/DashboardScreen.tsx';
import { AccountsScreen } from './components/AccountsScreen.tsx';
import { AccountDetailScreen } from './components/AccountDetailScreen.tsx';
import { TransactionsScreen } from './components/TransactionsScreen.tsx';
import { RemindersScreen } from './components/RemindersScreen.tsx';
import { SettingsScreen } from './components/SettingsScreen.tsx';
import { AccountFormModal } from './components/AccountFormModal.tsx';
import { TransactionModal } from './components/TransactionModal.tsx';
import { StatementModal } from './components/StatementModal.tsx';

type NavTab = 'home' | 'accounts' | 'transactions' | 'reminders' | 'settings';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [pinEntry, setPinEntry] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const [tab, setTab] = useState<NavTab>('home');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  const [categories, setCategories] = useState<AccountCategory[]>([]);
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [dashError, setDashError] = useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  // Modals & Drawers
  const [accountModal, setAccountModal] = useState<{
    open: boolean;
    editing?: AccountWithBalance | null;
  }>({ open: false });
  const [txnModal, setTxnModal] = useState<{
    open: boolean;
    accountId?: string;
    type?: TransactionType;
    editing?: { entry: LedgerEntry; accountId: string } | null;
  }>({ open: false });
  const [statementModal, setStatementModal] = useState<{
    open: boolean;
    account?: AccountWithBalance;
    from?: string;
    to?: string;
  }>({ open: false });
  const [reminderPreselectAcc, setReminderPreselectAcc] = useState<string | null>(null);

  // Global search & Notifications
  const [showSearch, setShowSearch] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searchRes, setSearchRes] = useState<{
    accounts: AccountWithBalance[];
    transactions: TransactionRecord[];
  } | null>(null);

  const [showNotifs, setShowNotifs] = useState(false);
  const [notifs, setNotifs] = useState<{
    due_assisted: ReminderExecutionRecord[];
    failed: ReminderExecutionRecord[];
    upcoming: ReminderRecord[];
    completed_or_settled: ReminderRecord[];
  } | null>(null);

  // Undo Toast (SRS-026)
  const [toast, setToast] = useState<{
    message: string;
    undoTxnId?: string;
    undoUpdatedAt?: string;
  } | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadBootstrap = async () => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    try {
      const me = await api.me();
      setUser(me.user);
      setSettings(me.settings);
      if (!me.settings.app_pin_enabled) {
        setPinUnlocked(true);
      }
      const [catRes, accRes] = await Promise.all([
        api.categories(),
        api.listAccounts({ archived: 'active', pageSize: '200' }),
      ]);
      setCategories(catRes.items);
      setAccounts(accRes.items);
      void loadDashboard();
      void loadNotifications();
    } catch {
      clearLocalSessionData();
      setUser(null);
    } finally {
      setAuthChecking(false);
    }
  };

  useEffect(() => {
    void loadBootstrap();
  }, []);

  const loadDashboard = async () => {
    setDashLoading(true);
    setDashError(null);
    try {
      const d = await api.dashboard();
      setDashboard(d);
    } catch (err) {
      setDashError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setDashLoading(false);
    }
  };

  const loadNotifications = async () => {
    try {
      const n = await api.notifications();
      setNotifs(n);
    } catch {
      // ignore offline
    }
  };

  const refreshAllData = async () => {
    setRefreshSignal((s) => s + 1);
    try {
      const [accRes] = await Promise.all([
        api.listAccounts({ archived: 'active', pageSize: '200' }),
        loadDashboard(),
        loadNotifications(),
      ]);
      setAccounts(accRes.items);
    } catch {
      // handled per-screen
    }
  };

  useEffect(() => {
    if (!showSearch || !searchQ.trim()) {
      setSearchRes(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await api.search(searchQ);
        setSearchRes(res);
      } catch {
        // ignore
      }
    }, 180);
    return () => clearTimeout(t);
  }, [showSearch, searchQ]);

  const handleSignOut = async () => {
    try {
      await api.signout();
    } catch {
      // ignore
    }
    clearLocalSessionData();
    setUser(null);
    setSettings(null);
    setDashboard(null);
    setAccounts([]);
    setSelectedAccountId(null);
    setPinUnlocked(false);
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    try {
      const res = await api.verifyPin(pinEntry);
      if (res.valid) {
        setPinUnlocked(true);
        setPinEntry('');
      } else {
        setPinError('Incorrect PIN');
      }
    } catch {
      setPinError('Unable to verify PIN');
    }
  };

  const handleUndoTxn = async () => {
    if (!toast?.undoTxnId) return;
    const id = toast.undoTxnId;
    const upd = toast.undoUpdatedAt;
    setToast(null);
    try {
      await api.deleteTransaction(id, upd);
      await refreshAllData();
      setToast({ message: 'Entry undone and audited.' });
      setTimeout(() => setToast(null), 3500);
    } catch {
      setToast({ message: 'Unable to undo transaction.' });
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA]">
        <div className="text-sm font-semibold text-slate-500">Loading Digital Khata...</div>
      </div>
    );
  }

  if (!user || !settings) {
    return (
      <LoginScreen
        onAuthenticated={(u) => {
          setUser(u);
          setPinUnlocked(true);
          void loadBootstrap();
        }}
      />
    );
  }

  if (settings.app_pin_enabled && !pinUnlocked) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-4">
        <form onSubmit={handleVerifyPin} className="khata-card p-6 w-full max-w-xs space-y-4 text-center">
          <div className="w-12 h-12 rounded-full bg-teal-50 text-teal-700 mx-auto flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">{settings.business_name}</h2>
            <p className="text-xs text-slate-500 mt-1">Enter your App PIN to unlock</p>
          </div>
          {pinError && <p className="text-xs text-red-600 font-semibold">{pinError}</p>}
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinEntry}
            onChange={(e) => setPinEntry(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            className="w-full h-12 rounded-xl border border-slate-300 text-center text-xl tracking-widest"
          />
          <button
            type="submit"
            className="w-full touch-target rounded-xl bg-teal-700 text-white text-sm font-bold"
          >
            Unlock
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="text-xs text-slate-500 font-semibold py-1"
          >
            Sign Out
          </button>
        </form>
      </div>
    );
  }

  const showUrdu = settings.language === 'en_ur';
  const notifCount =
    (notifs?.due_assisted.length ?? 0) + (notifs?.failed.length ?? 0);

  return (
    <div className="min-h-screen bg-[#F7F8FA] pb-24">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedAccountId(null);
              setTab('home');
            }}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-slate-900 truncate">
                {settings.business_name}
              </div>
              <div className="text-[11px] text-slate-500">
                Digital Khata · PKR
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowSearch(true)}
              aria-label="Global search"
              className="touch-target rounded-xl flex items-center justify-center text-slate-700 hover:bg-slate-100"
            >
              <Search className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowNotifs(true);
                void loadNotifications();
              }}
              aria-label="Notifications"
              className="touch-target rounded-xl flex items-center justify-center text-slate-700 hover:bg-slate-100 relative"
            >
              <Bell className="w-5 h-5" />
              {notifCount > 0 && (
                <span className="absolute top-2 right-2 w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {notifCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedAccountId(null);
                setTab('settings');
              }}
              aria-label="Settings"
              className={`touch-target rounded-xl flex items-center justify-center hover:bg-slate-100 ${
                tab === 'settings' ? 'text-teal-700 bg-teal-50' : 'text-slate-700'
              }`}
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Offline Banner (PRD Section 10 / NFR-11) */}
        {isOffline && (
          <div className="bg-amber-600 text-white text-xs font-semibold px-4 py-2 flex items-center justify-center gap-2">
            <WifiOff className="w-4 h-4" />
            Offline mode: viewing last-loaded data. Saving is disabled until connected.
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 py-4">
        {selectedAccountId ? (
          <AccountDetailScreen
            accountId={selectedAccountId}
            timezone={settings.timezone}
            showUrdu={showUrdu}
            isOffline={isOffline}
            refreshSignal={refreshSignal}
            onBack={() => setSelectedAccountId(null)}
            onEditAccount={(acc) => setAccountModal({ open: true, editing: acc })}
            onAddTransaction={(accId, type) =>
              setTxnModal({ open: true, accountId: accId, type })
            }
            onEditTransaction={(entry, accId) =>
              setTxnModal({ open: true, editing: { entry, accountId: accId } })
            }
            onOpenStatement={(acc, from, to) =>
              setStatementModal({ open: true, account: acc, from, to })
            }
            onCreateReminder={(acc) => {
              setSelectedAccountId(null);
              setReminderPreselectAcc(acc.id);
              setTab('reminders');
            }}
            onAccountChanged={() => void refreshAllData()}
          />
        ) : tab === 'home' ? (
          <DashboardScreen
            data={dashboard}
            loading={dashLoading}
            error={dashError}
            showUrdu={showUrdu}
            isOffline={isOffline}
            onRetry={() => void loadDashboard()}
            onAddPerson={() => setAccountModal({ open: true })}
            onRecordMoney={(type) => setTxnModal({ open: true, type })}
            onNavigateTab={(t) => setTab(t)}
            onOpenAccount={(id) => setSelectedAccountId(id)}
          />
        ) : tab === 'accounts' ? (
          <AccountsScreen
            categories={categories}
            showUrdu={showUrdu}
            isOffline={isOffline}
            refreshSignal={refreshSignal}
            onAddPerson={() => setAccountModal({ open: true })}
            onOpenAccount={(id) => setSelectedAccountId(id)}
          />
        ) : tab === 'transactions' ? (
          <TransactionsScreen
            categories={categories}
            showUrdu={showUrdu}
            refreshSignal={refreshSignal}
            onOpenAccount={(id) => setSelectedAccountId(id)}
          />
        ) : tab === 'reminders' ? (
          <RemindersScreen
            accounts={accounts}
            settings={settings}
            isOffline={isOffline}
            preselectedAccountId={reminderPreselectAcc}
            onClearPreselect={() => setReminderPreselectAcc(null)}
            refreshSignal={refreshSignal}
            onDataChanged={() => void refreshAllData()}
          />
        ) : (
          <SettingsScreen
            settings={settings}
            isOffline={isOffline}
            onSettingsUpdated={(s) => setSettings(s)}
            onSignOut={handleSignOut}
            onOpenAccount={(id) => setSelectedAccountId(id)}
            onAccountChanged={() => void refreshAllData()}
          />
        )}
      </main>

      {/* Bottom Navigation Bar (EIR-01: Home, Accounts, Add, Transactions, Reminders) */}
      <nav
        aria-label="Bottom navigation"
        className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-lg"
      >
        <div className="max-w-4xl mx-auto px-2 h-16 grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => {
              setSelectedAccountId(null);
              setTab('home');
            }}
            className={`h-12 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              tab === 'home' && !selectedAccountId
                ? 'text-teal-700'
                : 'text-slate-500'
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedAccountId(null);
              setTab('accounts');
            }}
            className={`h-12 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              tab === 'accounts' && !selectedAccountId
                ? 'text-teal-700'
                : 'text-slate-500'
            }`}
          >
            <Users className="w-5 h-5" />
            <span>Accounts</span>
          </button>

          <div className="flex justify-center">
            <button
              type="button"
              disabled={isOffline}
              onClick={() =>
                setTxnModal({
                  open: true,
                  accountId: selectedAccountId ?? undefined,
                  type: 'given',
                })
              }
              aria-label="Add Transaction"
              className="w-14 h-14 -mt-5 rounded-full bg-teal-700 text-white shadow-lg flex items-center justify-center hover:bg-teal-800 disabled:opacity-50 border-4 border-[#F7F8FA] transition"
            >
              <Plus className="w-7 h-7" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedAccountId(null);
              setTab('transactions');
            }}
            className={`h-12 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              tab === 'transactions' && !selectedAccountId
                ? 'text-teal-700'
                : 'text-slate-500'
            }`}
          >
            <ListOrdered className="w-5 h-5" />
            <span>Transactions</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedAccountId(null);
              setTab('reminders');
            }}
            className={`h-12 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              tab === 'reminders' && !selectedAccountId
                ? 'text-teal-700'
                : 'text-slate-500'
            }`}
          >
            <Bell className="w-5 h-5" />
            <span>Reminders</span>
          </button>
        </div>
      </nav>

      {/* Undo / Confirmation Toast (SRS-026) */}
      {toast && (
        <div className="fixed bottom-20 inset-x-4 z-40 max-w-md mx-auto bg-slate-900 text-white rounded-xl px-4 py-3 shadow-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toast.message}</span>
          </div>
          {toast.undoTxnId && (
            <button
              type="button"
              onClick={handleUndoTxn}
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-extrabold shrink-0"
            >
              Undo
            </button>
          )}
        </div>
      )}

      {/* Account Add/Edit Modal */}
      {accountModal.open && (
        <AccountFormModal
          categories={categories}
          timezone={settings.timezone}
          editingAccount={accountModal.editing}
          onClose={() => setAccountModal({ open: false })}
          onSaved={(acc, warnings) => {
            setAccountModal({ open: false });
            setSelectedAccountId(acc.id);
            void refreshAllData();
            const warnText = warnings.length > 0 ? ` (${warnings[0]})` : '';
            setToast({ message: `Saved ${acc.name}${warnText}` });
            setTimeout(() => setToast(null), 5000);
          }}
        />
      )}

      {/* Transaction Add/Edit Modal */}
      {txnModal.open && (
        <TransactionModal
          accounts={accounts}
          timezone={settings.timezone}
          initialAccountId={txnModal.accountId}
          initialType={txnModal.type}
          editingEntry={txnModal.editing}
          onClose={() => setTxnModal({ open: false })}
          onAddPersonShortcut={() => {
            setTxnModal({ open: false });
            setAccountModal({ open: true });
          }}
          onSaved={(info) => {
            setTxnModal({ open: false });
            void refreshAllData();
            setToast({
              message: info.message,
              undoTxnId: info.canUndo ? info.transactionId : undefined,
              undoUpdatedAt: info.canUndo ? info.updatedAt : undefined,
            });
            setTimeout(() => setToast(null), 7000);
          }}
        />
      )}

      {/* Statement Preview Modal */}
      {statementModal.open && statementModal.account && (
        <StatementModal
          account={statementModal.account}
          businessName={settings.business_name}
          timezone={settings.timezone}
          initialFrom={statementModal.from}
          initialTo={statementModal.to}
          onClose={() => setStatementModal({ open: false })}
        />
      )}

      {/* Global Search Modal */}
      {showSearch && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-start justify-center p-4 pt-12">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-xl overflow-hidden max-h-[80vh] flex flex-col">
            <div className="p-3 border-b border-slate-200 flex items-center gap-2">
              <Search className="w-4 h-4 text-slate-400 ml-1" />
              <input
                type="text"
                autoFocus
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search person, mobile, title, or reference..."
                className="flex-1 h-10 text-sm focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setShowSearch(false);
                  setSearchQ('');
                }}
                className="touch-target flex items-center justify-center text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-4">
              {!searchQ.trim() ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Type a name, +92 mobile number, shop title, or invoice reference.
                </p>
              ) : !searchRes ? (
                <p className="text-xs text-slate-500 text-center py-6">Searching...</p>
              ) : searchRes.accounts.length === 0 &&
                searchRes.transactions.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  No matching accounts or references found.
                </p>
              ) : (
                <>
                  {searchRes.accounts.length > 0 && (
                    <div>
                      <div className="text-[11px] font-bold uppercase text-slate-400 mb-1.5">
                        Accounts
                      </div>
                      <div className="divide-y divide-slate-100">
                        {searchRes.accounts.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => {
                              setShowSearch(false);
                              setSelectedAccountId(a.id);
                            }}
                            className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 px-2 rounded-lg"
                          >
                            <div>
                              <div className="text-sm font-bold text-slate-900">
                                {a.name}
                              </div>
                              <div className="text-xs text-slate-500">
                                {a.category_name_en} {a.mobile ? `· ${a.mobile}` : ''}
                              </div>
                            </div>
                            <span className="text-xs font-bold text-slate-800">
                              {formatPKR(a.balance, { abs: true })} ({a.status})
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {searchRes.transactions.length > 0 && (
                    <div>
                      <div className="text-[11px] font-bold uppercase text-slate-400 mb-1.5">
                        Transactions
                      </div>
                      <div className="divide-y divide-slate-100">
                        {searchRes.transactions.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setShowSearch(false);
                              setSelectedAccountId(t.account_id);
                            }}
                            className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 px-2 rounded-lg"
                          >
                            <div>
                              <div className="text-xs font-bold text-slate-900">
                                {t.account_name} · {t.type.toUpperCase()}
                              </div>
                              <div className="text-xs text-slate-500">
                                {t.txn_date} {t.reference ? `· Ref: ${t.reference}` : ''}
                              </div>
                            </div>
                            <span className="text-xs font-bold text-slate-800">
                              {formatPKR(t.amount)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Notifications Drawer (SRS-074) */}
      {showNotifs && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">
                Reminder Notifications
              </h3>
              <button
                type="button"
                onClick={() => setShowNotifs(false)}
                className="touch-target px-3 text-xs font-bold text-slate-600"
              >
                Close
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-4 text-xs">
              {notifs && (
                <>
                  <div>
                    <div className="font-bold text-amber-800 mb-1.5">
                      Due Assisted Reminders ({notifs.due_assisted.length})
                    </div>
                    {notifs.due_assisted.length === 0 ? (
                      <p className="text-slate-500">None due right now.</p>
                    ) : (
                      notifs.due_assisted.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => {
                            setShowNotifs(false);
                            setSelectedAccountId(null);
                            setTab('reminders');
                          }}
                          className="w-full text-left rounded-lg border border-amber-200 bg-amber-50 p-2.5 mb-1.5 flex justify-between"
                        >
                          <span className="font-bold text-slate-900">
                            {d.account_name}
                          </span>
                          <span className="font-bold text-amber-900">
                            {d.amount ? formatPKR(d.amount, { abs: true }) : ''} → Send
                          </span>
                        </button>
                      ))
                    )}
                  </div>

                  <div>
                    <div className="font-bold text-red-700 mb-1.5">
                      Failed Deliveries ({notifs.failed.length})
                    </div>
                    {notifs.failed.length === 0 ? (
                      <p className="text-slate-500">No failed deliveries.</p>
                    ) : (
                      notifs.failed.map((f) => (
                        <div
                          key={f.id}
                          className="rounded-lg border border-red-200 bg-red-50 p-2.5 mb-1.5"
                        >
                          <div className="font-bold text-red-900">
                            {f.account_name}
                          </div>
                          <div className="text-red-700">{f.error_message}</div>
                        </div>
                      ))
                    )}
                  </div>

                  <div>
                    <div className="font-bold text-teal-800 mb-1.5">
                      Upcoming in Next 24 Hours ({notifs.upcoming.length})
                    </div>
                    {notifs.upcoming.length === 0 ? (
                      <p className="text-slate-500">No upcoming reminders in 24h.</p>
                    ) : (
                      notifs.upcoming.map((u) => (
                        <div
                          key={u.id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 mb-1.5 flex justify-between"
                        >
                          <span className="font-semibold">{u.account_name}</span>
                          <span>{u.mode}</span>
                        </div>
                      ))
                    )}
                  </div>

                  <div>
                    <div className="font-bold text-slate-700 mb-1.5">
                      Completed or Settled ({notifs.completed_or_settled.length})
                    </div>
                    {notifs.completed_or_settled.length === 0 ? (
                      <p className="text-slate-500">None.</p>
                    ) : (
                      notifs.completed_or_settled.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 mb-1.5 flex justify-between items-center"
                        >
                          <span>
                            {c.account_name} ({c.account_status})
                          </span>
                          {c.status === 'active' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await api.updateReminder(c.id, { action: 'stop' });
                                void loadNotifications();
                                void refreshAllData();
                              }}
                              className="px-2 py-1 rounded bg-slate-800 text-white font-semibold"
                            >
                              Stop Reminder
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
