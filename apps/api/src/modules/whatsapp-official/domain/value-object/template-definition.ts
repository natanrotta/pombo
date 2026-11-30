import { z } from "zod";
import type {
  OfficialMediaSource,
  StoredContent,
  TemplateHeaderMedia,
  TemplateVariable,
} from "@pingo/shared-types";
import {
  type MetaTemplateComponent,
  type OfficialOutgoing,
  toMetaMedia,
} from "./official-outgoing";

const named = z.array(
  z.object({ param_name: z.string(), example: z.string().nullish() }),
);

const componentSchema = z.object({
  type: z.string().transform((type) => type.toUpperCase()),
  format: z
    .string()
    .transform((format) => format.toUpperCase())
    .nullish(),
  text: z.string().nullish(),
  example: z
    .object({
      header_text: z.array(z.string()).nullish(),
      header_text_named_params: named.nullish(),
      body_text: z.array(z.array(z.string())).nullish(),
      body_text_named_params: named.nullish(),
    })
    .nullish(),
  buttons: z
    .array(
      z.object({
        type: z.string().transform((type) => type.toUpperCase()),
        text: z.string().default(""),
        url: z.string().nullish(),
        example: z.union([z.string(), z.array(z.string())]).nullish(),
      }),
    )
    .nullish(),
});

const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g;
const HEADER_MEDIA: Record<string, TemplateHeaderMedia> = {
  IMAGE: "image",
  DOCUMENT: "document",
};
const BUTTONS = new Set(["QUICK_REPLY", "URL", "PHONE_NUMBER"]);

interface Button {
  text: string;
  /** Its URL ends with a variable. */
  isDynamic: boolean;
}

/** What is inside the components of a template. */
export interface TemplateParts {
  header: string | null;
  headerMedia: TemplateHeaderMedia | null;
  body: string;
  footer: string | null;
  buttons: Button[];
  variables: TemplateVariable[];
  /** There is nothing in it that Pingo cannot send. */
  isSupported: boolean;
}

/** The names (or numbers) in the braces, in order, each one once. */
const placeholders = (text: string): string[] => [
  ...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1]!)),
];

export function readTemplate(
  category: string,
  components: unknown[],
): TemplateParts {
  const parts: TemplateParts = {
    header: null,
    headerMedia: null,
    body: "",
    footer: null,
    buttons: [],
    variables: [],
    // Its one-time code needs its own button and, without exception, a phone.
    isSupported: category !== "AUTHENTICATION",
  };
  const addVariables = (
    component: "header" | "body",
    text: string,
    byPosition: readonly string[],
    byName: z.infer<typeof named>,
  ): void => {
    placeholders(text).forEach((label) => {
      parts.variables.push({
        key: `${component}.${label}`,
        component,
        label,
        example:
          byName.find((param) => param.param_name === label)?.example ??
          // {{2}} may come first in the text.
          byPosition[Number(label) - 1] ??
          null,
      });
    });
  };

  for (const component of components) {
    const parsed = componentSchema.safeParse(component);
    if (!parsed.success) {
      parts.isSupported = false;
      continue;
    }
    const { type, format, example, buttons } = parsed.data;
    const text = parsed.data.text ?? "";
    switch (type) {
      case "HEADER":
        if (!format || format === "TEXT") {
          parts.header = text;
          addVariables(
            "header",
            text,
            example?.header_text ?? [],
            example?.header_text_named_params ?? [],
          );
        } else {
          parts.headerMedia = HEADER_MEDIA[format] ?? null;
          parts.isSupported &&= parts.headerMedia !== null;
        }
        break;
      case "BODY":
        parts.body = text;
        addVariables(
          "body",
          text,
          example?.body_text?.[0] ?? [],
          example?.body_text_named_params ?? [],
        );
        break;
      case "FOOTER":
        parts.footer = text;
        break;
      case "BUTTONS":
        (buttons ?? []).forEach((button, index) => {
          const isDynamic =
            button.type === "URL" && placeholders(button.url ?? "").length > 0;
          parts.isSupported &&= BUTTONS.has(button.type);
          parts.buttons.push({ text: button.text, isDynamic });
          if (!isDynamic) return;
          parts.variables.push({
            key: `button.${index}`,
            component: "button",
            label: button.text,
            example: [button.example ?? []].flat()[0] ?? null,
          });
        });
        break;
      default: // a carousel, an offer, an order…
        parts.isSupported = false;
    }
  }
  return parts;
}

const fill = (
  component: "header" | "body",
  text: string,
  values: Record<string, string>,
): string =>
  text.replace(
    PLACEHOLDER,
    (placeholder, label: string) =>
      values[`${component}.${label}`] ?? placeholder,
  );

export interface TemplateToSend {
  name: string;
  language: string;
  parameterFormat: string;
  parts: TemplateParts;
}

export interface TemplateFill {
  /** By `TemplateVariable.key`. */
  values: Record<string, string>;
  headerMedia?: OfficialMediaSource | undefined;
}

/** Whether everything was filled in, and nothing else. */
export function isComplete(
  { variables, headerMedia }: TemplateParts,
  fill: TemplateFill,
): boolean {
  return (
    variables.length === Object.keys(fill.values).length &&
    variables.every(({ key }) => fill.values[key]?.trim()) &&
    (headerMedia !== null) === (fill.headerMedia !== undefined)
  );
}

/** The template as Meta wants it. */
export function toTemplateOutgoing(
  { name, language, parameterFormat, parts }: TemplateToSend,
  { values, headerMedia }: TemplateFill,
): OfficialOutgoing {
  const parameters = (
    component: "header" | "body",
  ): Record<string, unknown>[] =>
    parts.variables
      .filter((variable) => variable.component === component)
      // The numbered ones go by position, so {{2}} may come first in the text.
      .sort((a, b) =>
        parameterFormat === "NAMED" ? 0 : Number(a.label) - Number(b.label),
      )
      .map(({ key, label }) => ({
        type: "text",
        ...(parameterFormat === "NAMED" ? { parameter_name: label } : {}),
        text: values[key],
      }));

  const components: MetaTemplateComponent[] = [];
  if (parts.headerMedia && headerMedia) {
    const media = toMetaMedia(headerMedia);
    components.push({
      type: "header",
      parameters: [{ type: parts.headerMedia, [parts.headerMedia]: media }],
    });
  } else if (parameters("header").length > 0) {
    components.push({ type: "header", parameters: parameters("header") });
  }
  if (parameters("body").length > 0) {
    components.push({ type: "body", parameters: parameters("body") });
  }
  parts.buttons.forEach((button, index) => {
    if (!button.isDynamic) return;
    components.push({
      type: "button",
      sub_type: "url",
      index: String(index),
      // It becomes the end of a URL.
      parameters: [
        {
          type: "text",
          text: encodeURIComponent(values[`button.${index}`] ?? ""),
        },
      ],
    });
  });
  return {
    type: "template",
    template: { name, language: { code: language }, components },
  };
}

/** The template as the chat shows it. */
export function toTemplateContent(
  { name, parts }: TemplateToSend,
  { values }: TemplateFill,
): StoredContent {
  return {
    text: fill("body", parts.body, values),
    template: {
      name,
      ...(parts.header && { header: fill("header", parts.header, values) }),
      ...(parts.footer && { footer: parts.footer }),
      ...(parts.buttons.length > 0 && {
        buttons: parts.buttons.map(({ text }) => text),
      }),
    },
    ...(parts.headerMedia && { media: {} }),
  };
}
