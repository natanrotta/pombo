import {
  InstagramInteraction,
  type InstagramInteractionProps,
} from "@modules/instagram/domain/entity/instagram-interaction.entity";
import type {
  InstagramCredentials,
  InstagramTarget,
} from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";

export const ACCOUNT = "account-1";
export const DEVICE = "device-1";
export const INSTAGRAM_ID = "17841473733036743";

export const makeCredentials = (
  overrides: Partial<InstagramCredentials> = {},
): InstagramCredentials => ({
  accountId: ACCOUNT,
  deviceId: DEVICE,
  instagramId: INSTAGRAM_ID,
  username: "cuidda.demo",
  api: "FACEBOOK",
  status: "ACTIVE",
  token: "ig-token",
  tokenChangedAt: new Date("2026-12-01T00:00:00.000Z"),
  tokenExpiresAt: null,
  ...overrides,
});

export const makeTarget = (
  overrides: Partial<InstagramTarget> = {},
): InstagramTarget => ({
  accountId: ACCOUNT,
  deviceId: DEVICE,
  instagramId: INSTAGRAM_ID,
  username: "cuidda.demo",
  ...overrides,
});

let sequence = 0;

export const makeInteraction = (
  overrides: Partial<InstagramInteractionProps> = {},
): InstagramInteraction => {
  sequence += 1;
  return new InstagramInteraction({
    id: `3f1c2f0e-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
    deviceId: DEVICE,
    kind: "COMMENT",
    commentId: `1786${sequence}`,
    mediaId: "1790000",
    parentId: null,
    username: "ana",
    text: "Quanto custa?",
    permalink: "https://www.instagram.com/p/abc/",
    isOurs: false,
    isHidden: false,
    occurredAt: new Date(),
    replies: [],
    messageId: null,
    chatId: null,
    ...overrides,
  });
};

export const CHAT = "3f1c2f0e-0000-4000-8000-0000000000c1";

/** An inbox with one Instagram chat whose window is open. */
export const seedInstagramChat = (
  inbox: {
    addChat: (
      props: Record<string, unknown> & { deviceId: string; jid: null },
    ) => void;
  },
  overrides: Record<string, unknown> = {},
): void => {
  inbox.addChat({
    id: CHAT,
    type: "INSTAGRAM",
    deviceId: DEVICE,
    jid: null,
    igsid: "998877",
    username: "ana",
    windowClosesAt: new Date(Date.now() + 60 * 60 * 1000),
    ...overrides,
  });
};
