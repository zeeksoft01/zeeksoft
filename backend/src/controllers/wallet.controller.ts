import { Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { walletService } from '../services';
import { getPublicAppUrl } from '../services/email.service';

const requireDbUserId = (req: AuthenticatedRequest): string => {
  if (!req.authUser || req.authUser.authType === 'env_master') {
    throw new ApiError(401, 'Please sign in with a registered customer account.');
  }
  return req.authUser._id;
};

export const walletController = {
  getSummary: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = requireDbUserId(req);
    const wallet = await walletService.getUserWalletSummary(userId);
    res.json({ success: true, wallet });
  }),

  getDashboard: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = requireDbUserId(req);
    const dashboard = await walletService.getCustomerDashboard(userId);
    res.json({ success: true, ...dashboard });
  }),

  updateProfile: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = requireDbUserId(req);
    const user = await walletService.updateCustomerProfile(userId, req.body);
    res.json({ success: true, user, message: 'Profile settings updated successfully.' });
  }),

  fundLocalWallet: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = requireDbUserId(req);
    const { amount, callbackUrl } = req.body as { amount: number; callbackUrl?: string };
    const safeOrigin = getPublicAppUrl().replace(/\/$/, '');
    let finalCallback = `${safeOrigin}/`;
    if (callbackUrl) {
      try {
        const parsed = new URL(callbackUrl);
        if (parsed.origin === safeOrigin) {
          finalCallback = callbackUrl;
        }
      } catch {
        // Fallback to site origin
      }
    }
    const result = await walletService.initializeLocalWalletPaystack(userId, amount, finalCallback);
    res.json(result);
  }),

  verifyLocalWallet: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = requireDbUserId(req);
    const result = await walletService.verifyLocalWalletPaystack(userId, req.params.reference);
    res.json(result);
  }),

  submitUsdtDeposit: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = requireDbUserId(req);
    const deposit = await walletService.submitUsdtDeposit(userId, req.body);
    res.status(201).json({
      success: true,
      deposit,
      message: 'USDT deposit proof submitted! It will remain pending until verified by an administrator.',
    });
  }),

  purchaseWithWallet: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = requireDbUserId(req);
    const result = await walletService.purchaseOrderWithWallet(userId, req.body);
    res.status(201).json({
      success: true,
      ...result,
      message: 'Order paid and confirmed instantly using your shopping wallet!',
    });
  }),
};
