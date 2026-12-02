import { metaErrorRule } from "@pingo/shared-types";
import { InstagramApiError, instagramErrorReason } from "./instagram-error";

describe("instagramErrorReason", () => {
  it.each([
    [10, 2534022, "reply_window_closed"],
    [10, 2018278, "reply_window_closed"],
    [10, 2534037, "not_thread_owner"],
    [10, null, "permission_missing"],
    [200, 2534041, "messages_access_disabled"],
    [200, 2018028, "app_review_required"],
    [200, null, "permission_missing"],
    [190, null, "auth_invalid"],
    [551, 1545041, "recipient_unavailable"],
    [100, 2534014, "recipient_unavailable"],
    [100, 2534025, "private_reply_unavailable"],
    [100, 2534029, "account_blocked"],
    [100, 2018008, "media_upload_failed"],
    [100, null, "invalid_request"],
    [613, 2534040, "rate_limited"],
    [4, null, "rate_limited"],
    [2, null, "meta_unavailable"],
    [999999, null, "unknown_error"],
  ] as const)("code %s / %s is %s", (code, subcode, reason) => {
    expect(instagramErrorReason(code, subcode)).toBe(reason);
  });

  it("a closed window never stops the device, and a dead token does", () => {
    expect(
      metaErrorRule(instagramErrorReason(10, 2534022)).device,
    ).toBeUndefined();
    expect(metaErrorRule(instagramErrorReason(190, null)).device).toBe(
      "CREDENTIALS_INVALID",
    );
    expect(metaErrorRule(instagramErrorReason(200, 2534041)).device).toBe(
      "BLOCKED",
    );
  });

  it("tells what can be tried again", () => {
    expect(new InstagramApiError(613, null, null).canRetry).toBe(true);
    expect(new InstagramApiError(2, null, null).mayHaveArrived).toBe(true);
    const refused = new InstagramApiError(10, 2534022, "x".repeat(900));
    expect(refused.canRetry).toBe(false);
    expect(refused.metaDetails).toHaveLength(500);
  });
});
