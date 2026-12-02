import { mockQueueProvider } from "@test/mocks";
import { PermanentError } from "@shared/error";
import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";
import { TEMPLATE_FETCH_QUEUE } from "@modules/whatsapp-official/domain/value-object/official-queues";
import {
  mockMessageTemplatesRepository,
  mockOfficialInboxRepository,
} from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeSync } from "@modules/whatsapp-official/test/official.factory";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";
import { ProcessWebhookUseCase } from "./process-webhook.use-case";

const NOW = new Date("2025-01-01T12:00:00Z");
const WAIT_MS = 2 * 60 * 1000;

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
const payload = (...changes: object[]): string =>
  JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ id: "100", changes }],
  });

function setup(body: string, waitedMs = 0) {
  const { accounts, logger } = makeOfficialContext();
  const inbox = mockOfficialInboxRepository();
  const templates = mockMessageTemplatesRepository();
  const queues = mockQueueProvider();
  inbox.findPendingEvent.mockResolvedValue({
    payload: body,
    receivedAt: new Date(NOW.getTime() - waitedMs),
  });
  templates.startSync.mockResolvedValue({
    id: "sync-1",
    isNew: true,
    sync: makeSync(),
  });
  const sut = new ProcessWebhookUseCase(
    inbox,
    accounts,
    templates,
    new StartTemplateSyncService(templates, queues),
    logger,
  );
  return {
    accounts,
    inbox,
    templates,
    queues,
    logger,
    execute: () => sut.execute("event-1"),
  };
}

