import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { defaultConfig } from "@chakra-ui/react";
import { TAG_COLORS } from "@pingo/shared-types";
import * as pingoTheme from "@pingo/theme";
import { colors, semanticTokens } from "@pingo/theme";
import { system } from "@/app/theme";

/**
 * Guards the design system at the seam where a new design gets applied: the
 * foundation values in `@pingo/theme` can change freely, but these must hold, and nothing else in the toolchain checks them.
 *
 *  1. Every semantic token has a light AND a dark value — a token without
 *     `_dark` renders its light value on the dark canvas.
 *  2. No value falls in the yellow/orange/amber range (hard project rule;
 *     attention is violet).
 *  3. The interface is black and gray: color only marks a state (`status.*`),
 *     draws the conversation (`chat.*`), the dot of a contact tag (`tag.*`)
 *     or a connected device's pulse.
 *  4. The pairs of text and surface that carry the UI reach WCAG AA (4.5:1)
 *     in both modes; the focus ring, the marks that carry meaning (ticks,
 *     status dots) and the rail icons reach 3:1.
 *  5. Every token the app names in a color/shadow/textStyle prop exists.
 *     Chakra types these props as open strings, so a missing token
 *     type-checks, lints and renders — the declaration is just dropped.
 *  6. No app source writes a color literal (hex, rgb, hsl): a color is a
 *     semantic token, so it follows the mode and the contract above.
 */

type Leaf = { path: string; value: unknown };

function collectLeaves(node: unknown, prefix: string, out: Leaf[]): Leaf[] {
  if (!node || typeof node !== "object") return out;
  for (const [key, child] of Object.entries(node)) {
    if (child && typeof child === "object" && "value" in child) {
      out.push({
        path: `${prefix}${key}`,
        value: (child as { value: unknown }).value,
      });
    } else {
      collectLeaves(child, `${prefix}${key}.`, out);
    }
  }
  return out;
}

const semanticLeaves = collectLeaves(semanticTokens, "", []);

/** Tokens whose light and dark values are identical ON PURPOSE: aliases of
 *  another token. Any other identical pair is a forgotten dark value. */
const SAME_IN_BOTH_MODES = new Set<string>([
  "shadows.shadow.lg",
  "shadows.shadow.panel",
  // The ink chip is dark in both modes, so what sits on it is too.
  "colors.status.success.onInk",
  "colors.status.warning.onInk",
  "colors.status.error.onInk",
  "colors.status.info.onInk",
  // A veil over a picture, and the white on it: a picture does not change
  // with the theme.
  "colors.chat.overlay",
  "colors.chat.on-overlay",
  // The backdrop around the panel is night in both modes, and so is what the
  // rail draws on it.
  "colors.bg.backdrop",
  "colors.bg.backdrop-glow",
  "colors.bg.rail",
  "colors.bg.rail-hover",
  "colors.text.rail",
  "colors.text.rail-hover",
  "colors.border.rail",
  "colors.border.rail-strong",
  "colors.border.rail-active",
]);

function rawStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object")
    return Object.values(value).flatMap(rawStrings);
  return [];
}

// ── color math ───────────────────────────────────────────────────────────────
const HEX = /#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})\b/gi;
const RGB =
  /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/gi;

function hueAndSaturation(
  r: number,
  g: number,
  b: number,
): { hue: number; sat: number } {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const light = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { hue: 0, sat: 0 };
  const sat = delta / (1 - Math.abs(2 * light - 1));
  let hue: number;
  if (max === rn) hue = ((gn - bn) / delta) % 6;
  else if (max === gn) hue = (bn - rn) / delta + 2;
  else hue = (rn - gn) / delta + 4;
  return { hue: (hue * 60 + 360) % 360, sat };
}

function literalColors(
  text: string,
): { literal: string; r: number; g: number; b: number }[] {
  const found: { literal: string; r: number; g: number; b: number }[] = [];
  for (const [literal, hex] of text.matchAll(HEX)) {
    const full =
      hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex.slice(0, 6);
    found.push({
      literal,
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
    });
  }
  for (const [literal, r, g, b, alpha] of text.matchAll(RGB)) {
    if (alpha !== undefined && Number(alpha) === 0) continue;
    found.push({ literal, r: Number(r), g: Number(g), b: Number(b) });
  }
  return found;
}

