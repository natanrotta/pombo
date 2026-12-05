import { memo } from "react";
import { Box, chakra, Icon, IconButton } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { DEVICE_TYPES, type DeviceType } from "@pingo/shared-types";
import {
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuItemGroup,
  MenuRadioItem,
  MenuRadioItemGroup,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { FiFilter, FiGrid } from "@/shared/components/icons";
import { DayRangeCalendar } from "@/shared/components/ui/DayRangeCalendar";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import type { InboxPeriod } from "@/modules/conversations/presentation/utils/inboxPeriod";

const ALL_CHANNELS = "all";

interface InboxFilterMenuProps {
  channel: DeviceType | null;
  onChannelChange: (channel: DeviceType | null) => void;
  /** On the date of the last message; `null`: any date. */
  period: InboxPeriod | null;
  /** The days of the period (`YYYY-MM-DD`), picked on the calendar: the
   *  only way to choose one here. */
  days: { from: string | null; to: string | null };
  onDaysChange: (from: string, to: string) => void;
  devices: readonly { id: string; name: string; type: DeviceType }[];
  deviceIds: readonly string[];
  onToggleDevice: (deviceId: string) => void;
  onClear: () => void;
}

/** The filters of the inbox, behind one button: a channel, a period and any
 *  number of devices. The period is a range of days on a calendar. A dot on the button says that one is on. */
export const InboxFilterMenu = memo(function InboxFilterMenu({
  channel,
  onChannelChange,
  period,
  days,
  onDaysChange,
  devices,
  deviceIds,
  onToggleDevice,
  onClear,
}: InboxFilterMenuProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const isOn = channel !== null || period !== null || deviceIds.length > 0;

  return (
    <MenuRoot positioning={{ placement: "bottom-end" }} closeOnSelect={false}>
      <MenuTrigger asChild>
        <IconButton
          variant="outline"
          size="sm"
          position="relative"
          aria-label={isOn ? t("filters.openActive") : t("filters.open")}
          data-cy="inbox-filters"
          data-active={isOn || undefined}
        >
          <Icon boxSize={4}>
            <FiFilter />
          </Icon>
          {isOn ? (
            <Box
              as="span"
              aria-hidden
              position="absolute"
              top="5px"
              right="5px"
              boxSize="6px"
              borderRadius="full"
              bg="text.primary"
            />
          ) : null}
        </IconButton>
      </MenuTrigger>
      <MenuContent
        w="280px"
        maxH="min(640px, var(--available-height))"
        overflowY="auto"
      >
        <MenuItemGroup title={t("filters.channel")}>
          <MenuRadioItemGroup
            value={channel ?? ALL_CHANNELS}
            onValueChange={({ value }) =>
              onChannelChange(
                value === ALL_CHANNELS ? null : (value as DeviceType),
              )
            }
          >
            <MenuRadioItem value={ALL_CHANNELS}>
              <Icon boxSize={4} aria-hidden>
                <FiGrid />
              </Icon>
              <chakra.span truncate>{t("filters.allChannels")}</chakra.span>
            </MenuRadioItem>
            {DEVICE_TYPES.map((type) => (
              <MenuRadioItem key={type} value={type}>
                <SealOf type={type} />
                <chakra.span truncate>{tc(`deviceType.${type}`)}</chakra.span>
              </MenuRadioItem>
            ))}
          </MenuRadioItemGroup>
        </MenuItemGroup>
        <MenuSeparator />
        <MenuItemGroup title={t("filters.period")}>
          <DayRangeCalendar
            from={period === "custom" ? days.from : null}
            to={period === "custom" ? days.to : null}
            onChange={onDaysChange}
            ariaLabel={t("period.fields")}
            dataCy="inbox-period-calendar"
          />
        </MenuItemGroup>
        {devices.length > 0 ? (
          <>
            <MenuSeparator />
            <MenuItemGroup title={t("filters.device")}>
              {devices.map((device) => (
                <MenuCheckboxItem
                  key={device.id}
                  value={device.id}
                  checked={deviceIds.includes(device.id)}
                  onCheckedChange={() => onToggleDevice(device.id)}
                >
                  <SealOf type={device.type} />
                  <chakra.span truncate>{device.name}</chakra.span>
                </MenuCheckboxItem>
              ))}
            </MenuItemGroup>
          </>
        ) : null}
        <MenuSeparator />
        <MenuItem
          value="clear"
          onClick={onClear}
          disabled={!isOn}
          justifyContent="center"
          color="text.secondary"
        >
          {t("filters.clear")}
        </MenuItem>
      </MenuContent>
    </MenuRoot>
  );
});

/** The channel's logo beside its written name: the name says it once. */
function SealOf({ type }: { type: DeviceType }) {
  return (
    <chakra.span display="inline-flex" aria-hidden>
      <DeviceTypeIcon type={type} />
    </chakra.span>
  );
}