describe("ProcessWebhookUseCase", () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());

  const target = { accountId: "account-1", deviceId: "device-1" };

  it("does nothing with one that is already done", async () => {
    const { execute, inbox } = setup(payload());
    inbox.findPendingEvent.mockResolvedValue(null);
    await execute();
    expect(inbox.completeEvent).not.toHaveBeenCalled();
  });

  it("applies each thing to the device of its number", async () => {
    const { execute, inbox, accounts } = setup(
      payload(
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
    expect(inbox.completeEvent).toHaveBeenCalledExactlyOnceWith("event-1", NOW);
  });

  it("keeps a reaction on its message, never as a message", async () => {
    const { execute, inbox } = setup(
      payload(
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
    expect(inbox.completeEvent).toHaveBeenCalledExactlyOnceWith("event-1", NOW);
  });

  it("applies what is about the templates and the account", async () => {
    const { execute, inbox, accounts, templates, queues } = setup(
      payload(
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
    expect(inbox.completeEvent).toHaveBeenCalledOnce();
  });

  it("during an import, asks for another one instead", async () => {
    const { execute, templates, inbox } = setup(
      payload({ field: "message_template_components_update", value: {} }),
    );
    templates.requestAnotherSync.mockResolvedValue(true);
    await execute();
    expect(templates.requestAnotherSync).toHaveBeenCalledWith(
      "official-account-1",
    );
    expect(templates.startSync).not.toHaveBeenCalled();
    expect(inbox.completeEvent).toHaveBeenCalledOnce();
  });

  it("ignores the templates of an account that is not here", async () => {
    const { execute, inbox, accounts, templates } = setup(
      payload({ field: "message_template_components_update", value: {} }),
    );
    accounts.findAccountByWabaInternal.mockResolvedValue(null);
    await execute();
    expect(templates.startSync).not.toHaveBeenCalled();
    expect(inbox.completeEvent).toHaveBeenCalledOnce();
  });

  it("completes one that says nothing", async () => {
    const { execute, inbox } = setup(payload({ field: "flows", value: {} }));
    await execute();
    expect(inbox.completeEvent).toHaveBeenCalledOnce();
  });

  describe("failures", () => {
    it("one that fails does not stop the others, and all of it runs again", async () => {
      const { execute, inbox } = setup(
        payload(
          change({
            messages: [text("wamid.1"), text("wamid.2")],
            statuses: [status("wamid.3")],
          }),
        ),
      );
      inbox.saveInbound.mockRejectedValueOnce(new Error("no database"));

      await expect(execute()).rejects.toThrow("no database");
      expect(inbox.saveInbound).toHaveBeenCalledTimes(2);
      expect(inbox.applyStatus).toHaveBeenCalledOnce();
      expect(inbox.completeEvent).not.toHaveBeenCalled();
    });

    it("one that can be tried again comes before one that cannot be read", async () => {
      const { execute, inbox } = setup(
        payload(change({ messages: [null, text("wamid.1")] })),
      );
      inbox.saveInbound.mockRejectedValueOnce(new Error("no database"));
      await expect(execute()).rejects.toThrow("no database");
    });

    it("what cannot be read needs a fix, after everything else is done", async () => {
      const { execute, inbox, logger } = setup(
        payload(
          change({
            messages: [{ ...text("wamid.0"), id: 1 }, text("wamid.1")],
          }),
        ),
      );
      await expect(execute()).rejects.toBeInstanceOf(PermanentError);
      expect(inbox.saveInbound).toHaveBeenCalledOnce();
      expect(inbox.completeEvent).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledWith(
        { field: "messages" },
        expect.any(String),
      );
      expect(loggedText(logger)).not.toMatch(/segredo|5511988887777/);
    });

    it.each([
      ["still sealed", "v1.segredo"],
      ["not JSON", "segredo {"],
      ["not a webhook of ours", JSON.stringify({ object: "instagram" })],
    ])("never works with a body that is %s", async (_name, body) => {
      const { execute, inbox } = setup(body);
      const error = await execute().catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(PermanentError);
      expect((error as Error).message).not.toContain("segredo");
      expect(inbox.completeEvent).not.toHaveBeenCalled();
    });
  });

  describe("what Pingo does not know yet", () => {
    it("is waited for, even next to something that cannot be read", async () => {
      const body = payload(
        change({ messages: [null] }),
        change({ messages: [text("wamid.1")] }, "999"),
      );
      for (const [waitedMs, fails] of [
        [0, false],
        [WAIT_MS, true],
      ] as const) {
        const { execute, accounts } = setup(body, waitedMs);
        accounts.findByPhoneNumberInternal.mockResolvedValue(null);
        const error = await execute().catch((reason: unknown) => reason);
        expect(error instanceof PermanentError).toBe(fails);
      }
    });

    const number = payload(
      change({ messages: [text("wamid.1")] }, "999"),
      change({ messages: [text("wamid.2")] }),
    );

    it.each([
      [0, 0],
      [WAIT_MS - 1, 0],
      [WAIT_MS, 1],
    ])(
      "after %i ms, a number: completed %i times",
      async (waitedMs, completed) => {
        const { execute, inbox, accounts } = setup(number, waitedMs);
        accounts.findByPhoneNumberInternal.mockImplementation(async (id) =>
          id === "200" ? target : null,
        );
        await execute();

        expect(accounts.markWebhookReceivedInternal).toHaveBeenCalledOnce();
        expect(inbox.saveInbound).toHaveBeenCalledExactlyOnceWith(
          target,
          expect.objectContaining({ waMessageId: "wamid.2" }),
        );
        expect(inbox.completeEvent).toHaveBeenCalledTimes(completed);
      },
    );

    it.each([
      [WAIT_MS - 1, 0],
      [WAIT_MS, 1],
    ])(
      "after %i ms, the message of a status: completed %i times",
      async (waitedMs, completed) => {
        const { execute, inbox } = setup(
          payload(change({ statuses: [status("wamid.1"), status("wamid.2")] })),
          waitedMs,
        );
        inbox.applyStatus.mockResolvedValueOnce(false);
        await execute();

        expect(inbox.applyStatus).toHaveBeenCalledTimes(2);
        expect(inbox.completeEvent).toHaveBeenCalledTimes(completed);
      },
    );
  });
});
