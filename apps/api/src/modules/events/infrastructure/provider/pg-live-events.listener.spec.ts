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
