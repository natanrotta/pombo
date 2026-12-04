import { mockErrorReporter, mockQueueProvider } from "@test/mocks";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import {
  ConflictError,
  DatabaseUnavailableError,
  ErrorCodes,
} from "@shared/error";
import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";
import { TEMPLATE_FETCH_QUEUE } from "@modules/whatsapp-official/domain/value-object/official-queues";
import {
  readWebhook,
  type WebhookItem,
} from "@modules/whatsapp-official/domain/value-object/webhook-payload";
import {
  mockMessageTemplatesRepository,
  mockOfficialInboxRepository,
} from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeSync } from "@modules/whatsapp-official/test/official.factory";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";
import type { RetryLater } from "@shared/util/retry-later";
import { ApplyWebhookUseCase } from "./apply-webhook.use-case";

const NOW = new Date("2025-01-01T12:00:00Z");

const text = (id: string) => ({
  id,
  type: "text",
  timestamp: "1735732800",
  from: "5511988887777",
  text: { body: "segredo" },
});
const status = (id: string) => ({
  id,
  status: "read",
  timestamp: "1735732800",
});
const system = {
  ...text("wamid.system"),
  type: "system",
  system: { previous_user_id: "BR.1", user_id: "BR.2" },
};

const change = (value: object, phoneNumberId = "200") => ({
  field: "messages",
  value: { metadata: { phone_number_id: phoneNumberId }, ...value },
});
const items = (...changes: object[]): WebhookItem[] =>
  readWebhook({
    object: "whatsapp_business_account",
    entry: [{ id: "100", changes }],
  })!;

function setup(received: WebhookItem[]) {
  const { accounts, logger } = makeOfficialContext();
  const inbox = mockOfficialInboxRepository();
  const templates = mockMessageTemplatesRepository();
  const queues = mockQueueProvider();
  const retries = { schedule: vi.fn<RetryLater["schedule"]>() };
  const reporter = mockErrorReporter();
  templates.startSync.mockResolvedValue({
    id: "sync-1",
    isNew: true,
    sync: makeSync(),
  });
  const sut = new ApplyWebhookUseCase(
    inbox,
    accounts,
    templates,
    new StartTemplateSyncService(templates, queues),
    logger,
    retries as unknown as RetryLater,
    reporter,
  );
  return {
    accounts,
    inbox,
    templates,
    queues,
    logger,
    retries,
    reporter,
    execute: () => sut.execute(received),
  };
}

