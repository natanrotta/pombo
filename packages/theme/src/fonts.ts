/**
 * Self-hosted faces for the Pingo type system — import once at an app's entry:
 *
 * ```ts
 * import "@pingo/theme/fonts";
 * ```
 *
 * - Inter, variable (weight and optical size axes), upright only. Its CSS
 *   declares every subset with a `unicode-range`, so the browser downloads only
 *   the `latin` file for Portuguese, English and Spanish.
 * - Geist Mono 400/500, `latin` only.
 *
 * No italic file is ever imported — the system has no italic. Served from the
 * app's own origin: no third-party request.
 */
import "@fontsource-variable/inter/opsz.css";
import "@fontsource/geist-mono/latin-400.css";
import "@fontsource/geist-mono/latin-500.css";
