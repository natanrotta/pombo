import { useMemo, useState } from "react";
import { useDebounce } from "@/shared/hooks/useDebounce";
import {
  filterTemplates,
  optionsOf,
  type TemplateFilterField,
  type TemplateFilters,
} from "@/modules/templates/presentation/utils/filterTemplates";
import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

const NO_FILTERS: TemplateFilters = {
  search: "",
  status: "",
  language: "",
  category: "",
};

/** The search and the three filters, which only offer what exists. One that an
 *  import took away does not count. */
export function useTemplateFilters(templates: MessageTemplate[]) {
  const [chosen, setFilters] = useState(NO_FILTERS);
  const search = useDebounce(chosen.search, 300);

  const options = useMemo(
    () => ({
      status: optionsOf(templates, "status"),
      language: optionsOf(templates, "language"),
      category: optionsOf(templates, "category"),
    }),
    [templates],
  );
  const filters = useMemo(() => {
    const offered = (field: TemplateFilterField) =>
      options[field].includes(chosen[field]) ? chosen[field] : "";
    return {
      search: chosen.search,
      status: offered("status"),
      language: offered("language"),
      category: offered("category"),
    };
  }, [chosen, options]);
  const filtered = useMemo(
    () => filterTemplates(templates, { ...filters, search }),
    [templates, filters, search],
  );

  return { filters, setFilters, options, filtered };
}
