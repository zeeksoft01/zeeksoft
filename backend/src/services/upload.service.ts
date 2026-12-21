import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';

const parseCloudinaryUrl = (url: string): { cloudName: string; apiKey: string; apiSecret: string } | null => {
  if (!url) return null;
  const match = url.match(/^cloudinary:\/\/([^:]+):([^@]+)@([^/?]+)$/i);
  if (!match) return null;
  return {
    apiKey: decodeURIComponent(match[1]),
    apiSecret: decodeURIComponent(match[2]),
    cloudName: decodeURIComponent(match[3]),
  };
};

const getCloudinaryCredentials = () => {
  const fromUrl = parseCloudinaryUrl(env.cloudinaryUrl);
  const cloudName = env.cloudinaryCloudName || fromUrl?.cloudName || '';
  const apiKey = env.cloudinaryApiKey || fromUrl?.apiKey || '';
  const apiSecret = env.cloudinaryApiSecret || fromUrl?.apiSecret || '';

  if (!cloudName || !apiKey || !apiSecret) {
    throw new ApiError(
      400,
      'Cloudinary is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET (or CLOUDINARY_URL) to your .env file or Secrets.'
    );
  }

  return { cloudName, apiKey, apiSecret };
};

const STATIC_PUBLIC_IMAGE_PATH_REGEX =
  /^\/product-logos\/[a-zA-Z0-9._-]+\.(svg|png|jpe?g|webp|gif|ico)$/i;

const extractCloudinaryErrorMessage = (err: unknown): string => {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object') {
    const obj = err as { message?: unknown; error?: { message?: unknown } };
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
    if (obj.error && typeof obj.error.message === 'string' && obj.error.message.trim()) {
      return obj.error.message.trim();
    }
  }
  return 'Unknown upload error';
};

export const uploadService = {
  async uploadToCloudinary(imageBase64: string, fileName?: string, subFolder?: string) {
    const trimmed = (imageBase64 || '').trim();
    if (!trimmed || trimmed.startsWith('/')) {
      throw new ApiError(
        400,
        'Invalid image data. Please select an image file to upload or provide a valid HTTPS URL.'
      );
    }

    const isDataUri = /^data:image\/[a-zA-Z0-9+.-]+;base64,/i.test(trimmed);
    const dataUri = isDataUri ? trimmed : `data:image/png;base64,${trimmed}`;

    const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials();

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });

    let cleanOriginal = 'asset';
    if (fileName) {
      cleanOriginal =
        fileName
          .replace(/\.[^/.]+$/, '')
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .substring(0, 32) || 'asset';
    }

    const folder = subFolder
      ? `${env.cloudinaryFolder}/${subFolder.replace(/^\/+|\/+$/g, '')}`
      : env.cloudinaryFolder;
    const publicId = `${cleanOriginal}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    try {
      const result = await cloudinary.uploader.upload(dataUri, {
        folder,
        public_id: publicId,
        resource_type: 'image',
        overwrite: false,
      });

      return {
        url: result.secure_url,
        publicId: result.public_id,
        fileName: result.original_filename || publicId,
        sizeBytes: result.bytes,
        format: result.format,
        width: result.width,
        height: result.height,
      };
    } catch (err: unknown) {
      const msg = extractCloudinaryErrorMessage(err);
      throw new ApiError(502, `Cloudinary upload failed: ${msg}`);
    }
  },

  async resolveCloudinaryImageUrl(
    value: string,
    options?: { fileName?: string; folder?: string }
  ): Promise<string> {
    const trimmed = (value || '').trim();
    if (!trimmed) return '';

    if (trimmed.startsWith('/uploads/')) {
      throw new ApiError(
        400,
        'Local /uploads paths are disabled. Please upload the image via Cloudinary or provide an HTTPS URL.'
      );
    }

    if (STATIC_PUBLIC_IMAGE_PATH_REGEX.test(trimmed) && !trimmed.includes('..')) {
      return trimmed;
    }

    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }

    if (trimmed.startsWith('/')) {
      throw new ApiError(
        400,
        'Invalid local image path. Please upload an image, choose an official brand logo preset, or provide an HTTPS URL.'
      );
    }

    const uploaded = await this.uploadToCloudinary(trimmed, options?.fileName, options?.folder);
    return uploaded.url;
  },
};
