/**
 * Where the `DeviceRef` of a device is cached. Keyed by the id alone: the
 * account is checked against the caller after the read (R1). Every path that
 * deletes a device evicts it, whichever module owns the deletion:
 *
 * - `DELETE /devices/:id` (`CachedDevicesRepository.delete`);
 * - the official and the Instagram deletions (their use cases);
 * - the undo of a registration that failed at Meta (`register-official-device`,
 *   `register-instagram-device`) evicts nothing: the id was never returned,
 *   so no request could have cached it;
 * - deleting an account is a soft delete of the user (`softDelete`): no device
 *   goes, and no code path deletes an `account` row (its cascade would).
 *
 * A ref left behind anyway (an eviction that failed: the cache is fail-open)
 * is harmless until its TTL: ids are never reused, and every read after the
 * scope check is by the device's rows, which are gone.
 */
export const deviceRefCacheKey = (deviceId: string): string =>
  `device-ref:${deviceId}`;
