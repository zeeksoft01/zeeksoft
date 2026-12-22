import { Router } from 'express';
import { tutorialController } from '../controllers/tutorial.controller';
import { requireAdmin } from '../middlewares';

const router = Router();

// Public published tutorials for homepage gallery
router.get('/tutorials', tutorialController.listPublic);

// Admin CRUD for managing homepage tutorial videos
router.get('/admin/tutorials', requireAdmin, tutorialController.listAdmin);
router.post('/admin/tutorials/preview', requireAdmin, tutorialController.preview);
router.post('/admin/tutorials', requireAdmin, tutorialController.create);
router.put('/admin/tutorials/:id', requireAdmin, tutorialController.update);
router.delete('/admin/tutorials/:id', requireAdmin, tutorialController.remove);

export default router;
