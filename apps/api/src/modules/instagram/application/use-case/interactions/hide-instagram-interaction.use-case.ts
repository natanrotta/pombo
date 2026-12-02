import { inject, injectable } from "tsyringe";
import type { InstagramInteractionDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import { ConflictError, ForbiddenError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Hides a comment from everybody but who wrote it, or shows it again. */
@injectable()
export class HideInstagramInteractionUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.InstagramInteractionsRepository)
    private readonly interactions: IInstagramInteractionsRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    interactionId: string,
    hidden: boolean,
    /** Hiding is a public action on a post. */
    allowedRecipients: string[] = [],
  ): Promise<InstagramInteractionDTO> {
    const credentials = await this.instagram.credentials(accountId, deviceId);
    if (allowedRecipients.length > 0) {
      throw new ForbiddenError(
        "This token may not moderate comments",
        undefined,
        ErrorCodes.RECIPIENT_NOT_ALLOWED,
      );
    }
    const interaction = await this.interactions.find(deviceId, interactionId);
    if (!interaction) {
      throw new NotFoundError(
        "Interaction not found",
        undefined,
        ErrorCodes.NOT_FOUND,
      );
    }
    if (!interaction.canHide) {
      throw new ConflictError(
        "Only a comment on a post can be hidden",
        undefined,
        ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
      );
    }
    await this.instagram.call(credentials, (access) =>
      this.graph.hideComment(access, interaction.commentId!, hidden),
    );
    await this.interactions.setHidden(deviceId, interactionId, hidden);
    const updated = await this.interactions.find(deviceId, interactionId);
    return (updated ?? interaction).toJSON(new Date());
  }
}
