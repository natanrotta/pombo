import { Button } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  DrawerBody,
  DrawerCloseTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerRoot,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  DevBadge,
  DevQuickLoginPanel,
} from "@/modules/development/presentation/components/DevQuickLoginPanel";
import { FiTerminal } from "@/shared/components/icons";

/**
 * Local quick login: a floating button and a side drawer, so it never competes
 * with the sign-in card. Only `SignInPage` mounts it, in `vite dev`.
 */
export function DevQuickLogin() {
  const { t } = useTranslation("auth");

  return (
    <DrawerRoot placement="end" size="sm" lazyMount unmountOnExit>
      <DrawerTrigger asChild>
        <Button
          position="fixed"
          bottom={4}
          left={4}
          zIndex={3}
          size="sm"
          variant="outline"
          bg="bg.surface"
          data-cy="dev-quick-login-trigger"
        >
          <FiTerminal />
          <DevBadge />
          {t("signIn.devLogin.title")}
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle display="flex" alignItems="center" gap={2}>
            <DevBadge />
            {t("signIn.devLogin.title")}
          </DrawerTitle>
        </DrawerHeader>
        <DrawerBody pb={6}>
          <DevQuickLoginPanel />
        </DrawerBody>
        <DrawerCloseTrigger />
      </DrawerContent>
    </DrawerRoot>
  );
}