/** Orange → amber → yellow, with enough saturation to read as a warm hue. */
function isWarm(r: number, g: number, b: number): boolean {
  const { hue, sat } = hueAndSaturation(r, g, b);
  return sat >= 0.35 && hue >= 15 && hue <= 70;
}

/** Where color is allowed. Error rings are part of the error state. */
const COLORED_TOKEN =
  /^colors\.(status|chat|tag)\.|^shadows\.(shadow\.live(Low|High)|input-error)$/;
const COLORED_PALETTE_REF =
  /\{colors\.(red|pink|purple|cyan|blue|teal|green)\./;

/** More than a warm or cool trace of gray. Channel spread, not HSL saturation,
 *  which explodes near black and white. */
function isColored(r: number, g: number, b: number): boolean {
  return Math.max(r, g, b) - Math.min(r, g, b) > 10;
}

const WARM_PALETTE_REF = /\{colors\.(yellow|orange|amber)\./;
/** Chakra's defaultConfig ships these palettes, so they are "known" tokens —
 *  the source scan must reject them explicitly. */
const WARM_PALETTE = /^(yellow|orange|amber)(\.|$)/;
const COLOR_PALETTE_PROP = /\bcolorPalette\s*[=:]\s*"([^"]+)"/g;
/** CSS named colors in the forbidden range — a value can dodge the hex/rgb
 *  math by being spelled out. */
const WARM_NAMED_COLOR =
  /\b(yellow|gold|goldenrod|darkgoldenrod|palegoldenrod|lightgoldenrodyellow|khaki|darkkhaki|orange|darkorange|orangered|coral|tomato|sandybrown|peru|chocolate|wheat|moccasin|bisque|navajowhite|peachpuff|papayawhip|blanchedalmond|burlywood|tan|lemonchiffon|lightyellow|cornsilk)\b/i;

// ── source scan ──────────────────────────────────────────────────────────────
const SRC_ROOT = path.resolve(__dirname, "../..");
/** The theme package names tokens too: recipes (`bg: "bg.brand.solid"`) and
 *  semantic tokens that reference others (`{colors.bg.muted}`). */
const THEME_ROOT = path.resolve(SRC_ROOT, "../../../packages/theme/src");

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectSourceFiles(full, acc);
    else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.(spec|d)\.tsx?$/.test(entry.name)
    )
      acc.push(full);
  }
  return acc;
}

const COLOR_PROPS =
  "color|bg|bgColor|background|backgroundColor|borderColor|borderTopColor|borderBottomColor|borderLeftColor|borderRightColor|borderInlineStartColor|borderInlineEndColor|outlineColor|fill|stroke|gradientFrom|gradientTo|gradientVia|caretColor|accentColor";
const TOKEN_PROP = new RegExp(
  `\\b(${COLOR_PROPS}|boxShadow|shadow|textStyle)\\s*[=:]\\s*"([^"]+)"`,
  "g",
);
const TOKEN_REF = /\{(colors|shadows)\.([\w.-]+)\}/g;
/** Any quoted string shaped like a semantic token path — catches the names kept
 *  in config maps (`STATUS_CONFIG`, `toneStyles`) that a prop regex never sees. */
const SEMANTIC_PATH = /["']((?:bg|text|border|status|shadow)\.[\w.-]+)["']/g;
const CSS_KEYWORDS = new Set([
  "transparent",
  "currentColor",
  "currentcolor",
  "inherit",
  "initial",
  "unset",
  "none",
  "white",
  "black",
]);

/** i18n keys (no namespace prefix, as `t()` receives them): a semantic-shaped
 *  string that is an i18n key is not a token reference. */
function i18nKeys(): Set<string> {
  const keys = new Set<string>();
  const localeDir = path.join(SRC_ROOT, "shared/i18n/locales/pt-BR");
  const walk = (node: unknown, prefix: string) => {
    if (!node || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node)) {
      const full = `${prefix}${key}`;
      keys.add(full);
      walk(child, `${full}.`);
    }
  };
  for (const file of readdirSync(localeDir).filter((name) =>
    name.endsWith(".json"),
  )) {
    walk(JSON.parse(readFileSync(path.join(localeDir, file), "utf8")), "");
  }
  return keys;
}

