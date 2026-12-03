import type { StatusTone } from "@/shared/components/ui/StatusBadge";
import type {
  AccountTemplate,
  MessageTemplate,
} from "@/modules/templates/domain/entities/Template";
import { searchTemplates } from "@/modules/templates/presentation/utils/filterTemplates";

/** The states a person filters by. Meta has more, which only "all" shows. */
export const TEMPLATE_STATUS_FILTERS = [
  "all",
  "approved",
  "pending",
  "rejected",
  "paused",
] as const;
export type TemplateStatusFilter = (typeof TEMPLATE_STATUS_FILTERS)[number];

/** Meta's categories, in the order of the list by category. */
export const TEMPLATE_CATEGORIES = [
  "UTILITY",
  "MARKETING",
  "AUTHENTICATION",
] as const;

export const ALL = "all";

const STATUS_GROUPS: Record<string, Exclude<TemplateStatusFilter, "all">> = {
  APPROVED: "approved",
  PENDING: "pending",
  IN_APPEAL: "pending",
  REJECTED: "rejected",
  PAUSED: "paused",
  DISABLED: "paused",
  LIMIT_EXCEEDED: "paused",
};

/** The filter a status of Meta falls under; null for the rare ones. */
export const statusGroupOf = (
  status: string,
): Exclude<TemplateStatusFilter, "all"> | null => STATUS_GROUPS[status] ?? null;

const STATUS_TONES: Record<Exclude<TemplateStatusFilter, "all">, StatusTone> = {
  approved: "success",
  // Violet: the project has no yellow.
  pending: "warning",
  rejected: "error",
  paused: "neutral",
};

export const statusToneOf = (status: string): StatusTone => {
  const group = statusGroupOf(status);
  return group ? STATUS_TONES[group] : "neutral";
};

const CATEGORY_TONES: Record<string, StatusTone> = {
  UTILITY: "info",
  MARKETING: "warning",
  AUTHENTICATION: "success",
};

/** The tint of a category: its dot, its tile and its group. */
export const categoryToneOf = (category: string): StatusTone =>
  CATEGORY_TONES[category] ?? "neutral";

export interface AccountTemplateFilters {
  search: string;
  status: TemplateStatusFilter;
  /** A category of Meta, or `all`. */
  category: string;
  /** A language of Meta (`pt_BR`), or `all`. */
  language: string;
}

export const NO_FILTERS: AccountTemplateFilters = {
  search: "",
  status: ALL,
  category: ALL,
  language: ALL,
};

/** By the name and the text, then by the menus. */
export function filterAccountTemplates(
  templates: AccountTemplate[],
  { search, status, category, language }: AccountTemplateFilters,
): AccountTemplate[] {
  return searchTemplates(templates, search).filter(
    (template) =>
      (status === ALL || statusGroupOf(template.status) === status) &&
      (category === ALL || template.category === category) &&
      (language === ALL || template.language === language),
  );
}

/** The values the templates have, sorted: Meta can add new ones. */
export const languagesOf = (templates: MessageTemplate[]): string[] =>
  [...new Set(templates.map(({ language }) => language))].sort();

export interface CategoryGroup {
  category: string;
  templates: AccountTemplate[];
}

/** Meta's three first, then any other, each only when it has templates. */
export function groupByCategory(templates: AccountTemplate[]): CategoryGroup[] {
  const others = [...new Set(templates.map(({ category }) => category))].filter(
    (category) =>
      !(TEMPLATE_CATEGORIES as readonly string[]).includes(category),
  );
  return [...TEMPLATE_CATEGORIES, ...others.sort()]
    .map((category) => ({
      category,
      templates: templates.filter((template) => template.category === category),
    }))
    .filter((group) => group.templates.length > 0);
}

const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g;

/** The text with what was typed, or else the example given to Meta, in each
 *  variable; one with neither stays as it is. */
export function exampleText(
  template: MessageTemplate,
  component: "header" | "body",
  values: Record<string, string>,
): string {
  const text = component === "header" ? (template.header ?? "") : template.body;
  return text.replace(PLACEHOLDER, (placeholder, label: string) => {
    const key = `${component}.${label}`;
    const typed = values[key]?.trim();
    if (typed) return typed;
    const example = template.variables.find(
      (variable) => variable.key === key,
    )?.example;
    return example?.trim() || placeholder;
  });
}

/** One line of the body, for the row of the table. */
export const snippetOf = (template: MessageTemplate): string =>
  exampleText(template, "body", {}).replace(/\s+/g, " ").trim();

const META_MANAGER = "https://business.facebook.com/wa/manage";

/** Meta's template manager: where templates are created and edited. Of one
 *  WABA, when it is known. */
export const metaManagerUrl = (wabaId: string | null): string =>
  wabaId
    ? `${META_MANAGER}/message-templates/?waba_id=${encodeURIComponent(wabaId)}`
    : `${META_MANAGER}/message-templates/`;

/** One template in Meta's manager. */
export const metaTemplateUrl = ({
  wabaId,
  metaTemplateId,
}: Pick<AccountTemplate, "wabaId" | "metaTemplateId">): string =>
  `${META_MANAGER}/template-details/?waba_id=${encodeURIComponent(
    wabaId,
  )}&id=${encodeURIComponent(metaTemplateId)}`;
