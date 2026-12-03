/** Absolute base of this deployment's API (`…/api`). `VITE_API_URL` may be
 *  relative, so it is resolved against the current origin. */
export function resolveApiUrl(): string {
  const base = import.meta.env.VITE_API_URL || "/api";
  const absolute = base.startsWith("http")
    ? base
    : `${window.location.origin}${base}`;
  return absolute.replace(/\/$/, "");
}

/** Where a token is used: the REST API and the MCP server. */
export function resolveApiEndpoints(): { rest: string; mcp: string } {
  const base = resolveApiUrl();
  return { rest: `${base}/v1`, mcp: `${base}/mcp` };
}
