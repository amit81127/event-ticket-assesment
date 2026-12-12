import { createHash } from 'node:crypto';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface CloudinaryUploadSignature {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
}

/**
 * Generates signed upload parameters for direct browser-to-Cloudinary uploads.
 * Signature format: sha1("folder=<folder>&timestamp=<ts><apiSecret>")
 */
export function createCloudinaryUploadSignature(
  config: CloudinaryConfig,
  nowMs: number,
  folder = 'event-tickets/events',
): CloudinaryUploadSignature {
  const timestamp = Math.floor(nowMs / 1000);
  const toSign = `folder=${folder}&timestamp=${String(timestamp)}${config.apiSecret}`;
  const signature = createHash('sha1').update(toSign).digest('hex');

  return {
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    timestamp,
    signature,
    folder,
  };
}
