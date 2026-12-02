import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import {
  readWebhook,
  type WebhookItem,
} from "@modules/whatsapp-official/domain/value-object/webhook-payload";
import { PermanentError } from "@shared/error";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** How long something that Pingo does not know yet is waited for: a number being
 *  registered, a message whose id from Meta is still being saved, or a change of
 *  id before the one it continues. Most of them are never known, such as what
 *  another system sends from the same number, so it is short. */
const UNKNOWN_WAIT_MS = 2 * 60 * 1000;

type Outcome = "done" | "unknown" | "invalid";

/**
 * Applies a webhook of Meta's. Each item is on its own: one that fails does not
 * stop the others, and repeating one changes nothing, in any order. So a failure
 * just runs the whole event again.
 */
@injectable()
export class ProcessWebhookUseCase {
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
  ) {}

  async execute(eventId: string): Promise<void> {
    const event = await this.inbox.findPendingEvent(eventId);
    if (!event) return; // already done, by another job
    const items = this.read(event.payload);

    const outcomes = new Set<Outcome>();
    const errors: unknown[] = [];
    for (const item of items) {
      try {
        outcomes.add(await this.apply(item));
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw errors[0];
    const now = new Date();
    const waited = now.getTime() - event.receivedAt.getTime();
    // The sweep brings it back, until the wait is over.
    if (outcomes.has("unknown") && waited < UNKNOWN_WAIT_MS) return;
    // Everything else is done. This needs a fix, and then a redrive.
    if (outcomes.has("invalid")) {
      throw new PermanentError("A webhook has items that cannot be read");
    }
    await this.inbox.completeEvent(eventId, now);
  }

  private read(payload: string): WebhookItem[] {
    let body: unknown;
    try {
      body = JSON.parse(payload);
    } catch {
      throw new PermanentError("The webhook is not JSON");
    }
    const items = readWebhook(body);
    if (!items) throw new PermanentError("The webhook cannot be read");
    return items;
  }

  private async apply(item: WebhookItem): Promise<Outcome> {
    switch (item.kind) {
      case "invalid":
        this.logger.error(
          { field: item.field },
          "an item of a webhook cannot be read",
        );
        return "invalid";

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
    if (!target) return "unknown";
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
