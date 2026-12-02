import type { ClaimedMessage } from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import type { OfficialOutgoing } from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { mockOfficialOutboxRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import {
  makeClaimed,
  makeCredentials,
} from "@modules/whatsapp-official/test/official.factory";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { SendOutboxUseCase } from "./send-outbox.use-case";

const NOW = new Date("2025-01-01T12:00:00Z");
const inMs = (ms: number): Date => new Date(NOW.getTime() + ms);
const template: OfficialOutgoing = {
  type: "template",
  template: { name: "t", language: { code: "pt_BR" }, components: [] },
};

function setup(...messages: ClaimedMessage[]) {
  const context = makeOfficialContext();
  const outbox = mockOfficialOutboxRepository();
  for (const message of messages) {
    outbox.claimNext.mockResolvedValueOnce(message);
  }
  const sut = new SendOutboxUseCase(
    outbox,
    context.accounts,
    context.meta,
    context.official,
  );
  return { ...context, outbox, execute: () => sut.execute("chat-1") };
}

/** What can happen to a message. Exactly one of them has to. */
function endings({ outbox }: ReturnType<typeof setup>) {
  return {
    complete: outbox.complete.mock.calls.length,
    reschedule: outbox.reschedule.mock.calls.length,
    fail: outbox.fail.mock.calls.length,
    uncertain: outbox.markUncertain.mock.calls.length,
  };
}
const NONE = { complete: 0, reschedule: 0, fail: 0, uncertain: 0 };

describe("SendOutboxUseCase", () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sends nothing when nothing is due, and says when it will be", async () => {
    const { execute, outbox, meta } = setup();
    outbox.nextAttemptAt.mockResolvedValue(inMs(4000));

    await expect(execute()).resolves.toEqual(inMs(4000));
    expect(outbox.claimNext).toHaveBeenCalledExactlyOnceWith(
      "chat-1",
      NOW,
      inMs(60_000),
    );
    expect(meta.calls).toEqual([]);
  });

  it("sends everything that waits, in order, with our id in each one", async () => {
    const first = makeClaimed({}, NOW);
    const second = makeClaimed({ outgoing: template }, NOW);
    const context = setup(first, second);
    const { execute, meta, outbox } = context;

    await expect(execute()).resolves.toBeNull();

    const to = { phone: "5511988887777" };
    expect(meta.callsTo("send")).toEqual([
      ["meta-token", "200", to, first.outgoing, first.id],
      ["meta-token", "200", to, second.outgoing, second.id],
    ]);
    const sent = {
      waMessageId: "wamid.sent",
      phone: "5511988887777",
      bsuid: "BR.1",
    };
    expect(outbox.complete.mock.calls).toEqual([
      [first, sent],
      [second, sent],
    ]);
    expect(endings(context)).toEqual({ ...NONE, complete: 2 });
  });

  it("sends every kind to Meta as it was saved", async () => {
    const kinds: OfficialOutgoing[] = [
      { type: "video", video: { id: "900", caption: "Olha" } },
      { type: "sticker", sticker: { id: "901" } },
      { type: "location", location: { latitude: 1, longitude: 2 } },
      {
        type: "contacts",
        contacts: [{ name: { formatted_name: "Ana", first_name: "Ana" } }],
      },
      {
        type: "interactive",
        interactive: {
          type: "cta_url",
          body: { text: "Pedido" },
          action: {
            name: "cta_url",
            parameters: { display_text: "Ver", url: "https://x.test/p" },
          },
        },
      },
      { type: "reaction", reaction: { message_id: "wamid.in", emoji: "" } },
    ];
    const context = setup(
      ...kinds.map((outgoing) => makeClaimed({ outgoing }, NOW)),
    );
    await context.execute();
    expect(context.meta.callsTo("send").map(([, , , sent]) => sent)).toEqual(
      kinds,
    );
    expect(endings(context)).toEqual({ ...NONE, complete: kinds.length });
  });

  it("uses a BSUID only when there is no phone", async () => {
    const { execute, meta } = setup(
      makeClaimed({ to: { phone: null, bsuid: "BR.1" } }, NOW),
      makeClaimed({ to: { phone: "5511988887777", bsuid: null } }, NOW),
    );
    await execute();
    expect(meta.callsTo("send").map(([, , to]) => to)).toEqual([
      { bsuid: "BR.1" },
      { phone: "5511988887777" },
    ]);
  });

  it("does nothing when the device was deleted meanwhile", async () => {
    const context = setup(makeClaimed({}, NOW));
    context.accounts.findCredentialsInternal.mockResolvedValue(null);
    await context.execute();
    expect(context.meta.calls).toEqual([]);
    expect(endings(context)).toEqual(NONE);
  });

  it("a failure before the call leaves it waiting, not uncertain", async () => {
    const context = setup(makeClaimed({}, NOW));
    const error = new Error("no database");
    context.accounts.findCredentialsInternal.mockRejectedValue(error);
    await expect(context.execute()).rejects.toBe(error);
    expect(context.meta.calls).toEqual([]);
    expect(endings(context)).toEqual({ ...NONE, reschedule: 1 });
  });

  describe("checks it again before it leaves", () => {
    it.each<[string, Partial<ClaimedMessage>, string]>([
      ["the window closed", { windowClosesAt: inMs(-1) }, "window_closed"],
      [
        "the window is about to close",
        { windowClosesAt: inMs(60_000) },
        "window_closed",
      ],
      ["there is no window", { windowClosesAt: null }, "window_closed"],
      ["it waited for too long", { expiresAt: NOW }, "expired"],
      [
        "a template waited for too long",
        { outgoing: template, expiresAt: NOW, windowClosesAt: null },
        "expired",
      ],
      ["it cannot be opened", { outgoing: null }, "unreadable"],
      [
        "it cannot be opened, with the window closed",
        { outgoing: null, windowClosesAt: null },
        "unreadable",
      ],
      [
        "nobody is there any more",
        { to: { phone: null, bsuid: null } },
        "unreadable",
      ],
    ])("and fails if %s", async (_name, overrides, reason) => {
      const message = makeClaimed(overrides, NOW);
      const context = setup(message);
      await context.execute();

      expect(context.meta.calls).toEqual([]);
      // Without a code: it was not Meta who said so.
      expect(context.outbox.fail).toHaveBeenCalledWith(
        message,
        { code: null, reason, details: null },
        NOW,
      );
      expect(endings(context)).toEqual({ ...NONE, fail: 1 });
    });

    it.each<[string, OfficialOutgoing]>([
      [
        "a reaction",
        {
          type: "reaction",
          reaction: { message_id: "wamid.in", emoji: "👍" },
        },
      ],
      [
        "buttons",
        {
          type: "interactive",
          interactive: {
            type: "button",
            body: { text: "Sim?" },
            action: {
              buttons: [{ type: "reply", reply: { id: "y", title: "Sim" } }],
            },
          },
        },
      ],
      [
        "a sticker",
        { type: "sticker", sticker: { link: "https://x.test/a.webp" } },
      ],
    ])(
      "fails %s whose window closed while it waited, before Meta",
      async (_name, outgoing) => {
        const message = makeClaimed(
          { outgoing, windowClosesAt: inMs(-1) },
          NOW,
        );
        const context = setup(message);
        await context.execute();
        expect(context.meta.calls).toEqual([]);
        expect(context.outbox.fail).toHaveBeenCalledWith(
          message,
          { code: null, reason: "window_closed", details: null },
          NOW,
        );
      },
    );

    it("but a template does not need the window", async () => {
      const context = setup(
        makeClaimed({ outgoing: template, windowClosesAt: null }, NOW),
      );
      await context.execute();
      expect(endings(context)).toEqual({ ...NONE, complete: 1 });
    });

    it("and a message that fails does not stop the next one", async () => {
      const context = setup(
        makeClaimed({ expiresAt: NOW }, NOW),
        makeClaimed({}, NOW),
      );
      await context.execute();
      expect(endings(context)).toEqual({ ...NONE, fail: 1, complete: 1 });
    });
  });

  describe("when Meta refuses it", () => {
    it.each([
      [1, 4_000],
      [2, 16_000],
      [3, 64_000],
      [4, 256_000],
      [5, 600_000],
      [60, 600_000],
    ])("for now, attempt %i waits %i ms", async (attempts, waitMs) => {
      vi.spyOn(Math, "random").mockReturnValue(0);
      const message = makeClaimed({ attempts }, NOW);
      const context = setup(message);
      context.meta.answer("send", new MetaApiError(131056, null));
      await context.execute();

      expect(context.outbox.reschedule).toHaveBeenCalledWith(
        message.id,
        inMs(waitMs),
      );
      expect(endings(context)).toEqual({ ...NONE, reschedule: 1 });
    });

    it("the ones that fail together do not come back together", async () => {
      vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0.5);
      const { execute, meta, outbox } = setup(
        makeClaimed({}, NOW),
        makeClaimed({}, NOW),
      );
      meta.answer(
        "send",
        new MetaApiError(130429, null),
        new MetaApiError(130429, null),
      );
      await execute();
      expect(outbox.reschedule.mock.calls.map(([, at]) => at)).toEqual([
        inMs(4000),
        inMs(4500),
      ]);
    });

    it.each([
      [4001, 1, 0],
      [4000, 0, 1],
      [1000, 0, 1],
    ])(
      "for now, with %i ms left: rescheduled %i times, failed %i",
      async (leftMs, reschedule, fail) => {
        vi.spyOn(Math, "random").mockReturnValue(0);
        const message = makeClaimed({ expiresAt: inMs(leftMs) }, NOW);
        const context = setup(message);
        context.meta.answer("send", new MetaApiError(131056, "Try later"));
        await context.execute();

        expect(endings(context)).toEqual({ ...NONE, reschedule, fail });
        if (fail === 1) {
          // Meta's reason, and not that it expired.
          expect(context.outbox.fail).toHaveBeenCalledWith(
            message,
            {
              code: 131056,
              reason: "rate_limited",
              details: "Try later",
            },
            NOW,
          );
        }
      },
    );

    it.each([
      [131026, "recipient_unavailable"],
      [131047, "window_closed"],
      [132001, "template_unavailable"],
      [999999, "unknown_error"],
      [null, "unknown_error"],
    ])("for good (%s), it fails with the reason", async (code, reason) => {
      const message = makeClaimed({}, NOW);
      const context = setup(message);
      context.meta.answer("send", new MetaApiError(code, "Details"));
      await context.execute();

      expect(context.outbox.fail).toHaveBeenCalledWith(
        message,
        { code, reason, details: "Details" },
        NOW,
      );
      expect(endings(context)).toEqual({ ...NONE, fail: 1 });
    });

    it("says when it was asked, and not when it answered", async () => {
      const context = setup(makeClaimed({}, NOW));
      vi.spyOn(context.meta, "send").mockImplementation(async () => {
        // The person may have written meanwhile, which opens the window again.
        vi.setSystemTime(inMs(5000));
        throw new MetaApiError(131047, null);
      });
      await context.execute();
      expect(context.outbox.fail.mock.calls[0]![2]).toEqual(NOW);
    });

    it("the device learns from it", async () => {
      const { execute, meta, accounts } = setup(makeClaimed({}, NOW));
      meta.answer("send", new MetaApiError(190, null));
      await execute();
      expect(accounts.setStatusInternal).toHaveBeenCalledWith(
        ["device-1", "device-2"],
        "CREDENTIALS_INVALID",
        "auth_invalid",
      );
    });

    it("a token that cannot be opened fails it, without a call", async () => {
      const context = setup(makeClaimed({}, NOW));
      context.accounts.findCredentialsInternal.mockResolvedValue(
        makeCredentials({ token: null }),
      );
      await context.execute();
      expect(context.meta.calls).toEqual([]);
      expect(context.outbox.fail.mock.calls[0]![1]).toMatchObject({
        reason: "auth_invalid",
      });
      expect(endings(context)).toEqual({ ...NONE, fail: 1 });
    });
  });

  describe("when Meta does not answer", () => {
    it("it waits if it certainly did not leave", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0);
      const message = makeClaimed({ attempts: 2 }, NOW);
      const context = setup(message);
      context.meta.answer("send", new MetaUnreachableError(false));
      await context.execute();

      expect(context.outbox.reschedule).toHaveBeenCalledWith(
        message.id,
        inMs(16_000),
      );
      expect(endings(context)).toEqual({ ...NONE, reschedule: 1 });
    });

    it("it is never sent again if it may have left", async () => {
      const message = makeClaimed({}, NOW);
      const context = setup(message);
      context.meta.answer("send", new MetaUnreachableError(true));
      await context.execute();

      expect(context.outbox.markUncertain).toHaveBeenCalledWith(
        message.id,
        "device-1",
      );
      expect(context.meta.callsTo("send")).toHaveLength(1);
      expect(endings(context)).toEqual({ ...NONE, uncertain: 1 });
    });

    it.each([1, 2, 131000, 131016, 133004])(
      "nor if it failed without refusing it: %i",
      async (code) => {
        const message = makeClaimed({}, NOW);
        const context = setup(message);
        context.meta.answer("send", new MetaApiError(code, "Try later"));
        await context.execute();
        expect(context.meta.callsTo("send")).toHaveLength(1);
        expect(endings(context)).toEqual({ ...NONE, uncertain: 1 });
      },
    );

    it("the next one is sent even so", async () => {
      const context = setup(makeClaimed({}, NOW), makeClaimed({}, NOW));
      context.meta.answer("send", new MetaUnreachableError(true));
      await context.execute();
      expect(endings(context)).toEqual({ ...NONE, uncertain: 1, complete: 1 });
    });
  });

  it("an error that nobody expected leaves it uncertain, and is reported", async () => {
    const context = setup(makeClaimed({}, NOW));
    const error = new TypeError("boom");
    context.meta.answer("send", error);
    await expect(context.execute()).rejects.toBe(error);
    expect(endings(context)).toEqual({ ...NONE, uncertain: 1 });
  });

  it("failing to save what Meta accepted is not a failure to send", async () => {
    const context = setup(makeClaimed({}, NOW));
    context.outbox.complete.mockRejectedValue(new Error("no database"));
    await expect(context.execute()).rejects.toThrow("no database");
    expect(context.meta.callsTo("send")).toHaveLength(1);
    expect(endings(context)).toEqual({ ...NONE, complete: 1 });
  });

  it("a chat with a lot to send lets the others go too", async () => {
    const { execute, outbox, meta } = setup();
    outbox.claimNext.mockImplementation(async () =>
      makeClaimed({}, new Date()),
    );
    outbox.nextAttemptAt.mockResolvedValue(NOW);
    const send = meta.send;
    vi.spyOn(meta, "send").mockImplementation(async (...args) => {
      vi.setSystemTime(Date.now() + 4000);
      return send(...args);
    });

    await expect(execute()).resolves.toEqual(NOW);
    expect(meta.send).toHaveBeenCalledTimes(3); // at 0, 4 and 8 seconds
  });
});
