import { keyframes } from "@emotion/react";

/*
 * Pingo's idle quirks: what he does on his own between states, so he feels
 * alive instead of looping one float. Each is a short one-shot keyed on the
 * root's `data-mascot-quirk`; `./mascotQuirks` decides which one plays.
 *
 *   wink     one eyelid drops while the head tilts
 *   look     the eyes dart left, right and up, curious
 *   wave     the left flipper goes up and waves hello
 *   boing    a little hop, the tuft wobbling like a spring
 *   waddle   a penguin walk on the spot, feet lifting in turn
 *   glasses  the glasses slip down the beak and he tosses them back up
 *   sleepy   (after the mouse and keyboard rest) eyelids close, the tuft droops, Zzz
 */

export type PingoQuirk = "wink" | "look" | "wave" | "boing" | "waddle" | "glasses";

/** Seconds of one run of each quirk. */
export const PINGO_QUIRKS: Record<PingoQuirk, number> = {
  wink: 2.2,
  look: 3.4,
  wave: 2.8,
  boing: 1.6,
  waddle: 3.2,
  glasses: 2.8,
};
/** Seconds the eyelids take to close when he falls asleep; the snore then loops. */
const FALL_ASLEEP = 1.8;
const BREATHE = 3.4;

/** How far an eyelid travels to cover the lens, in viewBox units. */
export const LID_CLOSED = 15;

const winkLid = keyframes`
  0%, 18%, 62%, 100% { transform: translateY(0); }
  26%, 54%           { transform: translateY(${LID_CLOSED}px); }
`;
const winkTilt = keyframes`
  0%, 100% { transform: rotate(0deg); }
  22%, 58% { transform: rotate(-6deg); }
`;
const lookAround = keyframes`
  0%, 100%  { transform: translate(0, 0); }
  12%, 30%  { transform: translate(-3px, 0.4px); }
  40%, 58%  { transform: translate(3px, 0.4px); }
  68%, 86%  { transform: translate(0, -2px); }
`;
const lookLean = keyframes`
  0%, 100% { transform: rotate(0deg); }
  12%, 30% { transform: rotate(-3deg); }
  40%, 58% { transform: rotate(3deg); }
`;
const waveHello = keyframes`
  0%, 100% { transform: rotate(0deg); }
  15%      { transform: rotate(110deg); }
  27%      { transform: rotate(85deg); }
  39%      { transform: rotate(118deg); }
  51%      { transform: rotate(85deg); }
  63%      { transform: rotate(118deg); }
  80%      { transform: rotate(98deg); }
`;
const waveLean = keyframes`
  0%, 100% { transform: rotate(0deg); }
  15%, 80% { transform: rotate(4deg); }
`;
const boingHop = keyframes`
  0%, 100% { transform: translateY(0) scale(1, 1); }
  18%      { transform: translateY(0) scale(1.08, 0.9); }
  42%      { transform: translateY(-9px) scale(0.94, 1.08); }
  66%      { transform: translateY(0) scale(1.06, 0.94); }
  80%      { transform: translateY(0) scale(1, 1); }
`;
const boingTuft = keyframes`
  0%, 100% { transform: rotate(0deg); }
  30%      { transform: rotate(-14deg); }
  45%      { transform: rotate(12deg); }
  60%      { transform: rotate(-8deg); }
  75%      { transform: rotate(5deg); }
  88%      { transform: rotate(-2deg); }
`;
const waddleSway = keyframes`
  0%, 100%      { transform: rotate(0deg); }
  12%, 37%, 62% { transform: rotate(-6deg); }
  25%, 50%, 75% { transform: rotate(6deg); }
  88%           { transform: rotate(-2deg); }
`;
const waddleFootLeft = keyframes`
  0%, 12%, 37%, 62%, 88%, 100% { transform: translateY(0); }
  25%, 50%, 75%                { transform: translateY(-2.5px); }
`;
const waddleFootRight = keyframes`
  0%, 25%, 50%, 75%, 100% { transform: translateY(0); }
  12%, 37%, 62%           { transform: translateY(-2.5px); }
`;
const waddleFlipper = keyframes`
  0%, 100%      { transform: rotate(0deg); }
  12%, 37%, 62% { transform: rotate(8deg); }
  25%, 50%, 75% { transform: rotate(30deg); }
`;
const glassesSlip = keyframes`
  0%, 100%  { transform: translateY(0) rotate(0deg); }
  30%, 52%  { transform: translateY(4px) rotate(3deg); }
  64%       { transform: translateY(-1.5px) rotate(-1deg); }
  74%       { transform: translateY(0) rotate(0deg); }
`;
const glassesNod = keyframes`
  0%, 100%  { transform: rotate(0deg) translateY(0); }
  30%, 52%  { transform: rotate(2deg) translateY(1px); }
  64%       { transform: rotate(-2deg) translateY(-2px); }
  76%       { transform: rotate(0deg) translateY(0); }
`;
const lidClose = keyframes`
  0%   { transform: translateY(0); }
  35%  { transform: translateY(${LID_CLOSED * 0.6}px); }
  50%  { transform: translateY(${LID_CLOSED * 0.35}px); }
  100% { transform: translateY(${LID_CLOSED}px); }
`;
const droop = keyframes`
  0%   { transform: rotate(0deg); }
  100% { transform: rotate(22deg); }
`;
const breathe = keyframes`
  0%, 100% { transform: rotate(-3deg) translateY(0) scale(1, 1); }
  50%      { transform: rotate(-3deg) translateY(0.5px) scale(1.02, 0.98); }
`;
const snore = keyframes`
  0%        { opacity: 0; transform: translate(0, 0) scale(0.6); }
  20%       { opacity: 1; }
  70%, 100% { opacity: 0; transform: translate(7px, -14px) scale(1.15); }
`;

