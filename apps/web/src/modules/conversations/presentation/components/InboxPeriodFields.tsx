import { memo } from "react";
import { Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";

interface InboxPeriodFieldsProps {
  /** `YYYY-MM-DD`, or null when that end is open. */
  from: string | null;
  to: string | null;
  onChange: (from: string, to: string) => void;
}

/** The two days of a custom period, both included. Either may stay empty. */
export const InboxPeriodFields = memo(function InboxPeriodFields({
  from,
  to,
  onChange,
}: InboxPeriodFieldsProps) {
  const { t } = useTranslation("conversations");
  return (
    <Flex
      role="group"
      aria-label={t("period.fields")}
      gap="2"
      px={3}
      pt="2.5"
      data-cy="inbox-period-fields"
    >
      <FormField
        type="date"
        size="sm"
        label={t("period.from")}
        value={from ?? ""}
        max={to ?? undefined}
        onChange={(value) => onChange(value, to ?? "")}
        data-cy="inbox-period-from"
      />
      <FormField
        type="date"
        size="sm"
        label={t("period.to")}
        value={to ?? ""}
        min={from ?? undefined}
        onChange={(value) => onChange(from ?? "", value)}
        data-cy="inbox-period-to"
      />
    </Flex>
  );
});
