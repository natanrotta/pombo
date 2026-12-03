import { chakra, Icon } from "@chakra-ui/react";
import type { StoredContent } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import { FiExternalLink, FiMapPin } from "@/shared/components/icons";

interface BubbleLocationProps {
  location: NonNullable<StoredContent["location"]>;
}

/** Four decimals: about eleven meters, enough to read and to open. */
function coordinates(latitude: number, longitude: number): string {
  return `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
}

/**
 * A shared place: a pin on a tinted tile, its name and address (or its
 * coordinates) and a link that opens it on OpenStreetMap, in a new tab. A
 * live location keeps only its first point, and says it was live.
 */
export function BubbleLocation({ location }: BubbleLocationProps) {
  const { t } = useTranslation("common");
  const { latitude, longitude, name, address, live } = location;
  const hasPoint = Number.isFinite(latitude) && Number.isFinite(longitude);
  const title = name || t(live ? "chat.liveLocation" : "chat.location");
  const detail =
    address || (hasPoint ? coordinates(latitude, longitude) : null);
  const href = hasPoint
    ? `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`
    : null;

  return (
    <chakra.span
      data-cy="bubble-location"
      display="flex"
      flexDirection="column"
      gap="1.5"
      mb="1"
      w="240px"
      maxW="full"
    >
      <chakra.span
        aria-hidden
        display="flex"
        alignItems="center"
        justifyContent="center"
        h="96px"
        borderRadius="lg"
        bg="chat.wash"
        color="chat.tick"
      >
        <Icon boxSize="6" strokeWidth={1.8}>
          <FiMapPin />
        </Icon>
      </chakra.span>
      <chakra.span
        display="flex"
        flexDirection="column"
        lineHeight="1.35"
        minW={0}
      >
        <chakra.span fontSize="sm" fontWeight="500" truncate>
          {title}
        </chakra.span>
        {detail ? (
          <chakra.span
            fontSize="xs"
            color="chat.meta"
            truncate
            fontVariantNumeric="tabular-nums"
          >
            {detail}
          </chakra.span>
        ) : null}
      </chakra.span>
      {href ? (
        <chakra.a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          display="inline-flex"
          alignItems="center"
          gap="1"
          alignSelf="flex-start"
          fontSize="xs"
          fontWeight="500"
          color="chat.tick"
          borderRadius="2xs"
          _hover={{ textDecoration: "underline" }}
          _focusVisible={{
            outline: "2px solid",
            outlineColor: "border.brand",
            outlineOffset: "2px",
          }}
        >
          {t("chat.openMap")}
          <Icon boxSize="3" aria-hidden>
            <FiExternalLink />
          </Icon>
        </chakra.a>
      ) : null}
    </chakra.span>
  );
}
