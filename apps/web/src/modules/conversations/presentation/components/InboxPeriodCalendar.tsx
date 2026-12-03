import { memo, useMemo } from "react";
import { Box, DatePicker, parseDate } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { dayOf } from "@/modules/conversations/presentation/utils/inboxPeriod";

interface InboxPeriodCalendarProps {
  /** `YYYY-MM-DD`, or null when that end is open. */
  from: string | null;
  to: string | null;
  onChange: (from: string, to: string) => void;
}

/**
 * The days of a custom period, picked on a month inside the filter menu: the
 * first click starts it, the second closes it (both days included). Nothing
 * after today: the inbox has no future.
 */
export const InboxPeriodCalendar = memo(function InboxPeriodCalendar({
  from,
  to,
  onChange,
}: InboxPeriodCalendarProps) {
  const { t, i18n } = useTranslation("conversations");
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
      data-cy="inbox-period-calendar"
      // The menu reads letters and arrows as its own navigation: the days
      // keep their keys.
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
        aria-label={t("period.fields")}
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
