import mongoose, { Schema, Model } from 'mongoose';
import { WalletDeposit } from '../types';

const walletDepositSchema = new Schema<WalletDeposit>(
  {
    id: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    userName: { type: String, required: true },
    userEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
    walletType: { type: String, enum: ['local', 'usd'], required: true, index: true },
    method: { type: String, enum: ['paystack', 'usdt'], required: true, index: true },
    currency: { type: String, required: true, uppercase: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    usdAmount: { type: Number, min: 0 },
    exchangeRateUsed: { type: Number },
    network: { type: String, trim: true },
    walletAddress: { type: String, trim: true },
    reference: { type: String, sparse: true, unique: true, index: true },
    transactionHash: { type: String, trim: true },
    proofImageUrl: { type: String },
    proofNote: { type: String },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    rejectionReason: { type: String },
    verifiedVia: { type: String, enum: ['webhook', 'callback', 'simulation', 'admin'] },
    reviewedBy: { type: String },
    reviewedAt: { type: String },
    walletTransactionId: { type: String },
    createdAt: { type: String, default: () => new Date().toISOString(), index: true },
    updatedAt: { type: String, default: () => new Date().toISOString() },
  },
  {
    versionKey: false,
    collection: 'wallet_deposits',
    toJSON: {
      transform: (_doc, ret) => {
        delete (ret as Record<string, unknown>)._id;
        return ret;
      },
    },
  }
);

// Prevent duplicate USDT transaction hash submissions across all deposits
walletDepositSchema.index(
  { transactionHash: 1 },
  {
    unique: true,
    partialFilterExpression: { transactionHash: { $type: 'string', $gt: '' } },
  }
);

export const WalletDepositModel: Model<WalletDeposit> =
  mongoose.models.WalletDeposit ||
  mongoose.model<WalletDeposit>('WalletDeposit', walletDepositSchema);
