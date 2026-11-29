import { useId, useRef } from "react";
import { Box } from "@chakra-ui/react";
import { keyframes } from "@emotion/react";
import { useMascotGaze } from "./mascotGaze";
import { useIdleQuirk } from "./mascotQuirks";
import { LID_CLOSED, PINGO_QUIRKS, pingoQuirkCss, type PingoQuirk } from "./pingoQuirks";

/**
 * Pingo, the face of the product: a plump penguin with a messy tuft and
 * oversized glasses, whose eyes follow the cursor. ONE component draws him
 * everywhere, from the logo tile to the sign-in screen.
 *
 * The 3D read comes entirely from gradients, so it is the same picture at 28px
 * and at 200px. SVG, not WebGL: a 3D engine would weigh more than the screens
 * it decorates.
 *
 * The raw hex values, his orange beak, feet and eyes included, are the gradient
 * stops of an illustration. The interface itself never uses them.
 *
 * `apps/web` dedupes `@chakra-ui/react` and `@emotion/react`: this file sits
 * outside the app, and a second copy of either would render the `Box` without
 * the app's Chakra context.
 *
 * The static icon (favicon and e-mails) is generated from the `face` crop by
 * `apps/web/src/shared/components/ui/pingoIcon.spec.tsx`.
 */

export type PingoState = "idle" | "thinking" | "speaking" | "happy";
export type PingoSize = "xs" | "sm" | "md" | "lg" | "xl";

export interface PingoMascotProps {
  /** A step on the scale, or exact pixels when a layout truly needs one. */
  size?: PingoSize | number;
  state?: PingoState;
  /** `face` frames the head: below about 40px, the whole body is too small to read. */
  crop?: "full" | "face";
  /** Off: same character, eyes centered, nothing moving and no pointer tracking. */
  animated?: boolean;
  /**
   * What he does on his own while idle (`./pingoQuirks`). `auto` plays a random
   * quirk every few seconds and dozes off once the mouse and keyboard rest; a quirk
   * name loops that one (the Style guide); `none` keeps only the float.
   */
  quirk?: PingoQuirk | "sleepy" | "auto" | "none";
}

const SIZES: Record<PingoSize, number> = { xs: 20, sm: 28, md: 44, lg: 96, xl: 160 };

const VIEW_BOX = { full: "0 0 100 100", face: "14 -1 72 72" } as const;
/** Where the eyes sit, as a fraction of each frame's height. */
const EYE_LINE = { full: 0.41, face: 0.58 } as const;

/** How far the eyes travel toward the cursor, in viewBox units. */
const GAZE_REACH = 2.6;
/** The glasses follow the eyes at a fraction of their travel: the parallax is the depth. */
const FACE_PARALLAX = 0.45;
/** Pixels from the mascot at which the eyes are fully turned. */
const GAZE_FULL_AT = 160;

/** Seconds per loop of the body motion: each state must read at a glance. */
const BODY_SECONDS: Record<PingoState, number> = {
  idle: 3.6,
  thinking: 2.2,
  speaking: 0.9,
  happy: 0.8,
};
const BLINK = 5.2;
const GLINT = 1.6;

const float = keyframes`
  0%, 100% { transform: translateY(0); }
  50%      { transform: translateY(-2px); }
`;
const bounce = keyframes`
  0%, 100% { transform: translateY(0) scale(1, 1); }
  30%      { transform: translateY(-3px) scale(0.97, 1.03); }
  60%      { transform: translateY(0) scale(1.03, 0.97); }
`;
const hop = keyframes`
  0%, 100% { transform: translateY(0) scale(1.04, 0.96); }
  15%      { transform: translateY(0) scale(1, 1); }
  45%      { transform: translateY(-7px) scale(0.97, 1.04); }
  75%      { transform: translateY(0) scale(1, 1); }
`;
const flapLeft = keyframes`
  0%, 100% { transform: rotate(25deg); }
  50%      { transform: rotate(70deg); }
`;
const flapRight = keyframes`
  0%, 100% { transform: rotate(0deg); }
  50%      { transform: rotate(-16deg); }
`;
const blink = keyframes`
  0%, 92%, 100% { transform: translateY(0); }
  95%           { transform: translateY(${LID_CLOSED}px); }
`;
const wiggle = keyframes`
  0%, 100% { transform: rotate(0deg); }
  25%      { transform: rotate(-9deg); }
  75%      { transform: rotate(9deg); }
`;
const talk = keyframes`
  0%, 100% { transform: translateY(0); }
  50%      { transform: translateY(2.4px); }
`;
const glint = keyframes`
  0%        { transform: translateX(-14px); }
  70%, 100% { transform: translateX(16px); }
`;

