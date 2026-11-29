import type { PropsWithChildren } from "react";
import {
  Box,
  Flex,
  Heading,
  Image,
  SimpleGrid,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { SkyBackdrop } from "@/shared/components/layout/SkyBackdrop";
import { AuthControls } from "@/modules/auth/presentation/components/AuthControls";
import pomboIcon from "@assets/pombo-icon.svg";

/**
 * Two-column frame for sign-in and register: the brand hero on the left
 * (`lg`+), the card on the right, a compact brand above the card on mobile.
 */
export function AuthSplitLayout({ children }: PropsWithChildren) {
  return (
    <Box position="relative" minH="100vh" bg="bg.canvas" overflow="hidden">
      <SkyBackdrop />

      <Box
        position="absolute"
        top={{ base: 4, md: 6 }}
        right={{ base: 4, md: 6 }}
        zIndex={2}
      >
        <AuthControls />
      </Box>

      <SimpleGrid
        columns={{ base: 1, lg: 2 }}
        minH="100vh"
        maxW="7xl"
        mx="auto"
        position="relative"
        zIndex={1}
      >
        <AuthHero />

        <Flex
          direction="column"
          align={{ base: "center", lg: "flex-start" }}
          justify="center"
          px={{ base: 4, md: 8, lg: 16 }}
          py={{ base: 8, md: 12 }}
        >
          <Box w="full" maxW="440px">
            <AuthMobileBrand />
            {children}
          </Box>
        </Flex>
      </SimpleGrid>
    </Box>
  );
}

function AuthHero() {
  const { t } = useTranslation("auth");
  const { t: tc } = useTranslation("common");

  return (
    <Flex
      direction="column"
      justify="center"
      align={{ lg: "flex-end" }}
      position="relative"
      px={{ base: 6, md: 12, lg: 16 }}
      py={{ base: 10, lg: 0 }}
      minH={{ lg: "100vh" }}
      display={{ base: "none", lg: "flex" }}
    >
      <Stack gap={3} position="relative" maxW="520px" w="full">
        <BrandTile />
        <BrandEyebrow />

        <Heading
          as="h1"
          fontWeight="600"
          fontSize={{ lg: "5xl", xl: "6xl" }}
          lineHeight="1.04"
          letterSpacing="-0.04em"
          maxW="13ch"
          color="text.primary"
          mt={2}
        >
          {t("hero.titleLead")}{" "}
          {t("hero.titleHighlight")}.
        </Heading>

        <Text fontSize="lg" lineHeight="1.5" color="text.primary" maxW="36ch">
          {tc("platform.tagline")}
        </Text>

        <Flex gap={2} wrap="wrap" mt={2.5}>
          <HeroPill label={t("hero.pills.api")} isLive />
          <HeroPill label={t("hero.pills.pace")} />
          <HeroPill label={t("hero.pills.webhooks")} />
        </Flex>
      </Stack>
    </Flex>
  );
}

/** The logo on a white tile. */
function BrandTile() {
  const { t } = useTranslation("common");

  return (
    <Flex
      align="center"
      justify="center"
      boxSize={16}
      borderRadius="2xl"
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.subtle"
      boxShadow="shadow.brandMark"
    >
      <Image src={pomboIcon} alt={t("platform.name")} boxSize={10} objectFit="contain" />
    </Flex>
  );
}

/** A capability the product states on the auth screen. */
function HeroPill({ label, isLive = false }: { label: string; isLive?: boolean }) {
  return (
    <Flex
      align="center"
      gap={2}
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="full"
      px={3.5}
      py={2}
      textStyle="numeric"
      fontSize="sm"
      color="text.secondary"
    >
      {isLive && (
        <Box
          as="span"
          w="5px"
          h="5px"
          borderRadius="full"
          bg="status.success.solid"
          animation="statusBlink 2.4s ease-in-out infinite"
        />
      )}
      {label}
    </Flex>
  );
}

function AuthMobileBrand() {
  return (
    <Stack
      gap={3}
      align="center"
      mb={6}
      display={{ base: "flex", lg: "none" }}
      position="relative"
    >
      <BrandTile />
      <BrandEyebrow />
    </Stack>
  );
}

function BrandEyebrow() {
  const { t } = useTranslation("common");

  return (
    <Text
      textStyle="label"
      color="text.primary"
    >
      {t("platform.name")}
    </Text>
  );
}
