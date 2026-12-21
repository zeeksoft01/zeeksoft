import { z } from 'zod';

export const fundLocalWalletSchema = z.object({
  body: z.object({
    amount: z.coerce.number().positive('Deposit amount must be greater than zero').max(50_000_000),
    callbackUrl: z.string().trim().url().optional(),
  }),
});

export const verifyLocalWalletParamSchema = z.object({
  params: z.object({
    reference: z.string().trim().min(4, 'Transaction reference is required'),
  }),
});

export const submitUsdtDepositSchema = z.object({
  body: z.object({
    usdAmount: z.coerce.number().min(1, 'Minimum USDT deposit is $1').max(100_000),
    network: z.string().trim().min(2, 'USDT network is required'),
    transactionHash: z.string().trim().min(10, 'Valid transaction hash is required').max(200),
    proofImageBase64: z.string().optional(),
    proofNote: z.string().trim().max(500).optional(),
  }),
});

export const walletPurchaseSchema = z.object({
  body: z.object({
    items: z
      .array(
        z.object({
          productId: z.string().trim().min(1, 'Product ID is required'),
          quantity: z.coerce.number().int().min(1).max(100).default(1),
        })
      )
      .min(1, 'At least one product is required'),
    walletType: z.enum(['local', 'usd']),
    customerName: z.string().trim().min(2).max(120).optional(),
    customerWhatsApp: z.string().trim().max(40).optional(),
    proofNote: z.string().trim().max(500).optional(),
    referralCode: z.string().trim().max(40).optional(),
    marketingConsent: z.boolean().optional(),
  }),
});

export const updateCustomerProfileSchema = z.object({
  body: z
    .object({
      fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
      phone: z.string().trim().max(40).optional(),
      countryCode: z.string().trim().min(2).max(10).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Please provide at least one field to update.',
    }),
});

export const reviewWalletDepositSchema = z.object({
  params: z.object({
    depositId: z.string().trim().min(3, 'Deposit ID is required'),
  }),
  body: z
    .object({
      action: z.enum(['approve', 'reject']),
      rejectionReason: z.string().trim().max(500).optional(),
    })
    .refine((d) => d.action === 'approve' || Boolean(d.rejectionReason && d.rejectionReason.trim()), {
      message: 'A rejection reason is required when rejecting a deposit.',
      path: ['rejectionReason'],
    }),
});
