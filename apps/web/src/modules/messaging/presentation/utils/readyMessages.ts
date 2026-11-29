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

/** The ready messages of each type. The first one is filled in by itself. Their
 *  names and texts are under `ready` in the `sandbox` namespace. */
export const READY_MESSAGES: Record<
  SandboxMessageType,
  readonly [ReadyMessageId, ...ReadyMessageId[]]
> = {
  text: TEXTS,
  group: TEXTS,
  image: CAPTIONED,
  video: CAPTIONED,
  document: CAPTIONED,
  audio: ["sample"],
};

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
export const firstReadyContent = (
  type: SandboxMessageType,
  t: (key: string) => string,
): ReadyContent => readyContent(type, READY_MESSAGES[type][0], t);
