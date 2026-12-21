import React, { useEffect, useState } from 'react';
import {
  Users,
  Search,
  Eye,
  CheckCircle2,
  XCircle,
  Ban,
  ShieldCheck,
  RefreshCw,
  DollarSign,
  Settings,
  X,
  Loader2,
  Clock,
  ExternalLink,
} from 'lucide-react';
import { AdminUserDetailData, SiteSettings, SystemUser, WalletDeposit } from '../../types';
import { api } from '../../api/client';
import { formatCurrencyAmount } from '../../utils/currency';

interface AdminUsersPanelProps {
  token: string;
  settings: SiteSettings;
  onSettingsUpdated: (settings: SiteSettings) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type UsersSubTab = 'directory' | 'usdt_pending' | 'all_deposits' | 'bonus_settings';

export const AdminUsersPanel: React.FC<AdminUsersPanelProps> = ({
  token,
  settings,
  onSettingsUpdated,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<UsersSubTab>('directory');
  const [users, setUsers] = useState<SystemUser[]>([]);
  const [deposits, setDeposits] = useState<WalletDeposit[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'user' | 'affiliate' | 'admin'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending' | 'suspended'>('all');

  // Inspect user dashboard modal
  const [inspectData, setInspectData] = useState<AdminUserDetailData | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  // Reject deposit modal
  const [rejectTarget, setRejectTarget] = useState<WalletDeposit | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [reviewingId, setReviewingId] = useState('');

  // Bonus / Commission / Auth Gate Settings
  const [bonusEnabled, setBonusEnabled] = useState(settings.registrationBonusEnabled !== false);
  const [bonusNgn, setBonusNgn] = useState(String(settings.registrationBonusLocalNgn ?? 500));
  const [regCommEnabled, setRegCommEnabled] = useState(settings.affiliateRegistrationCommissionEnabled !== false);
  const [regCommAmount, setRegCommAmount] = useState(String(settings.affiliateRegistrationCommissionAmount ?? 200));
  const [requireAuthForStore, setRequireAuthForStore] = useState(settings.requireAuthForStore !== false);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [uList, dList] = await Promise.all([
        api.getAdminUsers(token),
        api.getAdminWalletDeposits(token),
      ]);
      setUsers(uList);
      setDeposits(dList);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to load users and deposits', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [token]);

  useEffect(() => {
    setBonusEnabled(settings.registrationBonusEnabled !== false);
    setBonusNgn(String(settings.registrationBonusLocalNgn ?? 500));
    setRegCommEnabled(settings.affiliateRegistrationCommissionEnabled !== false);
    setRegCommAmount(String(settings.affiliateRegistrationCommissionAmount ?? 200));
    setRequireAuthForStore(settings.requireAuthForStore !== false);
  }, [settings]);

  const handleToggleUserStatus = async (user: SystemUser, newStatus: 'active' | 'suspended') => {
    try {
      await api.updateAdminUser(token, user._id, {
        status: newStatus,
        isActive: newStatus === 'active',
      });
      onNotify(`${user.email} is now ${newStatus}.`);
      await loadAll();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to update user status', true);
    }
  };

  const handleInspectUser = async (userId: string) => {
    setInspectLoading(true);
    setInspectData(null);
    try {
      const detail = await api.getAdminUserDashboard(token, userId);
      setInspectData(detail);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to load customer dashboard', true);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleApproveDeposit = async (dep: WalletDeposit) => {
    setReviewingId(dep.id);
    try {
      await api.reviewAdminWalletDeposit(token, dep.id, { action: 'approve' });
      onNotify(`Approved ${formatCurrencyAmount(dep.amount, dep.currency)} deposit for ${dep.userEmail}.`);
      await loadAll();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Approval failed', true);
    } finally {
      setReviewingId('');
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || !rejectionReason.trim()) return;
    setReviewingId(rejectTarget.id);
    try {
      await api.reviewAdminWalletDeposit(token, rejectTarget.id, {
        action: 'reject',
        rejectionReason: rejectionReason.trim(),
      });
      onNotify(`Rejected deposit ${rejectTarget.id}.`);
      setRejectTarget(null);
      setRejectionReason('');
      await loadAll();
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Rejection failed', true);
    } finally {
      setReviewingId('');
    }
  };

  const handleSaveBonusSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const updated = await api.updateSettings(token, {
        registrationBonusEnabled: bonusEnabled,
        registrationBonusLocalNgn: Math.max(0, Number(bonusNgn) || 0),
        affiliateRegistrationCommissionEnabled: regCommEnabled,
        affiliateRegistrationCommissionAmount: Math.max(0, Number(regCommAmount) || 0),
        requireAuthForStore,
      });
      onSettingsUpdated(updated);
      onNotify('Registration bonus, referral commission, and store access settings saved.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings', true);
    } finally {
      setSavingSettings(false);
    }
  };

  const pendingUsdtDeposits = deposits.filter((d) => d.method === 'usdt' && d.status === 'pending');

  const filteredUsers = users.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (statusFilter !== 'all' && u.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        (u.fullName || '').toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const bonusUsdPreview =
    (settings.usdNgnRate || 1550) > 0
      ? ((Math.max(0, Number(bonusNgn) || 0)) / (settings.usdNgnRate || 1550)).toFixed(2)
      : '0.00';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-[#061B45] flex items-center gap-2">
            <Users className="w-5 h-5 text-[#FF7900]" />
            <span>Users, Shopping Wallets & Deposits</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage registered customers, inspect individual wallets & orders, verify USDT deposits, and configure bonuses.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-[#061B45] flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'directory', label: `All Users (${users.length})` },
            { id: 'usdt_pending', label: `Pending USDT Deposits (${pendingUsdtDeposits.length})` },
            { id: 'all_deposits', label: `All Wallet Deposits (${deposits.length})` },
            { id: 'bonus_settings', label: 'Bonus & Referral Settings' },
          ] as Array<{ id: UsersSubTab; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
              subTab === t.id
                ? 'bg-[#061B45] text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* DIRECTORY TAB */}
      {subTab === 'directory' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap gap-3 items-center justify-between">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, email, or phone..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>
            <div className="flex gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as any)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
              >
                <option value="all">All Roles</option>
                <option value="user">Customers</option>
                <option value="affiliate">Affiliates</option>
                <option value="admin">Admins</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="pending">Pending Verification</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role / Status</th>
                  <th className="px-4 py-3 text-right">Local Wallet</th>
                  <th className="px-4 py-3 text-right">USD Wallet</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => (
                  <tr key={u._id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-bold text-[#061B45]">{u.fullName || u.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">{u.email}</div>
                      <div className="text-[10px] text-slate-400">
                        {u.countryCode || 'NG'} • {u.localCurrency || 'NGN'}
                        {u.referredByCode ? ` • Ref: ${u.referredByCode}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-[#061B45] text-white text-[10px] font-bold uppercase mr-1">
                        {u.role}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          u.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : u.status === 'pending'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-[#061B45] whitespace-nowrap">
                      {formatCurrencyAmount(u.localWalletBalance || 0, u.localCurrency || 'NGN')}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-emerald-700 whitespace-nowrap">
                      ${Number(u.usdWalletBalance || 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleInspectUser(u._id)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#061B45] text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Dashboard</span>
                        </button>
                        {u.role !== 'admin' && u.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => handleToggleUserStatus(u, 'suspended')}
                            className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Suspend</span>
                          </button>
                        )}
                        {u.role !== 'admin' && u.status !== 'active' && (
                          <button
                            type="button"
                            onClick={() => handleToggleUserStatus(u, 'active')}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>Activate</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500">
                      No matching users found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DEPOSITS TABS */}
      {(subTab === 'usdt_pending' || subTab === 'all_deposits') && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-black text-[#061B45]">
              {subTab === 'usdt_pending'
                ? 'Pending USDT Deposits Requiring Verification'
                : 'All Wallet Deposits (Auto-Verified Paystack & USDT)'}
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {(subTab === 'usdt_pending' ? pendingUsdtDeposits : deposits).map((dep) => (
              <div key={dep.id} className="p-4 sm:p-5 flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-xs text-[#061B45] uppercase">
                      {dep.method === 'usdt' ? `USDT (${dep.network})` : 'Paystack Local'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        dep.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700'
                          : dep.status === 'pending'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {dep.status}
                    </span>
                    {dep.verifiedVia && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold uppercase">
                        via {dep.verifiedVia}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-slate-700">
                    {dep.userName} ({dep.userEmail})
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 break-all">
                    Ref / TXID: {dep.transactionHash || dep.reference || dep.id}
                  </p>
                  {dep.proofNote && <p className="text-[11px] text-slate-600">Note: {dep.proofNote}</p>}
                  {dep.proofImageUrl && (
                    <a
                      href={dep.proofImageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>View Payment Screenshot</span>
                    </a>
                  )}
                  {dep.rejectionReason && (
                    <p className="text-[11px] text-red-600 font-semibold">Rejected: {dep.rejectionReason}</p>
                  )}
                  <p className="text-[10px] text-slate-400">
                    <Clock className="w-3 h-3 inline mr-1" />
                    {new Date(dep.createdAt).toLocaleString()}
                  </p>
                </div>

                <div className="text-right space-y-2 shrink-0">
                  <p className="text-lg font-black text-[#061B45] tabular-nums">
                    {formatCurrencyAmount(dep.amount, dep.currency)}
                  </p>
                  {dep.status === 'pending' && (
                    <div className="flex gap-2 justify-end">
                      <button
                        type="button"
                        disabled={reviewingId === dep.id}
                        onClick={() => handleApproveDeposit(dep)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        disabled={reviewingId === dep.id}
                        onClick={() => {
                          setRejectTarget(dep);
                          setRejectionReason('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {(subTab === 'usdt_pending' ? pendingUsdtDeposits : deposits).length === 0 && (
              <p className="p-8 text-center text-xs text-slate-500">No deposits in this queue.</p>
            )}
          </div>
        </div>
      )}

      {/* BONUS & REFERRAL SETTINGS */}
      {subTab === 'bonus_settings' && (
        <form
          onSubmit={handleSaveBonusSettings}
          className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-5 shadow-sm"
        >
          <div className="flex items-center gap-2 text-[#061B45] font-black text-base">
            <Settings className="w-4 h-4 text-[#FF7900]" />
            <span>Registration Bonus, Affiliate Signup Commission & Store Access</span>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <span className="text-xs font-black text-[#061B45] block">Enable Registration Welcome Bonus</span>
                <span className="text-[11px] text-slate-500">
                  Awards Local Wallet bonus (converted per country) + USD Wallet equivalent once per verified user.
                </span>
              </div>
              <input
                type="checkbox"
                checked={bonusEnabled}
                onChange={(e) => setBonusEnabled(e.target.checked)}
                className="w-5 h-5 rounded text-[#FF7900]"
              />
            </label>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Base Bonus Amount (NGN) — ≈ ${bonusUsdPreview} USD equivalent
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={bonusNgn}
                onChange={(e) => setBonusNgn(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold tabular-nums bg-white"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <span className="text-xs font-black text-[#061B45] block">
                  Enable Affiliate Registration Commission
                </span>
                <span className="text-[11px] text-slate-500">
                  Awards withdrawable commission to referring affiliate when a new referred user verifies their email.
                </span>
              </div>
              <input
                type="checkbox"
                checked={regCommEnabled}
                onChange={(e) => setRegCommEnabled(e.target.checked)}
                className="w-5 h-5 rounded text-[#FF7900]"
              />
            </label>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Registration Commission Amount (NGN)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={regCommAmount}
                onChange={(e) => setRegCommAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold tabular-nums bg-white"
              />
            </div>
          </div>

          <label className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <span className="text-xs font-black text-[#061B45] block">
                Require Account Registration & Verification to Access Store
              </span>
              <span className="text-[11px] text-slate-500">
                When enabled, visitors must register and verify their email before browsing or buying.
              </span>
            </div>
            <input
              type="checkbox"
              checked={requireAuthForStore}
              onChange={(e) => setRequireAuthForStore(e.target.checked)}
              className="w-5 h-5 rounded text-[#FF7900]"
            />
          </label>

          <button
            type="submit"
            disabled={savingSettings}
            className="btn-zeek-orange px-6 py-3 rounded-xl text-xs font-extrabold uppercase tracking-wider disabled:opacity-50"
          >
            {savingSettings ? 'Saving Settings...' : 'Save Bonus & Referral Settings'}
          </button>
        </form>
      )}

      {/* REJECT DEPOSIT MODAL */}
      {rejectTarget && (
        <div className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleRejectSubmit}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-black text-[#061B45]">Reject Deposit ({rejectTarget.id})</h3>
            <p className="text-xs text-slate-600">
              Provide a clear reason why this {formatCurrencyAmount(rejectTarget.amount, rejectTarget.currency)} deposit is rejected:
            </p>
            <textarea
              required
              rows={3}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="e.g. Transaction hash not found on TRON explorer."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(reviewingId)}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold disabled:opacity-50"
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}

      {/* INSPECT INDIVIDUAL CUSTOMER DASHBOARD MODAL */}
      {(inspectLoading || inspectData) && (
        <div className="fixed inset-0 z-[90] bg-black/70 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-4 my-6 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-black text-[#061B45]">
                  {inspectData ? `${inspectData.user.fullName} — Customer Dashboard` : 'Loading Dashboard...'}
                </h3>
                {inspectData && (
                  <p className="text-xs text-slate-500 font-mono">{inspectData.user.email}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setInspectData(null);
                  setInspectLoading(false);
                }}
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            {inspectLoading || !inspectData ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-5 h-5 animate-spin text-[#FF7900]" />
                <span>Loading customer wallets, deposits, and orders...</span>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Local Wallet</span>
                    <span className="text-lg font-black text-[#061B45] tabular-nums">
                      {formatCurrencyAmount(inspectData.wallet.localWalletBalance, inspectData.wallet.localCurrency)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="text-[10px] font-bold uppercase text-emerald-700 block">USD Wallet</span>
                    <span className="text-lg font-black text-emerald-800 tabular-nums">
                      ${inspectData.wallet.usdWalletBalance.toFixed(2)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Orders / Deposits</span>
                    <span className="text-lg font-black text-[#FF7900] tabular-nums">
                      {inspectData.orders.length} / {inspectData.deposits.length}
                    </span>
                  </div>
                </div>

                <div>
                  <h4 className="font-black text-[#061B45] mb-2">Recent Wallet Transactions</h4>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-44 overflow-y-auto">
                    {inspectData.transactions.map((tx) => (
                      <div key={tx.id} className="px-3 py-2 flex justify-between gap-2">
                        <span>{tx.description}</span>
                        <span className={`font-bold tabular-nums ${tx.amount >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                          {tx.amount >= 0 ? '+' : ''}
                          {formatCurrencyAmount(tx.amount, tx.currency)}
                        </span>
                      </div>
                    ))}
                    {inspectData.transactions.length === 0 && (
                      <p className="p-3 text-slate-400">No wallet transactions.</p>
                    )}
                  </div>
                </div>

                <div>
                  <h4 className="font-black text-[#061B45] mb-2">Purchase History</h4>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-44 overflow-y-auto">
                    {inspectData.orders.map((ord) => (
                      <div key={ord.id} className="px-3 py-2 flex justify-between gap-2">
                        <span className="font-mono font-bold">{ord.id} ({ord.paymentMethod})</span>
                        <span className="font-bold tabular-nums">₦{ord.totalAmount.toLocaleString('en-NG')}</span>
                      </div>
                    ))}
                    {inspectData.orders.length === 0 && (
                      <p className="p-3 text-slate-400">No orders placed.</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
