import {
  Toaster as ChakraToaster,
  Flex,
  Icon,
  Portal,
  Text,
  Toast,
  createToaster,
} from "@chakra-ui/react";
import {
  FiAlertTriangle,
  FiCheck,
  FiInfo,
  FiX,
} from "@/shared/components/icons";

// The insets are variables so the app shell can center the notice over its
// panel and keep it above the bottom navigation (`app/theme`).
export const toaster = createToaster({
  placement: "bottom",
  pauseOnPageIdle: true,
  offsets: {
    top: "1rem",
    left: "var(--toast-inset-start, 1rem)",
    right: "var(--toast-inset-end, 1rem)",
    bottom: "var(--toast-inset-bottom, 1.5rem)",
  },
});

/**
 * The notice at the bottom of the screen (`.toast`): an ink chip, the same in
 * both modes, with the tone carried only by its icon. Warning is violet: the
 * project has no yellow.
 */
const STATUS_CONFIG = {
  success: { icon: FiCheck, fg: "status.success.onInk" },
  info: { icon: FiInfo, fg: "status.info.onInk" },
  warning: { icon: FiAlertTriangle, fg: "status.warning.onInk" },
  error: { icon: FiX, fg: "status.error.onInk" },
} as const;

export type ToastStatus = keyof typeof STATUS_CONFIG;

function resolveStatus(type: string | undefined): ToastStatus {
  return type && type in STATUS_CONFIG ? (type as ToastStatus) : "info";
}

export function Toaster() {
  return (
    <Portal>
      <ChakraToaster toaster={toaster} insetInline={{ mdDown: "4" }}>
        {(toast) => {
          const config = STATUS_CONFIG[resolveStatus(toast.type)];
          return (
            // `Toast.Root` owns the enter/exit animation and the dismiss timer;
            // everything inside is the app's own chrome.
            <Toast.Root
              data-cy="toast"
              data-status={resolveStatus(toast.type)}
              display="flex"
              alignItems="center"
              gap="2.5"
              minH="38px"
              ps="11px"
              pe="3.5"
              py="2"
              bg="bg.ink"
              color="text.onInk"
              borderRadius="lg"
              boxShadow="shadow.toast"
              borderWidth="0"
              mx="auto"
              w="fit-content"
              maxW="440px"
            >
              <Icon
                boxSize="15px"
                color={config.fg}
                flexShrink={0}
                strokeWidth={2.6}
                aria-hidden
              >
                <config.icon />
              </Icon>
              <Flex direction="column" gap="0.5" minW={0}>
                {toast.title && (
                  <Toast.Title
                    fontSize="sm"
                    fontWeight="500"
                    color="text.onInk"
                    lineHeight="short"
                  >
                    {toast.title}
                  </Toast.Title>
                )}
                {toast.description && (
                  <Text
                    fontSize="xs"
                    color="text.onInk"
                    opacity={0.72}
                    lineHeight="short"
                  >
                    {toast.description}
                  </Text>
                )}
              </Flex>
            </Toast.Root>
          );
        }}
      </ChakraToaster>
    </Portal>
  );
}
