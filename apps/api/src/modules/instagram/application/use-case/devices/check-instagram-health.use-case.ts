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
  InstagramPageAccessError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { INSTAGRAM_WEBHOOK_FIELDS } from "@modules/instagram/domain/value-object/instagram-webhook";

/** Asks Meta whether the token still reaches the account. A person asks for it
 *  on the device's page: nothing checks by the clock. */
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

  /** Whether Meta answered: a refusal and a silence are both false. */
  async execute(deviceId: string, now = new Date()): Promise<boolean> {
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials) return false; // deleted meanwhile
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
      if (!(await this.resubscribe(credentials))) {
        await this.accounts.setStatusInternal(
          deviceId,
          "CREDENTIALS_INVALID",
          "permission_missing",
        );
      } else if (credentials.status === "CREDENTIALS_INVALID") {
        await this.accounts.recoverInternal(deviceId);
      }
      return true;
    } catch (error) {
      // What Meta said is already saved, and without an answer nothing
      // changes: neither is a failure of ours.
      if (
        error instanceof InstagramApiError ||
        error instanceof InstagramUnreachableError
      ) {
        return false;
      }
      throw error;
    }
  }

  /** The fields Pingo reads grow (`messaging_seen`): a device set up before
   *  gets them here. Meta takes the same list again as a no-op; a refusal
   *  says nothing of the token, so it only waits for the next check. Only a
   *  Page that the login may not subscribe is false: Meta will never call
   *  about that account until somebody logs in again. */
  private async resubscribe({
    instagramId,
    api,
    token,
  }: InstagramCredentials): Promise<boolean> {
    if (!token) return true;
    try {
      await this.graph.subscribe(
        { instagramId, api, token },
        INSTAGRAM_WEBHOOK_FIELDS,
      );
      return true;
    } catch (error) {
      if (error instanceof InstagramPageAccessError) return false;
      if (
        error instanceof InstagramApiError ||
        error instanceof InstagramUnreachableError
      ) {
        return true;
      }
      throw error;
    }
  }
}
