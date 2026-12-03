import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type {
  IInstagramAccountsRepository,
  InstagramCredentials,
} from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { INSTAGRAM_WEBHOOK_FIELDS } from "@modules/instagram/domain/value-object/instagram-webhook";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A token of graph.instagram.com lasts 60 days, and can be refreshed after one.
 *  Once a week leaves a long margin, and few calls. */
const REFRESH_EVERY_MS = 7 * DAY_MS;

/** Asks Meta whether the token still reaches the account, and keeps a token of
 *  graph.instagram.com alive. */
@injectable()
export class CheckInstagramHealthUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
  ) {}

  async execute(deviceId: string, now = new Date()): Promise<void> {
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials) return; // deleted meanwhile
    try {
      const account = await this.instagram.call(
        credentials,
        (access) => this.graph.inspect(access.token, access.instagramId),
        { accountWide: true },
      );
      await this.accounts.saveHealthInternal(
        deviceId,
        { username: account.username },
        now,
      );
      if (credentials.status === "CREDENTIALS_INVALID") {
        await this.accounts.recoverInternal(deviceId);
      }
      await this.resubscribe(credentials);
      const isOld =
        now.getTime() - credentials.tokenChangedAt.getTime() > REFRESH_EVERY_MS;
      if (credentials.api === "INSTAGRAM" && isOld && credentials.token) {
        await this.accounts.refreshTokenInternal(
          deviceId,
          await this.graph.refreshToken(credentials.token),
          credentials.tokenChangedAt,
        );
      }
    } catch (error) {
      // What Meta said is already saved. Without an answer, the next check will
      // have one: neither is a job to run again.
      if (
        error instanceof InstagramApiError ||
        error instanceof InstagramUnreachableError
      ) {
        return;
      }
      throw error;
    }
  }

  /** The fields Pingo reads grow (`messaging_seen`): a device set up before
   *  gets them here. Meta takes the same list again as a no-op; a refusal
   *  says nothing of the token, so it only waits for the next check. */
  private async resubscribe({
    instagramId,
    api,
    token,
  }: InstagramCredentials): Promise<void> {
    if (!token) return;
    try {
      await this.graph.subscribe(
        { instagramId, api, token },
        INSTAGRAM_WEBHOOK_FIELDS,
      );
    } catch (error) {
      if (
        error instanceof InstagramApiError ||
        error instanceof InstagramUnreachableError
      ) {
        return;
      }
      throw error;
    }
  }
}
