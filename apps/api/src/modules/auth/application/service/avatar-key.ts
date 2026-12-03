import { randomBytes } from "crypto";
import { extractS3Key } from "@shared/util/extract-s3-key";

/**
 * A fresh object key per upload (`avatars/<userId>.<random>.<ext>`): an
 * upload never shares a key with the photo it replaces, so deleting the old
 * one can never take the new one with it.
 */
export function newAvatarKey(userId: string, extension: string): string {
  return `avatars/${userId}.${randomBytes(8).toString("hex")}.${extension}`;
}

/**
 * The object key behind `url` when it is a photo this user uploaded, else
 * `null` — a Google picture URL or another user's file is never ours to delete.
 */
export function ownAvatarKey(userId: string, url: string): string | null {
  const key = extractS3Key(url);
  return key?.startsWith(`avatars/${userId}.`) ? key : null;
}
