import { useMemo, useState } from "react";
import { useDebounce } from "@/shared/hooks/useDebounce";
import {
  filterTemplates,
  optionsOf,
  type TemplateFilters,
} from "@/modules/templates/presentation/utils/filterTemplates";
import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

const NO_FILTERS: TemplateFilters = {
  search: "",
  status: "",
  language: "",
  category: "",
};

/** The search and the three filters, which only offer what exists. */
export function useTemplateFilters(templates: MessageTemplate[]) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const search = useDebounce(filters.search, 300);

  const options = useMemo(
    () => ({
      status: optionsOf(templates, "status"),
      language: optionsOf(templates, "language"),
      category: optionsOf(templates, "category"),
    }),
    [templates],
  );
  const filtered = useMemo(
    () => filterTemplates(templates, { ...filters, search }),
    [templates, filters, search],
  );

  return { filters, setFilters, options, filtered };
}
