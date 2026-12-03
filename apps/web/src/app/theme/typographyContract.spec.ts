import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { system } from "@/app/theme";

/**
 * Guards the type system: Inter for the interface and Geist Mono for what a
 * person copies (reached only through `textStyle="mono"`), the weights the
 * design uses, no italic, and the scale's tokens instead of loose values. It reads the
 * generated system, because jsdom does not resolve Emotion's class rules.
 */
const WEB_ROOT = path.resolve(__dirname, "../../..");
const SRC_ROOT = path.join(WEB_ROOT, "src");
const GLOBAL_CSS = system.getGlobalCss() as Record<string, unknown>;
const BASE_LAYER = GLOBAL_CSS["@layer base"] as Record<
  string,
  Record<string, unknown>
>;

function findRule(matches: (selector: string) => boolean) {
  const selector = Object.keys(BASE_LAYER).find(matches);
  return selector ? BASE_LAYER[selector] : undefined;
}

/** Every match of `pattern` in the app's component sources, as `file: match`. */
function scan(pattern: RegExp): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (
        entry.name.endsWith(".tsx") &&
        !entry.name.endsWith(".spec.tsx")
      ) {
        for (const [match] of readFileSync(full, "utf8").matchAll(pattern)) {
          found.push(`${path.relative(SRC_ROOT, full)}: ${match}`);
        }
      }
    }
  };
  walk(SRC_ROOT);
  return found;
}

describe("typography contract", () => {
  it("draws the interface in Inter and the copyable values in Geist Mono", () => {
    expect(system.token("fonts.body")).toBe(
      '"Inter Variable", "Inter", system-ui, sans-serif',
    );
    expect(system.token("fonts.heading")).toBe(system.token("fonts.body"));
    expect(system.token("fonts.mono")).toMatch(/^"Geist Mono", /);
    expect(system._config.theme?.textStyles?.["mono"]).toMatchObject({
      value: { fontFamily: "mono" },
    });
  });

  it.each([
    ["light", "400"],
    ["normal", "400"],
    ["medium", "500"],
    ["semibold", "600"],
    ["bold", "700"],
    ["extrabold", "700"],
  ])("maps the %s weight onto a loaded one (%s)", (name, expected) => {
    expect(system.token(`fontWeights.${name}`)).toBe(expected);
  });

  it("ships the semantic text styles", () => {
    expect(Object.keys(system._config.theme?.textStyles ?? {})).toEqual(
      expect.arrayContaining([
        "display",
        "title",
        "subtitle",
        "body",
        "label",
        "caption",
        "overline",
        "numeric",
        "numericLg",
        "mono",
        "bubble",
        "bubbleMeta",
      ]),
    );
  });

  it("puts titles on the heading family and renders emphasis upright", () => {
    expect(
      findRule((s) => s.includes("h1, ") && s.includes("h6"))?.["fontFamily"],
    ).toBe("var(--chakra-fonts-heading)");
    expect(system.getRecipe("heading").base?.["fontFamily"]).toBe("heading");
    expect(
      findRule((s) => s.includes("em,") && s.includes("address"))?.[
        "fontStyle"
      ],
    ).toBe("normal");
  });

  it("never asks for a family at a call site", () => {
    expect(scan(/fontFamily[=:]\s*\{?"[^"]+"/g)).toEqual([]);
  });

  it("sizes text with the scale, never a loose px or rem value", () => {
    // 16px on phones is allowed: below it, iOS zooms into a focused field.
    expect(scan(/fontSize[=:]\s*\{?\s*"(?!16px)[\d.]+(?:px|rem)"/g)).toEqual(
      [],
    );
    expect(
      scan(/fontSize=\{\{[^}]*"(?!16px)[\d.]+(?:px|rem)"[^}]*\}\}/g),
    ).toEqual([]);
  });

  it("self-hosts the font", () => {
    const html = readFileSync(path.join(WEB_ROOT, "index.html"), "utf8");
    const entry = readFileSync(path.join(SRC_ROOT, "main.tsx"), "utf8");

    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(entry).toContain('import "@pingo/theme/fonts"');
  });
});
