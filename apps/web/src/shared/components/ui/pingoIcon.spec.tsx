import { expect, it } from "vitest";
import { PingoMascot } from "@pingo/theme/mascot";
import { renderWithProviders } from "@/test/render";

/**
 * The favicon and the e-mails need Pingo as a file. This draws that file from
 * the component, so the two never drift: after changing the drawing, run
 * `yarn vitest run pingoIcon -u` in `apps/web` and commit both copies. The one
 * in `public/` exists because the API's e-mails link to its fixed URL.
 */
it("keeps the static icon in sync with the mascot", async () => {
  const { container } = renderWithProviders(
    <PingoMascot crop="face" animated={false} quirk="none" />,
  );
  const svg = container.querySelector("[data-mascot-state] svg");
  const defs = svg?.querySelector("defs");
  if (!svg || !defs) throw new Error("the mascot did not render");

  const uid = /^(.+)-coat$/.exec(defs.querySelector("[id$='-coat']")?.id ?? "")?.[1];
  if (!uid) throw new Error("the mascot's paints have no id prefix");
  const [x, y, size] = (svg.getAttribute("viewBox") ?? "").split(" ").map(Number);

  const drawing = svg.innerHTML
    .split(`${uid}-`)
    .join("pingo-")
    .replace(/ (data-part|style)="[^"]*"/g, "");
  const tile = `x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * 0.24}"`;
  const icon = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${size} ${size}" width="512" height="512" role="img" aria-label="Pingo">`,
    `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#86bbdc"/><stop offset="1" stop-color="#d7e4ea"/></linearGradient><clipPath id="tile"><rect ${tile}/></clipPath></defs>`,
    `<g clip-path="url(#tile)"><rect ${tile} fill="url(#sky)"/>${drawing}</g>`,
    `</svg>\n`,
  ].join("");

  await expect(icon).toMatchFileSnapshot("../../../../assets/pingo-icon.svg");
  await expect(icon).toMatchFileSnapshot("../../../../public/pingo-icon.svg");
});
