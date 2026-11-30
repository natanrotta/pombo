import type { ReactNode } from "react";
import { chakra, Code, Text } from "@chakra-ui/react";
import {
  parseWhatsAppText,
  type TextNode,
} from "@/modules/conversations/presentation/utils/parseWhatsAppText";

const renderNodes = (nodes: TextNode[]): ReactNode[] =>
  nodes.map((node, index) => {
    if (typeof node === "string") return node;
    const children = renderNodes(node.children);
    // The text of a message never changes, so its order is a stable key.
    switch (node.mark) {
      case "bold":
        return (
          <chakra.strong key={index} fontWeight="700">
            {children}
          </chakra.strong>
        );
      case "italic":
        // The base styles reset it.
        return (
          <chakra.em key={index} fontStyle="italic">
            {children}
          </chakra.em>
        );
      case "strike":
        return <s key={index}>{children}</s>;
      case "code":
        return (
          <Code key={index} whiteSpace="pre-wrap" wordBreak="break-word">
            {children}
          </Code>
        );
    }
  });

/** The text of a bubble, with WhatsApp's formatting and never as markup. */
export function MessageText({
  text,
  isMuted = false,
}: {
  text: string;
  isMuted?: boolean;
}) {
  return (
    <Text
      flex="1 1 auto"
      minW={0}
      fontSize="sm"
      color={isMuted ? "text.muted" : "text.primary"}
      whiteSpace="pre-wrap"
      wordBreak="break-word"
    >
      {renderNodes(parseWhatsAppText(text))}
    </Text>
  );
}
