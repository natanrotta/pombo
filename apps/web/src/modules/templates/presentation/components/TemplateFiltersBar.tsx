import { SimpleGrid, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { SelectField } from "@/shared/components/forms/SelectField";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import type {
  TemplateFilterField,
  TemplateFilters,
} from "@/modules/templates/presentation/utils/filterTemplates";

const FIELDS: TemplateFilterField[] = ["status", "language", "category"];

interface TemplateFiltersBarProps {
  filters: TemplateFilters;
  onChange: (filters: TemplateFilters) => void;
  options: Record<TemplateFilterField, string[]>;
}

export function TemplateFiltersBar({
  filters,
  onChange,
  options,
}: TemplateFiltersBarProps) {
  const { t } = useTranslation("templates");

  const labelOf = (field: TemplateFilterField, value: string) =>
    field === "language"
      ? value
      : t(`${field}.${value}`, { defaultValue: value });

  return (
    <Stack gap={2.5}>
      <FilterBar
        searchValue={filters.search}
        onSearchChange={(search) => onChange({ ...filters, search })}
        searchPlaceholder={t("searchPlaceholder")}
      />
      <SimpleGrid columns={{ base: 1, sm: 3 }} gap={2.5}>
        {FIELDS.map((field) => (
          <SelectField
            key={field}
            aria-label={t(`filter.${field}`)}
            value={filters[field]}
            onChange={(value) => onChange({ ...filters, [field]: value })}
            options={[
              { value: "", label: t(`filter.any.${field}`) },
              ...options[field].map((value) => ({
                value,
                label: labelOf(field, value),
              })),
            ]}
          />
        ))}
      </SimpleGrid>
    </Stack>
  );
}
