/** Where a file uploaded for a device is kept. The device is part of the path, so
 *  a device can only send its own files. */
export const instagramMediaKey = (deviceId: string, mediaId: string): string =>
  `instagram/${deviceId}/${mediaId}`;

/** Files of Instagram are only kept until they leave: a day is plenty. */
export const INSTAGRAM_MEDIA_URL_SECONDS = 60 * 60;
