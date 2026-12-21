import { Router } from 'express';
import { walletController } from '../controllers';
import { createRateLimiter, requireAuth, validate } from '../middlewares';
import {
  fundLocalWalletSchema,
  submitUsdtDepositSchema,
  updateCustomerProfileSchema,
  verifyLocalWalletParamSchema,
  walletPurchaseSchema,
} from '../validations';

const router = Router();
const walletMutationLimiter = createRateLimiter(15 * 60 * 1000, 40, 'wallet-mut');

router.use('/wallet', requireAuth);

router.get('/wallet/me', walletController.getSummary);
router.get('/wallet/dashboard', walletController.getDashboard);
router.patch(
  '/wallet/profile',
  walletMutationLimiter,
  validate(updateCustomerProfileSchema),
  walletController.updateProfile
);
router.post(
  '/wallet/fund/local',
  walletMutationLimiter,
  validate(fundLocalWalletSchema),
  walletController.fundLocalWallet
);
router.get(
  '/wallet/verify/local/:reference',
  walletMutationLimiter,
  validate(verifyLocalWalletParamSchema),
  walletController.verifyLocalWallet
);
router.post(
  '/wallet/fund/usdt',
  walletMutationLimiter,
  validate(submitUsdtDepositSchema),
  walletController.submitUsdtDeposit
);
router.post(
  '/wallet/purchase',
  walletMutationLimiter,
  validate(walletPurchaseSchema),
  walletController.purchaseWithWallet
);

export default router;
