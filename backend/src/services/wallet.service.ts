import crypto from 'crypto';
import mongoose from 'mongoose';
import { env } from '../config/env';
import { requireDatabaseConnection } from '../config/database';
import {
  Affiliate,
  AffiliateCommission,
  CustomerDashboardData,
  Order,
  OrderItem,
  PaymentTransaction,
  Product,
  ProductDeliveryRecord,
  WalletDeposit,
  WalletSummary,
  WalletTransaction,
  WalletType,
} from '../types';
import {
  AffiliateCommissionModel,
  AffiliateLedgerModel,
  AffiliateModel,
  OrderModel,
  PaymentTransactionModel,
  ProductDeliveryRecordModel,
  ProductModel,
  ReferralAttributionModel,
  UserModel,
  WalletDepositModel,
  WalletTransactionModel,
} from '../models';
import { ApiError } from '../utils/ApiError';
import {
  convertFromNgn,
  formatCurrencyAmount,
  getCountryConfig,
  getCurrencyConfig,
  getCurrencyPerUsdRate,
  isPaystackSupportedCurrency,
  roundMoney,
} from '../utils/currency';
import { cryptoRandomHex } from '../utils/security';
import { cmsService } from './cms.service';
import { auditService } from './audit.service';
import { uploadService } from './upload.service';
import { productService } from './product.service';
import { deliveryService } from './delivery.service';
import { affiliateService } from './affiliate.service';
import { emailContactService } from './emailContact.service';
import { emailService, getPublicAppUrl } from './email.service';
import { composeAffiliateDto, sanitizeUser } from './user.service';

interface PaystackInitResponse {
  status: boolean;
  message: string;
  data?: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

interface PaystackVerifyResponse {
  status: boolean;
  message: string;
  data?: {
    status: string;
    reference: string;
    amount: number;
    currency: string;
    channel: string;
    gateway_response?: string;
    paid_at: string;
    customer?: { email: string };
    metadata?: Record<string, unknown>;
  };
}

const stripId = <T extends { _id?: unknown }>(doc: T): Omit<T, '_id'> => {
  const { _id: _ignored, ...rest } = doc;
  return rest;
};

const isPaystackKeyConfigured = (): boolean => {
  const key = env.paystackSecretKey;
  return Boolean(
    key &&
      !key.includes('your_secret_key_here') &&
      (key.startsWith('sk_test_') || key.startsWith('sk_live_'))
  );
};

const isPaystackSimulationAllowed = (): boolean => {
  if (isPaystackKeyConfigured()) return false;
  if (env.isProduction || env.paystackMode === 'live') return false;
  return true;
};

const toObjectId = (id: string): mongoose.Types.ObjectId => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, 'Invalid user ID format.');
  }
  return new mongoose.Types.ObjectId(id);
};

const buildWalletSummary = (
  user: {
    countryCode?: string;
    localCurrency?: string;
    localWalletBalance?: number;
    usdWalletBalance?: number;
    registrationBonusClaimed?: boolean;
  },
  usdNgnRate: number,
  usdtNgnRate: number
): WalletSummary => {
  const countryCfg = getCountryConfig(user.countryCode || 'NG');
  const localCurrency = (user.localCurrency || countryCfg.currency || 'NGN').toUpperCase();
  const curCfg = getCurrencyConfig(localCurrency);
  const safeUsdNgn = usdNgnRate > 0 ? usdNgnRate : 1550;
  return {
    countryCode: countryCfg.countryCode,
    countryName: countryCfg.countryName,
    localCurrency,
    localSymbol: curCfg.symbol,
    localWalletBalance: roundMoney(user.localWalletBalance || 0),
    usdWalletBalance: roundMoney(user.usdWalletBalance || 0),
    paystackSupported: isPaystackSupportedCurrency(localCurrency),
    usdNgnRate: safeUsdNgn,
    usdtNgnRate: usdtNgnRate > 0 ? usdtNgnRate : safeUsdNgn,
    localPerUsdRate: getCurrencyPerUsdRate(localCurrency, safeUsdNgn),
    registrationBonusClaimed: Boolean(user.registrationBonusClaimed),
  };
};

