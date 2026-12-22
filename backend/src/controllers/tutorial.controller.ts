import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { tutorialService } from '../services/tutorial.service';

export const tutorialController = {
  listPublic: asyncHandler(async (_req: Request, res: Response) => {
    const videos = await tutorialService.listPublished();
    res.json({ success: true, videos });
  }),

  listAdmin: asyncHandler(async (_req: Request, res: Response) => {
    const videos = await tutorialService.listAllAdmin();
    res.json({ success: true, videos });
  }),

  preview: asyncHandler(async (req: Request, res: Response) => {
    const youtubeUrl = typeof req.body?.youtubeUrl === 'string' ? req.body.youtubeUrl : '';
    const preview = await tutorialService.previewYouTubeUrl(youtubeUrl);
    res.json({ success: true, preview });
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const { youtubeUrl, title, description, displayOrder, isPublished } = req.body || {};
    const video = await tutorialService.createVideo({
      youtubeUrl: String(youtubeUrl || ''),
      title: typeof title === 'string' ? title : undefined,
      description: typeof description === 'string' ? description : undefined,
      displayOrder: typeof displayOrder === 'number' ? displayOrder : Number(displayOrder),
      isPublished: typeof isPublished === 'boolean' ? isPublished : undefined,
    });
    res.status(201).json({ success: true, video });
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const { youtubeUrl, title, description, displayOrder, isPublished } = req.body || {};
    const video = await tutorialService.updateVideo(req.params.id, {
      youtubeUrl: typeof youtubeUrl === 'string' ? youtubeUrl : undefined,
      title: typeof title === 'string' ? title : undefined,
      description: typeof description === 'string' ? description : undefined,
      displayOrder:
        displayOrder !== undefined && Number.isFinite(Number(displayOrder))
          ? Number(displayOrder)
          : undefined,
      isPublished: typeof isPublished === 'boolean' ? isPublished : undefined,
    });
    res.json({ success: true, video });
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const ok = await tutorialService.deleteVideo(req.params.id);
    if (!ok) throw new ApiError(404, 'Tutorial video not found.');
    res.json({ success: true });
  }),
};