export function PingoMascot({
  size = "lg",
  state = "idle",
  crop = "full",
  animated = true,
  quirk = "auto",
}: PingoMascotProps) {
  const px = typeof size === "number" ? size : SIZES[size];
  const seconds = BODY_SECONDS[state];
  // `useId` output carries characters a `url(#…)` reference can't hold.
  const uid = `p${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const ref = (name: string) => `url(#${uid}-${name})`;

  const rootRef = useRef<HTMLDivElement>(null);
  const faceRef = useRef<SVGGElement>(null);
  const eyesRef = useRef<SVGGElement>(null);

  useMascotGaze({
    rootRef,
    faceRef,
    eyesRef,
    animated,
    reach: GAZE_REACH,
    parallax: FACE_PARALLAX,
    fullAt: GAZE_FULL_AT,
    eyeLine: EYE_LINE[crop],
  });
  const active = useIdleQuirk({
    enabled: animated && state === "idle",
    quirk,
    quirks: PINGO_QUIRKS,
  });

  const loop = (name: string, duration = seconds) =>
    animated ? `${name} ${duration}s ease-in-out infinite` : "none";
  const bodyMotion = { idle: float, thinking: float, speaking: bounce, happy: hop }[state];
  const isHappy = state === "happy";

  return (
    <Box
      ref={rootRef}
      display="inline-flex"
      position="relative"
      flexShrink={0}
      width={`${px}px`}
      height={`${px}px`}
      data-mascot-size={px}
      data-mascot-state={state}
      data-mascot-animated={animated}
      data-mascot-quirk={active ?? "none"}
      css={{
        "& [data-part]": { transformBox: "fill-box", transformOrigin: "center" },
        "& [data-part='body']": { transformOrigin: "50% 100%", animation: loop(bodyMotion) },
        "& [data-part='pose'], & [data-part='tuft']": { transformOrigin: "50% 100%" },
        "& [data-part='tuft']": {
          animation: state === "speaking" || isHappy ? loop(wiggle) : "none",
        },
        // Flippers pivot at the shoulder.
        "& [data-part='flipper-left']": {
          transformOrigin: "84% 22%",
          animation: isHappy ? loop(flapLeft) : "none",
        },
        "& [data-part='flipper-right']": {
          transformOrigin: "70% 0%",
          animation: isHappy ? loop(flapRight) : "none",
        },
        "& [data-part='lid-left'], & [data-part='lid-right']": { animation: loop(blink, BLINK) },
        "& [data-part='beak-lower']": {
          animation: state === "speaking" ? loop(talk, seconds / 2) : "none",
        },
        // Under reduced motion the glint stops but stays lit, so `thinking` is
        // still legible without any movement.
        "& [data-part='glint']": {
          opacity: state === "thinking" ? 0.75 : 0,
          animation: state === "thinking" ? loop(glint, GLINT) : "none",
        },
        "& [data-part='face'], & [data-part='eyes']": {
          transition: "transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)",
        },
        // A frozen mark carries no quirk rules at all, not even inactive ones.
        ...(animated ? pingoQuirkCss() : {}),
        // One switch for the whole character: someone who asked the OS to calm
        // motion down gets him fully drawn and completely still.
        "@media (prefers-reduced-motion: reduce)": {
          "& *": { animation: "none !important", transition: "none !important" },
        },
      }}
    >
      <svg
        viewBox={VIEW_BOX[crop]}
        width="100%"
        height="100%"
        overflow={crop === "full" ? "visible" : "hidden"}
        aria-hidden="true"
      >
        <Paints uid={uid} />

        {/* Contact shadow: what puts him ON the page, not over it. */}
        <ellipse cx="50" cy="94.5" rx="31" ry="4" fill={ref("ground")} />

        <g data-part="body">
          <g data-part="pose">
            <path data-part="foot-left" d={FOOT_LEFT} fill={ref("beak")} />
            <path data-part="foot-right" d={FOOT_RIGHT} fill={ref("beak")} />

            <g data-part="flipper-left">
              <path d={FLIPPER_LEFT} fill={ref("wing")} stroke={RIM} {...RIM_STROKE} />
            </g>
            <g data-part="tuft">
              <path d={TUFT} fill={ref("wing")} stroke={RIM} {...RIM_STROKE} />
            </g>

            {/* The rim is a hairline of light: without it, a black penguin
                disappears on a black page. */}
            <path d={BODY} fill={ref("coat")} stroke={RIM} {...RIM_STROKE} />
            <ellipse
              cx="35"
              cy="21.5"
              rx="11"
              ry="4.6"
              transform="rotate(-28 35 21.5)"
              fill={ref("sheen")}
            />

            <g clipPath={ref("clip-body")}>
              <path d={BELLY} fill={ref("belly")} />
              <path d={BELLY} fill={ref("shade")} />
              <path
                d={FLIPPER_RIGHT}
                fill="#5b2b4a"
                opacity="0.22"
                transform="translate(-1.4 -1)"
              />
            </g>
            <g data-part="flipper-right">
              <path d={FLIPPER_RIGHT} fill={ref("wing")} stroke={RIM} {...RIM_STROKE} />
            </g>

            <g fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round">
              <path d="M29 24.6 Q33 21.6 38 22.4" />
              <path d="M62 21 Q67 19.8 71 23" />
            </g>

            <g ref={faceRef} data-part="face">
              <g data-part="glasses">
                {/* Worn crooked. The tilt sits on a plain group: a CSS
                    transform on a `data-part` would replace the attribute. */}
                <g transform="rotate(-4 50 40)">
                  <g fill="#23273f" opacity="0.2">
                    <rect {...LENS_LEFT} y="29.6" />
                    <rect {...LENS_RIGHT} y="29.6" />
                  </g>
                  <rect {...LENS_LEFT} fill={ref("lens")} />
                  <rect {...LENS_RIGHT} fill={ref("lens")} />

                  <g clipPath={ref("clip-lenses")}>
                    <g ref={eyesRef} data-part="eyes">
                      {isHappy ? (
                        // Eyes squeezed shut in a grin, "^ ^".
                        <g
                          fill="none"
                          stroke={ref("pupil")}
                          strokeWidth="3.2"
                          strokeLinecap="round"
                        >
                          <path d="M28 45 Q34.5 35.5 41 45" />
                          <path d="M59 45 Q65.5 35.5 72 45" />
                        </g>
                      ) : (
                        // `look` darts the eyes on a quirk, on top of the gaze.
                        <g data-part="look">
                          <Eye cx={35.5} iris={ref("iris")} pupil={ref("pupil")} />
                          <Eye cx={64.5} iris={ref("iris")} pupil={ref("pupil")} />
                        </g>
                      )}
                    </g>

                    {/* Half-lowered lids give him the unimpressed look. A
                        blink, a wink and sleep all slide the same lids. */}
                    {!isHappy && (
                      <>
                        <Lid part="lid-left" x={19} edge={36.2} fill={ref("lid")} />
                        <Lid part="lid-right" x={50} edge={35} fill={ref("lid")} />
                      </>
                    )}

                    <g data-part="glint" fill="#ffffff" opacity="0">
                      <path d="M32 55 L40 26 L44 26 L36 55 Z" />
                      <path d="M63 55 L71 26 L75 26 L67 55 Z" />
                    </g>
                  </g>

                  <g fill="none" stroke={ref("frame")} strokeWidth="4.4">
                    <rect {...LENS_LEFT} />
                    <rect {...LENS_RIGHT} />
                  </g>
                  <g
                    fill="none"
                    stroke="#ffffff"
                    strokeOpacity="0.4"
                    strokeWidth="0.9"
                    strokeLinecap="round"
                  >
                    <path d="M22 35 Q22.5 29 29 28.4" />
                    <path d="M53 35 Q53.5 29 60 28.4" />
                  </g>
                </g>
              </g>

              <path data-part="beak-lower" d={BEAK_LOWER} fill="#b4530b" />
              <path d={BEAK} fill={ref("beak")} />
              <path
                d="M44.5 54.2 Q50 56.6 55.5 54.2"
                fill="none"
                stroke="#b4530b"
                strokeWidth="1.1"
                strokeLinecap="round"
              />
              <ellipse cx="48" cy="51" rx="2.6" ry="0.9" fill="#ffffff" opacity="0.6" />
            </g>

            <Snore />
          </g>
        </g>
      </svg>
    </Box>
  );
}

function Eye({ cx, iris, pupil }: { cx: number; iris: string; pupil: string }) {
  return (
    <>
      <circle cx={cx} cy="42" r="9.6" fill={iris} />
      <circle cx={cx} cy="42" r="6.2" fill={pupil} />
      <circle cx={cx + 2.7} cy="39" r="2.2" fill="#ffffff" />
      <circle cx={cx - 2.5} cy="45.4" r="1" fill="#ffffff" opacity="0.7" />
    </>
  );
}

/** An eyelid, tall enough to cover the lens once it slides down by `LID_CLOSED`. */
function Lid({ part, x, edge, fill }: { part: string; x: number; edge: number; fill: string }) {
  return (
    <g data-part={part}>
      <rect x={x} y={edge - 26} width="31" height="26" fill={fill} />
      <path d={`M${x} ${edge} h31`} stroke="#1c2036" strokeWidth="1.2" />
      {/* The closed eye, "◡". Behind the frame until the lid comes down. */}
      <path
        d={`M${x + 9} ${edge - 9} q6.5 5 13 0`}
        fill="none"
        stroke="#1c2036"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </g>
  );
}

/** The Zzz floating up off the tuft while he sleeps. */
function Snore() {
  const z = (x: number, y: number, s: number) => `M${x} ${y} h${s} l-${s} ${s} h${s}`;
  return (
    <g
      data-part="zzz"
      opacity="0"
      fill="none"
      stroke="#7c86a8"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path data-part="z1" d={z(74, 22, 3.5)} />
      <path data-part="z2" d={z(79, 15, 4.5)} />
      <path data-part="z3" d={z(84, 7, 5.5)} />
    </g>
  );
}

/** The gradients and clips, under ids unique to this mascot. */
function Paints({ uid }: { uid: string }) {
  return (
    <defs>
      <radialGradient id={`${uid}-coat`} cx="0.38" cy="0.3" r="0.85" fx="0.3" fy="0.16">
        <stop offset="0" stopColor="#66708f" />
        <stop offset="0.35" stopColor="#343b57" />
        <stop offset="0.72" stopColor="#1c2036" />
        <stop offset="1" stopColor="#0e1020" />
      </radialGradient>
      <radialGradient id={`${uid}-wing`} cx="0.5" cy="0.5" r="0.7" fx="0.35" fy="0.2">
        <stop offset="0" stopColor="#4b5475" />
        <stop offset="0.6" stopColor="#262b45" />
        <stop offset="1" stopColor="#12152a" />
      </radialGradient>
      <linearGradient id={`${uid}-belly`} x1="0.45" y1="0" x2="0.55" y2="1">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="0.5" stopColor="#fff6f1" />
        <stop offset="0.78" stopColor="#ffd3c1" />
        <stop offset="1" stopColor="#f39c86" />
      </linearGradient>
      <radialGradient id={`${uid}-shade`} cx="0.4" cy="0.35" r="0.75">
        <stop offset="0.6" stopColor="#5b2b4a" stopOpacity="0" />
        <stop offset="1" stopColor="#5b2b4a" stopOpacity="0.28" />
      </radialGradient>
      <radialGradient id={`${uid}-sheen`}>
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.5" />
        <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${uid}-lens`} cx="0.5" cy="0.6" r="0.7">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="1" stopColor="#dfe4ee" />
      </radialGradient>
      <radialGradient id={`${uid}-iris`} cx="0.5" cy="0.62" r="0.55">
        <stop offset="0" stopColor="#ffd166" />
        <stop offset="0.6" stopColor="#f7a325" />
        <stop offset="1" stopColor="#c9660e" />
      </radialGradient>
      <radialGradient id={`${uid}-pupil`} cx="0.4" cy="0.35" r="0.7">
        <stop offset="0" stopColor="#35304a" />
        <stop offset="1" stopColor="#0b0912" />
      </radialGradient>
      <linearGradient id={`${uid}-frame`} x1="0" y1="0" x2="0.6" y2="1">
        <stop offset="0" stopColor="#3a3f52" />
        <stop offset="0.4" stopColor="#14151d" />
        <stop offset="1" stopColor="#07080c" />
      </linearGradient>
      <linearGradient id={`${uid}-beak`} x1="0.2" y1="0" x2="0.7" y2="1">
        <stop offset="0" stopColor="#ffd05a" />
        <stop offset="0.5" stopColor="#ffa62b" />
        <stop offset="1" stopColor="#e87412" />
      </linearGradient>
      <linearGradient id={`${uid}-lid`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#7682ab" />
        <stop offset="1" stopColor="#a9b4d6" />
      </linearGradient>
      <radialGradient id={`${uid}-ground`}>
        <stop offset="0" stopColor="#15172a" stopOpacity="0.32" />
        <stop offset="1" stopColor="#15172a" stopOpacity="0" />
      </radialGradient>
      <clipPath id={`${uid}-clip-body`}>
        <path d={BODY} />
      </clipPath>
      <clipPath id={`${uid}-clip-lenses`}>
        <rect {...LENS_LEFT} />
        <rect {...LENS_RIGHT} />
      </clipPath>
    </defs>
  );
}

const RIM = "#aab4d8";
const RIM_STROKE = { strokeOpacity: 0.3, strokeWidth: 0.6 } as const;

const LENS_LEFT = { x: 21, y: 28, width: 27, height: 25, rx: 8.5 } as const;
const LENS_RIGHT = { ...LENS_LEFT, x: 52 } as const;

/** An egg, wide at the bottom. */
const BODY =
  "M50 14 C68 14 78 25 81 42 C83 54 88 62 87 74 C85 87 70 91 50 91 " +
  "C30 91 15 87 13 74 C12 62 17 54 19 42 C22 25 32 14 50 14 Z";
/** The white of the face and the belly, one shape pinched at the neck. */
const BELLY =
  "M47 30 C62 27 75 33 75 45 C75 52 73 55 70 58 C77 68 77 80 70 92 " +
  "L28 92 C18 82 19 66 27 57 C24 53 23 50 23.5 45 C24.5 36 34 31 47 30 Z";
const TUFT =
  "M42 19 C39 13 36 10.5 31 9.5 C36 8 41 8.8 44.5 11 C43 7 43.5 3.6 45.5 0.5 " +
  "C47 4 49.5 6.4 51.5 8 C53 4.2 56.5 1.8 61 1.6 C58 4.4 57 7.4 57.2 10 " +
  "C60.4 8.6 64.5 8.8 68 11 C63 11.8 59.5 14.5 58 19 Z";
const FLIPPER_LEFT =
  "M19 50 C10 55 3.5 67 5 78 C5.8 83 11 82.5 14.5 78.5 C19 73 22 64 23 55 Z";
/** Folded over the belly. */
const FLIPPER_RIGHT =
  "M80.5 52 C91 60 92.5 77 83 85.5 C75 92 63 90 57.5 82.5 " +
  "C68 83.5 74.5 76.5 75.5 66 C76 60 77 55 80.5 52 Z";
const FOOT_LEFT =
  "M24 92.5 C23 88 30 85 35 86 C42 84 48 88 46.5 92.5 C45.5 95.6 42.5 95.4 41 93.8 " +
  "C39.5 96.2 36.2 96.2 34.8 94 C33 96.2 30 96 29 93.8 C27.5 95.4 24.6 95.2 24 92.5 Z";
const FOOT_RIGHT =
  "M76 92.5 C77 88 70 85 65 86 C58 84 52 88 53.5 92.5 C54.5 95.6 57.5 95.4 59 93.8 " +
  "C60.5 96.2 63.8 96.2 65.2 94 C67 96.2 70 96 71 93.8 C72.5 95.4 75.4 95.2 76 92.5 Z";
const BEAK =
  "M42.8 51.2 C46 48.2 54 48.2 57.2 51.2 C58.6 53 54 60.8 50 61.6 C46 60.8 41.4 53 42.8 51.2 Z";
/** Hidden behind the beak until he speaks. */
const BEAK_LOWER = "M44.5 54 C47 52.6 53 52.6 55.5 54 C55.6 57 53 60.8 50 61.4 C47 60.8 44.4 57 44.5 54 Z";
