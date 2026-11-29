import { motion, useReducedMotion } from "framer-motion";
import type { CSSProperties } from "react";

interface SlidingHighlightProps {
  /** Items that share this id share one highlight, which slides between them. */
  layoutId: string;
  radius?: "lg" | "full";
  /** CSS variables or values: this is a plain element, not a Chakra one. */
  style: CSSProperties;
}

/** The backdrop of the active nav item. It slides to the new item instead of
 *  snapping (it snaps under `prefers-reduced-motion`). */
export function SlidingHighlight({
  layoutId,
  radius = "lg",
  style,
}: SlidingHighlightProps) {
  const isReduced = useReducedMotion();

  return (
    <motion.div
      aria-hidden
      layoutId={layoutId}
      initial={false}
      transition={
        isReduced
          ? { duration: 0 }
          : { type: "spring", stiffness: 420, damping: 36, mass: 0.8 }
      }
      style={{
        position: "absolute",
        inset: 0,
        borderRadius: `var(--chakra-radii-${radius})`,
        pointerEvents: "none",
        ...style,
      }}
    />
  );
}
