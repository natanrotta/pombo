import { inject, injectable } from "tsyringe";
import type { QueueSummaryResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";

/** How much is waiting to be sent, and how much is waiting for a person. */
@injectable()
export class GetQueueSummaryUseCase {
  constructor(
    @inject(DI_TOKENS.OutboxRepository)
    private readonly outbox: IOutboxRepository,
  ) {}

  async execute(accountId: string): Promise<QueueSummaryResponseDTO> {
    return this.outbox.summarize(accountId);
  }
}
