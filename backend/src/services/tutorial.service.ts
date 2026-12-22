import crypto from 'crypto';
import { TutorialVideo } from '../types';
import { TutorialVideoModel } from '../models';
import { requireDatabaseConnection } from '../config/database';
import { parseYouTubeUrl } from '../utils/youtube';
import { ApiError } from '../utils/ApiError';
import { auditService } from './audit.service';

export interface YouTubePreview {
  videoId: string;
  youtubeUrl: string;
  thumbnailUrl: string;
  title: string;
  authorName?: string;
}

const stripId = (doc: TutorialVideo & { _id?: unknown }): TutorialVideo => {
  const { _id: _ignored, ...rest } = doc;
  return rest as TutorialVideo;
};

async function fetchYouTubeOEmbed(canonicalUrl: string): Promise<{ title?: string; thumbnailUrl?: string; authorName?: string }> {
  try {
    const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const res = await fetch(endpoint, {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return {};
    const data = (await res.json()) as {
      title?: string;
      thumbnail_url?: string;
      author_name?: string;
    };
    return {
      title: typeof data.title === 'string' ? data.title.trim().slice(0, 180) : undefined,
      thumbnailUrl:
        typeof data.thumbnail_url === 'string' && /^https:\/\/(i|img)\.ytimg\.com\/|^https:\/\/img\.youtube\.com\//i.test(data.thumbnail_url)
          ? data.thumbnail_url
          : undefined,
      authorName: typeof data.author_name === 'string' ? data.author_name.trim() : undefined,
    };
  } catch {
    return {};
  }
}

export const tutorialService = {
  async listPublished(): Promise<TutorialVideo[]> {
    try {
      const docs = await TutorialVideoModel.find({ isPublished: true })
        .sort({ displayOrder: 1, createdAt: -1 })
        .lean();
      return docs.map((d) => stripId(d as TutorialVideo & { _id?: unknown }));
    } catch {
      return [];
    }
  },

  async listAllAdmin(): Promise<TutorialVideo[]> {
    requireDatabaseConnection();
    const docs = await TutorialVideoModel.find({})
      .sort({ displayOrder: 1, createdAt: -1 })
      .lean();
    return docs.map((d) => stripId(d as TutorialVideo & { _id?: unknown }));
  },

  async previewYouTubeUrl(rawUrl: string): Promise<YouTubePreview> {
    const parsed = parseYouTubeUrl(rawUrl);
    if (!parsed) {
      throw new ApiError(400, 'Please enter a valid YouTube video URL (youtube.com/watch, youtu.be, shorts, or embed).');
    }
    const oembed = await fetchYouTubeOEmbed(parsed.canonicalUrl);
    return {
      videoId: parsed.videoId,
      youtubeUrl: parsed.canonicalUrl,
      thumbnailUrl: oembed.thumbnailUrl || parsed.thumbnailUrl,
      title: oembed.title || 'YouTube Tutorial Video',
      authorName: oembed.authorName,
    };
  },

  async createVideo(input: {
    youtubeUrl: string;
    title?: string;
    description?: string;
    displayOrder?: number;
    isPublished?: boolean;
  }): Promise<TutorialVideo> {
    requireDatabaseConnection();
    const parsed = parseYouTubeUrl(input.youtubeUrl);
    if (!parsed) {
      throw new ApiError(400, 'Please enter a valid YouTube video URL.');
    }

    const oembed = await fetchYouTubeOEmbed(parsed.canonicalUrl);
    const title = (input.title || '').trim() || oembed.title || 'Website Tutorial Video';
    const description = (input.description || '').trim().slice(0, 600);
    const count = await TutorialVideoModel.countDocuments({});
    const displayOrder =
      typeof input.displayOrder === 'number' && Number.isFinite(input.displayOrder)
        ? Math.max(0, Math.round(input.displayOrder))
        : count;
    const now = new Date().toISOString();

    const doc = await TutorialVideoModel.create({
      id: `tut-${crypto.randomBytes(5).toString('hex')}`,
      title: title.slice(0, 180),
      description,
      youtubeUrl: parsed.canonicalUrl,
      videoId: parsed.videoId,
      thumbnailUrl: oembed.thumbnailUrl || parsed.thumbnailUrl,
      displayOrder,
      isPublished: typeof input.isPublished === 'boolean' ? input.isPublished : true,
      createdAt: now,
      updatedAt: now,
    });

    await auditService.addLog(
      'Tutorial Video Added',
      `Added homepage YouTube tutorial "${title}" (${parsed.videoId})`,
      'Admin'
    );

    return doc.toJSON() as TutorialVideo;
  },

  async updateVideo(
    id: string,
    patch: {
      youtubeUrl?: string;
      title?: string;
      description?: string;
      displayOrder?: number;
      isPublished?: boolean;
    }
  ): Promise<TutorialVideo> {
    requireDatabaseConnection();
    const existing = await TutorialVideoModel.findOne({ id });
    if (!existing) {
      throw new ApiError(404, 'Tutorial video not found.');
    }

    if (typeof patch.youtubeUrl === 'string' && patch.youtubeUrl.trim()) {
      const parsed = parseYouTubeUrl(patch.youtubeUrl);
      if (!parsed) {
        throw new ApiError(400, 'Please enter a valid YouTube video URL.');
      }
      if (parsed.videoId !== existing.videoId) {
        const oembed = await fetchYouTubeOEmbed(parsed.canonicalUrl);
        existing.videoId = parsed.videoId;
        existing.youtubeUrl = parsed.canonicalUrl;
        existing.thumbnailUrl = oembed.thumbnailUrl || parsed.thumbnailUrl;
        if (!patch.title?.trim() && oembed.title) {
          existing.title = oembed.title.slice(0, 180);
        }
      }
    }

    if (typeof patch.title === 'string' && patch.title.trim()) {
      existing.title = patch.title.trim().slice(0, 180);
    }
    if (typeof patch.description === 'string') {
      existing.description = patch.description.trim().slice(0, 600);
    }
    if (typeof patch.displayOrder === 'number' && Number.isFinite(patch.displayOrder)) {
      existing.displayOrder = Math.max(0, Math.round(patch.displayOrder));
    }
    if (typeof patch.isPublished === 'boolean') {
      existing.isPublished = patch.isPublished;
    }

    existing.updatedAt = new Date().toISOString();
    await existing.save();

    await auditService.addLog(
      'Tutorial Video Updated',
      `Updated homepage tutorial "${existing.title}" (${existing.id})`,
      'Admin'
    );

    return existing.toJSON() as TutorialVideo;
  },

  async deleteVideo(id: string): Promise<boolean> {
    requireDatabaseConnection();
    const deleted = await TutorialVideoModel.findOneAndDelete({ id }).lean();
    if (!deleted) return false;
    await auditService.addLog(
      'Tutorial Video Deleted',
      `Deleted homepage tutorial "${deleted.title}" (${deleted.id})`,
      'Admin'
    );
    return true;
  },
};
