import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Wallet,
  DollarSign,
  PlusCircle,
  History,
  ShoppingBag,
  Download,
  ExternalLink,
  User as UserIcon,
  TrendingUp,
  Copy,
  Check,
  Loader2,
  ShieldCheck,
  LogOut,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  XCircle,
  Upload,
  RefreshCw,
} from 'lucide-react';
import { Affiliate, CustomerDashboardData, SystemUser } from '../types';
import { api } from '../api/client';
import { COUNTRY_CURRENCIES, formatCurrencyAmount } from '../utils/currency';
import { WebsiteLinkPreview } from './WebsiteLinkPreview';

interface CustomerDashboardViewProps {
  isOpen: boolean;
  authToken: string;
  authUser: SystemUser;
  onAuthUpdated: (payload: { token: string; user: SystemUser; affiliate?: Affiliate | null }) => void;
  onOpenAffiliatePortal: () => void;
  onOpenAdminDashboard?: () => void;
  onLogout: () => void;
  onClose: () => void;
  initialTab?: DashboardTab;
}

type DashboardTab = 'overview' | 'transactions' | 'deposits' | 'orders' | 'profile' | 'affiliate';

export const CustomerDashboardView: React.FC<CustomerDashboardViewProps> = ({
  isOpen,
  authToken,
  authUser,
  onAuthUpdated,
  onOpenAffiliatePortal,
  onOpenAdminDashboard,
  onLogout,
  onClose,
  initialTab = 'overview',
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [data, setData] = useState<CustomerDashboardData | null>(null);

  // Local Wallet (Paystack) funding modal state
  const [showLocalFundModal, setShowLocalFundModal] = useState(false);
  const [localFundAmount, setLocalFundAmount] = useState('');
  const [isInitializingLocal, setIsInitializingLocal] = useState(false);

  // USD Wallet (USDT) funding modal state
  const [showUsdtFundModal, setShowUsdtFundModal] = useState(false);
  const [selectedNetwork, setSelectedNetwork] = useState('');
  const [usdtAmount, setUsdtAmount] = useState('');
  const [txHash, setTxHash] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [proofImageBase64, setProofImageBase64] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const [isSubmittingUsdt, setIsSubmittingUsdt] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  // Profile state
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileCountry, setProfileCountry] = useState('NG');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Become Affiliate state (no re-registration or re-verification)
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [isActivatingAff, setIsActivatingAff] = useState(false);

  const pendingIdsRef = useRef<Set<string>>(new Set());

  const loadDashboard = async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await api.getCustomerDashboard(authToken);

      // Detect any pending deposit that was just approved by Admin (no manual refresh required)
      const prevPending = pendingIdsRef.current;
      const newlyApproved = (res.deposits || []).filter(
        (d) => prevPending.has(d.id) && d.status === 'approved'
      );
      pendingIdsRef.current = new Set(
        (res.deposits || []).filter((d) => d.status === 'pending').map((d) => d.id)
      );

      if (newlyApproved.length > 0) {
        const latest = newlyApproved[0];
        const amtLabel =
          latest.walletType === 'usd'
            ? `$${Number(latest.usdAmount || latest.amount || 0).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}`
            : formatCurrencyAmount(latest.amount, latest.currency || res.wallet.localCurrency);
        setNotice(
          `Your ${latest.walletType === 'usd' ? 'USD' : 'Local'} wallet deposit of ${amtLabel} has been confirmed and credited! Returning you to your wallet overview.`
        );
        setActiveTab('overview');
      }

      setData(res);
      if (!silent) {
        setProfileName(res.user.fullName || res.user.name || '');
        setProfilePhone(res.user.phone || '');
        setProfileCountry(res.user.countryCode || 'NG');
      }
      if (!selectedNetwork && res.settings.usdtNetworks?.length) {
        setSelectedNetwork(res.settings.usdtNetworks[0].network);
      }
      onAuthUpdated({ token: authToken, user: res.user, affiliate: res.affiliate });
    } catch (err: unknown) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load your dashboard.');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (isOpen && authToken) {
      setActiveTab(initialTab);
      setNotice('');
      loadDashboard();
    }
  }, [isOpen, authToken, initialTab]);

  // Silent auto-refresh on window focus & every 15s while a deposit is pending
  useEffect(() => {
    if (!isOpen || !authToken) return;
    const handleFocus = () => {
      loadDashboard(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadDashboard(true);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    const hasPending = Boolean(data?.deposits?.some((d) => d.status === 'pending'));
    const interval = hasPending
      ? window.setInterval(() => {
          loadDashboard(true);
        }, 15000)
      : undefined;

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (interval) window.clearInterval(interval);
    };
  }, [isOpen, authToken, data?.deposits]);

  if (!isOpen) return null;

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const handleProofFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Payment proof screenshot must be under 5MB.');
      return;
    }
    setProofFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setProofImageBase64(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleLocalFundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const amt = Number(localFundAmount);
    if (!amt || amt <= 0) {
      setError('Please enter a valid deposit amount.');
      return;
    }
    setIsInitializingLocal(true);
    try {
      const callbackUrl = `${window.location.origin}/?wallet_return=1&type=local_wallet`;
      const res = await api.initializeLocalWalletFunding(authToken, amt, callbackUrl);
      if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
      } else {
        setError('Could not launch Paystack checkout.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to initialize Paystack funding.');
    } finally {
      setIsInitializingLocal(false);
    }
  };

  const handleUsdtSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const amt = Number(usdtAmount);
    if (!amt || amt < 1) {
      setError('Minimum USDT deposit is $1.');
      return;
    }
    if (!txHash.trim() || txHash.trim().length < 10) {
      setError('Please enter a valid USDT transaction hash.');
      return;
    }
    setIsSubmittingUsdt(true);
    try {
      const res = await api.submitUsdtWalletDeposit(authToken, {
        usdAmount: amt,
        network: selectedNetwork,
        transactionHash: txHash.trim(),
        proofImageBase64: proofImageBase64 || undefined,
        proofNote: proofNote.trim() || undefined,
      });
      setNotice(
        res.message ||
          'USDT deposit proof submitted! It will remain pending until an administrator verifies and approves it.'
      );
      setShowUsdtFundModal(false);
      setUsdtAmount('');
      setTxHash('');
      setProofNote('');
      setProofImageBase64('');
      setProofFileName('');
      await loadDashboard();
      setActiveTab('deposits');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to submit USDT deposit.');
    } finally {
      setIsSubmittingUsdt(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setIsSavingProfile(true);
    try {
      const res = await api.updateCustomerProfile(authToken, {
        fullName: profileName.trim(),
        phone: profilePhone.trim(),
        countryCode: profileCountry,
      });
      onAuthUpdated({ token: authToken, user: res.user });
      setNotice('Profile settings updated successfully.');
      await loadDashboard();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleBecomeAffiliate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setIsActivatingAff(true);
    try {
      const res = await api.becomeAffiliate(authToken, {
        phone: profilePhone.trim() || authUser.phone || '',
        bankName: bankName.trim(),
        accountNumber: accountNumber.trim(),
        accountName: accountName.trim(),
      });
      onAuthUpdated({ token: res.token, user: res.user, affiliate: res.affiliate });
      setNotice('Affiliate partner account activated! You can now earn referral commissions.');
      await loadDashboard();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to activate affiliate account.');
    } finally {
      setIsActivatingAff(false);
    }
  };

  const statusBadge = (status: string) => {
    const s = status.toLowerCase();
    if (s === 'completed' || s === 'approved' || s === 'paid' || s === 'delivered' || s === 'activation completed') {
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
    }
    if (s === 'pending' || s === 'awaiting_verification' || s === 'payment confirmed' || s === 'processing') {
      return 'bg-amber-50 text-amber-800 border border-amber-200';
    }
    return 'bg-red-50 text-red-700 border border-red-200';
  };

  const selectedNetObj = data?.settings.usdtNetworks?.find((n) => n.network === selectedNetwork);
  const isAffiliate = data?.user?.role === 'affiliate' || authUser.role === 'affiliate';

  return (
    <div className="fixed inset-0 z-[72] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-slate-50 rounded-3xl max-w-5xl w-full shadow-2xl border border-slate-200 overflow-hidden my-4 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-[#061B45] text-white px-5 sm:px-7 py-5 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#FF9200]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Customer Dashboard</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black truncate mt-0.5">
              {data?.user?.fullName || authUser.fullName || authUser.email}
            </h2>
            <p className="text-xs text-slate-300 truncate">{authUser.email}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadDashboard()}
              title="Refresh Dashboard"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {authUser.role === 'admin' && onOpenAdminDashboard && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdminDashboard();
                }}
                className="px-3 py-2 rounded-xl bg-[#FF7900] hover:bg-[#e66d00] text-white text-xs font-bold whitespace-nowrap"
              >
                Admin Panel
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center gap-1 overflow-x-auto shrink-0">
          {(
            [
              { id: 'overview', label: 'Wallets & Overview', icon: Wallet },
              { id: 'transactions', label: 'Wallet History', icon: History },
              { id: 'deposits', label: 'Deposits', icon: PlusCircle },
              { id: 'orders', label: 'Orders & Downloads', icon: ShoppingBag },
              { id: 'profile', label: 'Profile Settings', icon: UserIcon },
              { id: 'affiliate', label: isAffiliate ? 'Affiliate Portal' : 'Become an Affiliate', icon: TrendingUp },
            ] as Array<{ id: DashboardTab; label: string; icon: React.ComponentType<{ className?: string }> }>
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3.5 py-3.5 text-xs font-bold flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === t.id
                    ? 'border-[#FF7900] text-[#061B45]'
                    : 'border-transparent text-slate-500 hover:text-[#061B45]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${activeTab === t.id ? 'text-[#FF7900]' : ''}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start justify-between gap-2">
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} className="shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
              <span className="flex-1 min-w-[200px]">{notice}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold uppercase tracking-wide"
                >
                  Back to Store
                </button>
                <button type="button" onClick={() => setNotice('')} className="shrink-0 p-0.5">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {loading && !data ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 text-sm">
              <Loader2 className="w-6 h-6 animate-spin text-[#FF7900]" />
              <span>Loading your wallets and order history...</span>
            </div>
          ) : data ? (
            <>
              {/* OVERVIEW & DUAL WALLETS */}
              {activeTab === 'overview' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Local Shopping Wallet */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Local Shopping Wallet ({data.wallet.localCurrency})
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                            {data.wallet.countryName}
                          </span>
                        </div>
                        <p className="text-3xl font-black text-[#061B45] tabular-nums mt-2">
                          {formatCurrencyAmount(data.wallet.localWalletBalance, data.wallet.localCurrency)}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          For instant product purchases only (non-withdrawable).
                        </p>
                      </div>
                      {data.wallet.paystackSupported ? (
                        <button
                          type="button"
                          onClick={() => {
                            setError('');
                            setShowLocalFundModal(true);
                          }}
                          className="w-full py-2.5 px-4 rounded-xl bg-[#061B45] hover:bg-[#0c2a63] text-white text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                        >
                          <PlusCircle className="w-4 h-4 text-[#FF9200]" />
                          <span>Fund Local Wallet (Paystack)</span>
                        </button>
                      ) : (
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                          Paystack funding is not enabled for {data.wallet.localCurrency}. Please fund your USD Wallet with USDT below.
                        </div>
                      )}
                    </div>

                    {/* USD Shopping Wallet */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            USD Shopping Wallet (USDT)
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                            TRC20 / BEP20
                          </span>
                        </div>
                        <p className="text-3xl font-black text-emerald-700 tabular-nums mt-2">
                          ${data.wallet.usdWalletBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          1 USD ≈ ₦{data.wallet.usdNgnRate.toLocaleString('en-NG')} • Non-withdrawable shopping balance.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setShowUsdtFundModal(true);
                        }}
                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                      >
                        <DollarSign className="w-4 h-4" />
                        <span>Fund USD Wallet (USDT)</span>
                      </button>
                    </div>
                  </div>

                  {/* Quick Stats */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-white rounded-2xl border border-slate-200 p-4">
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Orders</span>
                      <span className="text-xl font-black text-[#061B45] tabular-nums">{data.orders.length}</span>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200 p-4">
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Deliveries Ready</span>
                      <span className="text-xl font-black text-emerald-700 tabular-nums">
                        {data.deliveries.filter((d) => d.paymentStatus === 'paid').length}
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200 p-4">
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Pending Deposits</span>
                      <span className="text-xl font-black text-amber-600 tabular-nums">
                        {data.deposits.filter((d) => d.status === 'pending').length}
                      </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200 p-4">
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">Account Status</span>
                      <span className="text-sm font-black text-emerald-700 uppercase mt-1 inline-block">
                        {data.user.isVerified ? 'Verified' : 'Pending'}
                      </span>
                    </div>
                  </div>

                  {/* Affiliate Separation Callout */}
                  {isAffiliate && data.affiliate ? (
                    <div className="bg-[#061B45] text-white rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#FF9200]">
                          Separate Withdrawable Affiliate Balance
                        </p>
                        <p className="text-2xl font-black tabular-nums mt-0.5">
                          ₦{data.affiliate.availableBalance.toLocaleString('en-NG')}
                        </p>
                        <p className="text-xs text-slate-300 mt-0.5">
                          Code: <span className="font-mono font-bold text-white">{data.affiliate.referralCode}</span> • Shopping wallets are separate and non-withdrawable.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAffiliatePortal();
                        }}
                        className="btn-zeek-orange px-4 py-2.5 rounded-xl text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5"
                      >
                        <span>Open Affiliate Dashboard</span>
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="bg-orange-50 border border-orange-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h4 className="text-sm font-black text-[#061B45]">Earn Cash Commissions as an Affiliate</h4>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Activate your affiliate partner profile with one step — no re-registration or email verification required.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('affiliate')}
                        className="btn-zeek-orange px-4 py-2.5 rounded-xl text-xs font-extrabold uppercase tracking-wider"
                      >
                        Become an Affiliate
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* WALLET TRANSACTIONS */}
              {activeTab === 'transactions' && (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-sm font-black text-[#061B45]">Wallet Transaction History</h3>
                    <span className="text-xs font-bold text-slate-500 tabular-nums">
                      {data.transactions.length} entries
                    </span>
                  </div>
                  {data.transactions.length === 0 ? (
                    <p className="p-8 text-center text-xs text-slate-500">No wallet transactions recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold">
                          <tr>
                            <th className="px-4 py-3">Date</th>
                            <th className="px-4 py-3">Wallet</th>
                            <th className="px-4 py-3">Description</th>
                            <th className="px-4 py-3 text-right">Amount</th>
                            <th className="px-4 py-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.transactions.map((tx) => (
                            <tr key={tx.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3 text-slate-500 whitespace-nowrap tabular-nums">
                                {new Date(tx.createdAt).toLocaleString()}
                              </td>
                              <td className="px-4 py-3 font-bold uppercase text-[#061B45] whitespace-nowrap">
                                {tx.walletType === 'usd' ? 'USD' : tx.currency}
                              </td>
                              <td className="px-4 py-3 text-slate-700">
                                <div className="font-semibold">{tx.description}</div>
                                {tx.reference && (
                                  <div className="text-[10px] font-mono text-slate-400 truncate max-w-[260px]">
                                    Ref: {tx.reference}
                                  </div>
                                )}
                              </td>
                              <td
                                className={`px-4 py-3 text-right font-black whitespace-nowrap tabular-nums ${
                                  tx.amount >= 0 ? 'text-emerald-700' : 'text-red-600'
                                }`}
                              >
                                {tx.amount >= 0 ? '+' : ''}
                                {formatCurrencyAmount(tx.amount, tx.currency)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${statusBadge(tx.status)}`}>
                                  {tx.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* DEPOSITS */}
              {activeTab === 'deposits' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2 justify-end">
                    {data.wallet.paystackSupported && (
                      <button
                        type="button"
                        onClick={() => setShowLocalFundModal(true)}
                        className="px-3.5 py-2 rounded-xl bg-[#061B45] text-white text-xs font-bold flex items-center gap-1.5"
                      >
                        <PlusCircle className="w-3.5 h-3.5 text-[#FF9200]" />
                        <span>Fund Local ({data.wallet.localCurrency})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowUsdtFundModal(true)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>Submit USDT Deposit</span>
                    </button>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h3 className="text-sm font-black text-[#061B45]">Deposit History (Paystack & USDT)</h3>
                    </div>
                    {data.deposits.length === 0 ? (
                      <p className="p-8 text-center text-xs text-slate-500">No deposits submitted yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {data.deposits.map((dep) => (
                          <div key={dep.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-black text-[#061B45] uppercase">
                                  {dep.method === 'usdt' ? `USDT (${dep.network})` : 'Paystack Local Wallet'}
                                </span>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${statusBadge(dep.status)}`}>
                                  {dep.status}
                                </span>
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 truncate max-w-md">
                                Ref/Hash: {dep.transactionHash || dep.reference || dep.id}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                {new Date(dep.createdAt).toLocaleString()}
                              </p>
                              {dep.rejectionReason && (
                                <p className="text-[11px] text-red-600 font-semibold">
                                  Reason: {dep.rejectionReason}
                                </p>
                              )}
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-base font-black text-[#061B45] tabular-nums">
                                {formatCurrencyAmount(dep.amount, dep.currency)}
                              </p>
                              {dep.status === 'pending' && dep.method === 'usdt' && (
                                <span className="text-[10px] font-semibold text-amber-700 inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" /> Awaiting Admin Review
                                </span>
                              )}
                              {dep.status === 'approved' && (
                                <span className="text-[10px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" /> Credited
                                </span>
                              )}
                              {dep.status === 'rejected' && (
                                <span className="text-[10px] font-semibold text-red-600 inline-flex items-center gap-1">
                                  <XCircle className="w-3 h-3" /> Rejected
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ORDERS & DOWNLOADS */}
              {activeTab === 'orders' && (
                <div className="space-y-4">
                  <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h3 className="text-sm font-black text-[#061B45]">Your Orders & Purchased Products</h3>
                    </div>
                    {data.orders.length === 0 ? (
                      <p className="p-8 text-center text-xs text-slate-500">You have not placed any orders yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {data.orders.map((ord) => {
                          const ordDeliveries = data.deliveries.filter((d) => d.orderId === ord.id);
                          return (
                            <div key={ord.id} className="p-4 sm:p-5 space-y-3">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-mono text-xs font-black text-[#061B45]">{ord.id}</span>
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${statusBadge(ord.paymentStatus)}`}>
                                      {ord.paymentStatus.replace('_', ' ')}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                                      {ord.fulfillmentStatus}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 mt-1">
                                    {ord.paymentMethod} • {new Date(ord.createdAt).toLocaleString()}
                                  </p>
                                </div>
                                <div className="text-right">
                                  <p className="text-sm font-black text-[#061B45] tabular-nums">
                                    ₦{ord.totalAmount.toLocaleString('en-NG')}
                                  </p>
                                  {ord.walletAmountCharged && ord.walletCurrency && ord.walletCurrency !== 'NGN' && (
                                    <p className="text-[10px] text-slate-500 tabular-nums">
                                      Paid {formatCurrencyAmount(ord.walletAmountCharged, ord.walletCurrency)}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <ul className="text-xs text-slate-700 space-y-1 bg-slate-50 rounded-xl p-3 border border-slate-100">
                                {ord.items.map((item, idx) => (
                                  <li key={idx} className="flex justify-between gap-2">
                                    <span className="font-semibold">
                                      {item.productName} ({item.duration}) × {item.quantity}
                                    </span>
                                    <span className="tabular-nums font-bold">
                                      ₦{(item.price * item.quantity).toLocaleString('en-NG')}
                                    </span>
                                  </li>
                                ))}
                              </ul>

                              {ord.activationCredentials && (
                                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                                  <span className="font-bold text-emerald-800 block mb-1">
                                    Activation / Delivery Details:
                                  </span>
                                  <pre className="whitespace-pre-wrap font-mono text-[11px] text-emerald-900">
                                    {ord.activationCredentials}
                                  </pre>
                                </div>
                              )}

                              {ord.paymentStatus === 'paid' && ordDeliveries.length > 0 && (
                                <div className="space-y-2.5">
                                  <div className="flex flex-wrap gap-2">
                                    {ordDeliveries.map((del) => {
                                      const isDownload = del.destinationType === 'digital_download';
                                      const href = isDownload
                                        ? `/api/delivery/download/${encodeURIComponent(del.downloadToken)}`
                                        : `/api/delivery/redirect/${encodeURIComponent(del.downloadToken)}`;
                                      return (
                                        <a
                                          key={del.id}
                                          href={href}
                                          download={isDownload ? del.digitalFileName || true : undefined}
                                          target={!isDownload ? '_blank' : undefined}
                                          rel={!isDownload ? 'noopener noreferrer' : undefined}
                                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#061B45] hover:bg-[#0c2a63] text-white text-xs font-bold transition-colors"
                                        >
                                          {isDownload ? (
                                            <Download className="w-3.5 h-3.5 text-[#FF9200]" />
                                          ) : (
                                            <ExternalLink className="w-3.5 h-3.5 text-[#FF9200]" />
                                          )}
                                          <span>
                                            {isDownload
                                              ? `Download ${del.productName}`
                                              : del.destinationType === 'custom_url'
                                              ? 'Access Product'
                                              : `Access ${del.productName}`}
                                          </span>
                                        </a>
                                      );
                                    })}
                                  </div>
                                  {ordDeliveries
                                    .filter((d) => d.destinationType === 'custom_url' && d.destinationUrl)
                                    .map((d) => (
                                      <WebsiteLinkPreview
                                        key={`preview-${d.id}`}
                                        url={d.destinationUrl}
                                        compact
                                      />
                                    ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* PROFILE SETTINGS */}
              {activeTab === 'profile' && (
                <form
                  onSubmit={handleSaveProfile}
                  className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 max-w-xl space-y-4"
                >
                  <h3 className="text-sm font-black text-[#061B45]">Profile Settings</h3>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Email Address</label>
                    <input
                      type="email"
                      disabled
                      value={data.user.email}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-500 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">WhatsApp / Phone</label>
                    <input
                      type="text"
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      placeholder="+234..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Country & Local Wallet Currency
                    </label>
                    <select
                      value={profileCountry}
                      onChange={(e) => setProfileCountry(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                    >
                      {COUNTRY_CURRENCIES.map((c) => (
                        <option key={c.countryCode} value={c.countryCode}>
                          {c.countryName} ({c.currency} {c.paystackSupported ? '• Paystack Supported' : '• USD/USDT'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="btn-zeek-orange px-5 py-2.5 rounded-xl text-xs font-extrabold uppercase tracking-wider disabled:opacity-50"
                  >
                    {isSavingProfile ? 'Saving...' : 'Save Profile Changes'}
                  </button>
                </form>
              )}

              {/* BECOME AN AFFILIATE / AFFILIATE PORTAL */}
              {activeTab === 'affiliate' && (
                isAffiliate && data.affiliate ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-black text-[#061B45]">Your Affiliate Partner Account is Active</h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Referral Code: <span className="font-mono font-bold text-[#061B45]">{data.affiliate.referralCode}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAffiliatePortal();
                        }}
                        className="btn-zeek-orange px-4 py-2.5 rounded-xl text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5"
                      >
                        <span>Open Full Affiliate Dashboard</span>
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">Withdrawable Balance</span>
                        <span className="text-lg font-black text-emerald-700 tabular-nums">
                          ₦{data.affiliate.availableBalance.toLocaleString('en-NG')}
                        </span>
                      </div>
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Earned</span>
                        <span className="text-lg font-black text-[#061B45] tabular-nums">
                          ₦{data.affiliate.totalEarned.toLocaleString('en-NG')}
                        </span>
                      </div>
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">Referred Sales</span>
                        <span className="text-lg font-black text-[#FF7900] tabular-nums">
                          {data.affiliate.totalReferredSalesCount}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <form
                    onSubmit={handleBecomeAffiliate}
                    className="bg-white rounded-2xl border border-slate-200 p-6 max-w-xl space-y-4"
                  >
                    <div>
                      <h3 className="text-base font-black text-[#061B45]">Become an Affiliate Partner</h3>
                      <p className="text-xs text-slate-600 mt-1">
                        Your email is already verified! Just add your payout bank details below to unlock your referral link and earn commissions on both verified signups and product sales.
                      </p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Bank Name *</label>
                      <input
                        type="text"
                        required
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="e.g. GTBank, Access Bank, OPay"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Account Number *</label>
                      <input
                        type="text"
                        required
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                        placeholder="10-digit account number"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Account Holder Name *</label>
                      <input
                        type="text"
                        required
                        value={accountName}
                        onChange={(e) => setAccountName(e.target.value)}
                        placeholder="Name matching your bank account"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isActivatingAff}
                      className="btn-zeek-orange w-full py-3 rounded-xl text-xs font-extrabold uppercase tracking-wider disabled:opacity-50"
                    >
                      {isActivatingAff ? 'Activating Affiliate Account...' : 'Activate Affiliate Partner Account'}
                    </button>
                  </form>
                )
              )}
            </>
          ) : null}
        </div>
      </div>

      {/* LOCAL WALLET PAYSTACK MODAL */}
      {showLocalFundModal && data && (
        <div className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleLocalFundSubmit}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#061B45]">
                Fund Local Wallet ({data.wallet.localCurrency})
              </h3>
              <button type="button" onClick={() => setShowLocalFundModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Instant automated verification via Paystack. Funds are credited automatically to your {data.wallet.localCurrency} shopping wallet.
            </p>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Amount ({data.wallet.localCurrency})
              </label>
              <input
                type="number"
                required
                min={data.wallet.localCurrency === 'NGN' ? 100 : data.wallet.localCurrency === 'XOF' ? 500 : 1}
                step="any"
                value={localFundAmount}
                onChange={(e) => setLocalFundAmount(e.target.value)}
                placeholder={data.wallet.localCurrency === 'NGN' ? 'e.g. 5000' : 'e.g. 50'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={isInitializingLocal}
              className="btn-zeek-orange w-full py-3 rounded-xl text-xs font-extrabold uppercase tracking-wider disabled:opacity-50"
            >
              {isInitializingLocal ? 'Redirecting to Paystack...' : 'Proceed to Paystack'}
            </button>
          </form>
        </div>
      )}

      {/* USD WALLET USDT MODAL */}
      {showUsdtFundModal && data && (
        <div className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleUsdtSubmit}
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 my-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#061B45]">Fund USD Wallet via USDT</h3>
              <button type="button" onClick={() => setShowUsdtFundModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Send USDT to one of the official addresses below, then submit your transaction hash and payment evidence. Deposits remain pending until admin verification.
            </p>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Network</label>
              <select
                value={selectedNetwork}
                onChange={(e) => setSelectedNetwork(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              >
                {data.settings.usdtNetworks.map((n) => (
                  <option key={n.network} value={n.network}>
                    {n.network}
                  </option>
                ))}
              </select>
            </div>

            {selectedNetObj && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <span className="text-[10px] font-bold uppercase text-slate-500">
                  Official {selectedNetObj.network} Wallet Address
                </span>
                <div className="flex items-center justify-between gap-2 bg-white p-2 rounded-lg border border-slate-200">
                  <span className="text-xs font-mono font-bold text-[#061B45] break-all">
                    {selectedNetObj.address}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('usdt', selectedNetObj.address)}
                    className="px-2.5 py-1 rounded bg-[#061B45] text-white text-[10px] font-bold shrink-0 flex items-center gap-1"
                  >
                    {copiedKey === 'usdt' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'usdt' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                {selectedNetObj.memo && (
                  <p className="text-[11px] text-amber-700 font-semibold">Memo / Tag: {selectedNetObj.memo}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Amount Sent (USD) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  step="0.01"
                  value={usdtAmount}
                  onChange={(e) => setUsdtAmount(e.target.value)}
                  placeholder="e.g. 25.00"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Payment Screenshot</label>
                <label className="w-full px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 text-xs text-slate-600 flex items-center gap-2 cursor-pointer hover:bg-slate-50 truncate">
                  <Upload className="w-3.5 h-3.5 text-[#FF7900] shrink-0" />
                  <span className="truncate">{proofFileName || 'Upload evidence'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={handleProofFileChange} />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Transaction Hash (TXID) *
              </label>
              <input
                type="text"
                required
                value={txHash}
                onChange={(e) => setTxHash(e.target.value)}
                placeholder="Paste your blockchain transaction hash"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Note (Optional)</label>
              <input
                type="text"
                value={proofNote}
                onChange={(e) => setProofNote(e.target.value)}
                placeholder="Sender wallet or exchange name"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmittingUsdt}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold uppercase tracking-wider disabled:opacity-50"
            >
              {isSubmittingUsdt ? 'Submitting Deposit Proof...' : 'Submit Deposit for Admin Approval'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
