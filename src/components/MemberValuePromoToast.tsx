import React, { useEffect, useState } from 'react';
import { Gift, X, UserPlus, CheckCircle2 } from 'lucide-react';
import { SiteSettings } from '../types';

interface MemberValuePromoToastProps {
  settings: SiteSettings;
  isAuthenticated: boolean;
  suppressed?: boolean;
  onCreateAccount: () => void;
}

const DISMISS_KEY = 'zeek_member_promo_dismissed_v1';

export const MemberValuePromoToast: React.FC<MemberValuePromoToastProps> = ({
  settings,
  isAuthenticated,
  suppressed = false,
  onCreateAccount,
}) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isAuthenticated || suppressed) {
      setVisible(false);
      return;
    }

    try {
      if (sessionStorage.getItem(DISMISS_KEY)) return;
    } catch {}

    const timer = window.setTimeout(() => {
      setVisible(true);
    }, 9000);

    return () => window.clearTimeout(timer);
  }, [isAuthenticated, suppressed]);

  const dismiss = () => {
    setVisible(false);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {}
  };

  if (!visible || isAuthenticated || suppressed) return null;

  const bonusEnabled = settings.registrationBonusEnabled !== false;
  const bonusAmount = Math.max(0, Number(settings.registrationBonusLocalNgn ?? 500));

  return (
    <div
      className="fixed bottom-20 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-24 sm:w-[340px] z-40 animate-in slide-in-from-bottom-4 fade-in duration-300"
      role="status"
      aria-live="polite"
    >
      <div className="bg-[#061B45] text-white rounded-2xl border border-[#FF7900]/40 shadow-2xl p-4 space-y-3 relative">
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss welcome offer"
          className="absolute top-3 right-3 p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-start gap-3 pr-6">
          <div className="w-10 h-10 rounded-xl bg-[#FF7900]/20 text-[#FF9200] flex items-center justify-center shrink-0">
            <Gift className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#FF9200]">
              Optional Member Perk
            </p>
            <h4 className="text-sm font-black leading-snug">
              {bonusEnabled && bonusAmount > 0
                ? `Unlock a ₦${bonusAmount.toLocaleString('en-NG')} Free Welcome Bonus`
                : 'Get More With a Free Account'}
            </h4>
          </div>
        </div>

        <ul className="space-y-1 text-[11px] text-slate-200 pl-1">
          <li className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Shop as a guest anytime — or save every order &amp; download</span>
          </li>
          <li className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Faster 1-click checkout with Local &amp; USD wallets</span>
          </li>
          <li className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Exclusive flash offers &amp; affiliate referral earnings</span>
          </li>
        </ul>

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => {
              dismiss();
              onCreateAccount();
            }}
            className="btn-zeek-orange flex-1 py-2 px-3 rounded-xl text-[11px] font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{bonusEnabled && bonusAmount > 0 ? 'Claim Free Bonus' : 'Create Free Account'}</span>
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="px-3 py-2 rounded-xl text-[11px] font-bold text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
};
