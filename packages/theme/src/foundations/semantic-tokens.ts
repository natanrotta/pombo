import { defineSemanticTokens } from "@chakra-ui/react";

// Semantic aliases (Chakra v3), one `_light` and one `_dark` value each. Never
// `base`: several of these names also exist in Chakra's defaults (`bg.*`,
// `fg.*`, `border.*`, `shadows.xs…2xl`), which use `_light`. The merge would keep
// both keys, and Chakra's `_light` would beat our `base` in light mode.
//
// The values are the prototype's (`--panel`, `--bg-2`, `--bg-3`, `--line`,
// `--line-2`, `--text`, `--text-2`, `--text-3`, `--btn`…). The interface is
// black and gray. Color means something: a state (`status.*`), the
// conversation (`chat.*`) or the backdrop behind the glass (`bg.sky.*`), never
// decoration. Attention is violet: there is no yellow, orange or amber.
export const semanticTokens = defineSemanticTokens({
  colors: {
    bg: {
      // Chakra's own neutral slots, restated so every stock component (menu,
      // popover, dialog, select…) paints from the same palette.
      DEFAULT: { value: { _light: "#ffffff", _dark: "#0f0f10" } },
      subtle: { value: { _light: "{colors.neutral.50}", _dark: "#151516" } },
      emphasized: {
        value: { _light: "{colors.neutral.100}", _dark: "#1b1b1d" },
      },
      // The floating layers (menus, popovers, dialogs, drawers): the panel
      // itself, lifted by its shadow ring rather than by a lighter fill.
      panel: { value: { _light: "#ffffff", _dark: "#0f0f10" } },
      // The page around the panels (`--canvas`), and pages without the frame.
      canvas: { value: { _light: "#f6f6f7", _dark: "#0a0a0b" } },
      // The content panel inside the frame.
      shell: { value: { _light: "#ffffff", _dark: "#0f0f10" } },
      surface: { value: { _light: "#ffffff", _dark: "#0f0f10" } },
      elevated: { value: { _light: "#ffffff", _dark: "#0f0f10" } },
      // A quiet box inside a panel: the header band of a table, a read-only or
      // copy field (`--bg-2`).
      sunken: { value: { _light: "{colors.neutral.50}", _dark: "#151516" } },
      muted: { value: { _light: "{colors.neutral.50}", _dark: "#151516" } },
      // The hover of a ghost control, the track of a segmented control and a
      // tag (`--bg-3`).
      hover: { value: { _light: "{colors.neutral.100}", _dark: "#1b1b1d" } },
      active: { value: { _light: "{colors.neutral.200}", _dark: "#212123" } },
      glass: {
        value: {
          _light: "rgba(255, 255, 255, 0.82)",
          _dark: "rgba(15, 15, 16, 0.82)",
        },
      },
      topbar: {
        value: {
          _light: "rgba(255, 255, 255, 0.92)",
          _dark: "rgba(15, 15, 16, 0.90)",
        },
      },
      // Tooltip chip and the notice at the bottom of the screen: ink in both
      // modes, with a rim of light in dark.
      ink: { value: { _light: "{colors.neutral.900}", _dark: "#09090a" } },
      // The sky behind the frame, top to bottom, with its clouds
      // (`SkyBackdrop`). The only decorative color in the system.
      sky: {
        high: { value: { _light: "#86bbdc", _dark: "#101a26" } },
        mid: { value: { _light: "#d7e4ea", _dark: "#1d2a36" } },
        low: { value: { _light: "#a3b8c1", _dark: "#0f171c" } },
        cloud: {
          value: {
            _light: "rgba(255, 255, 255, 0.85)",
            _dark: "rgba(255, 255, 255, 0.07)",
          },
        },
      },
      // The glass frame: a translucent sheet over the sky, blurred by the shell,
      // with a bright rim (`border.glass`, `shadows.glass`). The rail has no
      // fill of its own and lives on this glass.
      frame: {
        value: {
          _light: "rgba(255, 255, 255, 0.36)",
          _dark: "rgba(255, 255, 255, 0.06)",
        },
      },
      // The active item of the rail: a light tile on the glass.
      "nav-active": {
        value: { _light: "#f7f7f7", _dark: "rgba(255, 255, 255, 0.14)" },
      },
      "nav-hover": {
        value: {
          _light: "rgba(255, 255, 255, 0.40)",
          _dark: "rgba(255, 255, 255, 0.07)",
        },
      },
      // The primary action is ink on light and paper on dark (`--btn`).
      brand: {
        subtle: {
          value: {
            _light: "{colors.neutral.100}",
            _dark: "rgba(255, 255, 255, 0.08)",
          },
        },
        "subtle-hover": {
          value: {
            _light: "{colors.neutral.200}",
            _dark: "rgba(255, 255, 255, 0.12)",
          },
        },
        emphasis: {
          value: { _light: "{colors.neutral.900}", _dark: "#ededed" },
        },
        solid: { value: { _light: "{colors.neutral.900}", _dark: "#ededed" } },
        "solid-hover": {
          value: { _light: "{colors.neutral.700}", _dark: "#ffffff" },
        },
        "solid-active": { value: { _light: "#000000", _dark: "#d4d4d4" } },
      },
      // Modal scrim: the page recedes behind a dim, slightly blurred veil.
      overlay: {
        value: { _light: "rgba(0, 0, 0, 0.40)", _dark: "rgba(0, 0, 0, 0.56)" },
      },
      // Drawer scrim: lighter, the page stays readable beside it.
      scrim: {
        value: { _light: "rgba(0, 0, 0, 0.18)", _dark: "rgba(0, 0, 0, 0.36)" },
      },
    },
    // Chakra's foreground slots (stock components read `fg`, `fg.muted`).
    fg: {
      DEFAULT: { value: { _light: "{colors.neutral.900}", _dark: "#ededed" } },
      muted: { value: { _light: "#6e6e6e", _dark: "#8a8a8a" } },
      subtle: { value: { _light: "#9a9a9a", _dark: "#5e5e60" } },
    },
    text: {
      primary: { value: { _light: "{colors.neutral.900}", _dark: "#ededed" } },
      secondary: {
        value: {
          _light: "{colors.neutral.600}",
          _dark: "{colors.neutral.400}",
        },
      },
      // `--text-3`, one notch darker in light mode so it keeps AA on the canvas.
      muted: { value: { _light: "#6e6e6e", _dark: "#8a8a8a" } },
      // Lighter than `muted`, so an empty field never reads like a filled one.
      placeholder: { value: { _light: "#9a9a9a", _dark: "#5e5e60" } },
      disabled: { value: { _light: "#c4c4c4", _dark: "#434346" } },
      inverse: { value: { _light: "#ffffff", _dark: "{colors.neutral.900}" } },
      link: { value: { _light: "{colors.neutral.900}", _dark: "#ededed" } },
      brand: { value: { _light: "{colors.neutral.900}", _dark: "#ededed" } },
      // Icons at rest on the glass rail.
      rail: { value: { _light: "#2a2a2a", _dark: "#c9c9c9" } },
      // On the ink chip (`bg.ink`).
      onInk: { value: { _light: "{colors.neutral.50}", _dark: "#ededed" } },
      // On `bg.brand.solid`: it flips with the fill, so never use it on red.
      onBrand: { value: { _light: "#ffffff", _dark: "{colors.neutral.900}" } },
    },
    border: {
      // `--line`: the hairline between surfaces and rows.
      DEFAULT: { value: { _light: "{colors.neutral.200}", _dark: "#212123" } },
      muted: { value: { _light: "{colors.neutral.100}", _dark: "#1b1b1d" } },
      subtle: { value: { _light: "{colors.neutral.200}", _dark: "#212123" } },
      // `--line-2`: the edge of a control (button, field, checkbox).
      default: { value: { _light: "{colors.neutral.300}", _dark: "#2c2c2f" } },
      emphasized: { value: { _light: "#d4d4d4", _dark: "#36363a" } },
      // The edge of a control under the pointer.
      strong: { value: { _light: "#c4c4c4", _dark: "#434346" } },
      // The bright rim of a glass surface.
      glass: {
        value: {
          _light: "rgba(255, 255, 255, 0.70)",
          _dark: "rgba(255, 255, 255, 0.12)",
        },
      },
      brand: { value: { _light: "{colors.neutral.900}", _dark: "#ededed" } },
      // The edge of a focused field.
      focus: { value: { _light: "#8c8c8c", _dark: "#7a7a7c" } },
    },
    status: {
      // The only green: connected, delivered, saved.
      success: {
        // On the ink chip (`bg.ink`), which is dark in both modes.
        onInk: { value: { _light: "#4cc38a", _dark: "#4cc38a" } },
        fg: { value: { _light: "#18794e", _dark: "#4cc38a" } },
        solid: { value: { _light: "#18794e", _dark: "#2f9e6a" } },
        bg: { value: { _light: "#eaf6ef", _dark: "rgba(76, 195, 138, 0.10)" } },
        border: {
          value: { _light: "#cbe8d6", _dark: "rgba(76, 195, 138, 0.28)" },
        },
      },
      // Attention is violet, never yellow or orange (project rule).
      warning: {
        // On the ink chip (`bg.ink`), which is dark in both modes.
        onInk: { value: { _light: "#a594ff", _dark: "#a594ff" } },
        fg: { value: { _light: "#6550c9", _dark: "#a594ff" } },
        solid: { value: { _light: "#6550c9", _dark: "#7f6ce8" } },
        bg: {
          value: { _light: "#f3f1fd", _dark: "rgba(165, 148, 255, 0.12)" },
        },
        border: {
          value: { _light: "#ddd6f8", _dark: "rgba(165, 148, 255, 0.30)" },
        },
      },
      error: {
        // On the ink chip (`bg.ink`), which is dark in both modes.
        onInk: { value: { _light: "#ff6369", _dark: "#ff6369" } },
        fg: { value: { _light: "#cd2b31", _dark: "#ff6369" } },
        // The danger button's fill: white text reaches AA on it in both modes.
        solid: { value: { _light: "#cd2b31", _dark: "#d4373c" } },
        "solid-hover": { value: { _light: "#b8252b", _dark: "#c23035" } },
        bg: { value: { _light: "#fdf0f0", _dark: "rgba(255, 99, 105, 0.10)" } },
        border: {
          value: { _light: "#f5cacb", _dark: "rgba(255, 99, 105, 0.28)" },
        },
      },
      // The only blue of the interface: live work (a device pairing, a message
      // being sent). In green it would read as "connected".
      info: {
        // On the ink chip (`bg.ink`), which is dark in both modes.
        onInk: { value: { _light: "#52a9ff", _dark: "#52a9ff" } },
        fg: { value: { _light: "#0d6ecd", _dark: "#52a9ff" } },
        solid: { value: { _light: "#0d6ecd", _dark: "#2f8ae0" } },
        bg: { value: { _light: "#edf5fd", _dark: "rgba(82, 169, 255, 0.10)" } },
        border: {
          value: { _light: "#c9dff7", _dark: "rgba(82, 169, 255, 0.28)" },
        },
      },
      neutral: {
        fg: {
          value: {
            _light: "{colors.neutral.600}",
            _dark: "{colors.neutral.400}",
          },
        },
        bg: { value: { _light: "{colors.neutral.100}", _dark: "#1b1b1d" } },
        border: { value: { _light: "{colors.neutral.300}", _dark: "#2c2c2f" } },
      },
    },
    // The conversation: its wall, the two bubbles and their ink. The prototype
    // draws it like the phone does, so it carries its own green and blue.
    chat: {
      bg: { value: { _light: "#f7f7f5", _dark: "#0b0b0c" } },
      in: { value: { _light: "#ffffff", _dark: "#18181a" } },
      "in-border": { value: { _light: "#ececea", _dark: "#232326" } },
      out: { value: { _light: "#e6f5eb", _dark: "#0f3324" } },
      "out-border": { value: { _light: "#d6ecdd", _dark: "#174431" } },
      text: { value: { _light: "{colors.neutral.900}", _dark: "#ededed" } },
      // Time, ticks at rest, captions. One notch darker than the prototype in
      // light and lighter in dark, so it keeps AA on the outgoing bubble.
      meta: { value: { _light: "#666666", _dark: "#9a9a9a" } },
      // Read ticks, the buttons under a bubble, template variables. Darker than
      // the prototype's `#2E9FE6` in light mode: the button labels are text.
      tick: { value: { _light: "#1874b0", _dark: "#53bdeb" } },
      // A tint of the ink over a bubble: a quote, a document chip, a map.
      wash: {
        value: {
          _light: "rgba(10, 10, 10, 0.05)",
          _dark: "rgba(237, 237, 237, 0.06)",
        },
      },
      // A file that has no picture yet.
      media: {
        value: {
          _light: "rgba(10, 10, 10, 0.07)",
          _dark: "rgba(237, 237, 237, 0.07)",
        },
      },
      // The quote bar: our message is green, theirs violet.
      "quote-me": { value: { _light: "#18794e", _dark: "#4cc38a" } },
      "quote-them": { value: { _light: "#6550c9", _dark: "#a594ff" } },
      // The ring around a story, Instagram's gradient without its yellow.
      "story-from": { value: { _light: "#d62976", _dark: "#e0428a" } },
      "story-to": { value: { _light: "#4f5bd5", _dark: "#6c77e0" } },
      heart: { value: { _light: "#e0245e", _dark: "#ff4d7d" } },
      // The dark veil over a picture (a video's play button, its length) and
      // the white drawn on it. A picture is a picture in both modes.
      overlay: {
        value: { _light: "rgba(0, 0, 0, 0.45)", _dark: "rgba(0, 0, 0, 0.45)" },
      },
      "on-overlay": { value: { _light: "#ffffff", _dark: "#ffffff" } },
      // What sits on the blue play button of a voice note.
      "on-tick": { value: { _light: "#ffffff", _dark: "#0b0b0c" } },
      // The name of whoever wrote in a group, picked by a hash of the name.
      author: {
        "1": { value: { _light: "#c2417a", _dark: "#f06ba8" } },
        "2": { value: { _light: "#6550c9", _dark: "#a594ff" } },
        "3": { value: { _light: "#0d6ecd", _dark: "#52a9ff" } },
        "4": { value: { _light: "#12936f", _dark: "#4cc3a5" } },
      },
    },
    // colorPalette slots: without them, `colorPalette="brand"` renders nothing.
    brand: {
      solid: { value: { _light: "{colors.neutral.900}", _dark: "#ededed" } },
      contrast: { value: { _light: "#ffffff", _dark: "{colors.neutral.900}" } },
      fg: { value: { _light: "{colors.neutral.900}", _dark: "#ededed" } },
      muted: {
        value: {
          _light: "{colors.neutral.200}",
          _dark: "rgba(255, 255, 255, 0.12)",
        },
      },
      subtle: {
        value: {
          _light: "{colors.neutral.100}",
          _dark: "rgba(255, 255, 255, 0.08)",
        },
      },
      emphasized: {
        value: {
          _light: "{colors.neutral.300}",
          _dark: "rgba(255, 255, 255, 0.18)",
        },
      },
      focusRing: {
        value: { _light: "{colors.neutral.900}", _dark: "#ededed" },
      },
    },
  },
  shadows: {
    // Surfaces are separated by 1px hairlines; elevation is for what floats.
    // Each level is a hairline ring and a soft drop. In dark mode the ring
    // becomes a rim of light. Chakra's stock recipes read the bare `xs…2xl`.
    xs: {
      value: {
        _light: "0 1px 1px rgba(0, 0, 0, 0.04)",
        _dark: "0 1px 1px rgba(0, 0, 0, 0.40)",
      },
    },
    sm: {
      value: {
        _light: "0 0 0 1px rgba(0, 0, 0, 0.05), 0 1px 2px rgba(0, 0, 0, 0.05)",
        _dark:
          "0 0 0 1px rgba(255, 255, 255, 0.06), 0 1px 2px rgba(0, 0, 0, 0.40)",
      },
    },
    md: {
      value: {
        _light:
          "0 0 0 1px rgba(0, 0, 0, 0.05), 0 6px 20px -12px rgba(0, 0, 0, 0.14)",
        _dark:
          "0 0 0 1px rgba(255, 255, 255, 0.06), 0 6px 20px -12px rgba(0, 0, 0, 0.60)",
      },
    },
    // `--sh-pop`: menus, popovers, dialogs.
    lg: {
      value: {
        _light:
          "0 0 0 1px rgba(0, 0, 0, 0.06), 0 14px 36px -10px rgba(0, 0, 0, 0.22), 0 3px 8px -3px rgba(0, 0, 0, 0.08)",
        _dark:
          "0 0 0 1px rgba(255, 255, 255, 0.08), 0 18px 40px -10px rgba(0, 0, 0, 0.70)",
      },
    },
    xl: {
      value: {
        _light:
          "0 0 0 1px rgba(0, 0, 0, 0.06), 0 20px 44px -12px rgba(0, 0, 0, 0.24), 0 4px 10px -4px rgba(0, 0, 0, 0.08)",
        _dark:
          "0 0 0 1px rgba(255, 255, 255, 0.08), 0 22px 48px -12px rgba(0, 0, 0, 0.75)",
      },
    },
    "2xl": {
      value: {
        _light:
          "0 0 0 1px rgba(0, 0, 0, 0.06), 0 28px 60px -16px rgba(0, 0, 0, 0.28), 0 6px 14px -6px rgba(0, 0, 0, 0.10)",
        _dark:
          "0 0 0 1px rgba(255, 255, 255, 0.08), 0 28px 60px -16px rgba(0, 0, 0, 0.80)",
      },
    },
    shadow: {
      // `.panel`: a hairline border carries the edge, the shadow only settles it.
      card: {
        value: {
          _light:
            "0 1px 2px rgba(0, 0, 0, 0.03), 0 6px 20px -12px rgba(0, 0, 0, 0.10)",
          _dark:
            "0 1px 2px rgba(0, 0, 0, 0.30), 0 6px 20px -12px rgba(0, 0, 0, 0.50)",
        },
      },
      cardHover: {
        value: {
          _light:
            "0 1px 2px rgba(0, 0, 0, 0.04), 0 10px 24px -12px rgba(0, 0, 0, 0.18)",
          _dark:
            "0 1px 2px rgba(0, 0, 0, 0.30), 0 10px 24px -12px rgba(0, 0, 0, 0.70)",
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
          _light: "inset 0 1px 2px rgba(0, 0, 0, 0.04)",
          _dark: "inset 0 1px 2px rgba(0, 0, 0, 0.30)",
        },
      },
      // `--sh-btn`: the resting edge of a button, a field or an icon tile.
      control: {
        value: {
          _light: "0 1px 1px rgba(0, 0, 0, 0.04)",
          _dark: "0 1px 1px rgba(0, 0, 0, 0.40)",
        },
      },
      // The primary button: a light top edge over its contact shadow.
      solid: {
        value: {
          _light:
            "inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 1px 2px rgba(0, 0, 0, 0.18)",
          _dark:
            "inset 0 1px 0 rgba(255, 255, 255, 0.40), 0 1px 2px rgba(0, 0, 0, 0.40)",
        },
      },
      // The active chip of a segmented control.
      segment: {
        value: {
          _light: "0 0 0 1px #e2e2e2, 0 1px 2px rgba(0, 0, 0, 0.06)",
          _dark: "0 0 0 1px #2c2c2f, 0 1px 2px rgba(0, 0, 0, 0.40)",
        },
      },
      // A drawer, against the page it covers.
      drawer: {
        value: {
          _light: "-18px 0 40px -18px rgba(0, 0, 0, 0.35)",
          _dark: "-18px 0 40px -18px rgba(0, 0, 0, 0.80)",
        },
      },
      // The notice at the bottom of the screen.
      toast: {
        value: {
          _light:
            "0 0 0 1px rgba(255, 255, 255, 0.10), 0 12px 30px -8px rgba(0, 0, 0, 0.50)",
          _dark:
            "0 0 0 1px rgba(255, 255, 255, 0.12), 0 12px 30px -8px rgba(0, 0, 0, 0.80)",
        },
      },
      // Pingo only: the auth card and the pulse of a connected
      // device (its keyframes interpolate the last two).
      authCard: {
        value: {
          _light:
            "0 0 0 1px rgba(0, 0, 0, 0.04), 0 1px 2px rgba(0, 0, 0, 0.05)",
          _dark:
            "0 0 0 1px rgba(255, 255, 255, 0.06), 0 1px 2px rgba(0, 0, 0, 0.40)",
        },
      },
      liveLow: {
        value: {
          _light:
            "0 0 0 1px rgba(24, 121, 78, 0.12), 0 0 22px rgba(24, 121, 78, 0.05)",
          _dark:
            "0 0 0 1px rgba(76, 195, 138, 0.12), 0 0 22px rgba(76, 195, 138, 0.05)",
        },
      },
      liveHigh: {
        value: {
          _light:
            "0 0 0 1px rgba(24, 121, 78, 0.26), 0 0 30px rgba(24, 121, 78, 0.10)",
          _dark:
            "0 0 0 1px rgba(76, 195, 138, 0.26), 0 0 30px rgba(76, 195, 138, 0.10)",
        },
      },
    },
    // The active tile of the rail.
    "nav-active": {
      value: {
        _light: "0 1px 2px rgba(0, 0, 0, 0.08)",
        _dark: "inset 0 1px 0 rgba(255, 255, 255, 0.08)",
      },
    },
    // The glass frame: a bright inner rim and a soft drop onto the sky.
    glass: {
      value: {
        _light:
          "inset 0 0 0 1px rgba(255, 255, 255, 0.55), 0 1px 2px rgba(0, 0, 0, 0.06), 0 12px 32px -8px rgba(0, 0, 0, 0.20), 0 40px 80px -40px rgba(0, 0, 0, 0.30)",
        _dark:
          "inset 0 0 0 1px rgba(255, 255, 255, 0.06), 0 12px 32px -8px rgba(0, 0, 0, 0.50), 0 40px 80px -40px rgba(0, 0, 0, 0.80)",
      },
    },
    // The content panel inside the frame.
    frame: {
      value: {
        _light: "0 0 0 1px rgba(0, 0, 0, 0.05), 0 1px 3px rgba(0, 0, 0, 0.06)",
        _dark:
          "0 0 0 1px rgba(255, 255, 255, 0.07), 0 1px 3px rgba(0, 0, 0, 0.40)",
      },
    },
    // Focus: bare keys, so `boxShadow: "outline"` keeps working.
    outline: {
      value: {
        _light: "0 0 0 2px rgba(10, 10, 10, 0.85)",
        _dark: "0 0 0 2px rgba(237, 237, 237, 0.85)",
      },
    },
    // `--focus`: the soft halo around a focused field.
    "input-focus": {
      value: {
        _light: "0 0 0 3px rgba(10, 10, 10, 0.09)",
        _dark: "0 0 0 3px rgba(255, 255, 255, 0.10)",
      },
    },
    "input-error": {
      value: {
        _light: "0 0 0 3px rgba(205, 43, 49, 0.12)",
        _dark: "0 0 0 3px rgba(255, 99, 105, 0.20)",
      },
    },
  },
});
