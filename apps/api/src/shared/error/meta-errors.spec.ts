import {
  META_ERROR_CATALOG,
  META_ERROR_REASONS,
  metaErrorReason,
  metaErrorRule,
} from "@pingo/shared-types";

/** Every code in Meta's documentation of the Cloud API. */
const DOCUMENTED_CODES = [
  0, 1, 2, 3, 4, 10, 33, 100, 190, 368, 80007, 130403, 130429, 130472, 130497,
  131000, 131005, 131008, 131009, 131016, 131021, 131026, 131031, 131037,
  131042, 131045, 131047, 131048, 131049, 131050, 131051, 131052, 131053,
  131055, 131056, 131057, 131063, 131064, 131066, 132000, 132001, 132005,
  132007, 132012, 132015, 132016, 132018, 132068, 132069, 133000, 133004,
  133005, 133006, 133008, 133009, 133010, 133015, 133016, 134011, 134100,
  134101, 134102, 135000, 200005, 200006, 200007, 1752041, 2388012, 2388019,
  2388039, 2388040, 2388047, 2388072, 2388073, 2388091, 2388093, 2388103,
  2388293, 2388299, 2494100, 2593079, 2593085, 2593107, 2593108,
];

describe("the catalog of Meta's errors", () => {
  it.each(DOCUMENTED_CODES)("knows %i", (code) => {
    expect(metaErrorReason(code)).not.toBe("unknown_error");
  });

  it("has each code only once", () => {
    const codes = META_ERROR_REASONS.flatMap((reason): readonly number[] => [
      ...META_ERROR_CATALOG[reason].codes,
    ]);
    expect(codes.filter((code, at) => codes.indexOf(code) !== at)).toEqual([]);
  });

  it("reads 200 to 299 as a permission that is missing", () => {
    for (let code = 200; code <= 299; code++) {
      expect([code, metaErrorReason(code)]).toEqual([
        code,
        "permission_missing",
      ]);
    }
    expect(metaErrorReason(199)).toBe("unknown_error");
    expect(metaErrorReason(300)).toBe("unknown_error");
  });

  it.each([null, -1, 999_999_999])("never fails: %s is unknown", (code) => {
    expect(metaErrorReason(code)).toBe("unknown_error");
  });

  it.each([
    [131047, "window_closed"],
    [190, "auth_invalid"],
    [131031, "account_blocked"],
    [130429, "rate_limited"],
    [131026, "recipient_unavailable"],
    [132015, "template_paused"],
  ] as const)("%i is %s", (code, reason) => {
    expect(metaErrorReason(code)).toBe(reason);
  });

  it("never tries again what is about the number, or our mistake", () => {
    for (const reason of META_ERROR_REASONS) {
      const { retry, device, isOurs } = metaErrorRule(reason);
      if (retry) expect({ reason, device, isOurs }).toEqual({ reason });
    }
  });
});
