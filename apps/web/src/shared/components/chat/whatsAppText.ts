export type TextMark = "bold" | "italic" | "strike" | "code";
export type TextNode = string | { mark: TextMark; children: TextNode[] };

const MARKS: Record<string, TextMark | undefined> = {
  "*": "bold",
  _: "italic",
  "~": "strike",
};
const FENCE = "```";

/** Not the middle of a word: `snake_case` and `2*3*4` are not formatting. */
const isEdge = (character: string | undefined): boolean =>
  character === undefined || !/[\p{L}\p{N}]/u.test(character);
const isFilled = (character: string | undefined): boolean =>
  character !== undefined && /\S/.test(character);

function findEnd(line: string, sign: string, from: number): number {
  let end = line.indexOf(sign, from);
  while (end !== -1) {
    if (
      isFilled(line[end - 1]) &&
      line[end - 1] !== sign &&
      isEdge(line[end + 1])
    ) {
      return end;
    }
    end = line.indexOf(sign, end + 1);
  }
  return -1;
}

function parseLine(line: string, open: string): TextNode[] {
  const nodes: TextNode[] = [];
  // Signs with no end ahead. Without this, a long line of them, which a
  // stranger can send, would be searched to its end once per sign.
  const unclosed = new Set<string>();
  let plainFrom = 0;
  let index = 0;

  while (index < line.length) {
    const sign = line[index]!;
    const mark = MARKS[sign];
    const canOpen =
      mark !== undefined &&
      !open.includes(sign) &&
      !unclosed.has(sign) &&
      isEdge(line[index - 1]) &&
      isFilled(line[index + 1]) &&
      line[index + 1] !== sign;
    const end = canOpen ? findEnd(line, sign, index + 2) : -1;
    if (end === -1) {
      if (canOpen) unclosed.add(sign);
      index += 1;
      continue;
    }
    if (index > plainFrom) nodes.push(line.slice(plainFrom, index));
    nodes.push({
      mark: mark!,
      children: parseLine(line.slice(index + 1, end), open + sign),
    });
    index = end + 1;
    plainFrom = index;
  }
  if (plainFrom < line.length) nodes.push(line.slice(plainFrom));
  return nodes;
}

/**
 * Reads WhatsApp's formatting: `*bold*`, `_italic_`, `~strikethrough~` (within a
 * line) and code between three backticks. It only returns plain data, to be
 * rendered as text: somebody else wrote it. The interface never slants text,
 * so `_italic_` is drawn as emphasis without a slant (`BubbleBody`).
 */
export function parseWhatsAppText(text: string): TextNode[] {
  const parts = text.split(FENCE);
  return parts.flatMap((part, index): TextNode[] => {
    const isCode = index % 2 === 1 && index < parts.length - 1;
    if (isCode) return [{ mark: "code", children: [part] }];
    // An opening fence with no end is text.
    const plain = index % 2 === 1 ? FENCE + part : part;
    return plain
      .split("\n")
      .flatMap((line, at) => [
        ...(at > 0 ? ["\n"] : []),
        ...parseLine(line, ""),
      ]);
  });
}
