import { OFFICIAL_MEDIA, type OfficialMediaType } from "@pingo/shared-types";
import { acceptOfTypes, mimeTypeOf } from "@/shared/utils/fileType";

const MB = 1024 * 1024;

const isAccepted = (type: OfficialMediaType, mimeType: string): boolean =>
  (OFFICIAL_MEDIA[type].mimeTypes as readonly string[]).includes(mimeType);

type CheckedFile =
  | { type: OfficialMediaType; mimeType: string; problem?: never }
  | { problem: "type" }
  | { problem: "empty" }
  | { problem: "size"; type: OfficialMediaType };

/** Says what a chosen file is sent as, or why it cannot be sent. */
export function checkFile(
  file: Pick<File, "name" | "type" | "size">,
  allowed: readonly OfficialMediaType[],
): CheckedFile {
  const mimeType = mimeTypeOf(file);
  const type = allowed.find((candidate) => isAccepted(candidate, mimeType));
  if (!type) return { problem: "type" };
  if (file.size === 0) return { problem: "empty" };
  if (file.size > OFFICIAL_MEDIA[type].maxBytes) {
    return { problem: "size", type };
  }
  return { type, mimeType };
}

/** The `accept` of the file picker. With the extensions too, because it hides a
 *  file whose type the computer does not know. */
export const acceptOf = (allowed: readonly OfficialMediaType[]): string =>
  acceptOfTypes(allowed.flatMap((type) => [...OFFICIAL_MEDIA[type].mimeTypes]));

export const maxMegabytes = (type: OfficialMediaType): number =>
  OFFICIAL_MEDIA[type].maxBytes / MB;
