import {
  INSTAGRAM_COMMENT_MAX,
  INSTAGRAM_TEXT_MAX_BYTES,
} from "@pingo/shared-types";

const encoder = new TextEncoder();

/** How Meta counts a message: bytes of UTF-8, so an emoji counts as 4. */
export const utf8Bytes = (text: string): number => encoder.encode(text).length;

/** How much of a text's limit is used, as Meta counts it. Spaces around do
 *  not count: the API trims them. */
export interface TextBudget {
  used: number;
  max: number;
  isOver: boolean;
  /** `bytes` for a direct message, `characters` for a public comment. */
  unit: "bytes" | "characters";
}

/** A direct message, or a private answer to a comment. */
export function messageBudget(text: string): TextBudget {
  const used = utf8Bytes(text.trim());
  return {
    used,
    max: INSTAGRAM_TEXT_MAX_BYTES,
    isOver: used > INSTAGRAM_TEXT_MAX_BYTES,
    unit: "bytes",
  };
}

/** A public answer to a comment. */
export function commentBudget(text: string): TextBudget {
  // As the API checks it: UTF-16 units, so an emoji counts as 2.
  const used = text.trim().length;
  return {
    used,
    max: INSTAGRAM_COMMENT_MAX,
    isOver: used > INSTAGRAM_COMMENT_MAX,
    unit: "characters",
  };
}
