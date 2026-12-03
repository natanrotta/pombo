import { memo, type ReactNode } from "react";
import { Box, chakra, Tabs, type TabsListProps } from "@chakra-ui/react";

export interface PageTabItem {
  value: string;
  label: string;
  /** A 14px glyph before the label. */
  icon?: ReactNode;
  /** The gray count after the label (`.tab .n`). */
  count?: number;
  /** A small red dot: something in this tab needs attention (a failing webhook). */
  hasAlert?: boolean;
  /** The accessible text of the dot. */
  alertLabel?: string;
  disabled?: boolean;
}

interface PageTabsProps {
  items: PageTabItem[];
  value: string;
  onChange: (value: string) => void;
  /** The accessible name of the tab list. */
  ariaLabel: string;
  /** The panel of the selected tab. Omit it when the tabs only switch a route
   *  or a filter and the content lives elsewhere. */
  children?: ReactNode;
  /** Horizontal padding of the strip, to line it up with the page header (a
   *  responsive value too, like the page gutter). */
  px?: TabsListProps["px"];
}

/**
 * The tabs (`.tabs`): a 48px strip under the page header, gray labels, the
 * active one in ink at 600 over an underline that grows in. Chakra's Tabs give
 * the roles and the keyboard: arrows move, Home and End jump.
 */
export const PageTabs = memo(function PageTabs({
  items,
  value,
  onChange,
  ariaLabel,
  children,
  px = 6,
}: PageTabsProps) {
  return (
    <Tabs.Root
      value={value}
      onValueChange={(details) => onChange(details.value)}
      variant="line"
      activationMode="automatic"
      lazyMount
      unmountOnExit
    >
      <Tabs.List
        aria-label={ariaLabel}
        data-cy="page-tabs"
        h="12"
        px={px}
        overflowX="auto"
        scrollbarWidth="none"
        flexShrink={0}
      >
        {items.map((item) => (
          <Tabs.Trigger
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            h="full"
            flexShrink={0}
          >
            {item.icon ? (
              <chakra.span
                display="inline-flex"
                boxSize="3.5"
                opacity={0.85}
                aria-hidden
              >
                {item.icon}
              </chakra.span>
            ) : null}
            {item.label}
            {item.count !== undefined ? (
              <chakra.span
                fontSize="xs"
                fontWeight="400"
                color="text.muted"
                textStyle="numeric"
              >
                {item.count}
              </chakra.span>
            ) : null}
            {item.hasAlert ? (
              <Box
                as="span"
                role="img"
                aria-label={item.alertLabel}
                w="6px"
                h="6px"
                borderRadius="full"
                bg="status.error.fg"
              />
            ) : null}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {children !== undefined
        ? items.map((item) => (
            <Tabs.Content key={item.value} value={item.value} p={0}>
              {item.value === value ? children : null}
            </Tabs.Content>
          ))
        : null}
    </Tabs.Root>
  );
});
