import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

export interface TemplateFilters {
  /** In the name and in the text. */
  search: string;
  /** Empty means any. */
  status: string;
  language: string;
  category: string;
}

export type TemplateFilterField = Exclude<keyof TemplateFilters, "search">;

/** Without case or accents: "promocao" finds "Promoção". */
const normalize = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function searchTemplates(
  templates: MessageTemplate[],
  search: string,
): MessageTemplate[] {
  const query = normalize(search.trim());
  return query
    ? templates.filter(({ name, header, body }) =>
        normalize(`${name} ${header ?? ""} ${body}`).includes(query),
      )
    : templates;
}

export const filterTemplates = (
  templates: MessageTemplate[],
  { search, status, language, category }: TemplateFilters,
): MessageTemplate[] =>
  searchTemplates(templates, search).filter(
    (template) =>
      (!status || template.status === status) &&
      (!language || template.language === language) &&
      (!category || template.category === category),
  );

/** The values that the templates have: Meta can create new ones. */
export const optionsOf = (
  templates: MessageTemplate[],
  field: TemplateFilterField,
): string[] =>
  [...new Set(templates.map((template) => template[field]))].sort();
