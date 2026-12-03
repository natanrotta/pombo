import { parseLiveNotice } from "./pg-live-events.listener";

describe("parseLiveNotice", () => {
  it("reads the notice of a trigger", () => {
    expect(
      parseLiveNotice(
        '{"a":"acc","t":"message.created","d":"dev","c":"chat","m":"msg"}',
      ),
    ).toEqual({
      accountId: "acc",
      event: {
        type: "message.created",
        deviceId: "dev",
        chatId: "chat",
        messageId: "msg",
      },
    });
  });

  it("reads which way a new message went, and only for a new message", () => {
    const parse = (payload: string) => parseLiveNotice(payload)?.event;
    expect(
      parse('{"a":"acc","t":"message.created","d":"dev","m":"msg","r":"in"}')
        ?.direction,
    ).toBe("inbound");
    expect(
      parse('{"a":"acc","t":"message.created","d":"dev","m":"msg","r":"out"}')
        ?.direction,
    ).toBe("outbound");
    expect(
      parse('{"a":"acc","t":"message.created","d":"dev","r":"sideways"}'),
    ).not.toHaveProperty("direction");
    expect(
      parse('{"a":"acc","t":"message.updated","d":"dev","r":"in"}'),
    ).not.toHaveProperty("direction");
  });

  it("leaves out the ids the notice does not have", () => {
    expect(
      parseLiveNotice('{"a":"acc","t":"device.updated","d":"dev"}')?.event,
    ).toEqual({
      type: "device.updated",
      deviceId: "dev",
      chatId: null,
      messageId: null,
    });
  });

  it("reads the numbers of an import", () => {
    expect(
      parseLiveNotice(
        '{"a":"acc","t":"history_sync.progress","d":"dev","s":{"id":"s-1","status":"RUNNING","done":3,"total":10}}',
      )?.event,
    ).toEqual({
      type: "history_sync.progress",
      deviceId: "dev",
      chatId: null,
      messageId: null,
      historySync: {
        id: "s-1",
        status: "RUNNING",
        done: 3,
        total: 10,
        errorCode: null,
      },
    });
  });

  it.each([
    ["no numbers", '{"a":"acc","t":"history_sync.progress","d":"dev"}'],
    [
      "an unknown status",
      '{"a":"acc","t":"history_sync.progress","d":"dev","s":{"id":"s","status":"LOST","done":0,"total":0}}',
    ],
    [
      "a negative count",
      '{"a":"acc","t":"history_sync.progress","d":"dev","s":{"id":"s","status":"DONE","done":-1,"total":0}}',
    ],
  ])("refuses an import with %s", (_case, payload) => {
    expect(parseLiveNotice(payload)).toBeNull();
  });

  it.each([
    ["not JSON", "{"],
    ["not an object", '"x"'],
    ["null", "null"],
    ["no account", '{"t":"chat.updated","d":"dev"}'],
    ["an unknown type", '{"a":"acc","t":"chat.deleted","d":"dev"}'],
    ["no device", '{"a":"acc","t":"chat.updated"}'],
    ["an empty account", '{"a":"","t":"chat.updated","d":"dev"}'],
  ])("refuses %s", (_case, payload) => {
    expect(parseLiveNotice(payload)).toBeNull();
  });
});
