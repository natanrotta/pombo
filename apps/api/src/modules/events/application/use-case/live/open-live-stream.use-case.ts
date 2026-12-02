import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type {
  ILiveEventsListener,
  LiveStream,
} from "@modules/events/domain/provider/live-events-listener.interface";
import { TooManyRequestsError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Per replica of the API. A tab holds one; past this, something is looping. */
export const MAX_LIVE_STREAMS_PER_ACCOUNT = 20;
/** Per replica, whatever the accounts: each holds a socket. */
export const MAX_LIVE_STREAMS = 5000;

/** Follows what changes in the chats and devices of the account. Returns how
 *  to stop. */
@injectable()
export class OpenLiveStreamUseCase {
  constructor(
    @inject(DI_TOKENS.LiveEventsListener)
    private readonly listener: ILiveEventsListener,
  ) {}

  execute(accountId: string, stream: LiveStream): () => void {
    if (
      this.listener.count(accountId) >= MAX_LIVE_STREAMS_PER_ACCOUNT ||
      this.listener.total() >= MAX_LIVE_STREAMS
    ) {
      throw new TooManyRequestsError(
        "Too many live streams open",
        undefined,
        ErrorCodes.TOO_MANY_REQUESTS,
      );
    }
    return this.listener.subscribe(accountId, stream);
  }
}
