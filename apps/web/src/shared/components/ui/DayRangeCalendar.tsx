import { memo, useMemo } from "react";
import { Box, DatePicker, parseDate } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { dayOf } from "@/shared/utils/dayRange";

interface DayRangeCalendarProps {
  /** `YYYY-MM-DD`, or null when that end is open. */
  from: string | null;
  to: string | null;
  onChange: (from: string, to: string) => void;
  /** The accessible name of the calendar ("Período"). */
  ariaLabel: string;
  dataCy?: string;
}

/**
 * A range of days picked on a month, to sit inside a filter menu: the first
 * click starts it, the second closes it (both days included). Nothing after
 * today: the lists it filters have no future.
 */
export const DayRangeCalendar = memo(function DayRangeCalendar({
  from,
  to,
  onChange,
  ariaLabel,
  dataCy,
}: DayRangeCalendarProps) {
  const { i18n } = useTranslation();
  const value = useMemo(
    () =>
      [from, to]
        .filter((day): day is string => day !== null)
        .map((day) => parseDate(day)),
    [from, to],
  );
  const today = useMemo(() => parseDate(dayOf(new Date())), []);

  return (
    <Box
      px="1"
      pb="1"
      data-cy={dataCy}
      // A menu reads letters and arrows as its own navigation: the days keep
      // their keys.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <DatePicker.Root
        inline
        selectionMode="range"
        size="sm"
        locale={i18n.language}
        max={today}
        value={value}
        onValueChange={({ value: days }) =>
          onChange(days[0]?.toString() ?? "", days[1]?.toString() ?? "")
        }
        aria-label={ariaLabel}
      >
        <DatePicker.Content
          unstyled
          w="full"
          display="flex"
          flexDirection="column"
          gap="1"
        >
          <DatePicker.View view="day">
            <DatePicker.Header />
            <DatePicker.DayTable />
          </DatePicker.View>
          <DatePicker.View view="month">
            <DatePicker.Header />
            <DatePicker.MonthTable />
          </DatePicker.View>
          <DatePicker.View view="year">
            <DatePicker.Header />
            <DatePicker.YearTable />
          </DatePicker.View>
        </DatePicker.Content>
      </DatePicker.Root>
    </Box>
  );
});