/** The quirk rules for Pingo's root `css`, spread only when he is animated. */
export function pingoQuirkCss() {
  const run = (name: string, seconds: number) => `${name} ${seconds}s ease-in-out infinite`;
  const once = (name: string, seconds: number) => `${name} ${seconds}s ease-in forwards`;
  const when = (q: PingoQuirk | "sleepy", ...parts: string[]) =>
    parts.map((p) => `&[data-mascot-quirk='${q}'] [data-part='${p}']`).join(", ");

  return {
    [when("wink", "lid-left")]: { animation: run(winkLid, PINGO_QUIRKS.wink) },
    [when("wink", "pose")]: { animation: run(winkTilt, PINGO_QUIRKS.wink) },

    [when("look", "look")]: { animation: run(lookAround, PINGO_QUIRKS.look) },
    [when("look", "pose")]: { animation: run(lookLean, PINGO_QUIRKS.look) },

    [when("wave", "flipper-left")]: { animation: run(waveHello, PINGO_QUIRKS.wave) },
    [when("wave", "pose")]: { animation: run(waveLean, PINGO_QUIRKS.wave) },

    [when("boing", "pose")]: { animation: run(boingHop, PINGO_QUIRKS.boing) },
    [when("boing", "tuft")]: { animation: run(boingTuft, PINGO_QUIRKS.boing) },

    [when("waddle", "pose")]: { animation: run(waddleSway, PINGO_QUIRKS.waddle) },
    [when("waddle", "foot-left")]: { animation: run(waddleFootLeft, PINGO_QUIRKS.waddle) },
    [when("waddle", "foot-right")]: { animation: run(waddleFootRight, PINGO_QUIRKS.waddle) },
    [when("waddle", "flipper-left")]: { animation: run(waddleFlipper, PINGO_QUIRKS.waddle) },

    [when("glasses", "glasses")]: { animation: run(glassesSlip, PINGO_QUIRKS.glasses) },
    [when("glasses", "pose")]: { animation: run(glassesNod, PINGO_QUIRKS.glasses) },

    [when("sleepy", "pose")]: { animation: run(breathe, BREATHE) },
    [when("sleepy", "lid-left", "lid-right")]: { animation: once(lidClose, FALL_ASLEEP) },
    [when("sleepy", "tuft")]: { animation: once(droop, FALL_ASLEEP) },
    [when("sleepy", "zzz")]: { opacity: 1 },
    [when("sleepy", "z1", "z2", "z3")]: {
      opacity: 0,
      animation: `${snore} 2.4s ease-out ${FALL_ASLEEP}s infinite`,
    },
    [when("sleepy", "z2")]: { animationDelay: `${FALL_ASLEEP + 0.8}s` },
    [when("sleepy", "z3")]: { animationDelay: `${FALL_ASLEEP + 1.6}s` },
  };
}
