/**
 * Self-hosted faces for the Pombo type system — import once at an app's entry:
 *
 * ```ts
 * import "@pombo/theme/fonts";
 * ```
 *
 * Only the `latin` subset (it carries every Portuguese and Spanish accent) and
 * only the weights the system uses: Geist 400/500/600/700. No italic file is
 * ever imported — the system has no italic. Served from the app's own origin:
 * no third-party request.
 */
import "@fontsource/geist-sans/latin-400.css";
import "@fontsource/geist-sans/latin-500.css";
import "@fontsource/geist-sans/latin-600.css";
import "@fontsource/geist-sans/latin-700.css";
