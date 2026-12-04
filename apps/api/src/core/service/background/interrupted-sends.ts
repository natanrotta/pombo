import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { logger } from "@core/http/logger";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";

export const INTERRUPTED_SENDS_INTERVAL_MS = 60_000;
/** Far past the longest call to Meta: a send still open lost its result. It
 *  also keeps the sends that another process is making right now. */
const STALE_MS = 2 * 60 * 1000;

/**
 * What a process that stopped left half done: a send to Meta is made by the
 * request that asked for it, so one that is still open long after was
 * interrupted. Nobody knows whether it left, and nothing sends it again: it
 * fails, and a person decides. It runs when the process starts, and again
 * later for what the process that died had just saved.
 */
export async function runInterruptedSends(): Promise<void> {
  const now = new Date();
  const before = new Date(now.getTime() - STALE_MS);
  const failed = await container
    .resolve<IConversationsRepository>(DI_TOKENS.ConversationsRepository)
    .failInterruptedSendsInternal(before, now);
  const replies = await container
    .resolve<IInstagramInteractionsRepository>(
      DI_TOKENS.InstagramInteractionsRepository,
    )
    .settleStaleRepliesInternal(before);
  if (failed + replies > 0) {
    logger.warn({ failed, replies }, "interrupted sends settled");
  }
}
