import { memo } from "react";
import { Flex, Text } from "@chakra-ui/react";

interface TemplateFooterProps {
  footer?: string | null;
  buttons?: string[];
}

/** What comes after the text of a template. The buttons only work on the phone
 *  of who receives them. */
export const TemplateFooter = memo(function TemplateFooter({
  footer,
  buttons = [],
}: TemplateFooterProps) {
  return (
    <>
      {footer && (
        <Text textStyle="caption" color="text.muted" wordBreak="break-word">
          {footer}
        </Text>
      )}
      {buttons.length > 0 && (
        <Flex as="ul" listStyleType="none" direction="column">
          {buttons.map((button, index) => (
            <Text
              as="li"
              // Two buttons can have the same text, and they never change.
              key={index}
              py={1.5}
              borderTopWidth="1px"
              borderColor="border.subtle"
              textStyle="caption"
              fontWeight="500"
              color="text.link"
              textAlign="center"
              wordBreak="break-word"
            >
              {button}
            </Text>
          ))}
        </Flex>
      )}
    </>
  );
});