function categoryOf(prop: string): "colors" | "shadows" | "textStyles" {
  if (prop === "boxShadow" || prop === "shadow") return "shadows";
  if (prop === "textStyle") return "textStyles";
  return "colors";
}

function knownTokens(
  category: "colors" | "shadows" | "textStyles",
): Set<string> {
  if (category === "textStyles") {
    const config = (
      system as unknown as { _config: { theme?: { textStyles?: object } } }
    )._config;
    return new Set(Object.keys(config.theme?.textStyles ?? {}));
  }
  return new Set(system.tokens.categoryMap.get(category)?.keys() ?? []);
}

/** Every recipe the package exports (a new one is covered by its name). */
const RECIPES = Object.entries(pingoTheme).filter(([name]) =>
  /Recipe$|^fieldBase$/.test(name),
);

// ── contrast ─────────────────────────────────────────────────────────────────
type Rgb = [number, number, number];
type Mode = "_light" | "_dark";

/** The literal value of a color token in one mode, through its references. */
function literalOf(token: string, mode: Mode): string {
  const read = (root: unknown): unknown =>
    token
      .split(".")
      .reduce<unknown>(
        (node, key) => (node as Record<string, unknown> | undefined)?.[key],
        root,
      );
  // Semantic first, then our palette, then Chakra's (the status hues).
  const leaf = (read(semanticTokens.colors) ??
    read(colors) ??
    read(defaultConfig.theme?.tokens?.colors)) as
    { value?: unknown } | undefined;
  const value = leaf?.value;
  const text =
    typeof value === "string"
      ? value
      : (value as Record<Mode, string> | undefined)?.[mode];
  if (!text) throw new Error(`Unknown color token: ${token}`);

  const reference = /^\{colors\.([\w.-]+)\}$/.exec(text);
  return reference ? literalOf(reference[1]!, mode) : text;
}

/** Paints `color` (hex or rgba) over an opaque `under`. */
function over(color: string, under: Rgb): Rgb {
  const [first] = literalColors(color);
  if (!first) throw new Error(`Not a color: ${color}`);
  const alpha = Number(/rgba\([^)]*,\s*([\d.]+)\s*\)/.exec(color)?.[1] ?? 1);
  return [first.r, first.g, first.b].map(
    (channel, i) => channel * alpha + under[i]! * (1 - alpha),
  ) as Rgb;
}

