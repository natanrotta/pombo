import { memo } from "react";
import { Button, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { FiChevronDown } from "@/shared/components/icons";
import { DayRangeCalendar } from "@/shared/components/ui/DayRangeCalendar";
import { formatShortDate } from "@/shared/utils/date";
import { startOfDay } from "@/shared/utils/dayRange";

interface CreatedFilterMenuProps {
  /** `YYYY-MM-DD`, or null when that end is open. */
  from: string | null;
  to: string | null;
  onChange: (from: string, to: string) => void;
  onClear: () => void;
}

const dayText = (day: string) => formatShortDate(startOfDay(day).toISOString());

/** The filter by the day a contact was created: a range on a calendar. While
 *  one is on, the button says it. */
export const CreatedFilterMenu = memo(function CreatedFilterMenu({
  from,
  to,
  onChange,
  onClear,
}: CreatedFilterMenuProps) {
  const { t } = useTranslation("contacts");
  const isActive = from !== null || to !== null;
  const label =
    from && to
      ? from === to
        ? dayText(from)
        : t("filter.range", {
            from: dayText(from < to ? from : to),
            to: dayText(from < to ? to : from),
          })
      : from
        ? t("filter.since", { day: dayText(from) })
        : to
          ? t("filter.until", { day: dayText(to) })
          : t("filter.created");

  return (
    <MenuRoot positioning={{ placement: "bottom-end" }} closeOnSelect={false}>
      <MenuTrigger asChild>
        <Button
          variant="outline"
          data-cy="contacts-created-filter"
          data-active={isActive || undefined}
          aria-label={
            isActive ? `${t("filter.created")}: ${label}` : t("filter.created")
          }
          borderColor={isActive ? "border.brand" : undefined}
          bg={isActive ? "bg.muted" : undefined}
        >
          {label}
          <Icon boxSize={3.5} color="text.muted" aria-hidden>
            <FiChevronDown />
          </Icon>
        </Button>
      </MenuTrigger>
      <MenuContent w="280px">
        <DayRangeCalendar
          from={from}
          to={to}
          onChange={onChange}
          ariaLabel={t("filter.created")}
          dataCy="contacts-created-calendar"
        />
        <MenuSeparator />
        <MenuItem
          value="clear"
          onClick={onClear}
          disabled={!isActive}
          justifyContent="center"
          color="text.secondary"
        >
          {t("filter.clear")}
        </MenuItem>
      </MenuContent>
    </MenuRoot>
  );
});
