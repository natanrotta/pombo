import { z } from "zod";
import {
  INTERACTIVE_LIMITS as LIMITS,
  MAX_SHARED_CONTACTS,
  type SendButtons,
  type SendLinkButton,
  type SendList,
} from "@pingo/shared-types";

// What a send of any channel may carry besides text and files: a place,
// contact cards, buttons, a list and a link button. Each channel module and
// the public API build their own message schema with these.

/** A place to share. */
export const sharedLocationField = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    name: z.string().trim().min(1).max(256).optional(),
    address: z.string().trim().min(1).max(512).optional(),
  })
  .strict();

/** Contact cards to share; a phone is kept as its digits. */
export const sharedContactsField = z
  .array(
    z
      .object({
        name: z.string().trim().min(1).max(256),
        phones: z
          .array(
            z
              .string()
              .regex(/^[\d\s()+.-]+$/)
              .transform((value) => value.replace(/\D/g, ""))
              .pipe(z.string().min(8).max(15)),
          )
          .max(5)
          .default([]),
      })
      .strict(),
  )
  .min(1)
  .max(MAX_SHARED_CONTACTS);

const label = (max: number) => z.string().trim().min(1).max(max);

/** The parts that buttons, a list and a link button share; the body's limit
 *  depends on which. */
const frame = (textMax: number) => ({
  text: label(textMax),
  header: label(LIMITS.headerMax).optional(),
  footer: label(LIMITS.footerMax).optional(),
});

const distinct = (values: string[]): boolean =>
  new Set(values).size === values.length;

/** Reply buttons, 1 to `max`: each channel has its own limit
 *  (`REPLY_BUTTONS_MAX`). Meta refuses two with the same title, and the answer
 *  names its button by the id. */
export const replyButtonsField = (max: number) =>
  z
    .array(
      z
        .object({
          id: label(LIMITS.buttonIdMax),
          title: label(LIMITS.buttonTitleMax),
        })
        .strict(),
    )
    .min(1)
    .max(max)
    .refine((buttons) => distinct(buttons.map(({ title }) => title)), {
      message: "Two buttons cannot have the same title",
    })
    .refine((buttons) => distinct(buttons.map(({ id }) => id)), {
      message: "Two buttons cannot have the same id",
    });

/** Text with reply buttons, up to `max`. */
export const buttonsShapeOf = (max: number) =>
  ({
    ...frame(LIMITS.textMax),
    buttons: replyButtonsField(max),
  }) satisfies Record<keyof SendButtons, z.ZodTypeAny>;

/** Text with 1 to 3 reply buttons, as an official number sends them. */
export const buttonsShape = buttonsShapeOf(LIMITS.buttonsMax);

const sectionField = z
  .object({
    title: label(LIMITS.sectionTitleMax),
    rows: z
      .array(
        z
          .object({
            id: label(LIMITS.rowIdMax),
            title: label(LIMITS.rowTitleMax),
            description: label(LIMITS.rowDescriptionMax).optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

/** Text with a button that opens up to 10 options, in 1 to 10 sections. */
export const listShape = {
  ...frame(LIMITS.listTextMax),
  buttonText: label(LIMITS.buttonTextMax),
  sections: z
    .array(sectionField)
    .min(1)
    .max(LIMITS.sectionsMax)
    .refine(
      (sections) =>
        sections.reduce((rows, section) => rows + section.rows.length, 0) <=
        LIMITS.rowsMax,
      { message: `A list has at most ${LIMITS.rowsMax} options in all` },
    )
    // The answer names its option by the id.
    .refine(
      (sections) =>
        distinct(sections.flatMap(({ rows }) => rows.map(({ id }) => id))),
      { message: "Two options cannot have the same id" },
    ),
} satisfies Record<keyof SendList, z.ZodTypeAny>;

/** Text with a button that opens a link, only over https. */
export const linkButtonShape = {
  ...frame(LIMITS.textMax),
  buttonText: label(LIMITS.buttonTextMax),
  url: z
    .string()
    .trim()
    .url()
    .max(2048)
    .regex(/^https:\/\//i, "The link must be https"),
} satisfies Record<keyof SendLinkButton, z.ZodTypeAny>;
