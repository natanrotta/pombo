import { randomUUID } from "node:crypto";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

/** Long enough to pick from a list, short enough not to keep a secret around. */
export const SEALED_SESSION_TTL_SECONDS = 15 * 60;

/**
 * A secret kept for a few minutes under a random id, sealed for the account
 * that asked: another account's id opens nothing. For a token that the browser
 * must not hold, between two requests of the same flow.
 */
export class SealedSession {
  constructor(
    private readonly cache: ICacheProvider,
    private readonly cipher: IContentCipher,
    /** `official-signup`. */
    private readonly prefix: string,
    private readonly ttlSeconds = SEALED_SESSION_TTL_SECONDS,
  ) {}

  private key(accountId: string, id: string): string {
    return `${this.prefix}:${accountId}:${id}`;
  }

  private context(accountId: string): string {
    return `${this.prefix}:${accountId}`;
  }

  async save(accountId: string, secret: string): Promise<string> {
    const id = randomUUID();
    const sealed = this.cipher.seal(this.context(accountId), secret);
    await this.cache.set(
      this.key(accountId, id),
      JSON.stringify(sealed),
      this.ttlSeconds,
    );
    return id;
  }

  /** Null when it expired, never existed or is another account's. */
  async read(accountId: string, id: string): Promise<string | null> {
    const sealed = await this.cache.get<string>(this.key(accountId, id));
    if (typeof sealed !== "string") return null;
    return this.cipher.open(this.context(accountId), sealed);
  }

  async forget(accountId: string, id: string): Promise<void> {
    await this.cache.delete(this.key(accountId, id));
  }
}
