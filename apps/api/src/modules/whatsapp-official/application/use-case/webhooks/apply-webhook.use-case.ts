import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { TemplateImportService } from "@modules/whatsapp-official/application/service/template-import.service";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type {
  IOfficialAccountsRepository,
  OfficialTarget,
} from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type { WebhookItem } from "@modules/whatsapp-official/domain/value-object/webhook-payload";
import { AppError, isTransientError } from "@shared/error";
import type { IErrorReporter } from "@shared/provider/error-reporter.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { RetryLater } from "@shared/util/retry-later";

/** `unknown`: it is about one of our messages, or a person, that is not saved
 *  yet, and may be in a moment. */
type Outcome = "done" | "unknown";
type NumberItem = Extract<WebhookItem, { phoneNumberId: string }>;
/** The device of a number of Meta's; null when it is not a number of Pingo's. */
type FindTarget = (phoneNumberId: string) => Promise<OfficialTarget | null>;

/**
 * Applies what a webhook of Meta's says, while Meta waits for its answer. Each
 * item is on its own, and one that fails does not stop the others. Only a
 * failure that may pass (`isTransientError`: the database or Meta not
 * answering now) is raised at the end, the first one, so Meta sends everything
 * again. One that would fail the same way every time is logged, reported and
 * skipped: Meta sending it again for days would fix nothing, and could end
 * with Meta turning the app's webhooks off, for every account. Repeating an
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
    @inject(DI_TOKENS.TemplateImportService)
    private readonly templateImport: TemplateImportService,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
    @inject(DI_TOKENS.RetryLater)
    private readonly retries: RetryLater,
    @inject(DI_TOKENS.ErrorReporter)
    private readonly reporter: IErrorReporter,
  ) {}

  async execute(items: WebhookItem[]): Promise<void> {
    const find = this.oncePerBatch();
    let transient: { error: unknown } | null = null;
    for (const item of items) {
      try {
        if ((await this.apply(item, find)) === "unknown") this.applyLater(item);
      } catch (error) {
        if (isTransientError(error)) transient ??= { error };
        else await this.skip(item, error, find);
      }
    }
    if (transient) throw transient.error;
  }

  /**
   * Each number of the batch is looked up once, and its device is marked as
   * reached by Meta once: a batch has many items of one number, and marking is
   * a write on the same row for each.
   */
  private oncePerBatch(): FindTarget {
    const found = new Map<string, Promise<OfficialTarget | null>>();
    return (phoneNumberId) => {
      let target = found.get(phoneNumberId);
      if (!target) {
        target = this.accounts
          .findByPhoneNumberInternal(phoneNumberId)
          .then(async (device) => {
            if (device) {
              await this.accounts.markWebhookReceivedInternal(
                device.deviceId,
                new Date(),
              );
            }
            return device;
          });
        found.set(phoneNumberId, target);
      }
      return target;
    };
  }

  /** Without what the item says: its kind, what failed and whose it is. */
  private async skip(
    item: WebhookItem,
    error: unknown,
    find: FindTarget,
  ): Promise<void> {
    const target =
      "phoneNumberId" in item
        ? await find(item.phoneNumberId).catch(() => null)
        : null;
    const context = {
      kind: item.kind,
      // The class: the errors of the app do not set a `name`.
      error: error instanceof Error ? error.constructor.name : "unknown",
      code: error instanceof AppError ? error.code : null,
      deviceId: target?.deviceId ?? null,
    };
    this.logger.error(
      context,
      "an item of a webhook can never be applied, and was skipped",
    );
    this.reporter.report(
      error,
      context,
      error instanceof AppError && error.statusCode < 500,
    );
  }

  /**
   * Meta is not made to wait, nor to send it again: the item alone is tried a
   * few more times, in memory. Most of them are never known, such as the
   * status of what another system sent from the same number, so it is then
   * given up without a word, and a restart loses it. One that already waits is
   * not scheduled again when Meta delivers it again.
   */
  private applyLater(item: WebhookItem): void {
    this.retries.schedule(async () => {
      try {
        const find: FindTarget = (phoneNumberId) =>
          this.accounts.findByPhoneNumberInternal(phoneNumberId);
        return (await this.apply(item, find)) !== "unknown";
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
    }, retryKey(item));
  }

  private async apply(item: WebhookItem, find: FindTarget): Promise<Outcome> {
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
        // In the background: Meta waits for the answer, not for the import.
        if (id) this.templateImport.importLater(id);
        return "done";
      }

      case "message":
      case "reaction":
      case "status":
      case "identity":
        return this.applyToNumber(item, find);
    }
  }

  private async applyToNumber(
    item: NumberItem,
    find: FindTarget,
  ): Promise<Outcome> {
    const target = await find(item.phoneNumberId);
    // Not a number of Pingo's.
    if (!target) return "done";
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

/** What makes two deliveries the same item that waits; only the kinds that
 *  may wait have one. */
function retryKey(item: WebhookItem): string | undefined {
  switch (item.kind) {
    case "status":
      return `status:${item.phoneNumberId}:${item.update.waMessageId}:${item.update.status}`;
    case "identity":
      return `identity:${item.phoneNumberId}:${item.change.previousBsuid}:${item.change.current.bsuid ?? ""}`;
    default:
      return undefined;
  }
}
