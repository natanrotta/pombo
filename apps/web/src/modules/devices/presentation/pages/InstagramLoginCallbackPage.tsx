import { useEffect, useState } from "react";
import { Center, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { deliverInstagramLogin } from "@/shared/lib/instagram-login";

/**
 * Where Instagram's login comes back to, inside its own window: it hands the
 * code to the window that opened it and closes. Outside of the app's layouts:
 * there is nothing to show but this.
 */
export function InstagramLoginCallbackPage() {
  const { t } = useTranslation("devices");
  const [isDelivered, setIsDelivered] = useState<boolean | null>(null);

  useEffect(() => {
    const delivered = deliverInstagramLogin(window.location);
    setIsDelivered(delivered);
    if (delivered) window.close();
  }, []);

  return (
    <Center minH="100dvh" p={6} bg="bg.canvas">
      <Text color="text.secondary" textAlign="center">
        {isDelivered === false
          ? t("create.signup.instagramCallback.nothing")
          : t("create.signup.instagramCallback.done")}
      </Text>
    </Center>
  );
}
