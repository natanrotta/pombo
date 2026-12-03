import { useCallback, useRef } from "react";
import { Box, Flex } from "@chakra-ui/react";
import { AnimatePresence, motion } from "framer-motion";
import { useLocation, useOutlet } from "react-router-dom";
import { EASE_ORGANIC } from "@/shared/constants/animation";

const MotionBox = motion.create(Box);

/** The old page leaves fast and only then the new one comes in (`wait`): the
 *  new screen starts to show after 80 ms and is fully in at 200 ms, the budget
 *  of a screen switch. */
const EXIT = { duration: 0.08, ease: EASE_ORGANIC };
const ENTER = { duration: 0.12, ease: EASE_ORGANIC };

/**
 * Cross-fade between routes, keyed by pathname. No route in the app swaps its
 * URL in place (no `/x/new → /x/{id}` flow), so the pathname is a stable key.
 *
 * The shell's scroll root outlives the routes, so it would keep the previous
 * page's scroll: it goes back to the top once the old page has faded out, so
 * the old page never jumps while it leaves. Both boxes are flex columns that
 * grow, so a page can fill the height left in the panel.
 */
export function PageTransition() {
  const location = useLocation();
  const outlet = useOutlet();
  const rootRef = useRef<HTMLDivElement>(null);

  const resetScroll = useCallback(() => {
    const scrollRoot = rootRef.current?.closest("[data-app-scroll]");
    if (scrollRoot) scrollRoot.scrollTop = 0;
  }, []);

  return (
    <Flex ref={rootRef} direction="column" flex="1 0 auto">
      <AnimatePresence mode="wait" initial={false} onExitComplete={resetScroll}>
        <MotionBox
          key={location.pathname}
          display="flex"
          flexDirection="column"
          flex="1 0 auto"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6, transition: EXIT }}
          transition={ENTER}
        >
          {outlet}
        </MotionBox>
      </AnimatePresence>
    </Flex>
  );
}
