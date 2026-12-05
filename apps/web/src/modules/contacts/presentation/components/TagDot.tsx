import { memo } from "react";
import { Box } from "@chakra-ui/react";
import { tagColorToken } from "@/modules/contacts/presentation/utils/tagColors";

interface TagDotProps {
  color: string;
  /** 8px beside a label, 14px as the swatch of a button. */
  size?: "sm" | "md";
}

/** The color of a tag: a disc. Decorative: the label says the tag. */
export const TagDot = memo(function TagDot({ color, size = "sm" }: TagDotProps) {
  return (
    <Box
      as="span"
      aria-hidden
      display="inline-block"
      flexShrink={0}
      boxSize={size === "sm" ? "2" : "3.5"}
      borderRadius="full"
      bg={tagColorToken(color)}
    />
  );
});
