import { defineSemanticTokens } from "@chakra-ui/react";

// Semantic aliases (Chakra v3), one `_light` and one `_dark` value each. Never
// `base`: several of these names also exist in Chakra's defaults (`bg.*`,
// `fg.*`, `border.*`, `shadows.xs…2xl`), which use `_light`. The merge would keep
// both keys, and Chakra's `_light` would beat our `base` in light mode.
//
// The interface is black and gray. Color means something: a state (`status.*`)
// or the backdrop behind the glass (`bg.sky.*`), never decoration.
export const semanticTokens = defineSemanticTokens({
  colors: {
    bg: {
      // Chakra's own neutral slots, restated so every stock component (menu,
      // popover, dialog, select…) paints from the same palette. `panel` fills
      // the floating layers: it must be the ELEVATED surface.
      DEFAULT: { value: { _light: "#ffffff", _dark: "#1a1918" } },
      subtle: { value: { _light: "{colors.neutral.50}", _dark: "#161514" } },
      emphasized: { value: { _light: "{colors.neutral.200}", _dark: "#34322f" } },
      panel: { value: { _light: "#ffffff", _dark: "#211f1e" } },
      // Pages without the frame (phones).
      canvas: { value: { _light: "{colors.neutral.50}", _dark: "#0f0e0d" } },
      // The content panel inside the frame.
      shell: { value: { _light: "#ffffff", _dark: "#141312" } },
      surface: { value: { _light: "#ffffff", _dark: "#1a1918" } },
      elevated: { value: { _light: "#ffffff", _dark: "#211f1e" } },
      // A quiet box inside a card, the header band of a list, a read-only field.
      sunken: { value: { _light: "{colors.neutral.50}", _dark: "#121110" } },
      muted: { value: { _light: "{colors.neutral.50}", _dark: "rgba(255, 255, 255, 0.03)" } },
      hover: { value: { _light: "{colors.neutral.100}", _dark: "rgba(255, 255, 255, 0.06)" } },
      active: { value: { _light: "{colors.neutral.200}", _dark: "rgba(255, 255, 255, 0.10)" } },
      glass: { value: { _light: "rgba(255, 255, 255, 0.82)", _dark: "rgba(26, 25, 24, 0.82)" } },
      topbar: { value: { _light: "rgba(255, 255, 255, 0.92)", _dark: "rgba(20, 19, 18, 0.90)" } },
      // Tooltip chip: ink on light, paper on dark.
      ink: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.100}" } },
      // The sky behind the frame, top to bottom, with its clouds
      // (`SkyBackdrop`). The only decorative color in the system.
      sky: {
        high: { value: { _light: "#86bbdc", _dark: "#101a26" } },
        mid: { value: { _light: "#d7e4ea", _dark: "#1d2a36" } },
        low: { value: { _light: "#a3b8c1", _dark: "#0f171c" } },
        cloud: { value: { _light: "rgba(255, 255, 255, 0.85)", _dark: "rgba(255, 255, 255, 0.07)" } },
      },
      // The glass frame: a translucent sheet over the sky, blurred by the shell,
      // with a bright rim (`border.glass`, `shadows.glass`). The rail has no
      // fill of its own and lives on this glass.
      frame: { value: { _light: "rgba(255, 255, 255, 0.36)", _dark: "rgba(255, 255, 255, 0.06)" } },
      // The active item of the rail: a light tile on the glass.
      "nav-active": { value: { _light: "#f7f7f5", _dark: "rgba(255, 255, 255, 0.14)" } },
      "nav-hover": { value: { _light: "rgba(255, 255, 255, 0.40)", _dark: "rgba(255, 255, 255, 0.07)" } },
      // The primary action is ink on light and paper on dark.
      brand: {
        subtle: { value: { _light: "{colors.neutral.100}", _dark: "rgba(255, 255, 255, 0.08)" } },
        "subtle-hover": { value: { _light: "{colors.neutral.200}", _dark: "rgba(255, 255, 255, 0.12)" } },
        emphasis: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.50}" } },
        solid: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.50}" } },
        "solid-hover": { value: { _light: "{colors.neutral.700}", _dark: "{colors.neutral.200}" } },
        "solid-active": { value: { _light: "{colors.neutral.950}", _dark: "{colors.neutral.300}" } },
      },
      // Modal/drawer scrim: the page recedes rather than blacks out.
      overlay: { value: { _light: "rgba(20, 20, 18, 0.20)", _dark: "rgba(0, 0, 0, 0.56)" } },
    },
    // Chakra's foreground slots (stock components read `fg`, `fg.muted`).
    fg: {
      DEFAULT: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.100}" } },
      muted: { value: { _light: "{colors.neutral.500}", _dark: "#9c9a96" } },
      subtle: { value: { _light: "{colors.neutral.400}", _dark: "#6d6b67" } },
    },
    text: {
      primary: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.100}" } },
      secondary: { value: { _light: "{colors.neutral.600}", _dark: "#bcbab6" } },
      muted: { value: { _light: "{colors.neutral.500}", _dark: "#9c9a96" } },
      // Lighter than `muted`, so an empty field never reads like a filled one.
      placeholder: { value: { _light: "{colors.neutral.400}", _dark: "#6d6b67" } },
      disabled: { value: { _light: "{colors.neutral.300}", _dark: "#4a4844" } },
      inverse: { value: { _light: "#ffffff", _dark: "{colors.neutral.950}" } },
      link: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.50}" } },
      brand: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.50}" } },
      // Icons at rest on the glass rail.
      rail: { value: { _light: "{colors.neutral.700}", _dark: "#c9c7c3" } },
      // On the tooltip chip (`bg.ink`).
      onInk: { value: { _light: "{colors.neutral.50}", _dark: "{colors.neutral.900}" } },
      // On `bg.brand.solid`: it flips with the fill, so never use it on red.
      onBrand: { value: { _light: "#ffffff", _dark: "{colors.neutral.900}" } },
    },
    border: {
      // One hairline family; `strong` only for hover and focus affordances.
      DEFAULT: { value: { _light: "{colors.neutral.200}", _dark: "rgba(255, 255, 255, 0.09)" } },
      muted: { value: { _light: "{colors.neutral.100}", _dark: "rgba(255, 255, 255, 0.06)" } },
      subtle: { value: { _light: "{colors.neutral.200}", _dark: "rgba(255, 255, 255, 0.09)" } },
      default: { value: { _light: "#e2e1df", _dark: "rgba(255, 255, 255, 0.13)" } },
      emphasized: { value: { _light: "{colors.neutral.300}", _dark: "rgba(255, 255, 255, 0.18)" } },
      strong: { value: { _light: "{colors.neutral.300}", _dark: "rgba(255, 255, 255, 0.22)" } },
      // The bright rim of a glass surface.
      glass: { value: { _light: "rgba(255, 255, 255, 0.70)", _dark: "rgba(255, 255, 255, 0.12)" } },
      brand: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.50}" } },
      focus: { value: { _light: "{colors.neutral.600}", _dark: "{colors.neutral.400}" } },
    },
    status: {
      // The only green: connected, delivered, saved.
      success: {
        fg: { value: { _light: "{colors.green.700}", _dark: "{colors.green.300}" } },
        solid: { value: { _light: "{colors.green.600}", _dark: "{colors.green.400}" } },
        bg: { value: { _light: "{colors.green.50}", _dark: "rgba(34, 197, 94, 0.12)" } },
        border: { value: { _light: "{colors.green.200}", _dark: "rgba(34, 197, 94, 0.30)" } },
      },
      // Purple, never yellow or orange (project rule).
      warning: {
        fg: { value: { _light: "{colors.purple.600}", _dark: "{colors.purple.300}" } },
        solid: { value: { _light: "{colors.purple.600}", _dark: "{colors.purple.400}" } },
        bg: { value: { _light: "{colors.purple.50}", _dark: "rgba(168, 85, 247, 0.12)" } },
        border: { value: { _light: "{colors.purple.200}", _dark: "rgba(168, 85, 247, 0.30)" } },
      },
      error: {
        fg: { value: { _light: "{colors.red.700}", _dark: "{colors.red.300}" } },
        solid: { value: { _light: "{colors.red.600}", _dark: "{colors.red.400}" } },
        bg: { value: { _light: "{colors.red.50}", _dark: "rgba(239, 68, 68, 0.12)" } },
        border: { value: { _light: "{colors.red.200}", _dark: "rgba(239, 68, 68, 0.30)" } },
      },
      // The only blue of the interface: live work (a device pairing, a message
      // being sent). In green it would read as "connected".
      info: {
        fg: { value: { _light: "#2556b8", _dark: "#9dbdf5" } },
        solid: { value: { _light: "#316acd", _dark: "#6f9ff0" } },
        bg: { value: { _light: "#eef4fd", _dark: "rgba(111, 159, 240, 0.12)" } },
        border: { value: { _light: "#c5d8f7", _dark: "rgba(111, 159, 240, 0.30)" } },
      },
      neutral: {
        fg: { value: { _light: "{colors.neutral.600}", _dark: "#bcbab6" } },
        bg: { value: { _light: "{colors.neutral.100}", _dark: "rgba(255, 255, 255, 0.07)" } },
        border: { value: { _light: "{colors.neutral.200}", _dark: "rgba(255, 255, 255, 0.12)" } },
      },
    },
    // colorPalette slots: without them, `colorPalette="brand"` renders nothing.
    brand: {
      solid: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.50}" } },
      contrast: { value: { _light: "#ffffff", _dark: "{colors.neutral.900}" } },
      fg: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.50}" } },
      muted: { value: { _light: "{colors.neutral.200}", _dark: "rgba(255, 255, 255, 0.12)" } },
      subtle: { value: { _light: "{colors.neutral.100}", _dark: "rgba(255, 255, 255, 0.08)" } },
      emphasized: { value: { _light: "{colors.neutral.300}", _dark: "rgba(255, 255, 255, 0.18)" } },
      focusRing: { value: { _light: "{colors.neutral.600}", _dark: "{colors.neutral.400}" } },
    },
  },
  shadows: {
    // Surfaces are separated by 1px borders; elevation is for what floats. Each
    // level is a hairline ring, a tight contact shadow and a soft ambient one.
    // In dark mode the ring becomes a rim of light. Chakra's stock recipes read
    // the bare `xs…2xl` keys.
    xs: {
      value: {
        _light: "0 0 0 1px rgba(20, 20, 18, 0.05), 0 1px 2px rgba(20, 20, 18, 0.04)",
        _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 0 0 1px rgba(255, 255, 255, 0.06), 0 1px 2px rgba(0, 0, 0, 0.40)",
      },
    },
    sm: {
      value: {
        _light: "0 0 0 1px rgba(20, 20, 18, 0.05), 0 2px 6px -2px rgba(20, 20, 18, 0.08)",
        _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 0 0 1px rgba(255, 255, 255, 0.06), 0 2px 6px -2px rgba(0, 0, 0, 0.50)",
      },
    },
    md: {
      value: {
        _light: "0 0 0 1px rgba(20, 20, 18, 0.05), 0 8px 20px -6px rgba(20, 20, 18, 0.12)",
        _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.05), 0 0 0 1px rgba(255, 255, 255, 0.07), 0 8px 20px -6px rgba(0, 0, 0, 0.60)",
      },
    },
    lg: {
      value: {
        _light: "0 0 0 1px rgba(20, 20, 18, 0.05), 0 4px 8px -2px rgba(20, 20, 18, 0.05), 0 16px 36px -10px rgba(20, 20, 18, 0.16)",
        _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 0 0 1px rgba(255, 255, 255, 0.08), 0 16px 36px -10px rgba(0, 0, 0, 0.70)",
      },
    },
    xl: {
      value: {
        _light: "0 0 0 1px rgba(20, 20, 18, 0.05), 0 8px 16px -4px rgba(20, 20, 18, 0.06), 0 28px 56px -16px rgba(20, 20, 18, 0.22)",
        _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 0 0 1px rgba(255, 255, 255, 0.08), 0 28px 56px -16px rgba(0, 0, 0, 0.75)",
      },
    },
    "2xl": {
      value: {
        _light: "0 0 0 1px rgba(20, 20, 18, 0.05), 0 12px 24px -6px rgba(20, 20, 18, 0.08), 0 40px 80px -20px rgba(20, 20, 18, 0.26)",
        _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 0 0 1px rgba(255, 255, 255, 0.08), 0 40px 80px -20px rgba(0, 0, 0, 0.80)",
      },
    },
    shadow: {
      card: {
        value: {
          _light: "0 1px 2px rgba(20, 20, 18, 0.04)",
          _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.03)",
        },
      },
      cardHover: {
        value: {
          _light: "0 1px 2px rgba(20, 20, 18, 0.05), 0 8px 20px -10px rgba(20, 20, 18, 0.16)",
          _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.05), 0 8px 20px -10px rgba(0, 0, 0, 0.60)",
        },
      },
      panel: {
        value: {
          _light: "{shadows.lg}",
          _dark: "{shadows.lg}",
        },
      },
      lg: {
        value: {
          _light: "{shadows.xl}",
          _dark: "{shadows.xl}",
        },
      },
      inner: {
        value: {
          _light: "inset 0 1px 2px rgba(20, 20, 18, 0.05)",
          _dark: "inset 0 1px 2px rgba(0, 0, 0, 0.30)",
        },
      },
      // The resting edge of a button, a field or an icon tile.
      control: {
        value: {
          _light: "0 1px 2px rgba(20, 20, 18, 0.06)",
          _dark: "0 1px 2px rgba(0, 0, 0, 0.30)",
        },
      },
      // Pombo only: the logo tile, the auth card and the pulse of a connected
      // device (its keyframes interpolate the last two).
      brandMark: {
        value: {
          _light: "0 1px 2px rgba(20, 20, 18, 0.08), 0 12px 28px -12px rgba(20, 20, 18, 0.30)",
          _dark: "0 1px 2px rgba(0, 0, 0, 0.40), 0 12px 28px -12px rgba(0, 0, 0, 0.70)",
        },
      },
      authCard: {
        value: {
          _light: "0 0 0 1px rgba(20, 20, 18, 0.04), 0 1px 2px rgba(20, 20, 18, 0.05)",
          _dark: "0 0 0 1px rgba(255, 255, 255, 0.06), 0 1px 2px rgba(0, 0, 0, 0.40)",
        },
      },
      liveLow: {
        value: {
          _light: "0 0 0 1px rgba(22, 163, 74, 0.12), 0 0 22px rgba(22, 163, 74, 0.05)",
          _dark: "0 0 0 1px rgba(74, 222, 128, 0.12), 0 0 22px rgba(74, 222, 128, 0.05)",
        },
      },
      liveHigh: {
        value: {
          _light: "0 0 0 1px rgba(22, 163, 74, 0.26), 0 0 30px rgba(22, 163, 74, 0.10)",
          _dark: "0 0 0 1px rgba(74, 222, 128, 0.26), 0 0 30px rgba(74, 222, 128, 0.10)",
        },
      },
    },
    // The active tile of the rail.
    "nav-active": {
      value: {
        _light: "0 1px 2px rgba(20, 20, 18, 0.08)",
        _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.08)",
      },
    },
    // The glass frame: a bright inner rim and a soft drop onto the sky.
    glass: {
      value: {
        _light: "inset 0 0 0 1px rgba(255, 255, 255, 0.55), 0 1px 2px rgba(20, 20, 18, 0.06), 0 12px 32px -8px rgba(20, 20, 18, 0.20), 0 40px 80px -40px rgba(20, 20, 18, 0.30)",
        _dark: "inset 0 0 0 1px rgba(255, 255, 255, 0.06), 0 12px 32px -8px rgba(0, 0, 0, 0.50), 0 40px 80px -40px rgba(0, 0, 0, 0.80)",
      },
    },
    // The content panel inside the frame.
    frame: {
      value: {
        _light: "0 0 0 1px rgba(20, 20, 18, 0.05), 0 1px 3px rgba(20, 20, 18, 0.06)",
        _dark: "0 0 0 1px rgba(255, 255, 255, 0.07), 0 1px 3px rgba(0, 0, 0, 0.40)",
      },
    },
    // Focus: bare keys, so `boxShadow: "outline"` keeps working.
    outline: {
      value: {
        _light: "0 0 0 3px rgba(20, 20, 18, 0.22)",
        _dark: "0 0 0 3px rgba(255, 255, 255, 0.30)",
      },
    },
    "input-focus": {
      value: {
        _light: "0 0 0 3px rgba(20, 20, 18, 0.07)",
        _dark: "0 0 0 3px rgba(255, 255, 255, 0.10)",
      },
    },
    "input-error": {
      value: {
        _light: "0 0 0 3px rgba(220, 38, 38, 0.12)",
        _dark: "0 0 0 3px rgba(248, 113, 113, 0.20)",
      },
    },
  },
});
