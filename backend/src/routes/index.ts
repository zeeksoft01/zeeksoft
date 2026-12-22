import { Router } from 'express';
import healthRoutes from './health.routes';
import storeRoutes from './store.routes';
import orderRoutes from './order.routes';
import paymentRoutes from './payment.routes';
import affiliateRoutes from './affiliate.routes';
import adminRoutes from './admin.routes';
import authRoutes from './auth.routes';
import emailRoutes from './email.routes';
import deliveryRoutes from './delivery.routes';
import walletRoutes from './wallet.routes';
import utilsRoutes from './utils.routes';
import tutorialRoutes from './tutorial.routes';

const apiRouter = Router();

apiRouter.use(healthRoutes);
apiRouter.use(authRoutes);
apiRouter.use(walletRoutes);
apiRouter.use(storeRoutes);
apiRouter.use(orderRoutes);
apiRouter.use(paymentRoutes);
apiRouter.use(affiliateRoutes);
apiRouter.use(emailRoutes);
apiRouter.use(deliveryRoutes);
apiRouter.use(utilsRoutes);
apiRouter.use(tutorialRoutes);
apiRouter.use(adminRoutes);

export default apiRouter;

