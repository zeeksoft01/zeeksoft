import mongoose, { Schema, Model } from 'mongoose';
import { WalletTransaction } from '../types';

const walletTransactionSchema = new Schema<WalletTransaction>(
  {
    id: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    walletType: { type: String, enum: ['local', 'usd'], required: true, index: true },
    currency: { type: String, required: true, uppercase: true, trim: true },
    type: {
      type: String,
      enum: [
        'paystack_deposit',
        'usdt_deposit',
        'registration_bonus',
        'order_purchase',
        'admin_credit',
        'admin_debit',
        'refund',
      ],
      required: true,
      index: true,
    },
    amount: { type: Number, required: true },
    balanceBefore: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    reference: { type: String, index: true },
    orderId: { type: String, index: true },
    depositId: { type: String, index: true },
    description: { type: String, required: true },
    status: {
      type: String,
      enum: ['completed', 'pending', 'rejected'],
      default: 'completed',
      index: true,
    },
    metadata: { type: Schema.Types.Mixed },
    createdAt: { type: String, default: () => new Date().toISOString(), index: true },
  },
  {
    versionKey: false,
    collection: 'wallet_transactions',
    toJSON: {
      transform: (_doc, ret) => {
        delete (ret as Record<string, unknown>)._id;
        return ret;
      },
    },
  }
);

walletTransactionSchema.index({ userId: 1, createdAt: -1 });
walletTransactionSchema.index({ userId: 1, walletType: 1, createdAt: -1 });

export const WalletTransactionModel: Model<WalletTransaction> =
  mongoose.models.WalletTransaction ||
  mongoose.model<WalletTransaction>('WalletTransaction', walletTransactionSchema);
