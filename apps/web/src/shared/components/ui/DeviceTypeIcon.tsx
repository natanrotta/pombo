import { memo } from "react";
import { chakra, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { DeviceType } from "@pingo/shared-types";
import {
  FaInstagram,
  FaWhatsapp,
  FaWhatsappOfficial,
} from "@/shared/components/icons";
import type { IconType } from "@/shared/components/icons";

const GLYPHS: Record<DeviceType, IconType> = {
  WHATSAPP: FaWhatsapp,
  WHATSAPP_OFFICIAL: FaWhatsappOfficial,
  INSTAGRAM: FaInstagram,
};

interface DeviceTypeIconProps {
  type: DeviceType;
  /** The name next to the icon. Without it, the name is for screen readers and
   *  shows on hover. */
  showLabel?: boolean;
  boxSize?: number;
  /** The name to say instead of the type's own ("WhatsApp · Vendas"). */
  label?: string;
}

/** Which API a device uses. The seal only means "official API": it says nothing
 *  about Meta's verification of the business. */
export const DeviceTypeIcon = memo(function DeviceTypeIcon({
  type,
  showLabel = false,
  boxSize = 4,
  label: customLabel,
}: DeviceTypeIconProps) {
  const { t } = useTranslation("common");
  const Glyph = GLYPHS[type];
  const label = customLabel ?? t(`deviceType.${type}`);
  const icon = (
    <Icon boxSize={boxSize} aria-hidden="true">
      <Glyph />
    </Icon>
  );

  return showLabel ? (
    <chakra.span
      display="inline-flex"
      alignItems="center"
      gap={1.5}
      fontSize="xs"
      color="text.secondary"
      whiteSpace="nowrap"
    >
      {icon}
      {label}
    </chakra.span>
  ) : (
    <chakra.span
      role="img"
      aria-label={label}
      title={label}
      display="inline-flex"
      flexShrink={0}
      color="text.secondary"
    >
      {icon}
    </chakra.span>
  );
});
