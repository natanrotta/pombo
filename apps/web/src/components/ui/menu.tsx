import { Menu as ChakraMenu, Portal } from "@chakra-ui/react";
import * as React from "react";
import { FiCheck } from "@/shared/components/icons";

interface MenuContentProps extends ChakraMenu.ContentProps {
  portalled?: boolean;
  portalRef?: React.RefObject<HTMLElement | null>;
}

/** The chrome and the motion come from the theme's `menu` slot recipe. */
export const MenuContent = React.forwardRef<HTMLDivElement, MenuContentProps>(
  function MenuContent(props, ref) {
    const { portalled = true, portalRef, ...rest } = props;
    return (
      <Portal disabled={!portalled} container={portalRef}>
        <ChakraMenu.Positioner>
          <ChakraMenu.Content ref={ref} minW="180px" {...rest} />
        </ChakraMenu.Positioner>
      </Portal>
    );
  },
);

export const MenuItem = React.forwardRef<HTMLDivElement, ChakraMenu.ItemProps>(
  function MenuItem(props, ref) {
    return <ChakraMenu.Item ref={ref} color="text.primary" {...props} />;
  },
);

export const MenuSeparator = React.forwardRef<
  HTMLDivElement,
  ChakraMenu.SeparatorProps
>(function MenuSeparator(props, ref) {
  return <ChakraMenu.Separator ref={ref} {...props} />;
});

export const MenuItemGroup = React.forwardRef<
  HTMLDivElement,
  ChakraMenu.ItemGroupProps
>(function MenuItemGroup(props, ref) {
  const { title, children, ...rest } = props;
  return (
    <ChakraMenu.ItemGroup ref={ref} {...rest}>
      {title && (
        <ChakraMenu.ItemGroupLabel userSelect="none">
          {title}
        </ChakraMenu.ItemGroupLabel>
      )}
      {children}
    </ChakraMenu.ItemGroup>
  );
});

/** One of several options: the current one has a check. */
export const MenuRadioItem = React.forwardRef<
  HTMLDivElement,
  ChakraMenu.RadioItemProps
>(function MenuRadioItem(props, ref) {
  const { children, ...rest } = props;
  return (
    <ChakraMenu.RadioItem ref={ref} color="text.primary" {...rest}>
      {children}
      <ChakraMenu.ItemIndicator ms="auto">
        <FiCheck />
      </ChakraMenu.ItemIndicator>
    </ChakraMenu.RadioItem>
  );
});

/** One of several options that can be on together: each has its check. */
export const MenuCheckboxItem = React.forwardRef<
  HTMLDivElement,
  ChakraMenu.CheckboxItemProps
>(function MenuCheckboxItem(props, ref) {
  const { children, ...rest } = props;
  return (
    <ChakraMenu.CheckboxItem ref={ref} color="text.primary" {...rest}>
      {children}
      <ChakraMenu.ItemIndicator ms="auto">
        <FiCheck />
      </ChakraMenu.ItemIndicator>
    </ChakraMenu.CheckboxItem>
  );
});

export const MenuRadioItemGroup = ChakraMenu.RadioItemGroup;
export const MenuRoot = ChakraMenu.Root;
export const MenuTrigger = ChakraMenu.Trigger;
export const MenuItemText = ChakraMenu.ItemText;
