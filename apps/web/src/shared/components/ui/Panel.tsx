import { memo, type ReactNode } from "react";
import { Box, Flex, Stack, Text, type BoxProps } from "@chakra-ui/react";

interface PanelProps extends Omit<BoxProps, "title"> {
  /** The header band (`.ph`): a title, an optional line under it, a leading
   *  icon or logo, and actions on the right. Without a title there is no band. */
  title?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

/**
 * The panel (`.panel`): the white surface that holds a table, a form section
 * or a list on the gray canvas. A hairline border, a 14px corner and a soft
 * settling shadow; content decides its own padding (a table runs edge to
 * edge, a form pads itself).
 */
export const Panel = memo(function Panel({
  title,
  description,
  icon,
  actions,
  children,
  ...props
}: PanelProps) {
  return (
    <Box
      data-cy="panel"
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="2xl"
      boxShadow="shadow.card"
      display="flex"
      flexDirection="column"
      minW={0}
      overflow="hidden"
      {...props}
    >
      {title ? (
        <Flex
          align="center"
          gap="2.5"
          px="4"
          py="13px"
          minH="56px"
          // A panel that is only its header has no line under it.
          borderBottomWidth={children ? "1px" : 0}
          borderColor="border.subtle"
          flexShrink={0}
        >
          {icon ? (
            <Box flexShrink={0} display="inline-flex">
              {icon}
            </Box>
          ) : null}
          <Stack gap="0.5" minW={0} flex="1">
            <Text
              as="h2"
              textStyle="sectionTitle"
              color="text.primary"
              truncate
            >
              {title}
            </Text>
            {description ? (
              <Text fontSize="xs" color="text.muted" truncate>
                {description}
              </Text>
            ) : null}
          </Stack>
          {actions ? (
            <Flex align="center" gap="1.5" flexShrink={0}>
              {actions}
            </Flex>
          ) : null}
        </Flex>
      ) : null}
      {children}
    </Box>
  );
});
