import { useId, type SVGProps } from "react";

/** The WhatsApp mark on a 24×24 box (pingo-icons set). */
const WHATSAPP_PATH =
  "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z";

/** The seal of the official API: a blue rosette with a check. Our own mark, not
 *  Meta's verification badge. */
const SEAL_BLUE = "#1E7BF2";
const WHATSAPP_GREEN_LOW = "#1FAF38";
const WHATSAPP_GREEN_HIGH = "#5FD86B";

/** Ids inside `url(#…)` must be unique per icon (a hidden icon would hide the
 *  others' defs) and may not carry the punctuation of `useId`. */
function useSvgId(prefix: string): string {
  return `${prefix}-${useId().replace(/\W/g, "")}`;
}

const SVG_BASE = {
  width: "1em",
  height: "1em",
  "aria-hidden": true,
  focusable: false,
} as const;

/**
 * The marks of the channels Pingo speaks through (WhatsApp, its official API,
 * Instagram). They live with the mascot because they are artwork: the raw hex
 * values below are the brands' own colors, which the interface never uses
 * and which do not change with the theme. The app reads them only through
 * `@/shared/components/icons`. Two families:
 *
 * - `Fa*`: one color (`currentColor`), the react-icons render contract — 1em
 *   box, props spread onto the svg. They follow the text around them; only the
 *   official-API seal keeps its blue.
 * - `*Tile`: the full-color app tile, for the places that show the channel as a
 *   brand (picking a channel, the seal on an avatar).
 */

/** WhatsApp mark. */
export function FaWhatsapp(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...SVG_BASE} {...props}>
      <path d={WHATSAPP_PATH} />
    </svg>
  );
}

/** WhatsApp mark with the official-API seal. A mask cuts the mark around the
 *  seal, so the gap shows whatever is behind it in either theme. */
export function FaWhatsappOfficial(props: SVGProps<SVGSVGElement>) {
  const maskId = useSvgId("whatsapp-official");
  return (
    <svg viewBox="0 0 24 24" {...SVG_BASE} {...props}>
      <mask
        id={maskId}
        maskUnits="userSpaceOnUse"
        // By default it starts at -10%, and would cut the seal.
        x="0"
        y="0"
        width="24"
        height="24"
      >
        <rect width="24" height="24" fill="white" />
        <circle cx="19" cy="19" r="5.4" fill="black" />
      </mask>
      <path fill="currentColor" mask={`url(#${maskId})`} d={WHATSAPP_PATH} />
      <path
        fill={SEAL_BLUE}
        d="M19 14.6l1 .78 1.25-.17.48 1.17 1.17.48-.17 1.25.78 1-.78 1 .17 1.25-1.17.48-.48 1.17-1.25-.17-1 .78-1-.78-1.25.17-.48-1.17-1.17-.48.17-1.25-.78-1 .78-1-.17-1.25 1.17-.48.48-1.17 1.25.17z"
      />
      <path
        d="M17.1 19.1l1.3 1.3 2.4-2.6"
        fill="none"
        stroke="#fff"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Instagram mark (outline camera). */
export function FaInstagram(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      {...SVG_BASE}
      {...props}
    >
      <rect x="3" y="3" width="18" height="18" rx="5.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** The green tile with the white mark, shared by both WhatsApp tiles. */
function WhatsappTileBody({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={WHATSAPP_GREEN_LOW} />
          <stop offset="1" stopColor={WHATSAPP_GREEN_HIGH} />
        </linearGradient>
        <linearGradient id={`${id}-h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${id}-g)`} />
      <rect width="64" height="64" rx="16" fill={`url(#${id}-h)`} />
      <path
        fill="#fff"
        transform="translate(14 14) scale(1.5)"
        d={WHATSAPP_PATH}
      />
    </>
  );
}

/** WhatsApp app tile, full color. */
export function WhatsappTile(props: SVGProps<SVGSVGElement>) {
  const id = useSvgId("wa-tile");
  return (
    <svg viewBox="0 0 64 64" {...SVG_BASE} {...props}>
      <WhatsappTileBody id={id} />
    </svg>
  );
}

/** WhatsApp app tile with the official-API seal at the corner, full color. */
export function WhatsappOfficialTile(props: SVGProps<SVGSVGElement>) {
  const id = useSvgId("wao-tile");
  return (
    <svg viewBox="0 0 66 66" {...SVG_BASE} {...props}>
      <WhatsappTileBody id={id} />
      <circle cx="52" cy="52" r="12.6" fill="#fff" />
      <polygon
        points="52,41.5 54.33,43.31 57.25,42.91 58.36,45.64 61.09,46.75 60.69,49.67 62.5,52 60.69,54.33 61.09,57.25 58.36,58.36 57.25,61.09 54.33,60.69 52,62.5 49.67,60.69 46.75,61.09 45.64,58.36 42.91,57.25 43.31,54.33 41.5,52 43.31,49.67 42.91,46.75 45.64,45.64 46.75,42.91 49.67,43.31"
        fill={SEAL_BLUE}
        stroke={SEAL_BLUE}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M47.6 52.2l3 3 5.6-6"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Instagram app tile, full color (the brand's own gradient). */
export function InstagramTile(props: SVGProps<SVGSVGElement>) {
  const id = useSvgId("ig-tile");
  return (
    <svg viewBox="0 0 64 64" {...SVG_BASE} {...props}>
      <defs>
        <radialGradient id={`${id}-g`} cx="0.3" cy="1.07" r="1.3">
          <stop offset="0" stopColor="#FDF497" />
          <stop offset=".05" stopColor="#FDF497" />
          <stop offset=".45" stopColor="#FD5949" />
          <stop offset=".6" stopColor="#D6249F" />
          <stop offset=".9" stopColor="#285AEB" />
        </radialGradient>
        <linearGradient id={`${id}-h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".22" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${id}-g)`} />
      <rect width="64" height="64" rx="16" fill={`url(#${id}-h)`} />
      <rect
        x="15"
        y="15"
        width="34"
        height="34"
        rx="10"
        fill="none"
        stroke="#fff"
        strokeWidth="4"
      />
      <circle cx="32" cy="32" r="8" fill="none" stroke="#fff" strokeWidth="4" />
      <circle cx="41.8" cy="22.2" r="2.5" fill="#fff" />
    </svg>
  );
}
