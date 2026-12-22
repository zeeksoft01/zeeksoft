import { Router, Request, Response } from 'express';
import { fetchWebsiteMetadata } from '../services/urlMetadata.service';

const router = Router();

// Lightweight per-IP rate limiter (30 requests per minute)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 1000;

router.get('/utils/url-metadata', async (req: Request, res: Response) => {
  const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
  const now = Date.now();
  const bucket = rateBuckets.get(clientIp);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(clientIp, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    bucket.count += 1;
    if (bucket.count > RATE_LIMIT) {
      res.status(429).json({
        success: false,
        error: 'Too many link preview requests. Please wait a moment and try again.',
      });
      return;
    }
  }

  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ success: false, error: 'Missing url query parameter.' });
    return;
  }

  try {
    const metadata = await fetchWebsiteMetadata(rawUrl);
    res.json({ success: true, metadata });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to fetch website metadata.';
    res.status(400).json({ success: false, error: message });
  }
});

export default router;
