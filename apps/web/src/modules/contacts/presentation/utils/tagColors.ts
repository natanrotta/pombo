import { TAG_COLORS, type TagColor } from "@pingo/shared-types";

/** The color a new tag starts with. */
export const DEFAULT_TAG_COLOR: TagColor = "blue";

/** The token of each key of the palette (`packages/theme`, `tag.*`). Written
 *  out, so the token contract sees every name. */
export const TAG_COLOR_TOKENS: Readonly<Record<TagColor, string>> = {
  blue: "tag.blue",
  sky: "tag.sky",
  teal: "tag.teal",
  green: "tag.green",
  purple: "tag.purple",
  pink: "tag.pink",
  red: "tag.red",
  gray: "tag.gray",
};

/** A color the API sent that this build does not know is drawn gray. */
export function tagColorToken(color: string): string {
  return (TAG_COLORS as readonly string[]).includes(color)
    ? TAG_COLOR_TOKENS[color as TagColor]
    : TAG_COLOR_TOKENS.gray;
}
