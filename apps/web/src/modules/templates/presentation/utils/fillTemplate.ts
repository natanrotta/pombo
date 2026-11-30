import type { OfficialMedia, OfficialMessageContent } from "@/modules/official";
import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

/** A template ready to be sent. */
export interface FilledTemplate {
  template: MessageTemplate;
  /** By `TemplateVariable.key`. */
  variables: Record<string, string>;
  /** The file of the header, when it has one. */
  headerMedia: OfficialMedia | null;
}

const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g;

/** Puts the values in the text. What was not filled in stays as it is. */
export const fillText = (
  text: string,
  component: "header" | "body",
  variables: Record<string, string>,
): string =>
  text.replace(
    PLACEHOLDER,
    (placeholder, label: string) =>
      variables[`${component}.${label}`]?.trim() || placeholder,
  );

/** The API refuses a template with something missing. */
export const isFilled = ({
  template,
  variables,
  headerMedia,
}: FilledTemplate): boolean =>
  template.variables.every(({ key }) => variables[key]?.trim()) &&
  (template.headerMedia === null || headerMedia !== null);

export const toTemplateContent = ({
  template,
  variables,
  headerMedia,
}: FilledTemplate): OfficialMessageContent => ({
  type: "template",
  templateId: template.id,
  variables: Object.fromEntries(
    template.variables.map(({ key }) => [key, variables[key]?.trim() ?? ""]),
  ),
  ...(headerMedia ? { headerMedia: { mediaId: headerMedia.mediaId } } : {}),
});
