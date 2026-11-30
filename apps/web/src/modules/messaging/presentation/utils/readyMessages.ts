import type { SandboxMessageType } from "@/modules/messaging/domain/entities/Message";
import { SAMPLE_MEDIA } from "@/modules/messaging/presentation/utils/sampleMedia";
import {
  isMediaType,
  type SandboxForm,
} from "@/modules/messaging/presentation/utils/sandboxForm";

export type ReadyMessageId =
  | "greeting"
  | "question"
  | "formatted"
  | "long"
  | "withCaption"
  | "noCaption"
  | "sample";

export type ReadyContent = Pick<
  SandboxForm,
  "text" | "mediaUrl" | "caption" | "fileName"
>;

const TEXTS = ["greeting", "question", "formatted", "long"] as const;
const CAPTIONED = ["withCaption", "noCaption"] as const;

/** The ready messages of each type. The first one is filled in by itself. A
 *  template has its own text. Their
 *  names and texts are under `ready` in the `sandbox` namespace. */
export const READY_MESSAGES: Record<
  SandboxMessageType,
  readonly ReadyMessageId[]
> = {
  text: TEXTS,
  group: TEXTS,
  image: CAPTIONED,
  video: CAPTIONED,
  document: CAPTIONED,
  audio: ["sample"],
  template: [],
};

/** A sample file cannot take the place of an upload. */
export const readyMessagesOf = (
  type: SandboxMessageType,
  uploadsMedia: boolean,
): readonly ReadyMessageId[] =>
  uploadsMedia && isMediaType(type) ? [] : READY_MESSAGES[type];

/** The content of a ready message. It replaces every content field, so nothing
 *  of the previous one is left. */
export function readyContent(
  type: SandboxMessageType,
  id: ReadyMessageId,
  t: (key: string) => string,
): ReadyContent {
  if (!isMediaType(type)) {
    return {
      text: t(`ready.texts.${id}`),
      mediaUrl: "",
      caption: "",
      fileName: "",
    };
  }
  return {
    text: "",
    mediaUrl: SAMPLE_MEDIA[type],
    caption: id === "withCaption" ? t(`ready.captions.${type}`) : "",
    fileName: type === "document" ? t("ready.fileName") : "",
  };
}

/** What a type starts with. */
export function firstReadyContent(
  type: SandboxMessageType,
  t: (key: string) => string,
  uploadsMedia = false,
): ReadyContent {
  const [first] = readyMessagesOf(type, uploadsMedia);
  return first
    ? readyContent(type, first, t)
    : { text: "", mediaUrl: "", caption: "", fileName: "" };
}