export const walletService = {
  async getUserWalletSummary(userId: string): Promise<WalletSummary> {
    requireDatabaseConnection();
    const userDoc = await UserModel.findById(toObjectId(userId)).lean();
    if (!userDoc) throw new ApiError(404, 'User account not found.');
    const settings = await cmsService.getSettings();
    return buildWalletSummary(userDoc, settings.usdNgnRate, settings.usdtNgnRate);
  },

  /**
   * Atomically awards the one-time registration bonus to a newly verified user:
   * - Local Wallet: configured NGN amount (default ₦500), converted to the user's country currency for non-NG users.
   * - USD Wallet: exact USD equivalent using live admin usdNgnRate.
   */
  async grantRegistrationBonus(userId: string): Promise<{
    granted: boolean;
    localBonus?: number;
    localCurrency?: string;
    usdBonus?: number;
  }> {
    requireDatabaseConnection();
    const settings = await cmsService.getSettings();
    const enabled = settings.registrationBonusEnabled !== false;
    const bonusNgn = Math.max(0, Number(settings.registrationBonusLocalNgn ?? 500));
    if (!enabled || bonusNgn <= 0) {
      return { granted: false };
    }

    const objId = toObjectId(userId);
    const userDoc = await UserModel.findById(objId).lean();
    if (!userDoc || !userDoc.isVerified || userDoc.registrationBonusClaimed) {
      return { granted: false };
    }

    const localCurrency = (
      userDoc.localCurrency ||
      getCountryConfig(userDoc.countryCode || 'NG').currency ||
      'NGN'
    ).toUpperCase();
    const usdNgnRate = settings.usdNgnRate > 0 ? settings.usdNgnRate : 1550;
    const localBonus = convertFromNgn(bonusNgn, localCurrency, usdNgnRate);
    const usdBonus = convertFromNgn(bonusNgn, 'USD', usdNgnRate);
    const now = new Date().toISOString();

    // Atomic conditional update ensures a user can NEVER claim the registration bonus twice
    const prevUser = await UserModel.findOneAndUpdate(
      { _id: String(objId), registrationBonusClaimed: { $ne: true }, isVerified: true },
      {
        $set: { registrationBonusClaimed: true, updatedAt: now },
        $inc: {
          localWalletBalance: localBonus,
          usdWalletBalance: usdBonus,
        },
      },
      { new: false }
    ).lean();

    if (!prevUser) {
      return { granted: false };
    }

    const prevLocal = roundMoney(prevUser.localWalletBalance || 0);
    const prevUsd = roundMoney(prevUser.usdWalletBalance || 0);
    const bonusRef = `BONUS-REG-${String(userId).slice(-8).toUpperCase()}`;

    await WalletTransactionModel.insertMany([
      {
        id: `wtx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}-L`,
        userId: String(userId),
        walletType: 'local',
        currency: localCurrency,
        type: 'registration_bonus',
        amount: localBonus,
        balanceBefore: prevLocal,
        balanceAfter: roundMoney(prevLocal + localBonus),
        reference: bonusRef,
        description: `Welcome registration bonus (${formatCurrencyAmount(localBonus, localCurrency)})`,
        status: 'completed',
        metadata: { bonusNgn, usdNgnRate },
        createdAt: now,
      },
      {
        id: `wtx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}-U`,
        userId: String(userId),
        walletType: 'usd',
        currency: 'USD',
        type: 'registration_bonus',
        amount: usdBonus,
        balanceBefore: prevUsd,
        balanceAfter: roundMoney(prevUsd + usdBonus),
        reference: bonusRef,
        description: `Welcome registration bonus (USD equivalent of ₦${bonusNgn.toLocaleString('en-NG')})`,
        status: 'completed',
        metadata: { bonusNgn, usdNgnRate },
        createdAt: now,
      },
    ]);

    await auditService.addLog(
      'Registration Bonus Granted',
      `Granted ${formatCurrencyAmount(localBonus, localCurrency)} (Local) + $${usdBonus.toFixed(2)} (USD) welcome bonus to ${userDoc.email}`,
      'System'
    );

    return {
      granted: true,
      localBonus,
      localCurrency,
      usdBonus,
    };
  },

  /**
   * Records a one-time LOCKED registration commission when a referred user verifies their email.
   * Remains `status: 'pending'` in `pendingBalance` (NOT withdrawable) until the referred user
   * either funds their wallet or purchases a product from the site.
   */
  async awardAffiliateRegistrationCommission(newUserId: string): Promise<{
    awarded: boolean;
    commissionAmount?: number;
    affiliateId?: string;
    reason?: string;
  }> {
    requireDatabaseConnection();
    const settings = await cmsService.getSettings();
    const enabled = settings.affiliateRegistrationCommissionEnabled !== false;
    const commissionAmount = Math.max(0, Math.round(Number(settings.affiliateRegistrationCommissionAmount ?? 200)));
    if (!enabled || commissionAmount <= 0) {
      return { awarded: false, reason: 'disabled' };
    }

    const objId = toObjectId(newUserId);
    const userDoc = await UserModel.findById(objId).lean();
    if (!userDoc || !userDoc.isVerified || userDoc.status !== 'active') {
      return { awarded: false, reason: 'user_not_verified' };
    }
    if (!userDoc.referredByAffiliateId || userDoc.registrationCommissionAwarded) {
      return { awarded: false, reason: 'not_referred_or_already_awarded' };
    }

    if (!mongoose.Types.ObjectId.isValid(userDoc.referredByAffiliateId)) {
      return { awarded: false, reason: 'invalid_referrer' };
    }

    const affiliate = await affiliateService.getAffiliateById(userDoc.referredByAffiliateId);
    if (!affiliate || affiliate.status !== 'active') {
      return { awarded: false, reason: 'referrer_inactive' };
    }

    // Strict self-referral prevention (same userId OR same email)
    if (
      String(affiliate.userId) === String(userDoc._id) ||
      affiliate.email.trim().toLowerCase() === userDoc.email.trim().toLowerCase()
    ) {
      return { awarded: false, reason: 'self_referral_blocked' };
    }

    const now = new Date().toISOString();
    const regOrderId = `REG-${String(userDoc._id)}`;

    // Atomic flag on User prevents duplicate registration commissions under concurrent calls
    const claimedUser = await UserModel.findOneAndUpdate(
      { _id: String(objId), registrationCommissionAwarded: { $ne: true } },
      { $set: { registrationCommissionAwarded: true, updatedAt: now } },
      { new: true }
    ).lean();
    if (!claimedUser) {
      return { awarded: false, reason: 'already_awarded' };
    }

    try {
      await AffiliateCommissionModel.create({
        id: `comm-reg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        affiliateId: affiliate._id,
        orderId: regOrderId,
        type: 'registration',
        referredUserId: String(userDoc._id),
        productId: 'registration-referral',
        productName: 'Verified User Registration Referral',
        productDuration: 'Unlocks on Wallet Fund / Purchase',
        orderAmount: 0,
        commissionRate: 0,
        commissionAmount,
        status: 'pending',
        createdAt: now,
      });
    } catch {
      // Unique index on orderId caught duplicate registration commission
      return { awarded: false, reason: 'duplicate_commission_blocked' };
    }

    // Increment LOCKED pendingBalance ONLY — do NOT credit withdrawable availableBalance or totalEarned yet
    await AffiliateModel.updateOne(
      { _id: new mongoose.Types.ObjectId(affiliate._id) },
      {
        $inc: { pendingBalance: commissionAmount },
        $set: { updatedAt: now },
      }
    );

    await auditService.addLog(
      'Affiliate Registration Commission (Locked)',
      `Recorded locked ₦${commissionAmount.toLocaleString('en-NG')} registration commission for ${affiliate.fullName} (${affiliate.referralCode}) — unlocks when ${userDoc.email} funds wallet or purchases a product`,
      'System'
    );

    return {
      awarded: true,
      commissionAmount,
      affiliateId: affiliate._id,
    };
  },

  /**
   * Atomically unlocks any locked (`status: 'pending'`) registration referral commission
   * for a user once they either fund their shopping wallet OR complete a verified product purchase.
   * Safe against concurrent triggers (only one caller can flip pending -> eligible).
   */
  async unlockAffiliateRegistrationCommission(
    target: { userId?: string; email?: string },
    reason: 'wallet_funded' | 'product_purchased'
  ): Promise<{ unlocked: boolean; commissionAmount?: number; affiliateId?: string }> {
    requireDatabaseConnection();
    let userId = (target.userId || '').trim();
    if (!userId && target.email) {
      const cleanEmail = target.email.trim().toLowerCase();
      const userDoc = await UserModel.findOne({ email: cleanEmail }, { _id: 1 }).lean();
      if (userDoc) userId = String(userDoc._id);
    }
    if (!userId) return { unlocked: false };

    const regOrderId = `REG-${userId}`;
    const now = new Date().toISOString();

    const unlocked = await AffiliateCommissionModel.findOneAndUpdate(
      {
        $or: [
          { referredUserId: userId, type: 'registration', status: 'pending' },
          { orderId: regOrderId, status: 'pending' },
        ],
      },
      {
        $set: {
          status: 'eligible',
          unlockedAt: now,
          unlockedReason: reason,
          productDuration:
            reason === 'wallet_funded'
              ? 'Unlocked (Wallet Funded)'
              : 'Unlocked (Product Purchased)',
        },
      },
      { new: true }
    ).lean();

    if (!unlocked) return { unlocked: false };

    const amount = Math.max(0, Number(unlocked.commissionAmount) || 0);
    if (amount <= 0 || !mongoose.Types.ObjectId.isValid(unlocked.affiliateId)) {
      return { unlocked: false };
    }

    const affObjId = new mongoose.Types.ObjectId(unlocked.affiliateId);
    const currentAff = await AffiliateModel.findById(affObjId).lean();
    if (!currentAff) return { unlocked: false };

    const pendingDecrement = Math.min(amount, Math.max(0, Number(currentAff.pendingBalance) || 0));
    const prevAff = await AffiliateModel.findOneAndUpdate(
      { _id: affObjId },
      {
        $inc: {
          availableBalance: amount,
          totalEarned: amount,
          ...(pendingDecrement > 0 ? { pendingBalance: -pendingDecrement } : {}),
        },
        $set: { updatedAt: now },
      },
      { new: false }
    ).lean();

    const balanceBefore = prevAff?.availableBalance || 0;
    const balanceAfter = balanceBefore + amount;
    const reasonText =
      reason === 'wallet_funded'
        ? 'referral funded their wallet'
        : 'referral purchased a product';

    await AffiliateLedgerModel.create({
      id: `led-reg-unlock-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      affiliateId: unlocked.affiliateId,
      type: 'commission',
      amount,
      referenceId: unlocked.orderId,
      description: `Registration referral commission unlocked (${reasonText})`,
      balanceBefore,
      balanceAfter,
      createdAt: now,
    });

    await auditService.addLog(
      'Affiliate Registration Commission Unlocked',
      `Unlocked ₦${amount.toLocaleString('en-NG')} registration commission for affiliate ${unlocked.affiliateId} (${reasonText})`,
      'System'
    );

    return {
      unlocked: true,
      commissionAmount: amount,
      affiliateId: unlocked.affiliateId,
    };
  },

  /**
   * Initializes Paystack funding for the user's Local Shopping Wallet.
   * Strictly permitted ONLY for Paystack-supported currencies.
   */
  async initializeLocalWalletPaystack(
    userId: string,
    amount: number,
    callbackUrl: string
  ) {
    requireDatabaseConnection();
    const userDoc = await UserModel.findById(toObjectId(userId)).lean();
    if (!userDoc) throw new ApiError(404, 'User account not found.');
    if (!userDoc.isVerified || userDoc.status !== 'active') {
      throw new ApiError(403, 'Your account must be active and verified to fund your wallet.');
    }

    const countryCfg = getCountryConfig(userDoc.countryCode || 'NG');
    const currency = (userDoc.localCurrency || countryCfg.currency || 'NGN').toUpperCase();
    if (!isPaystackSupportedCurrency(currency)) {
      throw new ApiError(
        400,
        `Paystack funding is not available for ${currency}. Please fund your USD Wallet using USDT (TRC20 / BEP20).`
      );
    }

    const cleanAmount = roundMoney(Number(amount));
    const minAmount = currency === 'NGN' ? 100 : currency === 'XOF' ? 500 : 1;
    if (!Number.isFinite(cleanAmount) || cleanAmount < minAmount) {
      throw new ApiError(
        400,
        `Minimum deposit amount is ${formatCurrencyAmount(minAmount, currency)}.`
      );
    }
    if (cleanAmount > 50_000_000) {
      throw new ApiError(400, 'Deposit amount exceeds maximum allowed limit.');
    }

    const reference = `ZEEK-LTOP-${crypto.randomBytes(4).toString('hex').toUpperCase()}_${Date.now()}`;
    const depositId = `DEP-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();
    const amountSubunits = Math.round(cleanAmount * 100);

    await WalletDepositModel.create({
      id: depositId,
      userId: String(userDoc._id),
      userName: userDoc.fullName || userDoc.name || userDoc.email,
      userEmail: userDoc.email.trim().toLowerCase(),
      walletType: 'local',
      method: 'paystack',
      currency,
      amount: cleanAmount,
      reference,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });

    await PaymentTransactionModel.create({
      id: `TX-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      reference,
      orderId: depositId,
      customerName: userDoc.fullName || userDoc.name || userDoc.email,
      customerEmail: userDoc.email.trim().toLowerCase(),
      amount: cleanAmount,
      currency,
      gateway: 'Paystack',
      status: 'pending',
      paidAt: now,
      verifiedVia: 'callback',
      metadata: {
        type: 'local_wallet_deposit',
        depositId,
        userId: String(userDoc._id),
        expectedCurrency: currency,
        expectedAmountSubunits: amountSubunits,
      },
      createdAt: now,
      updatedAt: now,
    });

    if (isPaystackKeyConfigured()) {
      const response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.paystackSecretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: userDoc.email,
          amount: amountSubunits,
          currency,
          reference,
          callback_url: callbackUrl,
          metadata: {
            type: 'local_wallet_deposit',
            depositId,
            userId: String(userDoc._id),
            expectedCurrency: currency,
            expectedAmountSubunits: amountSubunits,
          },
        }),
      });
      const data = (await response.json()) as PaystackInitResponse;
      if (!data.status || !data.data) {
        await WalletDepositModel.updateOne(
          { id: depositId, status: 'pending' },
          { $set: { status: 'rejected', rejectionReason: data.message || 'Gateway init failed', updatedAt: new Date().toISOString() } }
        ).catch(() => {});
        throw new ApiError(502, data.message || 'Failed to initialize Paystack wallet deposit.');
      }

      return {
        status: true,
        authorizationUrl: data.data.authorization_url,
        accessCode: data.data.access_code,
        reference: data.data.reference,
        depositId,
        amount: cleanAmount,
        currency,
        mode: env.paystackSecretKey.startsWith('sk_live_') ? 'live' : 'test',
      };
    }

    if (!isPaystackSimulationAllowed()) {
      throw new ApiError(
        503,
        'Paystack gateway is not configured on the server. Please configure PAYSTACK_SECRET_KEY.'
      );
    }

    return {
      status: true,
      authorizationUrl: `/paystack-test-checkout?type=local_wallet&reference=${encodeURIComponent(
        reference
      )}&amount=${cleanAmount}&currency=${encodeURIComponent(currency)}`,
      accessCode: `TEST_LTOP_${Date.now()}`,
      reference,
      depositId,
      amount: cleanAmount,
      currency,
      mode: 'test_simulation',
      note: 'Development sandbox active. Configure PAYSTACK_SECRET_KEY for live funding.',
    };
  },

  /**
   * Atomically finalizes a Paystack deposit into the user's Local Shopping Wallet.
   * Safe against simultaneous webhook + callback race conditions.
   */
  async finalizeLocalWalletPaystack(
    reference: string,
    params: {
      amountPaidSubunits: number;
      currency: string;
      channel?: string;
      paidAt: string;
      verifiedVia: 'webhook' | 'callback' | 'simulation';
      gatewayResponse?: string;
      metadata?: Record<string, unknown>;
    }
  ): Promise<{
    alreadyProcessed: boolean;
    deposit: WalletDeposit;
    walletBalance: number;
  }> {
    requireDatabaseConnection();
    const cleanRef = reference.trim();
    const existingDeposit = await WalletDepositModel.findOne({ reference: cleanRef }).lean();
    if (!existingDeposit) {
      throw new ApiError(404, `No local wallet deposit found for reference: ${cleanRef}`);
    }

    const expectedCurrency = (existingDeposit.currency || 'NGN').toUpperCase();
    const paidCurrency = (params.currency || expectedCurrency).toUpperCase();
    if (paidCurrency !== expectedCurrency) {
      throw new ApiError(400, `Currency mismatch: expected ${expectedCurrency}, received ${paidCurrency}.`);
    }

    const expectedSubunits = Math.round(existingDeposit.amount * 100);
    if (typeof params.amountPaidSubunits !== 'number' || params.amountPaidSubunits < expectedSubunits) {
      throw new ApiError(
        400,
        `Paid amount is less than the expected deposit (${formatCurrencyAmount(existingDeposit.amount, expectedCurrency)}).`
      );
    }

    const now = new Date().toISOString();
    const paidAmount = roundMoney(params.amountPaidSubunits / 100);

    // Atomic conditional transition: ONLY ONE caller can move pending -> approved
    const approvedDeposit = await WalletDepositModel.findOneAndUpdate(
      { reference: cleanRef, status: 'pending' },
      {
        $set: {
          status: 'approved',
          amount: paidAmount,
          verifiedVia: params.verifiedVia,
          reviewedBy: `Paystack Automated (${params.verifiedVia})`,
          reviewedAt: params.paidAt || now,
          updatedAt: now,
        },
      },
      { new: true }
    ).lean();

    if (!approvedDeposit) {
      const userDoc = await UserModel.findById(toObjectId(existingDeposit.userId)).lean();
      return {
        alreadyProcessed: true,
        deposit: stripId(existingDeposit) as WalletDeposit,
        walletBalance: roundMoney(userDoc?.localWalletBalance || 0),
      };
    }

    const prevUser = await UserModel.findOneAndUpdate(
      { _id: String(toObjectId(existingDeposit.userId)) },
      { $inc: { localWalletBalance: paidAmount }, $set: { updatedAt: now } },
      { new: false }
    ).lean();

    if (!prevUser) {
      await WalletDepositModel.updateOne(
        { id: existingDeposit.id },
        { $set: { status: 'rejected', rejectionReason: 'User missing during credit', updatedAt: now } }
      ).catch(() => {});
      throw new ApiError(404, 'Customer account not found during wallet credit.');
    }

    const balanceBefore = roundMoney(prevUser.localWalletBalance || 0);
    const balanceAfter = roundMoney(balanceBefore + paidAmount);
    const txId = `wtx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    await WalletTransactionModel.create({
      id: txId,
      userId: existingDeposit.userId,
      walletType: 'local',
      currency: expectedCurrency,
      type: 'paystack_deposit',
      amount: paidAmount,
      balanceBefore,
      balanceAfter,
      reference: cleanRef,
      depositId: existingDeposit.id,
      description: `Local wallet funded via Paystack${params.channel ? ` (${params.channel})` : ''}`,
      status: 'completed',
      metadata: { verifiedVia: params.verifiedVia, channel: params.channel },
      createdAt: params.paidAt || now,
    });

    await WalletDepositModel.updateOne(
      { id: existingDeposit.id },
      { $set: { walletTransactionId: txId } }
    ).catch(() => {});

    await PaymentTransactionModel.updateOne(
      { reference: cleanRef },
      {
        $set: {
          status: 'success',
          amount: paidAmount,
          currency: expectedCurrency,
          channel: params.channel,
          gatewayResponse: params.gatewayResponse,
          paidAt: params.paidAt || now,
          verifiedVia: params.verifiedVia,
          updatedAt: now,
        },
      }
    ).catch(() => {});

    await auditService.addLog(
      'Local Wallet Funded',
      `Auto-verified ${formatCurrencyAmount(paidAmount, expectedCurrency)} Paystack deposit for ${existingDeposit.userEmail} (Ref: ${cleanRef}, Via: ${params.verifiedVia})`,
      existingDeposit.userEmail
    );

    // Unlock any pending registration referral commission for the referrer
    await this.unlockAffiliateRegistrationCommission(
      { userId: existingDeposit.userId, email: existingDeposit.userEmail },
      'wallet_funded'
    ).catch(() => {});

    return {
      alreadyProcessed: false,
      deposit: { ...(stripId(approvedDeposit) as WalletDeposit), walletTransactionId: txId },
      walletBalance: balanceAfter,
    };
  },

  async verifyLocalWalletPaystack(userId: string, reference: string) {
    requireDatabaseConnection();
    const cleanRef = reference.trim();
    const depositDoc = await WalletDepositModel.findOne({ reference: cleanRef }).lean();
    if (!depositDoc) {
      throw new ApiError(404, `No local wallet deposit found for reference: ${cleanRef}`);
    }
    if (String(depositDoc.userId) !== String(userId)) {
      throw new ApiError(403, 'You are not authorized to verify this wallet deposit.');
    }

    if (depositDoc.status === 'approved') {
      const userDoc = await UserModel.findById(toObjectId(userId)).lean();
      return {
        status: true,
        alreadyProcessed: true,
        deposit: stripId(depositDoc) as WalletDeposit,
        walletBalance: roundMoney(userDoc?.localWalletBalance || 0),
        message: 'Deposit is already verified and credited to your local wallet.',
      };
    }

    if (isPaystackKeyConfigured()) {
      const response = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(cleanRef)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${env.paystackSecretKey}`,
            'Content-Type': 'application/json',
          },
        }
      );
      const data = (await response.json()) as PaystackVerifyResponse;
      if (!data.status || !data.data) {
        throw new ApiError(400, data.message || 'Deposit verification failed.');
      }
      const tx = data.data;
      if (tx.status !== 'success') {
        return {
          status: false,
          paymentStatus: tx.status,
          message: `Payment status is ${tx.status}.`,
        };
      }
      if (tx.reference && tx.reference !== cleanRef) {
        throw new ApiError(400, 'Verified transaction reference mismatch.');
      }

      const result = await this.finalizeLocalWalletPaystack(cleanRef, {
        amountPaidSubunits: tx.amount,
        currency: tx.currency || depositDoc.currency,
        channel: tx.channel,
        paidAt: tx.paid_at || new Date().toISOString(),
        verifiedVia: 'callback',
        gatewayResponse: tx.gateway_response,
        metadata: tx.metadata,
      });

      return {
        status: true,
        alreadyProcessed: result.alreadyProcessed,
        deposit: result.deposit,
        walletBalance: result.walletBalance,
        message: result.alreadyProcessed
          ? 'Deposit was already credited.'
          : `Local wallet funded with ${formatCurrencyAmount(result.deposit.amount, result.deposit.currency)}!`,
      };
    }

    if (!isPaystackSimulationAllowed()) {
      throw new ApiError(503, 'Paystack verification unavailable on server.');
    }

    const result = await this.finalizeLocalWalletPaystack(cleanRef, {
      amountPaidSubunits: Math.round(depositDoc.amount * 100),
      currency: depositDoc.currency,
      channel: 'test_card',
      paidAt: new Date().toISOString(),
      verifiedVia: 'simulation',
      gatewayResponse: 'Approved (Sandbox)',
    });

    return {
      status: true,
      alreadyProcessed: result.alreadyProcessed,
      deposit: result.deposit,
      walletBalance: result.walletBalance,
      message: result.alreadyProcessed
        ? 'Deposit was already credited.'
        : `Sandbox wallet funded with ${formatCurrencyAmount(result.deposit.amount, result.deposit.currency)}!`,
    };
  },

  /**
   * Submits a USDT (TRC20 / BEP20) funding proof for the USD Shopping Wallet.
   * Remains `pending` until Admin verifies and approves it. Rejects duplicate TX hashes.
   */
  async submitUsdtDeposit(
    userId: string,
    input: {
      usdAmount: number;
      network: string;
      transactionHash: string;
      proofImageBase64?: string;
      proofNote?: string;
    }
  ): Promise<WalletDeposit> {
    requireDatabaseConnection();
    const userDoc = await UserModel.findById(toObjectId(userId)).lean();
    if (!userDoc) throw new ApiError(404, 'User account not found.');
    if (!userDoc.isVerified || userDoc.status !== 'active') {
      throw new ApiError(403, 'Your account must be active and verified to submit a deposit.');
    }

    const settings = await cmsService.getSettings();
    if (!settings.usdtEnabled || !settings.usdtNetworks?.length) {
      throw new ApiError(400, 'USDT funding is currently unavailable.');
    }

    const usdAmount = roundMoney(Number(input.usdAmount));
    if (!Number.isFinite(usdAmount) || usdAmount < 1 || usdAmount > 100_000) {
      throw new ApiError(400, 'USDT deposit amount must be between $1 and $100,000.');
    }

    const networkMatch = settings.usdtNetworks.find(
      (n) => n.network.trim().toLowerCase() === input.network.trim().toLowerCase()
    );
    if (!networkMatch) {
      throw new ApiError(400, 'Selected USDT network is not configured on this store.');
    }

    const cleanHash = input.transactionHash.trim();
    if (cleanHash.length < 10) {
      throw new ApiError(400, 'Please enter a valid USDT transaction hash.');
    }

    // Check duplicate TX hash across deposits (case-insensitive)
    const duplicate = await WalletDepositModel.findOne({
      transactionHash: new RegExp(`^${cleanHash.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    }).lean();
    if (duplicate) {
      throw new ApiError(409, 'This transaction hash has already been submitted.');
    }

    let proofImageUrl: string | undefined;
    if (input.proofImageBase64 && input.proofImageBase64.trim()) {
      proofImageUrl = await uploadService.resolveCloudinaryImageUrl(
        input.proofImageBase64.trim(),
        { fileName: `usdt-proof-${Date.now()}`, folder: 'wallet-deposit-proofs' }
      );
    }

    const now = new Date().toISOString();
    const depositId = `DEP-USDT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const txId = `wtx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const currentUsd = roundMoney(userDoc.usdWalletBalance || 0);

    try {
      await WalletDepositModel.create({
        id: depositId,
        userId: String(userDoc._id),
        userName: userDoc.fullName || userDoc.name || userDoc.email,
        userEmail: userDoc.email.trim().toLowerCase(),
        walletType: 'usd',
        method: 'usdt',
        currency: 'USD',
        amount: usdAmount,
        usdAmount,
        exchangeRateUsed: settings.usdtNgnRate || settings.usdNgnRate || 1550,
        network: networkMatch.network,
        walletAddress: networkMatch.address,
        reference: depositId,
        transactionHash: cleanHash,
        proofImageUrl,
        proofNote: (input.proofNote || '').trim(),
        status: 'pending',
        walletTransactionId: txId,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err: unknown) {
      const code = (err as { code?: number })?.code;
      if (code === 11000) {
        throw new ApiError(409, 'This transaction hash has already been submitted.');
      }
      throw err;
    }

    await WalletTransactionModel.create({
      id: txId,
      userId: String(userDoc._id),
      walletType: 'usd',
      currency: 'USD',
      type: 'usdt_deposit',
      amount: usdAmount,
      balanceBefore: currentUsd,
      balanceAfter: currentUsd,
      reference: cleanHash,
      depositId,
      description: `USDT ${networkMatch.network} deposit (Pending Admin Verification)`,
      status: 'pending',
      metadata: { network: networkMatch.network, walletAddress: networkMatch.address },
      createdAt: now,
    });

    await auditService.addLog(
      'USDT Deposit Submitted',
      `User ${userDoc.email} submitted $${usdAmount.toFixed(2)} USDT (${networkMatch.network}) deposit (TX: ${cleanHash})`,
      userDoc.email
    );

    const created = await WalletDepositModel.findOne({ id: depositId }).lean();
    return stripId(created!) as WalletDeposit;
  },

  /**
   * Admin approves or rejects a pending wallet deposit atomically.
   * Prevents duplicate approvals and duplicate wallet credits strictly.
   */
  async reviewWalletDeposit(
    depositId: string,
    input: { action: 'approve' | 'reject'; rejectionReason?: string },
    adminLabel: string
  ): Promise<WalletDeposit> {
    requireDatabaseConnection();
    const now = new Date().toISOString();

    if (input.action === 'reject') {
      const reason = (input.rejectionReason || '').trim();
      if (!reason) {
        throw new ApiError(400, 'Please provide a rejection reason.');
      }

      const rejected = await WalletDepositModel.findOneAndUpdate(
        { id: depositId, status: 'pending' },
        {
          $set: {
            status: 'rejected',
            rejectionReason: reason,
            verifiedVia: 'admin',
            reviewedBy: adminLabel,
            reviewedAt: now,
            updatedAt: now,
          },
        },
        { new: true }
      ).lean();

      if (!rejected) {
        const exists = await WalletDepositModel.findOne({ id: depositId }).lean();
        if (!exists) throw new ApiError(404, 'Wallet deposit record not found.');
        throw new ApiError(409, `Deposit has already been processed (status: ${exists.status}).`);
      }

      await WalletTransactionModel.updateMany(
        { depositId },
        {
          $set: {
            status: 'rejected',
            description: `USDT ${rejected.network || ''} deposit rejected: ${reason}`,
          },
        }
      );

      await auditService.addLog(
        'Wallet Deposit Rejected',
        `Admin rejected deposit ${depositId} ($${rejected.amount}) for ${rejected.userEmail}: ${reason}`,
        adminLabel
      );

      return stripId(rejected) as WalletDeposit;
    }

    // Action === 'approve'
    const approved = await WalletDepositModel.findOneAndUpdate(
      { id: depositId, status: 'pending' },
      {
        $set: {
          status: 'approved',
          verifiedVia: 'admin',
          reviewedBy: adminLabel,
          reviewedAt: now,
          updatedAt: now,
        },
      },
      { new: true }
    ).lean();

    if (!approved) {
      const exists = await WalletDepositModel.findOne({ id: depositId }).lean();
      if (!exists) throw new ApiError(404, 'Wallet deposit record not found.');
      throw new ApiError(409, `Deposit has already been processed (status: ${exists.status}).`);
    }

    const creditField = approved.walletType === 'usd' ? 'usdWalletBalance' : 'localWalletBalance';
    const creditAmount = roundMoney(approved.amount);

    const prevUser = await UserModel.findOneAndUpdate(
      { _id: String(toObjectId(approved.userId)) },
      { $inc: { [creditField]: creditAmount }, $set: { updatedAt: now } },
      { new: false }
    ).lean();

    if (!prevUser) {
      await WalletDepositModel.updateOne(
        { id: depositId },
        { $set: { status: 'rejected', rejectionReason: 'User account not found', updatedAt: now } }
      ).catch(() => {});
      throw new ApiError(404, 'User account associated with this deposit was not found.');
    }

    const before = roundMoney(
      approved.walletType === 'usd' ? prevUser.usdWalletBalance || 0 : prevUser.localWalletBalance || 0
    );
    const after = roundMoney(before + creditAmount);

    const updatedTx = await WalletTransactionModel.findOneAndUpdate(
      { depositId },
      {
        $set: {
          status: 'completed',
          balanceBefore: before,
          balanceAfter: after,
          description:
            approved.method === 'usdt'
              ? `USDT ${approved.network || ''} deposit approved`
              : `Local wallet deposit approved by Admin`,
        },
      },
      { new: true }
    ).lean();

    if (!updatedTx) {
      await WalletTransactionModel.create({
        id: `wtx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        userId: approved.userId,
        walletType: approved.walletType,
        currency: approved.currency,
        type: approved.method === 'usdt' ? 'usdt_deposit' : 'paystack_deposit',
        amount: creditAmount,
        balanceBefore: before,
        balanceAfter: after,
        reference: approved.transactionHash || approved.reference,
        depositId: approved.id,
        description: `Wallet deposit approved by Admin`,
        status: 'completed',
        createdAt: now,
      });
    }

    await auditService.addLog(
      'Wallet Deposit Approved',
      `Admin approved ${formatCurrencyAmount(creditAmount, approved.currency)} (${approved.method.toUpperCase()}) deposit ${depositId} for ${approved.userEmail}`,
      adminLabel
    );

    // Unlock any pending registration referral commission for the referrer
    await this.unlockAffiliateRegistrationCommission(
      { userId: approved.userId, email: approved.userEmail },
      'wallet_funded'
    ).catch(() => {});

    return stripId(approved) as WalletDeposit;
  },

  /**
   * Purchases products directly from the user's Local or USD shopping wallet.
   * Server computes price + exchange rate, performs atomic balance debit, confirms order immediately.
   */
  async purchaseOrderWithWallet(
    userId: string,
    input: {
      items: Array<{ productId: string; quantity: number }>;
      walletType: WalletType;
      customerName?: string;
      customerWhatsApp?: string;
      proofNote?: string;
      referralCode?: string;
      marketingConsent?: boolean;
    }
  ): Promise<{
    order: Order;
    walletBalance: number;
    walletCurrency: string;
    walletAmountCharged: number;
    exchangeRateUsed: number;
  }> {
    requireDatabaseConnection();
    const objId = toObjectId(userId);
    const userDoc = await UserModel.findById(objId).lean();
    if (!userDoc) throw new ApiError(404, 'User account not found.');
    if (!userDoc.isVerified || userDoc.status !== 'active') {
      throw new ApiError(403, 'Your account must be active and verified to make purchases.');
    }

    const settings = await cmsService.getSettings();
    const validatedItems: OrderItem[] = [];
    let totalAmountNgn = 0;

    for (const reqItem of input.items) {
      const dbProduct = await productService.getProductById(reqItem.productId);
      if (!dbProduct) {
        throw new ApiError(404, `Product with ID ${reqItem.productId} not found.`);
      }
      if (!dbProduct.isAvailable) {
        throw new ApiError(400, `${dbProduct.name} is currently unavailable.`);
      }
      const qty = Math.max(1, Math.floor(Number(reqItem.quantity) || 1));
      totalAmountNgn += dbProduct.price * qty;
      validatedItems.push({
        productId: dbProduct.id,
        productName: dbProduct.name,
        duration: dbProduct.duration,
        price: dbProduct.price,
        quantity: qty,
        category: dbProduct.category,
      });
    }

    const usdNgnRate = settings.usdNgnRate > 0 ? settings.usdNgnRate : 1550;
    const localCurrency = (
      userDoc.localCurrency ||
      getCountryConfig(userDoc.countryCode || 'NG').currency ||
      'NGN'
    ).toUpperCase();
    const walletCurrency = input.walletType === 'usd' ? 'USD' : localCurrency;
    const walletAmountCharged = convertFromNgn(totalAmountNgn, walletCurrency, usdNgnRate);
    const exchangeRateUsed =
      walletCurrency === 'NGN'
        ? 1
        : walletCurrency === 'USD'
        ? usdNgnRate
        : roundMoney(usdNgnRate / getCurrencyPerUsdRate(walletCurrency, usdNgnRate));

    if (walletAmountCharged <= 0) {
      throw new ApiError(400, 'Invalid order total.');
    }

    const balanceField = input.walletType === 'usd' ? 'usdWalletBalance' : 'localWalletBalance';
    const now = new Date().toISOString();

    // Atomic balance guard: prevents negative balances and double-spend race conditions
    const debitFilter =
      input.walletType === 'usd'
        ? {
            _id: String(objId),
            isActive: true,
            status: 'active' as const,
            usdWalletBalance: { $gte: walletAmountCharged },
          }
        : {
            _id: String(objId),
            isActive: true,
            status: 'active' as const,
            localWalletBalance: { $gte: walletAmountCharged },
          };
    const prevUser = await UserModel.findOneAndUpdate(
      debitFilter,
      {
        $inc: { [balanceField]: -walletAmountCharged },
        $set: { updatedAt: now },
      },
      { new: false }
    ).lean();

    if (!prevUser) {
      const currentBal = roundMoney(
        input.walletType === 'usd' ? userDoc.usdWalletBalance || 0 : userDoc.localWalletBalance || 0
      );
      throw new ApiError(
        400,
        `Insufficient ${input.walletType === 'usd' ? 'USD' : localCurrency} wallet balance. Required: ${formatCurrencyAmount(
          walletAmountCharged,
          walletCurrency
        )}, Available: ${formatCurrencyAmount(currentBal, walletCurrency)}. Please fund your wallet first.`
      );
    }

    const balanceBefore = roundMoney(
      input.walletType === 'usd' ? prevUser.usdWalletBalance || 0 : prevUser.localWalletBalance || 0
    );
    const balanceAfter = roundMoney(Math.max(0, balanceBefore - walletAmountCharged));

    // Generate unique order ID
    let orderId = `ZEEK-ORD-${cryptoRandomHex(4)}`;
    while (await OrderModel.exists({ id: orderId })) {
      orderId = `ZEEK-ORD-${cryptoRandomHex(4)}`;
    }

    const normalizedEmail = userDoc.email.trim().toLowerCase();
    const paymentMethod = input.walletType === 'usd' ? 'USD Wallet' : 'Local Wallet';
    const paymentRef = `WALLET-${input.walletType.toUpperCase()}-${orderId}`;

    // Resolve referral attribution (preserves original referrer, blocks self-referral)
    let linkedAffiliateId: string | undefined;
    let validReferralCode: string | undefined;
    const attribution = await ReferralAttributionModel.findOne({ customerEmail: normalizedEmail }).lean();
    const candidateRef = attribution?.referralCode || userDoc.referredByCode || input.referralCode;
    if (candidateRef) {
      const aff = await affiliateService.getAffiliateByReferralCode(candidateRef);
      if (
        aff &&
        aff.status === 'active' &&
        aff.email.trim().toLowerCase() !== normalizedEmail &&
        String(aff.userId) !== String(userDoc._id)
      ) {
        linkedAffiliateId = aff._id;
        validReferralCode = aff.referralCode;
        await ReferralAttributionModel.updateOne(
          { customerEmail: normalizedEmail },
          {
            $setOnInsert: {
              id: `attr-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
              customerEmail: normalizedEmail,
              affiliateId: aff._id,
              referralCode: aff.referralCode,
              firstOrderId: orderId,
              firstPurchaseCompleted: false,
              totalCommissionedOrdersCount: 0,
              createdAt: now,
            },
            $inc: { totalOrdersCount: 1 },
            $set: {
              customerName: (input.customerName || userDoc.fullName || normalizedEmail).trim(),
              customerWhatsApp: (input.customerWhatsApp || userDoc.phone || '').trim(),
              lastOrderId: orderId,
              updatedAt: now,
            },
          },
          { upsert: true }
        );
      }
    }

    const newOrder: Order = {
      id: orderId,
      userId: String(userDoc._id),
      customerName: (input.customerName || userDoc.fullName || normalizedEmail).trim(),
      customerEmail: normalizedEmail,
      customerWhatsApp: (input.customerWhatsApp || userDoc.phone || '').trim(),
      items: validatedItems,
      totalAmount: totalAmountNgn,
      paymentMethod,
      paymentStatus: 'paid',
      fulfillmentStatus: 'Payment Confirmed',
      paymentReference: paymentRef,
      proofNote: input.proofNote,
      walletCurrency,
      walletAmountCharged,
      exchangeRateUsed,
      verifiedBy: `${paymentMethod} Instant Deduction`,
      verifiedAt: now,
      referralCode: validReferralCode,
      affiliateId: linkedAffiliateId,
      commissionAwarded: false,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await OrderModel.create(newOrder);
    } catch (err) {
      // Roll back wallet deduction if order creation failed unexpectedly
      await UserModel.updateOne(
        { _id: String(objId) },
        { $inc: { [balanceField]: walletAmountCharged }, $set: { updatedAt: new Date().toISOString() } }
      ).catch(() => {});
      throw err;
    }

    await WalletTransactionModel.create({
      id: `wtx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      userId: String(userDoc._id),
      walletType: input.walletType,
      currency: walletCurrency,
      type: 'order_purchase',
      amount: -walletAmountCharged,
      balanceBefore,
      balanceAfter,
      reference: paymentRef,
      orderId,
      description: `Purchased ${validatedItems.map((i) => i.productName).join(', ')}`,
      status: 'completed',
      metadata: { totalAmountNgn, exchangeRateUsed },
      createdAt: now,
    });

    const txRecord = await PaymentTransactionModel.create({
      id: `TX-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      reference: paymentRef,
      orderId,
      customerName: newOrder.customerName,
      customerEmail: normalizedEmail,
      amount: totalAmountNgn,
      currency: 'NGN',
      gateway: paymentMethod,
      channel: input.walletType === 'usd' ? 'usd_wallet' : 'local_wallet',
      status: 'success',
      paidAt: now,
      verifiedVia: 'callback',
      gatewayResponse: `Paid ${formatCurrencyAmount(walletAmountCharged, walletCurrency)} from ${paymentMethod}`,
      createdAt: now,
      updatedAt: now,
    });

    // Post-order hooks (contacts, deliveries, affiliate purchase commission, emails)
    await emailContactService.recordOrderCheckout(newOrder, input.marketingConsent).catch(() => {});
    const deliveryRecords = await deliveryService.syncDeliveryRecordsForOrder(newOrder).catch(() => []);
    await this.unlockAffiliateRegistrationCommission(
      { userId: String(userDoc._id), email: normalizedEmail },
      'product_purchased'
    ).catch(() => {});
    const commResult = await affiliateService.awardAffiliateCommission(newOrder).catch(() => ({
      awarded: false,
      affiliate: undefined as Affiliate | undefined,
      commission: undefined as AffiliateCommission | undefined,
    }));

    // Dispatch customer confirmation email (+ affiliate notification if referred)
    try {
      const appBase = getPublicAppUrl();
      const firstToken = deliveryRecords[0]?.downloadToken || '';
      const deliveryUrl = `${appBase}/delivery/${encodeURIComponent(orderId)}${
        firstToken ? `?token=${encodeURIComponent(firstToken)}` : ''
      }`;
      const productIds = Array.from(new Set(validatedItems.map((i) => i.productId)));
      const productDocs = productIds.length
        ? await ProductModel.find({ id: { $in: productIds } }).lean()
        : [];
      const fulfillmentInstructions = (productDocs as Product[])
        .map((p) => p.fulfillmentInstructions)
        .filter((s): s is string => Boolean(s && s.trim()));

      await emailService
        .sendCustomerPaymentConfirmationEmail({
          order: newOrder,
          transaction: stripId(txRecord.toObject()) as PaymentTransaction,
          deliveryUrl,
          hasDownloads: deliveryRecords.some((r) => r.destinationType === 'digital_download'),
          digitalFileNames: deliveryRecords
            .map((r) => r.digitalFileName)
            .filter((n): n is string => Boolean(n && n.trim())),
          fulfillmentInstructions,
        })
        .catch(() => {});

      if (commResult.awarded && commResult.affiliate && commResult.commission) {
        await emailService
          .sendAffiliatePurchaseNotificationEmail({
            affiliate: commResult.affiliate,
            order: newOrder,
            transaction: stripId(txRecord.toObject()) as PaymentTransaction,
            commission: commResult.commission,
          })
          .catch(() => {});
      }
    } catch {
      // Non-fatal email failure
    }

    await auditService.addLog(
      'Wallet Order Paid',
      `Order ${orderId} paid instantly via ${paymentMethod} (${formatCurrencyAmount(
        walletAmountCharged,
        walletCurrency
      )}) by ${normalizedEmail}`,
      normalizedEmail
    );

    const refreshedOrder = await OrderModel.findOne({ id: orderId }).lean();
    return {
      order: stripId(refreshedOrder!) as Order,
      walletBalance: balanceAfter,
      walletCurrency,
      walletAmountCharged,
      exchangeRateUsed,
    };
  },

  async getCustomerDashboard(userId: string): Promise<CustomerDashboardData> {
    requireDatabaseConnection();
    const objId = toObjectId(userId);
    const userDoc = await UserModel.findById(objId).lean();
    if (!userDoc) throw new ApiError(404, 'User account not found.');

    const cleanEmail = userDoc.email.trim().toLowerCase();
    const [settings, txDocs, depositDocs, orderDocs, affDoc] = await Promise.all([
      cmsService.getSettings(),
      WalletTransactionModel.find({ userId: String(userDoc._id) })
        .sort({ createdAt: -1 })
        .limit(150)
        .lean(),
      WalletDepositModel.find({ userId: String(userDoc._id) })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      OrderModel.find({
        $or: [{ userId: String(userDoc._id) }, { customerEmail: cleanEmail }],
      })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      AffiliateModel.findOne({ userId: objId }).lean(),
    ]);

    const orders = orderDocs.map((d) => stripId(d) as Order);
    const orderIds = orders.map((o) => o.id);
    const deliveryDocs = orderIds.length
      ? await ProductDeliveryRecordModel.find({
          $or: [{ orderId: { $in: orderIds } }, { customerEmail: cleanEmail }],
        })
          .sort({ createdAt: -1 })
          .lean()
      : [];

    const safeUser = sanitizeUser(userDoc);
    return {
      user: safeUser,
      wallet: buildWalletSummary(userDoc, settings.usdNgnRate, settings.usdtNgnRate),
      transactions: txDocs.map((d) => stripId(d) as WalletTransaction),
      deposits: depositDocs.map((d) => stripId(d) as WalletDeposit),
      orders,
      deliveries: deliveryDocs.map((d) => stripId(d) as ProductDeliveryRecord),
      affiliate: affDoc ? composeAffiliateDto(affDoc, safeUser) : null,
      settings: {
        usdtEnabled: Boolean(settings.usdtEnabled),
        usdtNetworks: settings.usdtNetworks || [],
        usdtNgnRate: settings.usdtNgnRate || 1550,
        usdNgnRate: settings.usdNgnRate || 1550,
        paystackEnabled: Boolean(settings.paystackEnabled),
        paystackMode: settings.paystackMode || 'test',
        registrationBonusEnabled: settings.registrationBonusEnabled !== false,
        registrationBonusLocalNgn: Number(settings.registrationBonusLocalNgn ?? 500),
      },
    };
  },

  async updateCustomerProfile(
    userId: string,
    updates: { fullName?: string; phone?: string; countryCode?: string }
  ) {
    requireDatabaseConnection();
    const objId = toObjectId(userId);
    const userDoc = await UserModel.findById(objId).lean();
    if (!userDoc) throw new ApiError(404, 'User account not found.');

    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (updates.fullName && updates.fullName.trim()) {
      patch.fullName = updates.fullName.trim();
      patch.name = updates.fullName.trim();
    }
    if (updates.phone !== undefined) {
      patch.phone = updates.phone.trim();
    }
    if (updates.countryCode) {
      const cfg = getCountryConfig(updates.countryCode);
      const currentCurrency = (userDoc.localCurrency || 'NGN').toUpperCase();
      if (cfg.currency !== currentCurrency && (userDoc.localWalletBalance || 0) > 0) {
        throw new ApiError(
          400,
          `Cannot change currency from ${currentCurrency} to ${cfg.currency} while you have a non-zero local wallet balance.`
        );
      }
      patch.countryCode = cfg.countryCode;
      patch.localCurrency = cfg.currency;
    }

    const updated = await UserModel.findByIdAndUpdate(objId, { $set: patch }, { new: true }).lean();
    return sanitizeUser(updated!);
  },

  async getAdminDeposits(filters?: { status?: string; method?: string }): Promise<WalletDeposit[]> {
    requireDatabaseConnection();
    const query: Record<string, unknown> = {};
    if (filters?.status && filters.status !== 'all') query.status = filters.status;
    if (filters?.method && filters.method !== 'all') query.method = filters.method;
    const docs = await WalletDepositModel.find(query).sort({ createdAt: -1 }).limit(300).lean();
    return docs.map((d) => stripId(d) as WalletDeposit);
  },
};
