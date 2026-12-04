import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type { WebhookItem } from "@modules/whatsapp-official/domain/value-object/webhook-payload";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { RetryLater } from "@shared/util/retry-later";

/** `unknown`: it is about one of our messages, or a person, that is not saved
 *  yet, and may be in a moment. */
type Outcome = "done" | "unknown";

/**
 * Applies what a webhook of Meta's says, while Meta waits for its answer. Each
 * item is on its own: one that fails does not stop the others, and the first
 * failure is raised at the end, so Meta sends everything again. Repeating an
 * item changes nothing, in any order.
 */
@injectable()
export class ApplyWebhookUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialInboxRepository)
    private readonly inbox: IOfficialInboxRepository,
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MessageTemplatesRepository)
    private readonly templates: IMessageTemplatesRepository,
    @inject(DI_TOKENS.StartTemplateSyncService)
    private readonly sync: StartTemplateSyncService,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
    @inject(DI_TOKENS.RetryLater)
    private readonly retries: RetryLater,
  ) {}

  async execute(items: WebhookItem[]): Promise<void> {
    const errors: unknown[] = [];
    for (const item of items) {
      try {
        if ((await this.apply(item)) === "unknown") this.applyLater(item);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw errors[0];
  }

  /**
   * Meta is not made to wait, nor to send it again: the item alone is tried a
   * few more times, in memory. Most of them are never known, such as the
   * status of what another system sent from the same number, so it is then
   * given up without a word, and a restart loses it.
   */
  private applyLater(item: WebhookItem): void {
    this.retries.schedule(async () => {
      try {
        return (await this.apply(item)) !== "unknown";
      } catch (error) {
        this.logger.warn(
          {
            kind: item.kind,
            error: error instanceof Error ? error.name : "unknown",
          },
          "an item of a webhook could not be applied again",
        );
        return false;
      }
    });
  }

  private async apply(item: WebhookItem): Promise<Outcome> {
    switch (item.kind) {
      case "invalid":
        // Meta sending it again would not fix it: the reader needs a fix.
        this.logger.error(
          { field: item.field },
          "an item of a webhook cannot be read",
        );
        return "done";

      case "account":
        await this.accounts.requestHealthChecksInternal(item.wabaId);
        return "done";

      case "template":
        await this.templates.applyChange(
          item.wabaId,
          item.metaTemplateId,
          item.change,
        );
        return "done";

      case "template-content": {
        const id = await this.accounts.findAccountByWabaInternal(item.wabaId);
        if (id) await this.sync.startAfter(id);
        return "done";
      }

      case "message":
      case "reaction":
      case "status":
      case "identity":
        return this.applyToNumber(item);
    }
  }

  private async applyToNumber(
    item: Extract<WebhookItem, { phoneNumberId: string }>,
  ): Promise<Outcome> {
    const target = await this.accounts.findByPhoneNumberInternal(
      item.phoneNumberId,
    );
    // Not a number of Pingo's.
    if (!target) return "done";
    await this.accounts.markWebhookReceivedInternal(
      target.deviceId,
      new Date(),
    );
    switch (item.kind) {
      case "message":
        await this.inbox.saveInbound(target, item.message);
        return "done";
      case "reaction":
        await this.inbox.saveReaction(target, item.reaction);
        return "done";
      case "identity":
        return (await this.inbox.changeIdentity(target.deviceId, item.change))
          ? "done"
          : "unknown";
      case "status":
        return (await this.inbox.applyStatus(target.deviceId, item.update))
          ? "done"
          : "unknown";
    }
  }
}