describe("ApplyWebhookUseCase", () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());

  const target = { accountId: "account-1", deviceId: "device-1" };

  it("applies each thing to the device of its number", async () => {
    const { execute, inbox, accounts } = setup(
      items(
        change({ messages: [text("wamid.1"), system] }),
        change({ statuses: [status("wamid.2")] }),
      ),
    );
    await execute();

    expect(accounts.findByPhoneNumberInternal).toHaveBeenCalledWith("200");
    expect(accounts.markWebhookReceivedInternal).toHaveBeenCalledWith(
      "device-1",
      NOW,
    );
    expect(inbox.saveInbound).toHaveBeenCalledExactlyOnceWith(
      target,
      expect.objectContaining({ waMessageId: "wamid.1" }),
    );
    expect(inbox.changeIdentity).toHaveBeenCalledExactlyOnceWith("device-1", {
      previousBsuid: "BR.1",
      current: { bsuid: "BR.2", phone: null },
    });
    expect(inbox.applyStatus).toHaveBeenCalledExactlyOnceWith(
      "device-1",
      expect.objectContaining({ waMessageId: "wamid.2", status: "READ" }),
    );
  });

  it("keeps a reaction on its message, never as a message", async () => {
    const { execute, inbox } = setup(
      items(
        change({
          messages: [
            {
              ...text("wamid.reaction"),
              type: "reaction",
              reaction: { message_id: "wamid.1", emoji: "👍" },
            },
          ],
        }),
      ),
    );
    await execute();
    expect(inbox.saveInbound).not.toHaveBeenCalled();
    expect(inbox.saveReaction).toHaveBeenCalledExactlyOnceWith(
      target,
      expect.objectContaining({ targetWaMessageId: "wamid.1", emoji: "👍" }),
    );
  });

  it("applies what is about the templates and the account", async () => {
    const { execute, accounts, templates, queues } = setup(
      items(
        {
          field: "message_template_quality_update",
          value: { message_template_id: 7, new_quality_score: "RED" },
        },
        { field: "message_template_components_update", value: {} },
        { field: "account_update", value: { event: "VERIFIED_ACCOUNT" } },
      ),
    );
    await execute();

    expect(templates.applyChange).toHaveBeenCalledExactlyOnceWith("100", "7", {
      quality: "RED",
    });
    expect(accounts.findAccountByWabaInternal).toHaveBeenCalledWith("100");
    expect(templates.startSync).toHaveBeenCalledWith("official-account-1", NOW);
    expect(queues.announce).toHaveBeenCalledWith(TEMPLATE_FETCH_QUEUE, {
      syncId: "sync-1",
      page: 0,
    });
    expect(accounts.requestHealthChecksInternal).toHaveBeenCalledWith("100");
    expect(accounts.findByPhoneNumberInternal).not.toHaveBeenCalled();
  });

  it("during an import, asks for another one instead", async () => {
    const { execute, templates } = setup(
      items({ field: "message_template_components_update", value: {} }),
    );
    templates.requestAnotherSync.mockResolvedValue(true);
    await execute();
    expect(templates.requestAnotherSync).toHaveBeenCalledWith(
      "official-account-1",
    );
    expect(templates.startSync).not.toHaveBeenCalled();
  });

  it("ignores the templates of an account that is not here", async () => {
    const { execute, accounts, templates } = setup(
      items({ field: "message_template_components_update", value: {} }),
    );
    accounts.findAccountByWabaInternal.mockResolvedValue(null);
    await execute();
    expect(templates.startSync).not.toHaveBeenCalled();
  });

  it("does nothing with what says nothing", async () => {
    const { execute, inbox, accounts, retries } = setup(
      items({ field: "flows", value: {} }),
    );
    await expect(execute()).resolves.toBeUndefined();
    expect(accounts.findByPhoneNumberInternal).not.toHaveBeenCalled();
    expect(inbox.saveInbound).not.toHaveBeenCalled();
    expect(retries.schedule).not.toHaveBeenCalled();
  });

  it("ignores what is about a number that is not ours", async () => {
    const { execute, inbox, accounts, retries } = setup(
      items(
        change(
          { messages: [text("wamid.1")], statuses: [status("wamid.3")] },
          "999",
        ),
        change({ messages: [text("wamid.2")] }),
      ),
    );
    accounts.findByPhoneNumberInternal.mockImplementation(async (id) =>
      id === "200" ? target : null,
    );
    await expect(execute()).resolves.toBeUndefined();

    expect(accounts.markWebhookReceivedInternal).toHaveBeenCalledOnce();
    expect(inbox.saveInbound).toHaveBeenCalledExactlyOnceWith(
      target,
      expect.objectContaining({ waMessageId: "wamid.2" }),
    );
    expect(inbox.applyStatus).not.toHaveBeenCalled();
    expect(retries.schedule).not.toHaveBeenCalled();
  });

  it("a batch looks each number up once, and marks each device once", async () => {
    const other = { accountId: "account-2", deviceId: "device-2" };
    const { execute, inbox, accounts } = setup(
      items(
        change({
          messages: [text("wamid.1"), text("wamid.2")],
          statuses: [status("wamid.3"), status("wamid.4")],
        }),
        change({ messages: [text("wamid.5"), text("wamid.6")] }, "201"),
        change({ messages: [text("wamid.7")] }, "999"),
      ),
    );
    accounts.findByPhoneNumberInternal.mockImplementation(async (id) =>
      id === "200" ? target : id === "201" ? other : null,
    );
    await execute();

    expect(inbox.saveInbound).toHaveBeenCalledTimes(4);
    expect(inbox.applyStatus).toHaveBeenCalledTimes(2);
    expect(
      accounts.findByPhoneNumberInternal.mock.calls.map(([id]) => id),
    ).toEqual(["200", "201", "999"]);
    expect(
      accounts.markWebhookReceivedInternal.mock.calls.map(([id]) => id),
    ).toEqual(["device-1", "device-2"]);
  });

  describe("failures", () => {
    it("one that may pass does not stop the others, and Meta sends all of it again", async () => {
      const { execute, inbox, reporter } = setup(
        items(
          change({
            messages: [text("wamid.1"), text("wamid.2")],
            statuses: [status("wamid.3")],
          }),
        ),
      );
      const failure = new DatabaseUnavailableError({ code: "P1001" });
      inbox.saveInbound.mockRejectedValueOnce(failure);

      await expect(execute()).rejects.toBe(failure);
      expect(inbox.saveInbound).toHaveBeenCalledTimes(2);
      expect(inbox.applyStatus).toHaveBeenCalledOnce();
      expect(reporter.report).not.toHaveBeenCalled();
    });

    it("the first failure that may pass is the one raised", async () => {
      const { execute, inbox } = setup(
        items(change({ messages: [text("wamid.1"), text("wamid.2")] })),
      );
      const first = new DatabaseUnavailableError();
      inbox.saveInbound
        .mockRejectedValueOnce(first)
        .mockRejectedValueOnce(new MetaApiError(4, null));
      await expect(execute()).rejects.toBe(first);
    });

    it("one that can be tried again is raised, even next to one that cannot be read", async () => {
      const { execute, inbox } = setup(
        items(change({ messages: [null, text("wamid.1")] })),
      );
      inbox.saveInbound.mockRejectedValueOnce(new DatabaseUnavailableError());
      await expect(execute()).rejects.toBeInstanceOf(DatabaseUnavailableError);
    });

    it.each([
      [
        "data the database refuses",
        () => new ConflictError("Unique constraint violation"),
        { error: "ConflictError", code: ErrorCodes.CONFLICT },
        true,
      ],
      [
        "a refusal of Meta's that asking again repeats",
        () => new MetaApiError(190, "o texto: segredo"),
        { error: "MetaApiError", code: ErrorCodes.META_REQUEST_FAILED },
        true,
      ],
      [
        "a fault of ours",
        () => new TypeError("5511988887777 segredo"),
        { error: "TypeError", code: null },
        false,
      ],
    ])(
      "%s is skipped: Meta gets its 200, and it is logged and reported without content",
      async (_name, error, named, expected) => {
        const { execute, inbox, logger, reporter } = setup(
          items(
            change({
              messages: [text("wamid.1"), text("wamid.2")],
              statuses: [status("wamid.3")],
            }),
          ),
        );
        const thrown = error();
        inbox.saveInbound.mockRejectedValueOnce(thrown);
        await expect(execute()).resolves.toBeUndefined();

        expect(inbox.saveInbound).toHaveBeenCalledTimes(2);
        expect(inbox.applyStatus).toHaveBeenCalledOnce();
        const context = { kind: "message", deviceId: "device-1", ...named };
        expect(logger.error).toHaveBeenCalledExactlyOnceWith(
          context,
          expect.any(String),
        );
        expect(reporter.report).toHaveBeenCalledExactlyOnceWith(
          thrown,
          context,
          expected,
        );
        expect(loggedText(logger)).not.toMatch(/segredo|5511988887777|wamid/);
      },
    );

    it.each([
      ["a limit of Meta's", () => new MetaApiError(4, null)],
      ["Meta down", () => new MetaApiError(131000, null)],
    ])("%s may pass: it is raised, not skipped", async (_name, error) => {
      const { execute, templates, reporter } = setup(
        items({ field: "message_template_components_update", value: {} }),
      );
      templates.startSync.mockRejectedValueOnce(error());
      await expect(execute()).rejects.toBeInstanceOf(MetaApiError);
      expect(reporter.report).not.toHaveBeenCalled();
    });

    it("something of the account that can never be applied is skipped, with no device", async () => {
      const { execute, accounts, logger, reporter } = setup(
        items({
          field: "account_update",
          value: { event: "VERIFIED_ACCOUNT" },
        }),
      );
      accounts.requestHealthChecksInternal.mockRejectedValueOnce(
        new TypeError("a fault"),
      );
      await expect(execute()).resolves.toBeUndefined();
      expect(logger.error).toHaveBeenCalledExactlyOnceWith(
        { kind: "account", error: "TypeError", code: null, deviceId: null },
        expect.any(String),
      );
      expect(reporter.report).toHaveBeenCalledOnce();
    });

    it("a number that cannot be looked up now makes Meta send it again, asked once", async () => {
      const { execute, accounts, inbox } = setup(
        items(change({ messages: [text("wamid.1"), text("wamid.2")] })),
      );
      accounts.findByPhoneNumberInternal.mockRejectedValue(
        new DatabaseUnavailableError(),
      );
      await expect(execute()).rejects.toBeInstanceOf(DatabaseUnavailableError);
      expect(inbox.saveInbound).not.toHaveBeenCalled();
      expect(accounts.findByPhoneNumberInternal).toHaveBeenCalledOnce();
    });

    it("what cannot be read is logged by its field, and Meta is not asked for it again", async () => {
      const { execute, inbox, logger, retries } = setup(
        items(
          change({
            messages: [{ ...text("wamid.0"), id: 1 }, text("wamid.1")],
          }),
        ),
      );
      await expect(execute()).resolves.toBeUndefined();
      expect(inbox.saveInbound).toHaveBeenCalledOnce();
      expect(logger.error).toHaveBeenCalledExactlyOnceWith(
        { field: "messages" },
        expect.any(String),
      );
      expect(loggedText(logger)).not.toMatch(/segredo|5511988887777/);
      expect(retries.schedule).not.toHaveBeenCalled();
    });
  });

  describe("what Pingo does not know yet", () => {
    /** What `RetryLater` would run later. */
    const again = (retries: ReturnType<typeof setup>["retries"]) =>
      retries.schedule.mock.calls.map(([attempt]) => attempt);

    it("the message of a status: Meta gets its answer, and only that status is tried again", async () => {
      const { execute, inbox, retries, accounts } = setup(
        items(
          change({
            messages: [text("wamid.0")],
            statuses: [status("wamid.1"), status("wamid.2")],
          }),
        ),
      );
      inbox.applyStatus.mockResolvedValueOnce(false);
      await expect(execute()).resolves.toBeUndefined();

      expect(inbox.applyStatus).toHaveBeenCalledTimes(2);
      expect(retries.schedule).toHaveBeenCalledOnce();

      // Still not here, and then here.
      inbox.applyStatus.mockResolvedValueOnce(false);
      const [attempt] = again(retries);
      await expect(attempt!()).resolves.toBe(false);
      await expect(attempt!()).resolves.toBe(true);

      expect(inbox.applyStatus).toHaveBeenCalledTimes(4);
      expect(inbox.applyStatus).toHaveBeenLastCalledWith(
        "device-1",
        expect.objectContaining({ waMessageId: "wamid.1" }),
      );
      expect(inbox.saveInbound).toHaveBeenCalledOnce();
      expect(accounts.findByPhoneNumberInternal).toHaveBeenCalledWith("200");
    });

    it("a change of id before the one it continues is tried again too", async () => {
      const { execute, inbox, retries } = setup(
        items(change({ messages: [system] })),
      );
      inbox.changeIdentity.mockResolvedValueOnce(false);
      await expect(execute()).resolves.toBeUndefined();
      expect(retries.schedule).toHaveBeenCalledOnce();

      await expect(again(retries)[0]!()).resolves.toBe(true);
      expect(inbox.changeIdentity).toHaveBeenCalledTimes(2);
    });

    it("is tried again even when something else failed", async () => {
      const { execute, inbox, retries } = setup(
        items(
          change({
            messages: [text("wamid.0")],
            statuses: [status("wamid.1")],
          }),
        ),
      );
      inbox.saveInbound.mockRejectedValueOnce(new DatabaseUnavailableError());
      inbox.applyStatus.mockResolvedValueOnce(false);
      await expect(execute()).rejects.toBeInstanceOf(DatabaseUnavailableError);
      expect(retries.schedule).toHaveBeenCalledOnce();
    });

    it("a status of a message Pingo never sent waits once, however often Meta delivers it", async () => {
      const { execute, inbox, retries } = setup(
        items(
          change({ statuses: [status("wamid.1"), status("wamid.2")] }),
          change({ statuses: [status("wamid.1")] }, "201"),
        ),
      );
      inbox.applyStatus.mockResolvedValue(false);
      await execute();
      // Meta sends the same webhook again.
      await execute();

      const keys = retries.schedule.mock.calls.map(([, key]) => key);
      expect(keys).toHaveLength(6);
      expect(keys.every((key) => typeof key === "string")).toBe(true);
      // One per message, status and number: the second delivery repeats them,
      // and `RetryLater` schedules nothing for a key that still waits.
      expect(new Set(keys).size).toBe(3);
      expect(keys.slice(3)).toEqual(keys.slice(0, 3));
    });

    it("a new attempt marks nothing: Meta did not call again", async () => {
      const { execute, inbox, retries, accounts } = setup(
        items(change({ statuses: [status("wamid.1")] })),
      );
      inbox.applyStatus.mockResolvedValueOnce(false);
      await execute();
      await expect(again(retries)[0]!()).resolves.toBe(true);
      expect(accounts.markWebhookReceivedInternal).toHaveBeenCalledOnce();
    });

    it("a new attempt that fails is not raised, and says nothing of what it had", async () => {
      const { execute, inbox, retries, logger } = setup(
        items(change({ statuses: [status("wamid.1")] })),
      );
      inbox.applyStatus.mockResolvedValueOnce(false);
      await execute();

      inbox.applyStatus.mockRejectedValueOnce(new TypeError("5511988887777"));
      await expect(again(retries)[0]!()).resolves.toBe(false);
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        { kind: "status", error: "TypeError" },
        expect.any(String),
      );
      expect(loggedText(logger)).not.toMatch(/5511988887777|wamid/);
    });

    it("the number of a device removed meanwhile ends the attempts", async () => {
      const { execute, inbox, retries, accounts } = setup(
        items(change({ statuses: [status("wamid.1")] })),
      );
      inbox.applyStatus.mockResolvedValueOnce(false);
      await execute();

      accounts.findByPhoneNumberInternal.mockResolvedValue(null);
      await expect(again(retries)[0]!()).resolves.toBe(true);
      expect(inbox.applyStatus).toHaveBeenCalledOnce();
    });
  });
});