function contrast(a: Rgb, b: Rgb): number {
  const luminance = (rgb: Rgb) => {
    const [r, g, bl] = rgb.map((channel) => {
      const c = channel / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as Rgb;
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (high + 0.05) / (low + 0.05);
}

const AA = 4.5;
/** [text, the surfaces under it, from the bottom up]. */
const TEXT_PAIRS: [text: string, surfaces: string[]][] = [
  ["text.onBrand", ["bg.surface", "bg.brand.solid"]],
  ["text.onBrand", ["bg.surface", "bg.brand.solid-hover"]],
  ["text.onBrand", ["bg.surface", "bg.brand.solid-active"]],
  ...["text.primary", "text.secondary", "text.muted", "text.brand"].flatMap(
    (text) =>
      ["bg.canvas", "bg.shell", "bg.surface", "bg.elevated"].map(
        (surface): [string, string[]] => [text, [surface]],
      ),
  ),
  // The header band of a list.
  ["text.muted", ["bg.surface", "bg.muted"]],
  ["text.onInk", ["bg.ink"]],
  ...["success", "error", "info", "warning"].map(
    (status): [string, string[]] => [`status.${status}.onInk`, ["bg.ink"]],
  ),
  ...["success", "error", "info", "warning", "neutral"].map(
    (status): [string, string[]] => [
      `status.${status}.fg`,
      ["bg.surface", `status.${status}.bg`],
    ],
  ),
  // A tag, a segmented track and a table's header band.
  ["text.secondary", ["bg.hover"]],
  ["text.muted", ["bg.sunken"]],
  // The conversation: the text and the time on both bubbles, the button labels
  // under a bubble, and the quiet captions on the wall.
  ...["chat.in", "chat.out"].flatMap((bubble): [string, string[]][] => [
    ["chat.text", ["chat.bg", bubble]],
    ["chat.meta", ["chat.bg", bubble]],
  ]),
  ["chat.tick", ["chat.bg", "chat.in"]],
  ["chat.meta", ["chat.bg"]],
  // The play button of a voice note.
  ["chat.on-tick", ["chat.bg", "chat.tick"]],
  // A link reads like the text around it; Chakra's own parts (a field's
  // helper text) paint `fg`.
  ...["text.link", "fg.DEFAULT", "fg.muted"].flatMap((text) =>
    ["bg.canvas", "bg.surface"].map((surface): [string, string[]] => [
      text,
      [surface],
    ]),
  ),
  // A row under the pointer or selected, and a quiet band.
  ...["text.primary", "text.secondary", "text.muted"].flatMap((text) =>
    ["bg.hover", "bg.muted", "bg.subtle"].map((surface): [string, string[]] => [
      text,
      ["bg.surface", surface],
    ]),
  ),
  ["text.primary", ["bg.surface", "bg.active"]],
  // The open chat in the list, on the canvas: its quiet lines are `secondary`.
  ...["text.primary", "text.secondary"].map((text): [string, string[]] => [
    text,
    ["bg.canvas", "bg.selected"],
  ]),
  ["text.primary", ["bg.surface", "bg.brand.subtle"]],
  ["text.inverse", ["bg.surface", "bg.brand.solid"]],
  // A field's example text.
  ["text.placeholder", ["bg.surface"]],
  // In a group, the author's name above a bubble that came in.
  ...["1", "2", "3", "4"].map((tone): [string, string[]] => [
    `chat.author.${tone}`,
    ["chat.bg", "chat.in"],
  ]),
  // A quote inside a bubble: whose it is, and its text.
  ...(
    [
      ["chat.quote-me", "chat.out"],
      ["chat.quote-them", "chat.in"],
      ["chat.quote-them", "chat.out"],
      ["chat.quote-me", "chat.in"],
    ] as const
  ).flatMap(([who, bubble]): [string, string[]][] => [
    [who, ["chat.bg", bubble, "chat.wash"]],
    ["text.secondary", ["chat.bg", bubble, "chat.wash"]],
  ]),
  // The extension of a document on its tile.
  ["chat.on-overlay", ["chat.bg", "status.error.solid"]],
  // A contact card's number, on the wash inside either bubble.
  ...["chat.in", "chat.out"].map((bubble): [string, string[]] => [
    "chat.meta",
    ["chat.bg", bubble, "chat.wash"],
  ]),
  // A video's length or "GIF" on the veil, over the brightest picture there is.
  ["chat.on-overlay", ["chat.overlay"]],
];

/** [mark, the surfaces under it]: what is not text but must be seen (3:1). */
const ICON_PAIRS: [mark: string, surfaces: string[]][] = [
  // The keyboard focus: the ring of every control, and a field's edge.
  ...["bg.canvas", "bg.surface", "bg.hover", "bg.muted", "bg.selected"].map(
    (surface): [string, string[]] => ["border.brand", ["bg.surface", surface]],
  ),
  ["border.focus", ["bg.surface"]],
  // The ticks of our messages, and a heart on one that came in.
  ["chat.tick", ["chat.bg", "chat.out"]],
  ["chat.heart", ["chat.bg", "chat.in"]],
  // The dot of a device and the bars of a password's strength.
  ...["success", "info", "warning", "error"].map(
    (status): [string, string[]] => [`status.${status}.solid`, ["bg.surface"]],
  ),
  // The dot of a contact tag, on a row and inside the gray chip.
  ...TAG_COLORS.flatMap((color): [string, string[]][] => [
    [`tag.${color}`, ["bg.surface"]],
    [`tag.${color}`, ["bg.surface", "bg.hover"]],
  ]),
];

/** WCAG's minimum for icons. */
const AA_ICON = 3;

function ratioOf(text: string, surfaces: string[], mode: Mode): number {
  const background = surfaces.reduce<Rgb>(
    (under, surface) => over(literalOf(surface, mode), under),
    [255, 255, 255],
  );
  return contrast(over(literalOf(text, mode), background), background);
}

describe("design token contract", () => {
  it.each(["_light", "_dark"] as const)(
    "keeps UI text at WCAG AA (%s)",
    (mode) => {
      const failures = TEXT_PAIRS.map(
        ([text, surfaces]) =>
          [
            `${text} on ${surfaces.join(" + ")}`,
            ratioOf(text, surfaces, mode),
          ] as const,
      ).filter(([, ratio]) => ratio < AA);

      expect(failures).toEqual([]);
    },
  );

  it.each(["_light", "_dark"] as const)(
    "keeps the focus ring and the marks that carry meaning at 3:1 (%s)",
    (mode) => {
      const failures = ICON_PAIRS.map(
        ([mark, surfaces]) =>
          [
            `${mark} on ${surfaces.join(" + ")}`,
            ratioOf(mark, surfaces, mode),
          ] as const,
      ).filter(([, ratio]) => ratio < AA_ICON);

      expect(failures).toEqual([]);
    },
  );

  it.each(["_light", "_dark"] as const)(
    "keeps the rail readable on the backdrop (%s)",
    (mode) => {
      const failures = (
        [
          // Icons at rest, under the pointer, and the unread dot.
          ["text.rail", ["bg.backdrop", "bg.rail"]],
          ["text.rail-hover", ["bg.backdrop", "bg.rail", "bg.rail-hover"]],
          ["status.success.onInk", ["bg.backdrop", "bg.rail"]],
        ] as const
      )
        .map(
          ([text, surfaces]) =>
            [
              `${text} on ${surfaces.join(" + ")}`,
              ratioOf(text, [...surfaces], mode),
            ] as const,
        )
        .filter(([, ratio]) => ratio < AA_ICON);

      expect(failures).toEqual([]);
    },
  );

  it("uses color only for states", () => {
    const offenders = [
      ...collectLeaves(colors, "colors.", []),
      ...semanticLeaves.filter(
        ({ path: tokenPath }) => !COLORED_TOKEN.test(tokenPath),
      ),
    ].flatMap(({ path: tokenPath, value }) =>
      rawStrings(value)
        .filter(
          (text) =>
            COLORED_PALETTE_REF.test(text) ||
            literalColors(text).some(({ r, g, b }) => isColored(r, g, b)),
        )
        .map((text) => `${tokenPath}: ${text}`),
    );

    expect(offenders).toEqual([]);
  });

  it("gives every semantic token a light and a dark value", () => {
    expect(semanticLeaves.length).toBeGreaterThan(0);
    const missingDark = semanticLeaves
      .filter(({ value }) => {
        if (!value || typeof value !== "object") return true;
        const pair = value as Record<string, unknown>;
        return (
          typeof pair._light !== "string" || typeof pair._dark !== "string"
        );
      })
      .map(({ path: tokenPath }) => tokenPath);

    expect(missingDark).toEqual([]);
  });

  it("is not overridden by Chakra's own tokens of the same name", () => {
    const merged = collectLeaves(system._config.theme?.semanticTokens, "", []);
    const final = new Map(
      merged.map(({ path: tokenPath, value }) => [tokenPath, value]),
    );

    // An extra key (Chakra's `_light` next to our `base`) wins in its mode.
    for (const { path: tokenPath, value } of semanticLeaves) {
      expect(final.get(tokenPath), tokenPath).toEqual(value);
    }
  });

  it("only lets the allow-listed tokens share one value across modes", () => {
    const identical = semanticLeaves
      .filter(({ value }) => {
        const pair = value as { _light?: unknown; _dark?: unknown };
        return pair._light === pair._dark;
      })
      .map(({ path: tokenPath }) => tokenPath);

    expect(identical.sort()).toEqual([...SAME_IN_BOTH_MODES].sort());
  });

  it("keeps every theme value out of the yellow/orange/amber range", () => {
    const offenders: string[] = [];
    const values = [...collectLeaves(colors, "colors.", []), ...semanticLeaves];
    for (const { path: tokenPath, value } of values) {
      for (const text of rawStrings(value)) {
        if (WARM_PALETTE_REF.test(text) || WARM_NAMED_COLOR.test(text)) {
          offenders.push(`${tokenPath}: ${text}`);
        }
        for (const { literal, r, g, b } of literalColors(text)) {
          if (isWarm(r, g, b)) offenders.push(`${tokenPath}: ${literal}`);
        }
      }
    }
    // Recipes hand-write CSS (shadows, palette names) outside the token tree.
    for (const [name, recipe] of RECIPES) {
      for (const text of rawStrings(recipe)) {
        if (WARM_PALETTE.test(text) || WARM_NAMED_COLOR.test(text)) {
          offenders.push(`recipes.${name}: ${text}`);
        }
        for (const { literal, r, g, b } of literalColors(text)) {
          if (isWarm(r, g, b)) offenders.push(`recipes.${name}: ${literal}`);
        }
      }
    }
    for (const palette of Object.keys(colors)) {
      if (/yellow|orange|amber/i.test(palette))
        offenders.push(`colors.${palette}`);
    }

    expect(offenders).toEqual([]);
  });

  it.each(["_light", "_dark"] as const)(
    "keeps white text readable on the danger fill (%s)",
    (mode) => {
      const fill = over(literalOf("status.error.solid", mode), [255, 255, 255]);
      expect(contrast([255, 255, 255], fill)).toBeGreaterThanOrEqual(AA);
    },
  );

  it("never writes a color literal in the app's sources", () => {
    const COLOR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/gi;
    const offenders = collectSourceFiles(SRC_ROOT)
      // The theme composition is where tokens are wired, not painted.
      .filter(
        (file) => !file.includes(`${path.sep}app${path.sep}theme${path.sep}`),
      )
      .flatMap((file) =>
        [...readFileSync(file, "utf8").matchAll(COLOR_LITERAL)].map(
          ([literal]) => `${path.relative(SRC_ROOT, file)}: ${literal}`,
        ),
      );

    expect(offenders).toEqual([]);
  });

  it("only references tokens the system defines (and never a warm palette)", () => {
    const known = {
      colors: knownTokens("colors"),
      shadows: knownTokens("shadows"),
      textStyles: knownTokens("textStyles"),
    };
    // A theme without these scales would make the check vacuous.
    expect(known.colors.size).toBeGreaterThan(0);
    expect(known.shadows.size).toBeGreaterThan(0);
    expect(known.textStyles.size).toBeGreaterThan(0);

    const translationKeys = i18nKeys();
    const offenders: string[] = [];
    const files = [
      ...collectSourceFiles(SRC_ROOT),
      ...collectSourceFiles(THEME_ROOT),
    ];
    // The theme package must be in scope, or the check silently shrinks to the app.
    expect(files.some((file) => file.startsWith(THEME_ROOT))).toBe(true);

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const where = path.relative(path.resolve(SRC_ROOT, "../../.."), file);

      for (const [, value] of source.matchAll(SEMANTIC_PATH)) {
        if (known.colors.has(value) || known.shadows.has(value)) continue;
        if (translationKeys.has(value)) continue;
        offenders.push(`${where}: "${value}"`);
      }

      for (const [, prop, value] of source.matchAll(TOKEN_PROP)) {
        // Raw CSS (gradients, multi-value shadows) is checked through its
        // `{colors.*}` references below; hex/rgba literals are the lint hook's job.
        if (/[\s(#]/.test(value) || CSS_KEYWORDS.has(value)) continue;
        if (value.startsWith("colorPalette.")) continue;
        const category = categoryOf(prop);
        if (!known[category].has(value) || WARM_PALETTE.test(value)) {
          offenders.push(`${where}: ${prop}="${value}"`);
        }
      }

      for (const [reference, category, token] of source.matchAll(TOKEN_REF)) {
        if (
          !known[category as "colors" | "shadows"].has(token) ||
          WARM_PALETTE.test(token)
        ) {
          offenders.push(`${where}: ${reference}`);
        }
      }

      for (const [, palette] of source.matchAll(COLOR_PALETTE_PROP)) {
        if (WARM_PALETTE.test(palette))
          offenders.push(`${where}: colorPalette="${palette}"`);
      }
    }

    expect(offenders).toEqual([]);
  });
});
