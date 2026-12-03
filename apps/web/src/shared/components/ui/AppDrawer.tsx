import type { ReactNode } from "react";
import { Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  DrawerBody,
  DrawerCloseTrigger,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerRoot,
  DrawerTitle,
} from "@/components/ui/drawer";

interface AppDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Actions at the bottom, split from the body by a hairline. */
  footer?: ReactNode;
  /** Extra controls in the header, before the close button. */
  headerActions?: ReactNode;
  /** `sm` is the prototype's 360px side panel (details, rules). */
  size?: "xs" | "sm" | "md" | "lg";
}

/**
 * The drawer (`.rdrawer`): a panel that slides in from the right edge over a
 * light scrim, for details or rules beside what the user is doing. Focus is
 * trapped inside while it is open and returns to the trigger on close; Esc
 * and a click on the scrim close it.
 */
export function AppDrawer({
  isOpen,
  onClose,
  title,
  children,
  footer,
  headerActions,
  size = "sm",
}: AppDrawerProps) {
  const { t } = useTranslation("common");
  return (
    <DrawerRoot
      open={isOpen}
      onOpenChange={({ open }) => {
        if (!open) onClose();
      }}
      placement="end"
      size={size}
    >
      <DrawerContent data-cy="app-drawer">
        <DrawerHeader pe="12">
          <DrawerTitle flex="1" truncate>
            {title}
          </DrawerTitle>
          {headerActions ? <Flex gap="1">{headerActions}</Flex> : null}
        </DrawerHeader>
        <DrawerCloseTrigger aria-label={t("actions.close")} />
        <DrawerBody>{children}</DrawerBody>
        {footer ? <DrawerFooter>{footer}</DrawerFooter> : null}
      </DrawerContent>
    </DrawerRoot>
  );
}
