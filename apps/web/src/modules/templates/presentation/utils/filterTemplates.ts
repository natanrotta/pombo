import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

/** Without case or accents: "promocao" finds "Promoção". */
const normalize = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** The templates whose name or text has the search. */
export function searchTemplates<T extends MessageTemplate>(
  templates: T[],
  search: string,
): T[] {
  const query = normalize(search.trim());
  return query
    ? templates.filter(({ name, header, body }) =>
        normalize(`${name} ${header ?? ""} ${body}`).includes(query),
      )
    : templates;
}
