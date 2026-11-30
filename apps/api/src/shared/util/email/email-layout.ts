/**
 * The single Pingo transactional-e-mail standard. Every outgoing e-mail is
 * built from this one layout so the brand (logo, palette, card chrome, footer
 * tagline) never drifts between templates.
 *
 * Design language mirrors the web app (`packages/theme`): black and gray, with
 * no brand color. An e-mail client can't read the theme, so the values are
 * copied here.
 *
 * The chrome (doctype, `<head>`, canvas, card, header with the Pingo logo, and
 * the footer band + tagline) is owned here. Each template only produces its
 * unique inner `bodyHtml` (and the small `footerHtml` note) and hands it over.
 *
 * Escaping contract: this layout escapes the values it owns (subject, preview
 * text, brand, logo URL). `bodyHtml` / `footerHtml` are treated as CONTROLLED
 * HTML — the caller is responsible for escaping any user input (name, code,
 * URL) before interpolating it into those strings, exactly as the templates do.
 */

import { escapeHtml } from "@shared/util/html";

/** The three locales every Pingo e-mail supports; defaults to pt-BR. */
export type EmailLocale = "pt-BR" | "en" | "es";

const SUPPORTED_LOCALES: readonly EmailLocale[] = ["pt-BR", "en", "es"];

/**
 * Resolves an arbitrary locale string (e.g. `es-AR`) to one of the supported
 * e-mail locales, falling back to pt-BR for anything unknown.
 */
export function resolveEmailLocale(locale?: string): EmailLocale {
  if (!locale) return "pt-BR";
  if ((SUPPORTED_LOCALES as readonly string[]).includes(locale)) {
    return locale as EmailLocale;
  }
  const base = locale.split("-")[0];
  if (base === "en") return "en";
  if (base === "es") return "es";
  return "pt-BR";
}

/** Strips HTML tags for the plain-text alternative body. */
export function stripHtml(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}

/**
 * The Pingo e-mail palette: ink on paper, like the web app. It lives here so the
 * layout and every template pull the same colors. The grays are the web theme's
 * `neutral` ramp.
 */
export const EMAIL_PALETTE = {
  canvas: "#f5f5f5", // page background (neutral.100)
  card: "#ffffff", // card background
  footerBg: "#fafafa", // footer band (neutral.50)
  textStrong: "#1c1a19", // headlines, brand, emphasis (neutral.900)
  textBody: "#3d3a37", // body copy (neutral.700)
  textSecondary: "#55524e", // secondary copy (neutral.600)
  textMuted: "#6b6966", // fine print / footer (neutral.500)
  textFaint: "#6b6966", // tagline under the card (neutral.500)
  border: "#eaeaea", // dividers, card border (neutral.200)
  brandButton: "#1c1a19", // primary button fill (neutral.900)
  brandLink: "#1c1a19", // links (neutral.900): pair with an underline
  codeBg: "#f5f5f5", // code box (neutral.100)
  codeBorder: "#d4d3d1", // code box border (neutral.300)
  codeText: "#1c1a19", // code digits (neutral.900)
} as const;

export interface PingoEmailLayoutVars {
  locale: EmailLocale;
  /** Used for the document `<title>`. */
  subject: string;
  /** Hidden preheader shown by inbox clients before the body. */
  previewText: string;
  /** Brand name (e.g. "Pingo"), rendered in the header and logo alt. */
  brand: string;
  /** One-line brand tagline under the card. */
  brandTagline: string;
  /** Absolute URL to the Pingo logo (relative paths don't resolve in e-mail). */
  logoUrl: string;
  /** Controlled HTML for the card body (caller escapes user input). */
  bodyHtml: string;
  /** Controlled HTML for the footer note (caller escapes user input). */
  footerHtml: string;
}

/**
 * Wraps the caller's `bodyHtml` / `footerHtml` in the shared Pingo chrome and
 * returns the full HTML document.
 */
export function renderPingoEmailLayout(vars: PingoEmailLayoutVars): string {
  const p = EMAIL_PALETTE;
  const logoUrlSafe = escapeHtml(vars.logoUrl);
  const brandSafe = escapeHtml(vars.brand);

  return `<!doctype html>
<html lang="${vars.locale}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>${escapeHtml(vars.subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:${p.canvas};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:${p.textStrong};">
    <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">
      ${escapeHtml(vars.previewText)}
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${p.canvas};padding:40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;background-color:${p.card};border-radius:16px;box-shadow:0 1px 3px rgba(20,20,18,0.06);border:1px solid ${p.border};overflow:hidden;">
            <tr>
              <td style="padding:36px 40px 8px 40px;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="vertical-align:middle;">
                      <img src="${logoUrlSafe}" width="40" height="40" alt="${brandSafe}" style="display:block;width:40px;height:40px;border-radius:11px;border:0;outline:none;text-decoration:none;" />
                    </td>
                    <td style="vertical-align:middle;padding-left:12px;">
                      <div style="font-size:16px;font-weight:600;color:${p.textStrong};letter-spacing:-0.01em;">${brandSafe}</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 40px 36px 40px;">
                ${vars.bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:24px 40px;border-top:1px solid ${p.border};background-color:${p.footerBg};">
                ${vars.footerHtml}
              </td>
            </tr>
          </table>
          <p style="margin:24px 0 0 0;font-size:12px;color:${p.textFaint};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
            ${escapeHtml(vars.brandTagline)}
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/**
 * A bulletproof (table-based) CTA button in the Pingo ink color.
 * `href` and `label` are escaped here.
 */
export function renderEmailButton(href: string, label: string): string {
  const p = EMAIL_PALETTE;
  const hrefSafe = escapeHtml(href);
  const labelSafe = escapeHtml(label);

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0">
  <tr>
    <td style="border-radius:10px;background-color:${p.brandButton};">
      <a href="${hrefSafe}" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;letter-spacing:-0.005em;">${labelSafe}</a>
    </td>
  </tr>
</table>`;
}
