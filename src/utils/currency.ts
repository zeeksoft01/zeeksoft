export interface CountryCurrencyConfig {
  countryCode: string;
  countryName: string;
  currency: string;
  symbol: string;
  paystackSupported: boolean;
  perUsdFallback: number;
}

export const PAYSTACK_SUPPORTED_CURRENCIES = ['NGN', 'GHS', 'ZAR', 'KES', 'XOF'] as const;

export const COUNTRY_CURRENCIES: CountryCurrencyConfig[] = [
  { countryCode: 'NG', countryName: 'Nigeria', currency: 'NGN', symbol: '₦', paystackSupported: true, perUsdFallback: 1550 },
  { countryCode: 'GH', countryName: 'Ghana', currency: 'GHS', symbol: 'GH₵', paystackSupported: true, perUsdFallback: 15.5 },
  { countryCode: 'ZA', countryName: 'South Africa', currency: 'ZAR', symbol: 'R', paystackSupported: true, perUsdFallback: 18.5 },
  { countryCode: 'KE', countryName: 'Kenya', currency: 'KES', symbol: 'KSh', paystackSupported: true, perUsdFallback: 130 },
  { countryCode: 'CI', countryName: 'Côte d’Ivoire (XOF)', currency: 'XOF', symbol: 'CFA', paystackSupported: true, perUsdFallback: 605 },
  { countryCode: 'SN', countryName: 'Senegal (XOF)', currency: 'XOF', symbol: 'CFA', paystackSupported: true, perUsdFallback: 605 },
  { countryCode: 'US', countryName: 'United States', currency: 'USD', symbol: '$', paystackSupported: false, perUsdFallback: 1 },
  { countryCode: 'GB', countryName: 'United Kingdom', currency: 'GBP', symbol: '£', paystackSupported: false, perUsdFallback: 0.79 },
  { countryCode: 'EU', countryName: 'Europe (Eurozone)', currency: 'EUR', symbol: '€', paystackSupported: false, perUsdFallback: 0.92 },
  { countryCode: 'CA', countryName: 'Canada', currency: 'CAD', symbol: 'CA$', paystackSupported: false, perUsdFallback: 1.38 },
  { countryCode: 'IN', countryName: 'India', currency: 'INR', symbol: '₹', paystackSupported: false, perUsdFallback: 84 },
  { countryCode: 'OTHER', countryName: 'Other Country (USD)', currency: 'USD', symbol: '$', paystackSupported: false, perUsdFallback: 1 },
];

export const getCountryConfig = (countryCode?: string): CountryCurrencyConfig => {
  const code = String(countryCode || 'NG').trim().toUpperCase();
  return COUNTRY_CURRENCIES.find((c) => c.countryCode === code) || COUNTRY_CURRENCIES[0];
};

export const getCurrencyConfig = (currency?: string): CountryCurrencyConfig => {
  const cur = String(currency || 'NGN').trim().toUpperCase();
  return COUNTRY_CURRENCIES.find((c) => c.currency === cur) || COUNTRY_CURRENCIES[0];
};

export const isPaystackSupportedCurrency = (currency?: string): boolean => {
  const cur = String(currency || '').trim().toUpperCase();
  return (PAYSTACK_SUPPORTED_CURRENCIES as readonly string[]).includes(cur);
};

export const roundMoney = (amount: number): number =>
  Math.round((Number(amount) + Number.EPSILON) * 100) / 100;

export const getCurrencyPerUsdRate = (currency: string, usdNgnRate: number): number => {
  const cur = currency.trim().toUpperCase();
  const safeUsdNgn = usdNgnRate > 0 ? usdNgnRate : 1550;
  if (cur === 'NGN') return safeUsdNgn;
  if (cur === 'USD') return 1;
  return getCurrencyConfig(cur).perUsdFallback;
};

export const convertFromNgn = (amountNgn: number, targetCurrency: string, usdNgnRate: number): number => {
  const cur = targetCurrency.trim().toUpperCase();
  const safeUsdNgn = usdNgnRate > 0 ? usdNgnRate : 1550;
  if (cur === 'NGN') return roundMoney(amountNgn);
  const amountUsd = amountNgn / safeUsdNgn;
  if (cur === 'USD') return roundMoney(amountUsd);
  return roundMoney(amountUsd * getCurrencyPerUsdRate(cur, safeUsdNgn));
};

export const formatCurrencyAmount = (amount: number, currency?: string): string => {
  const cfg = getCurrencyConfig(currency);
  const decimals = cfg.currency === 'NGN' || cfg.currency === 'XOF' ? (Number.isInteger(roundMoney(amount)) ? 0 : 2) : 2;
  return `${cfg.symbol}${Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
};
